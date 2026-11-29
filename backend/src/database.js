const fs = require('fs');
const path = require('path');

const DB_DIR = path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DB_DIR, 'db.json');

if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, { recursive: true });
}

const defaultState = {
  users: [
    {
      id: 'demo-user-1',
      email: 'guest@melodyx.local',
      passwordHash: '$2a$10$X86xZ3F1eNqA9p2M9FvTce4q4Q5mU2I8fC1D7g6H5j4k3l2m1n0o.',
      displayName: 'Listener',
      avatarUrl: '',
      preferredLanguages: [],
      createdAt: new Date().toISOString()
    }
  ],
  likes: [],      // { userId, trackId, track, addedAt }
  playlists: [],  // { id, userId, title, description, coverUrl, tracks, createdAt, updatedAt }
  history: [],    // { id, userId, trackId, track, playedAt, durationListened, totalDuration, completionRate, skipped }
  skips: [],      // { id, userId, trackId, title, artist, album, language, skippedAt, completionRate }
  searches: [],   // { id, userId, query, type, matchedAlbum, matchedTrack, searchedAt }
  queues: {}      // { [userId]: { currentTrack, queue, historyQueue, playbackSource, shuffle, repeatMode, updatedAt } }
};

class Database {
  constructor() {
    this._saveTimer = null;
    this._isSaving = false;
    this._pendingSave = false;
    this._remoteUrl = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '';
    this._remoteToken = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
    this._remoteKey = process.env.MELODYX_DB_KEY || 'melodyx:db:v1';
    this.data = this.load();
    this.loadRemoteOnBoot();
  }

  async loadRemoteOnBoot() {
    if (!this._remoteUrl || !this._remoteToken) return;
    try {
      const res = await fetch(`${this._remoteUrl.replace(/\/$/, '')}/get/${encodeURIComponent(this._remoteKey)}`, {
        headers: { Authorization: `Bearer ${this._remoteToken}` }
      });
      if (!res.ok) return;
      const body = await res.json();
      if (body && body.result) {
        const parsed = typeof body.result === 'string' ? JSON.parse(body.result) : body.result;
        if (parsed && typeof parsed === 'object') {
          this.data = this.normalizeState(parsed);
          console.log('[DB] Hydrated shared state from remote store.');
        }
      }
    } catch (e) {
      console.warn('[DB] Remote hydration skipped:', e.message);
    }
  }

  normalizeState(parsed) {
    if (!Array.isArray(parsed.users) || parsed.users.length === 0) parsed.users = [...defaultState.users];
    if (!Array.isArray(parsed.likes)) parsed.likes = [];
    if (!Array.isArray(parsed.playlists)) parsed.playlists = [];
    if (!Array.isArray(parsed.history)) parsed.history = [];
    if (!Array.isArray(parsed.skips)) parsed.skips = [];
    if (!Array.isArray(parsed.searches)) parsed.searches = [];
    if (!parsed.queues || typeof parsed.queues !== 'object') parsed.queues = {};
    return parsed;
  }

