import { Hono } from 'hono';
import { runCanaryProbe } from './lib/canary';
import { AppError, errorResponse } from './lib/errors';
import { canaryTriggerRoute, healthRoute } from './routes/health';
import { lyricsRoute } from './routes/lyrics';
import { playlistRoute } from './routes/playlist';
import { radioRoute } from './routes/radio';
import { resolveRoute } from './routes/resolve';
import { searchRoute } from './routes/search';
import { sponsorBlockRoute } from './routes/sponsorblock';
import { streamRoute } from './routes/stream';
import { suggestRoute } from './routes/suggest';
import type { AppBindings } from './types';

const app = new Hono<AppBindings>();

/**
 * Constant-time string comparison to avoid timing leaks on bearer passphrase validation.
 */
function timingSafeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const bufA = encoder.encode(a);
  const bufB = encoder.encode(b);
  const maxLen = Math.max(bufA.length, bufB.length);
  let diff = bufA.length ^ bufB.length;
  for (let i = 0; i < maxLen; i++) {
    const byteA = i < bufA.length ? bufA[i] : 0;
    const byteB = i < bufB.length ? bufB[i] : 0;
    diff |= byteA ^ byteB;
  }
  return diff === 0;
}

app.onError((err, c) => {
  const { status, body } = errorResponse(err);
  return c.json(body, status);
});

// Public /api/health and token-authenticated /api/stream bypass bearer passphrase middleware.
app.use('/api/*', async (c, next) => {
  const path = c.req.path;
  if (path === '/api/health' || path === '/api/stream') {
    return next();
  }

  const authHeader = c.req.header('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new AppError('UNAUTHORIZED', 'Missing bearer passphrase');
  }

  const expected = c.env.APP_PASSPHRASE;
  if (!expected) {
    throw new AppError('INTERNAL_ERROR', 'APP_PASSPHRASE is not configured');
  }

  const provided = authHeader.slice('Bearer '.length).trim();
  if (!provided || !timingSafeEqual(provided, expected)) {
    throw new AppError('UNAUTHORIZED', 'Invalid bearer passphrase');
  }

  c.set('oauthEnabled', Boolean(c.env.YT_OAUTH));
  await next();
});

app.route('/api/health', healthRoute);
app.route('/api/health/canary', canaryTriggerRoute);
app.route('/api/search', searchRoute);
app.route('/api/suggest', suggestRoute);
app.route('/api/resolve', resolveRoute);
app.route('/api/stream', streamRoute);
app.route('/api/radio', radioRoute);
app.route('/api/lyrics', lyricsRoute);
app.route('/api/playlist', playlistRoute);
app.route('/api/sponsorblock', sponsorBlockRoute);

app.get('/api/auth/verify', (c) => {
  return c.json({
    ok: true,
    oauthEnabled: c.get('oauthEnabled'),
  });
});

app.all('/api/*', (c) => {
  return c.json({ error: 'API route not implemented', code: 'NOT_FOUND' }, 404);
});

app.get('/favicon.ico', async (c) => {
  if (c.env.ASSETS) {
    const svgReq = new Request(new URL('/favicon.svg', c.req.url));
    const assetRes = await c.env.ASSETS.fetch(svgReq);
    if (assetRes.ok) {
      return new Response(assetRes.body, {
        status: 200,
        headers: {
          'Content-Type': 'image/svg+xml',
          'Cache-Control': 'public, max-age=86400',
        },
      });
    }
  }
  return c.body(null, 204);
});

app.all('*', async (c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text('Assets binding unavailable', 404);
});

export default {
  fetch: app.fetch,
  scheduled(
    _controller: ScheduledController,
    env: AppBindings['Bindings'],
    ctx: ExecutionContext,
  ): void {
    ctx.waitUntil(runCanaryProbe(env));
  },
};
