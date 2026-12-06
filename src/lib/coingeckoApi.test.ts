import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildEndpointRequest,
  clearApiCache,
  fetchCoinGeckoJson,
  RateLimitError,
} from './coingeckoApi';
import type { ApiSettings } from '../types';

const PUBLIC_SETTINGS: ApiSettings = {
  tier: 'public',
  apiKey: '',
  solanaRpcUrl: 'https://solana-rpc.publicnode.com',
};

describe('coingeckoApi routing & rate limit handling', () => {
  beforeEach(() => {
    clearApiCache();
  });

  it('routes public, demo, and pro tiers to the right base URL and auth header', () => {
    const pub = buildEndpointRequest('/networks/solana/pools', PUBLIC_SETTINGS);
    expect(pub.url).toBe('https://api.geckoterminal.com/api/v2/networks/solana/pools');
    expect(pub.headers['x-cg-demo-api-key']).toBeUndefined();

    const demo = buildEndpointRequest('/networks/solana/pools', {
      ...PUBLIC_SETTINGS,
      tier: 'demo',
      apiKey: 'CG-demo-123',
    });
    expect(demo.url).toBe('https://api.coingecko.com/api/v3/onchain/networks/solana/pools');
    expect(demo.headers['x-cg-demo-api-key']).toBe('CG-demo-123');

    const pro = buildEndpointRequest('/networks/solana/pools', {
      ...PUBLIC_SETTINGS,
      tier: 'pro',
      apiKey: 'CG-pro-999',
    });
    expect(pro.url).toBe('https://pro-api.coingecko.com/api/v3/onchain/networks/solana/pools');
    expect(pro.headers['x-cg-pro-api-key']).toBe('CG-pro-999');
  });

  it('throws RateLimitError with retry-after on HTTP 429', async () => {
    const fakeFetch = vi.fn(async () =>
      new Response('Too many requests', {
        status: 429,
        headers: { 'retry-after': '12' },
      }),
    );

    await expect(
      fetchCoinGeckoJson('/networks/solana/pools', PUBLIC_SETTINGS, {
        fetchImpl: fakeFetch as unknown as typeof fetch,
      }),
    ).rejects.toBeInstanceOf(RateLimitError);

    const cors429Fetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(
      fetchCoinGeckoJson('/networks/solana/pools/cors429', PUBLIC_SETTINGS, {
        fetchImpl: cors429Fetch as unknown as typeof fetch,
      }),
    ).rejects.toBeInstanceOf(RateLimitError);
  });
});
