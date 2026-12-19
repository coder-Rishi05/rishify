import { Hono } from 'hono';
import { getCachedJson, putCachedJson } from '../lib/cache';
import { AppError } from '../lib/errors';
import type { AppBindings } from '../types';

const LRCLIB_BASE = 'https://lrclib.net/api';
const LYRICS_USER_AGENT = 'Rishify/1.0 (personal zero-ad music player)';
const LYRICS_HIT_TTL_SEC = 86_400; // 24h
const LYRICS_MISS_TTL_SEC = 1_800; // 30m

interface LrclibTrackRecord {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

export interface SyncedLine {
  time: number;
  text: string;
}

export interface LyricsResponseBody {
  found: boolean;
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  syncedLyrics: string | null;
  plainLyrics: string | null;
  synced: SyncedLine[];
  source: 'lrclib';
}

function cleanMetadataTitle(raw: string): string {
  return raw
    .replace(/\s*\((official\s*(music\s*)?video|official\s*audio|lyric\s*video|lyrics?|audio|visualizer|hd|4k|hq|remastered[^)]*|feat\.?[^)]*|ft\.?[^)]*)\)/gi, '')
    .replace(/\s*\[(official\s*(music\s*)?video|official\s*audio|lyric\s*video|lyrics?|audio|visualizer|hd|4k|hq|remastered[^\]]*|feat\.?[^\]]*|ft\.?[^\]]*)\]/gi, '')
    .replace(/\s+-\s*(official\s*(music\s*)?video|audio|lyrics?)$/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanArtistName(raw: string): string {
  return raw
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/,\s*.*$/, '')
    .replace(/\s+(feat\.?|ft\.?|&|x)\s+.*$/i, '')
    .trim();
}

function parseLrcLines(lrc: string | null | undefined): SyncedLine[] {
  if (!lrc) return [];
  const entries: SyncedLine[] = [];
  const timeTagRegex = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

  for (const rawLine of lrc.split(/\r?\n/)) {
    const tags: number[] = [];
    let match: RegExpExecArray | null;
    timeTagRegex.lastIndex = 0;
    while ((match = timeTagRegex.exec(rawLine)) !== null) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracRaw = match[3] ?? '0';
      const frac = Number(fracRaw) / Math.pow(10, fracRaw.length);
      if (Number.isFinite(mins) && Number.isFinite(secs) && Number.isFinite(frac)) {
        tags.push(mins * 60 + secs + frac);
      }
    }
    if (tags.length === 0) continue;

    const text = rawLine.replace(timeTagRegex, '').trim();
    for (const time of tags) {
      entries.push({ time, text });
    }
  }

  entries.sort((a, b) => a.time - b.time);
  return entries;
}

async function fetchLrclibJson<T>(url: URL): Promise<T | null> {
  const res = await fetch(url.toString(), {
    headers: {
      'User-Agent': LYRICS_USER_AGENT,
      Accept: 'application/json',
    },
  });
  if (res.status === 404) return null;
  if (res.status === 429) {
    throw new AppError('RATE_LIMITED', 'LRCLIB rate limit exceeded (429)');
  }
  if (!res.ok) return null;
  return (await res.json()) as T;
}

async function queryLrclibGet(
  trackName: string,
  artistName: string,
  albumName?: string,
  duration?: number,
): Promise<LrclibTrackRecord | null> {
  const url = new URL(`${LRCLIB_BASE}/get`);
  url.searchParams.set('track_name', trackName);
  url.searchParams.set('artist_name', artistName);
  if (albumName) url.searchParams.set('album_name', albumName);
  if (duration && duration > 0) url.searchParams.set('duration', String(Math.round(duration)));
  return fetchLrclibJson<LrclibTrackRecord>(url);
}

