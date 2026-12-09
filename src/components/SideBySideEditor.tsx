import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownUp,
  CheckCircle2,
  Circle,
  Clock,
  FileCode2,
  FileText,
  Film,
  Info,
  KeyRound,
  Layers,
  Loader2,
  Search,
  Sparkles,
  SplitSquareVertical,
  StopCircle,
  Upload,
} from 'lucide-react';
import type {
  GlossaryTerm,
  ImportedFileInfo,
  QaEditorSettings,
  QaIssue,
  Segment,
  SegmentationMode,
} from '../types/qa';
import {
  computeSubtitleMetrics,
  findMatchesInText,
  replaceAllOutsideTags,
  replaceRangeInText,
} from '../utils/tagUtils';
import { FindReplaceBar, type FindScope } from './FindReplaceBar';
import {
  compileGlossaryHighlighter,
  HighlightedSourceText,
  type CompiledGlossaryHighlighter,
} from './HighlightedSourceText';

export type SegmentFilter =
  | 'all'
  | 'unconfirmed'
  | 'empty'
  | 'qa_errors'
  | 'ai_translated';

interface BatchProgress {
  current: number;
  total: number;
}

interface SegmentIssueCounts {
  critical: number;
  warning: number;
  suggestion: number;
}

interface SideBySideEditorProps {
  segmentationMode: SegmentationMode;
  importedFile?: ImportedFileInfo;
  qaEditorSettings?: QaEditorSettings;
  segments: Segment[];
  glossaryTerms: GlossaryTerm[];
  confirmedSegmentIds: Record<string, boolean>;
  aiTranslatedSegmentIds: Record<string, boolean>;
  translatingSegmentId: string | null;
  batchProgress: BatchProgress | null;
  onPreTranslateSegment: (segmentId: string) => void;
  onPreTranslateEmptySegments: () => void;
  onCancelBatchPreTranslate: () => void;
  onToggleConfirmSegment: (segmentId: string) => void;
  onConfirmSegment: (segmentId: string) => void;
  onSegmentTargetChange: (segmentId: string, newTarget: string) => void;
  onBulkUpdateTargets: (updates: Record<string, string>) => void;
  issues: QaIssue[];
  highlightedSegmentId: string | null;
  highlightToken: number;
  onSelectSegment: (segmentId: string) => void;
  onLoadSample: () => void;
  onTriggerFileImport: () => void;
  onOpenImportView: () => void;
  onNotify: (msg: string) => void;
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

interface FlatMatch {
  segmentId: string;
  field: 'source' | 'target';
  start: number;
  end: number;
}

interface SegmentRowProps {
  segment: Segment;
  visibleIdx: number;
  compiledGlossary: CompiledGlossaryHighlighter | null;
  issueCounts?: SegmentIssueCounts;
  isHighlighted: boolean;
  isConfirmed: boolean;
  isAiDraft: boolean;
  isTranslatingThis: boolean;
  isBatchRunning: boolean;
  hasSearchMatch: boolean;
  isSubtitleMode: boolean;
  maxSubtitleCps: number;
  maxSubtitleLineLength: number;
  onSelectSegment: (segmentId: string) => void;
  onSegmentTargetChange: (segmentId: string, newTarget: string) => void;
  onToggleConfirmSegment: (segmentId: string) => void;
  onPreTranslateSegment: (segmentId: string) => void;
  onInsertTerm: (segmentId: string, targetTerm: string) => void;
  onInsertTag: (segmentId: string, tag: string) => void;
  onKeyDown: (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
    segmentId: string,
    visibleIdx: number
  ) => void;
  onRecordCursor: (segmentId: string, el: HTMLTextAreaElement) => void;
  registerRowRef: (segmentId: string, el: HTMLDivElement | null) => void;
  registerTextareaRef: (
    segmentId: string,
    el: HTMLTextAreaElement | null
  ) => void;
}

const SegmentRow = memo(function SegmentRow({
  segment,
  visibleIdx,
  compiledGlossary,
  issueCounts,
  isHighlighted,
  isConfirmed,
  isAiDraft,
  isTranslatingThis,
  isBatchRunning,
  hasSearchMatch,
  isSubtitleMode,
  maxSubtitleCps,
  maxSubtitleLineLength,
  onSelectSegment,
  onSegmentTargetChange,
  onToggleConfirmSegment,
  onPreTranslateSegment,
  onInsertTerm,
  onInsertTag,
  onKeyDown,
  onRecordCursor,
  registerRowRef,
  registerTextareaRef,
}: SegmentRowProps) {
  const hasCritical = (issueCounts?.critical ?? 0) > 0;
  const hasWarning = (issueCounts?.warning ?? 0) > 0;
  const hasSuggestion = (issueCounts?.suggestion ?? 0) > 0;
  const isEmptyTarget =
    segment.source.trim().length > 0 && segment.target.trim().length === 0;

  const subMetrics =
    isSubtitleMode && segment.meta?.durationSec !== undefined
      ? computeSubtitleMetrics(
          segment.target,
          segment.meta.durationSec,
          maxSubtitleCps,
          maxSubtitleLineLength
        )
      : null;

  const hasSubtitleAlert = Boolean(
    subMetrics && (subMetrics.cpsExceeded || subMetrics.lineLengthExceeded)
  );

  return (
    <div
      id={segment.id}
      ref={(el) => registerRowRef(segment.id, el)}
      onClick={() => onSelectSegment(segment.id)}
      className={`flex flex-col gap-2.5 px-4 py-3.5 transition ${
        isHighlighted
          ? 'segment-highlight-pulse bg-indigo-500/12 ring-2 ring-inset ring-indigo-500/80'
          : hasSearchMatch
            ? 'bg-amber-500/[0.06] ring-1 ring-inset ring-amber-500/40'
            : isConfirmed
              ? 'bg-emerald-500/[0.03] hover:bg-emerald-500/[0.06]'
              : hasCritical || hasSubtitleAlert
                ? 'bg-rose-500/[0.03] hover:bg-slate-800/35'
                : 'hover:bg-slate-800/30'
      }`}
    >
      {/* Subtitle Metadata Strip */}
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
      <div className="grid gap-3 md:grid-cols-[54px_1fr_1fr_98px]">
        {/* Index + Issue + AI Draft Badge */}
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
            {isAiDraft && !isConfirmed && (
              <span
                className="inline-flex items-center gap-0.5 rounded border border-violet-500/40 bg-violet-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-violet-200"
                title="AI Ön Çeviri taslağı — insan incelemesi bekliyor"
              >
                <Sparkles className="h-2.5 w-2.5" />
                AI
              </span>
            )}
            {hasCritical && (
              <span
                className="inline-flex items-center gap-0.5 rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-300"
                title={`${issueCounts?.critical} kritik hata`}
              >
                <AlertCircle className="h-2.5 w-2.5" />
                {issueCounts?.critical}
              </span>
            )}
            {hasWarning && (
              <span
                className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300"
                title={`${issueCounts?.warning} uyarı`}
              >
                <AlertTriangle className="h-2.5 w-2.5" />
                {issueCounts?.warning}
              </span>
            )}
            {hasSuggestion && (
              <span
                className="inline-flex items-center gap-0.5 rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-300"
                title={`${issueCounts?.suggestion} öneri`}
              >
                <Info className="h-2.5 w-2.5" />
                {issueCounts?.suggestion}
              </span>
            )}
          </div>
        </div>

        {/* Source Segment */}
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
                compiledGlossary={compiledGlossary}
                segmentId={segment.id}
                onInsertTerm={onInsertTerm}
                onInsertTag={onInsertTag}
              />
            ) : (
              <span className="italic text-slate-500">
                (Boş kaynak segment)
              </span>
            )}
          </div>
        </div>

        {/* Target Segment */}
        <div>
          <textarea
            ref={(el) => registerTextareaRef(segment.id, el)}
            aria-label={`Hedef segment ${segment.index}`}
            value={segment.target}
            onChange={(e) => {
              onSegmentTargetChange(segment.id, e.target.value);
              onRecordCursor(segment.id, e.target);
            }}
            onFocus={(e) => {
              onSelectSegment(segment.id);
              onRecordCursor(segment.id, e.currentTarget);
            }}
            onSelect={(e) => onRecordCursor(segment.id, e.currentTarget)}
            onKeyUp={(e) => onRecordCursor(segment.id, e.currentTarget)}
            onClick={(e) => onRecordCursor(segment.id, e.currentTarget)}
            onBlur={(e) => onRecordCursor(segment.id, e.currentTarget)}
            onKeyDown={(e) => onKeyDown(e, segment.id, visibleIdx)}
            rows={Math.max(
              2,
              segment.target.split('\n').length,
              Math.ceil((segment.target.length || 40) / 50)
            )}
            placeholder={
              isSubtitleMode
                ? 'Altyazı çevirisini buraya yazın (satır kırmak için Enter)...'
                : 'Çeviri eksik — yazın veya Alt+T ile AI Çevir kullanın...'
            }
            className={`w-full resize-y rounded-lg border px-3 py-2 text-sm leading-relaxed transition focus:outline-none focus:ring-2 ${
              isEmptyTarget
                ? 'border-rose-500/50 bg-rose-950/20 text-slate-100 placeholder-rose-300/60 focus:border-rose-400 focus:ring-rose-500/20'
                : hasSubtitleAlert
                  ? 'border-amber-500/50 bg-[#0B0F19] text-slate-100 focus:border-amber-400 focus:ring-amber-500/20'
                  : isConfirmed
                    ? 'border-emerald-500/35 bg-[#0B0F19] text-slate-100 placeholder-slate-600 focus:border-emerald-400 focus:ring-emerald-500/20'
                    : isAiDraft
                      ? 'border-violet-500/45 bg-[#0B0F19] text-slate-100 placeholder-slate-600 focus:border-violet-400 focus:ring-violet-500/20'
                      : 'border-slate-700/70 bg-[#0B0F19] text-slate-100 placeholder-slate-600 focus:border-indigo-500 focus:ring-indigo-500/20'
            }`}
          />
        </div>

        {/* Status Toggle + Per-Segment AI Pre-Translate Button */}
        <div className="flex flex-row items-center justify-end gap-1.5 md:flex-col md:items-stretch md:justify-start">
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
            className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
              isConfirmed
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:bg-slate-800 hover:text-slate-200'
            }`}
          >
            {isConfirmed ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                <span>Onaylandı</span>
              </>
            ) : (
              <>
                <Circle className="h-3.5 w-3.5 text-slate-500" />
                <span>Taslak</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={
              isTranslatingThis || isBatchRunning || !segment.source.trim()
            }
            onClick={(e) => {
              e.stopPropagation();
              onPreTranslateSegment(segment.id);
            }}
            aria-label={`Segment ${segment.index} için AI Çevir`}
            title="Bağlamlı AI Ön Çevir (Alt+T)"
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-violet-500/35 bg-violet-500/10 px-2 py-1.5 text-[11px] font-medium text-violet-200 transition hover:bg-violet-500/20 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isTranslatingThis ? (
              <>
                <Loader2 className="h-3 w-3 animate-spin text-violet-300" />
                <span>Çevir...</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3 w-3 text-violet-300" />
                <span>AI Çevir</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
});

export function SideBySideEditor({
  segmentationMode,
  importedFile,
  qaEditorSettings,
  segments,
  glossaryTerms,
  confirmedSegmentIds,
  aiTranslatedSegmentIds,
  translatingSegmentId,
  batchProgress,
  onPreTranslateSegment,
  onPreTranslateEmptySegments,
  onCancelBatchPreTranslate,
  onToggleConfirmSegment,
  onConfirmSegment,
  onSegmentTargetChange,
  onBulkUpdateTargets,
  issues,
  highlightedSegmentId,
  highlightToken,
  onSelectSegment,
  onLoadSample,
  onTriggerFileImport,
  onOpenImportView,
  onNotify,
}: SideBySideEditorProps) {
  const [activeFilter, setActiveFilter] = useState<SegmentFilter>('all');

  // Find & Replace bar state
  const [findOpen, setFindOpen] = useState(false);
  const [showReplace, setShowReplace] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [findScope, setFindScope] = useState<FindScope>('both');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [currentMatchIdx, setCurrentMatchIdx] = useState(0);

  const segmentRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const textareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const lastHighlightTokenRef = useRef<number>(highlightToken);
  const pendingScrollIdRef = useRef<string | null>(null);
  const cursorPositionsRef = useRef<
    Record<string, { start: number; end: number }>
  >({});

  const isStructuredFile = Boolean(importedFile);
  const isSubtitleMode = importedFile?.format === 'srt';
  const maxSubtitleCps = qaEditorSettings?.maxSubtitleCps ?? 20;
  const maxSubtitleLineLength = qaEditorSettings?.maxSubtitleLineLength ?? 42;

  // Precompile glossary regex & lookup maps ONCE per glossary change instead of N times per render
  const compiledGlossary = useMemo(
    () => compileGlossaryHighlighter(glossaryTerms),
    [glossaryTerms]
  );

  // Group open QA issues by segment
  const issuesBySegment = useMemo(() => {
    const map = new Map<string, SegmentIssueCounts>();
    for (const issue of issues) {
      if (issue.applied) continue;
      const entry = map.get(issue.segmentId) ?? {
        critical: 0,
        warning: 0,
        suggestion: 0,
      };
      entry[issue.severity]++;
      map.set(issue.segmentId, entry);
    }
    return map;
  }, [issues]);

  // Filter counts
  const filterCounts = useMemo(() => {
    let unconfirmed = 0;
    let empty = 0;
    let qaErrors = 0;
    let aiTranslated = 0;
    for (const s of segments) {
      if (!confirmedSegmentIds[s.id]) unconfirmed++;
      if (s.source.trim().length > 0 && s.target.trim().length === 0) empty++;
      if (issuesBySegment.has(s.id)) qaErrors++;
      if (aiTranslatedSegmentIds[s.id]) aiTranslated++;
    }
    return {
      all: segments.length,
      unconfirmed,
      empty,
      qa_errors: qaErrors,
      ai_translated: aiTranslated,
    };
  }, [segments, confirmedSegmentIds, issuesBySegment, aiTranslatedSegmentIds]);

  const visibleSegments = useMemo(() => {
    switch (activeFilter) {
      case 'unconfirmed':
        return segments.filter((s) => !confirmedSegmentIds[s.id]);
      case 'empty':
        return segments.filter(
          (s) => s.source.trim().length > 0 && s.target.trim().length === 0
        );
      case 'qa_errors':
        return segments.filter((s) => issuesBySegment.has(s.id));
      case 'ai_translated':
        return segments.filter((s) => Boolean(aiTranslatedSegmentIds[s.id]));
      default:
        return segments;
    }
  }, [
    segments,
    activeFilter,
    confirmedSegmentIds,
    issuesBySegment,
    aiTranslatedSegmentIds,
  ]);

  // Keep refs to latest arrays so memoized row callbacks never change identity on keystrokes
  const segmentsByIdRef = useRef<Map<string, Segment>>(new Map());
  useEffect(() => {
    const map = new Map<string, Segment>();
    for (const s of segments) {
      map.set(s.id, s);
    }
    segmentsByIdRef.current = map;
  }, [segments]);

  const visibleSegmentsRef = useRef<Segment[]>(visibleSegments);
  visibleSegmentsRef.current = visibleSegments;

  // Only auto-reset filter & scroll when a new external highlight is triggered (e.g., QA report click)
  useEffect(() => {
    if (highlightToken === lastHighlightTokenRef.current) return;
    lastHighlightTokenRef.current = highlightToken;
    if (!highlightedSegmentId) return;

    const isVisible = visibleSegments.some(
      (s) => s.id === highlightedSegmentId
    );
    if (!isVisible && activeFilter !== 'all') {
      pendingScrollIdRef.current = highlightedSegmentId;
      setActiveFilter('all');
      return;
    }

    const node = segmentRefs.current[highlightedSegmentId];
    if (node) {
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightedSegmentId, highlightToken, visibleSegments, activeFilter]);

  // Complete deferred scroll after filter resets to 'all'
  useEffect(() => {
    if (!pendingScrollIdRef.current) return;
    const targetId = pendingScrollIdRef.current;
    const node = segmentRefs.current[targetId];
    if (node) {
      pendingScrollIdRef.current = null;
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [visibleSegments]);

  // Keyboard shortcuts: Ctrl+F (Find), Ctrl+H (Find & Replace)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
        const key = e.key.toLowerCase();
        if (key === 'f') {
          e.preventDefault();
          setFindOpen(true);
          setShowReplace(false);
          requestAnimationFrame(() => {
            findInputRef.current?.focus();
            findInputRef.current?.select();
          });
        } else if (key === 'h') {
          e.preventDefault();
          setFindOpen(true);
          setShowReplace(true);
          requestAnimationFrame(() => {
            findInputRef.current?.focus();
            findInputRef.current?.select();
          });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Compute all matches across segments for Find & Replace
  const flatMatches = useMemo<FlatMatch[]>(() => {
    if (!findOpen || !findQuery) return [];
    const results: FlatMatch[] = [];
    for (const seg of segments) {
      if (findScope === 'both' || findScope === 'source') {
        for (const r of findMatchesInText(
          seg.source,
          findQuery,
          caseSensitive,
          false
        )) {
          results.push({
            segmentId: seg.id,
            field: 'source',
            start: r.start,
            end: r.end,
          });
        }
      }
      if (findScope === 'both' || findScope === 'target') {
        for (const r of findMatchesInText(
          seg.target,
          findQuery,
          caseSensitive,
          showReplace
        )) {
          results.push({
            segmentId: seg.id,
            field: 'target',
            start: r.start,
            end: r.end,
          });
        }
      }
    }
    return results;
  }, [findOpen, findQuery, segments, findScope, caseSensitive, showReplace]);

  // Target-only tag-safe match count (for Replace / Replace All)
  const targetMatches = useMemo<FlatMatch[]>(() => {
    if (!findOpen || !findQuery) return [];
    const results: FlatMatch[] = [];
    for (const seg of segments) {
      for (const r of findMatchesInText(
        seg.target,
        findQuery,
        caseSensitive,
        true
      )) {
        results.push({
          segmentId: seg.id,
          field: 'target',
          start: r.start,
          end: r.end,
        });
      }
    }
    return results;
  }, [findOpen, findQuery, segments, caseSensitive]);

  const safeMatchIdx =
    flatMatches.length > 0 ? currentMatchIdx % flatMatches.length : 0;

  useEffect(() => {
    setCurrentMatchIdx(0);
  }, [findQuery, findScope, caseSensitive]);

  const focusMatch = (match: FlatMatch | undefined) => {
    if (!match) return;
    if (activeFilter !== 'all') setActiveFilter('all');
    onSelectSegment(match.segmentId);
    requestAnimationFrame(() => {
      const row = segmentRefs.current[match.segmentId];
      row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (match.field === 'target') {
        const ta = textareaRefs.current[match.segmentId];
        if (ta) {
          ta.setSelectionRange(match.start, match.end);
        }
      }
    });
  };

  const handleNextMatch = () => {
    if (flatMatches.length === 0) return;
    const next = (safeMatchIdx + 1) % flatMatches.length;
    setCurrentMatchIdx(next);
    focusMatch(flatMatches[next]);
  };

  const handlePrevMatch = () => {
    if (flatMatches.length === 0) return;
    const prev = (safeMatchIdx - 1 + flatMatches.length) % flatMatches.length;
    setCurrentMatchIdx(prev);
    focusMatch(flatMatches[prev]);
  };

  const handleReplaceCurrent = () => {
    if (!findQuery || targetMatches.length === 0) return;
    const currentFlat = flatMatches[safeMatchIdx];
    const targetMatch =
      currentFlat && currentFlat.field === 'target'
        ? targetMatches.find(
            (m) =>
              m.segmentId === currentFlat.segmentId &&
              m.start === currentFlat.start
          ) ?? targetMatches[0]
        : targetMatches[0];

    const seg = segments.find((s) => s.id === targetMatch.segmentId);
    if (!seg) return;

    const updated = replaceRangeInText(
      seg.target,
      { start: targetMatch.start, end: targetMatch.end },
      replaceText
    );
    onSegmentTargetChange(seg.id, updated);
    onSelectSegment(seg.id);
    onNotify(`Segment #${seg.index} içinde 1 eşleşme değiştirildi.`);
  };

  const handleReplaceAll = () => {
    if (!findQuery || targetMatches.length === 0) return;
    const updates: Record<string, string> = {};
    let totalReplaced = 0;

    for (const seg of segments) {
      const res = replaceAllOutsideTags(
        seg.target,
        findQuery,
        replaceText,
        caseSensitive
      );
      if (res.count > 0) {
        updates[seg.id] = res.text;
        totalReplaced += res.count;
      }
    }

    if (totalReplaced > 0) {
      onBulkUpdateTargets(updates);
      onNotify(`${totalReplaced} eşleşme değiştirildi (etiketler korundu).`);
    }
  };

  const registerRowRef = useCallback(
    (segmentId: string, el: HTMLDivElement | null) => {
      if (el) {
        segmentRefs.current[segmentId] = el;
      } else {
        delete segmentRefs.current[segmentId];
      }
    },
    []
  );

  const registerTextareaRef = useCallback(
    (segmentId: string, el: HTMLTextAreaElement | null) => {
      if (el) {
        textareaRefs.current[segmentId] = el;
      } else {
        delete textareaRefs.current[segmentId];
      }
    },
    []
  );

  const recordCursor = useCallback(
    (segmentId: string, el: HTMLTextAreaElement) => {
      cursorPositionsRef.current[segmentId] = {
        start: el.selectionStart ?? el.value.length,
        end: el.selectionEnd ?? el.value.length,
      };
    },
    []
  );

  const getInsertionRange = useCallback((segment: Segment) => {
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
  }, []);

  const commitInsertion = useCallback(
    (segmentId: string, nextValue: string, nextCaret: number) => {
      onSegmentTargetChange(segmentId, nextValue);
      cursorPositionsRef.current[segmentId] = {
        start: nextCaret,
        end: nextCaret,
      };
      requestAnimationFrame(() => {
        const el = textareaRefs.current[segmentId];
        if (el) {
          el.focus();
          el.setSelectionRange(nextCaret, nextCaret);
        }
      });
    },
    [onSegmentTargetChange]
  );

  const handleInsertGlossaryTerm = useCallback(
    (segmentId: string, targetTerm: string) => {
      const segment = segmentsByIdRef.current.get(segmentId);
      if (!segment) return;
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
      commitInsertion(
        segmentId,
        before + insertion + after,
        before.length + insertion.length
      );
    },
    [isStructuredFile, segmentationMode, getInsertionRange, commitInsertion]
  );

  const handleInsertTag = useCallback(
    (segmentId: string, tag: string) => {
      const segment = segmentsByIdRef.current.get(segmentId);
      if (!segment) return;
      const currentVal = segment.target;
      const { start, end } = getInsertionRange(segment);
      const before = currentVal.slice(0, start);
      const after = currentVal.slice(end);
      const nextValue = before + tag + after;
      commitInsertion(segmentId, nextValue, before.length + tag.length);
    },
    [getInsertionRange, commitInsertion]
  );

  const handleSegmentKeyDown = useCallback(
    (
      e: React.KeyboardEvent<HTMLTextAreaElement>,
      segmentId: string,
      visibleIdx: number
    ) => {
      // Alt+T -> Context-Aware AI Translate this segment
      if (
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        e.key.toLowerCase() === 't'
      ) {
        e.preventDefault();
        e.stopPropagation();
        onPreTranslateSegment(segmentId);
        return;
      }

      // Ctrl+Enter -> Confirm segment & advance focus to next visible segment
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        onConfirmSegment(segmentId);

        const nextSegment = visibleSegmentsRef.current[visibleIdx + 1];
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
    },
    [onPreTranslateSegment, onConfirmSegment, onSelectSegment]
  );

  const matchSegmentIds = useMemo(
    () => new Set(flatMatches.map((m) => m.segmentId)),
    [flatMatches]
  );

  const isBatchRunning = Boolean(batchProgress);

  return (
    <section className="overflow-hidden rounded-xl border border-slate-800/90 bg-[#111827]/85">
      {/* Segment View Header */}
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
            <span className="rounded-full border border-slate-700/80 bg-slate-800/80 px-2 py-0.5 font-mono text-[11px] text-slate-300">
              {segments.length} segment
            </span>
          )}
        </div>

        {/* Editor Toolbar Actions: Batch Pre-Translate + Find/Replace */}
        <div className="flex flex-wrap items-center gap-2">
          {segments.length > 0 && (
            <>
              <button
                type="button"
                disabled={isBatchRunning || filterCounts.empty === 0}
                onClick={onPreTranslateEmptySegments}
                title="Boş hedef segmentleri bağlam, terimce ve TM ile toplu ön çevir"
                className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/40 bg-violet-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-violet-200 transition hover:bg-violet-500/25 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {batchProgress ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-violet-300" />
                )}
                <span>
                  Boşları Ön Çevir
                  {filterCounts.empty > 0 ? ` (${filterCounts.empty})` : ''}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setFindOpen((prev) => {
                    const next = !prev;
                    if (next) {
                      requestAnimationFrame(() => findInputRef.current?.focus());
                    }
                    return next;
                  });
                }}
                aria-expanded={findOpen}
                title="Bul & Değiştir (Ctrl+F / Ctrl+H)"
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                  findOpen
                    ? 'border-indigo-500/50 bg-indigo-500/20 text-indigo-200'
                    : 'border-slate-700/80 bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Search className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Bul / Değiştir</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Batch Pre-Translation Progress Bar */}
      {batchProgress && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-violet-500/30 bg-violet-950/30 px-4 py-2.5 text-xs">
          <div className="flex flex-1 items-center gap-3">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-violet-300" />
            <div className="flex-1">
              <div className="flex items-center justify-between text-violet-200">
                <span className="font-semibold">
                  Bağlamlı AI Ön Çeviri çalışıyor:{' '}
                  <span className="font-mono">
                    {batchProgress.current} / {batchProgress.total}
                  </span>{' '}
                  segment çevriliyor...
                </span>
                <span className="font-mono text-[11px] text-violet-300">
                  %
                  {Math.round(
                    (batchProgress.current / Math.max(1, batchProgress.total)) *
                      100
                  )}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-500 to-indigo-400 transition-all duration-300"
                  style={{
                    width: `${Math.round(
                      (batchProgress.current /
                        Math.max(1, batchProgress.total)) *
                        100
                    )}%`,
                  }}
                />
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancelBatchPreTranslate}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-200 transition hover:bg-rose-500/25"
          >
            <StopCircle className="h-3.5 w-3.5" />
            İptal
          </button>
        </div>
      )}

      {/* Compact Segment Filter Strip */}
      {segments.length > 0 && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-[#0D1322]/70 px-4 py-2"
          role="group"
          aria-label="Segment filtreleri"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'Tümü', count: filterCounts.all },
                {
                  id: 'unconfirmed',
                  label: 'Onaylanmamış',
                  count: filterCounts.unconfirmed,
                },
                { id: 'empty', label: 'Boş', count: filterCounts.empty },
                {
                  id: 'qa_errors',
                  label: 'Hatalı (QA)',
                  count: filterCounts.qa_errors,
                },
                {
                  id: 'ai_translated',
                  label: 'AI Ön Çeviri',
                  count: filterCounts.ai_translated,
                },
              ] as const
            ).map((f) => {
              const isSelected = activeFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setActiveFilter(f.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                    isSelected
                      ? f.id === 'qa_errors'
                        ? 'bg-rose-500/20 text-rose-200 ring-1 ring-rose-500/40'
                        : f.id === 'ai_translated'
                          ? 'bg-violet-500/20 text-violet-200 ring-1 ring-violet-500/40'
                          : 'bg-indigo-500/20 text-indigo-200 ring-1 ring-indigo-500/40'
                      : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
                  }`}
                >
                  <span>{f.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] ${
                      isSelected
                        ? 'bg-black/25 text-current'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {f.count}
                  </span>
                </button>
              );
            })}
          </div>

          <span className="hidden font-mono text-[10px] text-slate-500 xl:inline">
            Alt+T: AI Çevir • Ctrl+F: Bul • Ctrl+H: Değiştir
          </span>
        </div>
      )}

      {/* Collapsible Find & Replace Bar */}
      <FindReplaceBar
        isOpen={findOpen}
        showReplace={showReplace}
        onToggleReplace={() => setShowReplace((v) => !v)}
        onClose={() => setFindOpen(false)}
        findQuery={findQuery}
        onFindQueryChange={setFindQuery}
        replaceText={replaceText}
        onReplaceTextChange={setReplaceText}
        scope={findScope}
        onScopeChange={setFindScope}
        caseSensitive={caseSensitive}
        onToggleCaseSensitive={() => setCaseSensitive((v) => !v)}
        totalMatches={flatMatches.length}
        currentMatchIndex={safeMatchIdx}
        targetMatchCount={targetMatches.length}
        onNextMatch={handleNextMatch}
        onPrevMatch={handlePrevMatch}
        onReplaceCurrent={handleReplaceCurrent}
        onReplaceAll={handleReplaceAll}
        findInputRef={findInputRef}
      />

      {/* Segment Body */}
      {segments.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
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
              pencereye sürükleyip bırakın, soldaki{' '}
              <strong className="text-slate-300">İçe / Dışa Aktar</strong>{' '}
              sekmesinden metin yapıştırın ya da hazır örneği yükleyin.
            </p>
          </div>
          <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={onTriggerFileImport}
              className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3.5 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25"
            >
              <Upload className="h-3.5 w-3.5" />
              Dosya İçe Aktar
            </button>
            <button
              type="button"
              onClick={onOpenImportView}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3.5 py-2 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-500/25"
            >
              <ArrowDownUp className="h-3.5 w-3.5" />
              İçe / Dışa Aktar Sekmesine Git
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
      ) : visibleSegments.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="text-xs font-medium text-slate-300">
            Seçili filtreye uyan segment bulunamadı.
          </p>
          <button
            type="button"
            onClick={() => setActiveFilter('all')}
            className="mt-2 text-xs font-semibold text-indigo-400 underline underline-offset-2 hover:text-indigo-300"
          >
            Tüm segmentleri göster
          </button>
        </div>
      ) : (
        <div className="divide-y divide-slate-800/80">
          {/* Table Column Header */}
          <div className="hidden grid-cols-[54px_1fr_1fr_98px] gap-3 bg-[#0D1322] px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400 md:grid">
            <div>#</div>
            <div>Kaynak Segment</div>
            <div>Hedef Segment (Ctrl+Enter • Alt+T)</div>
            <div className="text-center">İşlem</div>
          </div>

          {visibleSegments.map((segment, visibleIdx) => (
            <SegmentRow
              key={segment.id}
              segment={segment}
              visibleIdx={visibleIdx}
              compiledGlossary={compiledGlossary}
              issueCounts={issuesBySegment.get(segment.id)}
              isHighlighted={highlightedSegmentId === segment.id}
              isConfirmed={Boolean(confirmedSegmentIds[segment.id])}
              isAiDraft={Boolean(aiTranslatedSegmentIds[segment.id])}
              isTranslatingThis={translatingSegmentId === segment.id}
              isBatchRunning={isBatchRunning}
              hasSearchMatch={
                findOpen &&
                findQuery.length > 0 &&
                matchSegmentIds.has(segment.id)
              }
              isSubtitleMode={isSubtitleMode}
              maxSubtitleCps={maxSubtitleCps}
              maxSubtitleLineLength={maxSubtitleLineLength}
              onSelectSegment={onSelectSegment}
              onSegmentTargetChange={onSegmentTargetChange}
              onToggleConfirmSegment={onToggleConfirmSegment}
              onPreTranslateSegment={onPreTranslateSegment}
              onInsertTerm={handleInsertGlossaryTerm}
              onInsertTag={handleInsertTag}
              onKeyDown={handleSegmentKeyDown}
              onRecordCursor={recordCursor}
              registerRowRef={registerRowRef}
              registerTextareaRef={registerTextareaRef}
            />
          ))}
        </div>
      )}
    </section>
  );
}
