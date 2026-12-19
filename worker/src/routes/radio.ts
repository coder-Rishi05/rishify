import { Hono } from 'hono';
import { ClientType, Innertube, Parser } from 'youtubei.js/cf-worker';
import { getCachedJson, putCachedJson } from '../lib/cache';
import { AppError } from '../lib/errors';
import type { AppBindings } from '../types';
import {
  normalizeMusicItem,
  normalizePlaylistPanelItem,
  type NormalizedDTO,
  type RawMusicListItem,
  type RawPlaylistPanelVideo,
} from '../yt/normalize';

const RADIO_CACHE_TTL_SEC = 600;
const POOL_TARGET_SIZE = 38;

interface CachedRadioPool {
  seedId: string;
  items: NormalizedDTO[];
}

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('429') || msg.toLowerCase().includes('too many requests');
}

function appendUnique(
  target: NormalizedDTO[],
  seen: Set<string>,
  candidates: Array<NormalizedDTO | null>,
): void {
  for (const item of candidates) {
    if (!item || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    target.push(item);
  }
}

export const radioRoute = new Hono<AppBindings>();

radioRoute.get('/', async (c) => {
  const videoId = (c.req.query('videoId') ?? '').trim();
  const excludeRaw = (c.req.query('exclude') ?? '').trim();
  const limitRaw = Number(c.req.query('limit') ?? '20');
  const limit = Number.isFinite(limitRaw) ? Math.min(50, Math.max(1, Math.floor(limitRaw))) : 20;

  if (!videoId || !/^[a-zA-Z0-9_-]{4,32}$/.test(videoId)) {
    throw new AppError('BAD_REQUEST', 'Valid query parameter "videoId" is required');
  }

  const excludeSet = new Set<string>([videoId]);
  if (excludeRaw) {
    for (const id of excludeRaw.split(',')) {
      const trimmed = id.trim();
      if (trimmed) excludeSet.add(trimmed);
    }
  }

  const cacheKey = `radio:v2:${videoId}`;
  let pool = await getCachedJson<CachedRadioPool>(cacheKey);

  if (!pool) {
    try {
      const yt = await Innertube.create({
        client_type: ClientType.WEB,
        retrieve_player: false,
        generate_session_locally: true,
      });

      const items: NormalizedDTO[] = [];
      const seen = new Set<string>([videoId]);
      let fallbackTitle = '';
      let fallbackArtist = '';

      try {
        const panel = await yt.music.getUpNext(videoId, true);
        const rawContents = (panel.contents ?? []) as unknown as RawPlaylistPanelVideo[];
        appendUnique(
          items,
          seen,
          rawContents.map((entry) => normalizePlaylistPanelItem(entry)),
        );

        // Fetch one continuation page if the initial automix panel is smaller than POOL_TARGET_SIZE
        if (items.length < POOL_TARGET_SIZE && panel.continuation) {
          try {
            const contRes = await yt.actions.execute('/next', {
              continuation: panel.continuation,
              client: 'YTMUSIC',
            });
            const parsed = Parser.parseResponse(contRes.data) as unknown as {
              continuation_contents?: {
                contents?: RawPlaylistPanelVideo[];
              };
            };
            const contContents = parsed.continuation_contents?.contents ?? [];
            appendUnique(
              items,
              seen,
              contContents.map((entry) => normalizePlaylistPanelItem(entry)),
            );
          } catch {
            // Continuation is best-effort
          }
        }

        if (items[0]) {
          fallbackTitle = items[0].title;
          fallbackArtist = items[0].artist;
        }
      } catch (upNextErr) {
        if (isRateLimitError(upNextErr)) throw upNextErr;
      }

      // Secondary fallback: if automix panel is thin/unavailable (e.g. non-Music video ID), seed via track info + YTM search
      if (items.length < 15) {
        try {
          if (!fallbackTitle) {
            const info = await yt.music.getInfo(videoId);
            fallbackTitle = info.basic_info?.title ?? '';
            fallbackArtist = info.basic_info?.author ?? '';
          }
        } catch {
          // ignore info lookup errors
        }

        const query = [fallbackArtist, fallbackTitle].filter(Boolean).join(' ').trim();
        if (query) {
          try {
            const searchRes = (await yt.music.search(query, { type: 'song' })) as unknown as {
              songs?: { contents?: RawMusicListItem[] };
            };
            const songs = searchRes.songs?.contents ?? [];
            appendUnique(
              items,
              seen,
              songs.map((entry) => normalizeMusicItem(entry, 'song')),
            );
          } catch {
            // ignore search fallback error
          }
        }
      }

      if (items.length === 0) {
        throw new AppError('NOT_FOUND', `No radio continuation found for ${videoId}`);
      }

      pool = { seedId: videoId, items: items.slice(0, POOL_TARGET_SIZE) };
      await putCachedJson(cacheKey, pool, RADIO_CACHE_TTL_SEC, c.executionCtx);
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (isRateLimitError(err)) {
        throw new AppError('RATE_LIMITED', 'YouTube radio throttled (429)');
      }
      throw new AppError(
        'UPSTREAM_ERROR',
        err instanceof Error ? err.message : 'Radio resolution failed',
      );
    }
  }

  const filtered = pool.items.filter((item) => !excludeSet.has(item.id));
  return c.json({
    seedId: videoId,
    items: filtered.slice(0, limit),
  });
});
