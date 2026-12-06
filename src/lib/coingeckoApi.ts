import type { ApiSettings, AtlasPool, OhlcvCandle, TokenInfoEnrichment } from '../types';
import {
  mergeFeedPools,
  normalizeOhlcvPayload,
  normalizePoolsPayload,
  normalizeTokenInfoPayload,
  type GeckoOhlcvPayload,
  type GeckoPoolListPayload,
  type GeckoTokenInfoPayload,
} from './normalize';

const FEED_CACHE_TTL_MS = 180_000;
const DETAIL_CACHE_TTL_MS = 600_000;
const STORAGE_KEY_SETTINGS = 'longtail_atlas_settings_v1';
const CACHE_PREFIX = 'lta_cache_v2:';

export const DEFAULT_SOLANA_RPC =
  (import.meta.env?.VITE_SOLANA_RPC_URL as string | undefined) ||
  'https://solana-rpc.publicnode.com';

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();
let pacerChain: Promise<void> = Promise.resolve();
let lastNetworkCallAt = 0;

function runSerializedCoinGeckoCall<T>(
  tier: ApiSettings['tier'],
  minGapOverride: number | undefined,
  fn: () => Promise<T>,
): Promise<T> {
  const minGapMs = minGapOverride ?? (tier === 'public' ? 9_500 : 180);
  const scheduled = pacerChain.then(async () => {
    const waitMs = lastNetworkCallAt > 0 ? lastNetworkCallAt + minGapMs - Date.now() : 0;
    if (waitMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
    try {
      return await fn();
    } finally {
      lastNetworkCallAt = Date.now();
    }
  });
  pacerChain = scheduled.then(
    () => undefined,
    () => undefined,
  );
  return scheduled;
}

export class RateLimitError extends Error {
  readonly retryAfterSeconds: number;
  constructor(retryAfterSeconds: number, message?: string) {
    super(
      message ??
        `CoinGecko API rate limit reached. Retry in ${retryAfterSeconds}s or add a free Demo/Analyst API key in Data Sources.`,
    );
    this.name = 'RateLimitError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function loadApiSettings(): ApiSettings {
  const envKey = (import.meta.env?.VITE_COINGECKO_API_KEY as string | undefined) ?? '';
  const envTierRaw = (import.meta.env?.VITE_COINGECKO_API_TIER as string | undefined) ?? 'public';
  const envTier = envTierRaw === 'pro' || envTierRaw === 'demo' ? envTierRaw : 'public';

  const fallback: ApiSettings = {
    tier: envKey ? envTier : 'public',
    apiKey: envKey,
    solanaRpcUrl: DEFAULT_SOLANA_RPC,
  };

  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_SETTINGS);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ApiSettings>;
    const tier =
      parsed.tier === 'pro' || parsed.tier === 'demo' || parsed.tier === 'public'
        ? parsed.tier
        : fallback.tier;
    return {
      tier,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : fallback.apiKey,
      solanaRpcUrl:
        typeof parsed.solanaRpcUrl === 'string' && parsed.solanaRpcUrl.startsWith('http')
          ? parsed.solanaRpcUrl.trim()
          : fallback.solanaRpcUrl,
    };
  } catch {
    return fallback;
  }
}

export function saveApiSettings(settings: ApiSettings): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  window.localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(settings));
  clearApiCache();
}

export function clearApiCache(): void {
  memoryCache.clear();
  if (typeof window !== 'undefined' && window.localStorage) {
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(CACHE_PREFIX)) {
        window.localStorage.removeItem(k);
      }
    }
  }
}

/**
 * Resolve base URL and auth header for CoinGecko onchain endpoints:
 * - public: https://api.geckoterminal.com/api/v2 (no key, $0)
 * - demo:   https://api.coingecko.com/api/v3/onchain + x-cg-demo-api-key
 * - pro:    https://pro-api.coingecko.com/api/v3/onchain + x-cg-pro-api-key (Analyst/Lite/Pro)
 */
export function buildEndpointRequest(
  path: string,
  settings: ApiSettings,
): { url: string; headers: Record<string, string> } {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (settings.apiKey && settings.tier === 'pro') {
    headers['x-cg-pro-api-key'] = settings.apiKey;
    return {
      url: `https://pro-api.coingecko.com/api/v3/onchain${cleanPath}`,
      headers,
    };
  }

  if (settings.apiKey && settings.tier === 'demo') {
    headers['x-cg-demo-api-key'] = settings.apiKey;
    return {
      url: `https://api.coingecko.com/api/v3/onchain${cleanPath}`,
      headers,
    };
  }

  return {
    url: `https://api.geckoterminal.com/api/v2${cleanPath}`,
    headers,
  };
}

function readCache<T>(key: string): T | null {
  const now = Date.now();
  const mem = memoryCache.get(key);
  if (mem && mem.expiresAt > now) {
    return mem.data as T;
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(`${CACHE_PREFIX}${key}`);
      if (raw) {
        const parsed = JSON.parse(raw) as CacheEntry<T>;
        if (parsed.expiresAt > now) {
          memoryCache.set(key, parsed);
          return parsed.data;
        }
        window.localStorage.removeItem(`${CACHE_PREFIX}${key}`);
      }
    } catch {
      // Ignore storage errors
    }
  }
  return null;
}

function writeCache<T>(key: string, data: T, ttlMs: number): void {
  const entry: CacheEntry<T> = { data, expiresAt: Date.now() + ttlMs };
  memoryCache.set(key, entry);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify(entry));
    } catch {
      // Ignore quota errors
    }
  }
}

