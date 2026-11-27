// Dynamic Music Catalog Service (Zero Hardcoded Songs or Static Albums)

const ytSearch = require('yt-search');
const spotifyService = require('./spotifyService');
const jioSaavnService = require('./jioSaavnService');

function cleanString(str) {
  return (str || '')
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanSongTitle(title) {
  return (title || '')
    .replace(/\(.*?\)/g, '')
    .replace(/\[.*?\]/g, '')
    .replace(/\b(official|audio|video|lyrics|lyric|full song|song|4k|hd|remastered|promo|track)\b/gi, '')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isJukeboxOrCompilation(title, duration) {
  const t = (title || '').toLowerCase();
  const jukeboxKeywords = [
    'jukebox',
    'audio jukebox',
    'video jukebox',
    'full album',
    'all songs',
    'all song',
    'non stop',
    'nonstop',
    'mega jukebox',
    'album songs',
    'jukebox songs',
    'hit songs collection',
    'full movie songs',
    'songs mashup'
  ];
  if (jukeboxKeywords.some(kw => t.includes(kw))) return true;
  if (duration && duration > 660) return true;
  return false;
}

function scoreTrackRelevance(track, query) {
  const q = cleanString(query);
  if (!q) return 50;
  if (!q.includes('jukebox') && isJukeboxOrCompilation(track.title, track.duration)) {
    return 0;
  }

  const qTokens = q.split(' ').filter(Boolean);
  const rawTitle = cleanString(track.title);
  const cleanTitle = cleanSongTitle(track.title).toLowerCase();
  const rawArtist = cleanString(track.artist);
  const album = cleanString(track.album);

  let score = 0;

  if (cleanTitle === q || rawTitle === q) {
    score += 130;
  } else if (cleanTitle.startsWith(q) || q.startsWith(cleanTitle)) {
    score += 95;
  } else if (cleanTitle.includes(q)) {
    score += 75;
  }

  if (album && (album === q || album.startsWith(q))) {
    score += 90; // Strong boost when user searches a movie/album name!
  } else if (album && album.includes(q)) {
    score += 65;
  }

  const artistMatches = qTokens.filter(tok => rawArtist.includes(tok));
  const titleMatches = qTokens.filter(tok => cleanTitle.includes(tok));
  const albumMatches = qTokens.filter(tok => album.includes(tok));

  if (artistMatches.length > 0 && titleMatches.length > 0) {
    score += 120;
  } else if (rawArtist === q || rawArtist.includes(q)) {
    score += 80;
  }

  const matchedTokens = qTokens.filter(
    tok => rawTitle.includes(tok) || rawArtist.includes(tok) || album.includes(tok)
  );
  const matchRatio = matchedTokens.length / (qTokens.length || 1);
  if (matchRatio < 0.35 && score < 50 && albumMatches.length === 0) {
    return 0;
  }
  score += Math.round(matchRatio * 35);

  if (track.id && track.id.startsWith('saavn-')) {
    score += 25; // Prefer 320kbps studio metadata over scraped videos
  }

  if (!q.includes('cover') && rawTitle.includes('cover')) score -= 60;
  if (!q.includes('reaction') && rawTitle.includes('reaction')) score -= 80;
  if (!q.includes('karaoke') && rawTitle.includes('karaoke')) score -= 60;
  if (!q.includes('lofi') && !q.includes('slowed') && (rawTitle.includes('lofi') || rawTitle.includes('slowed'))) score -= 25;

  return score;
}

function rankAndDeduplicateTracks(tracks, query, maxResults = 15) {
  const scored = tracks
    .map(t => ({ track: t, score: scoreTrackRelevance(t, query) }))
    .filter(item => item.score >= 30)
    .sort((a, b) => b.score - a.score);

  const results = [];
  const seenSignatures = new Set();

  for (const item of scored) {
    const normTitle = cleanSongTitle(item.track.title).slice(0, 18);
    const normArtist = cleanString(item.track.artist).split(' ')[0] || '';
    const sig = `${normTitle}_${normArtist}`;
    if (seenSignatures.has(sig)) continue;
    seenSignatures.add(sig);
    results.push(item.track);
    if (results.length >= maxResults) break;
  }

  return results;
}

function rankAndDeduplicateAlbums(albums, query, maxResults = 8) {
  const q = cleanString(query);
  const scored = albums
    .map(alb => {
      const title = cleanString(alb.title);
      const artist = cleanString(alb.artist);
      let score = 0;
      if (title === q) score += 150;
      else if (title.startsWith(q)) score += 110;
      else if (title.includes(q)) score += 80;
      if (artist.includes(q)) score += 50;

      // Slight preference for OST / Original Soundtracks matching query words
      const qTokens = q.split(' ').filter(Boolean);
      const matched = qTokens.filter(tok => title.includes(tok) || artist.includes(tok)).length;
      score += Math.round((matched / (qTokens.length || 1)) * 40);
      return { alb, score };
    })
    .filter(x => x.score > 20)
    .sort((a, b) => b.score - a.score);

  const seen = new Set();
  const out = [];
  for (const item of scored) {
    const key = cleanString(item.alb.title).slice(0, 22);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item.alb);
    if (out.length >= maxResults) break;
  }
  return out;
}

const searchCache = new Map();
const SEARCH_CACHE_TTL_MS = 15 * 60 * 1000;
const inFlightSearches = new Map();

let cachedHomeFeed = null;
let lastHomeFetch = 0;
let inFlightHome = null;
const HOME_CACHE_TTL_MS = 20 * 60 * 1000;

class CatalogService {
  async getHomeFeed() {
    if (cachedHomeFeed && Date.now() - lastHomeFetch < HOME_CACHE_TTL_MS) {
      return { ...cachedHomeFeed, greeting: this.getGreeting() };
    }
    if (inFlightHome) {
      return inFlightHome;
    }

    inFlightHome = (async () => {
      try {
        const [te, hi, en] = await Promise.all([
          jioSaavnService.getLaunchDataByLanguage('telugu').catch(() => null),
          jioSaavnService.getLaunchDataByLanguage('hindi').catch(() => null),
          jioSaavnService.getLaunchDataByLanguage('english').catch(() => null)
        ]);

        const trendingTelugu = te?.tracks || [];
        const trendingHindi = hi?.tracks || [];
        const trendingEnglish = en?.tracks || [];

        const albumMap = new Map();
        const teAlbs = (te?.albums || []).map(a => ({ ...a, language: a.language || 'telugu' }));
        const hiAlbs = (hi?.albums || []).map(a => ({ ...a, language: a.language || 'hindi' }));
        const enAlbs = (en?.albums || []).map(a => ({ ...a, language: a.language || 'english' }));
        const maxLen = Math.max(teAlbs.length, hiAlbs.length, enAlbs.length);
        for (let i = 0; i < maxLen; i++) {
          for (const alb of [teAlbs[i], hiAlbs[i], enAlbs[i]]) {
            if (alb && alb.id && !albumMap.has(alb.id)) {
              albumMap.set(alb.id, alb);
            }
          }
        }

        const feed = {
          greeting: this.getGreeting(),
          trendingTelugu,
          trendingHindi,
          trendingEnglish,
          trendingAlbums: Array.from(albumMap.values()).slice(0, 30),
          source: 'live-provider'
        };

        if (trendingTelugu.length > 0 || trendingHindi.length > 0 || trendingEnglish.length > 0) {
          cachedHomeFeed = feed;
          lastHomeFetch = Date.now();
        }
        return feed;
      } finally {
        inFlightHome = null;
      }
    })();

    return inFlightHome;
  }

  getGreeting() {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 12) return 'Good morning';
    if (hour >= 12 && hour < 17) return 'Good afternoon';
    return 'Good evening';
  }

  async getTrackById(id) {
    if (!id) return null;
    if (id.startsWith('sp-')) {
      const sp = spotifyService.getTrackById(id);
      if (sp) return sp;
    }
    if (id.startsWith('saavn-') || id.startsWith('js_') || id.startsWith('js-')) {
      return jioSaavnService.getTrackDetails(id);
    }
    const home = cachedHomeFeed;
    if (home) {
      const pool = [...(home.trendingTelugu || []), ...(home.trendingHindi || []), ...(home.trendingEnglish || [])];
      return pool.find(t => t.id === id) || null;
    }
    return null;
  }

  async getArtistById(id, nameHint = '') {
    if (id && id.startsWith('saavn-art-')) {
      const details = await jioSaavnService.getArtistDetails(id);
      if (details) return details;
    }
    if (nameHint || id) {
      const artists = await jioSaavnService.searchArtists(nameHint || id, 1);
      if (artists[0]?.saavnArtistId) {
        return jioSaavnService.getArtistDetails(artists[0].id);
      }
    }
    return null;
  }

  async getAlbumById(id, titleHint = '') {
    if (id && (id.startsWith('saavn-alb-') || /^\d+$/.test(String(id)))) {
      const alb = await jioSaavnService.getAlbumDetails(id);
      if (alb) return alb;
    }
    const query = titleHint || String(id || '').replace(/^alb-/, '').replace(/-/g, ' ');
    if (query) {
      const matched = await jioSaavnService.searchAlbums(query, 1);
      if (matched[0]?.saavnAlbumId) {
        return jioSaavnService.getAlbumDetails(matched[0].id);
      }
    }
    return null;
  }

  async suggest(query) {
    const q = (query || '').trim();
    if (!q) {
      const home = await this.getHomeFeed();
      const dynamicTrending = [];
      const seen = new Set();
      for (const t of [
        ...(home.trendingTelugu || []).slice(0, 4),
        ...(home.trendingHindi || []).slice(0, 3),
        ...(home.trendingEnglish || []).slice(0, 3)
      ]) {
        if (t.title && !seen.has(t.title)) {
          seen.add(t.title);
          dynamicTrending.push(t.title);
        }
      }
      for (const a of (home.trendingAlbums || []).slice(0, 4)) {
        if (a.title && !seen.has(a.title)) {
          seen.add(a.title);
          dynamicTrending.push(a.title);
        }
      }
      return { suggestions: dynamicTrending.slice(0, 12), albums: (home.trendingAlbums || []).slice(0, 6) };
    }

    const auto = await jioSaavnService.getAutocomplete(q);
    const terms = new Set();
    auto.albums.forEach(a => a.title && terms.add(a.title));
    auto.songs.forEach(s => s.title && terms.add(s.title));
    auto.artists.forEach(a => a.name && terms.add(a.name));
    return {
      suggestions: Array.from(terms).slice(0, 10),
      albums: auto.albums.slice(0, 5),
      artists: auto.artists.slice(0, 4),
      songs: auto.songs.slice(0, 5)
    };
  }

  async search(query) {
    const rawQ = (query || '').trim();
    const q = rawQ.toLowerCase();
    if (!q) {
      const home = await this.getHomeFeed();
      return {
        query: '',
        tracks: [
          ...(home.trendingTelugu || []).slice(0, 6),
          ...(home.trendingHindi || []).slice(0, 6),
          ...(home.trendingEnglish || []).slice(0, 6)
        ],
        albums: home.trendingAlbums || [],
        artists: []
      };
    }

    const cached = searchCache.get(q);
    if (cached && Date.now() - cached.timestamp < SEARCH_CACHE_TTL_MS) {
      return cached.data;
    }

    if (inFlightSearches.has(q)) {
      return inFlightSearches.get(q);
    }

    const searchExecution = (async () => {
      try {
        const saavnTracksPromise = jioSaavnService.searchTracks(rawQ, 18).catch(() => []);
        const saavnAlbumsPromise = jioSaavnService.searchAlbums(rawQ, 10).catch(() => []);
        const saavnArtistsPromise = jioSaavnService.searchArtists(rawQ, 6).catch(() => []);
        const spotifyPromise =
          spotifyService.isConfigured() && !spotifyService.isPremiumRequired
            ? spotifyService.searchTracks(rawQ, 6).catch(() => [])
            : Promise.resolve([]);

        const timeoutPromise = new Promise(resolve => setTimeout(() => resolve('TIMEOUT'), 4500));

        const settled = await Promise.race([
          Promise.allSettled([saavnTracksPromise, saavnAlbumsPromise, saavnArtistsPromise, spotifyPromise]),
          timeoutPromise.then(() => null)
        ]);

        let saavnTracks = [];
        let albums = [];
        let artists = [];
        let spotifyTracks = [];

        if (settled) {
          saavnTracks = settled[0]?.status === 'fulfilled' ? settled[0].value || [] : [];
          albums = settled[1]?.status === 'fulfilled' ? settled[1].value || [] : [];
          artists = settled[2]?.status === 'fulfilled' ? settled[2].value || [] : [];
          spotifyTracks = settled[3]?.status === 'fulfilled' ? settled[3].value || [] : [];
        }

        // Fallback to YouTube ONLY if JioSaavn returned very few results (e.g. niche international query)
        let ytTracks = [];
        if (saavnTracks.length < 3) {
          try {
            const ytRes = await Promise.race([
              ytSearch(`${rawQ} official audio`),
              new Promise(resolve => setTimeout(() => resolve(null), 2200))
            ]);
            if (ytRes?.videos) {
              ytTracks = ytRes.videos
                .filter(v => !isJukeboxOrCompilation(v.title, v.seconds))
                .slice(0, 6)
                .map(v => {
                  let title = v.title || '';
                  let artist = v.author?.name || 'Artist';
                  if (title.includes(' - ')) {
                    const parts = title.split(' - ');
                    artist = parts[0].trim();
                    title = parts[1].trim();
                  }
                  return {
                    id: `yt-${v.videoId}`,
                    videoId: v.videoId,
                    title: cleanSongTitle(title) || v.title,
                    artist,
                    album: 'Single',
                    duration: v.seconds || 210,
                    artwork: v.thumbnail || (v.videoId ? `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg` : '/logo.png'),
                    audioUrl: `/api/stream/play/yt-${v.videoId}`,
                    genre: 'Music',
                    language: 'Universal',
                    releaseYear: new Date().getFullYear(),
                    isPreview: false
                  };
                });
            }
          } catch (e) {}
        }

        const pool = [...saavnTracks, ...spotifyTracks, ...ytTracks];
        const rankedTracks = rankAndDeduplicateTracks(pool, rawQ, 15);
        const rankedAlbums = rankAndDeduplicateAlbums(albums, rawQ, 8);

        const result = {
          query: rawQ,
          tracks: rankedTracks,
          albums: rankedAlbums,
          artists: artists.slice(0, 5)
        };

        if (searchCache.size > 200) {
          const firstKey = searchCache.keys().next().value;
          searchCache.delete(firstKey);
        }
        searchCache.set(q, { timestamp: Date.now(), data: result });
        return result;
      } finally {
        inFlightSearches.delete(q);
      }
    })();

    inFlightSearches.set(q, searchExecution);
    return searchExecution;
  }
}

module.exports = new CatalogService();
