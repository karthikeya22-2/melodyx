import React, { useEffect, useState } from 'react';
import { Settings, History, Heart, Disc3, Film, Play } from 'lucide-react';
import { useMobilePlayerStore } from '../store/useMobilePlayerStore';
import { useAuthStore } from '../store/useAuthStore';
import { api, playlistStorage } from '../services/api';
import { Track, Album } from '../types';
import { recommendationEngine } from '../services/recommendationEngine';
import { AppLoadingScreen } from './AppLoadingScreen';

function getLocalGreeting(): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export const HomeScreen: React.FC = () => {
  const {
    playTrack,
    currentTrack,
    isPlaying,
    togglePlay,
    setCurrentTab,
    likedTrackIds,
    openAlbum,
    movieRecommendations,
    refreshMovieRecommendations
  } = useMobilePlayerStore();

  const { user, isAuthenticated } = useAuthStore();
  const [feed, setFeed] = useState<any>(() => api.getCachedFeedSnapshot());
  const [isLoading, setIsLoading] = useState<boolean>(() => !api.getCachedFeedSnapshot());
  const [greeting, setGreeting] = useState<string>(getLocalGreeting);
  const [selectedFilter, setSelectedFilter] = useState<'all' | 'telugu' | 'hindi' | 'english'>('all');

  useEffect(() => {
    setGreeting(getLocalGreeting());
    const interval = setInterval(() => setGreeting(getLocalGreeting()), 60000);
    return () => clearInterval(interval);
  }, []);

  const [featuredAlbumIdx, setFeaturedAlbumIdx] = React.useState<number>(0);
  const [albumShift, setAlbumShift] = React.useState<number>(() => Math.floor(Date.now() / 60000) % 6);
  const [isRefreshingAlbums, setIsRefreshingAlbums] = React.useState<boolean>(false);
  const [pauseAutoCycleUntil, setPauseAutoCycleUntil] = React.useState<number>(0);

  useEffect(() => {
    let mounted = true;
    api.getHomeFeed().then(homeData => {
      if (!mounted) return;
      if (homeData) setFeed(homeData);
      setIsLoading(false);
    });
    return () => {
      mounted = false;
    };
  }, [user?.id]);

  // Identify & refresh movie recommendations automatically whenever currentTrack or latest played song changes
  const recentlyPlayed = recommendationEngine.getRecentlyPlayed();
  const activeSeedTrack = currentTrack || recentlyPlayed[0] || null;

  useEffect(() => {
    if (activeSeedTrack && !movieRecommendations) {
      refreshMovieRecommendations(activeSeedTrack);
    }
  }, [activeSeedTrack?.id]);

  if (isLoading && !feed) {
    return <AppLoadingScreen />;
  }

  const allTracks: Track[] = [
    ...(feed?.trendingTelugu || []),
    ...(feed?.trendingHindi || []),
    ...(feed?.trendingEnglish || [])
  ];
  const allAlbums: Album[] = feed?.trendingAlbums || [];
  const userPlaylists = playlistStorage.getPlaylists();
  const localRecs = recommendationEngine.getRecommendations(allTracks, likedTrackIds, allAlbums, userPlaylists);

  const likedSongs = localRecs.likedSongs;
  const recentlyPlayedAlbums = localRecs.recentlyPlayedAlbums;

  // Quick Access Top 6 Grid (Adapts to Recently Played & Liked Songs)
  const quickShortcuts: Track[] = [];
  const seenShortcut = new Set<string>();
  for (const t of [...recentlyPlayed, ...likedSongs, ...allTracks]) {
    if (t && t.id && !seenShortcut.has(t.id)) {
      seenShortcut.add(t.id);
      quickShortcuts.push(t);
      if (quickShortcuts.length >= 6) break;
    }
  }

  const preferredLang = (activeSeedTrack?.language || localRecs.topLanguages[0] || '').toLowerCase();

  // Dynamically filter, taste-balance, and rotate Trending Movie Soundtracks
  const trendingSoundtracks: Album[] = React.useMemo(() => {
    if (!allAlbums.length) return [];
    let filtered = allAlbums;
    if (selectedFilter === 'telugu' || selectedFilter === 'hindi' || selectedFilter === 'english') {
      const langMatches = allAlbums.filter(a => (a.language || '').toLowerCase() === selectedFilter);
      if (langMatches.length > 0) filtered = langMatches;
    } else if (preferredLang === 'telugu' || preferredLang === 'hindi' || preferredLang === 'english') {
      const preferred = allAlbums.filter(a => (a.language || '').toLowerCase() === preferredLang);
      const others = allAlbums.filter(a => (a.language || '').toLowerCase() !== preferredLang);
      const mixed: Album[] = [];
      const maxLen = Math.max(preferred.length, others.length);
      for (let i = 0; i < maxLen; i++) {
        if (preferred[i]) mixed.push(preferred[i]);
        if (preferred[i + 1] && i % 2 === 0) mixed.push(preferred[i + 1]);
        if (others[i]) mixed.push(others[i]);
      }
      const seen = new Set<string>();
      filtered = [];
      for (const alb of mixed) {
        if (alb?.id && !seen.has(alb.id)) {
          seen.add(alb.id);
          filtered.push(alb);
        }
      }
    }
    if (filtered.length <= 1) return filtered;
    const shift = albumShift % filtered.length;
    return [...filtered.slice(shift), ...filtered.slice(0, shift)];
  }, [allAlbums, selectedFilter, preferredLang, albumShift]);

  useEffect(() => {
    setFeaturedAlbumIdx(0);
  }, [selectedFilter]);

  useEffect(() => {
    const poolSize = Math.min(trendingSoundtracks.length, 8);
    if (poolSize <= 1) return;
    const timer = window.setInterval(() => {
      if (Date.now() < pauseAutoCycleUntil) return;
      setFeaturedAlbumIdx(prev => (prev + 1) % poolSize);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [trendingSoundtracks.length, pauseAutoCycleUntil]);

  const handleStepFeaturedAlbum = (delta: number) => {
    const poolSize = Math.min(trendingSoundtracks.length, 8);
    if (poolSize <= 1) return;
    setPauseAutoCycleUntil(Date.now() + 9000);
    setFeaturedAlbumIdx(prev => (prev + delta + poolSize) % poolSize);
  };

  const handleRefreshMovieSoundtracks = async () => {
    if (isRefreshingAlbums) return;
    setIsRefreshingAlbums(true);
    setAlbumShift(prev => prev + 3);
    setFeaturedAlbumIdx(0);
    try {
      const fresh = await api.getHomeFeed(true);
      if (fresh) setFeed(fresh);
    } finally {
      setIsRefreshingAlbums(false);
    }
  };

  const isAlbumCurrentlyPlaying = (alb: Album): boolean => {
    if (!currentTrack || !isPlaying) return false;
    const playingAlb = (currentTrack.album || '').toLowerCase().split('(')[0].trim();
    const cardAlb = (alb.title || '').toLowerCase().split('(')[0].trim();
    if (currentTrack.albumId && alb.id && currentTrack.albumId === alb.id) return true;
    return Boolean(playingAlb && playingAlb !== 'single' && cardAlb.includes(playingAlb));
  };

  const renderTrackCarousel = (title: string, tracks: Track[], subtitle?: string, icon?: React.ReactNode, actionLabel?: string, onAction?: () => void) => {
    if (!tracks || tracks.length === 0) return null;
    return (
      <section className="space-y-2.5">
        <div className="px-4 flex items-center justify-between">
          <div className="truncate pr-2">
            <h2 className="text-base font-bold text-[#F8FAFC] tracking-tight flex items-center space-x-2 truncate">
              {icon}
              <span className="bg-gradient-to-r from-white via-slate-200 to-slate-400 bg-clip-text text-transparent truncate">
                {title}
              </span>
            </h2>
            {subtitle && <p className="text-[11px] text-[#94A3B8] truncate">{subtitle}</p>}
          </div>
          {actionLabel && onAction && (
            <button
              onClick={onAction}
              className="shrink-0 px-2.5 py-1 rounded-full bg-white/10 border border-white/10 text-[10px] font-bold text-white flex items-center space-x-1 active:scale-95"
            >
              <Play className="w-2.5 h-2.5 fill-white" />
              <span>{actionLabel}</span>
            </button>
          )}
        </div>

        <div className="flex overflow-x-auto space-x-3 px-4 no-scrollbar touch-scroll snap-x snap-proximity pb-1">
          {tracks.map((track, idx) => {
            const isThisPlaying = currentTrack?.id === track.id && isPlaying;
            return (
              <div
                key={`${track.id}-${idx}`}
                onClick={() => {
                  if (currentTrack?.id === track.id) togglePlay();
                  else playTrack(track, tracks, 'home');
                }}
                style={{ animationDelay: `${Math.min(idx * 35, 220)}ms` }}
                className="w-32 shrink-0 snap-start cursor-pointer active:scale-95 transition-transform animate-card-slide"
              >
                <div
                  className={`aspect-square w-full rounded-xl overflow-hidden mb-2 relative bg-[#141418] shadow-lg transition-all ${
                    isThisPlaying ? 'border-2 border-white/50 shadow-white/10' : 'border border-white/5'
                  }`}
                >
                  <img
                    src={track.artwork || '/logo.png'}
                    alt={track.title}
                    className={`w-full h-full object-cover ${isThisPlaying ? 'animate-album-playing' : ''}`}
                    loading="lazy"
                    onError={e => {
                      (e.target as HTMLImageElement).src = '/logo.png';
                    }}
                  />
                  {isThisPlaying && (
                    <div className="absolute bottom-2 right-2 bg-black/75 backdrop-blur-md px-1.5 py-1 rounded-full border border-white/20">
                      <div className="flex items-end space-x-0.5 h-2.5">
                        <span className="w-0.5 bg-white rounded-full animate-eq-1" />
                        <span className="w-0.5 bg-white rounded-full animate-eq-2" />
                        <span className="w-0.5 bg-white rounded-full animate-eq-3" />
                      </div>
                    </div>
                  )}
                </div>
                <h4
                  className={`text-xs font-bold truncate ${
                    currentTrack?.id === track.id ? 'text-white underline decoration-slate-400' : 'text-[#F8FAFC]'
                  }`}
                >
                  {track.title}
                </h4>
                <p className="text-[10px] text-[#94A3B8] truncate mt-0.5">{track.artist}</p>
              </div>
            );
          })}
        </div>
      </section>
    );
  };

  const renderAlbumCarousel = (title: string, albums: Album[], subtitle?: string, icon?: React.ReactNode) => {
    if (!albums || albums.length === 0) return null;
    return (
      <section className="space-y-2.5">
        {title && (
          <div className="px-4">
            <h2 className="text-base font-bold tracking-tight flex items-center space-x-2">
              {icon}
              <span className="bg-gradient-to-r from-white via-slate-200 to-slate-400 bg-clip-text text-transparent">
                {title}
              </span>
            </h2>
            {subtitle && <p className="text-[11px] text-[#94A3B8]">{subtitle}</p>}
          </div>
        )}

        <div className="flex overflow-x-auto space-x-3 px-4 no-scrollbar touch-scroll snap-x snap-proximity pb-1">
          {albums.map((alb, idx) => {
            const playingThisAlbum = isAlbumCurrentlyPlaying(alb);
            return (
              <div
                key={`${alb.id}-${idx}`}
                onClick={() => openAlbum(alb)}
                style={{ animationDelay: `${Math.min(idx * 40, 240)}ms` }}
                className="w-32 shrink-0 snap-start cursor-pointer active:scale-95 transition-transform animate-card-slide"
              >
                <div
                  className={`aspect-square w-full rounded-xl overflow-hidden mb-2 bg-[#141418] shadow-lg relative transition-all ${
                    playingThisAlbum
                      ? 'border-2 border-white/60 shadow-[0_0_18px_rgba(255,255,255,0.18)]'
                      : 'border border-white/10'
                  }`}
                >
                  <img
                    src={alb.artwork || '/logo.png'}
                    alt={alb.title}
                    className={`w-full h-full object-cover ${playingThisAlbum ? 'animate-album-playing' : ''}`}
                    loading="lazy"
                    onError={e => {
                      (e.target as HTMLImageElement).src = '/logo.png';
                    }}
                  />
                  {playingThisAlbum && (
                    <div className="absolute bottom-2 right-2 bg-black/80 backdrop-blur-md px-2 py-1 rounded-full border border-white/25 flex items-center space-x-1">
                      <div className="flex items-end space-x-0.5 h-2.5">
                        <span className="w-0.5 bg-white rounded-full animate-eq-1" />
                        <span className="w-0.5 bg-white rounded-full animate-eq-2" />
                        <span className="w-0.5 bg-white rounded-full animate-eq-3" />
                      </div>
                      <span className="text-[8px] font-extrabold text-white uppercase">Playing</span>
                    </div>
                  )}
                </div>
                <h4 className={`text-xs font-bold truncate ${playingThisAlbum ? 'text-white' : 'text-[#F8FAFC]'}`}>
                  {alb.title}
                </h4>
                <p className="text-[10px] text-[#94A3B8] truncate mt-0.5">{alb.composer || alb.artist}</p>
              </div>
            );
          })}
        </div>
      </section>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#0A0A0C] select-none pb-8 touch-scroll animate-page-enter">
      {/* Header Bar */}
      <div className="px-4 pt-4 pb-2 space-y-3">
        <div className="flex items-center justify-between">
          <div
            onClick={() => useAuthStore.getState().openAuthModal()}
            className="flex items-center space-x-2.5 cursor-pointer active:scale-95 transition-transform"
          >
            {user?.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.displayName}
                className="w-9 h-9 rounded-full object-cover border border-white/20 shadow-lg"
                onError={e => {
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />
            ) : (
              <div className="w-9 h-9 rounded-full bg-gradient-to-br from-slate-200 via-slate-400 to-slate-600 flex items-center justify-center text-xs font-bold text-black shadow-lg">
                {user?.displayName ? user.displayName.charAt(0).toUpperCase() : 'U'}
              </div>
            )}
            <h1 className="text-xl font-extrabold tracking-tight bg-gradient-to-r from-white via-slate-200 to-slate-400 bg-clip-text text-transparent">
              {user?.displayName ? `${greeting}, ${user.displayName.trim().split(' ')[0]}!` : `${greeting}!`}
            </h1>
          </div>

          <div className="flex items-center space-x-2.5 text-[#94A3B8]">
            <img src="/logo.png" alt="MelodyX" className="w-7 h-7 rounded-lg object-cover shadow-md ring-1 ring-white/10" />
            <button onClick={() => setCurrentTab('settings')} className="p-1 hover:text-white transition-colors">
              <Settings className="w-5 h-5 text-slate-300" />
            </button>
          </div>
        </div>

        {!isAuthenticated && (
          <div className="bg-gradient-to-r from-[#181820] via-[#1E1E26] to-[#181820] border border-white/10 p-3 rounded-xl flex items-center justify-between shadow-lg">
            <div>
              <p className="text-xs font-bold text-white">Sign In with Google</p>
              <p className="text-[10px] text-[#94A3B8]">Sync your library &amp; personal recommendations</p>
            </div>
            <button
              onClick={() => useAuthStore.getState().openAuthModal('Sign in with Google to play songs.')}
              className="px-3 py-1.5 bg-gradient-to-r from-white via-slate-100 to-slate-300 text-black font-extrabold text-[11px] rounded-full shadow-md"
            >
              Sign In
            </button>
          </div>
        )}

        {/* Language Filter Pills */}
        <div className="flex items-center space-x-2">
          {(['all', 'telugu', 'hindi', 'english'] as const).map(lang => (
            <button
              key={lang}
              onClick={() => setSelectedFilter(lang)}
              className={`px-3.5 py-1 rounded-full text-xs font-semibold capitalize transition-all ${
                selectedFilter === lang
                  ? 'bg-gradient-to-b from-white via-slate-100 to-slate-300 text-black font-extrabold shadow-md shadow-white/10 scale-105'
                  : 'bg-[#141418] text-[#94A3B8] border border-white/5'
              }`}
            >
              {lang === 'all' ? 'All' : lang.charAt(0).toUpperCase() + lang.slice(1)}
            </button>
          ))}
        </div>
      </div>

      <div className="pt-2 space-y-6">
        {/* Top Quick Access Grid */}
        {selectedFilter === 'all' && quickShortcuts.length > 0 && (
          <div className="grid grid-cols-2 gap-2 px-4">
            {quickShortcuts.map(t => {
              const isThisPlaying = currentTrack?.id === t.id && isPlaying;
              return (
                <div
                  key={t.id}
                  onClick={() => (currentTrack?.id === t.id ? togglePlay() : playTrack(t, quickShortcuts, 'home'))}
                  className={`border rounded-xl flex items-center overflow-hidden cursor-pointer shadow-sm pr-2 transition-colors ${
                    isThisPlaying ? 'bg-[#1A1A22] border-white/30' : 'bg-[#131316] active:bg-[#1C1C22] border-white/5'
                  }`}
                >
                  <img src={t.artwork || '/logo.png'} alt={t.title} className="w-12 h-12 object-cover shrink-0" loading="lazy" />
                  <div className="px-2.5 flex-1 truncate">
                    <p className="font-bold text-xs text-[#F8FAFC] truncate">{t.title}</p>
                    <p className="text-[10px] text-[#94A3B8] truncate">{t.artist}</p>
                  </div>
                  {isThisPlaying && <div className="w-2 h-2 rounded-full bg-white shrink-0 animate-pulse" />}
                </div>
              );
            })}
          </div>
        )}

        {/* 1. Recently Played Songs */}
        {selectedFilter === 'all' &&
          renderTrackCarousel(
            'Recently Played',
            recentlyPlayed,
            'Jump back in',
            <History className="w-4 h-4 text-slate-300" />
          )}

        {/* 2. Your Liked Songs */}
        {selectedFilter === 'all' &&
          renderTrackCarousel(
            'Your Liked Songs',
            likedSongs,
            `${likedSongs.length} favorite ${likedSongs.length === 1 ? 'track' : 'tracks'}`,
            <Heart className="w-4 h-4 text-slate-300 fill-slate-300" />
          )}

        {/* 3. Movie Recommendations Identified from User's Playing Music */}
        {selectedFilter === 'all' &&
          movieRecommendations &&
          movieRecommendations.tracks.length > 0 &&
          renderTrackCarousel(
            `More from "${movieRecommendations.movieTitle}"`,
            movieRecommendations.tracks,
            [movieRecommendations.composer, movieRecommendations.language, 'Identified from your playing music']
              .filter(Boolean)
              .join(' • '),
            <Film className="w-4 h-4 text-slate-300" />,
            'Play Mix',
            () => playTrack(movieRecommendations.tracks[0], movieRecommendations.tracks, 'home')
          )}

        {/* 4. Recently Played Albums (with sliding animation when playing) */}
        {selectedFilter === 'all' &&
          renderAlbumCarousel(
            'Recently Played Albums',
            recentlyPlayedAlbums,
            'Tap any album to view full tracklist',
            <Disc3 className="w-4 h-4 text-slate-300" />
          )}

        {/* 5. Movie Soundtracks Matching Your Playing Music */}
        {selectedFilter === 'all' &&
          movieRecommendations &&
          movieRecommendations.albums.length > 0 &&
          renderAlbumCarousel(
            `Movies Like "${movieRecommendations.movieTitle}"`,
            movieRecommendations.albums,
            movieRecommendations.composer ? `Soundtracks by ${movieRecommendations.composer} & similar` : 'Matched movie albums',
            <Film className="w-4 h-4 text-slate-300" />
          )}

        {/* 6. Changing Trending Movie Soundtracks & Featured Spotlight */}
        {trendingSoundtracks.length > 0 && (() => {
          const spotlightPoolSize = Math.min(trendingSoundtracks.length, 8);
          const safeIdx = featuredAlbumIdx % spotlightPoolSize;
          const featuredAlbum = trendingSoundtracks[safeIdx];
          const langLabel = (featuredAlbum.language || (selectedFilter !== 'all' ? selectedFilter : 'cinema')).toUpperCase();
          return (
            <section className="space-y-3">
              <div className="px-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Disc3 className="w-4 h-4 text-slate-300 shrink-0" />
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-white tracking-tight truncate">
                      Trending Movie Soundtracks
                    </h2>
                    <p className="text-[11px] text-slate-400 truncate">
                      {selectedFilter === 'all'
                        ? 'Auto-updating movie soundtracks & releases'
                        : `Live ${selectedFilter.charAt(0).toUpperCase() + selectedFilter.slice(1)} cinema soundtracks`}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleRefreshMovieSoundtracks}
                  aria-label="Cycle trending movie soundtracks"
                  className="shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] font-medium text-slate-200 active:scale-95 transition"
                >
                  <svg
                    className={`w-3.5 h-3.5 ${isRefreshingAlbums ? 'animate-spin' : ''}`}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
                    <path d="M21 3v5h-5" />
                  </svg>
                  <span>Change</span>
                </button>
              </div>

              {/* Auto-changing Featured Soundtrack Banner */}
              <div className="px-4">
                <div
                  key={featuredAlbum.id}
                  onClick={() => openAlbum(featuredAlbum)}
                  className="animate-card-slide relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#1B1B20] via-[#131316] to-[#0B0B0D] border border-white/15 p-3.5 shadow-xl cursor-pointer active:scale-[0.99] transition"
                >
                  <div className="flex items-center gap-3.5">
                    <div
                      className={`relative w-20 h-20 rounded-xl overflow-hidden shrink-0 shadow-lg bg-black/50 ${
                        isAlbumCurrentlyPlaying(featuredAlbum)
                          ? 'border-2 border-white/60 shadow-[0_0_18px_rgba(255,255,255,0.18)]'
                          : 'border border-white/15'
                      }`}
                    >
                      <img
                        src={featuredAlbum.artwork || '/logo.png'}
                        alt={featuredAlbum.title}
                        onError={e => {
                          (e.target as HTMLImageElement).src = '/logo.png';
                        }}
                        className={`w-full h-full object-cover ${
                          isAlbumCurrentlyPlaying(featuredAlbum) ? 'animate-album-playing' : ''
                        }`}
                      />
                      <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/75 border border-white/15 text-[9px] font-semibold tracking-wider text-slate-200">
                        {langLabel}
                      </span>
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 mb-1">
                        <span className="inline-block w-1.5 h-1.5 rounded-full bg-slate-200 animate-pulse" />
                        <span className="text-[10px] font-semibold uppercase tracking-widest text-slate-300">
                          Now Trending Soundtrack
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-white truncate">
                        {featuredAlbum.title}
                      </h3>
                      <p className="text-xs text-slate-400 truncate mt-0.5">
                        {featuredAlbum.composer || featuredAlbum.artist || 'Original Motion Picture Soundtrack'}
                        {featuredAlbum.releaseYear ? ` · ${featuredAlbum.releaseYear}` : ''}
                        {featuredAlbum.totalTracks ? ` · ${featuredAlbum.totalTracks} tracks` : ''}
                      </p>
                      <div className="mt-2.5 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          {Array.from({ length: spotlightPoolSize }).map((_, dotIdx) => (
                            <button
                              key={dotIdx}
                              type="button"
                              aria-label={`Show soundtrack ${dotIdx + 1}`}
                              onClick={e => {
                                e.stopPropagation();
                                setPauseAutoCycleUntil(Date.now() + 9000);
                                setFeaturedAlbumIdx(dotIdx);
                              }}
                              className={`h-1.5 rounded-full transition-all ${
                                dotIdx === safeIdx ? 'w-4 bg-white' : 'w-1.5 bg-white/25'
                              }`}
                            />
                          ))}
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            aria-label="Previous soundtrack"
                            onClick={e => {
                              e.stopPropagation();
                              handleStepFeaturedAlbum(-1);
                            }}
                            className="w-6 h-6 rounded-full bg-white/[0.08] hover:bg-white/[0.16] flex items-center justify-center text-slate-200 active:scale-90 transition"
                          >
                            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="m15 18-6-6 6-6" />
                            </svg>
                          </button>
                          <button
                            type="button"
                            aria-label="Next soundtrack"
                            onClick={e => {
                              e.stopPropagation();
                              handleStepFeaturedAlbum(1);
                            }}
                            className="w-6 h-6 rounded-full bg-white/[0.08] hover:bg-white/[0.16] flex items-center justify-center text-slate-200 active:scale-90 transition"
                          >
                            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="m9 18 6-6-6-6" />
                            </svg>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Rotating Horizontal Movie Soundtracks Row */}
              {renderAlbumCarousel('', trendingSoundtracks)}
            </section>
          );
        })()}
      </div>
    </div>
  );
};
