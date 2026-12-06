import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AgeCohortKey,
  ApiSettings,
  AtlasPool,
  DexFamily,
  FeedSource,
  PoolEnrichment,
  SortKey,
  UrlFilterState,
} from './types';
import {
  buildScatterPoints,
  classifyHhiRegime,
  computeAgeCohorts,
  computeDexBreakdown,
  computeLorenzBucketGini,
  computeMarketSummary,
  computeRealizedVolatilityFromOhlcv,
  DEX_COLORS,
  DEX_FAMILIES,
  selectDiverseEnrichmentCandidates,
} from './lib/analytics';
import {
  fetchNewSolanaPoolsFeed,
  fetchPoolHourlyOhlcv,
  fetchSolanaMarketUniverse,
  fetchTokenHolderInfo,
  loadApiSettings,
  saveApiSettings,
} from './lib/coingeckoApi';
import { mergeFeedPools } from './lib/normalize';
import {
  clearSolanaRpcCache,
  fetchSolanaLargestAccountsAudit,
  fetchSolanaMintAudit,
} from './lib/solanaRpc';
import { parseUrlState, serializeUrlState } from './lib/urlState';
import {
  formatAgeHours,
  formatGini,
  formatMultiple,
  formatPct,
  formatUsd,
} from './lib/format';
import { DexBreakdownChart } from './components/DexBreakdownChart';
import { EfficiencyFlowChart } from './components/EfficiencyFlowChart';
import { AgeCohortChart } from './components/AgeCohortChart';
import { ConcentrationScatter } from './components/ConcentrationScatter';
import { PoolInspectorDrawer } from './components/PoolInspectorDrawer';
import { InsightCardModal } from './components/InsightCardModal';
import { SettingsModal } from './components/SettingsModal';

const MIN_LIQ_OPTIONS = [
  { label: 'Any Liq', value: 0 },
  { label: '≥ $10K', value: 10_000 },
  { label: '≥ $50K', value: 50_000 },
  { label: '≥ $250K', value: 250_000 },
  { label: '≥ $1M', value: 1_000_000 },
];

const ENRICH_STORAGE_KEY = 'lta_enrichments_v1';
const ENRICH_TTL_MS = 600_000;

function loadCachedEnrichments(): Record<string, PoolEnrichment> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(ENRICH_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, PoolEnrichment>;
    const cutoff = Date.now() - ENRICH_TTL_MS;
    const fresh: Record<string, PoolEnrichment> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v && v.fetchedAt && Date.parse(v.fetchedAt) >= cutoff) {
        fresh[k] = v;
      }
    }
    return fresh;
  } catch {
    return {};
  }
}

