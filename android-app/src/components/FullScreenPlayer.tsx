import React, { useEffect, useState, useRef } from 'react';
import {
  ChevronDown,
  MoreVertical,
  Heart,
  Shuffle,
  SkipBack,
  Play,
  Pause,
  SkipForward,
  Repeat,
  Repeat1,
  Mic2,
  Share2,
  ListMusic
} from 'lucide-react';
import { useMobilePlayerStore } from '../store/useMobilePlayerStore';
import { api } from '../services/api';
import { SyncedLyrics } from '../types';
import { MobileWaveformProgressBar } from './MobileWaveformProgressBar';

export const FullScreenPlayer: React.FC = () => {
  const {
    currentTrack,
    isPlaying,
    isBuffering,
    playbackError,
    progress,
    duration,
    shuffle,
    repeatMode,
    queue,
    isFullScreenOpen,
    setFullScreenOpen,
    setQueueOpen,
    togglePlay,
    nextTrack,
    previousTrack,
    seek,
    toggleShuffle,
    toggleRepeat,
    likedTrackIds,
    toggleLike,
    openOptionsMenu,
    openAlbum
  } = useMobilePlayerStore();

  const [lyrics, setLyrics] = useState<SyncedLyrics | null>(null);
  const [showLyricsCard, setShowLyricsCard] = useState(false);

  // Horizontal Song Swipe Gesture State
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);
  const isHorizontalSwipe = useRef<boolean>(false);
  const [swipeOffset, setSwipeOffset] = useState(0);
  const [isAnimatingSwipe, setIsAnimatingSwipe] = useState(false);

  useEffect(() => {
    if (currentTrack) {
      api.getLyrics(currentTrack).then(setLyrics);
    }
  }, [currentTrack?.id]);

  if (!isFullScreenOpen || !currentTrack) return null;

  const isLiked = likedTrackIds.includes(currentTrack.id);
  const currentIdx = queue.findIndex(t => t.id === currentTrack.id);
  const upcomingCount = currentIdx >= 0 ? Math.max(0, queue.length - currentIdx - 1) : 0;

  const handleTouchStart = (e: React.TouchEvent) => {
    if (showLyricsCard) return;
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
    isHorizontalSwipe.current = false;
    setIsAnimatingSwipe(false);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (showLyricsCard || touchStartX.current === null || touchStartY.current === null) return;
    const dx = e.touches[0].clientX - touchStartX.current;
    const dy = e.touches[0].clientY - touchStartY.current;

    if (!isHorizontalSwipe.current) {
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        isHorizontalSwipe.current = true;
      } else if (Math.abs(dy) > 12) {
        // Vertical gesture — cancel horizontal tracking so scrolling/closing stays natural
        touchStartX.current = null;
        touchStartY.current = null;
        return;
      }
    }

    if (isHorizontalSwipe.current) {
      const clamped = Math.max(-160, Math.min(160, dx));
      setSwipeOffset(clamped);
    }
  };

  const handleTouchEnd = () => {
    if (!isHorizontalSwipe.current) {
      touchStartX.current = null;
      touchStartY.current = null;
      return;
    }

    const threshold = 65;
    setIsAnimatingSwipe(true);

    if (swipeOffset < -threshold) {
      // Swipe Left -> Next Song
      setSwipeOffset(-240);
      setTimeout(() => {
        nextTrack(true);
        setSwipeOffset(0);
        setIsAnimatingSwipe(false);
      }, 170);
    } else if (swipeOffset > threshold) {
      // Swipe Right -> Previous Song
      setSwipeOffset(240);
      setTimeout(() => {
        previousTrack();
        setSwipeOffset(0);
        setIsAnimatingSwipe(false);
      }, 170);
    } else {
      setSwipeOffset(0);
      setTimeout(() => setIsAnimatingSwipe(false), 180);
    }

    touchStartX.current = null;
    touchStartY.current = null;
    isHorizontalSwipe.current = false;
  };

  const swipeOpacity = Math.max(0.35, 1 - Math.abs(swipeOffset) / 260);

  return (
    <div className="fixed inset-0 z-50 bg-[#0A0A0C] flex flex-col justify-between p-6 max-w-md mx-auto select-none animate-slide-up">
      {/* 1. Top Bar */}
      <div className="flex items-center justify-between pt-1">
        <button
          onClick={() => setFullScreenOpen(false)}
          className="p-2 text-[#94A3B8] hover:text-white"
        >
          <ChevronDown className="w-6 h-6" />
        </button>

        <button
          onClick={() => {
            if (currentTrack.album && currentTrack.album !== 'Single') {
              setFullScreenOpen(false);
              openAlbum({ id: currentTrack.albumId || '', title: currentTrack.album, artwork: currentTrack.artwork });
            }
          }}
          className="text-center truncate px-4 active:opacity-75"
        >
          <p className="text-[10px] uppercase tracking-wider font-bold text-[#94A3B8]">
            PLAYING FROM ALBUM
          </p>
          <p className="text-xs font-bold text-white truncate">{currentTrack.album || 'Single'}</p>
        </button>

        <button
          onClick={() => openOptionsMenu(currentTrack)}
          className="p-2 text-[#94A3B8] hover:text-white"
        >
          <MoreVertical className="w-5 h-5" />
        </button>
      </div>

      {/* 2. Swipeable Album Artwork OR Synced Lyrics Card */}
      <div
        className="my-auto py-2 relative overflow-hidden"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {showLyricsCard ? (
          <div className="h-72 bg-[#131316] rounded-2xl p-5 overflow-y-auto space-y-4 border border-white/10 shadow-2xl">
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <span className="text-xs font-bold text-white uppercase tracking-wider">Lyrics</span>
              <button
                onClick={() => setShowLyricsCard(false)}
                className="text-xs text-[#94A3B8] hover:text-white font-semibold"
              >
                Show Artwork
              </button>
            </div>
            {lyrics && lyrics.lines.length > 0 ? (
              lyrics.lines.map((line, idx) => {
                const isActive =
                  lyrics.isSynced &&
                  progress >= line.time &&
                  (idx === lyrics.lines.length - 1 || progress < lyrics.lines[idx + 1].time);
                return (
                  <p
                    key={idx}
                    onClick={() => lyrics.isSynced && seek(line.time)}
                    className={`text-base font-bold transition-all cursor-pointer ${
                      isActive ? 'text-white font-extrabold drop-shadow-[0_0_8px_rgba(255,255,255,0.5)]' : 'text-[#777]'
                    }`}
                  >
                    {line.text}
                  </p>
                );
              })
            ) : (
              <p className="text-xs text-[#94A3B8]">No lyrics available for this song.</p>
            )}
          </div>
        ) : (
          <div className="relative">
            {/* Swipe Direction Labels */}
            {Math.abs(swipeOffset) > 25 && (
              <div className="flex items-center justify-between px-4 mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-300">
                <span className={swipeOffset > 25 ? 'opacity-100' : 'opacity-0'}>← Previous</span>
                <span className={swipeOffset < -25 ? 'opacity-100' : 'opacity-0'}>Next →</span>
              </div>
            )}
            <div
              style={{
                transform: `translateX(${swipeOffset}px)`,
                opacity: swipeOpacity,
                transition: isAnimatingSwipe ? 'transform 0.18s ease-out, opacity 0.18s ease-out' : 'none'
              }}
              className="aspect-square w-full max-w-[310px] mx-auto rounded-2xl overflow-hidden shadow-2xl bg-[#131316] border border-white/10 relative"
            >
              <img
                src={currentTrack.artwork || '/logo.png'}
                alt={currentTrack.title}
                className="w-full h-full object-cover pointer-events-none"
                onError={e => {
                  (e.target as HTMLImageElement).src = '/logo.png';
                }}
              />
              {currentTrack.quality && (
                <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-full bg-black/75 backdrop-blur-md border border-white/15 text-[9px] font-bold text-slate-200">
                  {currentTrack.quality}
                </span>
              )}
            </div>
            <p className="text-center text-[10px] text-[#64748B] mt-2">
              Swipe left or right on artwork to switch songs
            </p>
          </div>
        )}
      </div>

      {/* 3. Track Info, Waveform & Playback Controls */}
      <div className="space-y-4">
        {playbackError && (
          <div className="px-3 py-1.5 rounded-xl bg-red-950/60 border border-red-500/30 text-[11px] text-red-200 text-center">
            {playbackError}
          </div>
        )}

        <div className="flex items-center justify-between">
          <div className="truncate pr-3">
            <h1 className="text-xl font-extrabold bg-gradient-to-r from-white via-slate-200 to-slate-400 bg-clip-text text-transparent truncate tracking-tight">
              {currentTrack.title}
            </h1>
            <p className="text-sm font-medium text-[#94A3B8] truncate mt-0.5">{currentTrack.artist}</p>
          </div>
          <button
            onClick={() => toggleLike(currentTrack)}
            className="p-1.5 transition-transform active:scale-125"
          >
            <Heart
              className={`w-7 h-7 ${
                isLiked ? 'text-white fill-white drop-shadow-[0_0_8px_rgba(255,255,255,0.6)]' : 'text-[#94A3B8]'
              }`}
            />
          </button>
        </div>

        {/* Animated Shiny Silver Waveform Scrubber */}
        <div>
          <MobileWaveformProgressBar
            progress={progress}
            duration={duration}
            onSeek={seek}
            trackId={currentTrack.id}
            isPlaying={isPlaying}
          />
        </div>

        {/* Transport Controls */}
        <div className="flex items-center justify-between px-2 pt-1">
          <button
            onClick={toggleShuffle}
            className={`p-2 transition-colors relative ${
              shuffle ? 'text-white drop-shadow-[0_0_6px_rgba(255,255,255,0.5)]' : 'text-[#94A3B8]'
            }`}
          >
            <Shuffle className="w-5 h-5" />
            {shuffle && <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 bg-white rounded-full" />}
          </button>

          <button onClick={previousTrack} className="p-2 text-white active:scale-90 transition-transform">
            <SkipBack className="w-7 h-7 fill-current" />
          </button>

          <button
            onClick={togglePlay}
            className="w-16 h-16 rounded-full bg-gradient-to-b from-white via-slate-100 to-slate-300 text-black flex items-center justify-center shadow-2xl shadow-white/20 active:scale-95 transition-transform"
          >
            {isBuffering && isPlaying ? (
              <div className="w-6 h-6 border-2 border-black border-t-transparent rounded-full animate-spin" />
            ) : isPlaying ? (
              <Pause className="w-7 h-7 fill-black text-black" />
            ) : (
              <Play className="w-7 h-7 fill-black text-black ml-0.5" />
            )}
          </button>

          <button onClick={() => nextTrack(true)} className="p-2 text-white active:scale-90 transition-transform">
            <SkipForward className="w-7 h-7 fill-current" />
          </button>

          <button
            onClick={toggleRepeat}
            className={`p-2 transition-colors relative ${
              repeatMode !== 'off' ? 'text-white drop-shadow-[0_0_6px_rgba(255,255,255,0.5)]' : 'text-[#94A3B8]'
            }`}
          >
            {repeatMode === 'one' ? <Repeat1 className="w-5 h-5" /> : <Repeat className="w-5 h-5" />}
            {repeatMode !== 'off' && <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 bg-white rounded-full" />}
          </button>
        </div>

        {/* Bottom Utility Bar: Lyrics, Queue & Share */}
        <div className="flex items-center justify-between text-[#94A3B8] pt-2 border-t border-white/10">
          <button
            onClick={() => setShowLyricsCard(!showLyricsCard)}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-all ${
              showLyricsCard ? 'bg-gradient-to-r from-white via-slate-100 to-slate-300 text-black shadow-md' : 'bg-[#1A1A20] text-[#94A3B8]'
            }`}
          >
            <Mic2 className="w-3.5 h-3.5" />
            <span>Lyrics</span>
          </button>

          <button
            onClick={() => setQueueOpen(true)}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-[#1A1A20] text-slate-200 border border-white/10 active:scale-95 transition-transform"
          >
            <ListMusic className="w-3.5 h-3.5" />
            <span>Queue{upcomingCount > 0 ? ` (${upcomingCount})` : ''}</span>
          </button>

          <button
            onClick={() => openOptionsMenu(currentTrack)}
            className="p-1.5 text-[#94A3B8] hover:text-white"
          >
            <Share2 className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
};
