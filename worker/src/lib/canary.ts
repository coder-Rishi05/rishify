import type { Env } from '../types';
import {
  createInnertubeClient,
  getClientHealthSnapshot,
  getClientRotation,
  recordClientAttempt,
  type ClientHealthStats,
} from '../yt/clients';
import { selectFormatCandidates, type MinimalFormat } from '../yt/formats';

export const CANARY_VIDEO_ID = 'dQw4w9WgXcQ';
export const KV_CANARY_KEY = 'canary:latest';
export const KV_CLIENTS_KEY = 'clients:health';

export interface CanaryClientResult {
  ok: boolean;
  itag?: number;
  latencyMs: number;
  error?: string;
}

export interface CanaryReport {
  ok: boolean;
  videoId: string;
  ranAt: number;
  durationMs: number;
  healthyClients: string[];
  failedClients: string[];
  results: Record<string, CanaryClientResult>;
}

export interface ClientHealthWithRate extends ClientHealthStats {
  successRate: number | null;
}

let lastCanaryInMemory: CanaryReport | null = null;

interface BasicInfoWithStreaming {
  playability_status?: {
    status?: string;
    reason?: string;
  };
  streaming_data?: {
    formats?: unknown[];
    adaptive_formats?: unknown[];
  };
}

export async function runCanaryProbe(
  env: Env,
  videoId = CANARY_VIDEO_ID,
): Promise<CanaryReport> {
  const startedAt = Date.now();
  const rotation = getClientRotation({
    hasPoToken: Boolean(env.PO_TOKEN),
    hasOAuth: Boolean(env.YT_OAUTH),
  });

  const results: Record<string, CanaryClientResult> = {};
  const healthyClients: string[] = [];
  const failedClients: string[] = [];

  for (const spec of rotation) {
    const t0 = Date.now();
    try {
      const yt = await createInnertubeClient({
        spec,
        poToken: env.PO_TOKEN,
        ytOAuth: env.YT_OAUTH,
      });
      const info = (await yt.getBasicInfo(videoId)) as unknown as BasicInfoWithStreaming;
      const playStatus = info.playability_status?.status ?? '';

      if (playStatus && playStatus !== 'OK') {
        const reason = info.playability_status?.reason || playStatus;
        recordClientAttempt(spec.key, false, reason);
        results[spec.key] = {
          ok: false,
          latencyMs: Date.now() - t0,
          error: reason,
        };
        failedClients.push(spec.key);
        continue;
      }

      const rawFormats = [
        ...(info.streaming_data?.formats ?? []),
        ...(info.streaming_data?.adaptive_formats ?? []),
      ] as MinimalFormat[];

      const candidates = selectFormatCandidates(rawFormats, 'audio', false);
      if (candidates.length === 0) {
        const reason = 'No playable audio formats returned';
        recordClientAttempt(spec.key, false, reason);
        results[spec.key] = {
          ok: false,
          latencyMs: Date.now() - t0,
          error: reason,
        };
        failedClients.push(spec.key);
        continue;
      }

      recordClientAttempt(spec.key, true);
      results[spec.key] = {
        ok: true,
        itag: candidates[0].itag,
        latencyMs: Date.now() - t0,
      };
      healthyClients.push(spec.key);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      recordClientAttempt(spec.key, false, message);
      results[spec.key] = {
        ok: false,
        latencyMs: Date.now() - t0,
        error: message,
      };
      failedClients.push(spec.key);
    }
  }

  const report: CanaryReport = {
    ok: healthyClients.length > 0,
    videoId,
    ranAt: Date.now(),
    durationMs: Date.now() - startedAt,
    healthyClients,
    failedClients,
    results,
  };

  lastCanaryInMemory = report;

  if (env.CLIENT_HEALTH) {
    try {
      await Promise.all([
        env.CLIENT_HEALTH.put(KV_CANARY_KEY, JSON.stringify(report)),
        env.CLIENT_HEALTH.put(KV_CLIENTS_KEY, JSON.stringify(getClientHealthSnapshot())),
      ]);
    } catch {
      // Ignore transient KV write failures
    }
  }

  return report;
}

export async function getLatestCanaryReport(env: Env): Promise<CanaryReport | null> {
  if (env.CLIENT_HEALTH) {
    try {
      const raw = await env.CLIENT_HEALTH.get(KV_CANARY_KEY, 'json');
      if (raw && typeof raw === 'object') {
        return raw as CanaryReport;
      }
    } catch {
      // Fall back to isolate memory
    }
  }
  return lastCanaryInMemory;
}

export async function getMergedClientHealth(
  env: Env,
): Promise<{
  clients: Record<string, ClientHealthWithRate>;
  staleClients: string[];
}> {
  const local = getClientHealthSnapshot();
  let kvSnapshot: Record<string, ClientHealthStats> = {};

  if (env.CLIENT_HEALTH) {
    try {
      const raw = await env.CLIENT_HEALTH.get(KV_CLIENTS_KEY, 'json');
      if (raw && typeof raw === 'object') {
        kvSnapshot = raw as Record<string, ClientHealthStats>;
      }
    } catch {
      // ignore KV read failure
    }
  }

  const canary = await getLatestCanaryReport(env);
  const allKeys = new Set([...Object.keys(local), ...Object.keys(kvSnapshot)]);
  const clients: Record<string, ClientHealthWithRate> = {};
  const staleSet = new Set<string>(canary?.failedClients ?? []);

  for (const key of allKeys) {
    const mem = local[key];
    const kv = kvSnapshot[key];
    const source: ClientHealthStats =
      kv && kv.attempts > (mem?.attempts ?? 0)
        ? kv
        : mem ?? kv ?? { attempts: 0, successes: 0, failures: 0 };

    const successRate =
      source.attempts > 0
        ? Number((source.successes / source.attempts).toFixed(2))
        : null;

    clients[key] = {
      ...source,
      successRate,
    };

    if (successRate !== null && successRate < 0.5) {
      staleSet.add(key);
    }
  }

  return {
    clients,
    staleClients: [...staleSet],
  };
}
