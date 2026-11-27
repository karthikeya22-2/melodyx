import { Track, Playlist, Album } from '../types';
import { useAuthStore } from '../store/useAuthStore';

function getScopedPrefix(): string {
  try {
    const userId = useAuthStore.getState().user?.id;
    if (userId) return `melodyx_u_${userId}_`;
  } catch (e) { }
  return 'melodyx_guest_';
}

function getStorageKey(base: string): string {
  return `${getScopedPrefix()}${base}`;
}

// Legacy global keys (used only if user has no scoped data yet)
const LEGACY_KEYS = {
  HISTORY: 'melodyx_listening_history',
  PLAY_COUNTS: 'melodyx_play_counts',
  SEARCH_HISTORY: 'melodyx_search_history',
  LIKED: 'melodyx_liked_ids',
  CUSTOM_PLAYLISTS: 'melodyx_custom_playlists'
};

export interface PlayCountEntry {
  count: number;
  track: Track;
  lastPlayed: number;
  totalSecondsListened: number;
  avgCompletionRate: number;
}

export interface PlayCountMap {
  [trackId: string]: PlayCountEntry;
}

export interface SkipEntry {
  trackId: string;
  title: string;
  artist: string;
  album: string;
  language?: string;
  count: number;
  lastSkipped: number;
}

export interface SkipMap {
  [trackId: string]: SkipEntry;
}

export interface RecommendationResult {
  hasEnoughHistory: boolean;
  recentlyPlayed: Track[];
  likedSongs: Track[];
  recentlyPlayedAlbums: Album[];
  madeForYou: Track[];
  recommendedForYou: Track[];
  becauseYouListenedTo: {
    seedTrack: Track;
    tracks: Track[];
  } | null;
  becauseYouLikeArtist: {
    seedArtist: string;
    tracks: Track[];
  } | null;
  discoverMore: Track[];
  recommendedAlbums: Album[];
  favorites: Track[];
  topLanguages: string[];
  topArtists: string[];
}

function splitArtists(artistStr: string): string[] {
  return String(artistStr || '')
    .split(/,|&|\bfeat\.?\b|\bft\.?\b/i)
    .map(s => s.trim())
    .filter(s => s.length > 1 && s.toLowerCase() !== 'various artists' && s.toLowerCase() !== 'artist');
}

