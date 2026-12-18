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

export class RishifyDatabase extends Dexie {
  public tracks!: Table<StoredTrack, string>;
  public playlists!: Table<PlaylistRecord, number>;
  public favorites!: Table<FavoriteRecord, string>;
  public recents!: Table<RecentRecord, string>;

  constructor() {
    super('rishify-db');
    this.version(1).stores({
      tracks: '&id, title, artist, unavailable, updatedAt',
      playlists: '++id, name, createdAt, updatedAt',
      favorites: '&trackId, addedAt',
      recents: '&trackId, playedAt',
    });
  }
}

export const db = new RishifyDatabase();
