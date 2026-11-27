import React from 'react';
import { ChevronLeft, Play, Pause, MoreVertical, User } from 'lucide-react';
import { useMobilePlayerStore } from '../store/useMobilePlayerStore';
import { upgradeArtwork } from '../services/api';

export const ArtistDetailsView: React.FC = () => {
  const {
    selectedArtist,
    isArtistLoading,
    closeArtist,
    playTrack,
    currentTrack,
    isPlaying,
    togglePlay,
    openAlbum,
    openOptionsMenu
  } = useMobilePlayerStore();

  if (!selectedArtist) return null;

  const tracks = selectedArtist.topTracks || [];
  const albums = selectedArtist.topAlbums || [];

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0A0A0C] select-none animate-page-enter">
      <div className="shrink-0 bg-[#0A0A0C]/95 backdrop-blur-md px-4 py-3 flex items-center justify-between border-b border-white/10">
        <button
          onClick={closeArtist}
          className="flex items-center space-x-1 p-1 -ml-1 text-white hover:text-slate-300 active:scale-95 transition-transform"
        >
          <ChevronLeft className="w-6 h-6" />
          <span className="text-xs font-bold">Back</span>
        </button>
        <div className="flex items-center space-x-1.5 text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">
          <User className="w-3.5 h-3.5 text-slate-300" />
          <span>Artist</span>
        </div>
        <div className="w-12" />
      </div>

      <div className="flex-1 overflow-y-auto pb-8 touch-scroll px-4 pt-5 space-y-6">
        <div className="flex flex-col items-center text-center space-y-3">
          <img
            src={upgradeArtwork(selectedArtist.artwork)}
            alt={selectedArtist.name}
            className="w-36 h-36 rounded-full object-cover shadow-2xl border border-white/15"
            onError={e => {
              (e.target as HTMLImageElement).src = '/logo.png';
            }}
          />
          <div>
            <h1 className="text-2xl font-extrabold bg-gradient-to-r from-white via-slate-200 to-slate-400 bg-clip-text text-transparent">
              {selectedArtist.name}
            </h1>
            {selectedArtist.dominantLanguage && (
              <p className="text-xs text-[#94A3B8] mt-0.5 capitalize">{selectedArtist.dominantLanguage} Music</p>
            )}
          </div>
          {tracks.length > 0 && (
            <button
              onClick={() => playTrack(tracks[0], tracks, 'home')}
              className="px-6 py-2.5 rounded-full bg-gradient-to-b from-white via-slate-100 to-slate-300 text-black font-extrabold text-xs shadow-lg flex items-center space-x-2 active:scale-95"
            >
              <Play className="w-4 h-4 fill-black text-black" />
              <span>Play Top Songs</span>
            </button>
          )}
        </div>

        {isArtistLoading ? (
          <div className="py-10 flex items-center justify-center space-x-2 text-xs text-[#94A3B8]">
            <div className="w-5 h-5 border-2 border-slate-300 border-t-transparent rounded-full animate-spin" />
            <span>Loading artist catalog...</span>
          </div>
        ) : (
          <>
            {tracks.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-sm font-bold text-white uppercase tracking-wider">Popular Tracks</h2>
                <div className="space-y-1.5">
                  {tracks.map((t, idx) => {
                    const active = currentTrack?.id === t.id;
                    return (
                      <div
                        key={`${t.id}-${idx}`}
                        onClick={() => (active ? togglePlay() : playTrack(t, tracks, 'home'))}
                        className={`flex items-center space-x-3 p-2 rounded-xl cursor-pointer ${
                          active ? 'bg-[#18181D] border border-white/15' : 'bg-[#131316] border border-white/5'
                        }`}
                      >
                        <span className="text-xs font-mono text-[#666] w-4 text-center">{idx + 1}</span>
                        <img
                          src={t.artwork || '/logo.png'}
                          alt={t.title}
                          className="w-10 h-10 rounded-lg object-cover shrink-0"
                        />
                        <div className="truncate flex-1">
                          <p className="text-xs font-bold text-white truncate">{t.title}</p>
                          <p className="text-[10px] text-[#94A3B8] truncate">{t.album}</p>
                        </div>
                        {active && isPlaying && <Pause className="w-4 h-4 text-white shrink-0" />}
                        <button
                          onClick={e => {
                            e.stopPropagation();
                            openOptionsMenu(t);
                          }}
                          className="p-1 text-[#94A3B8] hover:text-white"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {albums.length > 0 && (
              <section className="space-y-2.5">
                <h2 className="text-sm font-bold text-white uppercase tracking-wider">Albums &amp; Soundtracks</h2>
                <div className="flex overflow-x-auto space-x-3 no-scrollbar pb-1">
                  {albums.map(alb => (
                    <div
                      key={alb.id}
                      onClick={() => openAlbum(alb)}
                      className="w-32 shrink-0 cursor-pointer active:scale-95 transition-transform"
                    >
                      <div className="aspect-square rounded-xl overflow-hidden mb-1.5 bg-[#131316] border border-white/10">
                        <img src={alb.artwork || '/logo.png'} alt={alb.title} className="w-full h-full object-cover" />
                      </div>
                      <p className="text-xs font-bold text-white truncate">{alb.title}</p>
                      {alb.releaseYear && <p className="text-[10px] text-[#94A3B8]">{alb.releaseYear}</p>}
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
};

