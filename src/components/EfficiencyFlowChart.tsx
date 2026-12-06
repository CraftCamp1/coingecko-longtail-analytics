import type { AtlasPool } from '../types';
import { DEX_COLORS } from '../lib/analytics';
import { formatAgeHours, formatMultiple, formatPct, formatUsd } from '../lib/format';

interface EfficiencyFlowChartProps {
  pools: AtlasPool[];
  selectedPoolAddress: string | null;
  onSelectPool: (pool: AtlasPool) => void;
}

export function EfficiencyFlowChart({
  pools,
  selectedPoolAddress,
  onSelectPool,
}: EfficiencyFlowChartProps) {
  const activeLiquid = pools.filter(
    (p) => p.capitalEfficiency !== null && (p.volume24hUsd ?? 0) > 0 && (p.reserveUsd ?? 0) >= 1_000,
  );
  const sourceList =
    activeLiquid.length > 0
      ? activeLiquid
      : pools.filter((p) => p.capitalEfficiency !== null && (p.volume24hUsd ?? 0) > 0);
  const ranked = [...sourceList]
    .sort((a, b) => (b.capitalEfficiency ?? 0) - (a.capitalEfficiency ?? 0))
    .slice(0, 8);

  const maxLogEff = Math.max(
    1,
    ...ranked.map((p) => Math.log10(Math.max(1, (p.capitalEfficiency ?? 0) + 1))),
  );

  return (
    <section className="panel" aria-labelledby="eff-panel-title">
      <div className="panel-head">
        <div>
          <p className="panel-kicker">02 · Capital Velocity &amp; Order Flow</p>
          <h2 id="eff-panel-title" className="panel-title">
            Capital Efficiency &amp; Buy/Sell Imbalance
          </h2>
        </div>
        <span className="mono-badge">Top {ranked.length} by 24h Vol/Reserve</span>
      </div>

      <div className="eff-header mono">
        <span>Pool / Venue</span>
        <span>Turnover (24h Vol / Liq)</span>
        <span>24h Order-Flow Imbalance</span>
      </div>

      {ranked.length === 0 ? (
        <div className="empty-state">No active pools with reserve and volume data in this slice.</div>
      ) : (
        <div className="eff-list">
          {ranked.map((pool) => {
            const eff = pool.capitalEfficiency ?? 0;
            const logWidthPct = Math.min(
              100,
              Math.max(4, (Math.log10(Math.max(1, eff + 1)) / maxLogEff) * 100),
            );
            const imb = pool.orderFlowImbalance ?? 0;
            const imbPct = Math.min(100, Math.abs(imb) * 100);
            const isChurn = eff >= 50;
            const isSelected = selectedPoolAddress === pool.address;

            return (
              <button
                key={pool.address}
                type="button"
                className={`eff-row ${isSelected ? 'selected' : ''}`}
                onClick={() => onSelectPool(pool)}
              >
                <div className="eff-pool-cell">
                  <div className="eff-pair-line">
                    <span
                      className="dex-dot"
                      style={{ backgroundColor: DEX_COLORS[pool.dexFamily] }}
                    />
                    <span className="eff-symbol">{pool.baseSymbol}</span>
                    <span className="eff-quote">/{pool.quoteSymbol}</span>
                  </div>
                  <div className="eff-meta mono">
                    {pool.dexFamily} · {formatAgeHours(pool.ageHours)} · {formatUsd(pool.reserveUsd)}
                  </div>
                </div>

                <div className="eff-bar-cell">
                  <div className="bar-track">
                    <div
                      className={`bar-fill ${isChurn ? 'churn' : 'teal'}`}
                      style={{ width: `${logWidthPct}%` }}
                    />
                  </div>
                  <div className="eff-val-line mono">
                    <strong>{formatMultiple(eff)}</strong>
                    {isChurn ? <span className="micro-flag">churn</span> : null}
                  </div>
                </div>

                <div className="imb-cell">
                  <div className="diverging-track" aria-label={`Order-flow imbalance ${formatPct(imb * 100, { signed: true })}`}>
                    <div className="diverging-zero" />
                    {imb >= 0 ? (
                      <div
                        className="diverging-bar pos"
                        style={{ left: '50%', width: `${imbPct / 2}%` }}
                      />
                    ) : (
                      <div
                        className="diverging-bar neg"
                        style={{ left: `${50 - imbPct / 2}%`, width: `${imbPct / 2}%` }}
                      />
                    )}
                  </div>
                  <div className="eff-val-line mono">
                    <strong className={imb >= 0 ? 'pos-text' : 'neg-text'}>
                      {formatPct(imb * 100, { signed: true })}
                    </strong>
                    <span className="muted-tiny">
                      {pool.buys24h}B/{pool.sells24h}S
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
