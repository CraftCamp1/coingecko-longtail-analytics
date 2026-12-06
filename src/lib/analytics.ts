import type {
  AgeCohortKey,
  AtlasPool,
  CohortRow,
  DexBreakdownRow,
  DexFamily,
  HolderDistributionBuckets,
  MarketSummary,
  OhlcvCandle,
  PoolEnrichment,
  ScatterPoint,
} from '../types';

export const DEX_FAMILIES: DexFamily[] = ['Raydium', 'PumpSwap', 'Meteora', 'Orca', 'Other'];

export const DEX_COLORS: Record<DexFamily, string> = {
  Raydium: '#0F766E',
  PumpSwap: '#C2410C',
  Meteora: '#1D4ED8',
  Orca: '#7C3AED',
  Other: '#64748B',
};

export const COHORT_META: Array<{ key: AgeCohortKey; label: string; shortLabel: string }> = [
  { key: 'lt6h', label: '< 6 Hours (Launchpad)', shortLabel: '<6h' },
  { key: 'h6to24', label: '6 – 24 Hours (Day 1)', shortLabel: '6–24h' },
  { key: 'd1to7', label: '1 – 7 Days (Week 1)', shortLabel: '1–7d' },
  { key: 'd7to30', label: '7 – 30 Days (Month 1)', shortLabel: '7–30d' },
  { key: 'gt30d', label: '> 30 Days (Seasoned)', shortLabel: '>30d' },
];

export function normalizeDexFamily(dexId: string, dexName = ''): DexFamily {
  const hay = `${dexId} ${dexName}`.toLowerCase();
  if (hay.includes('raydium')) return 'Raydium';
  if (hay.includes('pump')) return 'PumpSwap';
  if (hay.includes('meteora')) return 'Meteora';
  if (hay.includes('orca') || hay.includes('whirlpool')) return 'Orca';
  return 'Other';
}

export function classifyAgeCohort(ageHours: number | null): AgeCohortKey {
  if (ageHours === null || !Number.isFinite(ageHours) || ageHours < 0) return 'unknown';
  if (ageHours < 6) return 'lt6h';
  if (ageHours < 24) return 'h6to24';
  if (ageHours < 24 * 7) return 'd1to7';
  if (ageHours < 24 * 30) return 'd7to30';
  return 'gt30d';
}

export function computeCapitalEfficiency(
  volume24hUsd: number | null,
  reserveUsd: number | null,
): number | null {
  if (
    volume24hUsd === null ||
    reserveUsd === null ||
    !Number.isFinite(volume24hUsd) ||
    !Number.isFinite(reserveUsd) ||
    reserveUsd < 100 ||
    volume24hUsd < 0
  ) {
    return null;
  }
  return volume24hUsd / reserveUsd;
}

export function computeOrderFlowImbalance(buys: number, sells: number): number | null {
  const b = Math.max(0, Number.isFinite(buys) ? buys : 0);
  const s = Math.max(0, Number.isFinite(sells) ? sells : 0);
  const total = b + s;
  if (total <= 0) return null;
  return (b - s) / total;
}

export function computeBuyShare(buys: number, sells: number): number | null {
  const b = Math.max(0, Number.isFinite(buys) ? buys : 0);
  const s = Math.max(0, Number.isFinite(sells) ? sells : 0);
  const total = b + s;
  if (total <= 0) return null;
  return b / total;
}

export function median(values: number[]): number | null {
  const clean = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (clean.length === 0) return null;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 === 1 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
}

/**
 * Herfindahl-Hirschman Index (0 - 10,000) computed from non-negative shares or values.
 */
export function computeHhi(values: number[]): number {
  const clean = values.filter((v) => Number.isFinite(v) && v > 0);
  const total = clean.reduce((sum, v) => sum + v, 0);
  if (total <= 0) return 0;
  let hhi = 0;
  for (const v of clean) {
    const sharePct = (v / total) * 100;
    hhi += sharePct * sharePct;
  }
  return Math.round(hhi);
}

export function classifyHhiRegime(hhi: number): string {
  if (hhi >= 2500) return 'Highly Concentrated';
  if (hhi >= 1500) return 'Moderately Concentrated';
  return 'Competitive';
}

/**
 * Computes 24h realized volatility (%) and annualized volatility (%) from hourly OHLCV closes.
 * Uses log returns: r_t = ln(C_t / C_{t-1}), stdev * sqrt(24) * 100.
 */
