const express = require('express');
const router = express.Router();
const db = require('../database');
const { optionalAuth } = require('./auth');

// --- Liked Songs ---
router.get('/likes', optionalAuth, (req, res) => {
  const likes = db.getUserLikes(req.user.id);
  res.json({ total: likes.length, tracks: likes });
});

router.post('/likes', optionalAuth, (req, res) => {
  const { track } = req.body;
  if (!track || !track.id) {
    return res.status(400).json({ error: 'Valid track object is required' });
  }
  db.addLike(req.user.id, track);
  res.json({ success: true, message: 'Track added to Liked Songs', trackId: track.id });
});

router.delete('/likes/:trackId', optionalAuth, (req, res) => {
  db.removeLike(req.user.id, req.params.trackId);
  res.json({ success: true, message: 'Track removed from Liked Songs', trackId: req.params.trackId });
});

router.get('/likes/:trackId/check', optionalAuth, (req, res) => {
  const isLiked = db.isLiked(req.user.id, req.params.trackId);
  res.json({ trackId: req.params.trackId, isLiked });
});

// --- Playlists CRUD (User-Isolated & Persistent) ---
router.get('/playlists', optionalAuth, (req, res) => {
  const playlists = db.getUserPlaylists(req.user.id);
  res.json(playlists);
});

router.post('/playlists', optionalAuth, (req, res) => {
  const { id, title, description, coverUrl, tracks, source, sourceUrl } = req.body;
  const newPlaylist = db.createPlaylist(req.user.id, {
    id,
    title,
    description,
    coverUrl,
    tracks,
    source,
    sourceUrl
  });
  res.status(201).json(newPlaylist);
});

router.get('/playlists/:id', optionalAuth, (req, res) => {
  const pl = db.getPlaylistById(req.params.id, req.user.id);
  if (!pl) {
    return res.status(404).json({ error: 'Playlist not found' });
  }
  res.json(pl);
});

router.put('/playlists/:id', optionalAuth, (req, res) => {
  const { title, description, coverUrl, tracks } = req.body;
  const updated = db.updatePlaylist(req.params.id, req.user.id, {
    title,
    description,
    coverUrl,
    tracks
  });
  if (!updated) {
    return res.status(404).json({ error: 'Playlist not found' });
  }
  res.json(updated);
});

router.put('/playlists/:id/reorder', optionalAuth, (req, res) => {
  const { trackIds } = req.body;
  if (!Array.isArray(trackIds)) {
    return res.status(400).json({ error: 'trackIds array is required' });
  }
  const updated = db.reorderPlaylistTracks(req.params.id, req.user.id, trackIds);
  if (!updated) {
    return res.status(404).json({ error: 'Playlist not found' });
  }
  res.json(updated);
});

router.post('/playlists/:id/tracks', optionalAuth, (req, res) => {
  const { track } = req.body;
  if (!track || !track.id) {
    return res.status(400).json({ error: 'Valid track object is required' });
  }
  const updated = db.addTrackToPlaylist(req.params.id, req.user.id, track);
  if (!updated) {
    return res.status(404).json({ error: 'Playlist not found' });
  }
  res.json(updated);
});

router.delete('/playlists/:id/tracks/:trackId', optionalAuth, (req, res) => {
  const updated = db.removeTrackFromPlaylist(req.params.id, req.user.id, req.params.trackId);
  if (!updated) {
    return res.status(404).json({ error: 'Playlist not found' });
  }
  res.json(updated);
});

router.delete('/playlists/:id', optionalAuth, (req, res) => {
  db.deletePlaylist(req.params.id, req.user.id);
  res.json({ success: true, message: 'Playlist deleted' });
});

// --- Listening History ---
router.get('/history', optionalAuth, (req, res) => {
  const limit = parseInt(req.query.limit, 10) || 40;
  const history = db.getUserHistory(req.user.id, limit);
  res.json(history);
});

router.post('/history', optionalAuth, (req, res) => {
  const { track, completionRate, skipped, durationListened } = req.body;
  if (!track || !track.id) {
    return res.status(400).json({ error: 'Valid track is required' });
  }
  db.recordHistory(req.user.id, track, completionRate ?? 1.0, Boolean(skipped), durationListened || 0);
  res.json({ success: true });
});

router.delete('/history', optionalAuth, (req, res) => {
  db.clearUserHistory(req.user.id);
  res.json({ success: true });
});

// --- Search History ---
router.get('/searches', optionalAuth, (req, res) => {
  const limit = parseInt(req.query.limit, 10) || 15;
  res.json(db.getUserSearches(req.user.id, limit));
});

router.post('/searches', optionalAuth, (req, res) => {
  const { query, type, matchedAlbum, matchedArtist, language } = req.body;
  if (!query || !String(query).trim()) {
    return res.status(400).json({ error: 'Query is required' });
  }
  const entry = db.recordSearch(req.user.id, query, { type, matchedAlbum, matchedArtist, language });
  res.json({ success: true, entry });
});

router.delete('/searches/:query', optionalAuth, (req, res) => {
  db.removeUserSearch(req.user.id, req.params.query);
  res.json({ success: true });
});

router.delete('/searches', optionalAuth, (req, res) => {
  db.clearUserSearches(req.user.id);
  res.json({ success: true });
});

// --- Queue Persistence ---
router.get('/queue', optionalAuth, (req, res) => {
  res.json(db.getUserQueue(req.user.id));
});

router.put('/queue', optionalAuth, (req, res) => {
  const saved = db.saveUserQueue(req.user.id, req.body);
  res.json(saved);
});

module.exports = router;
