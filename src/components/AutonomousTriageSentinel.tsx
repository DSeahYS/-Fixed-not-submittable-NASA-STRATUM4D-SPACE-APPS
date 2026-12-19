import { useState, useEffect, useMemo } from 'react';
import {
  Cpu,
  X,
  Search,
  AlertTriangle,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Sparkles,
  Send,
  RefreshCw,
  Copy,
  Check,
  Flame,
} from 'lucide-react';
import { useModalDialog } from './shell/useModalDialog';
import { askPlanetaryTriage, FREE_MODELS, AI_LABEL_TEMPLATE, getTriageLabel } from '../lib/openrouter';
import { fetchActiveEONETEvents, enrichEonetEvents, type EONETEvent } from '../lib/eonet';
import { fmtSigned } from '../lib/glossary';
import type { BasinFeature } from './Globe';

export interface AutonomousTriageSentinelProps {
  selectedBasin: BasinFeature | null;
  allBasins: BasinFeature[];
  onSelectBasin: (basin: BasinFeature) => void;
  className?: string;
  eonetEvents?: EONETEvent[];
  isStudentMode?: boolean;
}

interface AnomalyRow {
  basin: BasinFeature;
  basinId: string;
  basinName: string;
  continent: string;
  zHr: number;
  absZ: number;
  qFdr: number;
  slope: number;
  isSignificant: boolean;
  consensusLabel: string;
  consensusShort: string;
  consensusRank: number;
  methodsDisagree: boolean;
  jplCsr: 'AGREE' | 'DIVERGE' | 'N/A';
  hazardEvents: EONETEvent[];
  verdictLabel: string;
}

interface SummaryContext {
  basinId: string;
  basinName: string;
  zHr: number;
  qFdr: number;
  slope: number;
  consensusLabel: string;
  jplCsr: 'AGREE' | 'DIVERGE' | 'N/A';
  hazardCount: number;
  verdictLabel: string;
}

type FilterChip = 'all' | 'significant' | 'disputed' | 'hazard';
type SortColumn = 'region' | 'absZ' | 'qFdr' | 'slope' | 'consensus' | 'jplCsr' | 'eonet';
type SortDir = 'asc' | 'desc';

function formatQ(q: number): string {
  if (!Number.isFinite(q)) return '—';
  return q < 0.001 ? '<0.001' : q.toFixed(3);
}

function defaultDirFor(col: SortColumn): SortDir {
  if (col === 'qFdr' || col === 'region' || col === 'consensus' || col === 'jplCsr') {
    return 'asc';
  }
  return 'desc';
}