export function computeRealizedVolatilityFromOhlcv(candles: OhlcvCandle[]): {
  realizedVol24hPct: number | null;
  annualizedVolPct: number | null;
} {
  const ordered = [...candles]
    .filter((c) => Number.isFinite(c.timestamp) && Number.isFinite(c.close) && c.close > 0)
    .sort((a, b) => a.timestamp - b.timestamp);

  if (ordered.length < 3) {
    return { realizedVol24hPct: null, annualizedVolPct: null };
  }

  const logReturns: number[] = [];
  for (let i = 1; i < ordered.length; i++) {
    const prev = ordered[i - 1].close;
    const curr = ordered[i].close;
    if (prev > 0 && curr > 0) {
      logReturns.push(Math.log(curr / prev));
    }
  }

  if (logReturns.length < 2) {
    return { realizedVol24hPct: null, annualizedVolPct: null };
  }

  const mean = logReturns.reduce((s, r) => s + r, 0) / logReturns.length;
  const variance =
    logReturns.reduce((s, r) => s + (r - mean) * (r - mean), 0) / (logReturns.length - 1);
  const hourlyStd = Math.sqrt(Math.max(0, variance));

  return {
    realizedVol24hPct: hourlyStd * Math.sqrt(24) * 100,
    annualizedVolPct: hourlyStd * Math.sqrt(24 * 365) * 100,
  };
}

/**
 * Exact discrete Gini coefficient [0, 1] for an array of non-negative balances.
 */
export function computeExactGini(balances: number[]): number | null {
  const clean = balances.filter((b) => Number.isFinite(b) && b >= 0).sort((a, b) => a - b);
  const n = clean.length;
  if (n < 2) return null;
  const total = clean.reduce((s, x) => s + x, 0);
  if (total <= 0) return 0;

  let weightedSum = 0;
  for (let i = 0; i < n; i++) {
    weightedSum += (2 * (i + 1) - n - 1) * clean[i];
  }
  const gini = weightedSum / (n * total);
  return Math.max(0, Math.min(1, gini));
}

/**
 * Lorenz-curve lower-bound Gini coefficient [0, 1] computed from CoinGecko holder
 * distribution buckets (top 10, ranks 11-20, ranks 21-40, and remaining holders).
 */
export function computeLorenzBucketGini(
  holdersCount: number | null,
  buckets: HolderDistributionBuckets,
): number | null {
  if (holdersCount === null || !Number.isFinite(holdersCount) || holdersCount <= 40) {
    return null;
  }
  const top10 = buckets.top10Pct;
  const r11to20 = buckets.rank11to20Pct;
  const r21to40 = buckets.rank21to40Pct;
  const rest = buckets.restPct;

  if (
    top10 === null ||
    r11to20 === null ||
    r21to40 === null ||
    rest === null ||
    top10 < 0 ||
    r11to20 < 0 ||
    r21to40 < 0 ||
    rest < 0
  ) {
    return null;
  }

  const totalPct = top10 + r11to20 + r21to40 + rest;
  if (totalPct <= 0) return null;

  // Ordered poorest -> richest: [rest, 21-40, 11-20, top 10]
  const segments = [
    { popShare: (holdersCount - 40) / holdersCount, wealthShare: rest / totalPct },
    { popShare: 20 / holdersCount, wealthShare: r21to40 / totalPct },
    { popShare: 10 / holdersCount, wealthShare: r11to20 / totalPct },
    { popShare: 10 / holdersCount, wealthShare: top10 / totalPct },
  ];

  // Sort by average wealth per holder ascending to ensure a valid convex Lorenz curve
  segments.sort((a, b) => a.wealthShare / a.popShare - b.wealthShare / b.popShare);

  let cumWealth = 0;
  let areaUnderLorenz = 0;
  for (const seg of segments) {
    const nextCum = cumWealth + seg.wealthShare;
    areaUnderLorenz += 0.5 * seg.popShare * (cumWealth + nextCum);
    cumWealth = nextCum;
  }

  const gini = 1 - 2 * areaUnderLorenz;
  return Math.max(0, Math.min(1, gini));
}

export function computePearsonCorrelation(xs: number[], ys: number[]): number | null {
  if (xs.length !== ys.length || xs.length < 3) return null;
  const n = xs.length;
  const meanX = xs.reduce((s, v) => s + v, 0) / n;
  const meanY = ys.reduce((s, v) => s + v, 0) / n;

  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }

  if (varX <= 0 || varY <= 0) return null;
  const r = cov / Math.sqrt(varX * varY);
  return Math.max(-1, Math.min(1, r));
}

