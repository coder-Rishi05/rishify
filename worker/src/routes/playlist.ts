import { Hono } from 'hono';
import { ClientType, Innertube } from 'youtubei.js/cf-worker';
import { getCachedJson, putCachedJson } from '../lib/cache';
import { AppError } from '../lib/errors';
import type { AppBindings } from '../types';
import {
  normalizeMusicItem,
  type NormalizedDTO,
  type RawMusicListItem,
} from '../yt/normalize';

const PLAYLIST_CACHE_TTL_SEC = 300;
const MAX_CONTINUATION_PAGES = 4;
const MAX_TRACKS = 500;

export interface PlaylistImportDTO {
  id: string;
  sourceUrl: string;
  title: string;
  description?: string;
  author?: string;
  artwork?: string;
  trackCount: number;
  tracks: NormalizedDTO[];
  truncated: boolean;
}

interface RawPlaylistThumbnail {
  url?: string;
  width?: number;
  height?: number;
}

interface RawTextLike {
  text?: string;
  toString?: () => string;
}

interface RawStandardPlaylistVideo {
  id?: string;
  video_id?: string;
  type?: string;
  title?: RawTextLike | string;
  author?: {
    id?: string;
    name?: string;
  } | string;
  duration?: {
    text?: string;
    seconds?: number;
  };
  thumbnails?: RawPlaylistThumbnail[];
  endpoint?: {
    payload?: {
      videoId?: string;
    };
  };
}

function textOf(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (value == null) return '';
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    if (typeof rec.text === 'string' && rec.text.trim()) return rec.text.trim();
    if (typeof rec.toString === 'function') {
      const s = value.toString().trim();
      if (s && s !== '[object Object]') return s;
    }
  }
  return '';
}

function pickBestThumb(thumbs: unknown): string {
  if (!Array.isArray(thumbs)) return '';
  const valid = (thumbs as RawPlaylistThumbnail[])
    .filter((t) => typeof t?.url === 'string' && t.url.length > 0)
    .sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
  return valid[0]?.url ?? '';
}

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('429') || msg.toLowerCase().includes('too many requests');
}

/**
 * Extract a YouTube / YouTube Music playlist ID from a pasted URL or raw ID.
 * Handles:
 * - https://www.youtube.com/playlist?list=PL...
 * - https://music.youtube.com/playlist?list=PL...
 * - https://www.youtube.com/watch?v=...&list=PL...
 * - Raw IDs like PL..., OLAK5uy_..., FL..., UU..., LL..., RD...
 */
export function extractPlaylistId(rawInput: string): string | null {
  const input = rawInput.trim();
  if (!input) return null;

  // Try URL parsing first
  try {
    const withProtocol = /^https?:\/\//i.test(input) ? input : `https://${input}`;
    const url = new URL(withProtocol);
    const listParam = url.searchParams.get('list')?.trim();
    if (listParam && /^[a-zA-Z0-9_-]{2,128}$/.test(listParam)) {
      return listParam;
    }
  } catch {
    // Not a URL — fall through to raw ID check
  }

  // Raw playlist ID (strip optional VL prefix if user copied browseId)
  const cleaned = input.replace(/^VL(?=(?:PL|OLAK5uy_|RD|FL|UU|LL|LM))/, '');
  if (/^[a-zA-Z0-9_-]{10,128}$/.test(cleaned) && !cleaned.includes(' ')) {
    return cleaned;
  }

  return null;
}

