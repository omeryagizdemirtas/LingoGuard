import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Clock,
  FileCode2,
  FileInput,
  FileText,
  Film,
  Info,
  KeyRound,
  Languages,
  Layers,
  SplitSquareVertical,
  Upload,
} from 'lucide-react';
import type {
  GlossaryTerm,
  ImportedFileInfo,
  QaIssue,
  Segment,
  SegmentationMode,
} from '../types/qa';
import { computeSubtitleMetrics } from '../utils/tagUtils';
import { HighlightedSourceText } from './HighlightedSourceText';

interface SideBySideEditorProps {
  sourceText: string;
  targetText: string;
  onSourceChange: (value: string) => void;
  onTargetChange: (value: string) => void;
  segmentationMode: SegmentationMode;
  onSegmentationModeChange: (mode: SegmentationMode) => void;
  importedFile?: ImportedFileInfo;
  segments: Segment[];
  glossaryTerms: GlossaryTerm[];
  confirmedSegmentIds: Record<string, boolean>;
  onToggleConfirmSegment: (segmentId: string) => void;
  onConfirmSegment: (segmentId: string) => void;
  onSegmentTargetChange: (segmentId: string, newTarget: string) => void;
  issues: QaIssue[];
  highlightedSegmentId: string | null;
  highlightToken: number;
  onSelectSegment: (segmentId: string) => void;
  onLoadSample: () => void;
  onTriggerFileImport: () => void;
}

const FORMAT_BADGE_LABELS: Record<
  ImportedFileInfo['format'],
  { label: string; classes: string }
> = {
  docx: {
    label: 'Word (.docx)',
    classes: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  },
  srt: {
    label: 'Altyazı Modu (.srt)',
    classes: 'border-fuchsia-500/40 bg-fuchsia-500/15 text-fuchsia-300',
  },
  json: {
    label: 'JSON (.json)',
    classes: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  },
  xliff: {
    label: 'XLIFF (.xliff)',
    classes: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  },
};

