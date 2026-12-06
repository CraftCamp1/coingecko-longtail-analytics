import { describe, expect, it } from 'vitest';
import {
  classifyAgeCohort,
  classifyHhiRegime,
  computeAgeCohorts,
  computeBuyShare,
  computeCapitalEfficiency,
  computeDexBreakdown,
  computeExactGini,
  computeHhi,
  computeLorenzBucketGini,
  computeOrderFlowImbalance,
  computePearsonCorrelation,
  computeRealizedVolatilityFromOhlcv,
  normalizeDexFamily,
} from './analytics';
import type { AtlasPool, OhlcvCandle } from '../types';

function makePool(overrides: Partial<AtlasPool> = {}): AtlasPool {
  return {
    id: 'solana_pool1',
    address: 'pool1',
    name: 'BONK / SOL',
    baseSymbol: 'BONK',
    quoteSymbol: 'SOL',
    baseMint: 'mint1',
    quoteMint: 'So11111111111111111111111111111111111111112',
    baseImageUrl: null,
    dexId: 'raydium-clmm',
    dexName: 'Raydium (CLMM)',
    dexFamily: 'Raydium',
    sources: ['trending'],
    priceUsd: 0.00002,
    reserveUsd: 100_000,
    fdvUsd: 1_000_000,
    marketCapUsd: 900_000,
    volume24hUsd: 250_000,
    volume1hUsd: 25_000,
    priceChange1h: 2.5,
    priceChange24h: 12.0,
    buys1h: 60,
    sells1h: 40,
    buys24h: 600,
    sells24h: 400,
    txCount24h: 1000,
    uniqueTraders24h: 350,
    poolCreatedAt: '2026-12-01T00:00:00Z',
    ageHours: 120,
    ageCohort: 'd1to7',
    capitalEfficiency: 2.5,
    orderFlowImbalance: 0.2,
    buyShare24h: 0.6,
    ...overrides,
  };
}

