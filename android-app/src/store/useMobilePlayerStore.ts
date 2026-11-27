import { create } from 'zustand';
import { Track, Playlist, Album, Artist, SearchAllResult } from '../types';
import { recommendationEngine } from '../services/recommendationEngine';
import { getApiHost, api } from '../services/api';
import { useAuthStore } from './useAuthStore';
import { MelodyxMedia } from '../services/melodyxNativeMedia';

function getUserQueueKey(): string {
  const uid = useAuthStore.getState().user?.id;
  return uid ? `melodyx_u_${uid}_queue_state` : 'melodyx_guest_queue_state';
}

function getUserLikedIdsKey(): string {
  const uid = useAuthStore.getState().user?.id;
  return uid ? `melodyx_u_${uid}_liked_ids` : 'melodyx_liked_ids';
}

function getUserLikedTracksKey(): string {
  const uid = useAuthStore.getState().user?.id;
  return uid ? `melodyx_u_${uid}_liked_tracks` : 'melodyx_liked_tracks';
}

function loadSavedQueueState(): {
  currentTrack: Track | null;
  queue: Track[];
  historyQueue: Track[];
  shuffle: boolean;
  repeatMode: 'off' | 'all' | 'one';
} {
  try {
    const raw = localStorage.getItem(getUserQueueKey());
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        currentTrack: parsed.currentTrack || null,
        queue: Array.isArray(parsed.queue) ? parsed.queue : [],
        historyQueue: Array.isArray(parsed.historyQueue) ? parsed.historyQueue : [],
        shuffle: Boolean(parsed.shuffle),
        repeatMode: parsed.repeatMode || 'off'
      };
    }
  } catch (e) { }
  return { currentTrack: null, queue: [], historyQueue: [], shuffle: false, repeatMode: 'off' };
}