function saveCachedEnrichments(map: Record<string, PoolEnrichment>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(ENRICH_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function App() {
  const [settings, setSettings] = useState<ApiSettings>(() => loadApiSettings());
  const [filters, setFilters] = useState<UrlFilterState>(() =>
    parseUrlState(typeof window !== 'undefined' ? window.location.search : ''),
  );
  const [pools, setPools] = useState<AtlasPool[]>([]);
  const [enrichments, setEnrichments] = useState<Record<string, PoolEnrichment>>(() =>
    loadCachedEnrichments(),
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [partialWarning, setPartialWarning] = useState<string | null>(null);
  const [fetchedAt, setFetchedAt] = useState<string>(() => new Date().toISOString());
  const [enrichingPools, setEnrichingPools] = useState<Record<string, boolean>>({});
  const [showExportModal, setShowExportModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [newFeedLoaded, setNewFeedLoaded] = useState(false);
  const [loadingNewFeed, setLoadingNewFeed] = useState(false);

  const enrichmentsRef = useRef(enrichments);
  enrichmentsRef.current = enrichments;
  const autoEnrichedRef = useRef(false);

  // Sync URL filter state cleanly without polluting browser history
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const qs = serializeUrlState(filters);
    const nextUrl = `${window.location.pathname}${qs}${window.location.hash}`;
    if (nextUrl !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(null, '', nextUrl);
    }
  }, [filters]);

  const enrichSinglePool = useCallback(
    async (pool: AtlasPool, currentSettings: ApiSettings): Promise<{ rateLimited: boolean }> => {
      setEnrichingPools((prev) => ({ ...prev, [pool.address]: true }));
      try {
        const [ohlcvRes, tokenInfoRes, rpcMintRes] = await Promise.allSettled([
          fetchPoolHourlyOhlcv(pool.address, currentSettings, 24),
          fetchTokenHolderInfo(pool.baseMint, currentSettings),
          fetchSolanaMintAudit(pool.baseMint, currentSettings.solanaRpcUrl),
        ]);

        const rateLimited =
          (ohlcvRes.status === 'rejected' && ohlcvRes.reason?.name === 'RateLimitError') ||
          (tokenInfoRes.status === 'rejected' && tokenInfoRes.reason?.name === 'RateLimitError');

        const candles = ohlcvRes.status === 'fulfilled' ? ohlcvRes.value : [];
        const tokenInfo = tokenInfoRes.status === 'fulfilled' ? tokenInfoRes.value : null;
        const rpcMint = rpcMintRes.status === 'fulfilled' ? rpcMintRes.value : null;

        const rpcHolders = await fetchSolanaLargestAccountsAudit(
          pool.baseMint,
          currentSettings.solanaRpcUrl,
          rpcMint?.supplyUi ?? null,
        );

        const { realizedVol24hPct, annualizedVolPct } = computeRealizedVolatilityFromOhlcv(candles);
        const bucketGini = tokenInfo
          ? computeLorenzBucketGini(tokenInfo.holdersCount, tokenInfo.buckets)
          : null;

        let effectiveTop10Pct: number | null = null;
        let effectiveGini: number | null = null;
        let concentrationSource: PoolEnrichment['concentrationSource'] = 'unavailable';

        if (rpcHolders.source === 'solana-rpc' && rpcHolders.top10SharePct !== null) {
          effectiveTop10Pct = rpcHolders.top10SharePct;
          effectiveGini = rpcHolders.giniTop20 ?? bucketGini;
          concentrationSource = 'solana-rpc';
        } else if (tokenInfo?.buckets.top10Pct !== null && tokenInfo?.buckets.top10Pct !== undefined) {
          effectiveTop10Pct = tokenInfo.buckets.top10Pct;
          effectiveGini = bucketGini;
          concentrationSource = 'coingecko-holders';
        }

        const record: PoolEnrichment = {
          poolAddress: pool.address,
          mintAddress: pool.baseMint,
          candles,
          realizedVol24hPct,
          annualizedVolPct,
          tokenInfo,
          rpcMint,
          rpcHolders,
          effectiveTop10Pct,
          effectiveGini,
          concentrationSource,
          fetchedAt: new Date().toISOString(),
        };

        if (candles.length > 0 || tokenInfo !== null || rpcMint?.source === 'solana-rpc') {
          setEnrichments((prev) => {
            const next = { ...prev, [pool.address]: record };
            if (candles.length > 0 && tokenInfo !== null) {
              saveCachedEnrichments(next);
            }
            return next;
          });
        }
        return { rateLimited };
      } finally {
        setEnrichingPools((prev) => {
          const next = { ...prev };
          delete next[pool.address];
          return next;
        });
      }
    },
    [],
  );

  const enrichBatch = useCallback(
    async (candidates: AtlasPool[], currentSettings: ApiSettings) => {
      // Polite sequential spacing to stay well within CoinGecko public 30 req/min budget
      for (const pool of candidates) {
        if (enrichmentsRef.current[pool.address]) continue;
        const { rateLimited } = await enrichSinglePool(pool, currentSettings);
        if (rateLimited) break;
        await new Promise((r) => setTimeout(r, 350));
      }
    },
    [enrichSinglePool],
  );

  const loadUniverse = useCallback(
    async (currentSettings: ApiSettings, bypassCache = false) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchSolanaMarketUniverse(
          currentSettings,
          bypassCache,
          (partialPools, partialAt) => {
            setPools(partialPools);
            setFetchedAt(partialAt);
            setLoading(false);
          },
        );
        setPools(res.pools);
        setFetchedAt(res.fetchedAt);
        setPartialWarning(res.partialWarning);

        if (
          currentSettings.tier !== 'public' &&
          !res.partialWarning &&
          (!autoEnrichedRef.current || bypassCache)
        ) {
          autoEnrichedRef.current = true;
          const batchTarget = 5;
          const existing = bypassCache ? {} : enrichmentsRef.current;
          const alreadyHave = res.pools.filter((p) => Boolean(existing[p.address])).length;
          const needed = Math.max(0, batchTarget - alreadyHave);
          if (needed > 0) {
            const initialCandidates = selectDiverseEnrichmentCandidates(
              res.pools,
              existing,
              needed,
            );
            void enrichBatch(initialCandidates, currentSettings);
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to fetch live Solana market data.');
      } finally {
        setLoading(false);
      }
    },
    [enrichBatch],
  );

  useEffect(() => {
    void loadUniverse(settings, false);
  }, [loadUniverse, settings]);

  // Filtered & sorted pools
  const filteredPools = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    const list = pools.filter((p) => {
      if (filters.feed !== 'all' && !p.sources.includes(filters.feed)) return false;
      if (filters.dex !== 'all' && p.dexFamily !== filters.dex) return false;
      if (filters.cohort !== 'all' && p.ageCohort !== filters.cohort) return false;
      if (filters.minLiquidity > 0 && (p.reserveUsd ?? 0) < filters.minLiquidity) return false;
      if (q) {
        const hay = `${p.baseSymbol} ${p.quoteSymbol} ${p.name} ${p.dexName} ${p.baseMint} ${p.address}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      switch (filters.sortBy) {
        case 'reserve':
          return (b.reserveUsd ?? -1) - (a.reserveUsd ?? -1);
        case 'efficiency':
          return (b.capitalEfficiency ?? -1) - (a.capitalEfficiency ?? -1);
        case 'imbalance':
          return (b.orderFlowImbalance ?? -2) - (a.orderFlowImbalance ?? -2);
        case 'age':
          return (a.ageHours ?? Number.MAX_SAFE_INTEGER) - (b.ageHours ?? Number.MAX_SAFE_INTEGER);
        case 'volume':
        default:
          return (b.volume24hUsd ?? -1) - (a.volume24hUsd ?? -1);
      }
    });
  }, [pools, filters]);

  const dexRows = useMemo(() => computeDexBreakdown(filteredPools), [filteredPools]);
  const cohorts = useMemo(() => computeAgeCohorts(filteredPools), [filteredPools]);
  const scatterPoints = useMemo(
    () => buildScatterPoints(filteredPools, enrichments),
    [filteredPools, enrichments],
  );
  const summary = useMemo(
    () => computeMarketSummary(filteredPools, dexRows, scatterPoints, filters.scatterX),
    [filteredPools, dexRows, scatterPoints, filters.scatterX],
  );

  const selectedPool = useMemo(
    () => pools.find((p) => p.address === filters.selectedPool) ?? null,
    [pools, filters.selectedPool],
  );

  // Lazy-load new_pools on public tier when user switches to New Pools feed
  useEffect(() => {
    if (filters.feed !== 'new' || newFeedLoaded || loadingNewFeed || settings.tier !== 'public') {
      return;
    }
    setLoadingNewFeed(true);
    void fetchNewSolanaPoolsFeed(settings)
      .then((newPools) => {
        setPools((prev) => mergeFeedPools([prev, newPools]));
        setNewFeedLoaded(true);
      })
      .catch((err) => {
        setPartialWarning(
          err instanceof Error ? err.message : 'New pools feed temporarily rate-limited.',
        );
      })
      .finally(() => setLoadingNewFeed(false));
  }, [filters.feed, newFeedLoaded, loadingNewFeed, settings]);

  // Trigger on-demand enrichment if user selects a pool (or opens via ?pool= permalink)
  useEffect(() => {
    if (selectedPool && !enrichments[selectedPool.address] && !enrichingPools[selectedPool.address]) {
      void enrichSinglePool(selectedPool, settings);
    }
  }, [selectedPool, enrichments, enrichingPools, enrichSinglePool, settings]);

  const handleSelectPool = (pool: AtlasPool) => {
    setFilters((prev) => ({ ...prev, selectedPool: pool.address }));
  };

  const handleEnrichMore = () => {
    const batchSize = settings.tier === 'public' ? 1 : 4;
    const nextBatch = selectDiverseEnrichmentCandidates(filteredPools, enrichments, batchSize);
    void enrichBatch(nextBatch, settings);
  };

  const handleSaveSettings = (next: ApiSettings) => {
    saveApiSettings(next);
    clearSolanaRpcCache();
    setEnrichments({});
    saveCachedEnrichments({});
    autoEnrichedRef.current = false;
    setSettings(next);
  };

  const enrichingCount = Object.keys(enrichingPools).length;
  const suggestedCandidates = useMemo(
    () => selectDiverseEnrichmentCandidates(filteredPools, enrichments, 4),
    [filteredPools, enrichments],
  );
  const remainingCandidates = suggestedCandidates.length;

  const filterLabel = useMemo(() => {
    const parts: string[] = [];
    parts.push(filters.feed === 'all' ? 'All Feeds' : `${filters.feed} feed`);
    if (filters.dex !== 'all') parts.push(filters.dex);
    if (filters.cohort !== 'all') parts.push(`cohort:${filters.cohort}`);
    if (filters.minLiquidity > 0) parts.push(`liq≥${formatUsd(filters.minLiquidity)}`);
    return parts.join(' · ');
  }, [filters]);

  const permalink =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}${serializeUrlState(filters)}`
      : `https://craftcamp1.github.io/coingecko-longtail-analytics/${serializeUrlState(filters)}`;

  const topDex = summary.dominantVolumeDex;
  const headlineInsight = topDex
    ? `${topDex.dexFamily} captures ${topDex.volumeSharePct.toFixed(1)}% of Solana long-tail volume on ${topDex.liquiditySharePct.toFixed(1)}% of active liquidity.`
    : 'Live Solana Long-Tail Market Structure, DEX Concentration & Liquidity Efficiency.';

  return (
    <div className="atlas-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-block">
            <div className="brand-mark" aria-hidden="true">
              <svg width="24" height="24" viewBox="0 0 32 32">
                <rect width="32" height="32" rx="7" fill="#0F766E" />
                <path
                  d="M7 22l5.5-7 4.5 3.5L25 9"
                  fill="none"
                  stroke="#F8F7F4"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="25" cy="9" r="2.4" fill="#F59E0B" />
              </svg>
            </div>
            <div>
              <span className="brand-name">LongTail Atlas</span>
              <span className="brand-sub">Solana Market Structure &amp; Liquidity Analytics</span>
            </div>
          </div>

          <div className="topbar-actions">
            <span className="attribution-chip">
              Powered by CoinGecko API
            </span>
            <button
              type="button"
              className="btn-secondary small"
              onClick={() => setShowSettingsModal(true)}
            >
              Data Sources ({settings.tier})
            </button>
            <button
              type="button"
              className="btn-secondary small"
              disabled={loading}
              onClick={() => void loadUniverse(settings, true)}
            >
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
            <button
              type="button"
              className="btn-primary small"
              disabled={filteredPools.length === 0}
              onClick={() => setShowExportModal(true)}
            >
              Export Insight Card
            </button>
          </div>
        </div>
      </header>

      <main className="main-container">
        <section className="hero-banner">
          <div className="hero-copy">
            <p className="hero-eyebrow mono">
              LIVE SNAPSHOT · {fetchedAt.replace('T', ' ').slice(0, 16)} UTC · {summary.poolCount} SOLANA POOLS
            </p>
            <h1 className="hero-headline">{headlineInsight}</h1>
          </div>

          <div className="kpi-strip">
            <div className="kpi-card">
              <span className="k-label">24h Volume</span>
              <span className="k-value mono">{formatUsd(summary.totalVolume24hUsd)}</span>
              <span className="k-sub mono">
                {formatUsd(summary.totalReserveUsd)} active reserves
              </span>
            </div>
            <div className="kpi-card">
              <span className="k-label">Median Vol / Reserve</span>
              <span className="k-value mono">{formatMultiple(summary.medianEfficiency)}</span>
              <span className="k-sub mono">
                {formatMultiple(summary.aggregateEfficiency)} weighted avg
              </span>
            </div>
            <div className="kpi-card">
              <span className="k-label">DEX Vol / Liq HHI</span>
              <span className="k-value mono">
                {summary.volumeHhi} / {summary.liquidityHhi}
              </span>
              <span className="k-sub">{classifyHhiRegime(summary.volumeHhi)}</span>
            </div>
            <div className="kpi-card">
              <span className="k-label">Net Order Flow (24h)</span>
              <span
                className={`k-value mono ${(summary.netOrderFlowImbalance ?? 0) >= 0 ? 'pos-text' : 'neg-text'}`}
              >
                {summary.netOrderFlowImbalance !== null
                  ? formatPct(summary.netOrderFlowImbalance * 100, { signed: true })
                  : '—'}
              </span>
              <span className="k-sub mono">
                {formatPct(summary.medianBuySharePct)} med buy share · {formatPct(summary.freshPoolSharePct, { decimals: 0 })} &lt;24h
              </span>
            </div>
          </div>
        </section>

        <section className="filter-bar" aria-label="Market filters">
          <div className="filter-group">
            <span className="filter-label">Feed</span>
            <div className="pill-row">
              {(['all', 'trending', 'top', 'new'] as Array<'all' | FeedSource>).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`filter-pill ${filters.feed === f ? 'active' : ''}`}
                  onClick={() => setFilters((prev) => ({ ...prev, feed: f }))}
                >
                  {f === 'all' ? 'All' : f === 'trending' ? 'Trending' : f === 'top' ? 'Top Pools' : 'New Pools'}
                </button>
              ))}
            </div>
          </div>

          <div className="filter-group">
            <span className="filter-label">DEX</span>
            <select
              aria-label="Filter by DEX"
              value={filters.dex}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, dex: e.target.value as 'all' | DexFamily }))
              }
            >
              <option value="all">All Venues</option>
              {DEX_FAMILIES.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div className="filter-group">
            <span className="filter-label">Min Liquidity</span>
            <select
              aria-label="Minimum liquidity floor"
              value={filters.minLiquidity}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, minLiquidity: Number(e.target.value) }))
              }
            >
              {MIN_LIQ_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="filter-group grow">
            <span className="filter-label">Search</span>
            <input
              type="search"
              placeholder="Symbol, DEX, or SPL mint…"
              value={filters.search}
              onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
            />
          </div>

          {(filters.feed !== 'all' ||
            filters.dex !== 'all' ||
            filters.cohort !== 'all' ||
            filters.minLiquidity > 0 ||
            filters.search) ? (
            <button
              type="button"
              className="text-btn"
              onClick={() =>
                setFilters((prev) => ({
                  ...prev,
                  feed: 'all',
                  dex: 'all',
                  cohort: 'all',
                  minLiquidity: 0,
                  search: '',
                }))
              }
            >
              Reset filters
            </button>
          ) : null}
        </section>

        {error ? (
          <div className="alert-banner error" role="alert">
            <span>{error}</span>
            <button
              type="button"
              className="btn-secondary small"
              onClick={() => void loadUniverse(settings, true)}
            >
              Retry
            </button>
          </div>
        ) : null}

        {partialWarning ? (
          <div className="alert-banner warn" role="status">
            <span>{partialWarning}</span>
          </div>
        ) : null}

        {loading && pools.length === 0 ? (
          <div className="skeleton-grid">
            <div className="skeleton-panel" />
            <div className="skeleton-panel" />
            <div className="skeleton-panel" />
            <div className="skeleton-panel" />
          </div>
        ) : (
          <>
            <div className="analytics-grid">
              <DexBreakdownChart
                rows={dexRows}
                volumeHhi={summary.volumeHhi}
                liquidityHhi={summary.liquidityHhi}
                activeDex={filters.dex}
                onSelectDex={(dex) => setFilters((prev) => ({ ...prev, dex }))}
              />

              <EfficiencyFlowChart
                pools={filteredPools}
                selectedPoolAddress={filters.selectedPool}
                onSelectPool={handleSelectPool}
              />

              <AgeCohortChart
                cohorts={cohorts}
                activeCohort={filters.cohort}
                onSelectCohort={(cohort: 'all' | AgeCohortKey) =>
                  setFilters((prev) => ({ ...prev, cohort }))
                }
              />

              <ConcentrationScatter
                points={scatterPoints}
                suggestedCandidates={suggestedCandidates}
                scatterX={filters.scatterX}
                correlation={summary.concentrationVolCorrelation}
                enrichingCount={enrichingCount}
                remainingCandidates={remainingCandidates}
                isPublicTier={settings.tier === 'public'}
                selectedPoolAddress={filters.selectedPool}
                onChangeX={(scatterX) => setFilters((prev) => ({ ...prev, scatterX }))}
                onEnrichMore={handleEnrichMore}
                onSelectPool={handleSelectPool}
              />
            </div>

            <section className="panel table-panel" aria-labelledby="telemetry-table-title">
              <div className="panel-head">
                <div>
                  <p className="panel-kicker">05 · Verifiable Pool Telemetry</p>
                  <h2 id="telemetry-table-title" className="panel-title">
                    Solana Long-Tail Pool Ledger ({filteredPools.length})
                  </h2>
                </div>
                <div className="table-sort-row">
                  <label className="sort-label">
                    Sort by
                    <select
                      value={filters.sortBy}
                      onChange={(e) =>
                        setFilters((prev) => ({ ...prev, sortBy: e.target.value as SortKey }))
                      }
                    >
                      <option value="volume">24h Volume</option>
                      <option value="reserve">Reserve USD</option>
                      <option value="efficiency">Capital Efficiency</option>
                      <option value="imbalance">Order-Flow Imbalance</option>
                      <option value="age">Newest First</option>
                    </select>
                  </label>
                </div>
              </div>

              <div className="table-scroll">
                <table className="ledger-table">
                  <thead>
                    <tr>
                      <th>Pool</th>
                      <th>DEX</th>
                      <th className="num">24h Volume</th>
                      <th className="num">Reserve USD</th>
                      <th className="num">Vol / Liq</th>
                      <th className="num">Order Flow</th>
                      <th className="num">24h Δ</th>
                      <th className="num">Age</th>
                      <th className="num">Top-10 / Gini</th>
                      <th className="num">Realized Vol</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPools.slice(0, 35).map((pool) => {
                      const e = enrichments[pool.address];
                      const isEnriching = Boolean(enrichingPools[pool.address]);
                      const isSelected = filters.selectedPool === pool.address;
                      return (
                        <tr
                          key={pool.address}
                          className={isSelected ? 'selected' : ''}
                          onClick={() => handleSelectPool(pool)}
                        >
                          <td>
                            <div className="ledger-pair">
                              <strong>{pool.baseSymbol}</strong>
                              <span className="muted-tiny">/{pool.quoteSymbol}</span>
                            </div>
                          </td>
                          <td>
                            <span className="dex-inline">
                              <span
                                className="dex-dot"
                                style={{ backgroundColor: DEX_COLORS[pool.dexFamily] }}
                              />
                              {pool.dexFamily}
                            </span>
                          </td>
                          <td className="num mono">{formatUsd(pool.volume24hUsd)}</td>
                          <td className="num mono">{formatUsd(pool.reserveUsd)}</td>
                          <td className="num mono">{formatMultiple(pool.capitalEfficiency)}</td>
                          <td
                            className={`num mono ${(pool.orderFlowImbalance ?? 0) >= 0 ? 'pos-text' : 'neg-text'}`}
                          >
                            {pool.orderFlowImbalance !== null
                              ? formatPct(pool.orderFlowImbalance * 100, { signed: true })
                              : '—'}
                          </td>
                          <td
                            className={`num mono ${(pool.priceChange24h ?? 0) >= 0 ? 'pos-text' : 'neg-text'}`}
                          >
                            {formatPct(pool.priceChange24h, { signed: true })}
                          </td>
                          <td className="num mono">{formatAgeHours(pool.ageHours)}</td>
                          <td className="num mono">
                            {e?.effectiveTop10Pct !== null && e?.effectiveTop10Pct !== undefined
                              ? `${e.effectiveTop10Pct.toFixed(0)}% / ${formatGini(e.effectiveGini)}`
                              : isEnriching
                                ? '…'
                                : 'Inspect'}
                          </td>
                          <td className="num mono">
                            {e?.realizedVol24hPct !== null && e?.realizedVol24hPct !== undefined
                              ? formatPct(e.realizedVol24hPct)
                              : isEnriching
                                ? '…'
                                : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </main>

      <footer className="atlas-footer">
        <div className="footer-inner">
          <span>
            <strong>LongTail Atlas</strong> · Open-source Solana market-structure analytics. Powered by{' '}
            <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
              CoinGecko API
            </a>{' '}
            &amp; live Solana mainnet RPC.
          </span>
          <span className="mono">Informational analytics only · Not financial advice</span>
        </div>
      </footer>

      {selectedPool ? (
        <PoolInspectorDrawer
          pool={selectedPool}
          enrichment={enrichments[selectedPool.address] ?? null}
          loading={Boolean(enrichingPools[selectedPool.address])}
          onClose={() => setFilters((prev) => ({ ...prev, selectedPool: null }))}
          onRetryEnrich={(pool) => void enrichSinglePool(pool, settings)}
        />
      ) : null}

      {showExportModal ? (
        <InsightCardModal
          pools={filteredPools}
          enrichments={enrichments}
          summary={summary}
          dexRows={dexRows}
          cohorts={cohorts}
          scatterPoints={scatterPoints}
          snapshotAt={fetchedAt}
          filterLabel={filterLabel}
          permalink={permalink}
          onClose={() => setShowExportModal(false)}
        />
      ) : null}

      {showSettingsModal ? (
        <SettingsModal
          settings={settings}
          onSave={handleSaveSettings}
          onClose={() => setShowSettingsModal(false)}
        />
      ) : null}
    </div>
  );
}
export default App;
