import { useState } from 'react';
import type { AtlasPool, PoolEnrichment } from '../types';
import { DEX_COLORS } from '../lib/analytics';
import {
  formatAgeHours,
  formatGini,
  formatInteger,
  formatMultiple,
  formatPct,
  formatUsd,
  shortenAddress,
} from '../lib/format';

interface PoolInspectorDrawerProps {
  pool: AtlasPool;
  enrichment: PoolEnrichment | null;
  loading: boolean;
  onClose: () => void;
  onRetryEnrich: (pool: AtlasPool) => void;
}

export function PoolInspectorDrawer({
  pool,
  enrichment,
  loading,
  onClose,
  onRetryEnrich,
}: PoolInspectorDrawerProps) {
  const [copiedMint, setCopiedMint] = useState(false);

  const handleCopyMint = async () => {
    try {
      await navigator.clipboard.writeText(pool.baseMint);
      setCopiedMint(true);
      setTimeout(() => setCopiedMint(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  };

  const candles = enrichment?.candles ?? [];
  const closes = candles.map((c) => c.close).filter((v) => Number.isFinite(v) && v > 0);
  const minClose = closes.length ? Math.min(...closes) : 0;
  const maxClose = closes.length ? Math.max(...closes) : 0;
  const range = maxClose - minClose || maxClose * 0.01 || 1;

  const chartW = 420;
  const chartH = 128;
  const padX = 8;
  const padY = 12;
  const pathD = closes
    .map((val, i) => {
      const x = padX + (i / Math.max(1, closes.length - 1)) * (chartW - padX * 2);
      const y = padY + (1 - (val - minClose) / range) * (chartH - padY * 2);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const areaD =
    closes.length > 1
      ? `${pathD} L${(chartW - padX).toFixed(1)},${(chartH - padY).toFixed(1)} L${padX},${(chartH - padY).toFixed(1)} Z`
      : '';

  const buckets = enrichment?.tokenInfo?.buckets;
  const rpcMint = enrichment?.rpcMint;
  const rpcHolders = enrichment?.rpcHolders;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="inspector-title">
      <div className="drawer-card">
        <div className="drawer-head">
          <div>
            <div className="drawer-badges">
              <span
                className="dex-pill"
                style={{
                  borderColor: DEX_COLORS[pool.dexFamily],
                  color: DEX_COLORS[pool.dexFamily],
                }}
              >
                {pool.dexName}
              </span>
              <span className="mono-badge">Age: {formatAgeHours(pool.ageHours)}</span>
              {pool.sources.map((src) => (
                <span key={src} className="source-pill">
                  {src}
                </span>
              ))}
            </div>
            <h2 id="inspector-title" className="drawer-title">
              {pool.baseSymbol} / {pool.quoteSymbol}
            </h2>
            <div className="drawer-mint mono">
              <span>Mint: {shortenAddress(pool.baseMint, 8)}</span>
              <button type="button" className="text-btn" onClick={handleCopyMint}>
                {copiedMint ? 'Copied' : 'Copy'}
              </button>
              <a
                href={`https://solscan.io/token/${pool.baseMint}`}
                target="_blank"
                rel="noreferrer"
              >
                Solscan ↗
              </a>
              <a
                href={`https://www.geckoterminal.com/solana/pools/${pool.address}`}
                target="_blank"
                rel="noreferrer"
              >
                GeckoTerminal ↗
              </a>
            </div>
          </div>

          <button type="button" className="icon-close" onClick={onClose} aria-label="Close pool inspector">
            ×
          </button>
        </div>

        <div className="inspector-kpis">
          <div className="mini-kpi">
            <span className="k-label">Price USD</span>
            <span className="k-val mono">{formatUsd(pool.priceUsd, false)}</span>
          </div>
          <div className="mini-kpi">
            <span className="k-label">24h Volume</span>
            <span className="k-val mono">{formatUsd(pool.volume24hUsd)}</span>
          </div>
          <div className="mini-kpi">
            <span className="k-label">Reserve USD</span>
            <span className="k-val mono">{formatUsd(pool.reserveUsd)}</span>
          </div>
          <div className="mini-kpi">
            <span className="k-label">Vol / Reserve</span>
            <span className="k-val mono">{formatMultiple(pool.capitalEfficiency)}</span>
          </div>
          <div className="mini-kpi">
            <span className="k-label">24h Flow Imb.</span>
            <span
              className={`k-val mono ${(pool.orderFlowImbalance ?? 0) >= 0 ? 'pos-text' : 'neg-text'}`}
            >
              {pool.orderFlowImbalance !== null
                ? formatPct(pool.orderFlowImbalance * 100, { signed: true })
                : '—'}
            </span>
          </div>
          <div className="mini-kpi">
            <span className="k-label">24h Realized Vol</span>
            <span className="k-val mono">
              {enrichment?.realizedVol24hPct !== null && enrichment?.realizedVol24hPct !== undefined
                ? formatPct(enrichment.realizedVol24hPct)
                : loading
                  ? '…'
                  : '—'}
            </span>
          </div>
        </div>

        <div className="drawer-section">
          <div className="section-row">
            <h3>24h Hourly OHLCV &amp; Realized Volatility</h3>
            {enrichment?.annualizedVolPct !== null && enrichment?.annualizedVolPct !== undefined ? (
              <span className="mono-badge">
                Ann. Vol {formatPct(enrichment.annualizedVolPct, { decimals: 0 })}
              </span>
            ) : null}
          </div>

          {loading && closes.length === 0 ? (
            <div className="loading-box">Loading 24h OHLCV candles from CoinGecko…</div>
          ) : closes.length >= 2 ? (
            <div className="ohlcv-box">
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="ohlcv-svg"
                role="img"
                aria-label="24-hour hourly price path"
              >
                <defs>
                  <linearGradient id="atlasOhlcvFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0F766E" stopOpacity="0.22" />
                    <stop offset="100%" stopColor="#0F766E" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                <path d={areaD} fill="url(#atlasOhlcvFill)" />
                <path d={pathD} fill="none" stroke="#0F766E" strokeWidth="2.2" strokeLinecap="round" />
              </svg>
              <div className="ohlcv-stats mono">
                <span>24h Low: {formatUsd(minClose, false)}</span>
                <span>{closes.length} hourly candles</span>
                <span>24h High: {formatUsd(maxClose, false)}</span>
              </div>
            </div>
          ) : (
            <div className="empty-inline">
              Hourly OHLCV unavailable for this pool.{' '}
              <button type="button" className="text-btn" onClick={() => onRetryEnrich(pool)}>
                Retry
              </button>
            </div>
          )}
        </div>

        <div className="drawer-section">
          <div className="section-row">
            <h3>Holder Concentration &amp; Gini Coefficient</h3>
            <span className="mono-badge">
              Gini: <strong>{formatGini(enrichment?.effectiveGini)}</strong> · Top-10:{' '}
              <strong>{formatPct(enrichment?.effectiveTop10Pct)}</strong>
            </span>
          </div>

          {buckets && buckets.top10Pct !== null ? (
            <div className="holder-dist">
              <div className="stacked-bar" aria-label="Holder supply distribution">
                <div
                  className="seg top10"
                  style={{ width: `${Math.min(100, buckets.top10Pct)}%` }}
                  title={`Top 10: ${formatPct(buckets.top10Pct)}`}
                />
                <div
                  className="seg r11"
                  style={{ width: `${Math.min(100, buckets.rank11to20Pct ?? 0)}%` }}
                  title={`Ranks 11-20: ${formatPct(buckets.rank11to20Pct)}`}
                />
                <div
                  className="seg r21"
                  style={{ width: `${Math.min(100, buckets.rank21to40Pct ?? 0)}%` }}
                  title={`Ranks 21-40: ${formatPct(buckets.rank21to40Pct)}`}
                />
                <div
                  className="seg rest"
                  style={{ width: `${Math.min(100, buckets.restPct ?? 0)}%` }}
                  title={`Remaining holders: ${formatPct(buckets.restPct)}`}
                />
              </div>
              <div className="holder-legend mono">
                <span>
                  <i className="sw top10" /> Top 10: {formatPct(buckets.top10Pct)}
                </span>
                <span>
                  <i className="sw r11" /> 11–20: {formatPct(buckets.rank11to20Pct)}
                </span>
                <span>
                  <i className="sw r21" /> 21–40: {formatPct(buckets.rank21to40Pct)}
                </span>
                <span>
                  <i className="sw rest" /> Rest: {formatPct(buckets.restPct)}
                </span>
              </div>
              <div className="holder-extra mono">
                <span>Holders: {formatInteger(enrichment?.tokenInfo?.holdersCount)}</span>
                <span>GT Score: {enrichment?.tokenInfo?.gtScore?.toFixed(1) ?? '—'}</span>
                <span>
                  Dev Holding: {formatPct(enrichment?.tokenInfo?.developerHoldingPct)}
                </span>
              </div>
            </div>
          ) : loading ? (
            <div className="loading-box">Fetching CoinGecko token holder distribution…</div>
          ) : (
            <div className="empty-inline">Holder bucket data unavailable for this token.</div>
          )}

          {rpcHolders?.source === 'solana-rpc' && rpcHolders.topAccounts.length > 0 ? (
            <div className="rpc-largest-box mono">
              <div className="rpc-largest-head">
                Direct Solana RPC getTokenLargestAccounts (Top 5 of {rpcHolders.topAccounts.length}):
                Top-10 Share {formatPct(rpcHolders.top10SharePct)} · Top-20 Gini{' '}
                {formatGini(rpcHolders.giniTop20)}
              </div>
              {rpcHolders.topAccounts.slice(0, 5).map((acc, i) => (
                <div key={acc.address} className="rpc-acc-line">
                  <span>
                    #{i + 1} {shortenAddress(acc.address, 6)}
                  </span>
                  <span>{acc.sharePct !== null ? formatPct(acc.sharePct, { decimals: 2 }) : '—'}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="footnote">
              Concentration Gini computed from CoinGecko 4-bucket Lorenz distribution. Configure an
              indexed Solana RPC (Helius/QuickNode) in Data Sources to enable direct{' '}
              <code>getTokenLargestAccounts</code> top-20 wallet audits.
            </p>
          )}
        </div>

        <div className="drawer-section">
          <div className="section-row">
            <h3>Live Solana Mainnet RPC Mint Audit</h3>
            <span className={`regime-pill ${rpcMint?.source === 'solana-rpc' ? 'calm' : 'warn'}`}>
              {rpcMint?.source === 'solana-rpc' ? 'Live RPC Verified' : loading ? 'Querying…' : 'Unavailable'}
            </span>
          </div>

          {rpcMint?.source === 'solana-rpc' ? (
            <div className="rpc-grid mono">
              <div className="rpc-item">
                <span className="k-label">Mint Authority</span>
                <strong className={rpcMint.mintAuthority === null ? 'pos-text' : 'neg-text'}>
                  {rpcMint.mintAuthority === null ? 'Revoked (Fixed Supply)' : shortenAddress(rpcMint.mintAuthority, 6)}
                </strong>
              </div>
              <div className="rpc-item">
                <span className="k-label">Freeze Authority</span>
                <strong className={rpcMint.freezeAuthority === null ? 'pos-text' : 'neg-text'}>
                  {rpcMint.freezeAuthority === null ? 'Revoked' : shortenAddress(rpcMint.freezeAuthority, 6)}
                </strong>
              </div>
              <div className="rpc-item">
                <span className="k-label">On-Chain Supply</span>
                <strong>{formatInteger(rpcMint.supplyUi)}</strong>
              </div>
              <div className="rpc-item">
                <span className="k-label">Decimals</span>
                <strong>{rpcMint.decimals ?? '—'}</strong>
              </div>
            </div>
          ) : loading ? (
            <div className="loading-box">Querying Solana mainnet getAccountInfo (jsonParsed)…</div>
          ) : (
            <div className="empty-inline">{rpcMint?.error ?? 'Solana RPC mint audit unavailable.'}</div>
          )}
        </div>
      </div>
    </div>
  );
}
