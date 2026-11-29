export interface BackendServerHealth {
  url: string;
  status: 'healthy' | 'degraded' | 'unknown';
  latencyMs: number | null;
  cooldownUntil: number;
  serverId?: string;
}

const PRIMARY_BACKEND =
  (import.meta as any).env?.VITE_API_URL || 'https://melodyx-api-edge.melodyx.workers.dev';
const RENDER_FALLBACK_BACKEND = 'https://melodyx-zday.onrender.com';

const ENV_POOL_RAW: string = (import.meta as any).env?.VITE_API_URLS || '';
const REMOTE_MANIFEST_URL =
  'https://raw.githubusercontent.com/karthikeya22-2/melodyx/main/backend/servers.json';

const STORAGE_CUSTOM_SERVERS_KEY = 'melodyx_backup_servers';
const STORAGE_MANIFEST_SERVERS_KEY = 'melodyx_manifest_servers';
const STORAGE_MANIFEST_TS_KEY = 'melodyx_manifest_ts';
const LEGACY_HOST_KEY = 'melodyx_api_host';

const COOLDOWN_MS = 45 * 1000;
const MANIFEST_TTL_MS = 15 * 60 * 1000;

function normalizeServerUrl(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\/+$/, '');
}

function isValidHttpUrl(url: string): boolean {
  return /^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(url);
}

class BackendServerPool {
  private healthMap = new Map<string, BackendServerHealth>();
  private rrIndex = 0;
  private manifestFetchInFlight: Promise<void> | null = null;

  constructor() {
    this.syncPoolFromStorage();
    // Background manifest check without blocking app startup
    setTimeout(() => {
      this.refreshRemoteManifest().catch(() => {});
    }, 1500);
  }

