import { Hono } from 'hono';
import { ClientType, Innertube } from 'youtubei.js/cf-worker';
import { getCachedJson, putCachedJson } from '../lib/cache';
import { AppError } from '../lib/errors';
import type { AppBindings } from '../types';

const SUGGEST_CACHE_TTL_SEC = 300;

interface SuggestionNode {
  suggestion?: {
    text?: string;
    toString?: () => string;
  };
  query?: string;
  contents?: SuggestionNode[];
}

function extractSuggestions(nodes: unknown): string[] {
  if (!Array.isArray(nodes)) return [];
  const seen = new Set<string>();
  const out: string[] = [];

  const visit = (node: SuggestionNode) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node.contents)) {
      for (const child of node.contents) {
        visit(child);
      }
      return;
    }
    const text =
      node.suggestion?.text ||
      (typeof node.suggestion?.toString === 'function' ? node.suggestion.toString() : '') ||
      node.query ||
      '';
    const trimmed = text.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  };

  for (const n of nodes as SuggestionNode[]) {
    visit(n);
  }
  return out.slice(0, 10);
}

export const suggestRoute = new Hono<AppBindings>();

suggestRoute.get('/', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  if (!q) {
    return c.json({ items: [] });
  }

  const cacheKey = `suggest:v1:${q.toLowerCase()}`;
  const cached = await getCachedJson<{ items: string[] }>(cacheKey);
  if (cached) {
    return c.json(cached);
  }

  try {
    const yt = await Innertube.create({
      client_type: ClientType.WEB,
      retrieve_player: false,
      generate_session_locally: true,
    });

    const raw = await yt.music.getSearchSuggestions(q);
    const items = extractSuggestions(raw);
    const payload = { items };

    if (items.length > 0) {
      await putCachedJson(cacheKey, payload, SUGGEST_CACHE_TTL_SEC, c.executionCtx);
    }

    return c.json(payload);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('429') || msg.toLowerCase().includes('too many requests')) {
      throw new AppError('RATE_LIMITED', 'Suggestions throttled (429)');
    }
    throw new AppError('UPSTREAM_ERROR', msg);
  }
});
