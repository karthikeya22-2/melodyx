// Hybrid Content-Based & Behavior-Based Music Recommendation Engine

const catalog = require('./catalog');
const jioSaavnService = require('./jioSaavnService');
const db = require('../database');

function normalizeToken(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitArtists(artistStr) {
  return String(artistStr || '')
    .split(/,|&|\bfeat\.?\b|\bft\.?\b/i)
    .map(s => s.trim())
    .filter(s => s.length > 1 && s.toLowerCase() !== 'various artists' && s.toLowerCase() !== 'artist');
}

class RecommendationService {
  /**
   * Build a dynamic, decaying behavioral preference profile for a specific user.
   * Never permanently locks a language or artist — newer listening behavior shifts weights naturally.
   */
  computeUserProfile(userId) {
    const rawHistory = db.getUserRawHistory(userId, 200);
    const likedTracks = db.getUserLikes(userId);
    const playlists = db.getUserPlaylists(userId);
    const skips = db.getUserSkips(userId, 150);
    const searches = db.getUserSearches(userId, 25);

    const languageScores = {};
    const artistScores = {};
    const albumScores = {};
    const trackPlayCounts = {};
    const skipCounts = {};
    const likedIds = new Set(likedTracks.map(t => t.id));
    const playlistTrackIds = new Set();

    const addWeight = (map, key, delta) => {
      if (!key) return;
      const clean = String(key).trim();
      if (!clean || clean === 'Universal' || clean === 'Single') return;
      map[clean] = (map[clean] || 0) + delta;
    };

    // 1. Listening History (weighted by recency, duration, completionRate)
    rawHistory.forEach((ev, idx) => {
      const t = ev.track;
      if (!t || !t.id) return;
      const recencyDecay = Math.exp(-idx / 28); // Recent plays carry higher signal
      const completion = typeof ev.completionRate === 'number' ? Math.max(0.1, Math.min(1.5, ev.completionRate)) : 1.0;
      const signalWeight = (ev.skipped ? -1.5 : 4.0 * completion) * recencyDecay;

      trackPlayCounts[t.id] = (trackPlayCounts[t.id] || 0) + 1;
      if (t.language) addWeight(languageScores, t.language, signalWeight);
      if (t.album) addWeight(albumScores, t.album, signalWeight * 0.8);
      for (const art of splitArtists(t.artist)) {
        addWeight(artistScores, art, signalWeight);
      }
    });

    // 2. Liked Songs (strong positive signal)
    likedTracks.forEach((t, idx) => {
      const decay = Math.exp(-idx / 40);
      const weight = 8.0 * decay;
      if (t.language) addWeight(languageScores, t.language, weight);
      if (t.album) addWeight(albumScores, t.album, weight * 0.7);
      for (const art of splitArtists(t.artist)) {
        addWeight(artistScores, art, weight);
      }
    });

    // 3. Personal Playlists tracks
    playlists.forEach(pl => {
      (pl.tracks || []).forEach(t => {
        if (!t || !t.id) return;
        playlistTrackIds.add(t.id);
        if (t.language) addWeight(languageScores, t.language, 4.0);
        if (t.album) addWeight(albumScores, t.album, 3.0);
        for (const art of splitArtists(t.artist)) {
          addWeight(artistScores, art, 4.0);
        }
      });
    });

    // 4. Skips penalty
    skips.forEach((sk, idx) => {
      const decay = Math.exp(-idx / 20);
      skipCounts[sk.trackId] = (skipCounts[sk.trackId] || 0) + 1;
      if (sk.language) addWeight(languageScores, sk.language, -1.2 * decay);
      for (const art of splitArtists(sk.artist)) {
        addWeight(artistScores, art, -2.0 * decay);
      }
    });

    // 5. Recent Searches (discovery boost)
    searches.forEach((srch, idx) => {
      const decay = Math.exp(-idx / 12);
      if (srch.language) addWeight(languageScores, srch.language, 3.0 * decay);
      if (srch.matchedAlbum) addWeight(albumScores, srch.matchedAlbum, 5.0 * decay);
      if (srch.matchedArtist) addWeight(artistScores, srch.matchedArtist, 5.0 * decay);
    });

    const topLanguages = Object.entries(languageScores)
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([k]) => k);

    const topArtists = Object.entries(artistScores)
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([k]) => k);

    const topAlbums = Object.entries(albumScores)
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([k]) => k);

    const hasEnoughHistory =
      rawHistory.length >= 2 || likedTracks.length >= 1 || searches.length >= 1 || playlistTrackIds.size >= 2;

    return {
      hasEnoughHistory,
      rawHistory,
      likedTracks,
      likedIds,
      playlistTrackIds,
      searches,
      trackPlayCounts,
      skipCounts,
      languageScores,
      artistScores,
      albumScores,
      topLanguages,
      topArtists,
      topAlbums
    };
  }

  scoreTrackForUser(track, profile, options = {}) {
    if (!track || !track.id) return -999;
    const skips = profile.skipCounts[track.id] || 0;
    const plays = profile.trackPlayCounts[track.id] || 0;
    const isLiked = profile.likedIds.has(track.id);

    // Suppress heavily skipped songs
    if (skips >= 2 && !isLiked) return -500;

    let score = 0;

    // Language affinity
    if (track.language && profile.languageScores[track.language]) {
      score += Math.min(40, profile.languageScores[track.language] * 1.4);
    }

    // Artist affinity
    for (const art of splitArtists(track.artist)) {
      if (profile.artistScores[art]) {
        score += Math.min(50, profile.artistScores[art] * 2.2);
      }
    }

    // Album / Soundtrack affinity
    if (track.album && profile.albumScores[track.album]) {
      score += Math.min(35, profile.albumScores[track.album] * 1.6);
    }

    // Novelty vs familiarity balance
    if (options.preferDiscovery) {
      if (plays === 0) score += 28;
      else if (plays >= 3) score -= 20;
    } else {
      if (isLiked) score += 22;
      if (plays === 1) score += 10;
      else if (plays >= 5) score -= 12; // Prevent repeating exact same track endlessly
    }

    if (skips === 1) score -= 25;

    return score;
  }

  async getPersonalizedFeed(userId) {
    const home = await catalog.getHomeFeed();
    const profile = this.computeUserProfile(userId);
    const recentlyPlayed = db.getUserHistory(userId, 20, true);

    // Collect dynamic candidates from home + personalized live provider queries
    const dynamicPool = new Map();
    const addCandidate = t => {
      if (t && t.id && !dynamicPool.has(t.id)) {
        dynamicPool.set(t.id, t);
      }
    };

    [...(home.trendingTelugu || []), ...(home.trendingHindi || []), ...(home.trendingEnglish || [])].forEach(addCandidate);

    const dynamicAlbumsMap = new Map();
    (home.trendingAlbums || []).forEach(a => a && a.id && dynamicAlbumsMap.set(a.id, a));

    // Fetch live songs/albums matching the user's top learned artists & searched movies!
    const liveTasks = [];
    const seedArtists = profile.topArtists.slice(0, 2);
    for (const artistName of seedArtists) {
      liveTasks.push(
        jioSaavnService.searchTracks(artistName, 10).catch(() => []),
        jioSaavnService.searchAlbums(artistName, 4).catch(() => [])
      );
    }

    const recentMovieQueries = profile.searches.slice(0, 2).map(s => s.query);
    for (const mq of recentMovieQueries) {
      liveTasks.push(
        jioSaavnService.searchTracks(mq, 8).catch(() => []),
        jioSaavnService.searchAlbums(mq, 4).catch(() => [])
      );
    }

    if (liveTasks.length > 0) {
      const settled = await Promise.allSettled(liveTasks);
      for (const res of settled) {
        if (res.status === 'fulfilled' && Array.isArray(res.value)) {
          for (const item of res.value) {
            if (item?.saavnAlbumId || item?.id?.startsWith('saavn-alb-')) {
              dynamicAlbumsMap.set(item.id, item);
            } else if (item?.id) {
              addCandidate(item);
            }
          }
        }
      }
    }

    const allCandidates = Array.from(dynamicPool.values());

    // 1. Recently Played Albums (derived from history + likes)
    const recentAlbumsMap = new Map();
    for (const t of recentlyPlayed) {
      if (t.album && t.album !== 'Single') {
        const key = t.albumId || normalizeToken(t.album);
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

    // Movie-Identified Recommendations (from latest played or liked track's movie/album & composer, even from 1st song!)
    const activeSeed = recentlyPlayed[0] || profile.likedTracks[0] || null;
    let movieIdentified = null;
    if (activeSeed) {
      const movieTitle = (activeSeed.album && activeSeed.album !== 'Single' ? activeSeed.album : '').split('(')[0].trim();
      const composer = (activeSeed.composer || splitArtists(activeSeed.artist)[0] || '').trim();
      const language = activeSeed.language && activeSeed.language !== 'Universal' ? activeSeed.language : '';
      let movieTracks = [];
      let movieAlbums = [];

      try {
        if (activeSeed.albumId || movieTitle) {
          const alb = await catalog.getAlbumById(activeSeed.albumId || '', movieTitle);
          if (alb) {
            movieAlbums.push(alb);
            movieTracks.push(...(alb.tracks || []).filter(t => t.id !== activeSeed.id));
          }
        }
        if (composer || movieTitle) {
          const simAlbs = await jioSaavnService.searchAlbums(composer || movieTitle, 6);
          for (const a of simAlbs) {
            if (!movieAlbums.some(existing => existing.id === a.id)) movieAlbums.push(a);
          }
        }
      } catch (e) { }

      const sameLangOrComposer = allCandidates.filter(
        t =>
          t.id !== activeSeed.id &&
          !movieTracks.some(m => m.id === t.id) &&
          ((composer && (t.artist.toLowerCase().includes(composer.toLowerCase()) || (t.composer || '').toLowerCase().includes(composer.toLowerCase()))) ||
            (language && t.language?.toLowerCase() === language.toLowerCase()))
      );
      movieTracks = [...movieTracks, ...sameLangOrComposer].slice(0, 16);

      if (movieTracks.length > 0 || movieAlbums.length > 0) {
        movieIdentified = {
          movieTitle: movieTitle || activeSeed.title,
          composer,
          language,
          tracks: movieTracks,
          albums: movieAlbums.slice(0, 10)
        };
      }
    }

    // 2. Cold-Start vs Personalized Sections
    if (!profile.hasEnoughHistory) {
      return {
        hasEnoughHistory: false,
        greeting: catalog.getGreeting(),
        recentlyPlayed,
        likedSongs: profile.likedTracks,
        recentlyPlayedAlbums: Array.from(recentAlbumsMap.values()).slice(0, 8),
        movieIdentified,
        madeForYou: allCandidates.slice(0, 12),
        recommendedForYou: [...(home.trendingHindi || []).slice(0, 5), ...(home.trendingTelugu || []).slice(0, 5)],
        becauseYouListenedTo: null,
        becauseYouLikeArtist: null,
        discoverNewMusic: [...(home.trendingEnglish || []).slice(0, 6), ...(home.trendingTelugu || []).slice(4, 9)],
        recommendedAlbums: home.trendingAlbums || [],
        trendingTelugu: home.trendingTelugu || [],
        trendingHindi: home.trendingHindi || [],
        trendingEnglish: home.trendingEnglish || [],
        topLanguages: []
      };
    }

    // Sort candidates by personalized affinity
    const madeForYouScored = allCandidates
      .map(t => ({ t, s: this.scoreTrackForUser(t, profile, { preferDiscovery: false }) }))
      .filter(x => x.s > -100)
      .sort((a, b) => b.s - a.s)
      .map(x => x.t);

    const discoverScored = allCandidates
      .map(t => ({ t, s: this.scoreTrackForUser(t, profile, { preferDiscovery: true }) }))
      .filter(x => x.s > -100 && (profile.trackPlayCounts[x.t.id] || 0) === 0 && !profile.likedIds.has(x.t.id))
      .sort((a, b) => b.s - a.s)
      .map(x => x.t);

    // Seed "Based on Your Listening"
    let becauseYouListenedTo = null;
    const seedTrack = recentlyPlayed[0] || profile.likedTracks[0];
    if (seedTrack) {
      const seedArt = (splitArtists(seedTrack.artist)[0] || '').toLowerCase();
      const seedLang = (seedTrack.language || '').toLowerCase();
      const related = allCandidates
        .filter(t => t.id !== seedTrack.id && (profile.skipCounts[t.id] || 0) < 2)
        .map(t => {
          let rel = this.scoreTrackForUser(t, profile, { preferDiscovery: true });
          if (seedArt && t.artist.toLowerCase().includes(seedArt)) rel += 45;
          if (seedTrack.album && t.album === seedTrack.album) rel += 35;
          if (seedLang && t.language?.toLowerCase() === seedLang) rel += 20;
          return { t, rel };
        })
        .sort((a, b) => b.rel - a.rel)
        .map(x => x.t)
        .slice(0, 10);

      if (related.length > 0) {
        becauseYouListenedTo = { seedTrack, tracks: related };
      }
    }

    // Seed "Because You Like Artist"
    let becauseYouLikeArtist = null;
    const topArtist = profile.topArtists[0];
    if (topArtist) {
      const topArtLower = topArtist.toLowerCase();
      const artTracks = allCandidates
        .filter(
          t =>
            (t.artist.toLowerCase().includes(topArtLower) || (t.composer || '').toLowerCase().includes(topArtLower)) &&
            (profile.skipCounts[t.id] || 0) < 2
        )
        .slice(0, 10);
      if (artTracks.length > 0) {
        becauseYouLikeArtist = { seedArtist: topArtist, tracks: artTracks };
      }
    }

    // Personalized Album Ranking
    const recommendedAlbums = Array.from(dynamicAlbumsMap.values())
      .map(alb => {
        let score = 0;
        if (alb.language && profile.languageScores[alb.language]) {
          score += profile.languageScores[alb.language] * 1.5;
        }
        for (const art of splitArtists(alb.artist)) {
          if (profile.artistScores[art]) score += profile.artistScores[art] * 2;
        }
        if (profile.albumScores[alb.title]) score += profile.albumScores[alb.title];
        if (profile.searches.some(s => alb.title.toLowerCase().includes(s.query.toLowerCase()))) score += 35;
        return { alb, score };
      })
      .sort((a, b) => b.score - a.score)
      .map(x => x.alb)
      .slice(0, 12);

    return {
      hasEnoughHistory: true,
      greeting: catalog.getGreeting(),
      recentlyPlayed: recentlyPlayed.slice(0, 15),
      likedSongs: profile.likedTracks.slice(0, 15),
      recentlyPlayedAlbums: Array.from(recentAlbumsMap.values()).slice(0, 10),
      movieIdentified,
      madeForYou: madeForYouScored.slice(0, 12),
      recommendedForYou: madeForYouScored.slice(4, 16),
      becauseYouListenedTo,
      becauseYouLikeArtist,
      discoverNewMusic: discoverScored.slice(0, 12),
      recommendedAlbums,
      trendingTelugu: home.trendingTelugu || [],
      trendingHindi: home.trendingHindi || [],
      trendingEnglish: home.trendingEnglish || [],
      topLanguages: profile.topLanguages.slice(0, 3)
    };
  }

  getRecentlyPlayed(userId) {
    return db.getUserHistory(userId, 20, true);
  }

  async getTrending(language) {
    const feed = await catalog.getHomeFeed();
    if (language === 'Telugu') return feed.trendingTelugu || [];
    if (language === 'Hindi') return feed.trendingHindi || [];
    if (language === 'English') return feed.trendingEnglish || [];
    return [
      ...(feed.trendingTelugu || []).slice(0, 4),
      ...(feed.trendingHindi || []).slice(0, 4),
      ...(feed.trendingEnglish || []).slice(0, 4)
    ];
  }

  async getGenreTracks(genreId) {
    const feed = await catalog.getHomeFeed();
    if (genreId.includes('telugu')) return feed.trendingTelugu || [];
    if (genreId.includes('hindi')) return feed.trendingHindi || [];
    if (genreId.includes('pop')) return feed.trendingEnglish || [];
    return [...(feed.trendingTelugu || []).slice(0, 3), ...(feed.trendingHindi || []).slice(0, 3)];
  }
}

module.exports = new RecommendationService();
