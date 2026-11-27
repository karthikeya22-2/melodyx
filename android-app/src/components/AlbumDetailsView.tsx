import React from 'react';
import { ChevronLeft, Play, Pause, Shuffle, Heart, MoreVertical, Disc3, Calendar, Music2 } from 'lucide-react';
import { useMobilePlayerStore } from '../store/useMobilePlayerStore';
import { upgradeArtwork } from '../services/api';
import { Track } from '../types';

function formatDuration(sec: number): string {
  if (!sec || isNaN(sec)) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const AlbumDetailsView: React.FC = () => {
  const {
    selectedAlbum,
    isAlbumLoading,
    closeAlbum,
    playTrack,
    currentTrack,
    isPlaying,
    togglePlay,
    likedTrackIds,
    toggleLike,
    openOptionsMenu
  } = useMobilePlayerStore();

  if (!selectedAlbum) return null;

  const tracks: Track[] = selectedAlbum.tracks || [];
  const isAlbumPlaying =
    isPlaying &&
    currentTrack &&
    (tracks.some(t => t.id === currentTrack.id) ||
      (currentTrack.album &&
        selectedAlbum.title.toLowerCase().includes(currentTrack.album.toLowerCase().split('(')[0].trim())));

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0A0A0C] select-none animate-page-enter">
      {/* Top Bar */}
      <div className="shrink-0 bg-[#0A0A0C]/95 backdrop-blur-md px-4 py-3 flex items-center justify-between border-b border-white/10">
        <button
          onClick={closeAlbum}
          className="flex items-center space-x-1 p-1 -ml-1 text-white hover:text-slate-300 active:scale-95 transition-transform"
        >
          <ChevronLeft className="w-6 h-6" />
          <span className="text-xs font-bold">Back</span>
        </button>
        <div className="flex items-center space-x-1.5 text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">
          <Disc3 className={`w-3.5 h-3.5 text-slate-300 ${isAlbumPlaying ? 'animate-spin' : ''}`} />
          <span>{isAlbumPlaying ? 'Playing Soundtrack' : 'Album / Soundtrack'}</span>
        </div>
        <div className="w-12" />
      </div>

      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto pb-8 touch-scroll">
        {/* Hero Artwork & Metadata */}
        <div className="px-5 pt-5 pb-4 flex flex-col items-center text-center space-y-3">
          <div
            className={`w-48 h-48 rounded-2xl overflow-hidden shadow-2xl bg-[#131316] relative transition-all duration-300 ${
              isAlbumPlaying ? 'border-2 border-white/50 shadow-white/15' : 'border border-white/15'
            }`}
          >
            <img
              src={upgradeArtwork(selectedAlbum.artwork)}
              alt={selectedAlbum.title}
              className={`w-full h-full object-cover ${isAlbumPlaying ? 'animate-album-playing' : ''}`}
              onError={e => {
                (e.target as HTMLImageElement).src = '/logo.png';
              }}
            />
            {isAlbumPlaying && (
              <div className="absolute bottom-2.5 right-2.5 px-2 py-1 rounded-full bg-black/75 backdrop-blur-md border border-white/20 flex items-center space-x-1.5">
                <div className="flex items-end space-x-0.5 h-3">
                  <span className="w-0.5 bg-white rounded-full animate-eq-1" />
                  <span className="w-0.5 bg-white rounded-full animate-eq-2" />
                  <span className="w-0.5 bg-white rounded-full animate-eq-3" />
                </div>
                <span className="text-[9px] font-bold text-white uppercase tracking-wider">Playing</span>
              </div>
            )}
          </div>

          <div className="space-y-1 max-w-xs">
            <h1 className="text-xl font-extrabold bg-gradient-to-r from-white via-slate-200 to-slate-400 bg-clip-text text-transparent tracking-tight">
              {selectedAlbum.title}
            </h1>
            {(selectedAlbum.composer || selectedAlbum.artist) && (
              <p className="text-xs font-semibold text-slate-300">
                {selectedAlbum.composer || selectedAlbum.artist}
              </p>
            )}
            <div className="flex items-center justify-center space-x-2 text-[11px] text-[#94A3B8] pt-0.5">
              {selectedAlbum.releaseYear && (
                <span className="flex items-center space-x-1">
                  <Calendar className="w-3 h-3" />
                  <span>{selectedAlbum.releaseYear}</span>
                </span>
              )}
              {selectedAlbum.language && <span>• {selectedAlbum.language}</span>}
              {tracks.length > 0 && <span>• {tracks.length} {tracks.length === 1 ? 'song' : 'songs'}</span>}
            </div>
          </div>

          {/* Play All & Shuffle */}
          {tracks.length > 0 && (
            <div className="flex items-center justify-center space-x-4 pt-1">
              <button
                onClick={() => {
                  if (isAlbumPlaying) togglePlay();
                  else playTrack(tracks[0], tracks, 'album');
                }}
                className="px-6 py-2.5 rounded-full bg-gradient-to-b from-white via-slate-100 to-slate-300 flex items-center space-x-2 text-black font-extrabold text-xs shadow-lg shadow-white/15 active:scale-95 transition-transform"
              >
                {isAlbumPlaying ? (
                  <>
                    <Pause className="w-4 h-4 fill-black text-black" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-black text-black" />
                    <span>Play All</span>
                  </>
                )}
              </button>

              <button
                onClick={() => {
                  const shuffled = [...tracks].sort(() => Math.random() - 0.5);
                  playTrack(shuffled[0], shuffled, 'album');
                }}
                className="p-2.5 rounded-full bg-[#131316] border border-white/10 text-white active:scale-95 transition-transform"
                title="Shuffle Album"
              >
                <Shuffle className="w-5 h-5" />
              </button>
            </div>
          )}
        </div>

        {/* Tracklist */}
        <div className="px-4 pt-2 space-y-1.5">
          {isAlbumLoading ? (
            <div className="py-12 flex flex-col items-center justify-center space-y-2 text-xs text-[#94A3B8]">
              <div className="w-6 h-6 border-2 border-slate-300 border-t-transparent rounded-full animate-spin" />
              <span>Loading soundtrack songs...</span>
            </div>
          ) : tracks.length > 0 ? (
            tracks.map((track, idx) => {
              const isThisPlaying = currentTrack?.id === track.id && isPlaying;
              const isThisActive = currentTrack?.id === track.id;
              const isLiked = likedTrackIds.includes(track.id);
              return (
                <div
                  key={`${track.id}-${idx}`}
                  onClick={() => {
                    if (isThisActive) togglePlay();
                    else playTrack(track, tracks, 'album');
                  }}
                  style={{ animationDelay: `${Math.min(idx * 25, 250)}ms` }}
                  className={`flex items-center space-x-3 p-2.5 rounded-xl cursor-pointer transition-all animate-card-slide ${
                    isThisActive
                      ? 'bg-[#18181D] border border-white/20 shadow'
                      : 'bg-[#131316] border border-white/5 active:bg-[#1A1A20]'
                  }`}
                >
                  <span className="text-xs font-mono text-[#666] w-5 text-center shrink-0">
                    {isThisPlaying ? (
                      <span className="inline-flex items-end space-x-0.5 h-3">
                        <span className="w-0.5 bg-white rounded-full animate-eq-1" />
                        <span className="w-0.5 bg-white rounded-full animate-eq-2" />
                        <span className="w-0.5 bg-white rounded-full animate-eq-3" />
                      </span>
                    ) : (
                      idx + 1
                    )}
                  </span>

                  <img
                    src={track.artwork || selectedAlbum.artwork || '/logo.png'}
                    alt={track.title}
                    className="w-11 h-11 rounded-lg object-cover shrink-0 bg-[#1A1A20] ring-1 ring-white/10"
                    onError={e => {
                      (e.target as HTMLImageElement).src = '/logo.png';
                    }}
                  />

                  <div className="truncate flex-1">
                    <h4 className={`text-xs font-bold truncate ${isThisActive ? 'text-white font-extrabold' : 'text-[#F8FAFC]'}`}>
                      {track.title}
                    </h4>
                    <p className="text-[10px] text-[#94A3B8] truncate mt-0.5">
                      {track.artist}
                      {track.quality ? ` • ${track.quality}` : ''}
                    </p>
                  </div>

                  <span className="text-[10px] text-[#777] font-mono shrink-0">
                    {formatDuration(track.duration)}
                  </span>

                  <button
                    onClick={e => {
                      e.stopPropagation();
                      toggleLike(track);
                    }}
                    className="p-1 text-[#94A3B8] hover:text-white shrink-0"
                  >
                    <Heart className={`w-4 h-4 ${isLiked ? 'text-white fill-white' : ''}`} />
                  </button>

                  <button
                    onClick={e => {
                      e.stopPropagation();
                      openOptionsMenu(track);
                    }}
                    className="p-1 text-[#94A3B8] hover:text-white shrink-0"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>
                </div>
              );
            })
          ) : (
            <div className="py-12 text-center space-y-2">
              <Music2 className="w-8 h-8 text-slate-600 mx-auto" />
              <p className="text-xs font-bold text-white">No tracks available for this album</p>
              <p className="text-[11px] text-[#94A3B8]">Try searching the song title directly in Search.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
