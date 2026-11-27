import { Track, Album, Artist, Playlist, SearchAllResult, SyncedLyrics } from '../types';
import CryptoJS from 'crypto-js';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { useAuthStore } from '../store/useAuthStore';

const ENV_API_HOST = (import.meta as any).env?.VITE_API_URL || 'https://melodyx-zday.onrender.com';

let cachedWorkingHost =
  typeof localStorage !== 'undefined'
    ? localStorage.getItem('melodyx_api_host') || ENV_API_HOST
    : ENV_API_HOST;

export function setCustomApiHost(host: string) {
  cachedWorkingHost = host;
  try {
    localStorage.setItem('melodyx_api_host', host);
  } catch (e) { }
}

export function getApiHost(): string {
  if (cachedWorkingHost) return cachedWorkingHost;
  if (ENV_API_HOST) return ENV_API_HOST;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host && host !== 'localhost' && host !== '127.0.0.1' && !host.includes('capacitor')) {
      return `http://${host}:5000`;
    }
  }
  return 'https://melodyx-zday.onrender.com';
}

export async function detectActiveHost(): Promise<string> {
  return getApiHost();
}

function getAuthHeaders(): Record<string, string> {
  try {
    const { token, user } = useAuthStore.getState();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (user?.id) headers['X-User-Id'] = user.id;
    if (user?.email) headers['X-User-Email'] = user.email;
    return headers;
  } catch (e) {
    return { 'Content-Type': 'application/json' };
  }
}

export async function queryUrlSafely(url: string, timeoutMs: number = 4500, headers: Record<string, string> = {}): Promise<any> {
  const mergedHeaders = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    ...headers
  };

  if (Capacitor.isNativePlatform()) {
    try {
      const res = await CapacitorHttp.get({
        url,
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
        headers: mergedHeaders
      });
      if (res && res.data) {
        if (typeof res.data === 'object') return res.data;
        try {
          return JSON.parse(res.data);
        } catch {
          return null;
        }
      }
    } catch (e) { }
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(url, { signal: controller.signal, headers });
    clearTimeout(timer);
    if (res.ok) return await res.json();
  } catch (e) { }

  return null;
}

export async function queryTextSafely(url: string, timeoutMs: number = 6000): Promise<string | null> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await CapacitorHttp.get({
        url,
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        }
      });
      if (res && res.data !== undefined && res.data !== null) {
        return typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
      }
    } catch (e) { }
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) return await res.text();
  } catch (e) { }

  return null;
}