function loadSavedLikedIds(): string[] {
  try {
    const raw =
      localStorage.getItem(getUserLikedIdsKey()) ||
      localStorage.getItem('melodyx_liked_ids') ||
      localStorage.getItem('soundwave_liked_ids');
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

interface MobilePlayerStore {
  currentTrack: Track | null;
  isPlaying: boolean;
  isBuffering: boolean;
  playbackError: string | null;
  progress: number;
  duration: number;
  shuffle: boolean;
  repeatMode: 'off' | 'all' | 'one';
  queue: Track[];
  historyQueue: Track[];
  likedTrackIds: string[];
  playbackSource: 'search' | 'playlist' | 'library' | 'home' | 'album' | null;

  // Navigation & Overlays
  currentTab: 'home' | 'search' | 'library' | 'settings';
  libraryRevision: number;
  searchQuery: string;
  searchTab: 'all' | 'songs' | 'albums' | 'artists';
  searchResults: SearchAllResult | null;
  selectedPlaylist: Playlist | null;
  selectedAlbum: Album | null;
  isAlbumLoading: boolean;
  selectedArtist: Artist | null;
  isArtistLoading: boolean;
  isFullScreenOpen: boolean;
  isQueueOpen: boolean;
  isLyricsActive: boolean;
  isOptionsMenuOpen: boolean;
  selectedTrackForOptions: Track | null;
  toastMessage: string | null;
  movieRecommendations: {
    movieTitle: string;
    composer: string;
    language: string;
    tracks: Track[];
    albums: Album[];
  } | null;

  // Playback Actions
  playTrack: (
    track: Track,
    newQueue?: Track[],
    source?: 'search' | 'playlist' | 'library' | 'home' | 'album'
  ) => void;
  togglePlay: () => void;
  pause: () => void;
  resume: () => void;
  nextTrack: (isManualSkip?: boolean) => void;
  previousTrack: () => void;
  seek: (seconds: number) => void;
  toggleShuffle: () => void;
  toggleRepeat: () => void;
  toggleLike: (track: Track) => void;

  // Spotify-Inspired Queue Operations
  addToQueue: (track: Track) => void;
  playNext: (track: Track) => void;
  removeFromQueue: (index: number) => void;
  reorderQueue: (fromIndex: number, toIndex: number) => void;
  playQueueIndex: (index: number) => void;
  clearQueue: () => void;

  // Navigation & Details Loaders
  setCurrentTab: (tab: 'home' | 'search' | 'library' | 'settings') => void;
  bumpLibraryRevision: () => void;
  setSearchState: (patch: {
    searchQuery?: string;
    searchTab?: 'all' | 'songs' | 'albums' | 'artists';
    searchResults?: SearchAllResult | null;
  }) => void;
  refreshMovieRecommendations: (seedTrack: Track | null) => Promise<void>;
  setSelectedPlaylist: (playlist: Playlist | null) => void;
  openAlbum: (album: Album | { id: string; title?: string }) => Promise<void>;
  closeAlbum: () => void;
  openArtist: (artist: Artist | { id: string; name?: string }) => Promise<void>;
  closeArtist: () => void;
  setFullScreenOpen: (open: boolean) => void;
  setQueueOpen: (open: boolean) => void;
  toggleLyricsActive: () => void;
  openOptionsMenu: (track: Track) => void;
  closeOptionsMenu: () => void;
  showToast: (msg: string) => void;
  reloadUserScopedData: () => void;
}

const audioElement = new Audio();
audioElement.preload = 'auto';

let wakeLockSentinel: any = null;
async function acquireWakeLock() {
  if ('wakeLock' in navigator && !wakeLockSentinel) {
    try {
      wakeLockSentinel = await (navigator as any).wakeLock.request('screen');
      wakeLockSentinel.addEventListener('release', () => {
        wakeLockSentinel = null;
      });
    } catch (e) { }
  }
}

function releaseWakeLock() {
  if (wakeLockSentinel) {
    try {
      wakeLockSentinel.release();
    } catch (e) { }
    wakeLockSentinel = null;
  }
}

function updateMediaSession(
  track: Track,
  isPlaying: boolean,
  seekAction: (sec: number) => void,
  toggleAction: () => void,
  nextAction: () => void,
  prevAction: () => void
) {
  try {
    MelodyxMedia.updateMetadata({
      title: track.title,
      artist: track.artist,
      album: track.album || '',
      artwork: track.artwork || '',
      duration: Math.floor(track.duration || 0),
      position: Math.floor(audioElement.currentTime || 0),
      isPlaying
    }).catch(() => {});
  } catch (e) { }

  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: track.album,
      artwork: [
        { src: track.artwork || '/logo.png', sizes: '96x96', type: 'image/jpeg' },
        { src: track.artwork || '/logo.png', sizes: '256x256', type: 'image/jpeg' },
        { src: track.artwork || '/logo.png', sizes: '512x512', type: 'image/jpeg' }
      ]
    });

    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    navigator.mediaSession.setActionHandler('play', toggleAction);
    navigator.mediaSession.setActionHandler('pause', toggleAction);
    navigator.mediaSession.setActionHandler('nexttrack', nextAction);
    navigator.mediaSession.setActionHandler('previoustrack', prevAction);
    navigator.mediaSession.setActionHandler('seekto', details => {
      if (details.seekTime !== undefined) seekAction(details.seekTime);
    });
    try {
      navigator.mediaSession.setActionHandler('seekbackward', details => {
        seekAction(Math.max(0, audioElement.currentTime - (details.seekOffset || 10)));
      });
      navigator.mediaSession.setActionHandler('seekforward', details => {
        seekAction(Math.min(audioElement.duration || 0, audioElement.currentTime + (details.seekOffset || 10)));
      });
    } catch (e) { }
  }
}

let lastControlTime = 0;
let lastControlType = '';
const handleNativeMediaAction = (type: string, fn: () => void) => {
  const now = Date.now();
  if (now - lastControlTime < 350 && lastControlType === type) return;
  lastControlTime = now;
  lastControlType = type;
  fn();
};

