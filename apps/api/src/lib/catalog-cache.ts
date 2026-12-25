/**
 * Optional, bounded cache for the public category tree only. Failure never
 * changes the catalog's source of truth or affects session/order data.
 */
export function createCatalogCache({
  url, token, namespace = "omino:catalog", timeoutMs = 200,
  fetcher = fetch, now = Date.now,
}: {
  url?: string;
  token?: string;
  namespace?: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
  now?: () => number;
}) {
  let endpoint: URL | undefined;
  try {
    const candidate = url ? new URL(url) : undefined;
    if (candidate?.protocol === "https:" && !candidate.username && !candidate.password &&
      !candidate.search && !candidate.hash && /^[a-zA-Z0-9:_-]{1,80}$/.test(namespace)) {
      endpoint = candidate;
    }
  } catch { /* Invalid optional configuration disables the cache. */ }
  const enabled = endpoint !== undefined && Boolean(token);
  const key = namespace + ":categories:v1";
  let failures = 0;
  let reopenAt = 0;
  let probing = false;

  async function command(parts: (string | number)[]): Promise<unknown> {
    if (!enabled || !endpoint || now() < reopenAt || probing) return undefined;
    const probe = reopenAt > 0;
    if (probe) probing = true;
    try {
      const response = await fetcher(endpoint, {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify(parts),
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) throw new Error("cache unavailable");
      const data = await response.json() as { result?: unknown; error?: unknown } | null;
      if (!data || data.error || !Object.hasOwn(data, "result")) throw new Error("invalid cache response");
      failures = 0;
      reopenAt = 0;
      return data.result;
    } catch {
      failures += 1;
      if (probe || failures >= 2) reopenAt = now() + 15_000;
      return undefined;
    } finally {
      if (probe) probing = false;
    }
  }

  return {
    async categories<T extends readonly unknown[]>(load: () => Promise<T>): Promise<T> {
      if (!enabled) return load();
      const stored = await command(["GET", key]);
      if (typeof stored === "string" && stored.length <= 262_144) {
        try {
          const value: unknown = JSON.parse(stored);
          if (Array.isArray(value)) return value as unknown as T;
        } catch { /* A malformed cache entry is a miss. */ }
      }
      const value = await load();
      const serialized = JSON.stringify(value);
      if (serialized.length <= 262_144) await command(["SET", key, serialized, "EX", 15]);
      return value;
    },
    async invalidateCategories() {
      await command(["DEL", key]);
    },
  };
}

export const catalogCache = createCatalogCache({
  url: process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
  namespace: process.env.OMINO_CATALOG_CACHE_NAMESPACE,
});
