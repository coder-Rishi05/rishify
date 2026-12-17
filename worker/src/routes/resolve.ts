import { Hono } from 'hono';
import { getCachedJson, putCachedJson } from '../lib/cache';
import { AppError } from '../lib/errors';
import { signStreamToken } from '../lib/sign';
import type { AppBindings } from '../types';
import {
  createInnertubeClient,
  getClientRotation,
  recordClientAttempt,
  type ClientKey,
} from '../yt/clients';
import { decipherFormatUrl } from '../yt/decode';
import { cleanMimeType, selectFormat, type MinimalFormat, type ResolveMode } from '../yt/formats';

interface ResolveBody {
  videoId?: unknown;
  mode?: unknown;
  fresh?: unknown;
  excludeClients?: unknown;
}

interface CachedResolvedStream {
  upstreamUrl: string;
  mime: string;
  bitrate: number;
  itag: number;
  duration?: number;
  ua: string;
  len?: number;
  upstreamExpiresAt: number;
  client: ClientKey;
}

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{6,20}$/;

function extractUpstreamExpiryMs(urlStr: string): number {
  try {
    const u = new URL(urlStr);
    const expSec = Number(u.searchParams.get('expire'));
    if (Number.isFinite(expSec) && expSec > 0) {
      return expSec * 1000;
    }
  } catch {
    // ignore malformed URL parsing
  }
  return Date.now() + 3600_000;
}

function extractContentLength(fmt: MinimalFormat, urlStr: string): number | undefined {
  if (typeof fmt.content_length === 'number' && fmt.content_length > 0) {
    return fmt.content_length;
  }
  try {
    const u = new URL(urlStr);
    const clen = Number(u.searchParams.get('clen'));
    if (Number.isFinite(clen) && clen > 0) {
      return clen;
    }
  } catch {
    // ignore
  }
  return undefined;
}

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('429') || msg.toLowerCase().includes('too many requests');
}

export const resolveRoute = new Hono<AppBindings>();

resolveRoute.post('/', async (c) => {
  let body: ResolveBody;
  try {
    body = (await c.req.json()) as ResolveBody;
  } catch {
    throw new AppError('BAD_REQUEST', 'Invalid JSON body');
  }

  const videoId = typeof body.videoId === 'string' ? body.videoId.trim() : '';
  if (!VIDEO_ID_RE.test(videoId)) {
    throw new AppError('BAD_REQUEST', 'Invalid videoId');
  }

  const modeRaw = body.mode ?? 'audio';
  if (modeRaw !== 'audio' && modeRaw !== 'video') {
    throw new AppError('BAD_REQUEST', 'mode must be "audio" or "video"');
  }
  const mode: ResolveMode = modeRaw;
  const fresh = body.fresh === true;
  const excludeClients = Array.isArray(body.excludeClients)
    ? body.excludeClients.filter((v): v is string => typeof v === 'string')
    : [];

  const cacheKey = `resolve:v2:${videoId}:${mode}`;
  let resolved = fresh || excludeClients.length > 0
    ? null
    : await getCachedJson<CachedResolvedStream>(cacheKey);

  if (resolved && Date.now() >= resolved.upstreamExpiresAt - 120_000) {
    resolved = null;
  }

  if (!resolved) {
    let lastError = 'No playable format found';
    const rotation = getClientRotation({
      hasPoToken: Boolean(c.env.PO_TOKEN),
      excludeClients,
    });

    for (const spec of rotation) {
      try {
        const yt = await createInnertubeClient({
          spec,
          poToken: c.env.PO_TOKEN,
          ytOAuth: c.env.YT_OAUTH,
        });

        const info = await yt.getBasicInfo(videoId, { client: spec.innertubeClient });
        const status = info.playability_status?.status;
        const reason = info.playability_status?.reason;

        const streamingData = info.streaming_data;
        const allFormats = [
          ...(streamingData?.adaptive_formats ?? []),
          ...(streamingData?.formats ?? []),
        ] as unknown as MinimalFormat[];

        if (allFormats.length === 0) {
          const msg = reason || `Empty formats (status=${status ?? 'unknown'})`;
          recordClientAttempt(spec.key, false, msg);
          lastError = msg;
          continue;
        }

        const chosen = selectFormat(allFormats, mode);
        if (!chosen) {
          const msg = `No matching ${mode} format in chain`;
          recordClientAttempt(spec.key, false, msg);
          lastError = msg;
          continue;
        }

        const upstreamUrl = await decipherFormatUrl(
          chosen,
          yt.session.player,
          c.env.PO_TOKEN,
        );

        const upstreamExpiresAt = extractUpstreamExpiryMs(upstreamUrl);
        const len = extractContentLength(chosen, upstreamUrl);
        const duration = info.basic_info?.duration ?? undefined;
        const bitrate = chosen.average_bitrate ?? chosen.bitrate ?? 0;

        resolved = {
          upstreamUrl,
          mime: cleanMimeType(chosen.mime_type || (mode === 'audio' ? 'audio/webm' : 'video/mp4')),
          bitrate,
          itag: chosen.itag,
          duration,
          ua: spec.userAgent,
          len,
          upstreamExpiresAt,
          client: spec.key,
        };

        recordClientAttempt(spec.key, true);

        const remainingSec = Math.floor((upstreamExpiresAt - Date.now()) / 1000) - 120;
        const ttl = Math.min(120, Math.max(0, remainingSec));
        if (ttl > 0) {
          await putCachedJson(cacheKey, resolved, ttl, c.executionCtx);
        }

        break;
      } catch (err) {
        if (isRateLimitError(err)) {
          recordClientAttempt(spec.key, false, 'HTTP 429 rate limited');
          throw new AppError('RATE_LIMITED', 'Upstream throttled resolve request');
        }
        const msg = err instanceof Error ? err.message : String(err);
        recordClientAttempt(spec.key, false, msg);
        lastError = msg;
      }
    }

    if (!resolved) {
      throw new AppError('NOT_FOUND', lastError);
    }
  }

  const expiresAt = Math.min(Date.now() + 3600_000, resolved.upstreamExpiresAt);
  const token = await signStreamToken(
    {
      url: resolved.upstreamUrl,
      exp: expiresAt,
      ua: resolved.ua,
      mime: resolved.mime,
      len: resolved.len,
    },
    c.env.SIGNING_KEY,
  );

  return c.json({
    streamUrl: `/api/stream?t=${encodeURIComponent(token)}`,
    mime: resolved.mime,
    bitrate: resolved.bitrate,
    expiresAt,
    itag: resolved.itag,
    duration: resolved.duration,
    client: resolved.client,
  });
});
