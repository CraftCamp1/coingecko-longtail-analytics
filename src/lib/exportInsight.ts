import type {
  AtlasPool,
  CohortRow,
  DexBreakdownRow,
  MarketSummary,
  PoolEnrichment,
  ScatterPoint,
} from '../types';
import { classifyHhiRegime, DEX_COLORS } from './analytics';
import { formatAgeHours, formatMultiple, formatPct, formatUsd } from './format';

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeCsvCell(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  const s = String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function generatePoolsCsv(
  pools: AtlasPool[],
  enrichments: Record<string, PoolEnrichment>,
): string {
  const headers = [
    'pool_address',
    'pair',
    'base_symbol',
    'base_mint',
    'dex_family',
    'dex_id',
    'feeds',
    'price_usd',
    'reserve_usd',
    'volume_24h_usd',
    'capital_efficiency_x',
    'buys_24h',
    'sells_24h',
    'order_flow_imbalance',
    'price_change_24h_pct',
    'age_hours',
    'age_cohort',
    'realized_vol_24h_pct',
    'top10_holder_pct',
    'gini_coefficient',
    'concentration_source',
    'mint_authority_revoked',
    'freeze_authority_revoked',
  ];

  const rows = pools.map((p) => {
    const e = enrichments[p.address];
    const mintRevoked =
      e?.rpcMint?.source === 'solana-rpc' ? (e.rpcMint.mintAuthority === null ? 'yes' : 'no') : '';
    const freezeRevoked =
      e?.rpcMint?.source === 'solana-rpc'
        ? e.rpcMint.freezeAuthority === null
          ? 'yes'
          : 'no'
        : '';

    return [
      p.address,
      p.name,
      p.baseSymbol,
      p.baseMint,
      p.dexFamily,
      p.dexId,
      p.sources.join('|'),
      p.priceUsd ?? '',
      p.reserveUsd ?? '',
      p.volume24hUsd ?? '',
      p.capitalEfficiency !== null ? p.capitalEfficiency.toFixed(4) : '',
      p.buys24h,
      p.sells24h,
      p.orderFlowImbalance !== null ? p.orderFlowImbalance.toFixed(4) : '',
      p.priceChange24h !== null ? p.priceChange24h.toFixed(2) : '',
      p.ageHours !== null ? p.ageHours.toFixed(2) : '',
      p.ageCohort,
      e?.realizedVol24hPct !== null && e?.realizedVol24hPct !== undefined
        ? e.realizedVol24hPct.toFixed(2)
        : '',
      e?.effectiveTop10Pct !== null && e?.effectiveTop10Pct !== undefined
        ? e.effectiveTop10Pct.toFixed(2)
        : '',
      e?.effectiveGini !== null && e?.effectiveGini !== undefined
        ? e.effectiveGini.toFixed(4)
        : '',
      e?.concentrationSource ?? '',
      mintRevoked,
      freezeRevoked,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}

export function generateInsightMarkdown(params: {
  summary: MarketSummary;
  dexRows: DexBreakdownRow[];
  cohorts: CohortRow[];
  scatterPoints: ScatterPoint[];
  snapshotAt: string;
  permalink: string;
  filterLabel: string;
}): string {
  const { summary, dexRows, cohorts, scatterPoints, snapshotAt, permalink, filterLabel } = params;
  const topDex = summary.dominantVolumeDex;
  const dexTable = dexRows
    .map(
      (d) =>
        `| ${d.dexFamily} | ${d.poolCount} | ${formatUsd(d.volume24hUsd)} (${formatPct(d.volumeSharePct)}) | ${formatUsd(d.reserveUsd)} (${formatPct(d.liquiditySharePct)}) | ${formatMultiple(d.medianEfficiency)} | ${d.netOrderFlowImbalance !== null ? formatPct(d.netOrderFlowImbalance * 100, { signed: true }) : '—'} |`,
    )
    .join('\n');

  const cohortTable = cohorts
    .filter((c) => c.poolCount > 0)
    .map(
      (c) =>
        `| ${c.shortLabel} | ${c.poolCount} | ${formatPct(c.volumeSharePct)} | ${formatUsd(c.medianReserveUsd)} | ${formatMultiple(c.medianEfficiency)} | ${formatPct(c.medianBuySharePct)} |`,
    )
    .join('\n');

  const corrText =
    summary.concentrationVolCorrelation !== null
      ? `r = ${summary.concentrationVolCorrelation.toFixed(2)} across ${scatterPoints.length} enriched pools`
      : `${scatterPoints.length} enriched pools`;

  return [
    `# LongTail Atlas — Solana Market Structure Brief`,
    ``,
    `- **Snapshot:** ${snapshotAt} | **Slice:** ${filterLabel} (${summary.poolCount} pools)`,
    `- **24h Volume / Active Reserve:** ${formatUsd(summary.totalVolume24hUsd)} / ${formatUsd(summary.totalReserveUsd)} (${formatMultiple(summary.aggregateEfficiency)} aggregate, ${formatMultiple(summary.medianEfficiency)} median pool efficiency)`,
    `- **DEX Concentration (HHI):** Volume HHI **${summary.volumeHhi}** (${classifyHhiRegime(summary.volumeHhi)}) · Liquidity HHI **${summary.liquidityHhi}**${topDex ? ` · Leader: **${topDex.dexFamily}** (${formatPct(topDex.volumeSharePct)} of vol on ${formatPct(topDex.liquiditySharePct)} of liquidity)` : ''}`,
    `- **Order-Flow Imbalance:** ${summary.netOrderFlowImbalance !== null ? formatPct(summary.netOrderFlowImbalance * 100, { signed: true }) : '—'} net flow (${formatPct(summary.medianBuySharePct)} median pool buy share) · **<24h Fresh Pools:** ${formatPct(summary.freshPoolSharePct)} of slice`,
    `- **Holder Concentration vs 24h Realized Volatility:** ${corrText}`,
    ``,
    `## Cross-DEX Breakdown`,
    `| DEX | Pools | 24h Volume (Share) | Reserve USD (Share) | Median Vol/Liq | Net Flow |`,
    `| --- | ---: | ---: | ---: | ---: | ---: |`,
    dexTable,
    ``,
    `## Pool Age Survival Cohorts`,
    `| Cohort | Pools | Vol Share | Median Reserve | Median Vol/Liq | Median Buy % |`,
    `| --- | ---: | ---: | ---: | ---: | ---: |`,
    cohortTable,
    ``,
    `Live interactive view: ${permalink}`,
    `_Source: CoinGecko Solana On-Chain API & Solana Mainnet JSON-RPC via LongTail Atlas._`,
  ].join('\n');
}

/**
 * Generates a deterministic 1200x675 editorial SVG Insight Card suitable for
 * direct SVG download or 2x PNG rasterization via Canvas.
 */
export function generateInsightCardSvg(params: {
  summary: MarketSummary;
  dexRows: DexBreakdownRow[];
  cohorts: CohortRow[];
  topEfficientPool: AtlasPool | null;
  snapshotAt: string;
  filterLabel: string;
}): string {
  const { summary, dexRows, cohorts, topEfficientPool, snapshotAt, filterLabel } = params;
  const W = 1200;
  const H = 675;

  const formattedDate = snapshotAt.replace('T', ' ').slice(0, 16) + ' UTC';
  const topDex = summary.dominantVolumeDex;
  const headline = topDex
    ? `${topDex.dexFamily} captures ${topDex.volumeSharePct.toFixed(1)}% of Solana long-tail volume on ${topDex.liquiditySharePct.toFixed(1)}% of liquidity`
    : 'Solana Long-Tail Market Structure & Liquidity Efficiency Snapshot';

  const subline = `Vol HHI ${summary.volumeHhi} (${classifyHhiRegime(summary.volumeHhi)}) · Median pool turnover ${formatMultiple(summary.medianEfficiency)} · ${summary.poolCount} live pools (${filterLabel})`;

  // Left panel: Cross-DEX paired bars (Vol Share vs Liquidity Share)
  const dexSlice = dexRows.slice(0, 5);
  const dexBarsSvg = dexSlice
    .map((d, idx) => {
      const y = 264 + idx * 54;
      const color = DEX_COLORS[d.dexFamily] ?? '#0F766E';
      const maxBarW = 330;
      const volW = Math.max(3, (Math.min(100, d.volumeSharePct) / 100) * maxBarW);
      const liqW = Math.max(3, (Math.min(100, d.liquiditySharePct) / 100) * maxBarW);
      return `
        <g>
          <text x="56" y="${y + 14}" font-family="Inter, system-ui, sans-serif" font-size="14" font-weight="600" fill="#111827">${escapeXml(d.dexFamily)}</text>
          <text x="56" y="${y + 31}" font-family="JetBrains Mono, monospace" font-size="11" fill="#6B7280">${d.poolCount} pools · ${escapeXml(formatMultiple(d.medianEfficiency))} med</text>
          <rect x="180" y="${y + 2}" width="${volW.toFixed(1)}" height="12" rx="3" fill="${color}" />
          <text x="${(188 + volW).toFixed(1)}" y="${y + 12}" font-family="JetBrains Mono, monospace" font-size="11" font-weight="600" fill="#111827">${d.volumeSharePct.toFixed(1)}% vol</text>
          <rect x="180" y="${y + 19}" width="${liqW.toFixed(1)}" height="10" rx="3" fill="${color}" fill-opacity="0.32" />
          <text x="${(188 + liqW).toFixed(1)}" y="${y + 28}" font-family="JetBrains Mono, monospace" font-size="11" fill="#52525B">${d.liquiditySharePct.toFixed(1)}% liq</text>
        </g>
      `;
    })
    .join('');

  // Right panel: Age survival cohort volume share bars
  const maxCohortPct = Math.max(10, ...cohorts.map((c) => c.volumeSharePct));
  const cohortBarsSvg = cohorts
    .map((c, idx) => {
      const x = 660 + idx * 96;
      const chartBottom = 468;
      const maxH = 172;
      const barH = Math.max(4, (c.volumeSharePct / maxCohortPct) * maxH);
      const barY = chartBottom - barH;
      return `
        <g>
          <rect x="${x}" y="${barY.toFixed(1)}" width="62" height="${barH.toFixed(1)}" rx="4" fill="#0F766E" fill-opacity="${0.4 + idx * 0.14}" />
          <text x="${x + 31}" y="${(barY - 8).toFixed(1)}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="12" font-weight="600" fill="#111827">${c.volumeSharePct.toFixed(0)}%</text>
          <text x="${x + 31}" y="${chartBottom + 20}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="12" font-weight="600" fill="#111827">${escapeXml(c.shortLabel)}</text>
          <text x="${x + 31}" y="${chartBottom + 36}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="11" fill="#6B7280">n=${c.poolCount} · ${escapeXml(formatMultiple(c.medianEfficiency))}</text>
        </g>
      `;
    })
    .join('');

  const topPoolText = topEfficientPool
    ? `Top turnover: ${topEfficientPool.baseSymbol}/${topEfficientPool.quoteSymbol} (${topEfficientPool.dexFamily}) at ${formatMultiple(topEfficientPool.capitalEfficiency)} (${formatAgeHours(topEfficientPool.ageHours)} old)`
    : 'Live Solana DEX liquidity & order-flow telemetry';

  const kpis = [
    { label: '24H VOLUME', value: formatUsd(summary.totalVolume24hUsd) },
    { label: 'ACTIVE RESERVES', value: formatUsd(summary.totalReserveUsd) },
    { label: 'MEDIAN VOL/LIQ', value: formatMultiple(summary.medianEfficiency) },
    {
      label: 'NET ORDER FLOW',
      value:
        summary.netOrderFlowImbalance !== null
          ? formatPct(summary.netOrderFlowImbalance * 100, { signed: true })
          : '—',
    },
    { label: 'VOL / LIQ HHI', value: `${summary.volumeHhi} / ${summary.liquidityHhi}` },
  ];

  const kpiSvg = kpis
    .map((k, i) => {
      const x = 48 + i * 224;
      return `
        <g>
          <rect x="${x}" y="138" width="208" height="68" rx="8" fill="#FFFFFF" stroke="#E5E3DC" stroke-width="1" />
          <text x="${x + 14}" y="160" font-family="Inter, system-ui, sans-serif" font-size="10" font-weight="600" letter-spacing="0.08em" fill="#6B7280">${escapeXml(k.label)}</text>
          <text x="${x + 14}" y="190" font-family="JetBrains Mono, monospace" font-size="20" font-weight="600" fill="#111827">${escapeXml(k.value)}</text>
        </g>
      `;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#F8F7F4" />
  <rect x="0" y="0" width="${W}" height="6" fill="#0F766E" />

  <text x="48" y="42" font-family="Inter, system-ui, sans-serif" font-size="12" font-weight="700" letter-spacing="0.12em" fill="#0F766E">LONGTAIL ATLAS · SOLANA MARKET STRUCTURE REPORT</text>
  <text x="1152" y="42" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="12" fill="#52525B">${escapeXml(formattedDate)}</text>

  <text x="48" y="84" font-family="Georgia, 'Times New Roman', serif" font-size="29" font-weight="700" fill="#111827">${escapeXml(headline)}</text>
  <text x="48" y="112" font-family="Inter, system-ui, sans-serif" font-size="14" fill="#52525B">${escapeXml(subline)}</text>

  ${kpiSvg}

  <rect x="48" y="224" width="548" height="352" rx="10" fill="#FFFFFF" stroke="#E5E3DC" stroke-width="1" />
  <text x="66" y="250" font-family="Inter, system-ui, sans-serif" font-size="13" font-weight="700" letter-spacing="0.04em" fill="#111827">CROSS-DEX VOLUME VS. LIQUIDITY SHARE</text>
  ${dexBarsSvg}
  <text x="66" y="556" font-family="Inter, system-ui, sans-serif" font-size="11" fill="#6B7280">Solid bar = 24h Volume share · Tinted bar = Active Reserve USD share</text>

  <rect x="616" y="224" width="536" height="352" rx="10" fill="#FFFFFF" stroke="#E5E3DC" stroke-width="1" />
  <text x="636" y="250" font-family="Inter, system-ui, sans-serif" font-size="13" font-weight="700" letter-spacing="0.04em" fill="#111827">POOL AGE SURVIVAL COHORTS (24H VOLUME SHARE)</text>
  <line x1="644" y1="468" x2="1132" y2="468" stroke="#E5E3DC" stroke-width="1" />
  ${cohortBarsSvg}
  <text x="636" y="544" font-family="JetBrains Mono, monospace" font-size="11" fill="#0F766E">${escapeXml(topPoolText)}</text>
  <text x="636" y="562" font-family="Inter, system-ui, sans-serif" font-size="11" fill="#6B7280">Median cohort Vol/Liq shown beneath each bar · Fresh &lt;24h share: ${summary.freshPoolSharePct.toFixed(1)}%</text>

  <line x1="48" y1="604" x2="1152" y2="604" stroke="#E5E3DC" stroke-width="1" />
  <text x="48" y="632" font-family="Inter, system-ui, sans-serif" font-size="12" font-weight="600" fill="#111827">Powered by CoinGecko API &amp; Solana Mainnet RPC</text>
  <text x="48" y="650" font-family="JetBrains Mono, monospace" font-size="11" fill="#6B7280">https://craftcamp1.github.io/coingecko-longtail-analytics/</text>
  <text x="1152" y="636" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="11" fill="#52525B">Enriched sample: ${summary.enrichedCount} pools · Concentration/Vol r=${summary.concentrationVolCorrelation !== null ? summary.concentrationVolCorrelation.toFixed(2) : 'n/a'}</text>
</svg>`;
}

export function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function rasterizeSvgToPngBlob(svgMarkup: string, scale = 2): Promise<Blob> {
  const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Failed to rasterize SVG insight card'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = 1200 * scale;
    canvas.height = 675 * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, 1200, 675);
    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), 'image/png'),
    );
    if (!pngBlob) throw new Error('Canvas PNG export failed');
    return pngBlob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
