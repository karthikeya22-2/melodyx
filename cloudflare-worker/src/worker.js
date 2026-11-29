/**
 * MelodyX Cloudflare Worker Edge Cache, Multi-Origin Failover Proxy & Keep-Alive Cron
 *
 * Cuts 80-90% of repeat traffic off Render by caching public catalog, suggestions,
 * albums, updates, and auth config at Cloudflare's edge, failing over across
 * multiple upstream servers, and keeping Render warm every 12 minutes.
 */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Range, X-User-Id, X-User-Email',
  'Access-Control-Expose-Headers': 'Content-Range, Content-Length, X-MelodyX-Cache, X-MelodyX-Origin'
};

function withCors(headers = new Headers(), extra = {}) {
  const out = new Headers(headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) {
    out.set(k, v);
  }
  for (const [k, v] of Object.entries(extra)) {
    out.set(k, v);
  }
  return out;
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: withCors(new Headers({ 'Content-Type': 'application/json; charset=utf-8' }), extraHeaders)
  });
}

function getUpstreams(env) {
  const raw = env?.UPSTREAM_SERVERS || 'https://melodyx-zday.onrender.com';
  return raw
    .split(',')
    .map(s => s.trim().replace(/\/+$/, ''))
    .filter(s => /^https?:\/\//i.test(s));
}

function getCacheTtlSeconds(pathname) {
  if (pathname === '/api/catalog/home') return 600; // 10 min
  if (
    pathname.startsWith('/api/catalog/search') ||
    pathname.startsWith('/api/catalog/suggest') ||
    pathname.startsWith('/api/catalog/album/') ||
    pathname.startsWith('/api/catalog/artist/') ||
    pathname === '/api/catalog/genres' ||
    pathname === '/api/recommendations/trending' ||
    pathname.startsWith('/api/recommendations/genre/')
  ) {
    return 900; // 15 min
  }
  if (pathname === '/api/updates/check') return 120; // 2 min
  if (pathname === '/api/auth/google-config' || pathname === '/api/servers') return 1800; // 30 min
  return 0; // Never cache personal/auth/mutation endpoints
}

async function fetchFromUpstreams(request, env, pathAndQuery, timeoutMs = 10000) {
  const upstreams = getUpstreams(env);
  if (upstreams.length === 0) {
    return jsonResponse({ error: 'No upstream backend configured' }, 502);
  }

  // Spread initial attempt cleanly across healthy configured origins
  const startIdx =
    upstreams.length > 1
      ? crypto.getRandomValues(new Uint32Array(1))[0] % upstreams.length
      : 0;
  const ordered = [...upstreams.slice(startIdx), ...upstreams.slice(0, startIdx)];

  let bodyBuffer = null;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    bodyBuffer = await request.arrayBuffer();
  }

  let lastError = 'Upstream unreachable';

  for (const origin of ordered) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const fwdHeaders = new Headers();
      for (const h of ['content-type', 'authorization', 'range', 'x-user-id', 'x-user-email', 'accept']) {
        const val = request.headers.get(h);
        if (val) fwdHeaders.set(h, val);
      }
      fwdHeaders.set('X-Forwarded-Proto', 'https');

      const upstreamRes = await fetch(`${origin}${pathAndQuery}`, {
        method: request.method,
        headers: fwdHeaders,
        body: bodyBuffer,
        signal: controller.signal,
        redirect: 'follow'
      });
      clearTimeout(timer);

      if (upstreamRes.status >= 500 || upstreamRes.status === 429) {
        lastError = `${origin} returned HTTP ${upstreamRes.status}`;
        continue;
      }

      return { response: upstreamRes, origin };
    } catch (err) {
      clearTimeout(timer);
      lastError = err?.message || 'Timeout';
      console.error(JSON.stringify({ message: 'upstream_failover', origin, error: lastError }));
    }
  }

  return { error: lastError };
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: withCors() });
    }

    const url = new URL(request.url);
    const { pathname, search } = url;

    // 1. Edge Health Check (0ms cold start)
    if (pathname === '/api/health' && url.searchParams.get('deep') !== '1') {
      return jsonResponse({
        status: 'healthy',
        service: 'MelodyX Cloudflare Edge Router',
        serverId: 'cloudflare-edge',
        upstreams: getUpstreams(env),
        timestamp: new Date().toISOString()
      });
    }

    // 2. Offload APK downloads via redirect so Worker RAM never buffers 7MB binaries
    if (pathname === '/download/apk' || pathname === '/download' || pathname === '/apk') {
      const target = env?.APK_REDIRECT_URL || `${getUpstreams(env)[0]}/download/apk`;
      return Response.redirect(target, 302);
    }

    const ttlSeconds = request.method === 'GET' ? getCacheTtlSeconds(pathname) : 0;

    // 3. Cacheable Public Endpoints via Cloudflare Edge Cache API
    if (ttlSeconds > 0 && typeof caches !== 'undefined' && caches.default) {
      const cacheKey = new Request(url.toString(), { method: 'GET' });
      const cached = await caches.default.match(cacheKey);
      if (cached) {
        return new Response(cached.body, {
          status: cached.status,
          headers: withCors(cached.headers, { 'X-MelodyX-Cache': 'HIT' })
        });
      }

      const result = await fetchFromUpstreams(request, env, `${pathname}${search}`, 9000);
      if (result.response) {
        const resHeaders = withCors(result.response.headers, {
          'Cache-Control': `public, max-age=${ttlSeconds}`,
          'X-MelodyX-Cache': 'MISS',
          'X-MelodyX-Origin': result.origin
        });
        const responseToReturn = new Response(result.response.body, {
          status: result.response.status,
          headers: resHeaders
        });

        if (result.response.ok) {
          ctx?.waitUntil?.(caches.default.put(cacheKey, responseToReturn.clone()));
        }
        return responseToReturn;
      }

      return jsonResponse(
        { error: 'Backend temporarily unavailable', details: result.error },
        503,
        { 'X-MelodyX-Cache': 'BYPASS' }
      );
    }

    // 4. Direct Pass-Through for Auth, User Library, Recommendations & Streams
    const result = await fetchFromUpstreams(request, env, `${pathname}${search}`, 14000);
    if (result.response) {
      return new Response(result.response.body, {
        status: result.response.status,
        headers: withCors(result.response.headers, {
          'X-MelodyX-Cache': 'BYPASS',
          'X-MelodyX-Origin': result.origin
        })
      });
    }

    return jsonResponse({ error: 'Upstream backend unavailable', details: result.error }, 502);
  },

  // 5. Periodic Keep-Alive Cron (runs every 12 mins to keep free Render instance warm)
  async scheduled(event, env, ctx) {
    const upstreams = getUpstreams(env);
    ctx.waitUntil(
      Promise.allSettled(
        upstreams.map(origin =>
          fetch(`${origin}/api/health`, {
            headers: { 'User-Agent': 'MelodyX-Cloudflare-KeepAlive/1.0' }
          })
        )
      )
    );
  }
};
