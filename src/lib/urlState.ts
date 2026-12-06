import type { AgeCohortKey, DexFamily, FeedSource, SortKey, UrlFilterState } from '../types';

const VALID_FEEDS: ReadonlySet<string> = new Set(['all', 'trending', 'top', 'new']);
const VALID_DEXES: ReadonlySet<string> = new Set([
  'all',
  'Raydium',
  'PumpSwap',
  'Meteora',
  'Orca',
  'Other',
]);
const VALID_COHORTS: ReadonlySet<string> = new Set([
  'all',
  'lt6h',
  'h6to24',
  'd1to7',
  'd7to30',
  'gt30d',
]);
const VALID_SORTS: ReadonlySet<string> = new Set([
  'volume',
  'reserve',
  'efficiency',
  'imbalance',
  'age',
]);

export const DEFAULT_URL_STATE: UrlFilterState = {
  feed: 'all',
  dex: 'all',
  cohort: 'all',
  minLiquidity: 0,
  scatterX: 'top10',
  sortBy: 'volume',
  selectedPool: null,
  search: '',
};

export function parseUrlState(search: string): UrlFilterState {
  const params = new URLSearchParams(search);
  const feedRaw = params.get('feed') ?? 'all';
  const dexRaw = params.get('dex') ?? 'all';
  const cohortRaw = params.get('cohort') ?? 'all';
  const minLiqRaw = Number(params.get('minLiq') ?? '0');
  const scatterXRaw = params.get('x') ?? 'top10';
  const sortRaw = params.get('sort') ?? 'volume';
  const poolRaw = params.get('pool')?.trim() || null;
  const qRaw = params.get('q')?.trim() || '';

  return {
    feed: VALID_FEEDS.has(feedRaw) ? (feedRaw as 'all' | FeedSource) : 'all',
    dex: VALID_DEXES.has(dexRaw) ? (dexRaw as 'all' | DexFamily) : 'all',
    cohort: VALID_COHORTS.has(cohortRaw) ? (cohortRaw as 'all' | AgeCohortKey) : 'all',
    minLiquidity: Number.isFinite(minLiqRaw) && minLiqRaw >= 0 ? minLiqRaw : 0,
    scatterX: scatterXRaw === 'gini' ? 'gini' : 'top10',
    sortBy: VALID_SORTS.has(sortRaw) ? (sortRaw as SortKey) : 'volume',
    selectedPool: poolRaw,
    search: qRaw,
  };
}

export function serializeUrlState(state: UrlFilterState): string {
  const params = new URLSearchParams();
  if (state.feed !== 'all') params.set('feed', state.feed);
  if (state.dex !== 'all') params.set('dex', state.dex);
  if (state.cohort !== 'all') params.set('cohort', state.cohort);
  if (state.minLiquidity > 0) params.set('minLiq', String(state.minLiquidity));
  if (state.scatterX !== 'top10') params.set('x', state.scatterX);
  if (state.sortBy !== 'volume') params.set('sort', state.sortBy);
  if (state.selectedPool) params.set('pool', state.selectedPool);
  if (state.search.trim()) params.set('q', state.search.trim());
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}