export function parseJwtPayload(token: string): any {
  try {
    const base64Url = token.split('.')[1];
    if (!base64Url) return null;
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map(c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(jsonPayload);
  } catch (e) {
    return null;
  }
}

function decodeHtml(str: any): string {
  return String(str || '')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

const JIOSAAVN_DEFAULT_ART_RE =
  /jiosaavn\.com\/_i\/|saavn\.com\/.*\/_i\/|staticfe\.saavn\.com|artist-default|album-default|song-default|playlist-default|default-film|default-music|default-album|default_album|default_artist|default_song|jiosaavn-logo|saavn-logo|no_image|no-image|\/placeholder/i;

export function upgradeArtwork(url: any): string {
  if (!url) return '/logo.png';
  const raw = String(url).trim();
  if (!raw || raw === 'null' || raw === 'undefined' || JIOSAAVN_DEFAULT_ART_RE.test(raw)) {
    return '/logo.png';
  }
  return raw
    .replace('50x50', '500x500')
    .replace('150x150', '500x500')
    .replace('http://', 'https://');
}

function isJukeboxTitle(title: string, duration: number = 0): boolean {
  const t = (title || '').toLowerCase();
  const kws = [
    'jukebox',
    'mega jukebox',
    'full album',
    'all songs',
    'non stop',
    'nonstop',
    'songs mashup',
    'full movie songs'
  ];
  if (kws.some(kw => t.includes(kw))) return true;
  if (duration && duration > 660) return true;
  return false;
}

// JioSaavn DES-ECB Audio Stream Decryptor
const SAAVN_DES_KEY = CryptoJS.enc.Utf8.parse('38346591');

export function decryptSaavnMediaUrl(encryptedUrl: string, has320: boolean = true): string | null {
  if (!encryptedUrl || typeof encryptedUrl !== 'string') return null;
  try {
    const decrypted = CryptoJS.DES.decrypt(encryptedUrl.trim(), SAAVN_DES_KEY, {
      mode: CryptoJS.mode.ECB,
      padding: CryptoJS.pad.Pkcs7
    });
    let rawUrl = decrypted.toString(CryptoJS.enc.Utf8);
    if (!rawUrl || !rawUrl.startsWith('http')) return null;
    rawUrl = rawUrl.replace('http://', 'https://');
    if (has320) {
      return rawUrl.replace(/_(?:48|96|160)\.(mp4|m4a)$/, '_320.$1').replace(/_(?:48|96|160)\./, '_320.');
    }
    return rawUrl.replace(/_(?:48|96)\.(mp4|m4a)$/, '_160.$1').replace(/_(?:48|96)\./, '_160.');
  } catch (err) {
    return null;
  }
}

function mapSaavnSong(item: any): Track | null {
  if (!item || !item.id) return null;
  const title = decodeHtml(item.song || item.title || item.name);
  const duration = parseInt(item.duration || item.more_info?.duration, 10) || 0;
  if (!title || isJukeboxTitle(title, duration)) return null;

  const encUrl = item.encrypted_media_url || item.more_info?.encrypted_media_url;
  const has320 = item['320kbps'] === 'true' || item['320kbps'] === true || item.more_info?.['320kbps'] === 'true';
  const streamUrl = decryptSaavnMediaUrl(encUrl, has320 !== false) || '';
  const albumId = item.albumid || item.more_info?.album_id || '';
  const rawLang = decodeHtml(item.language || item.more_info?.language || 'Universal');
  const language = rawLang ? rawLang.charAt(0).toUpperCase() + rawLang.slice(1).toLowerCase() : 'Universal';

  return {
    id: `saavn-${item.id}`,
    saavnId: String(item.id),
    title,
    artist:
      decodeHtml(
        item.primary_artists ||
          item.singers ||
          item.music ||
          item.more_info?.music ||
          'Artist'
      ) || 'Artist',
    composer: decodeHtml(item.music || item.more_info?.music || ''),
    album: decodeHtml(item.album || item.more_info?.album || 'Single') || 'Single',
    albumId: albumId ? `saavn-alb-${albumId}` : undefined,
    duration: duration || 210,
    artwork: upgradeArtwork(item.image),
    audioUrl: streamUrl,
    directStreamUrl: streamUrl,
    quality: has320 ? '320kbps AAC' : '160kbps AAC',
    language,
    genre: item.album ? 'Soundtrack' : 'Single',
    releaseYear: parseInt(item.year || item.more_info?.year, 10) || new Date().getFullYear(),
    isPreview: false
  };
}

function mapSaavnAlbum(item: any): Album | null {
  if (!item) return null;
  const rawId = item.albumid || item.id;
  if (!rawId) return null;
  const title = decodeHtml(item.title || item.album || item.name || item.text);
  if (!title || isJukeboxTitle(title)) return null;

  const musicList = Array.isArray(item.Artist?.music)
    ? item.Artist.music.map((m: any) => m.name).join(', ')
    : '';
  const rawLang = decodeHtml(item.language || item.more_info?.language || '');
  const language = rawLang ? rawLang.charAt(0).toUpperCase() + rawLang.slice(1).toLowerCase() : undefined;

  return {
    id: `saavn-alb-${rawId}`,
    saavnAlbumId: String(rawId),
    title,
    artist: decodeHtml(item.music || item.primary_artists || musicList || item.subtitle || 'Various Artists') || 'Various Artists',
    composer: decodeHtml(item.music || musicList || ''),
    artwork: upgradeArtwork(item.image),
    releaseYear: parseInt(item.year || item.more_info?.year, 10) || undefined,
    releaseDate: item.release_date || item.more_info?.release_date || undefined,
    language,
    totalTracks: parseInt(item.song_count || item.more_info?.song_count, 10) || undefined,
    permaUrl: item.perma_url || item.url || undefined
  };
}

/**
 * Resolve highest available 320kbps / 160kbps audio stream URL dynamically for any track
 */
export async function resolveTrackStream(
  track: { id?: string; saavnId?: string; title: string; artist: string },
  forceRefresh: boolean = false
): Promise<string | null> {
  if (!track || (!track.title && !track.saavnId)) return null;

  // 1. Direct lookup by JioSaavn song ID if known (fastest & most accurate)
  const rawSaavnId = track.saavnId || (track.id?.startsWith('saavn-') && !track.id.startsWith('saavn-dev-') ? track.id.replace('saavn-', '') : '');
  if (rawSaavnId && !forceRefresh) {
    try {
      const data = await queryUrlSafely(
        `https://www.jiosaavn.com/api.php?__call=song.getDetails&_format=json&_marker=0&pids=${encodeURIComponent(rawSaavnId)}`,
        4000
      );
      const item = data?.songs?.[0] || data?.[rawSaavnId] || (data ? Object.values(data)[0] : null) as any;
      if (item && item.encrypted_media_url) {
        const has320 = item['320kbps'] === 'true' || item['320kbps'] === true;
        const decrypted = decryptSaavnMediaUrl(item.encrypted_media_url, has320 !== false);
        if (decrypted) return decrypted;
      }
    } catch (e) { }
  }

  const cleanTitle = (track.title || '').replace(/\([^)]*\)/g, '').replace(/\[[^\]]*\]/g, '').replace(/[\u00A0\s]+/g, ' ').trim();
  const cleanArtist = (track.artist || '').split(/[,&]/)[0].replace(/[\u00A0\s]+/g, ' ').trim();
  const query = `${cleanTitle} ${cleanArtist}`.trim();

  // 2. Search JioSaavn 320kbps studio stream
  for (const q of [query, cleanTitle]) {
    if (!q) continue;
    try {
      const url = `https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&ctx=web6dot0&p=1&n=3&q=${encodeURIComponent(q)}`;
      const data = await queryUrlSafely(url, 4000);
      const firstResult = data?.results?.[0];
      if (firstResult && firstResult.encrypted_media_url) {
        const has320 = firstResult['320kbps'] === 'true' || firstResult['320kbps'] === true;
        const decrypted = decryptSaavnMediaUrl(firstResult.encrypted_media_url, has320 !== false);
        if (decrypted) return decrypted;
      }
    } catch (e) { }
  }

  // 3. Mirror API fallback
  try {
    const mirrorData = await queryUrlSafely(`https://saavn.dev/api/search/songs?query=${encodeURIComponent(query || cleanTitle)}&limit=2`, 3500);
    const first = mirrorData?.data?.results?.[0];
    if (first && Array.isArray(first.downloadUrl)) {
      const q320 = first.downloadUrl.find((u: any) => u.quality === '320kbps');
      const q160 = first.downloadUrl.find((u: any) => u.quality === '160kbps');
      const chosen = q320?.url || q160?.url || first.downloadUrl[first.downloadUrl.length - 1]?.url;
      if (chosen) return chosen;
    }
  } catch (e) { }

  // 4. Backend stream resolver fallback
  if (track.id) {
    try {
      const host = getApiHost();
      const info = await queryUrlSafely(
        `${host}/api/stream/resolve/${encodeURIComponent(track.id)}?title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.artist)}`,
        4500
      );
      if (info?.directUrl) return info.directUrl;
    } catch (e) { }
  }

  return null;
}

const LIVE_FEED_CACHE_KEY = 'melodyx_live_feed_cache_v3';
let cachedHomeFeed: any = null;
let lastHomeFeedFetch = 0;
const HOME_CACHE_TTL = 15 * 60 * 1000;

const searchCache = new Map<string, { timestamp: number; data: SearchAllResult }>();
const albumCache = new Map<string, { timestamp: number; data: Album }>();
const artistCache = new Map<string, { timestamp: number; data: Artist }>();
const movieRecCache = new Map<string, { timestamp: number; data: { movieTitle: string; composer: string; language: string; tracks: Track[]; albums: Album[] } }>();
const CACHE_TTL = 10 * 60 * 1000;

