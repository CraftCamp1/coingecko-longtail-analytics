import type { AgeCohortKey, CohortRow } from '../types';
import { formatMultiple, formatPct, formatUsd } from '../lib/format';

interface AgeCohortChartProps {
  cohorts: CohortRow[];
  activeCohort: 'all' | AgeCohortKey;
  onSelectCohort: (cohort: 'all' | AgeCohortKey) => void;
}

export function AgeCohortChart({
  cohorts,
  activeCohort,
  onSelectCohort,
}: AgeCohortChartProps) {
  const maxVolShare = Math.max(10, ...cohorts.map((c) => c.volumeSharePct));

  return (
    <section className="panel" aria-labelledby="cohort-panel-title">
      <div className="panel-head">
        <div>
          <p className="panel-kicker">03 · Lifecycle Survival</p>
          <h2 id="cohort-panel-title" className="panel-title">
            Pool Age Survival Cohorts
          </h2>
        </div>
        {activeCohort !== 'all' ? (
          <button
            type="button"
            className="text-btn"
            onClick={() => onSelectCohort('all')}
          >
            Clear cohort filter
          </button>
        ) : (
          <span className="mono-badge">Click cohort to filter</span>
        )}
      </div>

      <div className="cohort-bars" role="group" aria-label="24h volume share by pool age cohort">
        {cohorts.map((c, idx) => {
          const isSelected = activeCohort === c.key;
          const heightPct = c.poolCount > 0 ? Math.max(6, (c.volumeSharePct / maxVolShare) * 100) : 2;
          return (
            <button
              key={c.key}
              type="button"
              className={`cohort-col ${isSelected ? 'selected' : ''} ${c.poolCount === 0 ? 'empty' : ''}`}
              onClick={() => onSelectCohort(isSelected ? 'all' : c.key)}
            >
              <span className="cohort-pct mono">{formatPct(c.volumeSharePct, { decimals: 0 })}</span>
              <div className="cohort-bar-wrap">
                <div
                  className="cohort-bar"
                  style={{
                    height: `${heightPct}%`,
                    opacity: c.poolCount > 0 ? 0.42 + idx * 0.14 : 0.15,
                  }}
                />
              </div>
              <span className="cohort-label">{c.shortLabel}</span>
              <span className="cohort-n mono">n={c.poolCount}</span>
            </button>
          );
        })}
      </div>

      <div className="cohort-table-wrap">
        <table className="mini-table">
          <thead>
            <tr>
              <th>Cohort</th>
              <th className="num">Pools</th>
              <th className="num">Med. Reserve</th>
              <th className="num">Med. Vol/Liq</th>
              <th className="num">Med. Buy %</th>
              <th className="num">Med. |24h Δ|</th>
            </tr>
          </thead>
          <tbody>
            {cohorts.map((c) => {
              const isSelected = activeCohort === c.key;
              return (
                <tr
                  key={c.key}
                  className={isSelected ? 'selected' : ''}
                  onClick={() => onSelectCohort(isSelected ? 'all' : c.key)}
                >
                  <td>{c.shortLabel}</td>
                  <td className="num mono">{c.poolCount}</td>
                  <td className="num mono">{formatUsd(c.medianReserveUsd)}</td>
                  <td className="num mono">{formatMultiple(c.medianEfficiency)}</td>
                  <td className="num mono">{formatPct(c.medianBuySharePct)}</td>
                  <td className="num mono">{formatPct(c.medianAbsChange24h)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
