import { describe, expect, it } from 'vitest';
import {
  mergeFeedPools,
  normalizeOhlcvPayload,
  normalizePoolsPayload,
  normalizeTokenInfoPayload,
} from './normalize';

describe('GeckoTerminal JSON:API parsers', () => {
  it('normalizes pools and merges multi-feed duplicates cleanly', () => {
    const now = Date.parse('2026-12-06T12:00:00Z');
    const payload = {
      data: [
        {
          id: 'solana_poolA',
          type: 'pool',
          attributes: {
            address: 'poolA',
            name: 'BONK / SOL',
            base_token_price_usd: '0.000025',
            reserve_in_usd: '250000',
            fdv_usd: '2000000',
            volume_usd: { h24: '500000', h1: '40000' },
            price_change_percentage: { h1: '3.2', h24: '18.5' },
            transactions: {
              h1: { buys: 40, sells: 20 },
              h24: { buys: 800, sells: 200, unique_traders: 410 },
            },
            pool_created_at: '2026-12-06T08:00:00Z',
          },
          relationships: {
            base_token: { data: { id: 'solana_DezMint', type: 'token' } },
            quote_token: { data: { id: 'solana_So111', type: 'token' } },
            dex: { data: { id: 'pumpswap', type: 'dex' } },
          },
        },
      ],
      included: [
        {
          id: 'solana_DezMint',
          type: 'token',
          attributes: { symbol: 'BONK', address: 'DezMint' },
        },
        {
          id: 'solana_So111',
          type: 'token',
          attributes: { symbol: 'SOL', address: 'So111' },
        },
        {
          id: 'pumpswap',
          type: 'dex',
          attributes: { name: 'PumpSwap' },
        },
      ],
    };

    const trending = normalizePoolsPayload(payload, 'trending', now);
    const top = normalizePoolsPayload(payload, 'top', now);
    const merged = mergeFeedPools([trending, top]);

    expect(merged).toHaveLength(1);
    expect(merged[0].dexFamily).toBe('PumpSwap');
    expect(merged[0].sources).toEqual(['trending', 'top']);
    expect(merged[0].ageHours).toBeCloseTo(4, 3);
    expect(merged[0].ageCohort).toBe('lt6h');
    expect(merged[0].capitalEfficiency).toBeCloseTo(2, 5);
    expect(merged[0].orderFlowImbalance).toBeCloseTo(0.6, 5);
  });

  it('sorts OHLCV candles chronologically ascending', () => {
    const candles = normalizeOhlcvPayload({
      data: {
        attributes: {
          ohlcv_list: [
            [2000, 1.1, 1.2, 1.0, 1.15, 500],
            [1000, 1.0, 1.1, 0.95, 1.1, 400],
          ],
        },
      },
    });
    expect(candles).toHaveLength(2);
    expect(candles[0].timestamp).toBe(1000);
    expect(candles[1].timestamp).toBe(2000);
  });

  it('extracts holder distribution buckets from token info payload', () => {
    const info = normalizeTokenInfoPayload({
      data: {
        id: 'solana_DezMint',
        type: 'token',
        attributes: {
          address: 'DezMint',
          name: 'Bonk',
          symbol: 'BONK',
          gt_score: 75.5,
          developer_holding_percentage: '1.2',
          holders: {
            count: 500000,
            distribution_percentage: {
              top_10: '40.5',
              '11_20': '10.0',
              '21_40': '12.5',
              rest: '37.0',
            },
          },
          websites: ['https://bonkcoin.com'],
        },
      },
    });
    expect(info?.holdersCount).toBe(500000);
    expect(info?.buckets.top10Pct).toBeCloseTo(40.5);
    expect(info?.buckets.restPct).toBeCloseTo(37.0);
    expect(info?.developerHoldingPct).toBeCloseTo(1.2);
  });
});
