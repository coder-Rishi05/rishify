import { Hono } from 'hono';
import { AppError } from '../lib/errors';
import { formatRangeHeader, parseRangeHeader } from '../lib/range';
import { verifyStreamToken } from '../lib/sign';
import type { AppBindings } from '../types';

export const streamRoute = new Hono<AppBindings>();

streamRoute.get('/', async (c) => {
  const token = c.req.query('t');
  if (!token) {
    throw new AppError('UNAUTHORIZED', 'Missing stream token');
  }

  const payload = await verifyStreamToken(token, c.env.SIGNING_KEY);

  const rawRange = c.req.header('Range');
  const parsedRange = parseRangeHeader(rawRange, payload.len);

  // Googlevideo adaptive endpoints (notably ANDROID_VR) reject Range spans >= 512 KiB
  // with HTTP 403. Capping each upstream range request to 256 KiB keeps every seek and
  // open-ended Range request (e.g. bytes=500000-) returning compliant 206 responses.
  const MAX_RANGE_CHUNK = 262_144;
  let upstreamRange = parsedRange;
  if (upstreamRange && upstreamRange.start >= 0) {
    const requestedEnd =
      upstreamRange.end !== undefined
        ? upstreamRange.end
        : payload.len !== undefined
          ? payload.len - 1
          : upstreamRange.start + MAX_RANGE_CHUNK - 1;
    const cappedEnd = Math.min(requestedEnd, upstreamRange.start + MAX_RANGE_CHUNK - 1);
    upstreamRange = { start: upstreamRange.start, end: cappedEnd };
  }

  const upstreamHeaders = new Headers();
  upstreamHeaders.set(
    'User-Agent',
    payload.ua || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
  );
  upstreamHeaders.set('Accept', '*/*');

  if (upstreamRange) {
    upstreamHeaders.set('Range', formatRangeHeader(upstreamRange));
  }

  let upstream: Response;
  try {
    upstream = await fetch(payload.url, {
      method: 'GET',
      headers: upstreamHeaders,
      redirect: 'follow',
    });
  } catch (err) {
    throw new AppError(
      'UPSTREAM_ERROR',
      err instanceof Error ? err.message : 'Failed to fetch upstream stream',
    );
  }

  if (upstream.status === 416) {
    const contentRange =
      upstream.headers.get('Content-Range') ||
      (payload.len !== undefined ? `bytes */${payload.len}` : 'bytes */*');
    return new Response(null, {
      status: 416,
      headers: {
        'Content-Range': contentRange,
        'Accept-Ranges': 'bytes',
      },
    });
  }

  if (upstream.status === 429) {
    throw new AppError('RATE_LIMITED', 'Upstream stream throttled');
  }

  if (upstream.status === 403 || upstream.status === 410) {
    throw new AppError('GONE', `Upstream stream expired (${upstream.status})`);
  }

  if (!upstream.ok && upstream.status !== 206) {
    throw new AppError('UPSTREAM_ERROR', `Upstream returned HTTP ${upstream.status}`);
  }

  const responseHeaders = new Headers();
  responseHeaders.set('Accept-Ranges', 'bytes');

  const contentType = upstream.headers.get('Content-Type') || payload.mime || 'audio/webm';
  responseHeaders.set('Content-Type', contentType);

  const contentLength = upstream.headers.get('Content-Length');
  if (contentLength) {
    responseHeaders.set('Content-Length', contentLength);
  }

  const contentRange = upstream.headers.get('Content-Range');
  if (contentRange) {
    responseHeaders.set('Content-Range', contentRange);
  }

  if (upstream.status === 206) {
    responseHeaders.set('Cache-Control', 'private, max-age=3600, immutable');
  } else {
    responseHeaders.set('Cache-Control', 'no-store');
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
});
