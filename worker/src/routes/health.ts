import { Hono } from 'hono';
import type { AppBindings } from '../types';
import { getClientHealthSnapshot } from '../yt/clients';

export const healthRoute = new Hono<AppBindings>();

healthRoute.get('/', (c) => {
  return c.json({
    ok: true,
    canaryAge: null,
    clients: getClientHealthSnapshot(),
    oauthEnabled: Boolean(c.env.YT_OAUTH),
  });
});