export function computeDexBreakdown(pools: AtlasPool[]): DexBreakdownRow[] {
  const totalVol = pools.reduce((s, p) => s + (p.volume24hUsd ?? 0), 0);
  const totalRes = pools.reduce((s, p) => s + (p.reserveUsd ?? 0), 0);

  const grouped = new Map<DexFamily, AtlasPool[]>();
  for (const fam of DEX_FAMILIES) grouped.set(fam, []);
  for (const pool of pools) {
    grouped.get(pool.dexFamily)?.push(pool);
  }

  const rows: DexBreakdownRow[] = [];
  for (const dexFamily of DEX_FAMILIES) {
    const items = grouped.get(dexFamily) ?? [];
    if (items.length === 0) continue;

    const volume24hUsd = items.reduce((s, p) => s + (p.volume24hUsd ?? 0), 0);
    const reserveUsd = items.reduce((s, p) => s + (p.reserveUsd ?? 0), 0);
    const buys = items.reduce((s, p) => s + p.buys24h, 0);
    const sells = items.reduce((s, p) => s + p.sells24h, 0);
    const effs = items
      .map((p) => p.capitalEfficiency)
      .filter((v): v is number => v !== null && Number.isFinite(v));

    const buyShares = items
      .map((p) => p.buyShare24h)
      .filter((v): v is number => v !== null && Number.isFinite(v));

    rows.push({
      dexFamily,
      poolCount: items.length,
      volume24hUsd,
      reserveUsd,
      volumeSharePct: totalVol > 0 ? (volume24hUsd / totalVol) * 100 : 0,
      liquiditySharePct: totalRes > 0 ? (reserveUsd / totalRes) * 100 : 0,
      weightedEfficiency: reserveUsd > 0 ? volume24hUsd / reserveUsd : null,
      medianEfficiency: median(effs),
      netOrderFlowImbalance: computeOrderFlowImbalance(buys, sells),
      avgBuySharePct:
        buyShares.length > 0
          ? (buyShares.reduce((s, v) => s + v, 0) / buyShares.length) * 100
          : null,
    });
  }

  return rows.sort((a, b) => b.volume24hUsd - a.volume24hUsd);
}

export function computeAgeCohorts(pools: AtlasPool[]): CohortRow[] {
  const totalVol = pools.reduce((s, p) => s + (p.volume24hUsd ?? 0), 0);

  return COHORT_META.map(({ key, label, shortLabel }) => {
    const items = pools.filter((p) => p.ageCohort === key);
    const volume24hUsd = items.reduce((s, p) => s + (p.volume24hUsd ?? 0), 0);
    const reserveUsd = items.reduce((s, p) => s + (p.reserveUsd ?? 0), 0);
    const reserves = items
      .map((p) => p.reserveUsd)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const effs = items
      .map((p) => p.capitalEfficiency)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const buyShares = items
      .map((p) => (p.buyShare24h !== null ? p.buyShare24h * 100 : null))
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const absChanges = items
      .map((p) => (p.priceChange24h !== null ? Math.abs(p.priceChange24h) : null))
      .filter((v): v is number => v !== null && Number.isFinite(v));

    return {
      key,
      label,
      shortLabel,
      poolCount: items.length,
      volume24hUsd,
      volumeSharePct: totalVol > 0 ? (volume24hUsd / totalVol) * 100 : 0,
      reserveUsd,
      medianReserveUsd: median(reserves),
      medianEfficiency: median(effs),
      medianBuySharePct: median(buyShares),
      medianAbsChange24h: median(absChanges),
    };
  });
}

export function buildScatterPoints(
  pools: AtlasPool[],
  enrichments: Record<string, PoolEnrichment>,
): ScatterPoint[] {
  const points: ScatterPoint[] = [];
  for (const pool of pools) {
    const e = enrichments[pool.address];
    if (!e) continue;
    if (
      e.effectiveTop10Pct !== null &&
      e.effectiveGini !== null &&
      e.realizedVol24hPct !== null &&
      Number.isFinite(e.effectiveTop10Pct) &&
      Number.isFinite(e.effectiveGini) &&
      Number.isFinite(e.realizedVol24hPct)
    ) {
      points.push({
        pool,
        enrichment: e,
        top10Pct: e.effectiveTop10Pct,
        gini: e.effectiveGini,
        realizedVol24hPct: e.realizedVol24hPct,
        reserveUsd: pool.reserveUsd ?? 0,
      });
    }
  }
  return points;
}

