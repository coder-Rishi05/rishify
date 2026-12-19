import { ClientType, Constants, Innertube, type Types } from 'youtubei.js/cf-worker';
import { ensureYoutubeJsEvaluator } from './decode';

export type ClientKey = 'tv' | 'android_vr' | 'web_music' | 'web_safari' | 'ios' | 'mweb';

export interface ClientSpec {
  key: ClientKey;
  clientType: ClientType;
  innertubeClient: Types.InnerTubeClient;
  userAgent: string;
  supportsOAuth: boolean;
  retrievePlayer: boolean;
}

export const CLIENT_ROTATION: readonly ClientSpec[] = [
  {
    key: 'tv',
    clientType: ClientType.TV,
    innertubeClient: 'TV',
    userAgent: Constants.CLIENTS.TV.USER_AGENT,
    supportsOAuth: true,
    retrievePlayer: true,
  },
  {
    key: 'android_vr',
    clientType: ClientType.ANDROID_VR,
    innertubeClient: 'ANDROID_VR',
    userAgent: Constants.CLIENTS.ANDROID_VR.USER_AGENT,
    supportsOAuth: false,
    retrievePlayer: false,
  },
  {
    key: 'web_music',
    clientType: ClientType.MUSIC,
    innertubeClient: 'YTMUSIC',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
    supportsOAuth: true,
    retrievePlayer: true,
  },
  {
    key: 'web_safari',
    clientType: ClientType.VISIONOS,
    innertubeClient: 'VISIONOS',
    userAgent: Constants.CLIENTS.VISIONOS.USER_AGENT,
    supportsOAuth: false,
    retrievePlayer: false,
  },
  {
    key: 'ios',
    clientType: ClientType.IOS,
    innertubeClient: 'IOS',
    userAgent: Constants.CLIENTS.IOS.USER_AGENT,
    supportsOAuth: false,
    retrievePlayer: false,
  },
  {
    key: 'mweb',
    clientType: ClientType.MWEB,
    innertubeClient: 'MWEB',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    supportsOAuth: false,
    retrievePlayer: true,
  },
];

export function getClientRotation(opts: {
  hasPoToken: boolean;
  hasOAuth?: boolean;
  excludeClients?: string[];
}): ClientSpec[] {
  const excluded = new Set(opts.excludeClients ?? []);
  // Always try lightweight zero-player clients first on Workers so we avoid
  // downloading and AST-interpreting YouTube's 2.5MB base.js player script (which triggers CF error 1102).
  // Fall back to player-based clients only if lightweight clients return no playable format.
  const orderedKeys: ClientKey[] =
    opts.hasPoToken || opts.hasOAuth
      ? ['ios', 'web_safari', 'mweb', 'android_vr', 'web_music', 'tv']
      : ['ios', 'web_safari', 'mweb', 'android_vr', 'web_music', 'tv'];

  const list = orderedKeys
    .map((key) => CLIENT_ROTATION.find((c) => c.key === key)!)
    .filter((c) => !excluded.has(c.key));

  return list.length > 0 ? list : [...CLIENT_ROTATION];
}

export interface ClientHealthStats {
  attempts: number;
  successes: number;
  failures: number;
  lastError?: string;
  lastSuccessAt?: number;
}

const clientMetrics = new Map<ClientKey, ClientHealthStats>();

for (const spec of CLIENT_ROTATION) {
  clientMetrics.set(spec.key, { attempts: 0, successes: 0, failures: 0 });
}

export function recordClientAttempt(
  key: ClientKey,
  success: boolean,
  errorMessage?: string,
): void {
  const current = clientMetrics.get(key) ?? { attempts: 0, successes: 0, failures: 0 };
  current.attempts += 1;
  if (success) {
    current.successes += 1;
    current.lastSuccessAt = Date.now();
  } else {
    current.failures += 1;
    current.lastError = errorMessage;
  }
  clientMetrics.set(key, current);
}

export function getClientHealthSnapshot(): Record<string, ClientHealthStats> {
  const out: Record<string, ClientHealthStats> = {};
  for (const [k, v] of clientMetrics.entries()) {
    out[k] = { ...v };
  }
  return out;
}

export interface CreateClientOptions {
  spec: ClientSpec;
  poToken?: string;
  ytOAuth?: string;
}

const innertubeCache = new Map<string, Promise<Innertube>>();

export async function createInnertubeClient(
  opts: CreateClientOptions,
): Promise<Innertube> {
  ensureYoutubeJsEvaluator();

  const cacheKey = `${opts.spec.key}:${opts.poToken ? 'pot' : 'nopot'}:${opts.ytOAuth ? 'oa' : 'nooa'}`;
  const cached = innertubeCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const useOAuth = Boolean(opts.ytOAuth && opts.spec.supportsOAuth);
  const customFetch: typeof fetch = async (input, init) => {
    const req = new Request(input, init);
    const headers = new Headers(req.headers);

    if (!headers.has('User-Agent')) {
      headers.set('User-Agent', opts.spec.userAgent);
    }

    if (useOAuth && opts.ytOAuth && req.url.includes('youtubei/v1')) {
      const token = opts.ytOAuth.startsWith('Bearer ')
        ? opts.ytOAuth
        : `Bearer ${opts.ytOAuth}`;
      headers.set('Authorization', token);
    }

    return fetch(new Request(req, { headers }));
  };

  const promise = Innertube.create({
    client_type: opts.spec.clientType,
    po_token: opts.poToken || undefined,
    retrieve_player: opts.spec.retrievePlayer,
    generate_session_locally: true,
    fetch: customFetch,
  });

  innertubeCache.set(cacheKey, promise);
  promise.catch(() => {
    innertubeCache.delete(cacheKey);
  });

  return promise;
}
