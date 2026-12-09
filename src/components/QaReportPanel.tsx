import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  Award,
  Check,
  CheckCircle2,
  Cpu,
  Info,
  Loader2,
  Printer,
  Settings,
  ShieldAlert,
  Sparkles,
  Wand2,
} from 'lucide-react';
import {
  SEVERITY_LABELS,
  type QaIssue,
  type Segment,
  type Severity,
} from '../types/qa';
import { calculateMqmScore } from '../utils/mqmUtils';

type ReportScopeFilter = 'all' | 'deterministic' | 'inconsistency' | 'ai';

interface QaReportPanelProps {
  segments: Segment[];
  issues: QaIssue[];
  hasRunQa: boolean;
  isAiLoading: boolean;
  aiError: string | null;
  hasApiKey: boolean;
  isAiEnabled?: boolean;
  highlightedSegmentId: string | null;
  onSelectIssue: (issue: QaIssue) => void;
  onFocusSegment: (segmentId: string) => void;
  onApplyFix: (issue: QaIssue, customFix?: string) => void;
  onExportMqmHtml: () => void;
  onOpenSettings: () => void;
  onEnableAi?: () => void;
  embedded?: boolean;
}

function isInconsistencyIssue(issue: QaIssue): boolean {
  return (
    issue.category === 'source_to_target_inconsistency' ||
    issue.category === 'target_to_source_inconsistency'
  );
}

const SEVERITY_STYLES: Record<
  Severity,
  {
    badge: string;
    border: string;
    icon: typeof AlertCircle;
  }
> = {
  critical: {
    badge: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
    border: 'border-l-rose-500',
    icon: AlertCircle,
  },
  warning: {
    badge: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
    border: 'border-l-amber-500',
    icon: AlertTriangle,
  },
  suggestion: {
    badge: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
    border: 'border-l-sky-500',
    icon: Info,
  },
};

