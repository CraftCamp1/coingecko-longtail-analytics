import type { DexBreakdownRow, DexFamily } from '../types';
import { classifyHhiRegime, DEX_COLORS } from '../lib/analytics';
import { formatMultiple, formatPct, formatUsd } from '../lib/format';

interface DexBreakdownChartProps {
  rows: DexBreakdownRow[];
  volumeHhi: number;
  liquidityHhi: number;
  activeDex: 'all' | DexFamily;
  onSelectDex: (dex: 'all' | DexFamily) => void;
}

export function DexBreakdownChart({
  rows,
  volumeHhi,
  liquidityHhi,
  activeDex,
  onSelectDex,
}: DexBreakdownChartProps) {
  const regime = classifyHhiRegime(volumeHhi);

  return (
    <section className="panel" aria-labelledby="dex-panel-title">
      <div className="panel-head">
        <div>
          <p className="panel-kicker">01 · Venue Market Structure</p>
          <h2 id="dex-panel-title" className="panel-title">
            Cross-DEX Volume vs. Liquidity
          </h2>
        </div>
        <div className="hhi-badges">
          <span className="mono-badge" title="Herfindahl-Hirschman Index (0–10,000) for 24h Volume">
            Vol HHI <strong>{volumeHhi}</strong>
          </span>
          <span className="mono-badge" title="Herfindahl-Hirschman Index (0–10,000) for Active Reserves">
            Liq HHI <strong>{liquidityHhi}</strong>
          </span>
          <span className={`regime-pill ${volumeHhi >= 2500 ? 'warn' : 'calm'}`}>{regime}</span>
        </div>
      </div>

      <div className="legend-row">
        <span className="legend-item">
          <span className="legend-swatch solid" /> 24h Volume Share
        </span>
        <span className="legend-item">
          <span className="legend-swatch muted" /> Reserve USD Share
        </span>
        <span className="legend-hint">Click a venue to filter</span>
      </div>

      {rows.length === 0 ? (
        <div className="empty-state">No pools match the active filters.</div>
      ) : (
        <div className="dex-list">
          {rows.map((row) => {
            const color = DEX_COLORS[row.dexFamily];
            const isSelected = activeDex === row.dexFamily;
            const multiplier =
              row.liquiditySharePct > 0.1
                ? row.volumeSharePct / row.liquiditySharePct
                : null;
            return (
              <button
                key={row.dexFamily}
                type="button"
                className={`dex-row ${isSelected ? 'selected' : ''}`}
                onClick={() => onSelectDex(isSelected ? 'all' : row.dexFamily)}
              >
                <div className="dex-row-top">
                  <div className="dex-identity">
                    <span className="dex-dot" style={{ backgroundColor: color }} />
                    <span className="dex-name">{row.dexFamily}</span>
                    <span className="dex-count">{row.poolCount} pools</span>
                  </div>
                  <div className="dex-stats mono">
                    <span>{formatUsd(row.volume24hUsd)} vol</span>
                    <span className="sep">·</span>
                    <span>{formatUsd(row.reserveUsd)} liq</span>
                    <span className="sep">·</span>
                    <span title="Median pool 24h Vol / Reserve">
                      {formatMultiple(row.medianEfficiency)} med
                    </span>
                  </div>
                </div>

                <div className="paired-bars">
                  <div className="bar-line">
                    <div className="bar-track">
                      <div
                        className="bar-fill"
                        style={{
                          width: `${Math.max(1.5, Math.min(100, row.volumeSharePct))}%`,
                          backgroundColor: color,
                        }}
                      />
                    </div>
                    <span className="bar-label mono strong">
                      {formatPct(row.volumeSharePct)}
                    </span>
                  </div>

                  <div className="bar-line">
                    <div className="bar-track thin">
                      <div
                        className="bar-fill soft"
                        style={{
                          width: `${Math.max(1.5, Math.min(100, row.liquiditySharePct))}%`,
                          backgroundColor: color,
                        }}
                      />
                    </div>
                    <span className="bar-label mono muted">
                      {formatPct(row.liquiditySharePct)}
                    </span>
                  </div>
                </div>

                <div className="dex-row-foot mono">
                  <span>
                    Flow:{' '}
                    <strong
                      className={
                        (row.netOrderFlowImbalance ?? 0) >= 0 ? 'pos-text' : 'neg-text'
                      }
                    >
                      {row.netOrderFlowImbalance !== null
                        ? formatPct(row.netOrderFlowImbalance * 100, { signed: true })
                        : '—'}
                    </strong>
                  </span>
                  <span>
                    Vol/Liq weight:{' '}
                    <strong>{multiplier !== null ? `${multiplier.toFixed(2)}x` : '—'}</strong>
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
