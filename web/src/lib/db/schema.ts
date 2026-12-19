import Dexie, { type Table } from 'dexie';
import type { TrackDTO } from '../../types/track';

export interface StoredTrack extends TrackDTO {
  updatedAt: number;
}

export interface PlaylistRecord {
  id?: number;
  name: string;
  description?: string;
  tracks: TrackDTO[];
  createdAt: number;
  updatedAt: number;
}

export interface FavoriteRecord {
  trackId: string;
  track: TrackDTO;
  addedAt: number;
}

export interface RecentRecord {
  trackId: string;
  track: TrackDTO;
  playedAt: number;
  playCount: number;
}

export interface PlayEventRecord {
  id?: number;
  trackId: string;
  title: string;
  artist: string;
  artistId: string;
  artwork: string;
  duration: number;
  listenedSec: number;
  playedAt: number;
  year: number;
  scrobbled: boolean;
}

export type OfflineDownloadStatus = 'downloading' | 'partial' | 'complete' | 'error';

export interface OfflineMetaRecord {
  trackId: string;
  track: TrackDTO;
  mime: string;
  totalBytes: number;
  downloadedBytes: number;
  status: OfflineDownloadStatus;
  errorMessage?: string;
  lastAccessedAt: number;
  createdAt: number;
  updatedAt: number;
}

export interface OfflineChunkRecord {
  id: string; // `${trackId}:${offset}`
  trackId: string;
  offset: number;
  data: ArrayBuffer;
}

export interface OfflineBlobRecord {
  trackId: string;
  mime: string;
  size: number;
  blob: Blob;
  createdAt: number;
}

export class RishifyDatabase extends Dexie {
  public tracks!: Table<StoredTrack, string>;
  public playlists!: Table<PlaylistRecord, number>;
  public favorites!: Table<FavoriteRecord, string>;
  public recents!: Table<RecentRecord, string>;
  public playHistory!: Table<PlayEventRecord, number>;
  public offlineMeta!: Table<OfflineMetaRecord, string>;
  public offlineChunks!: Table<OfflineChunkRecord, string>;
  public offlineBlobs!: Table<OfflineBlobRecord, string>;

  constructor() {
    super('rishify-db');
    this.version(1).stores({
      tracks: '&id, title, artist, unavailable, updatedAt',
      playlists: '++id, name, createdAt, updatedAt',
      favorites: '&trackId, addedAt',
      recents: '&trackId, playedAt',
    });
    this.version(2).stores({
      tracks: '&id, title, artist, unavailable, updatedAt',
      playlists: '++id, name, createdAt, updatedAt',
      favorites: '&trackId, addedAt',
      recents: '&trackId, playedAt',
      offlineMeta: '&trackId, status, lastAccessedAt, updatedAt',
      offlineChunks: '&id, trackId, offset',
      offlineBlobs: '&trackId, size, createdAt',
    });
    this.version(3).stores({
      tracks: '&id, title, artist, unavailable, updatedAt',
      playlists: '++id, name, createdAt, updatedAt',
      favorites: '&trackId, addedAt',
      recents: '&trackId, playedAt',
      playHistory: '++id, trackId, artist, playedAt, year, scrobbled',
      offlineMeta: '&trackId, status, lastAccessedAt, updatedAt',
      offlineChunks: '&id, trackId, offset',
      offlineBlobs: '&trackId, size, createdAt',
    });
  }
}

export const db = new RishifyDatabase();