(window as any).__melodyx_nativePlay = () => handleNativeMediaAction('play', () => useMobilePlayerStore.getState().resume());
(window as any).__melodyx_nativePause = () => handleNativeMediaAction('pause', () => useMobilePlayerStore.getState().pause());
(window as any).__melodyx_nativeToggle = () => handleNativeMediaAction('toggle', () => useMobilePlayerStore.getState().togglePlay());
(window as any).__melodyx_nativeNext = () => handleNativeMediaAction('next', () => useMobilePlayerStore.getState().nextTrack(true));
(window as any).__melodyx_nativePrev = () => handleNativeMediaAction('prev', () => useMobilePlayerStore.getState().previousTrack());
(window as any).__melodyx_nativeStop = () => handleNativeMediaAction('stop', () => useMobilePlayerStore.getState().pause());
(window as any).__melodyx_nativeSeek = (sec: number) => useMobilePlayerStore.getState().seek(sec);

try {
  MelodyxMedia.addListener('mediaAction', ({ action, position }) => {
    const s = useMobilePlayerStore.getState();
    if (action.includes('TOGGLE')) handleNativeMediaAction('toggle', () => s.togglePlay());
    else if (action.includes('PLAY')) handleNativeMediaAction('play', () => s.resume());
    else if (action.includes('PAUSE') || action.includes('STOP')) handleNativeMediaAction('pause', () => s.pause());
    else if (action.includes('NEXT')) handleNativeMediaAction('next', () => s.nextTrack(true));
    else if (action.includes('PREV')) handleNativeMediaAction('prev', () => s.previousTrack());
    else if (action.includes('SEEK') && position !== undefined) s.seek(position);
  });
  MelodyxMedia.requestNotificationPermission().catch(() => {});
} catch (e) { }

let lastNativeProgressUpdate = 0;
let lastTelemetryUpdate = 0;
let toastTimer: any = null;