export function computeMarketSummary(
  pools: AtlasPool[],
  dexRows: DexBreakdownRow[],
  scatterPoints: ScatterPoint[],
  scatterX: 'top10' | 'gini',
): MarketSummary {
  const totalVolume24hUsd = pools.reduce((s, p) => s + (p.volume24hUsd ?? 0), 0);
  const totalReserveUsd = pools.reduce((s, p) => s + (p.reserveUsd ?? 0), 0);
  const effs = pools
    .map((p) => p.capitalEfficiency)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const buys = pools.reduce((s, p) => s + p.buys24h, 0);
  const sells = pools.reduce((s, p) => s + p.sells24h, 0);
  const buyShares = pools
    .map((p) => (p.buyShare24h !== null ? p.buyShare24h * 100 : null))
    .filter((v): v is number => v !== null && Number.isFinite(v));

  const freshCount = pools.filter((p) => p.ageCohort === 'lt6h' || p.ageCohort === 'h6to24').length;
  const freshPoolSharePct = pools.length > 0 ? (freshCount / pools.length) * 100 : 0;

  const dominantVolumeDex =
    dexRows.length > 0 ? [...dexRows].sort((a, b) => b.volume24hUsd - a.volume24hUsd)[0] : null;
  const dominantLiquidityDex =
    dexRows.length > 0 ? [...dexRows].sort((a, b) => b.reserveUsd - a.reserveUsd)[0] : null;

  const xs = scatterPoints.map((pt) => (scatterX === 'top10' ? pt.top10Pct : pt.gini));
  const ys = scatterPoints.map((pt) => pt.realizedVol24hPct);

  return {
    poolCount: pools.length,
    totalVolume24hUsd,
    totalReserveUsd,
    aggregateEfficiency: totalReserveUsd > 0 ? totalVolume24hUsd / totalReserveUsd : null,
    medianEfficiency: median(effs),
    volumeHhi: computeHhi(dexRows.map((d) => d.volume24hUsd)),
    liquidityHhi: computeHhi(dexRows.map((d) => d.reserveUsd)),
    dominantVolumeDex,
    dominantLiquidityDex,
    netOrderFlowImbalance: computeOrderFlowImbalance(buys, sells),
    medianBuySharePct: median(buyShares),
    freshPoolSharePct,
    enrichedCount: scatterPoints.length,
    concentrationVolCorrelation: computePearsonCorrelation(xs, ys),
  };
}

const EXCLUDED_BASE_MINTS = new Set([
  'So11111111111111111111111111111111111111112', // Wrapped SOL
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
]);

export function selectDiverseEnrichmentCandidates(
  pools: AtlasPool[],
  alreadyEnriched: Record<string, PoolEnrichment>,
  count: number,
): AtlasPool[] {
  const baseEligible = pools.filter(
    (p) =>
      !alreadyEnriched[p.address] &&
      p.baseMint &&
      !EXCLUDED_BASE_MINTS.has(p.baseMint) &&
      p.reserveUsd !== null &&
      p.reserveUsd >= 1_000,
  );
  if (baseEligible.length === 0) return [];

  const liquid = baseEligible.filter((p) => (p.reserveUsd ?? 0) >= 10_000);
  const unenriched = liquid.length >= count ? liquid : baseEligible;

  // Prefer long-tail pools >= 6h old (so 24h OHLCV has enough hourly candles) sorted by volume
  const seasoned = unenriched.filter((p) => p.ageHours === null || p.ageHours >= 6);
  const candidatePool = seasoned.length >= count ? seasoned : unenriched;

  const picked: AtlasPool[] = [];
  const usedMints = new Set<string>();
  const usedAddrs = new Set<string>();

  const sorted = [...candidatePool].sort((a, b) => (b.volume24hUsd ?? 0) - (a.volume24hUsd ?? 0));

  for (const fam of DEX_FAMILIES) {
    if (picked.length >= count) break;
    const match = sorted.find(
      (p) => p.dexFamily === fam && !usedMints.has(p.baseMint) && !usedAddrs.has(p.address),
    );
    if (match) {
      picked.push(match);
      usedMints.add(match.baseMint);
      usedAddrs.add(match.address);
    }
  }

  for (const p of sorted) {
    if (picked.length >= count) break;
    if (!usedMints.has(p.baseMint) && !usedAddrs.has(p.address)) {
      picked.push(p);
      usedMints.add(p.baseMint);
      usedAddrs.add(p.address);
    }
  }

  return picked;
}