async function fetchDirectSaavnLanguageFeed(lang: 'telugu' | 'hindi' | 'english'): Promise<{ tracks: Track[]; albums: Album[] }> {
  try {
    const launch = await queryUrlSafely(
      'https://www.jiosaavn.com/api.php?__call=webapi.getLaunchData&api_version=4&_format=json&_marker=0&ctx=web6dot0',
      4500,
      { Cookie: `L=${lang}` }
    );
    const albums: Album[] = [];
    const seenAlb = new Set<string>();
    const playlistIds: string[] = [];

    if (launch) {
      for (const item of [...(launch.new_trending || []), ...(launch.new_albums || [])]) {
        if (item.type === 'album' && item.id) {
          const alb = mapSaavnAlbum({
            albumid: item.id,
            title: item.title,
            image: item.image,
            year: item.year,
            language: item.language || lang,
            music: item.subtitle || item.more_info?.music,
            more_info: item.more_info
          });
          if (alb && !seenAlb.has(alb.id)) {
            seenAlb.add(alb.id);
            albums.push(alb);
          }
        } else if (item.type === 'playlist' && item.id) {
          playlistIds.push(item.id);
        }
      }
      for (const chart of [...(launch.charts || []), ...(launch.top_playlists || [])]) {
        if (chart.id || chart.listid) playlistIds.push(chart.id || chart.listid);
      }
    }

    const tracks: Track[] = [];
    const seenTrack = new Set<string>();
    const tasks: Promise<void>[] = [];

    if (playlistIds[0]) {
      tasks.push(
        queryUrlSafely(`https://www.jiosaavn.com/api.php?__call=playlist.getDetails&_format=json&_marker=0&listid=${playlistIds[0]}`, 4500).then(pl => {
          for (const s of pl?.songs || []) {
            const t = mapSaavnSong(s);
            if (t && !seenTrack.has(t.id)) {
              seenTrack.add(t.id);
              tracks.push(t);
            }
          }
        })
      );
    }

    for (const alb of albums.slice(0, 2)) {
      tasks.push(
        queryUrlSafely(`https://www.jiosaavn.com/api.php?__call=content.getAlbumDetails&_format=json&_marker=0&albumid=${alb.saavnAlbumId}`, 4500).then(d => {
          for (const s of d?.songs || []) {
            const t = mapSaavnSong(s);
            if (t && !seenTrack.has(t.id)) {
              seenTrack.add(t.id);
              tracks.push(t);
            }
          }
        })
      );
    }

    await Promise.allSettled(tasks);

    if (tracks.length < 8) {
      const q = lang === 'english' ? 'top english pop hits' : `trending ${lang} hits`;
      const srch = await queryUrlSafely(`https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&q=${encodeURIComponent(q)}&p=1&n=15`, 4500);
      for (const s of srch?.results || []) {
        const t = mapSaavnSong(s);
        if (t && !seenTrack.has(t.id)) {
          seenTrack.add(t.id);
          tracks.push(t);
        }
      }
    }

    return { tracks: tracks.slice(0, 18), albums: albums.slice(0, 10) };
  } catch (e) {
    return { tracks: [], albums: [] };
  }
}