export async function fetchCoinGeckoJson<T>(
  path: string,
  settings: ApiSettings,
  options: { bypassCache?: boolean; fetchImpl?: typeof fetch; ttlMs?: number; minGapMs?: number } = {},
): Promise<T> {
  const { url, headers } = buildEndpointRequest(path, settings);
  const cacheKey = `${settings.tier}:${path}`;

  if (!options.bypassCache) {
    const cached = readCache<T>(cacheKey);
    if (cached !== null) return cached;
  }

  const existing = inflight.get(cacheKey);
  if (existing && !options.bypassCache) {
    return existing as Promise<T>;
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const ttlMs = options.ttlMs ?? FEED_CACHE_TTL_MS;

  const executeFetch = async (): Promise<T> => {
    let response: Response;
    try {
      response = await fetchFn(url, { headers });
    } catch {
      // GeckoTerminal Cloudflare 429 responses omit CORS headers in browsers, surfacing as TypeError
      throw new RateLimitError(25);
    }
    if (response.status === 429) {
      const retryHeader = Number(response.headers.get('retry-after'));
      const retrySec = Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : 25;
      throw new RateLimitError(retrySec);
    }
    if (!response.ok) {
      throw new Error(`CoinGecko API error (HTTP ${response.status})`);
    }
    const json = (await response.json()) as T;
    writeCache(cacheKey, json, ttlMs);
    return json;
  };

  const task = options.fetchImpl
    ? executeFetch()
    : runSerializedCoinGeckoCall(settings.tier, options.minGapMs, executeFetch);

  inflight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    inflight.delete(cacheKey);
  }
}

export async function fetchNewSolanaPoolsFeed(
  settings: ApiSettings,
  bypassCache = false,
): Promise<AtlasPool[]> {
  const payload = await fetchCoinGeckoJson<GeckoPoolListPayload>(
    '/networks/solana/new_pools?include=base_token,quote_token,dex&page=1',
    settings,
    { bypassCache },
  );
  return normalizePoolsPayload(payload, 'new', Date.now());
}

export async function fetchSolanaMarketUniverse(
  settings: ApiSettings,
  bypassCache = false,
  onProgress?: (pools: AtlasPool[], fetchedAt: string) => void,
): Promise<{ pools: AtlasPool[]; fetchedAt: string; partialWarning: string | null }> {
  const nowMs = Date.now();
  const fetchedAt = new Date(nowMs).toISOString();
  const feedDefs: Array<{ source: 'trending' | 'top' | 'new'; path: string }> = [
    {
      source: 'trending',
      path: '/networks/solana/trending_pools?include=base_token,quote_token,dex&page=1',
    },
    {
      source: 'top',
      path: '/networks/solana/pools?include=base_token,quote_token,dex&page=1',
    },
  ];
  // Paid/Demo keys fetch new_pools eagerly; public tier lazy-loads new_pools on demand
  if (settings.tier !== 'public') {
    feedDefs.push({
      source: 'new',
      path: '/networks/solana/new_pools?include=base_token,quote_token,dex&page=1',
    });
  }

  const lists: AtlasPool[][] = [];
  const failures: string[] = [];
  let firstError: unknown = null;

  for (let i = 0; i < feedDefs.length; i++) {
    const def = feedDefs[i];
    try {
      const payload = await fetchCoinGeckoJson<GeckoPoolListPayload>(def.path, settings, {
        bypassCache,
      });
      lists.push(normalizePoolsPayload(payload, def.source, nowMs));
      onProgress?.(mergeFeedPools(lists), fetchedAt);
    } catch (err) {
      failures.push(def.source);
      if (!firstError) firstError = err;
      if (err instanceof RateLimitError) {
        // Stop remaining feed requests in this cycle instead of cascading 429s
        for (let j = i + 1; j < feedDefs.length; j++) {
          failures.push(feedDefs[j].source);
        }
        break;
      }
    }
  }

  if (lists.length === 0) {
    throw firstError instanceof Error
      ? firstError
      : new Error('Unable to fetch Solana pools from CoinGecko.');
  }

  return {
    pools: mergeFeedPools(lists),
    fetchedAt,
    partialWarning:
      failures.length > 0
        ? `Partial snapshot (${failures.join(', ')} feed temporarily rate-limited).`
        : null,
  };
}

export async function fetchPoolHourlyOhlcv(
  poolAddress: string,
  settings: ApiSettings,
  limit = 24,
): Promise<OhlcvCandle[]> {
  const payload = await fetchCoinGeckoJson<GeckoOhlcvPayload>(
    `/networks/solana/pools/${encodeURIComponent(poolAddress)}/ohlcv/hour?aggregate=1&limit=${limit}`,
    settings,
    { ttlMs: DETAIL_CACHE_TTL_MS },
  );
  return normalizeOhlcvPayload(payload);
}

export async function fetchTokenHolderInfo(
  mintAddress: string,
  settings: ApiSettings,
): Promise<TokenInfoEnrichment | null> {
  const payload = await fetchCoinGeckoJson<GeckoTokenInfoPayload>(
    `/networks/solana/tokens/${encodeURIComponent(mintAddress)}/info`,
    settings,
    { ttlMs: DETAIL_CACHE_TTL_MS },
  );
  return normalizeTokenInfoPayload(payload);
}
