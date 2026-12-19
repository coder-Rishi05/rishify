import { Hono } from 'hono';
import { getLatestCanaryReport, getMergedClientHealth, runCanaryProbe } from '../lib/canary';
import type { AppBindings } from '../types';

export const healthRoute = new Hono<AppBindings>();

healthRoute.get('/', async (c) => {
  const [canary, merged] = await Promise.all([
    getLatestCanaryReport(c.env),
    getMergedClientHealth(c.env),
  ]);

  const canaryAge = canary ? Math.max(0, Math.round((Date.now() - canary.ranAt) / 1000)) : null;

  return c.json({
    ok: canary ? canary.ok : true,
    canaryAge,
    canaryOk: canary ? canary.ok : null,
    canary,
    staleClients: merged.staleClients,
    kvBound: Boolean(c.env.CLIENT_HEALTH),
    clients: merged.clients,
    oauthEnabled: Boolean(c.env.YT_OAUTH),
  });
});

// On-demand canary probe (called via index.ts authenticated route mount)
export const canaryTriggerRoute = new Hono<AppBindings>();

canaryTriggerRoute.post('/', async (c) => {
  const report = await runCanaryProbe(c.env);
  return c.json(report);
});