export function QaReportPanel({
  segments,
  issues,
  hasRunQa,
  isAiLoading,
  aiError,
  hasApiKey,
  isAiEnabled = true,
  highlightedSegmentId,
  onSelectIssue,
  onFocusSegment,
  onApplyFix,
  onExportMqmHtml,
  onOpenSettings,
  onEnableAi,
  embedded = false,
}: QaReportPanelProps) {
  const [severityFilter, setSeverityFilter] = useState<'all' | Severity>('all');
  const [scopeFilter, setScopeFilter] = useState<ReportScopeFilter>('all');

  const mqm = useMemo(
    () => calculateMqmScore(segments, issues),
    [segments, issues]
  );

  const counts = useMemo(() => {
    const result = {
      total: 0,
      critical: 0,
      warning: 0,
      suggestion: 0,
      inconsistency: 0,
      applied: 0,
    };
    for (const issue of issues) {
      if (issue.applied) {
        result.applied++;
      } else {
        result.total++;
        result[issue.severity]++;
        if (isInconsistencyIssue(issue)) {
          result.inconsistency++;
        }
      }
    }
    return result;
  }, [issues]);

  const filteredIssues = useMemo(() => {
    const severityOrder: Record<Severity, number> = {
      critical: 0,
      warning: 1,
      suggestion: 2,
    };

    return issues
      .filter((issue) => {
        if (severityFilter !== 'all' && issue.severity !== severityFilter) {
          return false;
        }
        if (scopeFilter === 'inconsistency' && !isInconsistencyIssue(issue)) {
          return false;
        }
        if (scopeFilter === 'deterministic' && issue.engine !== 'deterministic') {
          return false;
        }
        if (scopeFilter === 'ai' && issue.engine !== 'ai') {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (Boolean(a.applied) !== Boolean(b.applied)) {
          return a.applied ? 1 : -1;
        }
        if (severityOrder[a.severity] !== severityOrder[b.severity]) {
          return severityOrder[a.severity] - severityOrder[b.severity];
        }
        return a.segmentIndex - b.segmentIndex;
      });
  }, [issues, severityFilter, scopeFilter]);

  return (
    <div
      className={
        embedded
          ? 'flex min-h-0 flex-1 flex-col'
          : 'flex flex-col overflow-hidden rounded-xl border border-slate-800/90 bg-[#111827]/90 lg:sticky lg:top-[76px] lg:max-h-[calc(100vh-96px)]'
      }
    >
      {/* Panel Header */}
      <div className="border-b border-slate-800/80 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-indigo-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Hata Raporu
            </h2>
          </div>
          {hasRunQa && (
            <span className="rounded-full border border-slate-700 bg-slate-800/90 px-2.5 py-0.5 font-mono text-[11px] font-medium text-slate-200">
              {counts.total} açık bulgu
            </span>
          )}
        </div>

        {/* MQM Quality Score Card */}
        {hasRunQa && (
          <div
            className={`mt-3 rounded-xl border p-3 ${
              mqm.verdict === 'pass'
                ? 'border-emerald-500/35 bg-emerald-500/10'
                : mqm.verdict === 'revision'
                  ? 'border-amber-500/35 bg-amber-500/10'
                  : 'border-rose-500/35 bg-rose-500/10'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                  <Award className="h-3.5 w-3.5 text-indigo-300" />
                  MQM Kalite Puanı
                </div>
                <div className="mt-0.5 flex items-baseline gap-1.5">
                  <span className="font-mono text-2xl font-extrabold text-white">
                    {mqm.score.toFixed(1)}
                  </span>
                  <span className="font-mono text-xs text-slate-400">/ 100</span>
                </div>
              </div>

              <span
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                  mqm.verdict === 'pass'
                    ? 'bg-emerald-500 text-slate-950'
                    : mqm.verdict === 'revision'
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-rose-500 text-white'
                }`}
              >
                {mqm.verdictLabel}
              </span>
            </div>

            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-900/80">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  mqm.verdict === 'pass'
                    ? 'bg-emerald-400'
                    : mqm.verdict === 'revision'
                      ? 'bg-amber-400'
                      : 'bg-rose-400'
                }`}
                style={{ width: `${mqm.score}%` }}
              />
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300/85">
              <span className="font-mono">
                Ceza: {mqm.totalPenalty}p • Baz: {mqm.wordFloor} kelime
              </span>
              <button
                type="button"
                onClick={onExportMqmHtml}
                className="inline-flex items-center gap-1 rounded-md border border-slate-600/80 bg-[#0B0F19]/80 px-2 py-1 text-[10px] font-semibold text-slate-100 transition hover:border-indigo-400 hover:bg-slate-900"
              >
                <Printer className="h-3 w-3 text-indigo-300" />
                QA Raporunu Dışa Aktar (HTML / PDF)
              </button>
            </div>
          </div>
        )}

        {/* Summary Severity Stats */}
        <div className="mt-3 grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() =>
              setSeverityFilter((prev) => (prev === 'critical' ? 'all' : 'critical'))
            }
            className={`rounded-lg border p-2 text-left transition ${
              severityFilter === 'critical'
                ? 'border-rose-500/60 bg-rose-500/15'
                : 'border-slate-800 bg-[#0B0F19]/80 hover:border-rose-500/30'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-rose-300">Kritik</span>
              <AlertCircle className="h-3.5 w-3.5 text-rose-400" />
            </div>
            <p className="mt-1 font-mono text-lg font-bold text-slate-100">
              {counts.critical}
            </p>
          </button>

          <button
            type="button"
            onClick={() =>
              setSeverityFilter((prev) => (prev === 'warning' ? 'all' : 'warning'))
            }
            className={`rounded-lg border p-2 text-left transition ${
              severityFilter === 'warning'
                ? 'border-amber-500/60 bg-amber-500/15'
                : 'border-slate-800 bg-[#0B0F19]/80 hover:border-amber-500/30'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-amber-300">Uyarı</span>
              <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
            </div>
            <p className="mt-1 font-mono text-lg font-bold text-slate-100">
              {counts.warning}
            </p>
          </button>

          <button
            type="button"
            onClick={() =>
              setSeverityFilter((prev) =>
                prev === 'suggestion' ? 'all' : 'suggestion'
              )
            }
            className={`rounded-lg border p-2 text-left transition ${
              severityFilter === 'suggestion'
                ? 'border-sky-500/60 bg-sky-500/15'
                : 'border-slate-800 bg-[#0B0F19]/80 hover:border-sky-500/30'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-sky-300">Öneri</span>
              <Info className="h-3.5 w-3.5 text-sky-400" />
            </div>
            <p className="mt-1 font-mono text-lg font-bold text-slate-100">
              {counts.suggestion}
            </p>
          </button>
        </div>

        {/* Filter Bar */}
        {hasRunQa && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'all', label: 'Tümü' },
                  { id: 'deterministic', label: 'Kural' },
                  {
                    id: 'inconsistency',
                    label:
                      counts.inconsistency > 0
                        ? `Tutarsızlık (${counts.inconsistency})`
                        : 'Tutarsızlık',
                  },
                  { id: 'ai', label: 'Yapay Zekâ' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setScopeFilter(tab.id)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
                    scopeFilter === tab.id
                      ? tab.id === 'inconsistency'
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-indigo-500/20 text-indigo-300'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                  }`}
                >
                  {tab.id === 'inconsistency' && (
                    <ArrowLeftRight className="h-3 w-3" />
                  )}
                  {tab.label}
                </button>
              ))}
            </div>

            {(severityFilter !== 'all' || scopeFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSeverityFilter('all');
                  setScopeFilter('all');
                }}
                className="text-indigo-400 hover:text-indigo-300"
              >
                Filtreyi sıfırla
              </button>
            )}
          </div>
        )}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {/* AI Loading Banner */}
        {isAiLoading && (
          <div className="flex items-center gap-2.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 p-3 text-xs text-indigo-200">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-400" />
            <span>Gemini semantik kalite denetimi yapılıyor...</span>
          </div>
        )}

        {/* AI Error Banner */}
        {aiError && (
          <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <div className="space-y-1.5">
                <p className="font-semibold text-rose-200">
                  Yapay Zekâ Denetimi Hatası
                </p>
                <p className="leading-relaxed text-rose-200/90">{aiError}</p>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex items-center gap-1 font-medium text-rose-300 underline underline-offset-2 hover:text-white"
                >
                  <Settings className="h-3 w-3" />
                  API Ayarlarını Kontrol Et
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Hint when QA ran with Gemini AI paused */}
        {hasRunQa && hasApiKey && !isAiEnabled && !isAiLoading && (
          <div className="flex items-start justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            <div className="flex items-start gap-2">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <p className="leading-relaxed text-amber-200/90">
                Gemini AI denetimi geçici olarak kapalı. Semantik analiz için{' '}
                {onEnableAi ? (
                  <button
                    type="button"
                    onClick={onEnableAi}
                    className="font-semibold text-amber-100 underline underline-offset-2 hover:text-white"
                  >
                    Gemini AI&apos;ı açın
                  </button>
                ) : (
                  'üst çubuktan Gemini AI butonunu açın'
                )}
                .
              </p>
            </div>
          </div>
        )}

        {/* Hint when QA ran without Gemini API key */}
        {hasRunQa && !hasApiKey && !isAiLoading && (
          <div className="flex items-start justify-between gap-2 rounded-lg border border-slate-700/80 bg-[#0D1322] p-3 text-xs text-slate-300">
            <div className="flex items-start gap-2">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-violet-400" />
              <p className="leading-relaxed text-slate-400">
                Kural tabanlı denetim tamamlandı. Anlam kayması, üslup ve çeviri
                kokusu analizi için{' '}
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="font-medium text-indigo-300 underline underline-offset-2 hover:text-indigo-200"
                >
                  Gemini API anahtarı ekleyin
                </button>
                .
              </p>
            </div>
          </div>
        )}

        {/* Empty Initial State */}
        {!hasRunQa && !isAiLoading && (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-indigo-400">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <p className="text-sm font-medium text-slate-200">
              Denetime hazır
            </p>
            <p className="max-w-xs text-xs leading-relaxed text-slate-500">
              Kaynak ve hedef metinleri girdikten sonra sağ üstteki{' '}
              <strong className="text-slate-300">Denetle</strong> butonuna
              basarak kalite kontrol raporunu oluşturun.
            </p>
          </div>
        )}

        {/* Zero Issues State */}
        {hasRunQa && !isAiLoading && issues.length === 0 && !aiError && (
          <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-4 py-10 text-center">
            <CheckCircle2 className="h-8 w-8 text-emerald-400" />
            <p className="text-sm font-semibold text-emerald-200">
              Hiçbir hata bulunamadı!
            </p>
            <p className="text-xs text-emerald-300/75">
              Tüm segmentler aktif denetim kurallarından başarıyla geçti.
            </p>
          </div>
        )}

        {/* Filtered Empty State */}
        {hasRunQa && issues.length > 0 && filteredIssues.length === 0 && (
          <div className="rounded-lg border border-slate-800 bg-[#0B0F19]/60 p-6 text-center text-xs text-slate-400">
            Seçili filtre kriterine uyan bulgu yok.
          </div>
        )}

        {/* Issue Cards */}
        {filteredIssues.map((issue) => {
          const style = SEVERITY_STYLES[issue.severity];
          const SeverityIcon = style.icon;
          const isSelected = highlightedSegmentId === issue.segmentId;

          return (
            <div
              key={issue.id}
              onClick={() => onSelectIssue(issue)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectIssue(issue);
                }
              }}
              className={`group cursor-pointer rounded-xl border border-l-4 p-3.5 transition ${
                issue.applied
                  ? 'border-emerald-500/30 border-l-emerald-500 bg-emerald-950/15 opacity-80'
                  : isSelected
                    ? `border-indigo-500/60 ${style.border} bg-indigo-500/10`
                    : `border-slate-800 ${style.border} bg-[#0D1322] hover:border-slate-700 hover:bg-[#11192B]`
              }`}
            >
              {/* Card Top Meta Row */}
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                      issue.applied
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : style.badge
                    }`}
                  >
                    {issue.applied ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      <SeverityIcon className="h-3 w-3" />
                    )}
                    {issue.applied ? 'Uygulandı' : SEVERITY_LABELS[issue.severity]}
                  </span>

                  <span className="rounded-md border border-slate-700/80 bg-slate-800/80 px-2 py-0.5 text-[11px] font-medium text-slate-300">
                    {issue.categoryLabel}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      issue.engine === 'ai'
                        ? 'bg-violet-500/15 text-violet-300'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {issue.engine === 'ai' ? (
                      <Sparkles className="h-2.5 w-2.5" />
                    ) : (
                      <Cpu className="h-2.5 w-2.5" />
                    )}
                    {issue.engine === 'ai' ? 'AI' : 'Kural'}
                  </span>
                  <span className="rounded bg-slate-800/90 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-indigo-300">
                    #{issue.segmentIndex}
                  </span>
                </div>
              </div>

              {/* Title & Description */}
              <h3 className="mt-2 text-xs font-semibold text-slate-100">
                {issue.title}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                {issue.description}
              </p>

              {/* Conflicting Segments Preview (Inconsistency Checks) */}
              {issue.conflictingSegments && issue.conflictingSegments.length > 0 && (
                <div className="mt-3 space-y-2">
                  {issue.conflictingSegments.map((peer) => {
                    const isSourceToTarget =
                      issue.category === 'source_to_target_inconsistency';
                    return (
                      <div
                        key={peer.segmentId}
                        className={`rounded-lg border p-2.5 ${
                          isSourceToTarget
                            ? 'border-amber-500/25 bg-amber-950/20'
                            : 'border-slate-700/80 bg-[#0B0F19]/80'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                            <ArrowLeftRight className="h-3 w-3" />
                            Segment #{peer.segmentIndex}{' '}
                            {isSourceToTarget ? 'Çevirisi' : 'Karşılaştırması'}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onFocusSegment(peer.segmentId);
                            }}
                            className="rounded border border-slate-700 bg-slate-800/90 px-2 py-0.5 font-mono text-[10px] font-medium text-indigo-300 transition hover:border-indigo-500/60 hover:text-indigo-200"
                          >
                            #{peer.segmentIndex}&apos;e git
                          </button>
                        </div>

                        {!isSourceToTarget && (
                          <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
                            <span className="font-semibold text-slate-300">
                              Kaynak:{' '}
                            </span>
                            {peer.source}
                          </p>
                        )}

                        <p className="mt-1 text-xs leading-relaxed text-slate-100">
                          {!isSourceToTarget && (
                            <span className="font-semibold text-amber-300/90">
                              Hedef:{' '}
                            </span>
                          )}
                          {peer.target}
                        </p>

                        {isSourceToTarget && (
                          <div className="mt-2.5 flex justify-end">
                            <button
                              type="button"
                              disabled={issue.applied}
                              onClick={(e) => {
                                e.stopPropagation();
                                onApplyFix(issue, peer.target);
                              }}
                              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition ${
                                issue.applied
                                  ? 'cursor-default bg-emerald-500/20 text-emerald-300'
                                  : 'bg-emerald-500 text-slate-950 shadow-sm shadow-emerald-500/20 hover:bg-emerald-400'
                              }`}
                            >
                              {issue.applied ? (
                                <>
                                  <Check className="h-3 w-3" />
                                  Uygulandı
                                </>
                              ) : (
                                <>
                                  <Wand2 className="h-3 w-3" />
                                  Diğer segmentteki çeviriyi buraya uygula
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Standard Suggested Fix Preview + Apply Button (non-inconsistency) */}
              {issue.suggestedFix &&
                (!issue.conflictingSegments ||
                  issue.conflictingSegments.length === 0) && (
                  <div className="mt-3 rounded-lg border border-emerald-500/25 bg-emerald-950/25 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
                        Düzeltme Önerisi
                      </span>
                      <button
                        type="button"
                        disabled={issue.applied}
                        onClick={(e) => {
                          e.stopPropagation();
                          onApplyFix(issue);
                        }}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                          issue.applied
                            ? 'cursor-default bg-emerald-500/20 text-emerald-300'
                            : 'bg-emerald-500 text-slate-950 shadow-sm shadow-emerald-500/20 hover:bg-emerald-400'
                        }`}
                      >
                        {issue.applied ? (
                          <>
                            <Check className="h-3 w-3" />
                            Uygulandı
                          </>
                        ) : (
                          <>
                            <Wand2 className="h-3 w-3" />
                            {issue.applyButtonLabel ?? 'Uygula'}
                          </>
                        )}
                      </button>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-emerald-100/90">
                      {issue.suggestedFix}
                    </p>
                  </div>
                )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