  load() {
    try {
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf-8');
        const parsed = JSON.parse(raw);
        return this.normalizeState(parsed);
      }
    } catch (e) {
      console.error('Error reading db.json, reinitializing clean default:', e.message);
    }
    this.flushSync(JSON.parse(JSON.stringify(defaultState)));
    return JSON.parse(JSON.stringify(defaultState));
  }

  save(dataToSave = this.data) {
    this.data = dataToSave;
    // Prune unbounded queue dictionary if needed
    const queueKeys = Object.keys(this.data.queues || {});
    if (queueKeys.length > 500) {
      const sorted = queueKeys.sort((a, b) => {
        const ta = new Date(this.data.queues[a]?.updatedAt || 0).getTime();
        const tb = new Date(this.data.queues[b]?.updatedAt || 0).getTime();
        return tb - ta;
      });
      for (const staleKey of sorted.slice(500)) {
        delete this.data.queues[staleKey];
      }
    }

    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      this.flushAsync().catch(err => {
        console.error('Error flushing async db:', err.message);
      });
    }, 1200);
  }

  async flushAsync() {
    if (this._isSaving) {
      this._pendingSave = true;
      return;
    }
    this._isSaving = true;
    try {
      const payload = JSON.stringify(this.data);
      const tmpFile = `${DB_FILE}.tmp`;
      await fs.promises.writeFile(tmpFile, payload, 'utf-8');
      await fs.promises.rename(tmpFile, DB_FILE);

      if (this._remoteUrl && this._remoteToken) {
        fetch(`${this._remoteUrl.replace(/\/$/, '')}/set/${encodeURIComponent(this._remoteKey)}`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this._remoteToken}`,
            'Content-Type': 'text/plain'
          },
          body: payload
        }).catch(() => {});
      }
    } catch (e) {
      console.error('Error saving db.json asynchronously:', e.message);
    } finally {
      this._isSaving = false;
      if (this._pendingSave) {
        this._pendingSave = false;
        this.save();
      }
    }
  }

  flushSync(dataToSave = this.data) {
    if (this._saveTimer) {
      clearTimeout(this._saveTimer);
      this._saveTimer = null;
    }
    try {
      fs.writeFileSync(DB_FILE, JSON.stringify(dataToSave), 'utf-8');
    } catch (e) {
      console.error('Error saving db.json:', e.message);
    }
  }

  // --- Users ---
  findUserByEmail(email) {
    if (!email) return null;
    return this.data.users.find(u => u.email.toLowerCase() === email.toLowerCase()) || null;
  }

  findUserById(id) {
    if (!id) return null;
    return this.data.users.find(u => u.id === id) || null;
  }

  createUser(user) {
    if (!this.findUserById(user.id)) {
      this.data.users.push(user);
      this.save();
    }
    return user;
  }

  updateUser(id, updates) {
    const user = this.findUserById(id);
    if (!user) return null;
    Object.assign(user, updates);
    this.save();
    return user;
  }

  // --- Likes (Strictly User-Isolated) ---
  getUserLikes(userId) {
    return this.data.likes
      .filter(l => l.userId === userId)
      .sort((a, b) => new Date(b.addedAt) - new Date(a.addedAt))
      .map(l => ({ ...l.track, likedAt: l.addedAt }));
  }

  isLiked(userId, trackId) {
    return this.data.likes.some(l => l.userId === userId && l.trackId === trackId);
  }

  addLike(userId, track) {
    if (!userId || !track || !track.id) return false;
    if (!this.isLiked(userId, track.id)) {
      this.data.likes.push({
        userId,
        trackId: track.id,
        track,
        addedAt: new Date().toISOString()
      });
      this.save();
    }
    return true;
  }

  removeLike(userId, trackId) {
    this.data.likes = this.data.likes.filter(
      l => !(l.userId === userId && l.trackId === trackId)
    );
    this.save();
    return true;
  }

  // --- Playlists (Strictly User-Isolated) ---
  getUserPlaylists(userId) {
    return this.data.playlists
      .filter(p => p.userId === userId)
      .sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt));
  }

  getPlaylistById(id, userId = null) {
    const pl = this.data.playlists.find(p => p.id === id);
    if (!pl) return null;
    if (userId && pl.userId !== userId) return null;
    return pl;
  }

  createPlaylist(userId, { id, title, description, coverUrl, tracks, source, sourceUrl }) {
    const newPlaylist = {
      id: id || ('pl-' + Date.now()),
      userId,
      title: (title || 'New Playlist').trim(),
      description: description || '',
      coverUrl: coverUrl || '/logo.png',
      tracks: Array.isArray(tracks) ? tracks : [],
      trackCount: Array.isArray(tracks) ? tracks.length : 0,
      source: source || 'custom',
      sourceUrl: sourceUrl || '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    this.data.playlists.push(newPlaylist);
    this.save();
    return newPlaylist;
  }

  updatePlaylist(playlistId, userId, updates) {
    const pl = this.getPlaylistById(playlistId, userId);
    if (!pl) return null;
    if (typeof updates.title === 'string' && updates.title.trim()) {
      pl.title = updates.title.trim();
    }
    if (typeof updates.description === 'string') {
      pl.description = updates.description;
    }
    if (typeof updates.coverUrl === 'string' && updates.coverUrl.trim()) {
      pl.coverUrl = updates.coverUrl.trim();
    }
    if (Array.isArray(updates.tracks)) {
      pl.tracks = updates.tracks;
      pl.trackCount = updates.tracks.length;
    }
    pl.updatedAt = new Date().toISOString();
    this.save();
    return pl;
  }

  addTrackToPlaylist(playlistId, userId, track) {
    const pl = this.getPlaylistById(playlistId, userId);
    if (!pl || !track || !track.id) return null;
    if (!pl.tracks) pl.tracks = [];
    const exists = pl.tracks.some(
      t =>
        t.id === track.id ||
        (t.title?.toLowerCase() === track.title?.toLowerCase() &&
          t.artist?.toLowerCase() === track.artist?.toLowerCase())
    );
    if (!exists) {
      pl.tracks.push(track);
      pl.trackCount = pl.tracks.length;
      if (!pl.coverUrl || pl.coverUrl === '/logo.png') {
        pl.coverUrl = track.artwork || '/logo.png';
      }
      pl.updatedAt = new Date().toISOString();
      this.save();
    }
    return pl;
  }

  removeTrackFromPlaylist(playlistId, userId, trackId) {
    const pl = this.getPlaylistById(playlistId, userId);
    if (!pl) return null;
    pl.tracks = (pl.tracks || []).filter(t => t.id !== trackId);
    pl.trackCount = pl.tracks.length;
    pl.updatedAt = new Date().toISOString();
    this.save();
    return pl;
  }

  reorderPlaylistTracks(playlistId, userId, orderedTrackIds) {
    const pl = this.getPlaylistById(playlistId, userId);
    if (!pl || !Array.isArray(orderedTrackIds)) return null;
    const trackMap = new Map((pl.tracks || []).map(t => [t.id, t]));
    const reordered = [];
    for (const tid of orderedTrackIds) {
      if (trackMap.has(tid)) {
        reordered.push(trackMap.get(tid));
        trackMap.delete(tid);
      }
    }
    // Preserve any remaining tracks not in orderedTrackIds at the end
    for (const rem of trackMap.values()) {
      reordered.push(rem);
    }
    pl.tracks = reordered;
    pl.trackCount = reordered.length;
    pl.updatedAt = new Date().toISOString();
    this.save();
    return pl;
  }

  deletePlaylist(playlistId, userId) {
    const before = this.data.playlists.length;
    this.data.playlists = this.data.playlists.filter(
      p => !(p.id === playlistId && p.userId === userId)
    );
    if (this.data.playlists.length !== before) {
      this.save();
      return true;
    }
    return false;
  }

  // --- Listening History & Behavior Telemetry ---
  getUserHistory(userId, limit = 50, deduplicate = true) {
    const userEvents = this.data.history
      .filter(h => h.userId === userId)
      .sort((a, b) => new Date(b.playedAt) - new Date(a.playedAt));

    if (!deduplicate) {
      return userEvents.slice(0, limit).map(h => ({
        ...h.track,
        playedAt: h.playedAt,
        durationListened: h.durationListened || 0,
        completionRate: h.completionRate ?? 1.0,
        skipped: Boolean(h.skipped)
      }));
    }

    const seen = new Set();
    const result = [];
    for (const h of userEvents) {
      if (!seen.has(h.trackId)) {
        seen.add(h.trackId);
        result.push({
          ...h.track,
          playedAt: h.playedAt,
          durationListened: h.durationListened || 0,
          completionRate: h.completionRate ?? 1.0,
          skipped: Boolean(h.skipped)
        });
        if (result.length >= limit) break;
      }
    }
    return result;
  }

  getUserRawHistory(userId, limit = 200) {
    return this.data.history
      .filter(h => h.userId === userId)
      .sort((a, b) => new Date(b.playedAt) - new Date(a.playedAt))
      .slice(0, limit);
  }

  recordHistory(userId, track, completionRate = 1.0, skipped = false, durationListened = 0) {
    if (!userId || !track || !track.id) return null;
    const now = Date.now();
    // Prevent duplicate spam for identical track within 8 seconds unless updating completion/skip
    const latestForTrack = this.data.history.find(
      h => h.userId === userId && h.trackId === track.id && now - new Date(h.playedAt).getTime() < 8000
    );

    if (latestForTrack) {
      latestForTrack.completionRate = Math.max(latestForTrack.completionRate || 0, Number(completionRate) || 0);
      latestForTrack.durationListened = Math.max(latestForTrack.durationListened || 0, Number(durationListened) || 0);
      if (skipped) latestForTrack.skipped = true;
      latestForTrack.playedAt = new Date().toISOString();
    } else {
      this.data.history.unshift({
        id: 'hist-' + now + '-' + Math.random().toString(36).slice(2, 6),
        userId,
        trackId: track.id,
        track,
        durationListened: Number(durationListened) || 0,
        totalDuration: Number(track.duration) || 0,
        completionRate: Number(completionRate) || 0,
        skipped: Boolean(skipped),
        playedAt: new Date().toISOString()
      });
    }

    if (skipped) {
      this.recordSkip(userId, track, completionRate);
    }

    if (this.data.history.length > 1500) {
      this.data.history = this.data.history.slice(0, 1500);
    }
    this.save();
    return true;
  }

  // --- Skips ---
  recordSkip(userId, track, completionRate = 0) {
    if (!userId || !track || !track.id) return;
    this.data.skips.unshift({
      id: 'skip-' + Date.now(),
      userId,
      trackId: track.id,
      title: track.title || '',
      artist: track.artist || '',
      album: track.album || '',
      language: track.language || '',
      completionRate: Number(completionRate) || 0,
      skippedAt: new Date().toISOString()
    });
    if (this.data.skips.length > 800) {
      this.data.skips = this.data.skips.slice(0, 800);
    }
    this.save();
  }

  getUserSkips(userId, limit = 150) {
    return this.data.skips
      .filter(s => s.userId === userId)
      .sort((a, b) => new Date(b.skippedAt) - new Date(a.skippedAt))
      .slice(0, limit);
  }

  // --- Search History ---
  recordSearch(userId, query, meta = {}) {
    if (!userId || !query || !query.trim()) return;
    const clean = query.trim();
    const existingIdx = this.data.searches.findIndex(
      s => s.userId === userId && s.query.toLowerCase() === clean.toLowerCase()
    );
    const entry = {
      id: 'srch-' + Date.now(),
      userId,
      query: clean,
      type: meta.type || 'general',
      matchedAlbum: meta.matchedAlbum || null,
      matchedArtist: meta.matchedArtist || null,
      language: meta.language || null,
      searchedAt: new Date().toISOString()
    };
    if (existingIdx !== -1) {
      this.data.searches.splice(existingIdx, 1);
    }
    this.data.searches.unshift(entry);
    if (this.data.searches.length > 500) {
      this.data.searches = this.data.searches.slice(0, 500);
    }
    this.save();
    return entry;
  }

  getUserSearches(userId, limit = 20) {
    return this.data.searches
      .filter(s => s.userId === userId)
      .sort((a, b) => new Date(b.searchedAt) - new Date(a.searchedAt))
      .slice(0, limit);
  }

  removeUserSearch(userId, query) {
    this.data.searches = this.data.searches.filter(
      s => !(s.userId === userId && s.query.toLowerCase() === String(query).toLowerCase())
    );
    this.save();
  }

  clearUserSearches(userId) {
    this.data.searches = this.data.searches.filter(s => s.userId !== userId);
    this.save();
  }

  clearUserHistory(userId) {
    this.data.history = this.data.history.filter(h => h.userId !== userId);
    this.data.skips = this.data.skips.filter(s => s.userId !== userId);
    this.save();
  }

  // --- Per-User Queue Persistence ---
  getUserQueue(userId) {
    return this.data.queues[userId] || {
      currentTrack: null,
      queue: [],
      historyQueue: [],
      playbackSource: null,
      shuffle: false,
      repeatMode: 'off'
    };
  }

  saveUserQueue(userId, queueState) {
    if (!userId || !queueState) return null;
    this.data.queues[userId] = {
      currentTrack: queueState.currentTrack || null,
      queue: Array.isArray(queueState.queue) ? queueState.queue.slice(0, 150) : [],
      historyQueue: Array.isArray(queueState.historyQueue) ? queueState.historyQueue.slice(0, 50) : [],
      playbackSource: queueState.playbackSource || null,
      shuffle: Boolean(queueState.shuffle),
      repeatMode: queueState.repeatMode || 'off',
      updatedAt: new Date().toISOString()
    };
    this.save();
    return this.data.queues[userId];
  }
}

module.exports = new Database();
