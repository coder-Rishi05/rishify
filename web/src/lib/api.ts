import type { TrackDTO, TrackKind } from '../types/track';

const PASSPHRASE_KEY = 'rishify_passphrase';

export interface HealthResponse {
  ok: boolean;
  canaryAge: number | null;
  canaryOk?: boolean | null;
  staleClients?: string[];
  kvBound?: boolean;
  clients: Record<string, unknown>;
  oauthEnabled: boolean;
}

export interface AuthVerifyResponse {
  ok: boolean;
  oauthEnabled: boolean;
}

export interface ResolveResponse {
  streamUrl: string;
  mime: string;
  bitrate: number;
  expiresAt: number;
  itag: number;
  duration?: number;
  client?: string;
}

export interface SearchResponse {
  items: TrackDTO[];
  cursor?: string;
}

export interface SuggestResponse {
  items: string[];
}

export interface RadioResponse {
  seedId: string;
  items: TrackDTO[];
}

export interface SyncedLyricLine {
  time: number;
  text: string;
}

export interface LyricsResponse {
  found: boolean;
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  syncedLyrics: string | null;
  plainLyrics: string | null;
  synced: SyncedLyricLine[];
  source: 'lrclib';
}

export interface SponsorBlockSegment {
  uuid: string;
  category: string;
  actionType: string;
  segment: [number, number];
  videoDuration?: number;
}

export interface SponsorBlockResponse {
  videoId: string;
  segments: SponsorBlockSegment[];
}

export interface PlaylistImportResponse {
  id: string;
  sourceUrl: string;
  title: string;
  description?: string;
  author?: string;
  artwork?: string;
  trackCount: number;
  tracks: TrackDTO[];
  truncated: boolean;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export function getStoredPassphrase(): string | null {
  return localStorage.getItem(PASSPHRASE_KEY);
}

export function setStoredPassphrase(passphrase: string): void {
  localStorage.setItem(PASSPHRASE_KEY, passphrase.trim());
}

export function clearStoredPassphrase(): void {
  localStorage.removeItem(PASSPHRASE_KEY);
}

async function request<T>(path: string, init: RequestInit = {}, includeAuth = true): Promise<T> {
  const headers = new Headers(init.headers);
  if (includeAuth) {
    const token = getStoredPassphrase();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  const res = await fetch(path, { ...init, headers });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let code: string | undefined;
    try {
      const data = (await res.json()) as { error?: string; code?: string };
      if (data.error) message = data.error;
      code = data.code;
    } catch {
      // ignore non-JSON error bodies
    }
    throw new ApiError(res.status, message, code);
  }
  return (await res.json()) as T;
}

export const api = {
  checkHealth: () => request<HealthResponse>('/api/health', {}, false),
  verifyAuth: () => request<AuthVerifyResponse>('/api/auth/verify', {}, true),
  resolveStream: (
    videoId: string,
    mode: 'audio' | 'video' = 'audio',
    options?: { fresh?: boolean; excludeClients?: string[]; preferMuxed?: boolean },
  ) =>
    request<ResolveResponse>(
      '/api/resolve',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoId,
          mode,
          fresh: options?.fresh,
          excludeClients: options?.excludeClients,
          preferMuxed: options?.preferMuxed,
        }),
      },
      true,
    ),
  search: (
    params: { q: string; type?: TrackKind; limit?: number; cursor?: string },
    signal?: AbortSignal,
  ) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.type) qs.set('type', params.type);
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.cursor) qs.set('cursor', params.cursor);
    return request<SearchResponse>(`/api/search?${qs.toString()}`, { signal }, true);
  },
  suggest: (q: string, signal?: AbortSignal) => {
    const qs = new URLSearchParams({ q });
    return request<SuggestResponse>(`/api/suggest?${qs.toString()}`, { signal }, true);
  },
  radio: (
    videoId: string,
    options?: { exclude?: string[]; limit?: number },
    signal?: AbortSignal,
  ) => {
    const qs = new URLSearchParams({ videoId });
    if (options?.exclude && options.exclude.length > 0) {
      qs.set('exclude', options.exclude.join(','));
    }
    if (options?.limit) {
      qs.set('limit', String(options.limit));
    }
    return request<RadioResponse>(`/api/radio?${qs.toString()}`, { signal }, true);
  },
  lyrics: (
    params: { title: string; artist: string; album?: string; duration?: number },
    signal?: AbortSignal,
  ) => {
    const qs = new URLSearchParams({ title: params.title });
    if (params.artist) qs.set('artist', params.artist);
    if (params.album) qs.set('album', params.album);
    if (params.duration && params.duration > 0) qs.set('duration', String(Math.round(params.duration)));
    return request<LyricsResponse>(`/api/lyrics?${qs.toString()}`, { signal }, true);
  },
  sponsorBlock: (videoId: string, signal?: AbortSignal) => {
    const qs = new URLSearchParams({ videoId });
    return request<SponsorBlockResponse>(`/api/sponsorblock?${qs.toString()}`, { signal }, true);
  },
  importPlaylist: (urlOrId: string, signal?: AbortSignal) => {
    const qs = new URLSearchParams({ url: urlOrId });
    return request<PlaylistImportResponse>(`/api/playlist?${qs.toString()}`, { signal }, true);
  },
};