export const api = {
  getCachedFeedSnapshot() {
    if (cachedHomeFeed) return cachedHomeFeed;
    try {
      const raw = localStorage.getItem(LIVE_FEED_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && (parsed.trendingTelugu?.length || parsed.trendingHindi?.length || parsed.trendingEnglish?.length)) {
          return parsed;
        }
      }
    } catch (e) { }
    return null;
  },

  async getHomeFeed(forceRefresh: boolean = false) {
    if (!forceRefresh && cachedHomeFeed && Date.now() - lastHomeFeedFetch < HOME_CACHE_TTL) {
      return cachedHomeFeed;
    }

    const host = getApiHost();
    // 1. Try backend dynamic home endpoint
    try {
      const data = await queryUrlSafely(`${host}/api/catalog/home`, 3500, getAuthHeaders());
      if (data && (data.trendingTelugu?.length > 0 || data.trendingHindi?.length > 0)) {
        cachedHomeFeed = data;
        lastHomeFeedFetch = Date.now();
        try { localStorage.setItem(LIVE_FEED_CACHE_KEY, JSON.stringify(data)); } catch (e) { }
        return data;
      }
    } catch (e) { }

    // 2. Direct live JioSaavn provider launch data (works natively even without local server running)
    const [te, hi, en] = await Promise.all([
      fetchDirectSaavnLanguageFeed('telugu'),
      fetchDirectSaavnLanguageFeed('hindi'),
      fetchDirectSaavnLanguageFeed('english')
    ]);

    const albumMap = new Map<string, Album>();
    const teAlbs = (te.albums || []).map(a => ({ ...a, language: a.language || 'telugu' }));
    const hiAlbs = (hi.albums || []).map(a => ({ ...a, language: a.language || 'hindi' }));
    const enAlbs = (en.albums || []).map(a => ({ ...a, language: a.language || 'english' }));
    const maxLen = Math.max(teAlbs.length, hiAlbs.length, enAlbs.length);
    for (let i = 0; i < maxLen; i++) {
      for (const a of [teAlbs[i], hiAlbs[i], enAlbs[i]]) {
        if (a && a.id && !albumMap.has(a.id)) {
          albumMap.set(a.id, a);
        }
      }
    }

    const hour = new Date().getHours();
    const greeting = hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 17 ? 'Good afternoon' : 'Good evening';

    const feed = {
      greeting,
      trendingTelugu: te.tracks,
      trendingHindi: hi.tracks,
      trendingEnglish: en.tracks,
      trendingAlbums: Array.from(albumMap.values()).slice(0, 30)
    };

    if (te.tracks.length > 0 || hi.tracks.length > 0 || en.tracks.length > 0) {
      cachedHomeFeed = feed;
      lastHomeFeedFetch = Date.now();
      try { localStorage.setItem(LIVE_FEED_CACHE_KEY, JSON.stringify(feed)); } catch (e) { }
      return feed;
    }

    return this.getCachedFeedSnapshot() || feed;
  },

  /**
   * Comprehensive Movie Soundtrack, Album, Artist & Song Search
   */
  async searchAll(query: string): Promise<SearchAllResult> {
    const q = (query || '').trim();
    if (!q) {
      return { query: '', tracks: [], albums: [], artists: [] };
    }

    const qKey = q.toLowerCase();
    const cached = searchCache.get(qKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
      return cached.data;
    }

    const trackMap = new Map<string, Track>();
    const albumMap = new Map<string, Album>();
    const artistMap = new Map<string, Artist>();

    const addTrack = (t: Track | null) => {
      if (!t || !t.id) return;
      const sig = `${t.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16)}_${t.artist.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10)}`;
      for (const existing of trackMap.values()) {
        const esig = `${existing.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16)}_${existing.artist.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10)}`;
        if (esig === sig) return;
      }
      trackMap.set(t.id, t);
    };

    const addAlbum = (a: Album | null) => {
      if (!a || !a.id) return;
      const normTitle = a.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 22);
      for (const existing of albumMap.values()) {
        if (existing.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 22) === normTitle) return;
      }
      albumMap.set(a.id, a);
    };

    // Execute live JioSaavn Track + Album/Movie + Autocomplete + Artist searches concurrently!
    const [songRes, albRes, autoRes, artRes, mirrorAlbRes] = await Promise.allSettled([
      queryUrlSafely(`https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&q=${encodeURIComponent(q)}&p=1&n=20`, 4500),
      queryUrlSafely(`https://www.jiosaavn.com/api.php?__call=search.getAlbumResults&_format=json&_marker=0&n=10&p=1&q=${encodeURIComponent(q)}`, 4500),
      queryUrlSafely(`https://www.jiosaavn.com/api.php?__call=autocomplete.get&_format=json&_marker=0&cc=in&includeMetaTags=1&query=${encodeURIComponent(q)}`, 3500),
      queryUrlSafely(`https://www.jiosaavn.com/api.php?__call=search.getArtistResults&_format=json&_marker=0&n=6&p=1&q=${encodeURIComponent(q)}`, 4000),
      queryUrlSafely(`https://saavn.dev/api/search/albums?query=${encodeURIComponent(q)}&limit=8`, 3500)
    ]);

    // 1. Autocomplete albums first (usually exact Movie Soundtrack!)
    if (autoRes.status === 'fulfilled' && autoRes.value) {
      for (const a of autoRes.value?.albums?.data || []) {
        addAlbum(mapSaavnAlbum(a));
      }
      for (const art of autoRes.value?.artists?.data || []) {
        if (art?.id && (art.title || art.name)) {
          artistMap.set(`saavn-art-${art.id}`, {
            id: `saavn-art-${art.id}`,
            saavnArtistId: String(art.id),
            name: decodeHtml(art.title || art.name),
            artwork: upgradeArtwork(art.image)
          });
        }
      }
    }

    // 2. Full album search results
    if (albRes.status === 'fulfilled' && albRes.value?.results) {
      for (const a of albRes.value.results) {
        addAlbum(mapSaavnAlbum(a));
      }
    }

    // 3. Mirror album fallback if JioSaavn returned none
    if (albumMap.size === 0 && mirrorAlbRes.status === 'fulfilled' && mirrorAlbRes.value?.data?.results) {
      for (const a of mirrorAlbRes.value.data.results) {
        const bestArt = Array.isArray(a.image) ? a.image[a.image.length - 1]?.url || '/logo.png' : '/logo.png';
        addAlbum({
          id: `saavn-alb-${a.id}`,
          saavnAlbumId: String(a.id),
          title: decodeHtml(a.name),
          artist: decodeHtml(a.primaryArtists || 'Various Artists'),
          artwork: upgradeArtwork(bestArt),
          releaseYear: parseInt(a.year, 10) || undefined,
          language: a.language
        });
      }
    }

    // 4. Songs from search.getResults
    if (songRes.status === 'fulfilled' && songRes.value?.results) {
      for (const item of songRes.value.results) {
        addTrack(mapSaavnSong(item));
      }
    }

    // 5. Artists from search.getArtistResults
    if (artRes.status === 'fulfilled' && artRes.value?.results) {
      for (const art of artRes.value.results) {
        if (art?.id && art.name) {
          artistMap.set(`saavn-art-${art.id}`, {
            id: `saavn-art-${art.id}`,
            saavnArtistId: String(art.id),
            name: decodeHtml(art.name),
            artwork: upgradeArtwork(art.image),
            role: decodeHtml(art.role || 'Artist')
          });
        }
      }
    }

    // 6. Also fetch songs from top matching movie album if few tracks match the album name (movie soundtrack enrichment!)
    const topAlbum = Array.from(albumMap.values())[0];
    if (topAlbum && topAlbum.saavnAlbumId && topAlbum.title.toLowerCase().includes(qKey)) {
      try {
        const albDetails = await this.getAlbumDetails(topAlbum.id, topAlbum.title);
        if (albDetails?.tracks) {
          // Put soundtrack songs smoothly into track results too if relevant
          for (const t of albDetails.tracks.slice(0, 6)) {
            addTrack(t);
          }
        }
      } catch (e) { }
    }

    // 7. Secondary mirror & backend fallback if sparse
    if (trackMap.size < 4) {
      try {
        const mirrorSongs = await queryUrlSafely(`https://saavn.dev/api/search/songs?query=${encodeURIComponent(q)}&limit=15`, 3500);
        for (const s of mirrorSongs?.data?.results || []) {
          let bestAudio = '';
          if (Array.isArray(s.downloadUrl)) {
            const q320 = s.downloadUrl.find((u: any) => u.quality === '320kbps');
            const q160 = s.downloadUrl.find((u: any) => u.quality === '160kbps');
            bestAudio = q320?.url || q160?.url || s.downloadUrl[s.downloadUrl.length - 1]?.url || '';
          }
          const bestArt = Array.isArray(s.image) ? s.image[s.image.length - 1]?.url || '/logo.png' : '/logo.png';
          addTrack({
            id: `saavn-dev-${s.id}`,
            saavnId: String(s.id),
            title: decodeHtml(s.name || 'Song'),
            artist: decodeHtml(s.primaryArtists || s.singers || 'Artist'),
            album: decodeHtml(s.album?.name || 'Single'),
            albumId: s.album?.id ? `saavn-alb-${s.album.id}` : undefined,
            duration: parseInt(s.duration, 10) || 210,
            artwork: upgradeArtwork(bestArt),
            audioUrl: bestAudio,
            directStreamUrl: bestAudio,
            quality: '320kbps AAC',
            language: s.language || 'Universal',
            releaseYear: parseInt(s.year, 10) || new Date().getFullYear(),
            isPreview: false
          });
        }
      } catch (e) { }
    }

    if (trackMap.size < 3) {
      try {
        const host = getApiHost();
        const serverData = await queryUrlSafely(`${host}/api/catalog/search?q=${encodeURIComponent(q)}`, 2500);
        for (const st of serverData?.tracks || []) addTrack(st);
        for (const sa of serverData?.albums || []) addAlbum(sa);
      } catch (e) { }
    }

    // Rank albums so exact movie soundtrack matches always appear first
    const rankedAlbums = Array.from(albumMap.values()).sort((a, b) => {
      const aT = a.title.toLowerCase();
      const bT = b.title.toLowerCase();
      const aExact = aT === qKey || aT.startsWith(qKey) ? 2 : aT.includes(qKey) ? 1 : 0;
      const bExact = bT === qKey || bT.startsWith(qKey) ? 2 : bT.includes(qKey) ? 1 : 0;
      return bExact - aExact;
    });

    const finalResult: SearchAllResult = {
      query: q,
      tracks: Array.from(trackMap.values()).slice(0, 18),
      albums: rankedAlbums.slice(0, 8),
      artists: Array.from(artistMap.values()).slice(0, 6)
    };

    searchCache.set(qKey, { timestamp: Date.now(), data: finalResult });
    return finalResult;
  },

  // Compatibility wrapper
  async search(query: string): Promise<{ query: string; tracks: Track[] }> {
    const res = await this.searchAll(query);
    return { query: res.query, tracks: res.tracks };
  },

  /**
   * Identify Movie / Album / Composer / Language from the user's playing track
   * and return movie-matched songs & similar movie soundtrack albums.
   */
  async getMovieRecommendations(seedTrack: Track | null): Promise<{
    movieTitle: string;
    composer: string;
    language: string;
    tracks: Track[];
    albums: Album[];
  } | null> {
    if (!seedTrack || !seedTrack.id) return null;

    const cleanMovie = (seedTrack.album && seedTrack.album !== 'Single' ? seedTrack.album : '').split('(')[0].trim();
    const composer = (seedTrack.composer || seedTrack.artist || '').split(/[,&]/)[0].trim();
    const language = seedTrack.language && seedTrack.language !== 'Universal' ? seedTrack.language : '';
    const cacheKey = `${seedTrack.albumId || cleanMovie || seedTrack.title}_${composer}_${language}`.toLowerCase();

    const cached = movieRecCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
      return {
        ...cached.data,
        tracks: cached.data.tracks.filter(t => t.id !== seedTrack.id)
      };
    }

    const trackMap = new Map<string, Track>();
    const albumMap = new Map<string, Album>();

    const pushTrack = (t: Track | null | undefined) => {
      if (!t || !t.id || t.id === seedTrack.id) return;
      if (!trackMap.has(t.id)) trackMap.set(t.id, t);
    };
    const pushAlbum = (a: Album | null | undefined) => {
      if (!a || !a.id) return;
      if (!albumMap.has(a.id)) albumMap.set(a.id, a);
    };

    const tasks: Promise<void>[] = [];

    // 1. Fetch full soundtrack tracks from the exact movie/album being played
    if (cleanMovie || seedTrack.albumId) {
      tasks.push(
        this.getAlbumDetails(seedTrack.albumId || '', cleanMovie)
          .then(alb => {
            if (alb) {
              pushAlbum(alb);
              (alb.tracks || []).forEach(pushTrack);
            }
          })
          .catch(() => {})
      );
    }

    // 2. Fetch related movies & songs by the movie's composer/artist & language
    const discoveryQuery = [composer, language, 'movie songs'].filter(Boolean).join(' ').trim();
    if (discoveryQuery) {
      tasks.push(
        this.searchAll(discoveryQuery)
          .then(res => {
            (res.albums || []).forEach(pushAlbum);
            (res.tracks || []).forEach(pushTrack);
          })
          .catch(() => {})
      );
    }

    // 3. Also query similar movie vibe if movie title exists
    if (cleanMovie) {
      tasks.push(
        queryUrlSafely(
          `https://www.jiosaavn.com/api.php?__call=search.getAlbumResults&_format=json&_marker=0&n=6&p=1&q=${encodeURIComponent(
            composer || cleanMovie
          )}`,
          4000
        )
          .then(d => {
            for (const item of d?.results || []) {
              pushAlbum(mapSaavnAlbum(item));
            }
          })
          .catch(() => {})
      );
    }

    await Promise.allSettled(tasks);

    const payload = {
      movieTitle: cleanMovie || seedTrack.title,
      composer,
      language,
      tracks: Array.from(trackMap.values()).slice(0, 16),
      albums: Array.from(albumMap.values()).slice(0, 10)
    };

    movieRecCache.set(cacheKey, { timestamp: Date.now(), data: payload });
    return payload;
  },

  async getDynamicSuggestions(partialQuery: string = ''): Promise<string[]> {
    const q = partialQuery.trim();
    if (!q) {
      // Dynamic suggestions from live home charts — NO hardcoded array!
      const feed = this.getCachedFeedSnapshot() || (await this.getHomeFeed());
      const out = new Set<string>();
      for (const a of (feed?.trendingAlbums || []).slice(0, 5)) {
        if (a?.title) out.add(a.title);
      }
      for (const t of [
        ...(feed?.trendingTelugu || []).slice(0, 3),
        ...(feed?.trendingHindi || []).slice(0, 3),
        ...(feed?.trendingEnglish || []).slice(0, 2)
      ]) {
        if (t?.title) out.add(t.title);
      }
      return Array.from(out).slice(0, 10);
    }

    const auto = await queryUrlSafely(
      `https://www.jiosaavn.com/api.php?__call=autocomplete.get&_format=json&_marker=0&cc=in&includeMetaTags=1&query=${encodeURIComponent(q)}`,
      2500
    );
    const terms = new Set<string>();
    for (const a of auto?.albums?.data || []) if (a.title) terms.add(decodeHtml(a.title));
    for (const s of auto?.songs?.data || []) if (s.title) terms.add(decodeHtml(s.title));
    for (const ar of auto?.artists?.data || []) if (ar.title || ar.name) terms.add(decodeHtml(ar.title || ar.name));
    return Array.from(terms).slice(0, 8);
  },

  async getAlbumDetails(albumId: string, titleHint: string = ''): Promise<Album | null> {
    const cleanId = String(albumId || '').trim();
    const cacheKey = cleanId || titleHint.toLowerCase();
    const cached = albumCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
      return cached.data;
    }

    let rawNumericId = cleanId.replace(/^saavn-alb-/, '').replace(/^alb-/, '');
    if (!/^\d+$/.test(rawNumericId)) {
      // Lookup album ID dynamically by title
      const searchTerm = titleHint || rawNumericId.replace(/^name-/, '').replace(/-/g, ' ');
      const albs = await queryUrlSafely(
        `https://www.jiosaavn.com/api.php?__call=search.getAlbumResults&_format=json&_marker=0&n=3&p=1&q=${encodeURIComponent(
          decodeURIComponent(searchTerm)
        )}`,
        4000
      );
      const firstId = albs?.results?.[0]?.albumid || albs?.results?.[0]?.id;
      if (firstId) rawNumericId = String(firstId);
    }

    if (/^\d+$/.test(rawNumericId)) {
      const data = await queryUrlSafely(
        `https://www.jiosaavn.com/api.php?__call=content.getAlbumDetails&_format=json&_marker=0&albumid=${encodeURIComponent(
          rawNumericId
        )}`,
        5000
      );
      if (data && (data.title || data.name || Array.isArray(data.songs))) {
        const tracks = (data.songs || []).map(mapSaavnSong).filter(Boolean) as Track[];
        const albumObj: Album = {
          id: `saavn-alb-${data.albumid || rawNumericId}`,
          saavnAlbumId: String(data.albumid || rawNumericId),
          title: decodeHtml(data.title || data.name || titleHint),
          artist: decodeHtml(data.primary_artists || data.music || tracks[0]?.artist || 'Various Artists'),
          composer: decodeHtml(data.music || data.primary_artists || ''),
          artwork: upgradeArtwork(data.image) || tracks[0]?.artwork || '/logo.png',
          releaseYear: parseInt(data.year, 10) || tracks[0]?.releaseYear,
          releaseDate: data.release_date || undefined,
          language: decodeHtml(data.language || tracks[0]?.language || ''),
          totalTracks: tracks.length,
          tracks
        };
        albumCache.set(cacheKey, { timestamp: Date.now(), data: albumObj });
        albumCache.set(albumObj.id, { timestamp: Date.now(), data: albumObj });
        return albumObj;
      }
    }

    // Backend fallback
    try {
      const host = getApiHost();
      const srv = await queryUrlSafely(
        `${host}/api/catalog/album/${encodeURIComponent(cleanId)}?title=${encodeURIComponent(titleHint)}`,
        3500
      );
      if (srv && srv.title) {
        albumCache.set(cacheKey, { timestamp: Date.now(), data: srv });
        return srv;
      }
    } catch (e) { }

    return null;
  },

  async getArtistDetails(artistId: string, nameHint: string = ''): Promise<Artist | null> {
    const cacheKey = artistId || nameHint.toLowerCase();
    const cached = artistCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
      return cached.data;
    }

    let rawId = String(artistId || '').replace(/^saavn-art-/, '');
    if (!/^\d+$/.test(rawId) && nameHint) {
      const res = await queryUrlSafely(
        `https://www.jiosaavn.com/api.php?__call=search.getArtistResults&_format=json&_marker=0&n=2&p=1&q=${encodeURIComponent(nameHint)}`,
        4000
      );
      if (res?.results?.[0]?.id) rawId = String(res.results[0].id);
    }

    if (/^\d+$/.test(rawId)) {
      const data = await queryUrlSafely(
        `https://www.jiosaavn.com/api.php?__call=artist.getArtistPageDetails&_format=json&_marker=0&artistId=${encodeURIComponent(
          rawId
        )}&n_song=15&n_album=8`,
        5000
      );
      if (data && data.name) {
        const rawSongs = Array.isArray(data.topSongs?.songs)
          ? data.topSongs.songs
          : Array.isArray(data.topSongs)
            ? data.topSongs
            : [];
        const rawAlbums = Array.isArray(data.topAlbums?.albums)
          ? data.topAlbums.albums
          : Array.isArray(data.topAlbums)
            ? data.topAlbums
            : [];
        const topTracks = rawSongs.map(mapSaavnSong).filter(Boolean) as Track[];
        const topAlbums = rawAlbums.map(mapSaavnAlbum).filter(Boolean) as Album[];
        const artistObj: Artist = {
          id: `saavn-art-${data.artistId || rawId}`,
          saavnArtistId: String(data.artistId || rawId),
          name: decodeHtml(data.name),
          artwork: upgradeArtwork(data.image) || topTracks[0]?.artwork || '/logo.png',
          dominantLanguage: decodeHtml(data.dominantLanguage || ''),
          topTracks,
          topAlbums
        };
        artistCache.set(cacheKey, { timestamp: Date.now(), data: artistObj });
        return artistObj;
      }
    }

    return null;
  },

  async getLyrics(track: Track): Promise<SyncedLyrics> {
    const host = getApiHost();
    try {
      const data = await queryUrlSafely(
        `${host}/api/lyrics/${encodeURIComponent(track.id)}?title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(
          track.artist
        )}`,
        2500
      );
      if (data) return data;
    } catch (e) { }

    return {
      trackId: track.id,
      title: track.title,
      artist: track.artist,
      isSynced: false,
      lines: [
        { time: 0, text: `${track.title} — ${track.artist}` },
        { time: 5, text: track.album ? `Album: ${track.album}` : 'Lyrics currently unavailable for this track.' }
      ]
    };
  },

  async importPlaylist(url: string): Promise<any> {
    const cleanUrl = url.trim();
    try {
      const { playlistImporter } = await import('./playlistImporter');
      const imported = await playlistImporter.importPlaylist(cleanUrl);
      if (imported && imported.tracks && imported.tracks.length > 0) {
        return imported;
      }
    } catch (clientErr) { }

    try {
      const host = getApiHost();
      const res = await fetch(`${host}/api/catalog/import-playlist`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ url: cleanUrl })
      });
      if (res.ok) return await res.json();
    } catch (e) { }

    throw new Error('Unable to import playlist. Please verify the link is public and try again.');
  },

  resolveTrackStream(track: { id?: string; saavnId?: string; title: string; artist: string }, forceRefresh: boolean = false) {
    return resolveTrackStream(track, forceRefresh);
  },

  // --- Backend Behavior, Personalized Recommendations, Likes, Playlists & Queue Sync ---
  async recordBehaviorEvent(payload: {
    type: 'play' | 'progress' | 'skip';
    track: Track;
    durationListened?: number;
    completionRate?: number;
    skipped?: boolean;
  }) {
    try {
      const host = getApiHost();
      fetch(`${host}/api/recommendations/event`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload)
      }).catch(() => {});
    } catch (e) { }
  },

  async recordSearchEvent(query: string, meta?: { type?: string; matchedAlbum?: string; matchedArtist?: string; language?: string }) {
    try {
      const host = getApiHost();
      fetch(`${host}/api/library/searches`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ query, ...(meta || {}) })
      }).catch(() => {});
    } catch (e) { }
  },

  async syncLike(track: Track, liked: boolean) {
    try {
      const host = getApiHost();
      if (liked) {
        fetch(`${host}/api/library/likes`, {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({ track })
        }).catch(() => {});
      } else {
        fetch(`${host}/api/library/likes/${encodeURIComponent(track.id)}`, {
          method: 'DELETE',
          headers: getAuthHeaders()
        }).catch(() => {});
      }
    } catch (e) { }
  },

  async syncQueue(queueState: {
    currentTrack: Track | null;
    queue: Track[];
    historyQueue: Track[];
    playbackSource: string | null;
    shuffle: boolean;
    repeatMode: string;
  }) {
    try {
      const host = getApiHost();
      fetch(`${host}/api/library/queue`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify(queueState)
      }).catch(() => {});
    } catch (e) { }
  },

  async fetchPersonalizedFeed() {
    try {
      const host = getApiHost();
      const data = await queryUrlSafely(`${host}/api/recommendations/personalized`, 3500, getAuthHeaders());
      if (data && (data.madeForYou || data.trendingTelugu)) return data;
    } catch (e) { }
    return null;
  },

  async fetchServerPlaylists(): Promise<Playlist[] | null> {
    try {
      const host = getApiHost();
      const data = await queryUrlSafely(`${host}/api/library/playlists`, 3000, getAuthHeaders());
      if (Array.isArray(data)) return data;
    } catch (e) { }
    return null;
  },

  async loginWithGoogle(payload: { credential?: string; accessToken?: string; googleEmail?: string; displayName?: string; avatarUrl?: string; googleId?: string }) {
    const host = getApiHost();
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`${host}/api/auth/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      clearTimeout(timer);
      if (res.ok) return await res.json();
    } catch (e) { }

    if (payload.credential) {
      const decoded = parseJwtPayload(payload.credential);
      if (decoded && decoded.email) {
        return {
          user: {
            id: 'usr-g-' + (decoded.sub || String(decoded.email).toLowerCase().replace(/[^a-z0-9]/g, '_')),
            email: decoded.email,
            displayName: decoded.name || decoded.given_name || decoded.email.split('@')[0],
            avatarUrl: decoded.picture || payload.avatarUrl || '',
            isGoogleAccount: true,
            preferredLanguages: []
          },
          token: 'melodyx-jwt-' + Date.now()
        };
      }
    }

    if (payload.accessToken) {
      try {
        let ures = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
          headers: { Authorization: `Bearer ${payload.accessToken}` }
        });
        if (!ures.ok) {
          ures = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
            headers: { Authorization: `Bearer ${payload.accessToken}` }
          });
        }
        if (ures.ok) {
          const info = await ures.json();
          if (info.email) {
            return {
              user: {
                id: 'usr-g-' + (info.sub || info.id || info.email.toLowerCase().replace(/[^a-z0-9]/g, '_')),
                email: info.email,
                displayName: info.name || info.given_name || info.email.split('@')[0],
                avatarUrl: info.picture || '',
                isGoogleAccount: true,
                preferredLanguages: []
              },
              token: 'melodyx-jwt-' + Date.now()
            };
          }
        }
      } catch (err) { }
    }

    if (payload.googleEmail) {
      const email = payload.googleEmail.trim().toLowerCase();
      const stableId = payload.googleId || email.replace(/[^a-z0-9]/g, '_');
      return {
        user: {
          id: 'usr-g-' + stableId,
          email,
          displayName: payload.displayName || email.split('@')[0],
          avatarUrl: payload.avatarUrl || '',
          isGoogleAccount: true,
          preferredLanguages: []
        },
        token: 'melodyx-jwt-' + Date.now()
      };
    }

    throw new Error('Google authentication verification failed. Please try again.');
  },

  async getCurrentUser(token: string): Promise<any> {
    if (!token) return null;
    const host = getApiHost();
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`${host}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal
      });
      clearTimeout(timer);
      if (res.ok) return await res.json();
    } catch (e) { }
    return null;
  },

  async getGoogleConfig() {
    try {
      const host = getApiHost();
      const data = await queryUrlSafely(`${host}/api/auth/google-config`, 2000);
      if (data) return data;
    } catch (e) { }
    return {
      clientId: '631547173450-22lcvhvb8rq7lbsqsi3smucidv2mluh9.apps.googleusercontent.com',
      androidClientId: '631547173450-22lcvhvb8rq7lbsqsi3smucidv2mluh9.apps.googleusercontent.com',
      webClientId: '631547173450-qhn4t4kvqcsrokeih374q9d8kipnrlla.apps.googleusercontent.com',
      projectId: 'second-zephyr-468711-r5',
      projectNumber: '631547173450'
    };
  },

  async checkForUpdates(currentVersion: string = '2.3.0', currentVersionCode: number = 4) {
    try {
      const host = getApiHost();
      const data = await queryUrlSafely(
        `${host}/api/updates/check?version=${encodeURIComponent(currentVersion)}&versionCode=${currentVersionCode}`,
        8000
      );
      if (data) {
        if (data.apkDownloadUrl && data.apkDownloadUrl.startsWith('/')) data.apkDownloadUrl = `${host}${data.apkDownloadUrl}`;
        if (data.downloadUrl && data.downloadUrl.startsWith('/')) data.downloadUrl = `${host}${data.downloadUrl}`;
        return data;
      }
    } catch (e) { }
    return {
      isUpdateAvailable: false,
      clientVersion: currentVersion,
      clientVersionCode: currentVersionCode,
      latestVersion: currentVersion,
      latestVersionCode: currentVersionCode,
      title: 'Melody X',
      releaseNotes: '',
      changelog: [],
      apkDownloadUrl: '',
      downloadUrl: '',
      mandatoryUpdate: false,
      checkedAt: new Date().toISOString()
    };
  }
};

