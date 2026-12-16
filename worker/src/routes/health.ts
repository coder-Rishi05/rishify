import { Hono } from 'hono';
import type { AppBindings } from '../types';

export const healthRoute = new Hono<AppBindings>();

healthRoute.get('/', (c) => {
  return c.json({
    ok: true,
    canaryAge: null,
    clients: {},
    oauthEnabled: Boolean(c.env.YT_OAUTH),
  });
});
