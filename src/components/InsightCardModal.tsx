import { useMemo, useState } from 'react';
import type {
  AtlasPool,
  CohortRow,
  DexBreakdownRow,
  MarketSummary,
  PoolEnrichment,
  ScatterPoint,
} from '../types';
import {
  generateInsightCardSvg,
  generateInsightMarkdown,
  generatePoolsCsv,
  rasterizeSvgToPngBlob,
  triggerFileDownload,
} from '../lib/exportInsight';

interface InsightCardModalProps {
  pools: AtlasPool[];
  enrichments: Record<string, PoolEnrichment>;
  summary: MarketSummary;
  dexRows: DexBreakdownRow[];
  cohorts: CohortRow[];
  scatterPoints: ScatterPoint[];
  snapshotAt: string;
  filterLabel: string;
  permalink: string;
  onClose: () => void;
}

export function InsightCardModal({
  pools,
  enrichments,
  summary,
  dexRows,
  cohorts,
  scatterPoints,
  snapshotAt,
  filterLabel,
  permalink,
  onClose,
}: InsightCardModalProps) {
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [exportingPng, setExportingPng] = useState(false);

  const topEfficientPool = useMemo(() => {
    const valid = pools.filter((p) => p.capitalEfficiency !== null && (p.reserveUsd ?? 0) >= 10_000);
    if (valid.length === 0) return null;
    return [...valid].sort((a, b) => (b.capitalEfficiency ?? 0) - (a.capitalEfficiency ?? 0))[0];
  }, [pools]);

  const svgMarkup = useMemo(
    () =>
      generateInsightCardSvg({
        summary,
        dexRows,
        cohorts,
        topEfficientPool,
        snapshotAt,
        filterLabel,
      }),
    [summary, dexRows, cohorts, topEfficientPool, snapshotAt, filterLabel],
  );

  const svgDataUri = useMemo(
    () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`,
    [svgMarkup],
  );

  const stamp = snapshotAt.slice(0, 10);

  const flashStatus = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(null), 2600);
  };

  const handleDownloadSvg = () => {
    triggerFileDownload(
      new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' }),
      `longtail-atlas-insight-${stamp}.svg`,
    );
    flashStatus('Downloaded vector SVG insight card.');
  };

  const handleDownloadPng = async () => {
    setExportingPng(true);
    try {
      const pngBlob = await rasterizeSvgToPngBlob(svgMarkup, 2);
      triggerFileDownload(pngBlob, `longtail-atlas-insight-${stamp}.png`);
      flashStatus('Downloaded 2400×1350 PNG insight card.');
    } catch {
      flashStatus('PNG rasterization failed — use SVG export instead.');
    } finally {
      setExportingPng(false);
    }
  };

  const handleDownloadCsv = () => {
    const csv = generatePoolsCsv(pools, enrichments);
    triggerFileDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      `longtail-atlas-pools-${stamp}.csv`,
    );
    flashStatus(`Downloaded CSV (${pools.length} pools).`);
  };

  const handleCopyMarkdown = async () => {
    const md = generateInsightMarkdown({
      summary,
      dexRows,
      cohorts,
      scatterPoints,
      snapshotAt,
      permalink,
      filterLabel,
    });
    try {
      await navigator.clipboard.writeText(md);
      flashStatus('Copied Markdown research brief to clipboard.');
    } catch {
      triggerFileDownload(
        new Blob([md], { type: 'text/markdown;charset=utf-8' }),
        `longtail-atlas-brief-${stamp}.md`,
      );
      flashStatus('Downloaded Markdown research brief.');
    }
  };

  const handleCopyPermalink = async () => {
    try {
      await navigator.clipboard.writeText(permalink);
      flashStatus('Copied live permalink with active filters.');
    } catch {
      flashStatus(permalink);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="export-modal-title">
      <div className="modal-card wide">
        <div className="modal-head">
          <div>
            <p className="panel-kicker">Shareable Research Artifact</p>
            <h2 id="export-modal-title" className="panel-title">
              Export Insight Card &amp; Verifiable Data
            </h2>
          </div>
          <button type="button" className="icon-close" onClick={onClose} aria-label="Close export modal">
            ×
          </button>
        </div>

        <div className="card-preview-frame">
          <img
            src={svgDataUri}
            alt="LongTail Atlas Shareable Market Structure Insight Card"
            className="card-preview-img"
          />
        </div>

        <div className="export-actions">
          <button
            type="button"
            className="btn-primary"
            disabled={exportingPng}
            onClick={handleDownloadPng}
          >
            {exportingPng ? 'Rendering PNG…' : 'Download PNG (2x)'}
          </button>
          <button type="button" className="btn-secondary" onClick={handleDownloadSvg}>
            Download SVG
          </button>
          <button type="button" className="btn-secondary" onClick={handleCopyMarkdown}>
            Copy Markdown Brief
          </button>
          <button type="button" className="btn-secondary" onClick={handleDownloadCsv}>
            Download CSV ({pools.length})
          </button>
          <button type="button" className="btn-secondary" onClick={handleCopyPermalink}>
            Copy Permalink
          </button>
        </div>

        {statusMsg ? <div className="export-status mono">{statusMsg}</div> : null}

        <div className="permalink-row mono">
          <span className="permalink-label">State Permalink</span>
          <input type="text" readOnly value={permalink} aria-label="Permalink URL" />
        </div>
      </div>
    </div>
  );
}
