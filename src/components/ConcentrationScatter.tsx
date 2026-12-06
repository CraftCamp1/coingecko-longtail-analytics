import { useState } from 'react';
import type { AtlasPool, ScatterPoint } from '../types';
import { DEX_COLORS } from '../lib/analytics';
import { formatGini, formatPct, formatUsd } from '../lib/format';

interface ConcentrationScatterProps {
  points: ScatterPoint[];
  suggestedCandidates: AtlasPool[];
  scatterX: 'top10' | 'gini';
  correlation: number | null;
  enrichingCount: number;
  remainingCandidates: number;
  isPublicTier: boolean;
  selectedPoolAddress: string | null;
  onChangeX: (x: 'top10' | 'gini') => void;
  onEnrichMore: () => void;
  onSelectPool: (pool: AtlasPool) => void;
}

export function ConcentrationScatter({
  points,
  suggestedCandidates,
  scatterX,
  correlation,
  enrichingCount,
  remainingCandidates,
  isPublicTier,
  selectedPoolAddress,
  onChangeX,
  onEnrichMore,
  onSelectPool,
}: ConcentrationScatterProps) {
  const [hovered, setHovered] = useState<ScatterPoint | null>(null);

  const W = 540;
  const H = 290;
  const padL = 52;
  const padR = 24;
  const padT = 20;
  const padB = 42;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xValues = points.map((p) => (scatterX === 'top10' ? p.top10Pct : p.gini));
  const yValues = points.map((p) => p.realizedVol24hPct);

  const xMin = scatterX === 'top10' ? 0 : Math.max(0, Math.min(0.4, ...(xValues.length ? xValues : [0.4])) - 0.05);
  const xMax = scatterX === 'top10' ? Math.max(60, ...(xValues.length ? xValues : [80]) ) : 1;
  const xMaxClamped = scatterX === 'top10' ? Math.min(100, Math.ceil(xMax / 10) * 10) : 1;

  const rawYMax = yValues.length ? Math.max(...yValues) : 40;
  const yMax = Math.max(15, Math.ceil((rawYMax * 1.15) / 10) * 10);

  const mapX = (val: number) =>
    padL + ((Math.max(xMin, Math.min(xMaxClamped, val)) - xMin) / Math.max(0.001, xMaxClamped - xMin)) * plotW;
  const mapY = (val: number) => padT + plotH - (Math.max(0, Math.min(yMax, val)) / yMax) * plotH;

  const xTicks =
    scatterX === 'top10'
      ? [0, 0.25, 0.5, 0.75, 1].map((t) => xMin + t * (xMaxClamped - xMin))
      : [0, 0.25, 0.5, 0.75, 1].map((t) => xMin + t * (1 - xMin));
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * yMax);

  return (
    <section className="panel" aria-labelledby="scatter-panel-title">
      <div className="panel-head">
        <div>
          <p className="panel-kicker">04 · Ownership vs. Realized Risk</p>
          <h2 id="scatter-panel-title" className="panel-title">
            Holder Concentration vs. 24h Realized Volatility
          </h2>
        </div>
        <div className="scatter-controls">
          <div className="seg-control" role="tablist" aria-label="Concentration metric">
            <button
              type="button"
              role="tab"
              aria-selected={scatterX === 'top10'}
              className={scatterX === 'top10' ? 'active' : ''}
              onClick={() => onChangeX('top10')}
            >
              Top-10 %
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scatterX === 'gini'}
              className={scatterX === 'gini' ? 'active' : ''}
              onClick={() => onChangeX('gini')}
            >
              Gini
            </button>
          </div>
          <button
            type="button"
            className="btn-secondary small"
            disabled={enrichingCount > 0 || remainingCandidates === 0}
            onClick={onEnrichMore}
          >
            {enrichingCount > 0
              ? `Enriching (${enrichingCount})…`
              : remainingCandidates > 0
                ? isPublicTier
                  ? 'Enrich +1 Pool'
                  : 'Enrich +4 Pools'
                : 'Sample Complete'}
          </button>
        </div>
      </div>

      <div className="scatter-meta-bar mono">
        <span>
          Verified sample: <strong>{points.length}</strong> pools (live 24h OHLCV + holder buckets)
        </span>
        <span>
          Pearson r:{' '}
          <strong>{correlation !== null ? correlation.toFixed(2) : 'n/a'}</strong>
        </span>
      </div>

      {points.length === 0 ? (
        <div className="scatter-empty-card">
          <p className="scatter-empty-copy">
            {enrichingCount > 0
              ? 'Fetching live 24h hourly OHLCV candles, CoinGecko holder distribution buckets & Solana RPC mint audit…'
              : 'Select a live long-tail pool below (or click Enrich) to fetch 24h OHLCV realized volatility, holder Gini, and Solana mainnet RPC mint authorities.'}
          </p>
          {suggestedCandidates.length > 0 ? (
            <div className="candidate-list">
              {suggestedCandidates.map((cand) => (
                <button
                  key={cand.address}
                  type="button"
                  className="candidate-row"
                  disabled={enrichingCount > 0}
                  onClick={() => onSelectPool(cand)}
                >
                  <span className="cand-left">
                    <span
                      className="dex-dot"
                      style={{ backgroundColor: DEX_COLORS[cand.dexFamily] }}
                    />
                    <strong>
                      {cand.baseSymbol}/{cand.quoteSymbol}
                    </strong>
                    <span className="muted-tiny">{cand.dexFamily}</span>
                  </span>
                  <span className="cand-right mono">
                    {formatUsd(cand.volume24hUsd)} vol · {formatUsd(cand.reserveUsd)} liq ·{' '}
                    <span className="cand-cta">Audit →</span>
                  </span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="scatter-wrap">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="scatter-svg"
            role="img"
            aria-label="Scatter plot comparing holder concentration against 24h realized volatility"
          >
            {yTicks.map((yt) => {
              const y = mapY(yt);
              return (
                <g key={`y-${yt}`}>
                  <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#ECEAE4" strokeWidth="1" />
                  <text
                    x={padL - 8}
                    y={y + 4}
                    textAnchor="end"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                    fill="#6B7280"
                  >
                    {yt.toFixed(0)}%
                  </text>
                </g>
              );
            })}

            {xTicks.map((xt) => {
              const x = mapX(xt);
              return (
                <g key={`x-${xt}`}>
                  <line x1={x} y1={padT} x2={x} y2={H - padB} stroke="#ECEAE4" strokeWidth="1" />
                  <text
                    x={x}
                    y={H - padB + 16}
                    textAnchor="middle"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                    fill="#6B7280"
                  >
                    {scatterX === 'top10' ? `${xt.toFixed(0)}%` : xt.toFixed(2)}
                  </text>
                </g>
              );
            })}

            <line x1={padL} y1={H - padB} x2={W - padR} y2={H - padB} stroke="#D4D0C8" strokeWidth="1.2" />
            <line x1={padL} y1={padT} x2={padL} y2={H - padB} stroke="#D4D0C8" strokeWidth="1.2" />

            <text
              x={padL + plotW / 2}
              y={H - 8}
              textAnchor="middle"
              fontSize="11"
              fontWeight="600"
              fill="#52525B"
            >
              {scatterX === 'top10'
                ? 'Top-10 Holder Share (% of Supply)'
                : 'Holder Concentration (Lorenz / RPC Gini, 0–1)'}
            </text>

            <text
              x={14}
              y={padT + plotH / 2}
              textAnchor="middle"
              fontSize="11"
              fontWeight="600"
              fill="#52525B"
              transform={`rotate(-90 14 ${padT + plotH / 2})`}
            >
              24h Realized Vol (%)
            </text>

            {points.map((pt) => {
              const cx = mapX(scatterX === 'top10' ? pt.top10Pct : pt.gini);
              const cy = mapY(pt.realizedVol24hPct);
              const radius = Math.max(5.5, Math.min(13, Math.log10(Math.max(10_000, pt.reserveUsd)) * 1.7 - 3));
              const color = DEX_COLORS[pt.pool.dexFamily];
              const isSelected = selectedPoolAddress === pt.pool.address;
              const isHovered = hovered?.pool.address === pt.pool.address;

              return (
                <g
                  key={pt.pool.address}
                  className="scatter-point"
                  onMouseEnter={() => setHovered(pt)}
                  onMouseLeave={() => setHovered(null)}
                  onClick={() => onSelectPool(pt.pool)}
                  style={{ cursor: 'pointer' }}
                >
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isSelected || isHovered ? radius + 2.5 : radius}
                    fill={color}
                    fillOpacity={isSelected || isHovered ? 0.92 : 0.72}
                    stroke={isSelected ? '#111827' : '#FFFFFF'}
                    strokeWidth={isSelected ? 2 : 1.5}
                  />
                  <text
                    x={cx}
                    y={cy - radius - 4}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="600"
                    fontFamily="JetBrains Mono, monospace"
                    fill="#111827"
                  >
                    {pt.pool.baseSymbol.slice(0, 8)}
                  </text>
                </g>
              );
            })}
          </svg>

          {hovered ? (
            <div className="scatter-tooltip mono">
              <strong>
                {hovered.pool.baseSymbol}/{hovered.pool.quoteSymbol}
              </strong>{' '}
              ({hovered.pool.dexFamily}) · Top-10: {formatPct(hovered.top10Pct)} · Gini:{' '}
              {formatGini(hovered.gini)} · 24h Vol: {formatPct(hovered.realizedVol24hPct)} · Liq:{' '}
              {formatUsd(hovered.reserveUsd)}
            </div>
          ) : (
            <div className="scatter-tooltip muted mono">
              Bubble size scales with log10(Reserve USD). Click any point to inspect OHLCV &amp; Solana RPC mint authorities.
            </div>
          )}
        </div>
      )}
    </section>
  );
}
