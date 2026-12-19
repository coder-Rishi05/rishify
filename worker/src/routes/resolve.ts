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
import {
  cleanMimeType,
  selectFormatCandidates,
  type MinimalFormat,
  type ResolveMode,
} from '../yt/formats';

interface ResolveBody {
  videoId?: unknown;
  mode?: unknown;
  fresh?: unknown;
  excludeClients?: unknown;
  preferMuxed?: unknown;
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
const ADAPTIVE_CUTOFF_PROBE_BYTES = 1_100_000;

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

function parseTotalFromContentRange(header: string | null): number | undefined {
  if (!header) return undefined;
  const match = header.match(/bytes\s+\d+-\d+\/(\d+)/i);
  if (!match) return undefined;
  const total = Number(match[1]);
  return Number.isFinite(total) && total > 0 ? total : undefined;
}

async function probeRange(
  url: string,
  userAgent: string,
  start: number,
  end: number,
): Promise<{ ok: boolean; status: number; total?: number }> {
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': userAgent,
        Accept: '*/*',
        Range: `bytes=${start}-${end}`,
      },
      redirect: 'follow',
    });
    try {
      await res.body?.cancel();
    } catch {
      // ignore stream cancel errors
    }
    const total = parseTotalFromContentRange(res.headers.get('Content-Range'));
    return {
      ok: res.status === 206 || res.status === 200,
      status: res.status,
      total,
    };
  } catch {
    return { ok: false, status: 502 };
  }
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
  const preferMuxed = body.preferMuxed === true;
  const excludeClients = Array.isArray(body.excludeClients)
    ? body.excludeClients.filter((v): v is string => typeof v === 'string')
    : [];

  const cacheKey = `resolve:v3:${videoId}:${mode}:${preferMuxed ? 'mux' : 'auto'}`;
  let resolved =
    fresh || excludeClients.length > 0
      ? null
      : await getCachedJson<CachedResolvedStream>(cacheKey);

  if (resolved && Date.now() >= resolved.upstreamExpiresAt - 120_000) {
    resolved = null;
  }

  if (!resolved) {
    let lastError = 'No playable format found';
    const hasPoToken = Boolean(c.env.PO_TOKEN);
    const hasOAuth = Boolean(c.env.YT_OAUTH);
    const rotation = getClientRotation({
      hasPoToken,
      hasOAuth,
      excludeClients,
    });
    let heavyPlayerClientsTried = 0;

    for (const spec of rotation) {
      // Prevent Cloudflare Workers error 1102 (CPU limit exceeded) by running at most
      // one player-JS AST-eval client per resolve request.
      if (spec.retrievePlayer && heavyPlayerClientsTried >= 1) {
        continue;
      }
      if (spec.retrievePlayer) {
        heavyPlayerClientsTried += 1;
      }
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

        const candidates = selectFormatCandidates(allFormats, mode, preferMuxed);
        if (candidates.length === 0) {
          const msg = `No matching ${mode} format in chain`;
          recordClientAttempt(spec.key, false, msg);
          lastError = msg;
          continue;
        }

        let adaptiveGatedOnClient = false;

        for (const candidate of candidates) {
          const isAdaptiveAudio = candidate.has_audio && !candidate.has_video;
          if (adaptiveGatedOnClient && isAdaptiveAudio) {
            continue;
          }

          let upstreamUrl: string;
          try {
            upstreamUrl = await decipherFormatUrl(
              candidate,
              yt.session.player,
              c.env.PO_TOKEN,
            );
          } catch (decErr) {
            lastError = decErr instanceof Error ? decErr.message : String(decErr);
            continue;
          }

          let len = extractContentLength(candidate, upstreamUrl);

          // In anonymous mode without PO_TOKEN/YT_OAUTH, YouTube frequently allows bytes 0-1MB
          // on adaptive audio-only formats and then 403s at ~1 MiB. Probe past 1 MiB once so we
          // transparently fall back to muxed 18 (or an un-gated client) before playback stalls.
          if (
            mode === 'audio' &&
            !hasPoToken &&
            !hasOAuth &&
            isAdaptiveAudio &&
            (len === undefined || len > ADAPTIVE_CUTOFF_PROBE_BYTES)
          ) {
            const probeOffset =
              len !== undefined ? Math.min(1_572_864, Math.max(1_048_576, len - 128)) : 1_572_864;
            const probe = await probeRange(
              upstreamUrl,
              spec.userAgent,
              probeOffset,
              probeOffset + 127,
            );
            if (!probe.ok) {
              adaptiveGatedOnClient = true;
              lastError = `Adaptive stream gated at offset ${probeOffset} (${probe.status})`;
              continue;
            }
          }

          // For progressive/muxed streams missing clen (e.g. itag 18), verify range 0-127 and
          // capture exact total byte length for clean EOF 416 handling and download meters.
          if (len === undefined) {
            const headProbe = await probeRange(upstreamUrl, spec.userAgent, 0, 127);
            if (!headProbe.ok) {
              lastError = `Stream head probe failed (${headProbe.status})`;
              continue;
            }
            if (headProbe.total) {
              len = headProbe.total;
            }
          }

          const upstreamExpiresAt = extractUpstreamExpiryMs(upstreamUrl);
          const duration = info.basic_info?.duration ?? undefined;
          const bitrate = candidate.average_bitrate ?? candidate.bitrate ?? 0;

          resolved = {
            upstreamUrl,
            mime: cleanMimeType(
              candidate.mime_type || (mode === 'audio' ? 'audio/mp4' : 'video/mp4'),
            ),
            bitrate,
            itag: candidate.itag,
            duration,
            ua: spec.userAgent,
            len,
            upstreamExpiresAt,
            client: spec.key,
          };
          break;
        }

        if (!resolved) {
          recordClientAttempt(spec.key, false, lastError);
          continue;
        }

        recordClientAttempt(spec.key, true);

        const remainingSec = Math.floor((resolved.upstreamExpiresAt - Date.now()) / 1000) - 120;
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
