import React from 'react';
import { X, Trash2, ArrowUp, ArrowDown, Play, Pause, ListMusic, History } from 'lucide-react';
import { useMobilePlayerStore } from '../store/useMobilePlayerStore';

export const QueueDrawer: React.FC = () => {
  const {
    isQueueOpen,
    setQueueOpen,
    currentTrack,
    isPlaying,
    queue,
    historyQueue,
    playQueueIndex,
    removeFromQueue,
    reorderQueue,
    clearQueue,
    togglePlay,
    playTrack
  } = useMobilePlayerStore();

  if (!isQueueOpen) return null;

  const currentIdx = currentTrack ? queue.findIndex(t => t.id === currentTrack.id) : -1;
  const upcomingEntries = queue
    .map((track, idx) => ({ track, idx }))
    .filter(item => item.idx > currentIdx);

  return (
    <div className="fixed inset-0 z-50 bg-[#0A0A0C] flex flex-col max-w-md mx-auto select-none animate-slide-up">
      {/* Header */}
      <div className="px-4 py-3.5 flex items-center justify-between border-b border-white/10 bg-[#0A0A0C]">
        <div className="flex items-center space-x-2">
          <ListMusic className="w-5 h-5 text-white" />
          <h2 className="text-base font-extrabold text-white tracking-tight">Play Queue</h2>
        </div>

        <div className="flex items-center space-x-2">
          {upcomingEntries.length > 0 && (
            <button
              onClick={clearQueue}
              className="px-2.5 py-1 rounded-full bg-white/5 hover:bg-white/10 text-[11px] font-bold text-slate-300 border border-white/10"
            >
              Clear Queue
            </button>
          )}
          <button
            onClick={() => setQueueOpen(false)}
            className="p-1.5 rounded-full text-[#94A3B8] hover:text-white bg-white/5"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5 touch-scroll pb-10">
        {/* Now Playing */}
        {currentTrack && (
          <section className="space-y-2">
            <p className="text-[11px] uppercase font-bold tracking-wider text-[#94A3B8]">Now Playing</p>
            <div
              onClick={togglePlay}
              className="flex items-center space-x-3 p-2.5 rounded-2xl bg-gradient-to-r from-white/10 to-[#131316] border border-white/20 shadow-lg cursor-pointer"
            >
              <img
                src={currentTrack.artwork || '/logo.png'}
                alt={currentTrack.title}
                className="w-12 h-12 rounded-xl object-cover shrink-0 ring-1 ring-white/20"
              />
              <div className="truncate flex-1">
                <p className="text-xs font-extrabold text-white truncate">{currentTrack.title}</p>
                <p className="text-[11px] text-slate-300 truncate mt-0.5">{currentTrack.artist}</p>
              </div>
              <div className="w-8 h-8 rounded-full bg-white text-black flex items-center justify-center shrink-0">
                {isPlaying ? <Pause className="w-4 h-4 fill-black" /> : <Play className="w-4 h-4 fill-black ml-0.5" />}
              </div>
            </div>
          </section>
        )}

        {/* Next Up / Upcoming Queue */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-[11px] uppercase font-bold tracking-wider text-[#94A3B8]">
              Next Up ({upcomingEntries.length})
            </p>
            {upcomingEntries.length > 1 && (
              <span className="text-[10px] text-[#666]">Use arrows to reorder</span>
            )}
          </div>

          {upcomingEntries.length > 0 ? (
            <div className="space-y-1.5">
              {upcomingEntries.map(({ track, idx }, pos) => (
                <div
                  key={`${track.id}-${idx}`}
                  onClick={() => playQueueIndex(idx)}
                  className="flex items-center space-x-2.5 p-2 rounded-xl bg-[#131316] border border-white/5 active:bg-[#1A1A20] cursor-pointer"
                >
                  <img
                    src={track.artwork || '/logo.png'}
                    alt={track.title}
                    className="w-10 h-10 rounded-lg object-cover shrink-0"
                  />
                  <div className="truncate flex-1">
                    <p className="text-xs font-bold text-white truncate">{track.title}</p>
                    <p className="text-[10px] text-[#94A3B8] truncate">{track.artist}</p>
                  </div>

                  {/* Reorder Up / Down & Remove */}
                  <div className="flex items-center space-x-0.5 shrink-0" onClick={e => e.stopPropagation()}>
                    <button
                      onClick={() => reorderQueue(idx, idx - 1)}
                      disabled={pos === 0}
                      className="p-1.5 text-slate-400 hover:text-white disabled:opacity-25"
                      title="Move Up"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => reorderQueue(idx, idx + 1)}
                      disabled={pos === upcomingEntries.length - 1}
                      className="p-1.5 text-slate-400 hover:text-white disabled:opacity-25"
                      title="Move Down"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => removeFromQueue(idx)}
                      className="p-1.5 text-slate-400 hover:text-rose-400"
                      title="Remove from queue"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-6 text-center rounded-2xl bg-[#131316] border border-white/5">
              <p className="text-xs font-semibold text-slate-300">No upcoming songs queued</p>
              <p className="text-[11px] text-[#777] mt-0.5">
                Tap ⋮ on any song and choose "Play Next" or "Add to Queue".
              </p>
            </div>
          )}
        </section>

        {/* Previously Played */}
        {historyQueue.length > 0 && (
          <section className="space-y-2 pt-2 border-t border-white/10">
            <p className="text-[11px] uppercase font-bold tracking-wider text-[#94A3B8] flex items-center space-x-1.5">
              <History className="w-3.5 h-3.5" />
              <span>Previously Played ({historyQueue.length})</span>
            </p>
            <div className="space-y-1.5">
              {historyQueue.slice(0, 12).map((track, idx) => (
                <div
                  key={`hist-${track.id}-${idx}`}
                  onClick={() => playTrack(track)}
                  className="flex items-center space-x-2.5 p-2 rounded-xl bg-[#131316]/70 border border-white/5 active:bg-[#1A1A20] cursor-pointer"
                >
                  <img
                    src={track.artwork || '/logo.png'}
                    alt={track.title}
                    className="w-9 h-9 rounded-lg object-cover shrink-0 opacity-85"
                  />
                  <div className="truncate flex-1">
                    <p className="text-xs font-semibold text-slate-200 truncate">{track.title}</p>
                    <p className="text-[10px] text-[#888] truncate">{track.artist}</p>
                  </div>
                  <Play className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};