function getScopedPlaylistKey(): string {
  try {
    const uid = useAuthStore.getState().user?.id;
    if (uid) return `melodyx_u_${uid}_custom_playlists`;
  } catch (e) { }
  return 'melodyx_custom_playlists';
}

export const playlistStorage = {
  getPlaylists(): Playlist[] {
    try {
      const scopedKey = getScopedPlaylistKey();
      const raw =
        localStorage.getItem(scopedKey) ||
        localStorage.getItem('melodyx_custom_playlists') ||
        localStorage.getItem('soundwave_custom_playlists');
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  },

  savePlaylist(playlist: Playlist): Playlist[] {
    try {
      const current = this.getPlaylists();
      const exists = current.some(p => p.id === playlist.id);
      const updated = [playlist, ...current.filter(p => p.id !== playlist.id)];
      localStorage.setItem(getScopedPlaylistKey(), JSON.stringify(updated));

      // Sync to backend cleanly
      const host = getApiHost();
      if (exists) {
        fetch(`${host}/api/library/playlists/${encodeURIComponent(playlist.id)}`, {
          method: 'PUT',
          headers: getAuthHeaders(),
          body: JSON.stringify({
            title: playlist.title,
            description: playlist.description,
            coverUrl: playlist.coverUrl,
            tracks: playlist.tracks
          })
        }).catch(() => {});
      } else {
        fetch(`${host}/api/library/playlists`, {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify(playlist)
        }).catch(() => {});
      }
      return updated;
    } catch (e) {
      return [];
    }
  },

  updatePlaylist(playlistId: string, updates: Partial<Playlist>): Playlist[] {
    const current = this.getPlaylists();
    const updated = current.map(pl => {
      if (pl.id !== playlistId) return pl;
      return {
        ...pl,
        ...updates,
        trackCount: Array.isArray(updates.tracks) ? updates.tracks.length : pl.tracks?.length || pl.trackCount || 0,
        updatedAt: new Date().toISOString()
      };
    });
    try {
      localStorage.setItem(getScopedPlaylistKey(), JSON.stringify(updated));
      const host = getApiHost();
      fetch(`${host}/api/library/playlists/${encodeURIComponent(playlistId)}`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify(updates)
      }).catch(() => {});
    } catch (e) { }
    return updated;
  },

  removeTrackFromPlaylist(playlistId: string, trackId: string): Playlist[] {
    const current = this.getPlaylists();
    const updated = current.map(pl => {
      if (pl.id !== playlistId) return pl;
      const newTracks = (pl.tracks || []).filter(t => t.id !== trackId);
      return { ...pl, tracks: newTracks, trackCount: newTracks.length, updatedAt: new Date().toISOString() };
    });
    try {
      localStorage.setItem(getScopedPlaylistKey(), JSON.stringify(updated));
      const host = getApiHost();
      fetch(`${host}/api/library/playlists/${encodeURIComponent(playlistId)}/tracks/${encodeURIComponent(trackId)}`, {
        method: 'DELETE',
        headers: getAuthHeaders()
      }).catch(() => {});
    } catch (e) { }
    return updated;
  },

  reorderPlaylistTracks(playlistId: string, fromIndex: number, toIndex: number): Playlist[] {
    const current = this.getPlaylists();
    let orderedIds: string[] = [];
    const updated = current.map(pl => {
      if (pl.id !== playlistId || !Array.isArray(pl.tracks)) return pl;
      const copy = [...pl.tracks];
      if (fromIndex < 0 || fromIndex >= copy.length || toIndex < 0 || toIndex >= copy.length) return pl;
      const [moved] = copy.splice(fromIndex, 1);
      copy.splice(toIndex, 0, moved);
      orderedIds = copy.map(t => t.id);
      return { ...pl, tracks: copy, trackCount: copy.length, updatedAt: new Date().toISOString() };
    });
    try {
      localStorage.setItem(getScopedPlaylistKey(), JSON.stringify(updated));
      if (orderedIds.length > 0) {
        const host = getApiHost();
        fetch(`${host}/api/library/playlists/${encodeURIComponent(playlistId)}/reorder`, {
          method: 'PUT',
          headers: getAuthHeaders(),
          body: JSON.stringify({ trackIds: orderedIds })
        }).catch(() => {});
      }
    } catch (e) { }
    return updated;
  },

  deletePlaylist(id: string): Playlist[] {
    try {
      const current = this.getPlaylists();
      const updated = current.filter(p => p.id !== id);
      localStorage.setItem(getScopedPlaylistKey(), JSON.stringify(updated));
      const host = getApiHost();
      fetch(`${host}/api/library/playlists/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: getAuthHeaders()
      }).catch(() => {});
      return updated;
    } catch (e) {
      return [];
    }
  }
};