function normalizeStandardPlaylistVideo(raw: RawStandardPlaylistVideo): NormalizedDTO | null {
  if (!raw || raw.type === 'ContinuationItem') return null;

  const id = raw.id || raw.video_id || raw.endpoint?.payload?.videoId || '';
  if (!id || !/^[a-zA-Z0-9_-]{6,32}$/.test(id)) return null;

  const title = textOf(raw.title);
  if (!title || title === '[Deleted video]' || title === '[Private video]') return null;

  let artist = 'YouTube';
  let artistId = '';
  if (typeof raw.author === 'string' && raw.author.trim()) {
    artist = raw.author.trim();
  } else if (raw.author && typeof raw.author === 'object') {
    if (raw.author.name?.trim()) artist = raw.author.name.trim();
    if (raw.author.id?.trim()) artistId = raw.author.id.trim();
  }

  const artwork =
    pickBestThumb(raw.thumbnails) ||
    `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`;

  const duration =
    typeof raw.duration?.seconds === 'number' && raw.duration.seconds > 0
      ? raw.duration.seconds
      : 0;

  return {
    id,
    title,
    artist,
    artistId,
    artwork,
    duration,
    kind: 'video',
    explicit: false,
  };
}

function extractMusicHeaderMeta(header: unknown): {
  title: string;
  description?: string;
  author?: string;
  artwork?: string;
} {
  if (!header || typeof header !== 'object') {
    return { title: '' };
  }
  const h = header as Record<string, unknown>;
  // MusicEditablePlaylistDetailHeader wraps header in `.header`
  const inner =
    h.header && typeof h.header === 'object' ? (h.header as Record<string, unknown>) : h;

  const title = textOf(inner.title);
  const description = textOf(inner.description) || undefined;

  let author: string | undefined;
  const rawAuthor = inner.author as Record<string, unknown> | undefined;
  if (rawAuthor && typeof rawAuthor.name === 'string' && rawAuthor.name.trim()) {
    author = rawAuthor.name.trim();
  } else {
    const subtitle = textOf(inner.subtitle);
    if (subtitle) {
      const parts = subtitle
        .split('•')
        .map((s) => s.trim())
        .filter((s) => s && !/^(Playlist|Album|Single|EP|\d{4})$/i.test(s));
      if (parts[0]) author = parts[0];
    }
  }

  let artwork = '';
  const thumbObj = inner.thumbnail as
    | { contents?: RawPlaylistThumbnail[]; thumbnails?: RawPlaylistThumbnail[] }
    | RawPlaylistThumbnail[]
    | undefined;
  if (Array.isArray(thumbObj)) {
    artwork = pickBestThumb(thumbObj);
  } else if (thumbObj && typeof thumbObj === 'object') {
    artwork = pickBestThumb(thumbObj.contents ?? thumbObj.thumbnails);
  }

  return {
    title,
    description,
    author,
    artwork: artwork || undefined,
  };
}

async function fetchViaMusic(
  yt: Innertube,
  playlistId: string,
): Promise<PlaylistImportDTO | null> {
  let page = await yt.music.getPlaylist(playlistId);
  const meta = extractMusicHeaderMeta(page.header);

  const tracks: NormalizedDTO[] = [];
  const seen = new Set<string>();
  let truncated = false;

  const collect = (items: unknown[]) => {
    for (const entry of items) {
      if (tracks.length >= MAX_TRACKS) {
        truncated = true;
        break;
      }
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Record<string, unknown>;
      if (rec.type === 'ContinuationItem') continue;

      const normalized = normalizeMusicItem(entry as RawMusicListItem, 'song');
      if (!normalized || !normalized.id || seen.has(normalized.id)) continue;
      // Filter out deleted/private placeholders without playable video IDs
      if (normalized.title === '[Deleted video]' || normalized.title === '[Private video]') {
        continue;
      }
      seen.add(normalized.id);
      tracks.push(normalized);
    }
  };

  collect((page.items ?? []) as unknown[]);

  let pagesFetched = 0;
  while (page.has_continuation && pagesFetched < MAX_CONTINUATION_PAGES && tracks.length < MAX_TRACKS) {
    try {
      page = await page.getContinuation();
      pagesFetched += 1;
      collect((page.items ?? []) as unknown[]);
    } catch {
      break;
    }
  }

  if (page.has_continuation && tracks.length >= MAX_TRACKS) {
    truncated = true;
  }

  if (tracks.length === 0) return null;

  return {
    id: playlistId,
    sourceUrl: `https://music.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`,
    title: meta.title || 'YouTube Music Playlist',
    description: meta.description,
    author: meta.author,
    artwork: meta.artwork || tracks[0]?.artwork || undefined,
    trackCount: tracks.length,
    tracks,
    truncated,
  };
}

