export interface Track {
  id: string;
  saavnId?: string;
  videoId?: string;
  title: string;
  artist: string;
  composer?: string;
  album: string;
  albumId?: string;
  artwork: string;
  duration: number; // in seconds
  audioUrl?: string;
  directStreamUrl?: string;
  quality?: string;
  language?: string;
  genre?: string;
  releaseYear?: number;
  isPreview?: boolean;
  playedAt?: string;
}

export interface Album {
  id: string;
  saavnAlbumId?: string;
  title: string;
  artist: string;
  composer?: string;
  artwork: string;
  releaseYear?: number;
  releaseDate?: string;
  language?: string;
  totalTracks?: number;
  tracks?: Track[];
  permaUrl?: string;
}

export interface Artist {
  id: string;
  saavnArtistId?: string;
  name: string;
  artwork: string;
  role?: string;
  dominantLanguage?: string;
  topTracks?: Track[];
  topAlbums?: Album[];
}

export interface Playlist {
  id: string;
  userId?: string;
  title: string;
  description: string;
  coverUrl: string;
  trackCount?: number;
  tracks?: Track[];
  source?: string;
  sourceUrl?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface SearchAllResult {
  query: string;
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
}

export interface SyncedLyrics {
  trackId: string;
  title: string;
  artist: string;
  lines: { time: number; text: string }[];
  isSynced: boolean;
}