export default function AutonomousTriageSentinel({
  selectedBasin,
  allBasins,
  onSelectBasin,
  className,
  eonetEvents: externalEonetEvents,
  isStudentMode = false,
}: AutonomousTriageSentinelProps) {
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  const [filterChip, setFilterChip] = useState<FilterChip>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortCol, setSortCol] = useState<SortColumn>('absZ');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [rawEonetEvents, setRawEonetEvents] = useState<EONETEvent[]>([]);
  const [activeSummary, setActiveSummary] = useState<SummaryContext | null>(null);
  const [summaryResponse, setSummaryResponse] = useState<string>('');
  const [isInferring, setIsInferring] = useState(false);
  const [modelUsed, setModelUsed] = useState<string>(FREE_MODELS[0]);
  const [responseLabel, setResponseLabel] = useState<string>(AI_LABEL_TEMPLATE);
  const [responseIsLive, setResponseIsLive] = useState(false);
  const [customPrompt, setCustomPrompt] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (externalEonetEvents && externalEonetEvents.length > 0) return;
    let active = true;
    fetchActiveEONETEvents().then((evs) => {
      if (active) {
        setRawEonetEvents(enrichEonetEvents(evs, allBasins));
      }
    });
    return () => {
      active = false;
    };
  }, [externalEonetEvents, allBasins]);

  const activeEonetEvents =
    externalEonetEvents && externalEonetEvents.length > 0 ? externalEonetEvents : rawEonetEvents;

  const eonetByBasin = useMemo(() => {
    const map = new Map<string, EONETEvent[]>();
    for (const ev of activeEonetEvents) {
      const targetId = ev.hostBasinId || ev.nearestBasinId;
      if (!targetId) continue;
      const list = map.get(targetId);
      if (list) list.push(ev);
      else map.set(targetId, [ev]);
    }
    return map;
  }, [activeEonetEvents]);

  const rows = useMemo<AnomalyRow[]>(() => {
    return allBasins.map((basin) => {
      const p = basin.properties;
      const basinId = p.basin_id;
      const basinName = p.basin_name ?? p.name ?? basinId;
      const zHr = Number.isFinite(p.mann_kendall_z) ? p.mann_kendall_z : 0;
      const qFdr = Number.isFinite(p.p_value_fdr)
        ? p.p_value_fdr
        : Number.isFinite(p.p_value_raw)
          ? p.p_value_raw
          : 1;
      const slope = Number.isFinite(p.theil_sen_slope) ? p.theil_sen_slope : 0;
      const isSignificant = qFdr < 0.05;
      const consensusRaw = p.four_test_consensus?.consensus ?? p.test_consensus ?? 'UNAVAILABLE';
      const methodsDisagree =
        Boolean(p.four_test_consensus?.methods_disagree) || consensusRaw === 'METHODS_DISAGREE';

      let consensusShort = 'N/A';
      let consensusRank = 3;
      if (consensusRaw === 'AGREE_SIGNIFICANT') {
        consensusShort = '4/4 sig.';
        consensusRank = 0;
      } else if (methodsDisagree) {
        consensusShort = 'Disputed';
        consensusRank = 1;
      } else if (consensusRaw === 'AGREE_NOT_SIGNIFICANT') {
        consensusShort = '4/4 n.s.';
        consensusRank = 2;
      }

      const jplCsr: AnomalyRow['jplCsr'] =
        p.jpl_csr_agreement === 'AGREE'
          ? 'AGREE'
          : p.jpl_csr_agreement === 'DIVERGE'
            ? 'DIVERGE'
            : 'N/A';

      const hazardEvents = eonetByBasin.get(basinId) ?? [];
      const verdictLabel = !isSignificant
        ? 'not significant'
        : slope < 0
          ? 'significant drying'
          : 'significant wetting';

      return {
        basin,
        basinId,
        basinName,
        continent: p.continent ?? '',
        zHr,
        absZ: Math.abs(zHr),
        qFdr,
        slope,
        isSignificant,
        consensusLabel: consensusRaw,
        consensusShort,
        consensusRank,
        methodsDisagree,
        jplCsr,
        hazardEvents,
        verdictLabel,
      };
    });
  }, [allBasins, eonetByBasin]);

  const counts = useMemo(() => {
    let significant = 0;
    let disputed = 0;
    let hazard = 0;
    for (const r of rows) {
      if (r.isSignificant) significant += 1;
      if (r.methodsDisagree) disputed += 1;
      if (r.hazardEvents.length > 0) hazard += 1;
    }
    return { all: rows.length, significant, disputed, hazard };
  }, [rows]);

  const filteredAndSortedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = rows.filter((row) => {
      if (filterChip === 'significant' && !row.isSignificant) return false;
      if (filterChip === 'disputed' && !row.methodsDisagree) return false;
      if (filterChip === 'hazard' && row.hazardEvents.length === 0) return false;
      if (!q) return true;
      if (row.basinName.toLowerCase().includes(q)) return true;
      if (row.basinId.toLowerCase().includes(q)) return true;
      if (row.continent.toLowerCase().includes(q)) return true;
      return row.hazardEvents.some(
        (ev) => ev.title.toLowerCase().includes(q) || ev.category.toLowerCase().includes(q)
      );
    });

    const dir = sortDir === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
      let cmp = 0;
      switch (sortCol) {
        case 'region':
          cmp = a.basinName.localeCompare(b.basinName);
          break;
        case 'absZ':
          cmp = a.absZ - b.absZ;
          break;
        case 'qFdr':
          cmp = a.qFdr - b.qFdr;
          break;
        case 'slope':
          cmp = a.slope - b.slope;
          break;
        case 'consensus':
          cmp = a.consensusRank - b.consensusRank;
          break;
        case 'jplCsr': {
          const rank = (v: AnomalyRow['jplCsr']) => (v === 'DIVERGE' ? 0 : v === 'AGREE' ? 1 : 2);
          cmp = rank(a.jplCsr) - rank(b.jplCsr);
          break;
        }
        case 'eonet':
          cmp = a.hazardEvents.length - b.hazardEvents.length;
          break;
      }
      if (cmp !== 0) return cmp * dir;
      if (b.absZ !== a.absZ) return b.absZ - a.absZ;
      return a.basinName.localeCompare(b.basinName);
    });

    return filtered;
  }, [rows, filterChip, searchQuery, sortCol, sortDir]);

  const handleSort = (col: SortColumn) => {
    if (sortCol === col) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(col);
      setSortDir(defaultDirFor(col));
    }
  };

  const handleOpenSummary = async (row: AnomalyRow) => {
    const ctx: SummaryContext = {
      basinId: row.basinId,
      basinName: row.basinName,
      zHr: row.zHr,
      qFdr: row.qFdr,
      slope: row.slope,
      consensusLabel: row.consensusLabel,
      jplCsr: row.jplCsr,
      hazardCount: row.hazardEvents.length,
      verdictLabel: row.verdictLabel,
    };
    setActiveSummary(ctx);
    setIsSummaryOpen(true);
    setIsInferring(true);
    setSummaryResponse('');
    onSelectBasin(row.basin);

    const promptText = `Summarise these GRACE / GRACE-FO statistics for a student audience.
Region: ${ctx.basinName} (${ctx.basinId})
Trend classification: ${ctx.verdictLabel}
Theil-Sen slope: ${fmtSigned(ctx.slope, 2)} cm/yr
Hamed-Rao Mann-Kendall Z_HR: ${fmtSigned(ctx.zHr, 2)} (|z_HR| = ${Math.abs(ctx.zHr).toFixed(2)})
BH-FDR adjusted q_fdr: ${formatQ(ctx.qFdr)}
4-test consensus: ${ctx.consensusLabel}
JPL vs CSR agreement: ${ctx.jplCsr}
Overlapping active EONET hazard events: ${ctx.hazardCount}

Please cover:
1. What the trend shows, using the supplied statistics.
2. Possible explanations (monsoon shifts, orographic barriers, groundwater use), labelled clearly as hypotheses.
3. A linear extrapolation to 2035 and its limits.
4. What these statistics do not show.`;

    try {
      const res = await askPlanetaryTriage(promptText, row.basin);
      setSummaryResponse(res.text);
      setModelUsed(res.modelUsed);
      setResponseIsLive(res.isLive);
      setResponseLabel(getTriageLabel(res.isLive));
    } catch (err) {
      setSummaryResponse(
        `Summary failed: ${err instanceof Error ? err.message : 'could not complete the request.'}`
      );
    } finally {
      setIsInferring(false);
    }
  };

  const handleCustomQuery = async () => {
    if (!customPrompt.trim() || isInferring) return;
    setIsInferring(true);
    const p = customPrompt;
    setCustomPrompt('');
    try {
      const res = await askPlanetaryTriage(p, selectedBasin);
      setSummaryResponse(res.text);
      setModelUsed(res.modelUsed);
      setResponseIsLive(res.isLive);
      setResponseLabel(getTriageLabel(res.isLive));
    } catch (err) {
      setSummaryResponse(`Request failed: ${err instanceof Error ? err.message : 'unknown error'}`);
    } finally {
      setIsInferring(false);
    }
  };

  const copyText = (txt: string) => {
    void navigator.clipboard.writeText(txt);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const chips: Array<{ id: FilterChip; label: string }> = [
    { id: 'all', label: `All (${counts.all})` },
    { id: 'significant', label: `Significant only (${counts.significant})` },
    { id: 'disputed', label: `Disputed only (${counts.disputed})` },
    { id: 'hazard', label: `EONET overlap (${counts.hazard})` },
  ];

  const selectedBasinId = selectedBasin?.properties.basin_id ?? null;

  const renderSortIcon = (col: SortColumn) => {
    if (sortCol !== col) return <ArrowUpDown size={11} className="opacity-50" aria-hidden="true" />;
    return sortDir === 'asc' ? <ArrowUp size={11} aria-hidden="true" /> : <ArrowDown size={11} aria-hidden="true" />;
  };

  const ariaSort = (col: SortColumn): 'ascending' | 'descending' | 'none' =>
    sortCol !== col ? 'none' : sortDir === 'asc' ? 'ascending' : 'descending';

  const zClass = (z: number) => (z < 0 ? 'text-dry-3' : 'text-wet-3');

  return (
    <>
      <div className={className || 'flex w-full flex-col text-label'}>
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
          <div className="flex min-w-0 flex-col">
            <span className="text-label font-medium text-ink-1">
              Global Anomaly &amp; Hazard Table
            </span>
            <span className="tnum text-caption text-ink-3">
              {isStudentMode
                ? `Sorted directly from real test statistics and live NASA hazard overlaps (${filteredAndSortedRows.length} shown)`
                : `Real Hamed–Rao |z_HR|, BH-FDR q_fdr, Theil–Sen slope, consensus & JPL/CSR (${filteredAndSortedRows.length} shown)`}
            </span>
          </div>
        </div>

        <div className="relative mb-2">
          <Search
            size={14}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter regions or active hazards..."
            aria-label="Filter anomaly table regions"
            className="field w-full pl-8 pr-7 text-caption"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="btn btn-ghost btn-sm absolute right-1 top-1/2 -translate-y-1/2 px-1"
            >
              <X size={12} aria-hidden="true" />
            </button>
          )}
        </div>

        <div role="group" aria-label="Anomaly table filters" className="mb-2 flex flex-wrap gap-1.5">
          {chips.map((chip) => {
            const active = filterChip === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilterChip(chip.id)}
                className={`btn btn-sm tnum ${active ? 'btn-primary' : 'btn-secondary text-ink-2'}`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        <div className="custom-scrollbar max-h-80 overflow-auto rounded border border-line bg-surface-1">
          {filteredAndSortedRows.length === 0 ? (
            <p className="m-0 py-6 text-center text-caption text-ink-3">
              No regions match the current filter.
            </p>
          ) : (
            <table className="w-full min-w-[540px] border-collapse text-caption">
              <thead className="sticky top-0 z-10 border-b border-line bg-surface-2 text-ink-3">
                <tr>
                  <th scope="col" aria-sort={ariaSort('region')} className="px-2 py-1.5 text-left font-medium">
                    <button
                      type="button"
                      onClick={() => handleSort('region')}
                      className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-caption font-medium text-ink-2 hover:text-ink-1"
                    >
                      Region {renderSortIcon('region')}
                    </button>
                  </th>
                  <th scope="col" aria-sort={ariaSort('absZ')} className="px-2 py-1.5 text-right font-medium">
                    <button
                      type="button"
                      onClick={() => handleSort('absZ')}
                      className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-caption font-medium text-ink-2 hover:text-ink-1"
                    >
                      |z_HR| {renderSortIcon('absZ')}
                    </button>
                  </th>
                  <th scope="col" aria-sort={ariaSort('qFdr')} className="px-2 py-1.5 text-right font-medium">
                    <button
                      type="button"
                      onClick={() => handleSort('qFdr')}
                      className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-caption font-medium text-ink-2 hover:text-ink-1"
                    >
                      q_fdr {renderSortIcon('qFdr')}
                    </button>
                  </th>
                  <th scope="col" aria-sort={ariaSort('slope')} className="px-2 py-1.5 text-right font-medium">
                    <button
                      type="button"
                      onClick={() => handleSort('slope')}
                      className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-caption font-medium text-ink-2 hover:text-ink-1"
                    >
                      Slope {renderSortIcon('slope')}
                    </button>
                  </th>
                  <th scope="col" aria-sort={ariaSort('consensus')} className="px-2 py-1.5 text-left font-medium">
                    <button
                      type="button"
                      onClick={() => handleSort('consensus')}
                      className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-caption font-medium text-ink-2 hover:text-ink-1"
                    >
                      Consensus {renderSortIcon('consensus')}
                    </button>
                  </th>
                  <th scope="col" aria-sort={ariaSort('jplCsr')} className="px-2 py-1.5 text-left font-medium">
                    <button
                      type="button"
                      onClick={() => handleSort('jplCsr')}
                      className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-caption font-medium text-ink-2 hover:text-ink-1"
                    >
                      JPL/CSR {renderSortIcon('jplCsr')}
                    </button>
                  </th>
                  <th scope="col" aria-sort={ariaSort('eonet')} className="px-2 py-1.5 text-right font-medium">
                    <button
                      type="button"
                      onClick={() => handleSort('eonet')}
                      className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-caption font-medium text-ink-2 hover:text-ink-1"
                    >
                      EONET {renderSortIcon('eonet')}
                    </button>
                  </th>
                  <th scope="col" className="px-2 py-1.5 text-right font-medium text-ink-3">
                    AI
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filteredAndSortedRows.map((row) => {
                  const isSelected = selectedBasinId === row.basinId;
                  const primaryEvent = row.hazardEvents[0];
                  return (
                    <tr
                      key={row.basinId}
                      className={`transition-colors hover:bg-surface-2/60 ${isSelected ? 'bg-surface-2' : ''}`}
                    >
                      <td className="px-2 py-2 align-top">
                        <button
                          type="button"
                          onClick={() => onSelectBasin(row.basin)}
                          className="cursor-pointer border-0 bg-transparent p-0 text-left font-medium text-ink-1 hover:underline"
                        >
                          {row.basinName}
                        </button>
                        {primaryEvent && (
                          <div className="mt-0.5 flex items-center gap-1 text-micro text-ink-3" title={primaryEvent.title}>
                            {primaryEvent.category === 'wildfires' ? (
                              <Flame size={10} className="shrink-0 text-warn" aria-hidden="true" />
                            ) : (
                              <AlertTriangle size={10} className="shrink-0 text-warn" aria-hidden="true" />
                            )}
                            <span className="max-w-[140px] truncate">{primaryEvent.title}</span>
                          </div>
                        )}
                      </td>
                      <td className={`tnum px-2 py-2 text-right align-top font-semibold ${zClass(row.zHr)}`}>
                        {row.absZ.toFixed(2)}
                      </td>
                      <td className="tnum px-2 py-2 text-right align-top text-ink-1">
                        {formatQ(row.qFdr)}
                      </td>
                      <td className={`tnum px-2 py-2 text-right align-top font-medium ${zClass(row.slope)}`}>
                        {fmtSigned(row.slope, 2)}
                      </td>
                      <td className="px-2 py-2 align-top">
                        <span
                          className={
                            row.methodsDisagree
                              ? 'tag tag-warn'
                              : row.consensusRank === 0
                                ? 'tag border-ok/50 text-ink-1'
                                : 'tag text-ink-3'
                          }
                          title={row.consensusLabel}
                        >
                          {row.consensusShort}
                        </span>
                      </td>
                      <td className="px-2 py-2 align-top">
                        <span
                          className={
                            row.jplCsr === 'DIVERGE'
                              ? 'tag tag-warn'
                              : row.jplCsr === 'AGREE'
                                ? 'tag border-ok/50 text-ink-1'
                                : 'tag text-ink-3'
                          }
                        >
                          {row.jplCsr}
                        </span>
                      </td>
                      <td className="tnum px-2 py-2 text-right align-top text-ink-2">
                        {row.hazardEvents.length > 0 ? (
                          <span className="tag tag-warn tnum">{row.hazardEvents.length}</span>
                        ) : (
                          '0'
                        )}
                      </td>
                      <td className="px-2 py-2 text-right align-top">
                        <button
                          type="button"
                          onClick={() => void handleOpenSummary(row)}
                          className="btn btn-secondary btn-sm px-2"
                          aria-label={`Summarise ${row.basinName}`}
                        >
                          <Sparkles size={12} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div className="mt-2 flex items-center justify-between gap-2 border-t border-line pt-3 text-caption text-ink-3">
          <span>Significance: Benjamini–Hochberg FDR (&alpha; = 0.05) · units cm/yr</span>
          <button
            type="button"
            onClick={() => {
              const selectedRow = selectedBasinId
                ? rows.find((r) => r.basinId === selectedBasinId)
                : undefined;
              const target = selectedRow || filteredAndSortedRows[0] || rows[0];
              if (target) void handleOpenSummary(target);
            }}
            disabled={rows.length === 0}
            className="btn btn-ghost btn-sm shrink-0 text-accent"
          >
            Open AI summary
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </div>
      </div>

      {isSummaryOpen && (
        <SummaryDialog
          onClose={() => setIsSummaryOpen(false)}
          responseIsLive={responseIsLive}
          modelUsed={modelUsed}
          activeSummary={activeSummary}
          isInferring={isInferring}
          summaryResponse={summaryResponse}
          responseLabel={responseLabel}
          copied={copied}
          onCopy={() => copyText(summaryResponse)}
          customPrompt={customPrompt}
          setCustomPrompt={setCustomPrompt}
          onSubmit={() => void handleCustomQuery()}
        />
      )}
    </>
  );
}

interface SummaryDialogProps {
  onClose: () => void;
  responseIsLive: boolean;
  modelUsed: string;
  activeSummary: SummaryContext | null;
  isInferring: boolean;
  summaryResponse: string;
  responseLabel: string;
  copied: boolean;
  onCopy: () => void;
  customPrompt: string;
  setCustomPrompt: (v: string) => void;
  onSubmit: () => void;
}

function SummaryDialog({
  onClose,
  responseIsLive,
  modelUsed,
  activeSummary,
  isInferring,
  summaryResponse,
  responseLabel,
  copied,
  onCopy,
  customPrompt,
  setCustomPrompt,
  onSubmit,
}: SummaryDialogProps) {
  const dialog = useModalDialog<HTMLDivElement>(onClose);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-canvas/80 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        {...dialog.props}
        aria-labelledby="ai-summary-title"
        onClick={(e) => e.stopPropagation()}
        className="popover flex max-h-[90vh] w-[820px] max-w-[95vw] flex-col overflow-hidden text-label"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div className="flex min-w-0 items-start gap-3">
            <Cpu size={18} className="mt-0.5 shrink-0 text-ink-3" aria-hidden="true" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="ai-summary-title" className="m-0 text-body font-semibold text-ink-1">
                  AI summary
                </h2>
                <span className="tag">
                  {responseIsLive ? `${modelUsed.split(':')[0]} (free tier)` : 'Template, no AI model'}
                </span>
              </div>
              <p className="m-0 text-caption text-ink-3">
                OpenRouter free-tier model when a key is set; otherwise a fixed template filled from the statistics
              </p>
            </div>
          </div>

          <button type="button" onClick={onClose} aria-label="Close AI summary" className="btn btn-ghost btn-sm shrink-0">
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {activeSummary && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2 text-caption">
            <div className="flex items-center gap-2">
              <span className="text-ink-3">Target region</span>
              <span className="font-semibold text-ink-1">{activeSummary.basinName}</span>
            </div>
            <div className="tnum flex flex-wrap items-center gap-3 text-ink-2">
              <span>|z_HR| {Math.abs(activeSummary.zHr).toFixed(2)}</span>
              <span>q_fdr {formatQ(activeSummary.qFdr)}</span>
              <span>Slope {fmtSigned(activeSummary.slope, 2)} cm/yr</span>
              <span>{activeSummary.jplCsr}</span>
            </div>
          </div>
        )}

        <div className="flex flex-1 select-text flex-col gap-3 overflow-y-auto bg-canvas p-4 text-ink-2">
          {isInferring ? (
            <div className="flex flex-col items-center justify-center gap-3 py-12 text-center" role="status">
              <RefreshCw size={24} className="animate-spin text-ink-3" aria-hidden="true" />
              <div className="text-body font-semibold text-ink-1">Preparing summary...</div>
              <p className="m-0 max-w-md text-label text-ink-3">
                Sending the region statistics to an OpenRouter free-tier model. If no key is set, or the model does not answer, a fixed template is shown instead.
              </p>
            </div>
          ) : summaryResponse ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2 border-b border-line pb-2">
                <span className="flex items-center gap-1.5 text-caption text-ink-3">
                  <Sparkles size={14} aria-hidden="true" />
                  {responseLabel}
                </span>
                <button type="button" onClick={onCopy} className="btn btn-secondary btn-sm">
                  {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <div className="whitespace-pre-wrap text-body text-ink-1">{summaryResponse}</div>
            </div>
          ) : (
            <div className="py-8 text-center text-label text-ink-3">
              Choose the summarise action on a region or submit a question below.
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 border-t border-line p-3">
          <input
            type="text"
            aria-label="Ask the AI model a hydrological question"
            placeholder="Ask the AI model a hydrological question..."
            value={customPrompt}
            onChange={(e) => setCustomPrompt(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && onSubmit()}
            disabled={isInferring}
            className="field min-w-0 flex-1"
          />
          <button
            type="button"
            onClick={onSubmit}
            disabled={isInferring || !customPrompt.trim()}
            className="btn btn-primary"
          >
            <Send size={14} aria-hidden="true" />
            <span>Ask</span>
          </button>
        </div>
      </div>
    </div>
  );
}