function safeReadJson<T>(scopedBase: string, legacyKey: string | null, fallback: T): T {
  try {
    const scopedKey = getStorageKey(scopedBase);
    const raw = localStorage.getItem(scopedKey) || (legacyKey ? localStorage.getItem(legacyKey) : null);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch (e) {
    return fallback;
  }
}

function safeWriteJson(scopedBase: string, value: any): void {
  try {
    localStorage.setItem(getStorageKey(scopedBase), JSON.stringify(value));
  } catch (e) { }
}

export const recommendationEngine = {
  recordPlay(track: Track, completionRate: number = 1.0, durationListened: number = 0): void {
    if (!track || !track.id) return;
    try {
      const history = safeReadJson<Track[]>('history', LEGACY_KEYS.HISTORY, []);
      const updatedHistory = [track, ...history.filter(t => t.id !== track.id)].slice(0, 50);
      safeWriteJson('history', updatedHistory);

      const counts = safeReadJson<PlayCountMap>('play_counts', LEGACY_KEYS.PLAY_COUNTS, {});
      const prev = counts[track.id] || {
        count: 0,
        track,
        lastPlayed: Date.now(),
        totalSecondsListened: 0,
        avgCompletionRate: 1.0
      };
      const newCount = prev.count + 1;
      const newCompletion =
        (prev.avgCompletionRate * prev.count + Math.max(0, Math.min(1, completionRate))) / newCount;

      counts[track.id] = {
        count: newCount,
        track,
        lastPlayed: Date.now(),
        totalSecondsListened: prev.totalSecondsListened + Math.max(0, durationListened),
        avgCompletionRate: newCompletion
      };
      safeWriteJson('play_counts', counts);
    } catch (e) {
      console.warn('Failed to record play event:', e);
    }
  },

  recordListeningProgress(track: Track, durationListened: number, totalDuration: number): void {
    if (!track || !track.id || totalDuration <= 0) return;
    try {
      const counts = safeReadJson<PlayCountMap>('play_counts', LEGACY_KEYS.PLAY_COUNTS, {});
      const prev = counts[track.id];
      if (!prev) return;
      const rate = Math.max(0, Math.min(1, durationListened / totalDuration));
      counts[track.id] = {
        ...prev,
        track,
        totalSecondsListened: Math.max(prev.totalSecondsListened, durationListened),
        avgCompletionRate: rate
      };
      safeWriteJson('play_counts', counts);
    } catch (e) { }
  },

  recordSkip(track: Track, progressSec: number = 0, durationSec: number = 0): void {
    if (!track || !track.id) return;
    // Only treat as an active negative skip if user skipped before 40% & < 50s
    const rate = durationSec > 0 ? progressSec / durationSec : 0;
    if (progressSec > 50 || rate > 0.4) return;

    try {
      const skips = safeReadJson<SkipMap>('skips', null, {});
      const prev = skips[track.id] || {
        trackId: track.id,
        title: track.title,
        artist: track.artist,
        album: track.album,
        language: track.language,
        count: 0,
        lastSkipped: Date.now()
      };
      skips[track.id] = {
        ...prev,
        count: prev.count + 1,
        lastSkipped: Date.now()
      };
      safeWriteJson('skips', skips);
    } catch (e) { }
  },

  getSkipCounts(): SkipMap {
    return safeReadJson<SkipMap>('skips', null, {});
  },

  getRecentlyPlayed(fallbackCatalog: Track[] = []): Track[] {
    const history = safeReadJson<Track[]>('history', LEGACY_KEYS.HISTORY, []);
    if (!Array.isArray(history)) return [];
    return history.map(h => fallbackCatalog.find(c => c.id === h.id) || h);
  },

  saveSearchResults(tracks: Track[], albums: Album[] = []): void {
    if (Array.isArray(tracks) && tracks.length > 0) {
      const existing = this.getRecentSearchTracks();
      const existingIds = new Set(existing.map(t => t.id));
      const newItems = tracks.filter(t => t && t.id && !existingIds.has(t.id));
      safeWriteJson('recent_search_tracks', [...newItems, ...existing].slice(0, 35));
    }
    if (Array.isArray(albums) && albums.length > 0) {
      const existingAlb = this.getRecentSearchAlbums();
      const existingAlbIds = new Set(existingAlb.map(a => a.id));
      const newAlb = albums.filter(a => a && a.id && !existingAlbIds.has(a.id));
      safeWriteJson('recent_search_albums', [...newAlb, ...existingAlb].slice(0, 20));
    }
  },

  getRecentSearchTracks(): Track[] {
    return safeReadJson<Track[]>('recent_search_tracks', null, []);
  },

  getRecentSearchAlbums(): Album[] {
    return safeReadJson<Album[]>('recent_search_albums', null, []);
  },

  recordSearch(query: string): void {
    const clean = query.trim();
    if (!clean || clean.length < 2) return;
    const history = this.getSearchHistory();
    const updated = [clean, ...history.filter(q => q.toLowerCase() !== clean.toLowerCase())].slice(0, 12);
    safeWriteJson('search_history', updated);
  },

  getSearchHistory(): string[] {
    return safeReadJson<string[]>('search_history', LEGACY_KEYS.SEARCH_HISTORY, []);
  },

  removeSearchItem(query: string): string[] {
    const history = this.getSearchHistory();
    const updated = history.filter(q => q.toLowerCase() !== query.toLowerCase());
    safeWriteJson('search_history', updated);
    return updated;
  },

  clearSearchHistory(): void {
    try {
      localStorage.removeItem(getStorageKey('search_history'));
      localStorage.removeItem(getStorageKey('recent_search_tracks'));
      localStorage.removeItem(getStorageKey('recent_search_albums'));
    } catch (e) { }
  },

  clearListeningHistory(): void {
    try {
      localStorage.removeItem(getStorageKey('history'));
      localStorage.removeItem(getStorageKey('play_counts'));
      localStorage.removeItem(getStorageKey('skips'));
    } catch (e) { }
  },

  /**
   * Compute dynamic affinities from user history, likes, playlists, skips, and searches.
   * No fixed or hardcoded song/artist preferences.
   */
  computeAffinities(allKnownTracks: Map<string, Track>, likedTrackIds: string[], playlists: Playlist[]) {
    const recentlyPlayed = this.getRecentlyPlayed();
    const counts = safeReadJson<PlayCountMap>('play_counts', LEGACY_KEYS.PLAY_COUNTS, {});
    const skips = this.getSkipCounts();
    const searchTracks = this.getRecentSearchTracks();

    const languageScores: Record<string, number> = {};
    const artistScores: Record<string, number> = {};
    const albumScores: Record<string, number> = {};

    const addWeight = (map: Record<string, number>, key: string | undefined, w: number) => {
      if (!key) return;
      const clean = key.trim();
      if (!clean || clean === 'Universal' || clean === 'Single') return;
      map[clean] = (map[clean] || 0) + w;
    };

    recentlyPlayed.forEach((t, idx) => {
      const decay = Math.exp(-idx / 24);
      const countEntry = counts[t.id];
      const completion = countEntry ? Math.max(0.2, Math.min(1.4, countEntry.avgCompletionRate)) : 1.0;
      const playBoost = countEntry ? Math.min(3, countEntry.count) : 1;
      const weight = 3.5 * decay * completion * (0.7 + 0.3 * playBoost);

      addWeight(languageScores, t.language, weight);
      addWeight(albumScores, t.album, weight * 0.8);
      splitArtists(t.artist).forEach(a => addWeight(artistScores, a, weight));
    });

    likedTrackIds.forEach((id, idx) => {
      const t = allKnownTracks.get(id);
      if (t) {
        const w = 7.5 * Math.exp(-idx / 35);
        addWeight(languageScores, t.language, w);
        addWeight(albumScores, t.album, w * 0.7);
        splitArtists(t.artist).forEach(a => addWeight(artistScores, a, w));
      }
    });

    playlists.forEach(pl => {
      (pl.tracks || []).forEach(t => {
        addWeight(languageScores, t.language, 3.5);
        addWeight(albumScores, t.album, 2.5);
        splitArtists(t.artist).forEach(a => addWeight(artistScores, a, 3.5));
      });
    });

    searchTracks.forEach((t, idx) => {
      const w = 2.0 * Math.exp(-idx / 15);
      addWeight(languageScores, t.language, w);
      addWeight(albumScores, t.album, w * 1.1);
      splitArtists(t.artist).forEach(a => addWeight(artistScores, a, w));
    });

    (Object.values(skips) as SkipEntry[]).forEach(sk => {
      const penalty = Math.min(6, sk.count * 2.2);
      addWeight(languageScores, sk.language, -penalty * 0.3);
      splitArtists(sk.artist).forEach(a => addWeight(artistScores, a, -penalty));
    });

    const sortKeys = (m: Record<string, number>) =>
      Object.entries(m)
        .filter(([, v]) => v > 0)
        .sort((a, b) => b[1] - a[1])
        .map(([k]) => k);

    return {
      languageScores,
      artistScores,
      albumScores,
      counts,
      skips,
      topLanguages: sortKeys(languageScores),
      topArtists: sortKeys(artistScores),
      topAlbums: sortKeys(albumScores)
    };
  },

  getNextAutoplayTracks(
    currentTrack: Track | null,
    currentQueue: Track[] = [],
    fallbackCatalog: Track[] = []
  ): Track[] {
    const queueIds = new Set(currentQueue.map(t => t.id));
    if (currentTrack) queueIds.add(currentTrack.id);

    const skips = this.getSkipCounts();
    const candidates: Track[] = [];

    const tryAdd = (t: Track) => {
      if (!t || !t.id || queueIds.has(t.id)) return false;
      if ((skips[t.id]?.count || 0) >= 2) return false; // Skip suppressed tracks
      candidates.push(t);
      queueIds.add(t.id);
      return true;
    };

    // 1. Matching artist/album/language tracks from search cache or catalog
    const pool = [...this.getRecentSearchTracks(), ...fallbackCatalog];
    if (currentTrack) {
      const curArtists = splitArtists(currentTrack.artist).map(a => a.toLowerCase());
      const curLang = (currentTrack.language || '').toLowerCase();
      const scored = pool
        .filter(t => !queueIds.has(t.id) && (skips[t.id]?.count || 0) < 2)
        .map(t => {
          let s = 0;
          if (curArtists.some(a => t.artist.toLowerCase().includes(a))) s += 50;
          if (currentTrack.album && t.album === currentTrack.album) s += 35;
          if (curLang && t.language?.toLowerCase() === curLang) s += 20;
          return { t, s };
        })
        .sort((a, b) => b.s - a.s);

      for (const item of scored) {
        tryAdd(item.t);
        if (candidates.length >= 8) break;
      }
    }

    // 2. Supplement with liked songs / playlists / history / live catalog
    try {
      const playlists = safeReadJson<Playlist[]>('custom_playlists', LEGACY_KEYS.CUSTOM_PLAYLISTS, []);
      for (const pl of playlists) {
        for (const t of pl.tracks || []) {
          tryAdd(t);
          if (candidates.length >= 10) break;
        }
        if (candidates.length >= 10) break;
      }
    } catch (e) { }

    for (const t of [...this.getRecentlyPlayed(fallbackCatalog), ...pool]) {
      tryAdd(t);
      if (candidates.length >= 10) break;
    }

    return candidates;
  },

  getRecommendations(
    catalogTracks: Track[],
    likedTrackIds: string[] = [],
    catalogAlbums: Album[] = [],
    playlists: Playlist[] = []
  ): RecommendationResult {
    const recentlyPlayed = this.getRecentlyPlayed(catalogTracks);
    const recentSearchTracks = this.getRecentSearchTracks();
    const recentSearchAlbums = this.getRecentSearchAlbums();
    const counts = safeReadJson<PlayCountMap>('play_counts', LEGACY_KEYS.PLAY_COUNTS, {});

    let localLikedTracks: Track[] = [];
    try {
      const raw = localStorage.getItem('melodyx_liked_tracks') || localStorage.getItem('soundwave_liked_tracks');
      if (raw) localLikedTracks = JSON.parse(raw);
    } catch (e) { }

    const allKnownTracks = new Map<string, Track>();
    catalogTracks.forEach(t => t && t.id && allKnownTracks.set(t.id, t));
    recentlyPlayed.forEach(t => t && t.id && allKnownTracks.set(t.id, t));
    recentSearchTracks.forEach(t => t && t.id && allKnownTracks.set(t.id, t));
    localLikedTracks.forEach(t => t && t.id && allKnownTracks.set(t.id, t));
    Object.values(counts).forEach(e => e.track && allKnownTracks.set(e.track.id, e.track));
    playlists.forEach(pl => (pl.tracks || []).forEach(t => t && t.id && allKnownTracks.set(t.id, t)));

    const likedSongs: Track[] = [];
    const seenLiked = new Set<string>();
    for (const id of likedTrackIds) {
      const t = allKnownTracks.get(id);
      if (t && !seenLiked.has(t.id)) {
        seenLiked.add(t.id);
        likedSongs.push(t);
      }
    }

    const favoritesMap = new Map<string, Track>();
    likedSongs.forEach(t => favoritesMap.set(t.id, t));
    Object.values(counts).forEach(entry => {
      if (entry.count >= 2 && entry.track) {
        favoritesMap.set(entry.track.id, entry.track);
      }
    });

    const affinities = this.computeAffinities(allKnownTracks, likedTrackIds, playlists);
    const hasEnoughHistory =
      recentlyPlayed.length >= 2 ||
      likedSongs.length >= 1 ||
      recentSearchTracks.length >= 2 ||
      playlists.some(p => (p.tracks?.length || 0) >= 2);

    // Derive Recently Played Albums dynamically from recently played tracks
    const recentAlbumsMap = new Map<string, Album>();
    for (const t of recentlyPlayed) {
      if (t.album && t.album !== 'Single') {
        const key = t.albumId || t.album.toLowerCase();
        if (!recentAlbumsMap.has(key)) {
          recentAlbumsMap.set(key, {
            id: t.albumId || `alb-name-${encodeURIComponent(t.album)}`,
            title: t.album,
            artist: splitArtists(t.artist)[0] || t.artist,
            artwork: t.artwork || '/logo.png',
            releaseYear: t.releaseYear,
            language: t.language
          });
        }
      }
    }

    const poolTracks = Array.from(allKnownTracks.values());
    const poolAlbumsMap = new Map<string, Album>();
    [...catalogAlbums, ...recentSearchAlbums, ...Array.from(recentAlbumsMap.values())].forEach(alb => {
      if (alb && alb.id && !poolAlbumsMap.has(alb.id)) {
        poolAlbumsMap.set(alb.id, alb);
      }
    });

    if (!hasEnoughHistory) {
      // Insufficient user history: return genuine live popular/trending music without fake personalization
      return {
        hasEnoughHistory: false,
        recentlyPlayed,
        likedSongs,
        recentlyPlayedAlbums: Array.from(recentAlbumsMap.values()).slice(0, 8),
        madeForYou: catalogTracks.slice(0, 10),
        recommendedForYou: catalogTracks.slice(4, 14),
        becauseYouListenedTo: null,
        becauseYouLikeArtist: null,
        discoverMore: catalogTracks.slice(8, 18),
        recommendedAlbums: Array.from(poolAlbumsMap.values()).slice(0, 10),
        favorites: Array.from(favoritesMap.values()).slice(0, 12),
        topLanguages: [],
        topArtists: []
      };
    }

    const scoreCandidate = (t: Track, preferDiscovery: boolean): number => {
      const skipCount = affinities.skips[t.id]?.count || 0;
      const playCount = counts[t.id]?.count || 0;
      const isLiked = seenLiked.has(t.id);
      if (skipCount >= 2 && !isLiked) return -500;

      let score = 0;
      if (t.language && affinities.languageScores[t.language]) {
        score += Math.min(40, affinities.languageScores[t.language] * 1.4);
      }
      splitArtists(t.artist).forEach(a => {
        if (affinities.artistScores[a]) score += Math.min(50, affinities.artistScores[a] * 2.0);
      });
      if (t.album && affinities.albumScores[t.album]) {
        score += Math.min(35, affinities.albumScores[t.album] * 1.5);
      }
      if (preferDiscovery) {
        if (playCount === 0) score += 28;
        else if (playCount >= 2) score -= 22;
      } else {
        if (isLiked) score += 18;
        if (playCount >= 4) score -= 12; // Keep rotation fresh
      }
      if (skipCount === 1) score -= 25;
      return score;
    };

    const madeForYou = poolTracks
      .map(t => ({ t, s: scoreCandidate(t, false) }))
      .filter(x => x.s > -100)
      .sort((a, b) => b.s - a.s)
      .map(x => x.t)
      .slice(0, 12);

    const recommendedForYou = poolTracks
      .filter(t => !madeForYou.slice(0, 4).some(m => m.id === t.id))
      .map(t => ({ t, s: scoreCandidate(t, true) }))
      .filter(x => x.s > -100)
      .sort((a, b) => b.s - a.s)
      .map(x => x.t)
      .slice(0, 12);

    // "Because you listened to [Song]"
    let becauseYouListenedTo: { seedTrack: Track; tracks: Track[] } | null = null;
    const seedTrack = recentlyPlayed[0] || likedSongs[0];
    if (seedTrack) {
      const seedArtists = splitArtists(seedTrack.artist).map(a => a.toLowerCase());
      const seedLang = (seedTrack.language || '').toLowerCase();
      const related = poolTracks
        .filter(t => t.id !== seedTrack.id && (affinities.skips[t.id]?.count || 0) < 2)
        .map(t => {
          let s = scoreCandidate(t, true);
          if (seedArtists.some(a => t.artist.toLowerCase().includes(a))) s += 45;
          if (seedTrack.album && t.album === seedTrack.album) s += 35;
          if (seedLang && t.language?.toLowerCase() === seedLang) s += 20;
          return { t, s };
        })
        .sort((a, b) => b.s - a.s)
        .map(x => x.t)
        .slice(0, 10);
      if (related.length > 0) {
        becauseYouListenedTo = { seedTrack, tracks: related };
      }
    }

    // "Because you like [Artist]" (BUGFIXED: includes songs BY or FEATURING topArtist!)
    let becauseYouLikeArtist: { seedArtist: string; tracks: Track[] } | null = null;
    const topArtist = affinities.topArtists[0];
    if (topArtist) {
      const topLower = topArtist.toLowerCase();
      const artistTracks = poolTracks
        .filter(
          t =>
            (t.artist.toLowerCase().includes(topLower) || (t.composer || '').toLowerCase().includes(topLower)) &&
            (affinities.skips[t.id]?.count || 0) < 2
        )
        .slice(0, 10);
      if (artistTracks.length > 0) {
        becauseYouLikeArtist = { seedArtist: topArtist, tracks: artistTracks };
      }
    }

    const playedIds = new Set(recentlyPlayed.map(t => t.id));
    const discoverMore = poolTracks
      .filter(t => !playedIds.has(t.id) && !seenLiked.has(t.id) && (affinities.skips[t.id]?.count || 0) < 1)
      .map(t => ({ t, s: scoreCandidate(t, true) }))
      .sort((a, b) => b.s - a.s)
      .map(x => x.t)
      .slice(0, 12);

    const recommendedAlbums = Array.from(poolAlbumsMap.values())
      .map(alb => {
        let s = 0;
        if (alb.language && affinities.languageScores[alb.language]) {
          s += affinities.languageScores[alb.language] * 1.4;
        }
        splitArtists(alb.artist).forEach(a => {
          if (affinities.artistScores[a]) s += affinities.artistScores[a] * 2.0;
        });
        if (affinities.albumScores[alb.title]) s += affinities.albumScores[alb.title];
        if (recentSearchAlbums.some(ra => ra.id === alb.id)) s += 30;
        return { alb, s };
      })
      .sort((a, b) => b.s - a.s)
      .map(x => x.alb)
      .slice(0, 12);

    return {
      hasEnoughHistory: true,
      recentlyPlayed: recentlyPlayed.slice(0, 15),
      likedSongs: likedSongs.slice(0, 15),
      recentlyPlayedAlbums: Array.from(recentAlbumsMap.values()).slice(0, 10),
      madeForYou,
      recommendedForYou,
      becauseYouListenedTo,
      becauseYouLikeArtist,
      discoverMore,
      recommendedAlbums,
      favorites: Array.from(favoritesMap.values()).slice(0, 12),
      topLanguages: affinities.topLanguages.slice(0, 3),
      topArtists: affinities.topArtists.slice(0, 5)
    };
  }
};
