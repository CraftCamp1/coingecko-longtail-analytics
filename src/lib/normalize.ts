import type {
  AtlasPool,
  FeedSource,
  OhlcvCandle,
  TokenInfoEnrichment,
} from '../types';
import {
  classifyAgeCohort,
  computeBuyShare,
  computeCapitalEfficiency,
  computeOrderFlowImbalance,
  normalizeDexFamily,
} from './analytics';

interface JsonApiResource {
  id: string;
  type: string;
  attributes?: Record<string, unknown>;
  relationships?: Record<string, { data?: { id: string; type: string } }>;
}

export interface GeckoPoolListPayload {
  data?: JsonApiResource[];
  included?: JsonApiResource[];
}

export interface GeckoOhlcvPayload {
  data?: {
    id?: string;
    type?: string;
    attributes?: {
      ohlcv_list?: unknown[];
    };
  };
}

export interface GeckoTokenInfoPayload {
  data?: JsonApiResource;
}

function parseNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function parseIntOrZero(v: unknown): number {
  const n = parseNum(v);
  return n !== null && n >= 0 ? Math.floor(n) : 0;
}

function stripNetworkPrefix(id: string | undefined): string {
  if (!id) return '';
  const idx = id.indexOf('_');
  return idx >= 0 ? id.slice(idx + 1) : id;
}

export function normalizePoolsPayload(
  payload: GeckoPoolListPayload,
  source: FeedSource,
  nowMs: number = Date.now(),
): AtlasPool[] {
  const includedMap = new Map<string, JsonApiResource>();
  for (const item of payload.included ?? []) {
    includedMap.set(`${item.type}:${item.id}`, item);
  }

  const pools: AtlasPool[] = [];
  for (const raw of payload.data ?? []) {
    const attrs = raw.attributes ?? {};
    const rels = raw.relationships ?? {};

    const baseTokenId = rels.base_token?.data?.id ?? '';
    const quoteTokenId = rels.quote_token?.data?.id ?? '';
    const dexId = rels.dex?.data?.id ?? 'unknown';

    const baseToken = includedMap.get(`token:${baseTokenId}`);
    const quoteToken = includedMap.get(`token:${quoteTokenId}`);
    const dexRes = includedMap.get(`dex:${dexId}`);

    const name = typeof attrs.name === 'string' ? attrs.name : 'Unknown / SOL';
    const [fallbackBase, fallbackQuote] = name.split('/').map((s) => s.trim());

    const baseSymbol =
      (typeof baseToken?.attributes?.symbol === 'string' && baseToken.attributes.symbol) ||
      fallbackBase ||
      'TOKEN';
    const quoteSymbol =
      (typeof quoteToken?.attributes?.symbol === 'string' && quoteToken.attributes.symbol) ||
      fallbackQuote ||
      'SOL';

    const baseMint =
      (typeof baseToken?.attributes?.address === 'string' && baseToken.attributes.address) ||
      stripNetworkPrefix(baseTokenId);
    const quoteMint =
      (typeof quoteToken?.attributes?.address === 'string' && quoteToken.attributes.address) ||
      stripNetworkPrefix(quoteTokenId);

    const rawImg = baseToken?.attributes?.image_url;
    const baseImageUrl =
      typeof rawImg === 'string' && rawImg.startsWith('http') && !rawImg.includes('missing.png')
        ? rawImg
        : null;

    const dexName =
      (typeof dexRes?.attributes?.name === 'string' && dexRes.attributes.name) || dexId;
    const dexFamily = normalizeDexFamily(dexId, dexName);

    const reserveUsd = parseNum(attrs.reserve_in_usd);
    const fdvUsd = parseNum(attrs.fdv_usd);
    const marketCapUsd = parseNum(attrs.market_cap_usd);
    const priceUsd = parseNum(attrs.base_token_price_usd);

    const vol = (attrs.volume_usd as Record<string, unknown> | undefined) ?? {};
    const volume24hUsd = parseNum(vol.h24);
    const volume1hUsd = parseNum(vol.h1);

    const pct = (attrs.price_change_percentage as Record<string, unknown> | undefined) ?? {};
    const priceChange1h = parseNum(pct.h1);
    const priceChange24h = parseNum(pct.h24);

    const tx = (attrs.transactions as Record<string, Record<string, unknown>> | undefined) ?? {};
    const h1Tx = tx.h1 ?? {};
    const h24Tx = tx.h24 ?? {};

    const buys1h = parseIntOrZero(h1Tx.buys);
    const sells1h = parseIntOrZero(h1Tx.sells);
    const buys24h = parseIntOrZero(h24Tx.buys);
    const sells24h = parseIntOrZero(h24Tx.sells);
    const uniqueTraders24h = parseNum(h24Tx.unique_traders);

    const poolCreatedAt = typeof attrs.pool_created_at === 'string' ? attrs.pool_created_at : null;
    let ageHours: number | null = null;
    if (poolCreatedAt) {
      const createdMs = Date.parse(poolCreatedAt);
      if (Number.isFinite(createdMs)) {
        ageHours = Math.max(0, (nowMs - createdMs) / 3_600_000);
      }
    }

    const address =
      (typeof attrs.address === 'string' && attrs.address) || stripNetworkPrefix(raw.id);

    pools.push({
      id: raw.id || `solana_${address}`,
      address,
      name,
      baseSymbol,
      quoteSymbol,
      baseMint,
      quoteMint,
      baseImageUrl,
      dexId,
      dexName,
      dexFamily,
      sources: [source],
      priceUsd,
      reserveUsd,
      fdvUsd,
      marketCapUsd,
      volume24hUsd,
      volume1hUsd,
      priceChange1h,
      priceChange24h,
      buys1h,
      sells1h,
      buys24h,
      sells24h,
      txCount24h: buys24h + sells24h,
      uniqueTraders24h,
      poolCreatedAt,
      ageHours,
      ageCohort: classifyAgeCohort(ageHours),
      capitalEfficiency: computeCapitalEfficiency(volume24hUsd, reserveUsd),
      orderFlowImbalance: computeOrderFlowImbalance(buys24h, sells24h),
      buyShare24h: computeBuyShare(buys24h, sells24h),
    });
  }

  return pools;
}

