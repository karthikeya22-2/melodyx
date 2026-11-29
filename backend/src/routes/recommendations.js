const express = require('express');
const router = express.Router();
const discovery = require('../services/recommendations');
const db = require('../database');
const { optionalAuth } = require('./auth');

// Full Personalized Hybrid Recommendation Feed
router.get('/personalized', optionalAuth, async (req, res) => {
  try {
    const feed = await discovery.getPersonalizedFeed(req.user.id);
    res.json(feed);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to compute recommendations' });
  }
});

// User Behavior Profile Summary (Language, Artist & Album affinities)
router.get('/profile', optionalAuth, (req, res) => {
  const profile = discovery.computeUserProfile(req.user.id);
  res.json({
    hasEnoughHistory: profile.hasEnoughHistory,
    topLanguages: profile.topLanguages,
    topArtists: profile.topArtists,
    topAlbums: profile.topAlbums
  });
});

// Record Behavior Event (play, progress, skip)
router.post('/event', optionalAuth, (req, res) => {
  const { type, track, durationListened, completionRate, skipped } = req.body;
  if (!track || !track.id) {
    return res.status(400).json({ error: 'Valid track object is required' });
  }
  if (type === 'skip' || skipped) {
    db.recordHistory(req.user.id, track, completionRate ?? 0, true, durationListened || 0);
  } else {
    db.recordHistory(req.user.id, track, completionRate ?? 1.0, false, durationListened || 0);
  }
  res.json({ success: true });
});

// Recently Played
router.get('/recent', optionalAuth, (req, res) => {
  const recent = discovery.getRecentlyPlayed(req.user.id);
  res.json(recent);
});

// Trending
router.get('/trending', async (req, res) => {
  try {
    const lang = req.query.language;
    const tracks = await discovery.getTrending(lang);
    res.json(tracks);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to load trending tracks' });
  }
});

// Genre
router.get('/genre/:genreId', async (req, res) => {
  try {
    const tracks = await discovery.getGenreTracks(req.params.genreId);
    res.json(tracks);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to load genre tracks' });
  }
});

module.exports = router;
