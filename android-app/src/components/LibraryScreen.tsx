import React, { useState, useEffect } from 'react';
import {
  Heart,
  Plus,
  ChevronLeft,
  Play,
  Pause,
  Shuffle,
  Trash2,
  Sparkles,
  Clock,
  Pencil,
  ArrowUp,
  ArrowDown,
  MoreVertical,
  Image as ImageIcon,
  Check
} from 'lucide-react';
import { useMobilePlayerStore } from '../store/useMobilePlayerStore';
import { useAuthStore } from '../store/useAuthStore';
import { api, playlistStorage } from '../services/api';
import { Playlist, Track } from '../types';
import { ImportPlaylistModal } from './ImportPlaylistModal';
import { recommendationEngine } from '../services/recommendationEngine';

function formatDuration(sec: number): string {
  if (isNaN(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const LibraryScreen: React.FC = () => {
  const {
    likedTrackIds,
    selectedPlaylist,
    setSelectedPlaylist,
    playTrack,
    currentTrack,
    isPlaying,
    togglePlay,
    openOptionsMenu,
    openArtist,
    showToast,
    libraryRevision
  } = useMobilePlayerStore();

  const { user } = useAuthStore();
  const [activeFilter, setActiveFilter] = useState<'all' | 'playlists' | 'artists'>('all');
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isCreatingNewPlaylist, setIsCreatingNewPlaylist] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [customPlaylists, setCustomPlaylists] = useState<Playlist[]>(() => playlistStorage.getPlaylists());

  // Playlist editing / management state
  const [isEditingPlaylist, setIsEditingPlaylist] = useState(false);
  const [isReorderingTracks, setIsReorderingTracks] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editCoverUrl, setEditCoverUrl] = useState('');
  const [confirmDeletePl, setConfirmDeletePl] = useState<Playlist | null>(null);

  useEffect(() => {
    setCustomPlaylists(playlistStorage.getPlaylists());
    api.fetchServerPlaylists().then(serverPlaylists => {
      if (serverPlaylists && serverPlaylists.length > 0) {
        const local = playlistStorage.getPlaylists();
        const mergedMap = new Map<string, Playlist>();
        local.forEach(p => mergedMap.set(p.id, p));
        serverPlaylists.forEach(sp => {
          if (!mergedMap.has(sp.id)) mergedMap.set(sp.id, sp);
        });
        setCustomPlaylists(Array.from(mergedMap.values()));
      }
    });
  }, [user?.id, libraryRevision]);

  const handleCreateEmptyPlaylist = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newPlaylistName.trim();
    if (!title) return;

    const newPl: Playlist = {
      id: 'pl-' + Date.now(),
      title,
      description: `Created by ${user?.displayName || 'Listener'}`,
      coverUrl: '/logo.png',
      trackCount: 0,
      tracks: [],
      source: 'custom'
    };

    const updated = playlistStorage.savePlaylist(newPl);
    setCustomPlaylists(updated);
    setNewPlaylistName('');
    setIsCreatingNewPlaylist(false);
    setSelectedPlaylist(newPl);
    showToast(`Created "${title}"`);
  };

  const openEditMode = (pl: Playlist) => {
    setEditTitle(pl.title);
    setEditDesc(pl.description || '');
    setEditCoverUrl(pl.coverUrl || '');
    setIsEditingPlaylist(true);
  };

  const handleSavePlaylistEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlaylist || !editTitle.trim()) return;
    const updatedList = playlistStorage.updatePlaylist(selectedPlaylist.id, {
      title: editTitle.trim(),
      description: editDesc.trim(),
      coverUrl: editCoverUrl.trim() || selectedPlaylist.coverUrl
    });
    setCustomPlaylists(updatedList);
    const refreshed = updatedList.find(p => p.id === selectedPlaylist.id);
    if (refreshed) setSelectedPlaylist(refreshed);
    setIsEditingPlaylist(false);
    showToast('Playlist updated');
  };

  const handleRemoveTrackFromPl = (plId: string, trackId: string) => {
    const updatedList = playlistStorage.removeTrackFromPlaylist(plId, trackId);
    setCustomPlaylists(updatedList);
    const refreshed = updatedList.find(p => p.id === plId);
    if (refreshed) setSelectedPlaylist(refreshed);
    showToast('Removed song from playlist');
  };

  const handleReorderTrack = (plId: string, fromIdx: number, toIdx: number) => {
    const updatedList = playlistStorage.reorderPlaylistTracks(plId, fromIdx, toIdx);
    setCustomPlaylists(updatedList);
    const refreshed = updatedList.find(p => p.id === plId);
    if (refreshed) setSelectedPlaylist(refreshed);
  };

  const recentlyPlayedTracks = recommendationEngine.getRecentlyPlayed();

  // Derive artists from user's history & likes for the "Artists" filter tab
  const userArtistsMap = new Map<string, { name: string; artwork: string; count: number }>();
  for (const t of recentlyPlayedTracks) {
    const primary = t.artist.split(/[,&]/)[0].trim();
    if (primary && primary !== 'Artist') {
      const prev = userArtistsMap.get(primary) || { name: primary, artwork: t.artwork, count: 0 };
      prev.count += 1;
      userArtistsMap.set(primary, prev);
    }
  }
  const listenedArtists = Array.from(userArtistsMap.values()).sort((a, b) => b.count - a.count);

  // ==========================================
  // PLAYLIST DETAIL VIEW
  // ==========================================
  if (selectedPlaylist) {
    const isCustom = customPlaylists.some(p => p.id === selectedPlaylist.id);
    const playlistTracks: Track[] =
      selectedPlaylist.tracks && selectedPlaylist.tracks.length > 0 ? selectedPlaylist.tracks : [];

    const isPlaylistCurrentlyPlaying =
      isPlaying && currentTrack && playlistTracks.some(t => t.id === currentTrack.id);

    const coverOptions = Array.from(
      new Set(playlistTracks.map(t => t.artwork).filter(a => a && a !== '/logo.png'))
    ).slice(0, 6);

    return (
      <div className="flex-1 overflow-y-auto bg-[#0A0A0C] select-none pb-8 touch-scroll animate-page-enter">
        {/* Sticky Header */}
        <div className="sticky top-0 z-20 bg-[#0A0A0C]/95 backdrop-blur-md px-4 py-3 flex items-center justify-between border-b border-white/10">
          <button
            onClick={() => {
              setIsEditingPlaylist(false);
              setIsReorderingTracks(false);
              setSelectedPlaylist(null);
            }}
            className="flex items-center space-x-1 p-1 -ml-1 text-white hover:text-slate-300 active:scale-95 transition-transform"
          >
            <ChevronLeft className="w-6 h-6" />
            <span className="text-xs font-bold">Library</span>
          </button>

          {isCustom && (
            <div className="flex items-center space-x-1.5">
              {playlistTracks.length > 1 && (
                <button
                  onClick={() => setIsReorderingTracks(!isReorderingTracks)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                    isReorderingTracks
                      ? 'bg-white text-black border-white'
                      : 'bg-white/5 text-slate-300 border-white/10'
                  }`}
                >
                  {isReorderingTracks ? 'Done' : 'Reorder'}
                </button>
              )}
              <button
                onClick={() => openEditMode(selectedPlaylist)}
                className="p-1.5 text-slate-300 hover:text-white active:scale-95"
                title="Edit Playlist"
              >
                <Pencil className="w-4 h-4" />
              </button>
              <button
                onClick={() => setConfirmDeletePl(selectedPlaylist)}
                className="p-1.5 text-[#888] hover:text-rose-400 active:scale-95"
                title="Delete Playlist"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* Inline Edit Playlist Form (Rename, Description, Cover Artwork) */}
        {isEditingPlaylist && isCustom && (
          <form onSubmit={handleSavePlaylistEdit} className="m-4 p-4 rounded-2xl bg-[#131316] border border-white/15 space-y-3">
            <p className="text-xs font-bold text-white uppercase tracking-wider">Edit Playlist</p>
            <div>
              <label className="text-[10px] text-[#94A3B8] block mb-1">Title</label>
              <input
                type="text"
                required
                value={editTitle}
                onChange={e => setEditTitle(e.target.value)}
                className="w-full bg-[#0A0A0C] border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-white/50"
              />
            </div>
            <div>
              <label className="text-[10px] text-[#94A3B8] block mb-1">Description</label>
              <input
                type="text"
                value={editDesc}
                onChange={e => setEditDesc(e.target.value)}
                className="w-full bg-[#0A0A0C] border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-white/50"
              />
            </div>
            <div>
              <label className="text-[10px] text-[#94A3B8] flex items-center space-x-1 mb-1">
                <ImageIcon className="w-3 h-3" />
                <span>Cover Image URL (or pick from songs below)</span>
              </label>
              <input
                type="text"
                value={editCoverUrl}
                onChange={e => setEditCoverUrl(e.target.value)}
                placeholder="https://..."
                className="w-full bg-[#0A0A0C] border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-white/50"
              />
              {coverOptions.length > 0 && (
                <div className="flex space-x-2 mt-2 overflow-x-auto pb-1">
                  {coverOptions.map((art, i) => (
                    <button
                      type="button"
                      key={i}
                      onClick={() => setEditCoverUrl(art)}
                      className={`w-10 h-10 rounded-lg overflow-hidden shrink-0 border-2 ${
                        editCoverUrl === art ? 'border-white' : 'border-transparent'
                      }`}
                    >
                      <img src={art} alt="" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="flex space-x-2 pt-1">
              <button
                type="submit"
                className="flex-1 py-2 rounded-xl bg-white text-black font-extrabold text-xs flex items-center justify-center space-x-1"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save Changes</span>
              </button>
              <button
                type="button"
                onClick={() => setIsEditingPlaylist(false)}
                className="px-4 py-2 rounded-xl bg-white/5 text-slate-300 text-xs font-bold"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {/* Hero Artwork & Metadata */}
        <div className="px-4 pt-4 pb-2 flex flex-col items-center text-center space-y-3">
          <div className="w-44 h-44 rounded-2xl overflow-hidden shadow-2xl bg-[#131316] border border-white/10">
            <img
              src={selectedPlaylist.coverUrl || '/logo.png'}
              alt={selectedPlaylist.title}
              className="w-full h-full object-cover"
              onError={e => {
                (e.target as HTMLImageElement).src = '/logo.png';
              }}
            />
          </div>

          <div className="space-y-1">
            <h1 className="text-xl font-extrabold text-white tracking-tight">{selectedPlaylist.title}</h1>
            <p className="text-xs text-[#94A3B8]">{selectedPlaylist.description || 'Playlist • MelodyX'}</p>
            <p className="text-[11px] text-[#666]">
              {playlistTracks.length} {playlistTracks.length === 1 ? 'song' : 'songs'}
            </p>
          </div>

          <div className="flex items-center justify-center space-x-4 pt-1">
            <button
              onClick={() => {
                if (playlistTracks.length === 0) return;
                if (isPlaylistCurrentlyPlaying) togglePlay();
                else playTrack(playlistTracks[0], playlistTracks, 'playlist');
              }}
              className="px-6 py-2.5 rounded-full bg-gradient-to-b from-white via-slate-100 to-slate-300 flex items-center space-x-2 text-black font-extrabold text-xs shadow-lg shadow-white/20 active:scale-95 transition-transform"
            >
              {isPlaylistCurrentlyPlaying ? (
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
                if (playlistTracks.length === 0) return;
                const shuffled = [...playlistTracks].sort(() => Math.random() - 0.5);
                playTrack(shuffled[0], shuffled, 'playlist');
              }}
              className="p-2.5 rounded-full bg-[#131316] border border-white/10 text-white active:scale-95 transition-transform"
              title="Shuffle"
            >
              <Shuffle className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Track List */}
        <div className="px-4 pt-3 space-y-1.5">
          {playlistTracks.length > 0 ? (
            playlistTracks.map((track, idx) => {
              const isThisPlaying = currentTrack?.id === track.id && isPlaying;
              const isThisActive = currentTrack?.id === track.id;
              return (
                <div
                  key={`${track.id}-${idx}`}
                  onClick={() => {
                    if (isReorderingTracks) return;
                    if (isThisActive) togglePlay();
                    else playTrack(track, playlistTracks, 'playlist');
                  }}
                  className={`flex items-center space-x-3 p-2 rounded-xl cursor-pointer transition-colors ${
                    isThisActive ? 'bg-[#18181D] border border-white/15' : 'bg-[#131316] border border-white/5 active:bg-[#1A1A20]'
                  }`}
                >
                  <span className="text-xs font-mono text-[#666] w-4 text-center shrink-0">{idx + 1}</span>
                  <img
                    src={track.artwork || '/logo.png'}
                    alt={track.title}
                    className="w-11 h-11 rounded-lg object-cover shrink-0 bg-[#1A1A20]"
                  />
                  <div className="truncate flex-1">
                    <h4 className={`text-xs font-bold truncate ${isThisPlaying ? 'text-white font-extrabold' : 'text-white'}`}>
                      {track.title}
                    </h4>
                    <p className="text-[10px] text-[#94A3B8] truncate mt-0.5">{track.artist}</p>
                  </div>

                  {isReorderingTracks && isCustom ? (
                    <div className="flex items-center space-x-0.5 shrink-0" onClick={e => e.stopPropagation()}>
                      <button
                        onClick={() => handleReorderTrack(selectedPlaylist.id, idx, idx - 1)}
                        disabled={idx === 0}
                        className="p-1.5 text-slate-300 disabled:opacity-25"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleReorderTrack(selectedPlaylist.id, idx, idx + 1)}
                        disabled={idx === playlistTracks.length - 1}
                        className="p-1.5 text-slate-300 disabled:opacity-25"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleRemoveTrackFromPl(selectedPlaylist.id, track.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-400"
                        title="Remove from playlist"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center space-x-1 shrink-0" onClick={e => e.stopPropagation()}>
                      <span className="text-[10px] text-[#666] font-mono">{formatDuration(track.duration)}</span>
                      {isCustom && (
                        <button
                          onClick={() => handleRemoveTrackFromPl(selectedPlaylist.id, track.id)}
                          className="p-1 text-slate-500 hover:text-rose-400"
                          title="Remove from playlist"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        onClick={() => openOptionsMenu(track)}
                        className="p-1 text-[#94A3B8] hover:text-white"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            <div className="py-12 text-center space-y-2">
              <p className="text-sm font-bold text-white">Playlist is empty</p>
              <p className="text-xs text-slate-400">Tap ⋮ on any song to add it to this playlist.</p>
            </div>
          )}
        </div>

        {/* Delete Playlist Confirmation Modal */}
        {confirmDeletePl && (
          <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-5">
            <div className="w-full max-w-xs bg-[#131316] border border-white/15 rounded-2xl p-5 space-y-4 shadow-2xl">
              <h3 className="text-base font-extrabold text-white">Delete Playlist?</h3>
              <p className="text-xs text-[#94A3B8]">
                Are you sure you want to permanently delete "{confirmDeletePl.title}"? This action cannot be undone.
              </p>
              <div className="flex space-x-2">
                <button
                  onClick={() => setConfirmDeletePl(null)}
                  className="flex-1 py-2.5 rounded-xl bg-white/5 text-xs font-bold text-slate-300"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    const updated = playlistStorage.deletePlaylist(confirmDeletePl.id);
                    setCustomPlaylists(updated);
                    setConfirmDeletePl(null);
                    setSelectedPlaylist(null);
                    showToast(`Deleted "${confirmDeletePl.title}"`);
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-rose-600 text-xs font-extrabold text-white"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ==========================================
  // MAIN LIBRARY OVERVIEW
  // ==========================================
  return (
    <div className="flex-1 overflow-y-auto bg-[#0A0A0C] select-none px-4 pt-4 pb-8 touch-scroll animate-page-enter">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center space-x-3">
          {user?.avatarUrl ? (
            <img
              src={user.avatarUrl}
              alt={user.displayName}
              className="w-8 h-8 rounded-full object-cover ring-1 ring-white/20 shadow"
              onError={e => {
                (e.target as HTMLElement).style.display = 'none';
              }}
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-slate-400 via-slate-200 to-white flex items-center justify-center text-xs font-black text-black shadow">
              {user?.displayName ? user.displayName.charAt(0).toUpperCase() : 'U'}
            </div>
          )}
          <h1 className="text-2xl font-extrabold bg-gradient-to-r from-white via-slate-200 to-slate-400 bg-clip-text text-transparent tracking-tight">
            Your Library
          </h1>
        </div>

        <div className="flex items-center space-x-2">
          <button
            onClick={() => setIsCreatingNewPlaylist(true)}
            className="flex items-center space-x-1 px-3 py-1.5 rounded-full bg-white/10 text-white font-bold text-xs border border-white/10 active:scale-95"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New</span>
          </button>
          <button
            onClick={() => setIsImportModalOpen(true)}
            className="flex items-center space-x-1 px-3.5 py-1.5 rounded-full bg-gradient-to-b from-white via-slate-100 to-slate-300 text-black font-bold text-xs shadow-md active:scale-95"
          >
            <Sparkles className="w-3.5 h-3.5 text-black" />
            <span>Import</span>
          </button>
        </div>
      </div>

      {isCreatingNewPlaylist && (
        <form onSubmit={handleCreateEmptyPlaylist} className="mb-3 p-3 rounded-2xl bg-[#131316] border border-white/20 space-y-2">
          <p className="text-xs font-bold text-white">Create New Playlist</p>
          <div className="flex space-x-2">
            <input
              type="text"
              autoFocus
              value={newPlaylistName}
              onChange={e => setNewPlaylistName(e.target.value)}
              placeholder="Enter playlist name..."
              className="flex-1 bg-[#0A0A0C] border border-white/15 focus:border-white/50 focus:outline-none rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500"
            />
            <button type="submit" className="px-3.5 py-2 bg-white text-black font-extrabold text-xs rounded-xl">
              Create
            </button>
            <button
              type="button"
              onClick={() => {
                setIsCreatingNewPlaylist(false);
                setNewPlaylistName('');
              }}
              className="px-3 py-2 bg-white/5 text-slate-300 text-xs rounded-xl"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Filter Pills */}
      <div className="flex items-center space-x-2 pb-3 border-b border-white/10">
        {(['all', 'playlists', 'artists'] as const).map(f => (
          <button
            key={f}
            onClick={() => setActiveFilter(f)}
            className={`px-3.5 py-1 rounded-full text-xs font-semibold capitalize transition-all ${
              activeFilter === f
                ? 'bg-gradient-to-r from-white via-slate-100 to-slate-300 text-black font-extrabold shadow-sm'
                : 'bg-[#131316] text-[#94A3B8] border border-white/5'
            }`}
          >
            {f === 'all' ? 'All' : f.charAt(0).toUpperCase() + f.slice(1)}
          </button>
        ))}
      </div>

      <div className="space-y-2 mt-3">
        {(activeFilter === 'all' || activeFilter === 'playlists') && (
          <>
            {/* Liked Songs Tile */}
            <div
              onClick={() => {
                const uid = user?.id;
                const scopedKey = uid ? `melodyx_u_${uid}_liked_tracks` : 'melodyx_liked_tracks';
                let likedTracks: Track[] = [];
                try {
                  const rawLiked =
                    localStorage.getItem(scopedKey) ||
                    localStorage.getItem('melodyx_liked_tracks') ||
                    localStorage.getItem('soundwave_liked_tracks');
                  if (rawLiked) likedTracks = JSON.parse(rawLiked);
                } catch (e) { }
                likedTracks = likedTracks.filter(t => likedTrackIds.includes(t.id));

                setSelectedPlaylist({
                  id: 'liked-songs',
                  title: 'Liked Songs',
                  description: 'Your favorite tracks',
                  coverUrl: likedTracks[0]?.artwork || '/logo.png',
                  trackCount: likedTracks.length,
                  tracks: likedTracks
                });
              }}
              className="flex items-center space-x-3 p-1.5 rounded-xl active:bg-[#1A1A20] cursor-pointer"
            >
              <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-slate-700 via-slate-800 to-[#131316] flex items-center justify-center shrink-0 shadow-md ring-1 ring-white/10">
                <Heart className="w-6 h-6 text-white fill-white" />
              </div>
              <div className="truncate flex-1">
                <h3 className="font-bold text-xs text-white">Liked Songs</h3>
                <p className="text-[10px] text-[#94A3B8] mt-0.5">
                  Playlist • {likedTrackIds.length} {likedTrackIds.length === 1 ? 'song' : 'songs'}
                </p>
              </div>
            </div>

            {/* User Playlists */}
            {customPlaylists.map(pl => (
              <div
                key={pl.id}
                onClick={() => setSelectedPlaylist(pl)}
                className="flex items-center space-x-3 p-1.5 rounded-xl active:bg-[#1A1A20] cursor-pointer"
              >
                <img
                  src={pl.coverUrl || '/logo.png'}
                  alt={pl.title}
                  className="w-14 h-14 rounded-xl object-cover shrink-0 shadow border border-white/10"
                  onError={e => {
                    (e.target as HTMLImageElement).src = '/logo.png';
                  }}
                />
                <div className="truncate flex-1">
                  <h3 className="font-bold text-xs text-white truncate">{pl.title}</h3>
                  <p className="text-[10px] text-[#888] mt-0.5 truncate">
                    Playlist • {pl.tracks?.length || pl.trackCount || 0} songs
                  </p>
                </div>
              </div>
            ))}

            {recentlyPlayedTracks.length > 0 && activeFilter === 'all' && (
              <div
                onClick={() =>
                  setSelectedPlaylist({
                    id: 'recently-played',
                    title: 'Recently Played',
                    description: 'Songs you listened to recently',
                    coverUrl: recentlyPlayedTracks[0]?.artwork || '/logo.png',
                    trackCount: recentlyPlayedTracks.length,
                    tracks: recentlyPlayedTracks
                  })
                }
                className="flex items-center space-x-3 p-1.5 rounded-xl active:bg-[#1A1A20] cursor-pointer"
              >
                <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-slate-800 to-slate-900 border border-white/10 flex items-center justify-center shrink-0">
                  <Clock className="w-6 h-6 text-slate-300" />
                </div>
                <div className="truncate flex-1">
                  <h3 className="font-bold text-xs text-white truncate">Recently Played</h3>
                  <p className="text-[10px] text-[#94A3B8] mt-0.5">
                    History • {recentlyPlayedTracks.length} {recentlyPlayedTracks.length === 1 ? 'song' : 'songs'}
                  </p>
                </div>
              </div>
            )}
          </>
        )}

        {(activeFilter === 'artists' || (activeFilter === 'all' && listenedArtists.length > 0)) && (
          <div className="pt-2 space-y-1.5">
            {activeFilter === 'all' && (
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#666] px-1">Your Top Artists</p>
            )}
            {listenedArtists.length > 0 ? (
              listenedArtists.map((art, i) => (
                <div
                  key={`${art.name}-${i}`}
                  onClick={() => openArtist({ id: '', name: art.name, artwork: art.artwork })}
                  className="flex items-center space-x-3 p-1.5 rounded-xl active:bg-[#1A1A20] cursor-pointer"
                >
                  <img
                    src={art.artwork || '/logo.png'}
                    alt={art.name}
                    className="w-12 h-12 rounded-full object-cover shrink-0 border border-white/10"
                  />
                  <div className="truncate flex-1">
                    <h3 className="font-bold text-xs text-white truncate">{art.name}</h3>
                    <p className="text-[10px] text-[#94A3B8]">Artist</p>
                  </div>
                </div>
              ))
            ) : (
              activeFilter === 'artists' && (
                <p className="text-xs text-[#888] py-8 text-center">Play songs to see your favorite artists here.</p>
              )
            )}
          </div>
        )}
      </div>

      <ImportPlaylistModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onSuccess={() => setCustomPlaylists(playlistStorage.getPlaylists())}
      />
    </div>
  );
};