  private getStoredList(key: string): string[] {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.map(normalizeServerUrl).filter(isValidHttpUrl)
        : [];
    } catch {
      return [];
    }
  }

  private syncPoolFromStorage(): string[] {
    const urls = new Set<string>();

    const primary = normalizeServerUrl(PRIMARY_BACKEND);
    if (isValidHttpUrl(primary)) urls.add(primary);
    const renderBackup = normalizeServerUrl(RENDER_FALLBACK_BACKEND);
    if (isValidHttpUrl(renderBackup)) urls.add(renderBackup);

    for (const u of ENV_POOL_RAW.split(',').map(normalizeServerUrl)) {
      if (isValidHttpUrl(u)) urls.add(u);
    }

    try {
      const legacy = normalizeServerUrl(localStorage.getItem(LEGACY_HOST_KEY) || '');
      if (isValidHttpUrl(legacy)) urls.add(legacy);
    } catch { }

    for (const u of this.getStoredList(STORAGE_CUSTOM_SERVERS_KEY)) {
      urls.add(u);
    }
    for (const u of this.getStoredList(STORAGE_MANIFEST_SERVERS_KEY)) {
      urls.add(u);
    }

    for (const url of urls) {
      if (!this.healthMap.has(url)) {
        this.healthMap.set(url, {
          url,
          status: 'unknown',
          latencyMs: null,
          cooldownUntil: 0
        });
      }
    }

    return Array.from(urls);
  }

  getServerList(): string[] {
    return this.syncPoolFromStorage();
  }

  getCustomBackupServers(): string[] {
    return this.getStoredList(STORAGE_CUSTOM_SERVERS_KEY);
  }

  addBackupServer(rawUrl: string): string[] {
    const clean = normalizeServerUrl(rawUrl);
    if (!isValidHttpUrl(clean)) {
      throw new Error('Enter a valid URL starting with https:// or http://');
    }
    const existing = this.getStoredList(STORAGE_CUSTOM_SERVERS_KEY).filter(u => u !== clean);
    existing.push(clean);
    try {
      localStorage.setItem(STORAGE_CUSTOM_SERVERS_KEY, JSON.stringify(existing));
    } catch { }
    this.healthMap.set(clean, {
      url: clean,
      status: 'unknown',
      latencyMs: null,
      cooldownUntil: 0
    });
    return this.syncPoolFromStorage();
  }

  removeBackupServer(rawUrl: string): string[] {
    const clean = normalizeServerUrl(rawUrl);
    const updated = this.getStoredList(STORAGE_CUSTOM_SERVERS_KEY).filter(u => u !== clean);
    try {
      localStorage.setItem(STORAGE_CUSTOM_SERVERS_KEY, JSON.stringify(updated));
    } catch { }
    if (clean !== normalizeServerUrl(PRIMARY_BACKEND)) {
      this.healthMap.delete(clean);
    }
    return this.syncPoolFromStorage();
  }

  setPrimaryCustomHost(rawUrl: string) {
    const clean = normalizeServerUrl(rawUrl);
    if (!isValidHttpUrl(clean)) return;
    try {
      localStorage.setItem(LEGACY_HOST_KEY, clean);
    } catch { }
    this.addBackupServer(clean);
  }

  async refreshRemoteManifest(force: boolean = false): Promise<void> {
    if (this.manifestFetchInFlight) return this.manifestFetchInFlight;

    try {
      if (!force) {
        const lastTs = Number(localStorage.getItem(STORAGE_MANIFEST_TS_KEY) || '0');
        if (lastTs && Date.now() - lastTs < MANIFEST_TTL_MS) return;
      }
    } catch { }

    this.manifestFetchInFlight = (async () => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3500);
        const res = await fetch(REMOTE_MANIFEST_URL, { signal: controller.signal, cache: 'no-store' });
        clearTimeout(timer);
        if (!res.ok) return;
        const data = await res.json();
        if (Array.isArray(data?.servers)) {
          const valid = data.servers
            .filter((s: any) => s && s.enabled !== false && typeof s.url === 'string')
            .map((s: any) => normalizeServerUrl(s.url))
            .filter(isValidHttpUrl);
          if (valid.length > 0) {
            localStorage.setItem(STORAGE_MANIFEST_SERVERS_KEY, JSON.stringify(valid));
            localStorage.setItem(STORAGE_MANIFEST_TS_KEY, String(Date.now()));
            this.syncPoolFromStorage();
          }
        }
      } catch {
        // Remote manifest optional; ignore offline errors cleanly
      } finally {
        this.manifestFetchInFlight = null;
      }
    })();

    return this.manifestFetchInFlight;
  }

  getOrderedServers(): string[] {
    const all = this.syncPoolFromStorage();
    if (all.length <= 1) return all;

    const now = Date.now();
    const active: BackendServerHealth[] = [];
    const cooledDown: BackendServerHealth[] = [];

    for (const url of all) {
      const h = this.healthMap.get(url) || { url, status: 'unknown', latencyMs: null, cooldownUntil: 0 };
      if (h.cooldownUntil > now) {
        cooledDown.push(h);
      } else {
        active.push(h);
      }
    }

    // Rotate starting server index on active pool to balance load across Render servers
    if (active.length > 1) {
      const offset = this.rrIndex % active.length;
      this.rrIndex = (this.rrIndex + 1) % active.length;
      const rotated = [...active.slice(offset), ...active.slice(0, offset)];
      return [...rotated.map(s => s.url), ...cooledDown.map(s => s.url)];
    }

    return [...active.map(s => s.url), ...cooledDown.map(s => s.url)];
  }

  getPrimaryHost(): string {
    return this.getOrderedServers()[0] || normalizeServerUrl(PRIMARY_BACKEND);
  }

  markSuccess(url: string, latencyMs: number, serverId?: string) {
    const clean = normalizeServerUrl(url);
    this.healthMap.set(clean, {
      url: clean,
      status: 'healthy',
      latencyMs,
      cooldownUntil: 0,
      serverId
    });
  }

  markFailure(url: string) {
    const clean = normalizeServerUrl(url);
    const prev = this.healthMap.get(clean);
    this.healthMap.set(clean, {
      url: clean,
      status: 'degraded',
      latencyMs: prev?.latencyMs ?? null,
      cooldownUntil: Date.now() + COOLDOWN_MS,
      serverId: prev?.serverId
    });
  }

  getSnapshot(): BackendServerHealth[] {
    return this.syncPoolFromStorage().map(
      url =>
        this.healthMap.get(url) || {
          url,
          status: 'unknown',
          latencyMs: null,
          cooldownUntil: 0
        }
    );
  }

  async checkAllServersHealth(): Promise<BackendServerHealth[]> {
    await this.refreshRemoteManifest(true).catch(() => {});
    const urls = this.syncPoolFromStorage();
    await Promise.allSettled(
      urls.map(async url => {
        const t0 = Date.now();
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 5000);
          const res = await fetch(`${url}/api/health`, { signal: controller.signal });
          clearTimeout(timer);
          if (res.ok) {
            const info = await res.json().catch(() => ({}));
            this.markSuccess(url, Date.now() - t0, info?.serverId);
          } else {
            this.markFailure(url);
          }
        } catch {
          this.markFailure(url);
        }
      })
    );
    return this.getSnapshot();
  }

  /**
   * Executes a request against the Render backend pool with automatic failover on 5xx, 429, or network timeout.
   */
  async fetchWithFailover(
    path: string,
    init: RequestInit = {},
    timeoutMs: number = 4500
  ): Promise<Response | null> {
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    const candidates = this.getOrderedServers();

    for (const baseUrl of candidates) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const t0 = Date.now();

      try {
        const res = await fetch(`${baseUrl}${cleanPath}`, {
          ...init,
          signal: controller.signal
        });
        clearTimeout(timer);

        // Retry on another Render instance if overloaded (429 / 5xx)
        if (res.status === 429 || res.status >= 500) {
          this.markFailure(baseUrl);
          continue;
        }

        this.markSuccess(baseUrl, Date.now() - t0);
        return res;
      } catch {
        clearTimeout(timer);
        this.markFailure(baseUrl);
      }
    }

    return null;
  }

  async queryJson(
    path: string,
    timeoutMs: number = 4000,
    headers: Record<string, string> = {}
  ): Promise<any> {
    const res = await this.fetchWithFailover(path, { method: 'GET', headers }, timeoutMs);
    if (res && res.ok) {
      try {
        return await res.json();
      } catch {
        return null;
      }
    }
    return null;
  }
}

export const serverPool = new BackendServerPool();
