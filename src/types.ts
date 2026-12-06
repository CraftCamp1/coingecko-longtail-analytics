export type ApiTier = 'public' | 'demo' | 'pro';

export interface ApiSettings {
  tier: ApiTier;
  apiKey: string;
  solanaRpcUrl: string;
}

export type FeedSource = 'trending' | 'top' | 'new';

export type DexFamily = 'Raydium' | 'PumpSwap' | 'Meteora' | 'Orca' | 'Other';

export type AgeCohortKey = 'lt6h' | 'h6to24' | 'd1to7' | 'd7to30' | 'gt30d' | 'unknown';

export interface AtlasPool {
  id: string;
  address: string;
  name: string;
  baseSymbol: string;
  quoteSymbol: string;
  baseMint: string;
  quoteMint: string;
  baseImageUrl: string | null;
  dexId: string;
  dexName: string;
  dexFamily: DexFamily;
  sources: FeedSource[];
  priceUsd: number | null;
  reserveUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  volume1hUsd: number | null;
  priceChange1h: number | null;
  priceChange24h: number | null;
  buys1h: number;
  sells1h: number;
  buys24h: number;
  sells24h: number;
  txCount24h: number;
  uniqueTraders24h: number | null;
  poolCreatedAt: string | null;
  ageHours: number | null;
  ageCohort: AgeCohortKey;
  capitalEfficiency: number | null;
  orderFlowImbalance: number | null;
  buyShare24h: number | null;
}

export interface OhlcvCandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface HolderDistributionBuckets {
  top10Pct: number | null;
  rank11to20Pct: number | null;
  rank21to40Pct: number | null;
  restPct: number | null;
}

export interface TokenInfoEnrichment {
  mintAddress: string;
  name: string | null;
  symbol: string | null;
  gtScore: number | null;
  holdersCount: number | null;
  buckets: HolderDistributionBuckets;
  developerHoldingPct: number | null;
  websites: string[];
  twitterHandle: string | null;
}

export interface SolanaMintRpcAudit {
  mintAddress: string;
  supplyRaw: string | null;
  supplyUi: number | null;
  decimals: number | null;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  source: 'solana-rpc' | 'unavailable';
  error?: string;
}

export interface LargestAccountEntry {
  address: string;
  uiAmount: number;
  sharePct: number | null;
}

export interface RpcConcentrationAudit {
  mintAddress: string;
  topAccounts: LargestAccountEntry[];
  top10SharePct: number | null;
  giniTop20: number | null;
  source: 'solana-rpc' | 'skipped-publicnode' | 'unavailable';
  error?: string;
}

export interface PoolEnrichment {
  poolAddress: string;
  mintAddress: string;
  candles: OhlcvCandle[];
  realizedVol24hPct: number | null;
  annualizedVolPct: number | null;
  tokenInfo: TokenInfoEnrichment | null;
  rpcMint: SolanaMintRpcAudit | null;
  rpcHolders: RpcConcentrationAudit | null;
  effectiveTop10Pct: number | null;
  effectiveGini: number | null;
  concentrationSource: 'solana-rpc' | 'coingecko-holders' | 'unavailable';
  fetchedAt: string;
}

export interface DexBreakdownRow {
  dexFamily: DexFamily;
  poolCount: number;
  volume24hUsd: number;
  reserveUsd: number;
  volumeSharePct: number;
  liquiditySharePct: number;
  weightedEfficiency: number | null;
  medianEfficiency: number | null;
  netOrderFlowImbalance: number | null;
  avgBuySharePct: number | null;
}

export interface CohortRow {
  key: AgeCohortKey;
  label: string;
  shortLabel: string;
  poolCount: number;
  volume24hUsd: number;
  volumeSharePct: number;
  reserveUsd: number;
  medianReserveUsd: number | null;
  medianEfficiency: number | null;
  medianBuySharePct: number | null;
  medianAbsChange24h: number | null;
}

export interface ScatterPoint {
  pool: AtlasPool;
  enrichment: PoolEnrichment;
  top10Pct: number;
  gini: number;
  realizedVol24hPct: number;
  reserveUsd: number;
}

export interface MarketSummary {
  poolCount: number;
  totalVolume24hUsd: number;
  totalReserveUsd: number;
  aggregateEfficiency: number | null;
  medianEfficiency: number | null;
  volumeHhi: number;
  liquidityHhi: number;
  dominantVolumeDex: DexBreakdownRow | null;
  dominantLiquidityDex: DexBreakdownRow | null;
  netOrderFlowImbalance: number | null;
  medianBuySharePct: number | null;
  freshPoolSharePct: number;
  enrichedCount: number;
  concentrationVolCorrelation: number | null;
}

export type SortKey = 'volume' | 'reserve' | 'efficiency' | 'imbalance' | 'age';

export interface UrlFilterState {
  feed: 'all' | FeedSource;
  dex: 'all' | DexFamily;
  cohort: 'all' | AgeCohortKey;
  minLiquidity: number;
  scatterX: 'top10' | 'gini';
  sortBy: SortKey;
  selectedPool: string | null;
  search: string;
}