export function mergeFeedPools(lists: AtlasPool[][]): AtlasPool[] {
  const byAddress = new Map<string, AtlasPool>();

  for (const list of lists) {
    for (const pool of list) {
      const existing = byAddress.get(pool.address);
      if (!existing) {
        byAddress.set(pool.address, { ...pool, sources: [...pool.sources] });
      } else {
        const mergedSources = Array.from(new Set([...existing.sources, ...pool.sources]));
        byAddress.set(pool.address, {
          ...existing,
          sources: mergedSources,
          reserveUsd: existing.reserveUsd ?? pool.reserveUsd,
          volume24hUsd: existing.volume24hUsd ?? pool.volume24hUsd,
          poolCreatedAt: existing.poolCreatedAt ?? pool.poolCreatedAt,
          ageHours: existing.ageHours ?? pool.ageHours,
          ageCohort: existing.ageCohort !== 'unknown' ? existing.ageCohort : pool.ageCohort,
        });
      }
    }
  }

  return Array.from(byAddress.values());
}

export function normalizeOhlcvPayload(payload: GeckoOhlcvPayload): OhlcvCandle[] {
  const rawList = payload.data?.attributes?.ohlcv_list;
  if (!Array.isArray(rawList)) return [];

  const candles: OhlcvCandle[] = [];
  for (const row of rawList) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const timestamp = parseNum(row[0]);
    const open = parseNum(row[1]);
    const high = parseNum(row[2]);
    const low = parseNum(row[3]);
    const close = parseNum(row[4]);
    const volume = parseNum(row[5]);
    if (
      timestamp !== null &&
      open !== null &&
      high !== null &&
      low !== null &&
      close !== null &&
      volume !== null
    ) {
      candles.push({ timestamp, open, high, low, close, volume });
    }
  }

  return candles.sort((a, b) => a.timestamp - b.timestamp);
}

export function normalizeTokenInfoPayload(
  payload: GeckoTokenInfoPayload,
): TokenInfoEnrichment | null {
  const attrs = payload.data?.attributes;
  if (!attrs) return null;

  const holders = (attrs.holders as Record<string, unknown> | undefined) ?? {};
  const dist = (holders.distribution_percentage as Record<string, unknown> | undefined) ?? {};

  const websites = Array.isArray(attrs.websites)
    ? attrs.websites.filter((w): w is string => typeof w === 'string' && w.startsWith('http'))
    : [];

  return {
    mintAddress:
      (typeof attrs.address === 'string' && attrs.address) ||
      stripNetworkPrefix(payload.data?.id),
    name: typeof attrs.name === 'string' ? attrs.name : null,
    symbol: typeof attrs.symbol === 'string' ? attrs.symbol : null,
    gtScore: parseNum(attrs.gt_score),
    holdersCount: parseNum(holders.count),
    buckets: {
      top10Pct: parseNum(dist.top_10),
      rank11to20Pct: parseNum(dist['11_20']),
      rank21to40Pct: parseNum(dist['21_40']),
      restPct: parseNum(dist.rest),
    },
    developerHoldingPct: parseNum(attrs.developer_holding_percentage),
    websites,
    twitterHandle:
      typeof attrs.twitter_handle === 'string' && attrs.twitter_handle.trim()
        ? attrs.twitter_handle.trim()
        : null,
  };
}
