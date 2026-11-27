import React, { useState, useEffect, useRef } from 'react';
import {
  Search as SearchIcon,
  X,
  MoreVertical,
  History,
  TrendingUp,
  Sparkles,
  Pause,
  Disc3,
  User,
  ChevronRight
} from 'lucide-react';
import { useMobilePlayerStore } from '../store/useMobilePlayerStore';
import { api, upgradeArtwork } from '../services/api';
import { Track, Album } from '../types';
import { recommendationEngine } from '../services/recommendationEngine';

export const SearchScreen: React.FC = () => {
  const {
    playTrack,
    currentTrack,
    isPlaying,
    togglePlay,
    openOptionsMenu,
    openAlbum,
    openArtist,
    searchQuery,
    searchTab,
    searchResults,
    setSearchState
  } = useMobilePlayerStore();

  const [isLoading, setIsLoading] = useState(false);
  const [searchHistory, setSearchHistory] = useState<string[]>([]);
  const [dynamicTrending, setDynamicTrending] = useState<string[]>([]);
  const lastFetchedQuery = useRef<string>(searchResults?.query || '');

  useEffect(() => {
    setSearchHistory(recommendationEngine.getSearchHistory());
    api.getDynamicSuggestions('').then(list => {
      if (Array.isArray(list) && list.length > 0) setDynamicTrending(list);
    });
  }, []);

  useEffect(() => {
    const clean = searchQuery.trim();
    if (!clean) {
      if (searchResults !== null) {
        setSearchState({ searchResults: null });
      }
      lastFetchedQuery.current = '';
      setIsLoading(false);
      return;
    }

    // Preserve already loaded results when returning from Library or Album tab
    if (searchResults && lastFetchedQuery.current === clean.toLowerCase()) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    const timer = setTimeout(() => {
      api
        .searchAll(clean)
        .then(res => {
          lastFetchedQuery.current = clean.toLowerCase();
          setSearchState({ searchResults: res });
          setIsLoading(false);
          if (res.tracks.length > 0 || res.albums.length > 0) {
            recommendationEngine.recordSearch(clean);
            recommendationEngine.saveSearchResults(res.tracks, res.albums);
            setSearchHistory(recommendationEngine.getSearchHistory());
            api.recordSearchEvent(clean, {
              type: res.albums[0]?.title.toLowerCase().includes(clean.toLowerCase()) ? 'movie_album' : 'song',
              matchedAlbum: res.albums[0]?.title,
              matchedArtist: res.artists[0]?.name || res.tracks[0]?.artist?.split(',')[0],
              language: res.albums[0]?.language || res.tracks[0]?.language
            });
          }
        })
        .catch(() => setIsLoading(false));
    }, 260);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  const handleRemoveHistoryItem = (term: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSearchHistory(recommendationEngine.removeSearchItem(term));
  };

  const handleClearAllHistory = () => {
    recommendationEngine.clearSearchHistory();
    setSearchHistory([]);
  };

  const tracks = searchResults?.tracks || [];
  const albums = searchResults?.albums || [];
  const artists = searchResults?.artists || [];

  const renderAlbumCard = (alb: Album, idx: number) => {
    const isThisAlbPlaying =
      isPlaying &&
      currentTrack?.album &&
      alb.title.toLowerCase().includes(currentTrack.album.toLowerCase().split('(')[0].trim());

    return (
      <div
        key={`${alb.id}-${idx}`}
        onClick={() => openAlbum(alb)}
        style={{ animationDelay: `${idx * 40}ms` }}
        className={`flex items-center space-x-3 p-2.5 rounded-xl cursor-pointer transition-all animate-card-slide ${
          isThisAlbPlaying
            ? 'bg-[#18181F] border border-white/30 shadow-lg shadow-white/5'
            : 'bg-[#131316] border border-white/10 active:bg-[#1C1C22]'
        }`}
      >
        <div className="w-14 h-14 rounded-xl overflow-hidden shrink-0 bg-[#1A1A20] ring-1 ring-white/10 relative">
          <img
            src={upgradeArtwork(alb.artwork)}
            alt={alb.title}
            className={`w-full h-full object-cover ${isThisAlbPlaying ? 'animate-album-playing' : ''}`}
            onError={e => {
              (e.target as HTMLImageElement).src = '/logo.png';
            }}
          />
          {isThisAlbPlaying && (
            <div className="absolute bottom-1 right-1 bg-black/75 rounded-full p-1">
              <div className="flex items-end space-x-0.5 h-2.5">
                <span className="w-0.5 bg-white rounded-full animate-eq-1" />
                <span className="w-0.5 bg-white rounded-full animate-eq-2" />
                <span className="w-0.5 bg-white rounded-full animate-eq-3" />
              </div>
            </div>
          )}
        </div>
        <div className="truncate flex-1">
          <div className="flex items-center space-x-1.5">
            <span className="px-1.5 py-0.5 rounded bg-white/10 text-[9px] font-bold text-slate-200 uppercase shrink-0">
              Album
            </span>
            <h4 className="text-xs font-extrabold text-white truncate">{alb.title}</h4>
          </div>
          <p className="text-[11px] text-[#94A3B8] truncate mt-0.5">
            {alb.composer || alb.artist}
            {alb.releaseYear ? ` • ${alb.releaseYear}` : ''}
            {alb.language ? ` • ${alb.language}` : ''}
          </p>
        </div>
        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
      </div>
    );
  };

  const renderTrackRow = (track: Track, idx: number) => {
    const isThisPlaying = currentTrack?.id === track.id && isPlaying;
    const isThisActive = currentTrack?.id === track.id;
    return (
      <div
        key={`${track.id}-${idx}`}
        onClick={() => {
          if (isThisActive) togglePlay();
          else playTrack(track, tracks, 'search');
        }}
        className={`flex items-center justify-between p-2.5 rounded-xl cursor-pointer transition-colors ${
          isThisActive
            ? 'bg-[#18181D] border border-white/25'
            : 'bg-[#131316] border border-white/5 active:bg-[#1A1A20]'
        }`}
      >
        <div className="flex items-center space-x-3 truncate flex-1">
          <div className="relative w-11 h-11 rounded-lg overflow-hidden shrink-0 bg-[#1A1A20] ring-1 ring-white/10">
            <img
              src={upgradeArtwork(track.artwork)}
              alt={track.title}
              className="w-full h-full object-cover"
              onError={e => {
                (e.target as HTMLImageElement).src = '/logo.png';
              }}
            />
            {isThisPlaying && (
              <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                <Pause className="w-4 h-4 fill-white text-white" />
              </div>
            )}
          </div>
          <div className="truncate flex-1">
            <p className={`text-xs font-bold truncate ${isThisActive ? 'text-white font-extrabold' : 'text-white'}`}>
              {track.title}
            </p>
            <p className="text-[11px] text-[#94A3B8] truncate mt-0.5">
              {track.artist}
              {track.album && track.album !== 'Single' ? ` • ${track.album}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-1.5 shrink-0 pl-2">
          <span className="text-[10px] font-mono text-[#777]">
            {Math.floor((track.duration || 0) / 60)}:{((track.duration || 0) % 60).toString().padStart(2, '0')}
          </span>
          <button
            onClick={e => {
              e.stopPropagation();
              openOptionsMenu(track);
            }}
            className="p-1.5 text-[#94A3B8] hover:text-white"
          >
            <MoreVertical className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#0A0A0C] select-none px-4 pt-4 pb-8 touch-scroll space-y-4 animate-page-enter">
      <h1 className="text-2xl font-extrabold bg-gradient-to-r from-white via-slate-200 to-slate-400 bg-clip-text text-transparent tracking-tight">
        Search
      </h1>

      {/* Search Bar */}
      <div className="relative">
        <SearchIcon className="absolute left-3.5 top-3.5 w-5 h-5 text-slate-400" />
        <input
          type="text"
          value={searchQuery}
          onChange={e => setSearchState({ searchQuery: e.target.value })}
          placeholder="Songs, movies, albums, or artists..."
          className="w-full bg-[#131316] text-white font-medium text-sm rounded-xl pl-11 pr-10 py-3 focus:outline-none focus:ring-1 focus:ring-white/25 placeholder-neutral-500 shadow-md border border-white/10"
        />
        {searchQuery && (
          <button
            onClick={() => setSearchState({ searchQuery: '', searchResults: null })}
            className="absolute right-3.5 top-3.5 text-slate-400 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Category Filter Pills when searching */}
      {searchQuery.trim() && (
        <div className="flex items-center space-x-2 overflow-x-auto no-scrollbar pb-1">
          {([
            { id: 'all', label: 'All' },
            { id: 'albums', label: `Movies & Albums (${albums.length})` },
            { id: 'songs', label: `Songs (${tracks.length})` },
            { id: 'artists', label: `Artists (${artists.length})` }
          ] as const).map(tab => (
            <button
              key={tab.id}
              onClick={() => setSearchState({ searchTab: tab.id })}
              className={`px-3 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap transition-all ${
                searchTab === tab.id
                  ? 'bg-gradient-to-b from-white via-slate-100 to-slate-300 text-black shadow'
                  : 'bg-[#131316] text-[#94A3B8] border border-white/10'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {/* Idle State: Recent Searches & Dynamic Trending Suggestions */}
      {!searchQuery.trim() && (
        <div className="space-y-6 pt-1">
          {searchHistory.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white flex items-center space-x-2">
                  <History className="w-4 h-4 text-slate-300" />
                  <span>Recent Searches</span>
                </h2>
                <button onClick={handleClearAllHistory} className="text-xs text-[#94A3B8] hover:text-white">
                  Clear all
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {searchHistory.map((term, idx) => (
                  <div
                    key={`${term}-${idx}`}
                    onClick={() => setSearchState({ searchQuery: term })}
                    className="flex items-center space-x-2 bg-[#131316] active:bg-[#1A1A20] px-3 py-1.5 rounded-full border border-white/10 cursor-pointer"
                  >
                    <SearchIcon className="w-3 h-3 text-[#94A3B8]" />
                    <span className="text-xs text-white font-medium">{term}</span>
                    <button
                      onClick={e => handleRemoveHistoryItem(term, e)}
                      className="text-[#888] hover:text-white p-0.5"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {dynamicTrending.length > 0 && (
            <div className="space-y-2.5">
              <h2 className="text-sm font-bold text-white flex items-center space-x-2">
                <TrendingUp className="w-4 h-4 text-slate-300" />
                <span>Trending Now</span>
              </h2>
              <div className="flex flex-wrap gap-2">
                {dynamicTrending.map(term => (
                  <button
                    key={term}
                    onClick={() => setSearchState({ searchQuery: term })}
                    className="flex items-center space-x-1.5 px-3.5 py-1.5 bg-[#131316] active:bg-[#1A1A20] text-xs font-semibold text-[#94A3B8] active:text-white rounded-full border border-white/10"
                  >
                    <Sparkles className="w-3 h-3 text-slate-300" />
                    <span>{term}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Loading */}
      {isLoading && (
        <div className="py-12 flex items-center justify-center space-x-2 text-xs text-[#94A3B8]">
          <div className="w-4 h-4 border-2 border-slate-300 border-t-transparent rounded-full animate-spin" />
          <span>Searching soundtracks, songs &amp; artists...</span>
        </div>
      )}

      {/* Results */}
      {!isLoading && searchQuery.trim() && searchResults && (
        <div className="space-y-5">
          {(searchTab === 'all' || searchTab === 'albums') && albums.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center space-x-1.5">
                <Disc3 className="w-3.5 h-3.5" />
                <span>Movie Soundtracks &amp; Albums</span>
              </h2>
              <div className="space-y-2">
                {(searchTab === 'all' ? albums.slice(0, 3) : albums).map(renderAlbumCard)}
              </div>
            </section>
          )}

          {(searchTab === 'all' || searchTab === 'artists') && artists.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center space-x-1.5">
                <User className="w-3.5 h-3.5" />
                <span>Artists</span>
              </h2>
              <div className="flex overflow-x-auto space-x-3 no-scrollbar pb-1 touch-scroll">
                {artists.map(art => (
                  <div
                    key={art.id}
                    onClick={() => openArtist(art)}
                    className="w-24 shrink-0 flex flex-col items-center text-center cursor-pointer active:scale-95 transition-transform"
                  >
                    <img
                      src={upgradeArtwork(art.artwork)}
                      alt={art.name}
                      onError={e => {
                        (e.target as HTMLImageElement).src = '/logo.png';
                      }}
                      className="w-20 h-20 rounded-full object-cover border border-white/15 shadow-lg mb-1.5"
                    />
                    <p className="text-[11px] font-bold text-white truncate w-full">{art.name}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {(searchTab === 'all' || searchTab === 'songs') && tracks.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-xs font-bold text-slate-300 uppercase tracking-wider">Songs</h2>
              <div className="space-y-1.5">{tracks.map(renderTrackRow)}</div>
            </section>
          )}

          {tracks.length === 0 && albums.length === 0 && artists.length === 0 && (
            <div className="py-12 text-center space-y-1">
              <p className="text-sm font-bold text-white">No matches found for "{searchQuery}"</p>
              <p className="text-xs text-[#888]">Try another movie, song, or artist name.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
