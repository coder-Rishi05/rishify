import { Hono } from 'hono';
import { ClientType, Innertube, Parser } from 'youtubei.js/cf-worker';
import { getCachedJson, putCachedJson } from '../lib/cache';
import { AppError } from '../lib/errors';
import type { AppBindings } from '../types';
import {
  normalizeMusicItem,
  type NormalizedDTO,
  type RawMusicListItem,
  type SearchItemKind,
} from '../yt/normalize';

const ALLOWED_TYPES = new Set<SearchItemKind>(['song', 'video', 'album', 'artist', 'playlist']);
const SEARCH_CACHE_TTL_SEC = 600;

interface SearchResponseBody {
  items: NormalizedDTO[];
  cursor?: string;
}

interface ShelfLike {
  type?: string;
  continuation?: string;
  contents?: RawMusicListItem[];
}

interface SearchResultLike {
  songs?: ShelfLike;
  videos?: ShelfLike;
  albums?: ShelfLike;
  artists?: ShelfLike;
  playlists?: ShelfLike;
  contents?: ShelfLike[] | { firstOfType?: (ctor: unknown) => ShelfLike | undefined };
}

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('429') || msg.toLowerCase().includes('too many requests');
}

function pickShelf(res: SearchResultLike, type: SearchItemKind): ShelfLike | undefined {
  switch (type) {
    case 'song':
      if (res.songs) return res.songs;
      break;
    case 'video':
      if (res.videos) return res.videos;
      break;
    case 'album':
      if (res.albums) return res.albums;
      break;
    case 'artist':
      if (res.artists) return res.artists;
      break;
    case 'playlist':
      if (res.playlists) return res.playlists;
      break;
  }

  if (Array.isArray(res.contents)) {
    return res.contents.find((c) => c?.type === 'MusicShelf' || c?.type === 'MusicShelfContinuation');
  }
  return undefined;
}

export const searchRoute = new Hono<AppBindings>();

searchRoute.get('/', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  const rawType = (c.req.query('type') ?? 'song').trim() as SearchItemKind;
  const cursor = (c.req.query('cursor') ?? '').trim() || undefined;
  const limitRaw = Number(c.req.query('limit') ?? '20');
  const limit = Number.isFinite(limitRaw) ? Math.min(100, Math.max(1, Math.floor(limitRaw))) : 20;

  if (!ALLOWED_TYPES.has(rawType)) {
    throw new AppError('BAD_REQUEST', 'type must be one of song, video, album, artist, playlist');
  }

  if (!q && !cursor) {
    throw new AppError('BAD_REQUEST', 'Query parameter "q" is required');
  }

  const cacheKey = `search:v1:${rawType}:${q.toLowerCase()}:${limit}:${cursor ?? ''}`;
  const cached = await getCachedJson<SearchResponseBody>(cacheKey);
  if (cached) {
    return c.json(cached);
  }

  try {
    const yt = await Innertube.create({
      client_type: ClientType.WEB,
      retrieve_player: false,
      generate_session_locally: true,
    });

    let shelf: ShelfLike | undefined;

    if (cursor) {
      const contRes = await yt.actions.execute('/search', {
        continuation: cursor,
        client: 'YTMUSIC',
      });
      const parsed = Parser.parseResponse(contRes.data) as unknown as {
        continuation_contents?: ShelfLike;
      };
      shelf = parsed.continuation_contents;
    } else {
      const searchRes = (await yt.music.search(q, {
        type: rawType,
      })) as unknown as SearchResultLike;
      shelf = pickShelf(searchRes, rawType);
    }

    const rawItems = shelf?.contents ?? [];
    const items: NormalizedDTO[] = [];
    for (const rawItem of rawItems) {
      const normalized = normalizeMusicItem(rawItem, rawType);
      if (normalized) {
        items.push(normalized);
      }
      if (items.length >= limit) break;
    }

    const payload: SearchResponseBody = {
      items,
      ...(shelf?.continuation ? { cursor: shelf.continuation } : {}),
    };

    if (items.length > 0) {
      await putCachedJson(cacheKey, payload, SEARCH_CACHE_TTL_SEC, c.executionCtx);
    }

    return c.json(payload);
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (isRateLimitError(err)) {
      throw new AppError('RATE_LIMITED', 'YouTube Music search throttled (429)');
    }
    throw new AppError(
      'UPSTREAM_ERROR',
      err instanceof Error ? err.message : 'Search failed',
    );
  }
});