async function fetchViaYouTube(
  yt: Innertube,
  playlistId: string,
): Promise<PlaylistImportDTO | null> {
  let page = await yt.getPlaylist(playlistId);
  const info = page.info as unknown as {
    title?: string;
    description?: string;
    author?: { name?: string };
    thumbnails?: RawPlaylistThumbnail[];
  };

  const tracks: NormalizedDTO[] = [];
  const seen = new Set<string>();
  let truncated = false;

  const collect = (items: unknown[]) => {
    for (const entry of items) {
      if (tracks.length >= MAX_TRACKS) {
        truncated = true;
        break;
      }
      const normalized = normalizeStandardPlaylistVideo(entry as RawStandardPlaylistVideo);
      if (!normalized || seen.has(normalized.id)) continue;
      seen.add(normalized.id);
      tracks.push(normalized);
    }
  };

  collect((page.items ?? []) as unknown[]);

  let pagesFetched = 0;
  while (page.has_continuation && pagesFetched < MAX_CONTINUATION_PAGES && tracks.length < MAX_TRACKS) {
    try {
      page = await page.getContinuation();
      pagesFetched += 1;
      collect((page.items ?? []) as unknown[]);
    } catch {
      break;
    }
  }

  if (page.has_continuation && tracks.length >= MAX_TRACKS) {
    truncated = true;
  }

  if (tracks.length === 0) return null;

  return {
    id: playlistId,
    sourceUrl: `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`,
    title: info?.title?.trim() || 'YouTube Playlist',
    description: info?.description?.trim() || undefined,
    author: info?.author?.name?.trim() || undefined,
    artwork: pickBestThumb(info?.thumbnails) || tracks[0]?.artwork || undefined,
    trackCount: tracks.length,
    tracks,
    truncated,
  };
}

export const playlistRoute = new Hono<AppBindings>();

playlistRoute.get('/', async (c) => {
  const rawInput = (c.req.query('url') ?? c.req.query('list') ?? c.req.query('id') ?? '').trim();
  const playlistId = extractPlaylistId(rawInput);

  if (!playlistId) {
    throw new AppError(
      'BAD_REQUEST',
      'Please paste a valid YouTube or YouTube Music playlist link (or playlist ID).',
    );
  }

  const cacheKey = `playlist:v1:${playlistId}`;
  const cached = await getCachedJson<PlaylistImportDTO>(cacheKey);
  if (cached) {
    return c.json(cached);
  }

  try {
    const yt = await Innertube.create({
      client_type: ClientType.WEB,
      retrieve_player: false,
      generate_session_locally: true,
    });

    let result: PlaylistImportDTO | null = null;

    // Prefer YTMusic first for richer artist/album/duration metadata
    try {
      result = await fetchViaMusic(yt, playlistId);
    } catch (musicErr) {
      if (isRateLimitError(musicErr)) throw musicErr;
    }

    // Fallback to standard YouTube playlist parser (works for general YT playlists)
    if (!result) {
      try {
        result = await fetchViaYouTube(yt, playlistId);
      } catch (ytErr) {
        if (isRateLimitError(ytErr)) throw ytErr;
      }
    }

    if (!result) {
      throw new AppError(
        'NOT_FOUND',
        'Could not load tracks from this playlist. Make sure the playlist is Public or Unlisted (not Private).',
      );
    }

    await putCachedJson(cacheKey, result, PLAYLIST_CACHE_TTL_SEC, c.executionCtx);
    return c.json(result);
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (isRateLimitError(err)) {
      throw new AppError('RATE_LIMITED', 'YouTube throttled playlist requests (429). Try again shortly.');
    }
    throw new AppError(
      'UPSTREAM_ERROR',
      err instanceof Error ? err.message : 'Failed to fetch YouTube playlist',
    );
  }
});
