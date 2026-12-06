import { describe, expect, it } from 'vitest';
import { DEFAULT_URL_STATE, parseUrlState, serializeUrlState } from './urlState';
import {
  generateInsightCardSvg,
  generateInsightMarkdown,
  generatePoolsCsv,
} from './exportInsight';
import type { AtlasPool, CohortRow, DexBreakdownRow, MarketSummary } from '../types';

const SAMPLE_POOL: AtlasPool = {
  id: 'solana_p1',
  address: 'PoolAddr111',
  name: 'WIF / SOL',
  baseSymbol: 'WIF',
  quoteSymbol: 'SOL',
  baseMint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
  quoteMint: 'So11111111111111111111111111111111111111112',
  baseImageUrl: null,
  dexId: 'raydium',
  dexName: 'Raydium',
  dexFamily: 'Raydium',
  sources: ['trending', 'top'],
  priceUsd: 2.15,
  reserveUsd: 500_000,
  fdvUsd: 2_100_000_000,
  marketCapUsd: 2_100_000_000,
  volume24hUsd: 1_500_000,
  volume1hUsd: 120_000,
  priceChange1h: 1.5,
  priceChange24h: 8.4,
  buys1h: 120,
  sells1h: 80,
  buys24h: 2200,
  sells24h: 1800,
  txCount24h: 4000,
  uniqueTraders24h: 1100,
  poolCreatedAt: '2026-01-01T00:00:00Z',
  ageHours: 2400,
  ageCohort: 'gt30d',
  capitalEfficiency: 3.0,
  orderFlowImbalance: 0.1,
  buyShare24h: 0.55,
};

const SAMPLE_DEX: DexBreakdownRow[] = [
  {
    dexFamily: 'Raydium',
    poolCount: 1,
    volume24hUsd: 1_500_000,
    reserveUsd: 500_000,
    volumeSharePct: 100,
    liquiditySharePct: 100,
    weightedEfficiency: 3,
    medianEfficiency: 3,
    netOrderFlowImbalance: 0.1,
    avgBuySharePct: 55,
  },
];

const SAMPLE_COHORTS: CohortRow[] = [
  {
    key: 'gt30d',
    label: '> 30 Days (Seasoned)',
    shortLabel: '>30d',
    poolCount: 1,
    volume24hUsd: 1_500_000,
    volumeSharePct: 100,
    reserveUsd: 500_000,
    medianReserveUsd: 500_000,
    medianEfficiency: 3,
    medianBuySharePct: 55,
    medianAbsChange24h: 8.4,
  },
];

const SAMPLE_SUMMARY: MarketSummary = {
  poolCount: 1,
  totalVolume24hUsd: 1_500_000,
  totalReserveUsd: 500_000,
  aggregateEfficiency: 3,
  medianEfficiency: 3,
  volumeHhi: 10000,
  liquidityHhi: 10000,
  dominantVolumeDex: SAMPLE_DEX[0],
  dominantLiquidityDex: SAMPLE_DEX[0],
  netOrderFlowImbalance: 0.1,
  medianBuySharePct: 55,
  freshPoolSharePct: 0,
  enrichedCount: 1,
  concentrationVolCorrelation: null,
};

describe('urlState & shareable insight exports', () => {
  it('round-trips URL permalink state cleanly', () => {
    const state = {
      ...DEFAULT_URL_STATE,
      feed: 'trending' as const,
      dex: 'Raydium' as const,
      cohort: 'lt6h' as const,
      minLiquidity: 50_000,
      scatterX: 'gini' as const,
      sortBy: 'efficiency' as const,
      selectedPool: 'PoolAddr111',
      search: 'WIF',
    };
    const qs = serializeUrlState(state);
    expect(parseUrlState(qs)).toEqual(state);
    expect(serializeUrlState(DEFAULT_URL_STATE)).toBe('');
  });

  it('generates valid SVG insight card, Markdown brief, and CSV export', () => {
    const svg = generateInsightCardSvg({
      summary: SAMPLE_SUMMARY,
      dexRows: SAMPLE_DEX,
      cohorts: SAMPLE_COHORTS,
      topEfficientPool: SAMPLE_POOL,
      snapshotAt: '2026-12-06T16:00:00Z',
      filterLabel: 'All Feeds',
    });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('LONGTAIL ATLAS');
    expect(svg).toContain('Raydium captures 100.0%');
    expect(svg).toContain('Powered by CoinGecko API');

    const md = generateInsightMarkdown({
      summary: SAMPLE_SUMMARY,
      dexRows: SAMPLE_DEX,
      cohorts: SAMPLE_COHORTS,
      scatterPoints: [],
      snapshotAt: '2026-12-06T16:00:00Z',
      permalink: 'https://craftcamp1.github.io/coingecko-longtail-analytics/',
      filterLabel: 'All Feeds',
    });
    expect(md).toContain('# LongTail Atlas');
    expect(md).toContain('| Raydium |');

    const csv = generatePoolsCsv([SAMPLE_POOL], {});
    expect(csv.split('\n')).toHaveLength(2);
    expect(csv).toContain('PoolAddr111');
    expect(csv).toContain('trending|top');
  });
});
