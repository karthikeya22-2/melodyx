// JioSaavn Dynamic Music Catalog, Movie Soundtracks & 320kbps Studio Audio Service

const CryptoJS = require('crypto-js');

const DES_KEY = CryptoJS.enc.Utf8.parse('38346591');
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function decodeHtml(str) {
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

function upgradeArtwork(url) {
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

function isJukeboxTitle(title, duration = 0) {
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

class JioSaavnService {
  constructor() {
    this.trackCache = new Map();
    this.albumCache = new Map();
    this.artistCache = new Map();
    this.launchCache = new Map();
    this.CACHE_TTL_MS = 20 * 60 * 1000;
  }

  setBounded(map, key, value, maxSize) {
    if (map.has(key)) {
      map.delete(key);
    } else if (map.size >= maxSize) {
      const oldest = map.keys().next().value;
      map.delete(oldest);
    }
    map.set(key, value);
  }

  decryptMediaUrl(encryptedUrl, has320 = true) {
    if (!encryptedUrl) return null;
    try {
      const decrypted = CryptoJS.DES.decrypt(encryptedUrl.trim(), DES_KEY, {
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

  mapSongItem(item) {
    if (!item || !item.id) return null;
    const title = decodeHtml(item.song || item.title || item.name);
    const duration = parseInt(item.duration || item.more_info?.duration, 10) || 0;
    if (!title || isJukeboxTitle(title, duration)) return null;

    const encUrl = item.encrypted_media_url || item.more_info?.encrypted_media_url;
    const has320 = item['320kbps'] === 'true' || item['320kbps'] === true || item.more_info?.['320kbps'] === 'true';
    const directAudio = this.decryptMediaUrl(encUrl, has320 !== false);

    const artist = decodeHtml(
      item.primary_artists ||
        item.singers ||
        item.music ||
        item.more_info?.artistMap?.primary_artists?.map(a => a.name).join(', ') ||
        item.more_info?.music ||
        'Artist'
    );
    const album = decodeHtml(item.album || item.more_info?.album || 'Single');
    const albumId = item.albumid || item.more_info?.album_id || '';
    const artwork = upgradeArtwork(item.image) || '/logo.png';
    const rawLang = decodeHtml(item.language || item.more_info?.language || 'Universal');
    const language = rawLang ? rawLang.charAt(0).toUpperCase() + rawLang.slice(1).toLowerCase() : 'Universal';

    const track = {
      id: `saavn-${item.id}`,
      saavnId: String(item.id),
      title,
      artist: artist || 'Artist',
      album: album || 'Single',
      albumId: albumId ? `saavn-alb-${albumId}` : undefined,
      duration: duration || 210,
      artwork,
      audioUrl: `/api/stream/play/saavn-${item.id}`,
      directStreamUrl: directAudio || undefined,
      quality: has320 ? '320kbps AAC' : '160kbps AAC',
      language,
      genre: album && album !== 'Single' ? 'Soundtrack' : 'Single',
      releaseYear: parseInt(item.year || item.more_info?.year, 10) || new Date().getFullYear(),
      composer: decodeHtml(item.music || item.more_info?.music || ''),
      isPreview: false
    };

    this.setBounded(this.trackCache, track.id, track, 500);
    return track;
  }

  mapAlbumItem(item) {
    if (!item) return null;
    const rawId = item.albumid || item.id;
    if (!rawId) return null;

    const title = decodeHtml(item.title || item.album || item.name || item.text);
    if (!title || isJukeboxTitle(title)) return null;

    const musicList = Array.isArray(item.Artist?.music)
      ? item.Artist.music.map(m => m.name).join(', ')
      : '';
    const artist = decodeHtml(
      item.music ||
        item.primary_artists ||
        musicList ||
        item.more_info?.music ||
        item.subtitle ||
        'Various Artists'
    );

    const rawLang = decodeHtml(item.language || item.more_info?.language || '');
    const language = rawLang ? rawLang.charAt(0).toUpperCase() + rawLang.slice(1).toLowerCase() : undefined;

    return {
      id: `saavn-alb-${rawId}`,
      saavnAlbumId: String(rawId),
      title,
      artist: artist || 'Various Artists',
      composer: decodeHtml(item.music || musicList || ''),
      artwork: upgradeArtwork(item.image) || '/logo.png',
      releaseYear: parseInt(item.year || item.more_info?.year, 10) || undefined,
      releaseDate: item.release_date || item.more_info?.release_date || undefined,
      language,
      totalTracks: parseInt(item.song_count || item.more_info?.song_count, 10) || undefined,
      permaUrl: item.perma_url || item.url || undefined
    };
  }

  async fetchJson(url, timeoutMs = 4500, headers = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
          ...headers
        }
      });
      if (!response.ok) return null;
      return await response.json();
    } catch (err) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async searchTracks(query, limit = 15) {
    if (!query || !query.trim()) return [];
    const url = `https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&q=${encodeURIComponent(
      query.trim()
    )}&p=1&n=${limit}`;
    const data = await this.fetchJson(url, 4500);
    const results = data?.results || [];
    const mapped = [];
    for (const item of results) {
      const track = this.mapSongItem(item);
      if (track) mapped.push(track);
    }
    return mapped;
  }

  async searchAlbums(query, limit = 10) {
    if (!query || !query.trim()) return [];
    const cleanQ = query.trim();

    const [albumRes, autoRes] = await Promise.all([
      this.fetchJson(
        `https://www.jiosaavn.com/api.php?__call=search.getAlbumResults&_format=json&_marker=0&n=${limit}&p=1&q=${encodeURIComponent(
          cleanQ
        )}`,
        4500
      ),
      this.fetchJson(
        `https://www.jiosaavn.com/api.php?__call=autocomplete.get&_format=json&_marker=0&cc=in&includeMetaTags=1&query=${encodeURIComponent(
          cleanQ
        )}`,
        3500
      )
    ]);

    const seen = new Set();
    const albums = [];

    const pushAlbum = raw => {
      const alb = this.mapAlbumItem(raw);
      if (!alb) return;
      const key = alb.saavnAlbumId || alb.title.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        albums.push(alb);
      }
    };

    // Prioritize top matching albums from autocomplete first (usually the exact movie soundtrack!)
    for (const item of autoRes?.albums?.data || []) {
      pushAlbum(item);
    }
    for (const item of albumRes?.results || []) {
      pushAlbum(item);
    }

    return albums.slice(0, limit);
  }

  async getAlbumDetails(albumId) {
    if (!albumId) return null;
    const rawId = String(albumId).replace(/^saavn-alb-/, '').replace(/^alb-/, '');
    const cacheKey = `alb-${rawId}`;
    const cached = this.albumCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < this.CACHE_TTL_MS) {
      return cached.data;
    }

    const url = `https://www.jiosaavn.com/api.php?__call=content.getAlbumDetails&_format=json&_marker=0&albumid=${encodeURIComponent(
      rawId
    )}`;
    const data = await this.fetchJson(url, 5000);
    if (!data || (!data.title && !data.name && !Array.isArray(data.songs))) {
      return null;
    }

    const tracks = (data.songs || []).map(s => this.mapSongItem(s)).filter(Boolean);
    const albumArt = upgradeArtwork(data.image) || tracks[0]?.artwork || '/logo.png';
    const rawLang = decodeHtml(data.language || tracks[0]?.language || '');
    const language = rawLang ? rawLang.charAt(0).toUpperCase() + rawLang.slice(1).toLowerCase() : undefined;

    const albumObj = {
      id: `saavn-alb-${data.albumid || rawId}`,
      saavnAlbumId: String(data.albumid || rawId),
      title: decodeHtml(data.title || data.name),
      artist: decodeHtml(data.primary_artists || data.music || tracks[0]?.artist || 'Various Artists'),
      composer: decodeHtml(data.music || data.primary_artists || ''),
      artwork: albumArt,
      releaseYear: parseInt(data.year, 10) || tracks[0]?.releaseYear,
      releaseDate: data.release_date || undefined,
      language,
      totalTracks: tracks.length,
      tracks
    };

    this.setBounded(this.albumCache, cacheKey, { ts: Date.now(), data: albumObj }, 200);
    return albumObj;
  }

  async searchArtists(query, limit = 6) {
    if (!query || !query.trim()) return [];
    const url = `https://www.jiosaavn.com/api.php?__call=search.getArtistResults&_format=json&_marker=0&n=${limit}&p=1&q=${encodeURIComponent(
      query.trim()
    )}`;
    const data = await this.fetchJson(url, 4000);
    const results = data?.results || [];
    return results
      .filter(a => a && a.id && a.name)
      .map(a => ({
        id: `saavn-art-${a.id}`,
        saavnArtistId: String(a.id),
        name: decodeHtml(a.name),
        artwork: upgradeArtwork(a.image) || '/logo.png',
        role: decodeHtml(a.role || 'Artist'),
        isFollowed: Boolean(a.isFollowed)
      }));
  }

  async getArtistDetails(artistId) {
    if (!artistId) return null;
    const rawId = String(artistId).replace(/^saavn-art-/, '');
    const cacheKey = `art-${rawId}`;
    const cached = this.artistCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < this.CACHE_TTL_MS) {
      return cached.data;
    }

    const url = `https://www.jiosaavn.com/api.php?__call=artist.getArtistPageDetails&_format=json&_marker=0&artistId=${encodeURIComponent(
      rawId
    )}&n_song=15&n_album=8`;
    const data = await this.fetchJson(url, 5000);
    if (!data || !data.name) return null;

    const rawSongs = Array.isArray(data.topSongs?.songs) ? data.topSongs.songs : Array.isArray(data.topSongs) ? data.topSongs : [];
    const rawAlbums = Array.isArray(data.topAlbums?.albums) ? data.topAlbums.albums : Array.isArray(data.topAlbums) ? data.topAlbums : [];

    const topTracks = rawSongs.map(s => this.mapSongItem(s)).filter(Boolean);
    const topAlbums = rawAlbums.map(a => this.mapAlbumItem(a)).filter(Boolean);

    const artistObj = {
      id: `saavn-art-${data.artistId || rawId}`,
      saavnArtistId: String(data.artistId || rawId),
      name: decodeHtml(data.name),
      artwork: upgradeArtwork(data.image) || topTracks[0]?.artwork || '/logo.png',
      dominantLanguage: decodeHtml(data.dominantLanguage || ''),
      topTracks,
      topAlbums
    };

    this.setBounded(this.artistCache, cacheKey, { ts: Date.now(), data: artistObj }, 150);
    return artistObj;
  }

  async getAutocomplete(query) {
    if (!query || !query.trim()) return { songs: [], albums: [], artists: [] };
    const url = `https://www.jiosaavn.com/api.php?__call=autocomplete.get&_format=json&_marker=0&cc=in&includeMetaTags=1&query=${encodeURIComponent(
      query.trim()
    )}`;
    const data = await this.fetchJson(url, 3000);
    if (!data) return { songs: [], albums: [], artists: [] };

    const songs = (data.songs?.data || []).map(s => ({
      id: `saavn-${s.id}`,
      title: decodeHtml(s.title),
      artist: decodeHtml(s.more_info?.singers || s.more_info?.primary_artists || s.description || ''),
      album: decodeHtml(s.album || ''),
      artwork: upgradeArtwork(s.image)
    }));
    const albums = (data.albums?.data || []).map(a => this.mapAlbumItem(a)).filter(Boolean);
    const artists = (data.artists?.data || []).map(a => ({
      id: `saavn-art-${a.id}`,
      name: decodeHtml(a.title || a.name),
      artwork: upgradeArtwork(a.image)
    }));
    return { songs, albums, artists };
  }

  async getPlaylistDetails(listId) {
    if (!listId) return [];
    const url = `https://www.jiosaavn.com/api.php?__call=playlist.getDetails&_format=json&_marker=0&listid=${encodeURIComponent(
      listId
    )}`;
    const data = await this.fetchJson(url, 4500);
    const songs = data?.songs || [];
    return songs.map(s => this.mapSongItem(s)).filter(Boolean);
  }

  async getLaunchDataByLanguage(lang = 'telugu') {
    const key = String(lang || 'telugu').toLowerCase();
    const cached = this.launchCache.get(key);
    if (cached && Date.now() - cached.ts < this.CACHE_TTL_MS) {
      return cached.data;
    }

    const url =
      'https://www.jiosaavn.com/api.php?__call=webapi.getLaunchData&api_version=4&_format=json&_marker=0&ctx=web6dot0';
    const data = await this.fetchJson(url, 5000, { Cookie: `L=${encodeURIComponent(key)}` });
    if (!data) return null;

    const albums = [];
    const seenAlb = new Set();
    const playlists = [];

    for (const item of [...(data.new_trending || []), ...(data.new_albums || [])]) {
      if (item.type === 'album' && item.id) {
        const alb = this.mapAlbumItem({
          albumid: item.id,
          title: item.title,
          image: item.image,
          year: item.year,
          language: item.language || key,
          music: item.subtitle || item.more_info?.music,
          more_info: item.more_info
        });
        if (alb && !seenAlb.has(alb.id)) {
          seenAlb.add(alb.id);
          albums.push(alb);
        }
      } else if (item.type === 'playlist' && item.id) {
        playlists.push({ id: item.id, title: decodeHtml(item.title), image: upgradeArtwork(item.image) });
      }
    }

    for (const chart of [...(data.charts || []), ...(data.top_playlists || [])]) {
      if (chart.id && (chart.type === 'playlist' || chart.listid)) {
        playlists.push({ id: chart.id || chart.listid, title: decodeHtml(chart.title), image: upgradeArtwork(chart.image) });
      }
    }

    // Fetch live tracks from top chart playlist & top 2 trending albums dynamically
    let tracks = [];
    const fetchTasks = [];
    if (playlists[0]?.id) {
      fetchTasks.push(this.getPlaylistDetails(playlists[0].id));
    }
    for (const alb of albums.slice(0, 3)) {
      fetchTasks.push(this.getAlbumDetails(alb.saavnAlbumId).then(d => d?.tracks || []));
    }

    const settled = await Promise.allSettled(fetchTasks);
    const seenTrackIds = new Set();
    for (const res of settled) {
      if (res.status === 'fulfilled' && Array.isArray(res.value)) {
        for (const t of res.value) {
          if (t && t.id && !seenTrackIds.has(t.id)) {
            seenTrackIds.add(t.id);
            tracks.push(t);
          }
        }
      }
    }

    // If launch playlist/albums yielded few tracks, run a dynamic language trending query
    if (tracks.length < 8) {
      const searchQ = key === 'english' ? 'top english hits 2025 2026' : `trending ${key} songs`;
      const extra = await this.searchTracks(searchQ, 12);
      for (const t of extra) {
        if (!seenTrackIds.has(t.id)) {
          seenTrackIds.add(t.id);
          tracks.push(t);
        }
      }
    }

    const result = {
      language: key.charAt(0).toUpperCase() + key.slice(1),
      tracks: tracks.slice(0, 20),
      albums: albums.slice(0, 12),
      playlists: playlists.slice(0, 8)
    };

    this.launchCache.set(key, { ts: Date.now(), data: result });
    return result;
  }

  async getTrackDetails(trackId) {
    if (this.trackCache.has(trackId)) {
      return this.trackCache.get(trackId);
    }
    const saavnId = String(trackId).replace('saavn-', '').replace('js_', '').replace('js-', '');
    const url = `https://www.jiosaavn.com/api.php?__call=song.getDetails&_format=json&_marker=0&pids=${encodeURIComponent(
      saavnId
    )}`;
    const data = await this.fetchJson(url, 4500);
    if (!data) return null;

    const item = data.songs?.[0] || data[saavnId] || Object.values(data)[0];
    if (!item || typeof item !== 'object') return null;

    const mapped = this.mapSongItem(item);
    if (mapped) {
      mapped.id = trackId;
      this.trackCache.set(trackId, mapped);
    }
    return mapped;
  }

  async resolveAudioStream(title, artist) {
    const q = `${title} ${artist}`.trim();
    const tracks = await this.searchTracks(q, 3);
    const top = tracks[0];
    if (top && top.directStreamUrl) {
      return {
        directUrl: top.directStreamUrl,
        duration: top.duration,
        source: `JioSaavn ${top.quality || '320kbps AAC'}`,
        track: top
      };
    }
    return null;
  }
}

module.exports = new JioSaavnService();
