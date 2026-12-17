function getDefaultCache(): Cache | null {
  if (typeof caches === 'undefined') return null;
  const cacheStorage = caches as CacheStorage & { default?: Cache };
  return cacheStorage.default ?? null;
}

function buildCacheUrl(key: string): string {
  return `https://cache.rishify.internal/${encodeURIComponent(key)}`;
}

export async function getCachedJson<T>(key: string): Promise<T | null> {
  const cache = getDefaultCache();
  if (!cache) return null;

  try {
    const match = await cache.match(buildCacheUrl(key));
    if (!match) return null;
    return (await match.json()) as T;
  } catch {
    return null;
  }
}

export async function putCachedJson<T>(
  key: string,
  value: T,
  ttlSeconds: number,
  ctx?: { waitUntil: (promise: Promise<unknown>) => void },
): Promise<void> {
  const cache = getDefaultCache();
  if (!cache || ttlSeconds <= 0) return;

  const response = new Response(JSON.stringify(value), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${ttlSeconds}`,
    },
  });

  const writePromise = cache.put(buildCacheUrl(key), response).catch(() => {});
  if (ctx) {
    ctx.waitUntil(writePromise);
  } else {
    await writePromise;
  }
}