export function SideBySideEditor({
  sourceText,
  targetText,
  onSourceChange,
  onTargetChange,
  segmentationMode,
  onSegmentationModeChange,
  importedFile,
  segments,
  glossaryTerms,
  confirmedSegmentIds,
  onToggleConfirmSegment,
  onConfirmSegment,
  onSegmentTargetChange,
  issues,
  highlightedSegmentId,
  highlightToken,
  onSelectSegment,
  onLoadSample,
  onTriggerFileImport,
}: SideBySideEditorProps) {
  const [showImportPanel, setShowImportPanel] = useState(false);

  const segmentRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const textareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const cursorPositionsRef = useRef<
    Record<string, { start: number; end: number }>
  >({});

  const isStructuredFile = Boolean(importedFile);
  const isSubtitleMode = importedFile?.format === 'srt';

  useEffect(() => {
    if (!highlightedSegmentId) return;
    const node = segmentRefs.current[highlightedSegmentId];
    if (node) {
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightedSegmentId, highlightToken]);

  const recordCursor = (segmentId: string, el: HTMLTextAreaElement) => {
    cursorPositionsRef.current[segmentId] = {
      start: el.selectionStart ?? el.value.length,
      end: el.selectionEnd ?? el.value.length,
    };
  };

  const getInsertionRange = (segment: Segment) => {
    const textarea = textareaRefs.current[segment.id];
    const currentVal = segment.target;

    if (textarea && document.activeElement === textarea) {
      return {
        start: textarea.selectionStart ?? currentVal.length,
        end: textarea.selectionEnd ?? currentVal.length,
      };
    }
    if (cursorPositionsRef.current[segment.id]) {
      return {
        start: Math.min(
          cursorPositionsRef.current[segment.id].start,
          currentVal.length
        ),
        end: Math.min(
          cursorPositionsRef.current[segment.id].end,
          currentVal.length
        ),
      };
    }
    return { start: currentVal.length, end: currentVal.length };
  };

  const commitInsertion = (
    segment: Segment,
    nextValue: string,
    nextCaret: number
  ) => {
    onSegmentTargetChange(segment.id, nextValue);
    cursorPositionsRef.current[segment.id] = {
      start: nextCaret,
      end: nextCaret,
    };
    requestAnimationFrame(() => {
      const el = textareaRefs.current[segment.id];
      if (el) {
        el.focus();
        el.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };

  const handleInsertGlossaryTerm = (segment: Segment, targetTerm: string) => {
    const currentVal = segment.target;
    let { start, end } = getInsertionRange(segment);

    if (
      !isStructuredFile &&
      segmentationMode === 'auto' &&
      start === end &&
      start === currentVal.length &&
      /[.!?]$/.test(currentVal)
    ) {
      start = currentVal.length - 1;
      end = currentVal.length - 1;
    }

    const before = currentVal.slice(0, start);
    const after = currentVal.slice(end);
    const needsLeadingSpace =
      before.length > 0 && !/[\s([{'"“‘>-]$/.test(before);
    const needsTrailingSpace =
      after.length > 0 && !/^[\s.,!?;:)\]}'"”’<-]/.test(after);

    const insertion = `${needsLeadingSpace ? ' ' : ''}${targetTerm}${
      needsTrailingSpace ? ' ' : ''
    }`;
    commitInsertion(segment, before + insertion + after, before.length + insertion.length);
  };

  const handleInsertTag = (segment: Segment, tag: string) => {
    const currentVal = segment.target;
    const { start, end } = getInsertionRange(segment);
    const before = currentVal.slice(0, start);
    const after = currentVal.slice(end);
    const nextValue = before + tag + after;
    commitInsertion(segment, nextValue, before.length + tag.length);
  };

  const handleSegmentKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
    segment: Segment,
    idx: number
  ) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      onConfirmSegment(segment.id);

      const nextSegment = segments[idx + 1];
      if (nextSegment) {
        onSelectSegment(nextSegment.id);
        requestAnimationFrame(() => {
          const nextTextarea = textareaRefs.current[nextSegment.id];
          if (nextTextarea) {
            nextTextarea.focus();
            const len = nextTextarea.value.length;
            nextTextarea.setSelectionRange(len, len);
          }
          const nextRow = segmentRefs.current[nextSegment.id];
          if (nextRow) {
            nextRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        });
      }
    }
  };

  const issuesBySegment = new Map<
    string,
    { critical: number; warning: number; suggestion: number }
  >();

  for (const issue of issues) {
    if (issue.applied) continue;
    const entry = issuesBySegment.get(issue.segmentId) ?? {
      critical: 0,
      warning: 0,
      suggestion: 0,
    };
    entry[issue.severity]++;
    issuesBySegment.set(issue.segmentId, entry);
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Collapsible Import / Raw Text Edit Panel (for plain text projects) */}
      {!isStructuredFile && (
        <section className="overflow-hidden rounded-xl border border-slate-800/90 bg-[#111827]/80">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <button
              type="button"
              onClick={() => setShowImportPanel((v) => !v)}
              aria-expanded={showImportPanel}
              className="flex items-center gap-2 text-left transition hover:text-white"
            >
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-300">
                <FileInput className="h-4 w-4" />
              </div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-100">
                  Metin İçe Aktar / Düzenle
                </h2>
                <span className="rounded-full border border-slate-700/80 bg-slate-800/80 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                  {segments.length} segment
                </span>
              </div>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex rounded-lg border border-slate-800 bg-[#0B0F19] p-0.5 text-[11px]"
                role="group"
                aria-label="Segmentasyon modu"
              >
                <button
                  type="button"
                  onClick={() => onSegmentationModeChange('auto')}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    segmentationMode === 'auto'
                      ? 'bg-indigo-500/20 text-indigo-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Satır + Cümle
                </button>
                <button
                  type="button"
                  onClick={() => onSegmentationModeChange('line')}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    segmentationMode === 'line'
                      ? 'bg-indigo-500/20 text-indigo-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Sadece Satır
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowImportPanel((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:bg-slate-800"
              >
                {showImportPanel ? (
                  <>
                    <ChevronUp className="h-3.5 w-3.5" />
                    Gizle
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3.5 w-3.5" />
                    Aç
                  </>
                )}
              </button>
            </div>
          </div>

          {showImportPanel && (
            <div className="grid gap-4 border-t border-slate-800/80 bg-[#0D1322]/60 p-4 md:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="source-textarea"
                    className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300"
                  >
                    <Languages className="h-3.5 w-3.5 text-indigo-400" />
                    Kaynak Metin (Source)
                  </label>
                  <span className="font-mono text-[11px] text-slate-500">
                    {sourceText.length} karakter
                  </span>
                </div>
                <textarea
                  id="source-textarea"
                  value={sourceText}
                  onChange={(e) => onSourceChange(e.target.value)}
                  rows={7}
                  placeholder="Kaynak metni buraya yazın veya yapıştırın..."
                  className="w-full resize-y rounded-lg border border-slate-700/80 bg-[#0B0F19] p-3 text-sm leading-relaxed text-slate-100 placeholder-slate-600 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="target-textarea"
                    className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300"
                  >
                    <Languages className="h-3.5 w-3.5 text-emerald-400" />
                    Hedef Metin (Target)
                  </label>
                  <span className="font-mono text-[11px] text-slate-500">
                    {targetText.length} karakter
                  </span>
                </div>
                <textarea
                  id="target-textarea"
                  value={targetText}
                  onChange={(e) => onTargetChange(e.target.value)}
                  rows={7}
                  placeholder="Hedef çeviriyi buraya yazın veya yapıştırın..."
                  className="w-full resize-y rounded-lg border border-slate-700/80 bg-[#0B0F19] p-3 text-sm leading-relaxed text-slate-100 placeholder-slate-600 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>
            </div>
          )}
        </section>
      )}

      {/* Primary CAT Workspace: Aligned Segment Table */}
      <section className="overflow-hidden rounded-xl border border-slate-800/90 bg-[#111827]/85">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            {isSubtitleMode ? (
              <Film className="h-4 w-4 text-fuchsia-400" />
            ) : (
              <SplitSquareVertical className="h-4 w-4 text-violet-400" />
            )}
            <h2 className="text-sm font-semibold text-slate-100">
              Segment Görünümü
            </h2>
            {importedFile ? (
              <>
                <span
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                    FORMAT_BADGE_LABELS[importedFile.format].classes
                  }`}
                >
                  {FORMAT_BADGE_LABELS[importedFile.format].label}
                </span>
                <span className="font-mono text-[11px] text-slate-400">
                  {importedFile.fileName} • {segments.length} segment
                </span>
              </>
            ) : (
              <span className="text-xs text-slate-400">
                (CAT Çeviri Editörü)
              </span>
            )}
          </div>

          <span className="hidden text-[11px] text-slate-400 sm:inline">
            {isSubtitleMode
              ? 'Limitler: CPS ≤ 20 • Satır ≤ 42 karakter'
              : 'Etiket ve terim rozetlerine tıklayarak imlece ekleyebilirsiniz'}
          </span>
        </div>

        {segments.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-500">
              <Layers className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-200">
                Bu projede henüz segment yok
              </p>
              <p className="mt-1 max-w-lg text-xs leading-relaxed text-slate-500">
                Bir <strong className="text-slate-300">.docx</strong>,{' '}
                <strong className="text-slate-300">.srt</strong>,{' '}
                <strong className="text-slate-300">.json</strong> veya{' '}
                <strong className="text-slate-300">.xliff</strong> dosyasını
                pencereye sürükleyip bırakın, metin yapıştırın ya da hazır
                örneği yükleyin.
              </p>
            </div>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onTriggerFileImport}
                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3.5 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25"
              >
                <Upload className="h-3.5 w-3.5" />
                Dosya İçe Aktar (.docx / .srt / .json / .xliff)
              </button>
              <button
                type="button"
                onClick={() => setShowImportPanel(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3.5 py-2 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-500/25"
              >
                <FileInput className="h-3.5 w-3.5" />
                Metin İçe Aktar / Düzenle Panelini Aç
              </button>
              <button
                type="button"
                onClick={onLoadSample}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-800"
              >
                <FileText className="h-3.5 w-3.5 text-indigo-400" />
                Örnek Yükle (EN→TR)
              </button>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {/* Table Column Header */}
            <div className="hidden grid-cols-[54px_1fr_1fr_92px] gap-3 bg-[#0D1322] px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400 md:grid">
              <div>#</div>
              <div>Kaynak Segment</div>
              <div>Hedef Segment (Ctrl+Enter: Onayla)</div>
              <div className="text-center">Durum</div>
            </div>

            {segments.map((segment, idx) => {
              const counts = issuesBySegment.get(segment.id);
              const isHighlighted = highlightedSegmentId === segment.id;
              const isConfirmed = Boolean(confirmedSegmentIds[segment.id]);
              const hasCritical = (counts?.critical ?? 0) > 0;
              const hasWarning = (counts?.warning ?? 0) > 0;
              const hasSuggestion = (counts?.suggestion ?? 0) > 0;
              const isEmptyTarget =
                segment.source.trim().length > 0 &&
                segment.target.trim().length === 0;

              const subMetrics =
                isSubtitleMode && segment.meta?.durationSec !== undefined
                  ? computeSubtitleMetrics(
                      segment.target,
                      segment.meta.durationSec
                    )
                  : null;

              const hasSubtitleAlert = Boolean(
                subMetrics &&
                  (subMetrics.cpsExceeded || subMetrics.lineLengthExceeded)
              );

              return (
                <div
                  key={segment.id}
                  id={segment.id}
                  ref={(el) => {
                    segmentRefs.current[segment.id] = el;
                  }}
                  onClick={() => onSelectSegment(segment.id)}
                  className={`flex flex-col gap-2.5 px-4 py-3.5 transition ${
                    isHighlighted
                      ? 'segment-highlight-pulse bg-indigo-500/12 ring-2 ring-inset ring-indigo-500/80'
                      : isConfirmed
                        ? 'bg-emerald-500/[0.03] hover:bg-emerald-500/[0.06]'
                        : hasCritical || hasSubtitleAlert
                          ? 'bg-rose-500/[0.03] hover:bg-slate-800/35'
                          : 'hover:bg-slate-800/30'
                  }`}
                >
                  {/* Subtitle Metadata & Live CPS / Line Length Strip (.srt mode) */}
                  {isSubtitleMode && segment.meta && subMetrics && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/90 bg-[#0D1322]/90 px-3 py-1.5 text-[11px]">
                      <div className="flex flex-wrap items-center gap-3 font-mono">
                        <span className="inline-flex items-center gap-1.5 text-fuchsia-300">
                          <Clock className="h-3.5 w-3.5" />
                          {segment.meta.startTime} → {segment.meta.endTime}
                        </span>
                        <span className="rounded bg-slate-800/90 px-1.5 py-0.5 text-slate-300">
                          {subMetrics.durationSec} sn
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 font-mono">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-semibold ${
                            subMetrics.cpsExceeded
                              ? 'border-rose-500/50 bg-rose-500/20 text-rose-200'
                              : 'border-slate-700/80 bg-slate-900 text-slate-300'
                          }`}
                          title="Saniye Başına Karakter (Limit: 20 CPS)"
                        >
                          {subMetrics.cpsExceeded && (
                            <AlertTriangle className="h-3 w-3 text-rose-400" />
                          )}
                          {subMetrics.cps} CPS
                        </span>

                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-semibold ${
                            subMetrics.lineLengthExceeded
                              ? 'border-amber-500/50 bg-amber-500/20 text-amber-200'
                              : 'border-slate-700/80 bg-slate-900 text-slate-300'
                          }`}
                          title="Satır başına karakter sayısı (Limit: 42 karakter)"
                        >
                          {subMetrics.lineLengthExceeded && (
                            <AlertTriangle className="h-3 w-3 text-amber-400" />
                          )}
                          {subMetrics.lineLengths.length > 0
                            ? `Satır: ${subMetrics.lineLengths.join(' / ')} krk`
                            : '0 krk'}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Main 4-Column Row */}
                  <div className="grid gap-3 md:grid-cols-[54px_1fr_1fr_92px]">
                    {/* Segment Index & Issue Dots */}
                    <div className="flex flex-row items-center justify-between gap-1.5 md:flex-col md:items-start md:justify-start">
                      <span
                        className={`inline-flex h-6 min-w-[34px] items-center justify-center rounded-md border px-1.5 font-mono text-xs font-semibold ${
                          isHighlighted
                            ? 'border-indigo-400 bg-indigo-500 text-white'
                            : isConfirmed
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                              : 'border-slate-700/80 bg-slate-900 text-slate-300'
                        }`}
                      >
                        #{segment.index}
                      </span>

                      <div className="flex flex-wrap items-center gap-1">
                        {hasCritical && (
                          <span
                            className="inline-flex items-center gap-0.5 rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-300"
                            title={`${counts?.critical} kritik hata`}
                          >
                            <AlertCircle className="h-2.5 w-2.5" />
                            {counts?.critical}
                          </span>
                        )}
                        {hasWarning && (
                          <span
                            className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300"
                            title={`${counts?.warning} uyarı`}
                          >
                            <AlertTriangle className="h-2.5 w-2.5" />
                            {counts?.warning}
                          </span>
                        )}
                        {hasSuggestion && (
                          <span
                            className="inline-flex items-center gap-0.5 rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-300"
                            title={`${counts?.suggestion} öneri`}
                          >
                            <Info className="h-2.5 w-2.5" />
                            {counts?.suggestion}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Source Segment with Clickable Tag Badges & Glossary Highlighting */}
                    <div className="rounded-lg border border-slate-800/80 bg-[#0B0F19]/75 px-3 py-2 text-sm leading-relaxed text-slate-200">
                      {segment.meta?.keyPath && (
                        <div className="mb-1.5 inline-flex items-center gap-1 rounded border border-amber-500/25 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                          <KeyRound className="h-2.5 w-2.5" />
                          {segment.meta.keyPath}
                        </div>
                      )}
                      {segment.meta?.unitId && (
                        <div className="mb-1.5 inline-flex items-center gap-1 rounded border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                          <FileCode2 className="h-2.5 w-2.5" />
                          {segment.meta.unitId}
                        </div>
                      )}
                      <div>
                        {segment.source ? (
                          <HighlightedSourceText
                            text={segment.source}
                            glossaryTerms={glossaryTerms}
                            onInsertTerm={(term) =>
                              handleInsertGlossaryTerm(segment, term)
                            }
                            onInsertTag={(tag) => handleInsertTag(segment, tag)}
                          />
                        ) : (
                          <span className="italic text-slate-500">
                            (Boş kaynak segment)
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Editable Target Segment with Ctrl+Enter Confirm & Next */}
                    <div>
                      <textarea
                        ref={(el) => {
                          textareaRefs.current[segment.id] = el;
                        }}
                        aria-label={`Hedef segment ${segment.index}`}
                        value={segment.target}
                        onChange={(e) => {
                          onSegmentTargetChange(segment.id, e.target.value);
                          recordCursor(segment.id, e.target);
                        }}
                        onFocus={(e) => {
                          onSelectSegment(segment.id);
                          recordCursor(segment.id, e.currentTarget);
                        }}
                        onSelect={(e) =>
                          recordCursor(segment.id, e.currentTarget)
                        }
                        onKeyUp={(e) =>
                          recordCursor(segment.id, e.currentTarget)
                        }
                        onClick={(e) =>
                          recordCursor(segment.id, e.currentTarget)
                        }
                        onBlur={(e) =>
                          recordCursor(segment.id, e.currentTarget)
                        }
                        onKeyDown={(e) =>
                          handleSegmentKeyDown(e, segment, idx)
                        }
                        rows={Math.max(
                          isSubtitleMode ? 2 : 2,
                          segment.target.split('\n').length,
                          Math.ceil((segment.target.length || 40) / 50)
                        )}
                        placeholder={
                          isSubtitleMode
                            ? 'Altyazı çevirisini buraya yazın (satır kırmak için Enter)...'
                            : 'Çeviri eksik — buraya hedef çeviriyi yazın...'
                        }
                        className={`w-full resize-y rounded-lg border px-3 py-2 text-sm leading-relaxed transition focus:outline-none focus:ring-2 ${
                          isEmptyTarget
                            ? 'border-rose-500/50 bg-rose-950/20 text-slate-100 placeholder-rose-300/60 focus:border-rose-400 focus:ring-rose-500/20'
                            : hasSubtitleAlert
                              ? 'border-amber-500/50 bg-[#0B0F19] text-slate-100 focus:border-amber-400 focus:ring-amber-500/20'
                              : isConfirmed
                                ? 'border-emerald-500/35 bg-[#0B0F19] text-slate-100 placeholder-slate-600 focus:border-emerald-400 focus:ring-emerald-500/20'
                                : 'border-slate-700/70 bg-[#0B0F19] text-slate-100 placeholder-slate-600 focus:border-indigo-500 focus:ring-indigo-500/20'
                        }`}
                      />
                    </div>

                    {/* Confirmation Status Toggle (Taslak / Onaylandı) */}
                    <div className="flex items-start justify-end md:justify-center">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleConfirmSegment(segment.id);
                        }}
                        aria-pressed={isConfirmed}
                        title={
                          isConfirmed
                            ? 'Onaylandı — Taslak durumuna almak için tıklayın'
                            : 'Taslak — Onaylamak için tıklayın (veya Ctrl+Enter)'
                        }
                        className={`inline-flex w-full items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition md:flex-col md:gap-1 md:py-2 ${
                          isConfirmed
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                            : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:bg-slate-800 hover:text-slate-200'
                        }`}
                      >
                        {isConfirmed ? (
                          <>
                            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                            <span>Onaylandı</span>
                          </>
                        ) : (
                          <>
                            <Circle className="h-4 w-4 text-slate-500" />
                            <span>Taslak</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
