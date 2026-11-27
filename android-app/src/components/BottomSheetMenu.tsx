import React, { useState } from 'react';
import { Heart, PlusCircle, Share2, Disc3, ListPlus, ListStart, ListMusic } from 'lucide-react';
import { useMobilePlayerStore } from '../store/useMobilePlayerStore';
import { AddToPlaylistModal } from './AddToPlaylistModal';

export const BottomSheetMenu: React.FC = () => {
  const {
    isOptionsMenuOpen,
    closeOptionsMenu,
    selectedTrackForOptions,
    likedTrackIds,
    toggleLike,
    addToQueue,
    playNext,
    setQueueOpen,
    setFullScreenOpen,
    openAlbum
  } = useMobilePlayerStore();

  const [isAddToPlaylistOpen, setIsAddToPlaylistOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  if (!isOptionsMenuOpen || !selectedTrackForOptions) return null;

  const isLiked = likedTrackIds.includes(selectedTrackForOptions.id);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 1800);
  };

  const handleShare = async () => {
    const track = selectedTrackForOptions;
    if (navigator.share) {
      try {
        await navigator.share({
          title: track.title,
          text: `Listen to "${track.title}" by ${track.artist} on MelodyX!`,
          url: 'https://karthikeya22-2.github.io/download-melodyx/'
        });
        closeOptionsMenu();
        return;
      } catch (e) { }
    }
    if (navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(`"${track.title}" by ${track.artist} - MelodyX`);
        showToast('Track info copied to clipboard!');
        setTimeout(closeOptionsMenu, 1100);
        return;
      } catch (e) { }
    }
    showToast(`Sharing "${track.title}"`);
    setTimeout(closeOptionsMenu, 900);
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-black/80 flex flex-col justify-end select-none animate-fadeIn"
        onClick={closeOptionsMenu}
      >
        <div
          className="bg-[#131316] rounded-t-3xl p-5 space-y-3.5 max-h-[82vh] border-t border-white/10 shadow-2xl max-w-md w-full mx-auto overflow-y-auto"
          onClick={e => e.stopPropagation()}
        >
          {toastMsg && (
            <div className="p-2.5 rounded-xl bg-white text-black text-xs font-bold text-center shadow-lg">
              {toastMsg}
            </div>
          )}

          {/* Track Preview Header */}
          <div className="flex items-center space-x-3.5 pb-3 border-b border-white/10">
            <img
              src={selectedTrackForOptions.artwork || '/logo.png'}
              alt={selectedTrackForOptions.title}
              className="w-12 h-12 rounded-xl object-cover shadow-md shrink-0 ring-1 ring-white/10"
              onError={e => {
                (e.target as HTMLImageElement).src = '/logo.png';
              }}
            />
            <div className="truncate flex-1">
              <h3 className="font-bold text-sm text-white truncate">{selectedTrackForOptions.title}</h3>
              <p className="text-xs text-[#94A3B8] truncate mt-0.5">{selectedTrackForOptions.artist}</p>
            </div>
          </div>

          {/* Options List */}
          <div className="space-y-1 text-sm font-semibold text-white">
            <button
              onClick={() => {
                playNext(selectedTrackForOptions);
                closeOptionsMenu();
              }}
              className="w-full flex items-center space-x-3.5 py-2.5 px-2 rounded-xl active:bg-[#1A1A20] text-left transition-colors"
            >
              <ListStart className="w-5 h-5 text-slate-300" />
              <span>Play Next</span>
            </button>

            <button
              onClick={() => {
                addToQueue(selectedTrackForOptions);
                closeOptionsMenu();
              }}
              className="w-full flex items-center space-x-3.5 py-2.5 px-2 rounded-xl active:bg-[#1A1A20] text-left transition-colors"
            >
              <ListPlus className="w-5 h-5 text-[#94A3B8]" />
              <span>Add to Queue</span>
            </button>

            <button
              onClick={() => {
                closeOptionsMenu();
                setQueueOpen(true);
              }}
              className="w-full flex items-center space-x-3.5 py-2.5 px-2 rounded-xl active:bg-[#1A1A20] text-left transition-colors"
            >
              <ListMusic className="w-5 h-5 text-[#94A3B8]" />
              <span>View Play Queue</span>
            </button>

            <button
              onClick={() => {
                toggleLike(selectedTrackForOptions);
                closeOptionsMenu();
              }}
              className="w-full flex items-center space-x-3.5 py-2.5 px-2 rounded-xl active:bg-[#1A1A20] text-left transition-colors"
            >
              <Heart className={`w-5 h-5 ${isLiked ? 'text-white fill-white' : 'text-[#94A3B8]'}`} />
              <span>{isLiked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}</span>
            </button>

            <button
              onClick={() => setIsAddToPlaylistOpen(true)}
              className="w-full flex items-center space-x-3.5 py-2.5 px-2 rounded-xl active:bg-[#1A1A20] text-left transition-colors"
            >
              <PlusCircle className="w-5 h-5 text-[#94A3B8]" />
              <span>Add to playlist</span>
            </button>

            {selectedTrackForOptions.album && selectedTrackForOptions.album !== 'Single' && (
              <button
                onClick={() => {
                  const t = selectedTrackForOptions;
                  closeOptionsMenu();
                  setFullScreenOpen(false);
                  openAlbum({ id: t.albumId || '', title: t.album, artwork: t.artwork });
                }}
                className="w-full flex items-center space-x-3.5 py-2.5 px-2 rounded-xl active:bg-[#1A1A20] text-left transition-colors"
              >
                <Disc3 className="w-5 h-5 text-[#94A3B8]" />
                <span>View Album: {selectedTrackForOptions.album}</span>
              </button>
            )}

            <button
              onClick={handleShare}
              className="w-full flex items-center space-x-3.5 py-2.5 px-2 rounded-xl active:bg-[#1A1A20] text-left transition-colors"
            >
              <Share2 className="w-5 h-5 text-[#94A3B8]" />
              <span>Share song</span>
            </button>
          </div>

          <button
            onClick={closeOptionsMenu}
            className="w-full py-3 bg-[#1A1A20] hover:bg-[#22222A] rounded-2xl text-center text-sm font-bold text-white border border-white/10 transition-all"
          >
            Close
          </button>
        </div>
      </div>

      {isAddToPlaylistOpen && (
        <AddToPlaylistModal
          isOpen={isAddToPlaylistOpen}
          track={selectedTrackForOptions}
          onClose={() => {
            setIsAddToPlaylistOpen(false);
            closeOptionsMenu();
          }}
        />
      )}
    </>
  );
};
