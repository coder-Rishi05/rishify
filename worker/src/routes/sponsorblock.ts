import { Hono } from 'hono';
import { getCachedJson, putCachedJson } from '../lib/cache';
import { AppError } from '../lib/errors';
import type { AppBindings } from '../types';

const SPONSORBLOCK_API = 'https://sponsor.ajay.app/api/skipSegments';
const SB_CACHE_TTL_SEC = 1_800; // 30 minutes
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{6,20}$/;

const DEFAULT_CATEGORIES = [
  'sponsor',
  'intro',
  'outro',
  'selfpromo',
  'interaction',
  'music_offtopic',
  'preview',
  'filler',
] as const;

export interface SponsorBlockSegment {
  uuid: string;
  category: string;
  actionType: string;
  segment: [number, number];
  videoDuration?: number;
}

interface RawSbSegment {
  UUID?: string;
  category?: string;
  actionType?: string;
  segment?: unknown;
  videoDuration?: number;
}

export interface SponsorBlockResponseBody {
  videoId: string;
  segments: SponsorBlockSegment[];
}

export const sponsorBlockRoute = new Hono<AppBindings>();

sponsorBlockRoute.get('/', async (c) => {
  const videoId = (c.req.query('videoId') ?? '').trim();
  if (!VIDEO_ID_RE.test(videoId)) {
    throw new AppError('BAD_REQUEST', 'Valid query parameter "videoId" is required');
  }

  const rawCategories = (c.req.query('categories') ?? '').trim();
  const categories = rawCategories
    ? rawCategories
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [...DEFAULT_CATEGORIES];

  const cacheKey = `sb:v1:${videoId}:${categories.sort().join(',')}`;
  const cached = await getCachedJson<SponsorBlockResponseBody>(cacheKey);
  if (cached) {
    return c.json(cached);
  }

  const url = new URL(SPONSORBLOCK_API);
  url.searchParams.set('videoID', videoId);
  url.searchParams.set('categories', JSON.stringify(categories));

  try {
    const res = await fetch(url.toString(), {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Rishify/1.0 (personal music/video deck)',
      },
    });

    if (res.status === 404) {
      const empty: SponsorBlockResponseBody = { videoId, segments: [] };
      await putCachedJson(cacheKey, empty, SB_CACHE_TTL_SEC, c.executionCtx);
      return c.json(empty);
    }

    if (res.status === 429) {
      throw new AppError('RATE_LIMITED', 'SponsorBlock rate limited (429)');
    }

    if (!res.ok) {
      return c.json({ videoId, segments: [] } satisfies SponsorBlockResponseBody);
    }

    const raw = (await res.json()) as RawSbSegment[];
    const segments: SponsorBlockSegment[] = Array.isArray(raw)
      ? raw
          .filter(
            (s): s is RawSbSegment & { segment: [number, number] } =>
              Array.isArray(s.segment) &&
              s.segment.length === 2 &&
              typeof s.segment[0] === 'number' &&
              typeof s.segment[1] === 'number' &&
              s.segment[1] > s.segment[0],
          )
          .map((s, idx) => ({
            uuid: typeof s.UUID === 'string' && s.UUID ? s.UUID : `${videoId}-${idx}`,
            category: typeof s.category === 'string' ? s.category : 'sponsor',
            actionType: typeof s.actionType === 'string' ? s.actionType : 'skip',
            segment: [s.segment[0], s.segment[1]] as [number, number],
            videoDuration: typeof s.videoDuration === 'number' ? s.videoDuration : undefined,
          }))
          .sort((a, b) => a.segment[0] - b.segment[0])
      : [];

    const payload: SponsorBlockResponseBody = { videoId, segments };
    await putCachedJson(cacheKey, payload, SB_CACHE_TTL_SEC, c.executionCtx);
    return c.json(payload);
  } catch (err) {
    if (err instanceof AppError) throw err;
    // Degrade gracefully when SponsorBlock is unreachable
    return c.json({ videoId, segments: [] } satisfies SponsorBlockResponseBody);
  }
});