describe('analytics math', () => {
  it('normalizes Solana DEX IDs into major families', () => {
    expect(normalizeDexFamily('raydium-clmm')).toBe('Raydium');
    expect(normalizeDexFamily('pumpswap')).toBe('PumpSwap');
    expect(normalizeDexFamily('meteora-damm-v2')).toBe('Meteora');
    expect(normalizeDexFamily('orca')).toBe('Orca');
    expect(normalizeDexFamily('pancakeswap-v3-solana')).toBe('Other');
  });

  it('classifies pool age survival cohorts accurately', () => {
    expect(classifyAgeCohort(2.5)).toBe('lt6h');
    expect(classifyAgeCohort(12)).toBe('h6to24');
    expect(classifyAgeCohort(72)).toBe('d1to7');
    expect(classifyAgeCohort(24 * 15)).toBe('d7to30');
    expect(classifyAgeCohort(24 * 90)).toBe('gt30d');
    expect(classifyAgeCohort(null)).toBe('unknown');
  });

  it('computes capital efficiency and order-flow imbalance with boundary guards', () => {
    expect(computeCapitalEfficiency(500_000, 100_000)).toBeCloseTo(5.0);
    expect(computeCapitalEfficiency(500_000, 0)).toBeNull();
    expect(computeCapitalEfficiency(500_000, 50)).toBeNull();
    expect(computeCapitalEfficiency(null, 100_000)).toBeNull();

    expect(computeOrderFlowImbalance(75, 25)).toBeCloseTo(0.5);
    expect(computeOrderFlowImbalance(20, 80)).toBeCloseTo(-0.6);
    expect(computeOrderFlowImbalance(0, 0)).toBeNull();
    expect(computeBuyShare(75, 25)).toBeCloseTo(0.75);
  });

  it('computes Herfindahl-Hirschman Index (HHI) and concentration regimes', () => {
    expect(computeHhi([100])).toBe(10000);
    expect(computeHhi([50, 50])).toBe(5000);
    expect(computeHhi([25, 25, 25, 25])).toBe(2500);
    expect(computeHhi([10, 10, 10, 10, 10, 10, 10, 10, 10, 10])).toBe(1000);
    expect(classifyHhiRegime(3200)).toBe('Highly Concentrated');
    expect(classifyHhiRegime(1800)).toBe('Moderately Concentrated');
    expect(classifyHhiRegime(1200)).toBe('Competitive');
  });

  it('computes exact discrete Gini coefficient', () => {
    expect(computeExactGini([10, 10, 10, 10])).toBeCloseTo(0, 6);
    // Extreme inequality: 9 zeros and 1 holder with 100 -> G = (n-1)/n = 0.9
    expect(computeExactGini([0, 0, 0, 0, 0, 0, 0, 0, 0, 100])).toBeCloseTo(0.9, 6);
    expect(computeExactGini([100])).toBeNull();
  });

  it('computes Lorenz 4-bucket Gini from CoinGecko holder distribution', () => {
    // Real BONK shape: ~1M holders, top 10 = 40.78%, 11-20 = 9.77%, 21-40 = 11.35%, rest = 38.10%
    const gini = computeLorenzBucketGini(1_015_218, {
      top10Pct: 40.7751,
      rank11to20Pct: 9.768,
      rank21to40Pct: 11.3532,
      restPct: 38.1037,
    });
    expect(gini).not.toBeNull();
    expect(gini!).toBeGreaterThan(0.6);
    expect(gini!).toBeLessThan(0.64);
    expect(
      computeLorenzBucketGini(20, {
        top10Pct: 50,
        rank11to20Pct: 20,
        rank21to40Pct: 20,
        restPct: 10,
      }),
    ).toBeNull();
  });

  it('computes 24h realized volatility from unsorted hourly OHLCV candles', () => {
    const candles: OhlcvCandle[] = [
      { timestamp: 400, open: 100, high: 112, low: 98, close: 110, volume: 10 },
      { timestamp: 100, open: 100, high: 105, low: 99, close: 100, volume: 10 },
      { timestamp: 300, open: 105, high: 106, low: 99, close: 100, volume: 10 },
      { timestamp: 200, open: 100, high: 110, low: 100, close: 108, volume: 10 },
    ];
    const vol = computeRealizedVolatilityFromOhlcv(candles);
    expect(vol.realizedVol24hPct).not.toBeNull();
    expect(vol.realizedVol24hPct!).toBeGreaterThan(10);
    expect(vol.annualizedVolPct!).toBeGreaterThan(vol.realizedVol24hPct!);
  });

  it('computes Pearson correlation accurately', () => {
    expect(computePearsonCorrelation([1, 2, 3, 4], [2, 4, 6, 8])).toBeCloseTo(1, 6);
    expect(computePearsonCorrelation([1, 2, 3, 4], [8, 6, 4, 2])).toBeCloseTo(-1, 6);
    expect(computePearsonCorrelation([1, 2], [2, 4])).toBeNull();
  });

  it('aggregates DEX breakdown and age survival cohorts', () => {
    const pools = [
      makePool({ address: 'p1', dexFamily: 'Raydium', volume24hUsd: 300_000, reserveUsd: 100_000, ageCohort: 'lt6h' }),
      makePool({ address: 'p2', dexFamily: 'PumpSwap', volume24hUsd: 700_000, reserveUsd: 100_000, ageCohort: 'gt30d' }),
    ];
    const dex = computeDexBreakdown(pools);
    expect(dex[0].dexFamily).toBe('PumpSwap');
    expect(dex[0].volumeSharePct).toBeCloseTo(70, 5);
    expect(dex[0].liquiditySharePct).toBeCloseTo(50, 5);

    const cohorts = computeAgeCohorts(pools);
    const lt6 = cohorts.find((c) => c.key === 'lt6h')!;
    const gt30 = cohorts.find((c) => c.key === 'gt30d')!;
    expect(lt6.poolCount).toBe(1);
    expect(lt6.volumeSharePct).toBeCloseTo(30, 5);
    expect(gt30.poolCount).toBe(1);
    expect(gt30.volumeSharePct).toBeCloseTo(70, 5);
  });
});
