import type {
  LargestAccountEntry,
  RpcConcentrationAudit,
  SolanaMintRpcAudit,
} from '../types';
import { computeExactGini } from './analytics';

interface RpcAccountResponse {
  result?: {
    value?: {
      data?: {
        parsed?: {
          info?: {
            mintAuthority?: string | null;
            freezeAuthority?: string | null;
            decimals?: number;
            supply?: string;
          };
        };
      };
    } | null;
  };
  error?: { message?: string };
}

interface RpcLargestAccountsResponse {
  result?: {
    value?: Array<{
      address?: string;
      amount?: string;
      decimals?: number;
      uiAmount?: number | null;
      uiAmountString?: string;
    }>;
  };
  error?: { message?: string };
}

const mintCache = new Map<string, SolanaMintRpcAudit>();
const largestCache = new Map<string, RpcConcentrationAudit>();

export function isIndexedMethodsBlockedPublicNode(rpcUrl: string): boolean {
  const lower = rpcUrl.toLowerCase();
  return lower.includes('publicnode.com');
}

export function parseMintSupplyUi(supplyRaw: string | null, decimals: number | null): number | null {
  if (!supplyRaw || decimals === null || !Number.isFinite(decimals)) return null;
  const rawNum = Number(supplyRaw);
  if (!Number.isFinite(rawNum) || rawNum < 0) return null;
  return rawNum / Math.pow(10, decimals);
}

/**
 * Live read-only Solana JSON-RPC getAccountInfo (jsonParsed) for SPL supply,
 * decimals, Mint Authority, and Freeze Authority. Works with $0 on publicnode.
 */
export async function fetchSolanaMintAudit(
  mintAddress: string,
  rpcUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SolanaMintRpcAudit> {
  const cacheKey = `${rpcUrl}:${mintAddress}`;
  const cached = mintCache.get(cacheKey);
  if (cached) return cached;

  try {
    const response = await fetchImpl(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getAccountInfo',
        params: [mintAddress, { encoding: 'jsonParsed' }],
      }),
    });

    if (!response.ok) {
      return {
        mintAddress,
        supplyRaw: null,
        supplyUi: null,
        decimals: null,
        mintAuthority: null,
        freezeAuthority: null,
        source: 'unavailable',
        error: `Solana RPC HTTP ${response.status}`,
      };
    }

    const payload = (await response.json()) as RpcAccountResponse;
    const info = payload.result?.value?.data?.parsed?.info;
    if (!info) {
      return {
        mintAddress,
        supplyRaw: null,
        supplyUi: null,
        decimals: null,
        mintAuthority: null,
        freezeAuthority: null,
        source: 'unavailable',
        error: payload.error?.message ?? 'SPL mint info unavailable on RPC',
      };
    }

    const decimals = typeof info.decimals === 'number' ? info.decimals : null;
    const supplyRaw = typeof info.supply === 'string' ? info.supply : null;
    const result: SolanaMintRpcAudit = {
      mintAddress,
      supplyRaw,
      supplyUi: parseMintSupplyUi(supplyRaw, decimals),
      decimals,
      mintAuthority: info.mintAuthority ?? null,
      freezeAuthority: info.freezeAuthority ?? null,
      source: 'solana-rpc',
    };

    mintCache.set(cacheKey, result);
    return result;
  } catch (err) {
    return {
      mintAddress,
      supplyRaw: null,
      supplyUi: null,
      decimals: null,
      mintAuthority: null,
      freezeAuthority: null,
      source: 'unavailable',
      error: err instanceof Error ? err.message : 'Solana RPC request failed',
    };
  }
}

/**
 * Live Solana JSON-RPC getTokenLargestAccounts for exact top-20 holder balances,
 * top-10 supply share, and account-level Gini coefficient.
 * Publicnode restricts indexed RPC methods with HTTP 403; on default publicnode
 * we skip the call (unless force=true) to avoid browser 403 console noise and
 * rely on CoinGecko's verified 4-bucket holder distribution instead.
 */
export async function fetchSolanaLargestAccountsAudit(
  mintAddress: string,
  rpcUrl: string,
  supplyUi: number | null,
  options: { force?: boolean; fetchImpl?: typeof fetch } = {},
): Promise<RpcConcentrationAudit> {
  if (!options.force && isIndexedMethodsBlockedPublicNode(rpcUrl)) {
    return {
      mintAddress,
      topAccounts: [],
      top10SharePct: null,
      giniTop20: null,
      source: 'skipped-publicnode',
      error: 'Custom indexed Solana RPC (Helius/QuickNode/Alchemy) enables direct getTokenLargestAccounts.',
    };
  }

  const cacheKey = `${rpcUrl}:${mintAddress}`;
  const cached = largestCache.get(cacheKey);
  if (cached) return cached;

  const fetchImpl = options.fetchImpl ?? fetch;

  try {
    const response = await fetchImpl(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'getTokenLargestAccounts',
        params: [mintAddress],
      }),
    });

    if (!response.ok) {
      return {
        mintAddress,
        topAccounts: [],
        top10SharePct: null,
        giniTop20: null,
        source: 'unavailable',
        error: `Solana RPC HTTP ${response.status}`,
      };
    }

    const payload = (await response.json()) as RpcLargestAccountsResponse;
    const rawValues = payload.result?.value;
    if (!Array.isArray(rawValues) || rawValues.length === 0) {
      return {
        mintAddress,
        topAccounts: [],
        top10SharePct: null,
        giniTop20: null,
        source: 'unavailable',
        error: payload.error?.message ?? 'No largest accounts returned',
      };
    }

    const topAccounts: LargestAccountEntry[] = rawValues
      .map((item) => {
        const uiAmount =
          typeof item.uiAmount === 'number' && Number.isFinite(item.uiAmount)
            ? item.uiAmount
            : item.uiAmountString
              ? Number(item.uiAmountString)
              : 0;
        const cleanAmount = Number.isFinite(uiAmount) && uiAmount >= 0 ? uiAmount : 0;
        return {
          address: item.address ?? '',
          uiAmount: cleanAmount,
          sharePct: supplyUi && supplyUi > 0 ? (cleanAmount / supplyUi) * 100 : null,
        };
      })
      .filter((entry) => entry.address !== '')
      .sort((a, b) => b.uiAmount - a.uiAmount);

    const top10Sum = topAccounts.slice(0, 10).reduce((s, a) => s + a.uiAmount, 0);
    const top10SharePct =
      supplyUi && supplyUi > 0 ? Math.min(100, (top10Sum / supplyUi) * 100) : null;
    const giniTop20 = computeExactGini(topAccounts.map((a) => a.uiAmount));

    const result: RpcConcentrationAudit = {
      mintAddress,
      topAccounts,
      top10SharePct,
      giniTop20,
      source: 'solana-rpc',
    };

    largestCache.set(cacheKey, result);
    return result;
  } catch (err) {
    return {
      mintAddress,
      topAccounts: [],
      top10SharePct: null,
      giniTop20: null,
      source: 'unavailable',
      error: err instanceof Error ? err.message : 'Solana RPC request failed',
    };
  }
}

export function clearSolanaRpcCache(): void {
  mintCache.clear();
  largestCache.clear();
}