async function queryLrclibSearch(
  trackName: string,
  artistName: string,
  duration?: number,
): Promise<LrclibTrackRecord | null> {
  const url = new URL(`${LRCLIB_BASE}/search`);
  url.searchParams.set('track_name', trackName);
  if (artistName) url.searchParams.set('artist_name', artistName);
  const candidates = await fetchLrclibJson<LrclibTrackRecord[]>(url);
  if (!Array.isArray(candidates) || candidates.length === 0) {
    // Broaden once to combined query `q` if structured search yielded nothing
    const broadUrl = new URL(`${LRCLIB_BASE}/search`);
    broadUrl.searchParams.set('q', `${artistName} ${trackName}`.trim());
    const broad = await fetchLrclibJson<LrclibTrackRecord[]>(broadUrl);
    if (!Array.isArray(broad) || broad.length === 0) return null;
    return pickBestCandidate(broad, duration);
  }
  return pickBestCandidate(candidates, duration);
}

function pickBestCandidate(
  candidates: LrclibTrackRecord[],
  duration?: number,
): LrclibTrackRecord | null {
  const scored = candidates
    .filter((c) => Boolean(c.syncedLyrics || c.plainLyrics || c.instrumental))
    .map((c) => {
      let score = 0;
      if (c.syncedLyrics) score += 100;
      else if (c.plainLyrics) score += 40;
      if (duration && duration > 0 && typeof c.duration === 'number' && c.duration > 0) {
        const diff = Math.abs(c.duration - duration);
        score -= Math.min(50, diff * 1.5);
      }
      return { c, score };
    })
    .sort((a, b) => b.score - a.score);

  return scored[0]?.c ?? candidates[0] ?? null;
}

export const lyricsRoute = new Hono<AppBindings>();

lyricsRoute.get('/', async (c) => {
  const rawTitle = (c.req.query('title') ?? '').trim();
  const rawArtist = (c.req.query('artist') ?? '').trim();
  const rawAlbum = (c.req.query('album') ?? '').trim() || undefined;
  const durationRaw = Number(c.req.query('duration') ?? '0');
  const duration = Number.isFinite(durationRaw) && durationRaw > 0 ? durationRaw : undefined;

  if (!rawTitle) {
    throw new AppError('BAD_REQUEST', 'Query parameter "title" is required');
  }

  const cleanTitle = cleanMetadataTitle(rawTitle) || rawTitle;
  const cleanArtist = cleanArtistName(rawArtist) || rawArtist;
  const cacheKey = `lyrics:v1:${cleanTitle.toLowerCase()}:${cleanArtist.toLowerCase()}:${duration ? Math.round(duration) : 0}`;

  const cached = await getCachedJson<LyricsResponseBody>(cacheKey);
  if (cached) {
    return c.json(cached);
  }

  try {
    let hit: LrclibTrackRecord | null = null;

    if (cleanArtist) {
      hit = await queryLrclibGet(rawTitle, rawArtist, rawAlbum, duration);
      if (!hit || (!hit.syncedLyrics && !hit.plainLyrics && !hit.instrumental)) {
        if (cleanTitle !== rawTitle || cleanArtist !== rawArtist) {
          hit = await queryLrclibGet(cleanTitle, cleanArtist, rawAlbum, duration);
        }
      }
    }

    if (!hit || (!hit.syncedLyrics && !hit.plainLyrics && !hit.instrumental)) {
      hit = await queryLrclibSearch(cleanTitle, cleanArtist, duration);
    }

    const syncedLyrics = hit?.syncedLyrics ?? null;
    const plainLyrics = hit?.plainLyrics ?? null;
    const found = Boolean(hit && (syncedLyrics || plainLyrics || hit.instrumental));

    const body: LyricsResponseBody = {
      found,
      id: hit?.id,
      trackName: hit?.trackName ?? cleanTitle,
      artistName: hit?.artistName ?? cleanArtist,
      albumName: hit?.albumName,
      duration: hit?.duration,
      instrumental: Boolean(hit?.instrumental),
      syncedLyrics,
      plainLyrics,
      synced: parseLrcLines(syncedLyrics),
      source: 'lrclib',
    };

    await putCachedJson(
      cacheKey,
      body,
      found ? LYRICS_HIT_TTL_SEC : LYRICS_MISS_TTL_SEC,
      c.executionCtx,
    );

    return c.json(body);
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(
      'UPSTREAM_ERROR',
      err instanceof Error ? err.message : 'Lyrics fetch failed',
    );
  }
});