export const useMobilePlayerStore = create<MobilePlayerStore>((set, get) => {
  const initialQueueState = loadSavedQueueState();

  const persistQueueSnapshot = () => {
    const s = get();
    const snapshot = {
      currentTrack: s.currentTrack,
      queue: s.queue.slice(0, 120),
      historyQueue: s.historyQueue.slice(0, 40),
      playbackSource: s.playbackSource,
      shuffle: s.shuffle,
      repeatMode: s.repeatMode
    };
    try {
      localStorage.setItem(getUserQueueKey(), JSON.stringify(snapshot));
    } catch (e) { }
    api.syncQueue(snapshot);
  };

  audioElement.addEventListener('timeupdate', () => {
    const curTime = audioElement.currentTime;
    const totalDur = audioElement.duration || get().duration || 0;
    set({ progress: curTime });

    const now = Date.now();
    if (now - lastNativeProgressUpdate > 1000) {
      lastNativeProgressUpdate = now;
      try {
        MelodyxMedia.updatePlaybackState({
          isPlaying: !audioElement.paused,
          position: Math.floor(curTime),
          duration: Math.floor(totalDur)
        }).catch(() => {});
      } catch (e) { }
    }

    // Track listening duration & completion % periodically
    if (now - lastTelemetryUpdate > 5000) {
      lastTelemetryUpdate = now;
      const curTrack = get().currentTrack;
      if (curTrack && totalDur > 0 && curTime > 3) {
        recommendationEngine.recordListeningProgress(curTrack, curTime, totalDur);
      }
    }

    if ('mediaSession' in navigator && audioElement.duration) {
      try {
        navigator.mediaSession.setPositionState({
          duration: audioElement.duration,
          playbackRate: audioElement.playbackRate,
          position: curTime
        });
      } catch (e) { }
    }
  });

  audioElement.addEventListener('loadedmetadata', () => {
    const realDuration = audioElement.duration;
    if (realDuration && !isNaN(realDuration) && isFinite(realDuration)) {
      set({ duration: realDuration, isBuffering: false, playbackError: null });
    }
  });

  audioElement.addEventListener('canplay', () => set({ isBuffering: false }));
  audioElement.addEventListener('waiting', () => set({ isBuffering: true }));
  audioElement.addEventListener('stalled', () => set({ isBuffering: true }));

  audioElement.addEventListener('playing', () => {
    acquireWakeLock();
    set({ isBuffering: false, isPlaying: true, playbackError: null });
  });

  audioElement.addEventListener('pause', () => releaseWakeLock());

  audioElement.addEventListener('error', () => {
    const track = get().currentTrack;
    if (track && track.title) {
      // Force fresh URL resolution on expired/failed stream
      api
        .resolveTrackStream(track, true)
        .then(stream => {
          const cur = get().currentTrack;
          if (stream && cur && cur.id === track.id && audioElement.src !== stream) {
            track.directStreamUrl = stream;
            track.audioUrl = stream;
            audioElement.src = stream;
            audioElement.play().catch(() => {
              set({ isBuffering: false, isPlaying: false, playbackError: 'Audio stream temporarily unavailable.' });
            });
            return;
          }
          set({ isBuffering: false, isPlaying: false, playbackError: 'Audio stream temporarily unavailable.' });
        })
        .catch(() => {
          set({ isBuffering: false, isPlaying: false, playbackError: 'Audio stream temporarily unavailable.' });
        });
      return;
    }
    set({ isBuffering: false, isPlaying: false, playbackError: 'Audio stream temporarily unavailable.' });
  });

  audioElement.addEventListener('ended', () => {
    const { currentTrack, duration, repeatMode, nextTrack } = get();
    if (currentTrack) {
      recommendationEngine.recordPlay(currentTrack, 1.0, duration || currentTrack.duration);
      api.recordBehaviorEvent({
        type: 'play',
        track: currentTrack,
        durationListened: duration || currentTrack.duration,
        completionRate: 1.0,
        skipped: false
      });
    }
    if (repeatMode === 'one') {
      audioElement.currentTime = 0;
      audioElement.play().catch(console.warn);
    } else {
      nextTrack(false);
    }
  });

  return {
    currentTrack: initialQueueState.currentTrack,
    isPlaying: false,
    isBuffering: false,
    playbackError: null,
    progress: 0,
    duration: initialQueueState.currentTrack?.duration || 0,
    shuffle: initialQueueState.shuffle,
    repeatMode: initialQueueState.repeatMode,
    queue: initialQueueState.queue,
    historyQueue: initialQueueState.historyQueue,
    likedTrackIds: loadSavedLikedIds(),
    playbackSource: null,

    currentTab: 'home',
    libraryRevision: 0,
    searchQuery: '',
    searchTab: 'all',
    searchResults: null,
    selectedPlaylist: null,
    selectedAlbum: null,
    isAlbumLoading: false,
    selectedArtist: null,
    isArtistLoading: false,
    isFullScreenOpen: false,
    isQueueOpen: false,
    isLyricsActive: false,
    isOptionsMenuOpen: false,
    selectedTrackForOptions: null,
    toastMessage: null,
    movieRecommendations: null,

    bumpLibraryRevision: () => set(s => ({ libraryRevision: s.libraryRevision + 1 })),

    setSearchState: patch => set(patch),

    refreshMovieRecommendations: async (seedTrack: Track | null) => {
      if (!seedTrack) return;
      try {
        const rec = await api.getMovieRecommendations(seedTrack);
        if (rec) {
          set({ movieRecommendations: rec });
        }
      } catch (e) { }
    },

    showToast: (msg: string) => {
      if (toastTimer) clearTimeout(toastTimer);
      set({ toastMessage: msg });
      toastTimer = setTimeout(() => set({ toastMessage: null }), 2200);
    },

    reloadUserScopedData: () => {
      const q = loadSavedQueueState();
      set({
        likedTrackIds: loadSavedLikedIds(),
        currentTrack: q.currentTrack,
        queue: q.queue,
        historyQueue: q.historyQueue,
        isPlaying: false
      });
    },

    setSelectedPlaylist: (playlist: Playlist | null) => set({ selectedPlaylist: playlist }),

    openAlbum: async (albumOrId: Album | { id: string; title?: string }) => {
      const hasTracks = 'tracks' in albumOrId && Array.isArray(albumOrId.tracks) && albumOrId.tracks.length > 0;
      if (hasTracks) {
        set({ selectedAlbum: albumOrId as Album, isAlbumLoading: false });
        return;
      }
      // Open modal/drawer immediately with preview metadata, then fetch full tracklist
      set({
        selectedAlbum: {
          id: albumOrId.id,
          title: albumOrId.title || 'Loading Album...',
          artist: (albumOrId as Album).artist || '',
          artwork: (albumOrId as Album).artwork || '/logo.png',
          releaseYear: (albumOrId as Album).releaseYear,
          language: (albumOrId as Album).language,
          tracks: []
        },
        isAlbumLoading: true
      });
      const full = await api.getAlbumDetails(albumOrId.id, albumOrId.title || '');
      if (full) {
        set({ selectedAlbum: full, isAlbumLoading: false });
      } else {
        set({ isAlbumLoading: false });
      }
    },

    closeAlbum: () => set({ selectedAlbum: null, isAlbumLoading: false }),

    openArtist: async (artistOrId: Artist | { id: string; name?: string }) => {
      set({
        selectedArtist: {
          id: artistOrId.id,
          name: artistOrId.name || 'Artist',
          artwork: (artistOrId as Artist).artwork || '/logo.png',
          topTracks: (artistOrId as Artist).topTracks || [],
          topAlbums: (artistOrId as Artist).topAlbums || []
        },
        isArtistLoading: true
      });
      const full = await api.getArtistDetails(artistOrId.id, artistOrId.name || '');
      if (full) {
        set({ selectedArtist: full, isArtistLoading: false });
      } else {
        set({ isArtistLoading: false });
      }
    },

    closeArtist: () => set({ selectedArtist: null, isArtistLoading: false }),

    playTrack: (track: Track, newQueue?: Track[], source?: 'search' | 'playlist' | 'library' | 'home' | 'album') => {
      if (!useAuthStore.getState().isAuthenticated) {
        useAuthStore.getState().openAuthModal('Sign in with Google to play songs and access full music playback.');
        return;
      }

      const prevState = get();
      // Record completion/history for previous playing track if user switched mid-song
      if (prevState.currentTrack && prevState.currentTrack.id !== track.id) {
        const curSec = audioElement.currentTime || 0;
        const totDur = audioElement.duration || prevState.duration || 0;
        const rate = totDur > 0 ? curSec / totDur : 0;
        if (curSec > 2) {
          recommendationEngine.recordListeningProgress(prevState.currentTrack, curSec, totDur);
          api.recordBehaviorEvent({
            type: 'progress',
            track: prevState.currentTrack,
            durationListened: curSec,
            completionRate: rate
          });
        }
        // Push previous track into session historyQueue (no adjacent duplicates)
        const updatedHist = [
          prevState.currentTrack,
          ...prevState.historyQueue.filter(h => h.id !== prevState.currentTrack!.id)
        ].slice(0, 40);
        set({ historyQueue: updatedHist });
      }

      if (source) set({ playbackSource: source });

      const curQueue = get().queue;
      if (newQueue && newQueue.length > 0) {
        const hasTrack = newQueue.some(t => t.id === track.id);
        set({ queue: hasTrack ? newQueue : [track, ...newQueue] });
      } else if (!curQueue.some(t => t.id === track.id)) {
        set({ queue: [track, ...curQueue] });
      }

      try {
        recommendationEngine.recordPlay(track, 0.5, 0);
        api.recordBehaviorEvent({ type: 'play', track, durationListened: 0, completionRate: 0.5 });
      } catch (e) { }

      // Dynamically identify & refresh movie-based recommendations from what the user is playing
      get().refreshMovieRecommendations(track);

      set({
        currentTrack: track,
        isPlaying: true,
        isBuffering: true,
        playbackError: null,
        progress: 0,
        duration: track.duration || 0
      });
      persistQueueSnapshot();

      let streamSrc = track.directStreamUrl || track.audioUrl || '';
      const host = getApiHost();
      if (streamSrc.startsWith('/')) streamSrc = `${host}${streamSrc}`;
      else if (streamSrc.startsWith('http://localhost:5000')) streamSrc = streamSrc.replace('http://localhost:5000', host);

      if (!streamSrc) {
        api
          .resolveTrackStream(track)
          .then(resolved => {
            const cur = get().currentTrack;
            if (resolved && cur && cur.id === track.id) {
              track.directStreamUrl = resolved;
              track.audioUrl = resolved;
              audioElement.src = resolved;
              audioElement.play().catch(console.warn);
            } else if (cur && cur.id === track.id) {
              set({ isBuffering: false, isPlaying: false, playbackError: 'Audio stream currently unavailable.' });
            }
          })
          .catch(() => {
            const cur = get().currentTrack;
            if (cur && cur.id === track.id) {
              set({ isBuffering: false, isPlaying: false, playbackError: 'Audio stream currently unavailable.' });
            }
          });
      } else {
        audioElement.src = streamSrc;
        audioElement.play().catch(console.warn);
      }

      updateMediaSession(
        track,
        true,
        sec => get().seek(sec),
        () => get().togglePlay(),
        () => get().nextTrack(true),
        () => get().previousTrack()
      );
    },

    togglePlay: () => {
      if (!useAuthStore.getState().isAuthenticated) {
        useAuthStore.getState().openAuthModal('Sign in with Google to play songs and access full music playback.');
        return;
      }
      const { isPlaying, currentTrack, queue, playTrack } = get();
      if (!currentTrack && queue.length > 0) {
        playTrack(queue[0]);
        return;
      }
      if (!currentTrack) return;

      if (isPlaying) {
        get().pause();
      } else {
        // Handle restored track where audioElement.src isn't loaded yet
        if (!audioElement.src) {
          playTrack(currentTrack, queue);
          return;
        }
        get().resume();
      }
    },

    pause: () => {
      audioElement.pause();
      set({ isPlaying: false });
      if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused';
      try {
        MelodyxMedia.updatePlaybackState({
          isPlaying: false,
          position: Math.floor(audioElement.currentTime),
          duration: Math.floor(audioElement.duration || 0)
        }).catch(() => {});
      } catch (e) { }
    },

    resume: () => {
      const { currentTrack, queue, playTrack } = get();
      if (!audioElement.src && currentTrack) {
        playTrack(currentTrack, queue);
        return;
      }
      audioElement.play().catch(console.warn);
      set({ isPlaying: true });
      if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
      try {
        MelodyxMedia.updatePlaybackState({
          isPlaying: true,
          position: Math.floor(audioElement.currentTime),
          duration: Math.floor(audioElement.duration || 0)
        }).catch(() => {});
      } catch (e) { }
    },

    // --- Queue Management ---
    addToQueue: (track: Track) => {
      if (!track || !track.id) return;
      const { currentTrack, queue, playTrack, showToast } = get();
      if (!currentTrack) {
        playTrack(track, [track]);
        return;
      }
      // Append at the end of upcoming tracks (avoid duplicate if already queued at tail)
      const filtered = queue.filter((t, idx) => idx === queue.findIndex(q => q.id === currentTrack.id) || t.id !== track.id);
      const updated = [...filtered, track];
      set({ queue: updated });
      persistQueueSnapshot();
      showToast(`Added "${track.title}" to queue`);
    },

    playNext: (track: Track) => {
      if (!track || !track.id) return;
      const { currentTrack, queue, playTrack, showToast } = get();
      if (!currentTrack) {
        playTrack(track, [track]);
        return;
      }
      const curIdx = queue.findIndex(t => t.id === currentTrack.id);
      const copy = queue.filter(t => t.id !== track.id || t.id === currentTrack.id);
      const newCurIdx = copy.findIndex(t => t.id === currentTrack.id);
      const insertAt = newCurIdx >= 0 ? newCurIdx + 1 : 0;
      if (track.id !== currentTrack.id) {
        copy.splice(insertAt, 0, track);
      } else if (curIdx === -1) {
        copy.unshift(track);
      }
      set({ queue: copy });
      persistQueueSnapshot();
      showToast(`Playing "${track.title}" next`);
    },

    removeFromQueue: (index: number) => {
      const { queue, currentTrack, showToast } = get();
      if (index < 0 || index >= queue.length) return;
      const target = queue[index];
      if (currentTrack && target.id === currentTrack.id) {
        showToast('Cannot remove the currently playing song');
        return;
      }
      const updated = queue.filter((_, idx) => idx !== index);
      set({ queue: updated });
      persistQueueSnapshot();
    },

    reorderQueue: (fromIndex: number, toIndex: number) => {
      const { queue } = get();
      if (
        fromIndex < 0 ||
        fromIndex >= queue.length ||
        toIndex < 0 ||
        toIndex >= queue.length ||
        fromIndex === toIndex
      ) {
        return;
      }
      const updated = [...queue];
      const [moved] = updated.splice(fromIndex, 1);
      updated.splice(toIndex, 0, moved);
      set({ queue: updated });
      persistQueueSnapshot();
    },

    playQueueIndex: (index: number) => {
      const { queue, playTrack } = get();
      if (index >= 0 && index < queue.length) {
        playTrack(queue[index], queue);
      }
    },

    clearQueue: () => {
      const { currentTrack, showToast } = get();
      const updated = currentTrack ? [currentTrack] : [];
      set({ queue: updated });
      persistQueueSnapshot();
      showToast('Upcoming queue cleared');
    },

    nextTrack: (isManualSkip: boolean = true) => {
      const { queue, currentTrack, shuffle, playTrack, repeatMode } = get();
      if (isManualSkip && currentTrack) {
        const curSec = audioElement.currentTime || 0;
        const totDur = audioElement.duration || currentTrack.duration || 0;
        recommendationEngine.recordSkip(currentTrack, curSec, totDur);
        if (totDur > 0 && curSec / totDur < 0.4 && curSec < 50) {
          api.recordBehaviorEvent({
            type: 'skip',
            track: currentTrack,
            durationListened: curSec,
            completionRate: curSec / totDur,
            skipped: true
          });
        }
      }

      if (!queue.length) return;
      const currentIndex = queue.findIndex(t => t.id === currentTrack?.id);

      if (shuffle && queue.length > 1) {
        let randIdx = Math.floor(Math.random() * queue.length);
        if (randIdx === currentIndex) randIdx = (currentIndex + 1) % queue.length;
        playTrack(queue[randIdx], queue);
        return;
      }

      if (currentIndex >= 0 && currentIndex < queue.length - 1) {
        playTrack(queue[currentIndex + 1], queue);
        return;
      }

      if (repeatMode === 'all') {
        playTrack(queue[0], queue);
        return;
      }

      // Queue reached end: identify movie/music from playing track and queue movie-based recommendations
      const curSeed = currentTrack;
      if (curSeed) {
        api.getMovieRecommendations(curSeed).then(movieRec => {
          const curQueue = get().queue;
          const existingIds = new Set(curQueue.map(t => t.id));
          const movieTracks = (movieRec?.tracks || []).filter(t => t.id && !existingIds.has(t.id));
          if (movieTracks.length > 0) {
            const updatedQueue = [...curQueue, ...movieTracks];
            set({ queue: updatedQueue, movieRecommendations: movieRec });
            playTrack(movieTracks[0], updatedQueue);
            return;
          }

          // Fallback to local behavioral autoplay
          try {
            const feed = api.getCachedFeedSnapshot();
            const catalogPool: Track[] = feed
              ? [...(feed.trendingTelugu || []), ...(feed.trendingHindi || []), ...(feed.trendingEnglish || [])]
              : [];
            const autoplayTracks = recommendationEngine.getNextAutoplayTracks(curSeed, curQueue, catalogPool);
            if (autoplayTracks.length > 0) {
              const updatedQueue = [...curQueue, ...autoplayTracks];
              set({ queue: updatedQueue });
              playTrack(autoplayTracks[0], updatedQueue);
              return;
            }
          } catch (e) { }

          set({ isPlaying: false });
        }).catch(() => {
          set({ isPlaying: false });
        });
        return;
      }

      set({ isPlaying: false });
    },

    previousTrack: () => {
      const { queue, currentTrack, historyQueue, playTrack } = get();
      if (audioElement.currentTime > 3) {
        audioElement.currentTime = 0;
        set({ progress: 0 });
        return;
      }
      if (!queue.length && historyQueue.length > 0) {
        playTrack(historyQueue[0]);
        return;
      }
      if (!queue.length) return;
      const currentIndex = queue.findIndex(t => t.id === currentTrack?.id);
      if (currentIndex > 0) {
        playTrack(queue[currentIndex - 1], queue);
      } else if (historyQueue.length > 0) {
        playTrack(historyQueue[0]);
      } else {
        playTrack(queue[queue.length - 1], queue);
      }
    },

    seek: (seconds: number) => {
      if (isNaN(seconds) || seconds < 0) return;
      audioElement.currentTime = seconds;
      set({ progress: seconds });
      try {
        MelodyxMedia.updatePlaybackState({
          isPlaying: !audioElement.paused,
          position: Math.floor(seconds),
          duration: Math.floor(audioElement.duration || 0)
        }).catch(() => {});
      } catch (e) { }
    },

    toggleShuffle: () => {
      set(s => ({ shuffle: !s.shuffle }));
      persistQueueSnapshot();
    },

    toggleRepeat: () => {
      set(s => {
        const modes: ('off' | 'all' | 'one')[] = ['off', 'all', 'one'];
        return { repeatMode: modes[(modes.indexOf(s.repeatMode) + 1) % modes.length] };
      });
      persistQueueSnapshot();
    },

    toggleLike: (track: Track) => {
      const wasLiked = get().likedTrackIds.includes(track.id);
      set(s => {
        const isLiked = s.likedTrackIds.includes(track.id);
        const newLikes = isLiked ? s.likedTrackIds.filter(id => id !== track.id) : [...s.likedTrackIds, track.id];
        try {
          localStorage.setItem(getUserLikedIdsKey(), JSON.stringify(newLikes));
          localStorage.setItem('melodyx_liked_ids', JSON.stringify(newLikes));

          const rawLikedTracks =
            localStorage.getItem(getUserLikedTracksKey()) ||
            localStorage.getItem('melodyx_liked_tracks') ||
            localStorage.getItem('soundwave_liked_tracks');
          let likedTracks: Track[] = rawLikedTracks ? JSON.parse(rawLikedTracks) : [];
          if (isLiked) likedTracks = likedTracks.filter(t => t.id !== track.id);
          else likedTracks = [track, ...likedTracks.filter(t => t.id !== track.id)];

          localStorage.setItem(getUserLikedTracksKey(), JSON.stringify(likedTracks));
          localStorage.setItem('melodyx_liked_tracks', JSON.stringify(likedTracks));
        } catch (e) { }
        return { likedTrackIds: newLikes };
      });
      api.syncLike(track, !wasLiked);
      get().showToast(wasLiked ? 'Removed from Liked Songs' : 'Added to Liked Songs');
    },

    setCurrentTab: tab =>
      set(s => ({
        currentTab: tab,
        selectedAlbum: null,
        selectedArtist: null,
        isAlbumLoading: false,
        isArtistLoading: false,
        isOptionsMenuOpen: false,
        selectedTrackForOptions: null,
        isQueueOpen: false,
        isFullScreenOpen: false,
        selectedPlaylist: tab === 'library' && s.currentTab === 'library' ? null : tab === 'library' ? s.selectedPlaylist : null
      })),
    setFullScreenOpen: open => set({ isFullScreenOpen: open }),
    setQueueOpen: open => set({ isQueueOpen: open }),
    toggleLyricsActive: () => set(s => ({ isLyricsActive: !s.isLyricsActive })),
    openOptionsMenu: track => set({ isOptionsMenuOpen: true, selectedTrackForOptions: track }),
    closeOptionsMenu: () => set({ isOptionsMenuOpen: false, selectedTrackForOptions: null })
  };
});

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      const state = useMobilePlayerStore.getState();
      if (state.isPlaying && audioElement.paused) {
        audioElement.play().catch(console.warn);
      }
    }
  });
}
