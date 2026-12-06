import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearSolanaRpcCache,
  fetchSolanaLargestAccountsAudit,
  fetchSolanaMintAudit,
  parseMintSupplyUi,
} from './solanaRpc';

describe('solanaRpc client', () => {
  beforeEach(() => {
    clearSolanaRpcCache();
  });

  it('parses live getAccountInfo jsonParsed SPL mint supply and authorities', async () => {
    const fakeFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          result: {
            value: {
              data: {
                parsed: {
                  info: {
                    mintAuthority: null,
                    freezeAuthority: 'FreezeAuth111111111111111111111111',
                    decimals: 6,
                    supply: '1000000000000',
                  },
                },
              },
            },
          },
        }),
        { status: 200 },
      ),
    );

    const audit = await fetchSolanaMintAudit(
      'MintAddr111',
      'https://solana-rpc.publicnode.com',
      fakeFetch as unknown as typeof fetch,
    );

    expect(audit.source).toBe('solana-rpc');
    expect(audit.mintAuthority).toBeNull();
    expect(audit.freezeAuthority).toBe('FreezeAuth111111111111111111111111');
    expect(audit.supplyUi).toBe(1_000_000);
    expect(parseMintSupplyUi('5000000', 5)).toBe(50);
  });

  it('skips getTokenLargestAccounts on publicnode by default to avoid 403 console errors', async () => {
    const fakeFetch = vi.fn();
    const res = await fetchSolanaLargestAccountsAudit(
      'MintAddr111',
      'https://solana-rpc.publicnode.com',
      1_000_000,
      { fetchImpl: fakeFetch as unknown as typeof fetch },
    );
    expect(res.source).toBe('skipped-publicnode');
    expect(fakeFetch).not.toHaveBeenCalled();
  });

  it('computes exact top-10 supply share and Gini from getTokenLargestAccounts on custom indexed RPC', async () => {
    const fakeFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          result: {
            value: [
              { address: 'Acc1', uiAmount: 400 },
              { address: 'Acc2', uiAmount: 200 },
              { address: 'Acc3', uiAmount: 100 },
              { address: 'Acc4', uiAmount: 50 },
            ],
          },
        }),
        { status: 200 },
      ),
    );

    const res = await fetchSolanaLargestAccountsAudit(
      'MintAddr222',
      'https://mainnet.helius-rpc.com/?api-key=demo',
      1000,
      { fetchImpl: fakeFetch as unknown as typeof fetch },
    );

    expect(res.source).toBe('solana-rpc');
    expect(res.topAccounts).toHaveLength(4);
    expect(res.top10SharePct).toBeCloseTo(75, 5);
    expect(res.giniTop20).not.toBeNull();
    expect(res.giniTop20!).toBeGreaterThan(0.3);
  });
});
