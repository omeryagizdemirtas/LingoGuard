import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownUp,
  CheckCircle2,
  ChevronDown,
  Circle,
  Clock,
  Eraser,
  FileCode2,
  FileText,
  Film,
  Info,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  Merge,
  MessageSquare,
  RotateCcw,
  Scissors,
  Search,
  Sparkles,
  SplitSquareVertical,
  StopCircle,
  Trash2,
  Unlock,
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
  compileAutoSuggestGlossary,
  computeAutoSuggestions,
  type ActiveToken,
  type AutoSuggestItem,
  type CompiledAutoSuggestGlossary,
} from '../utils/autoSuggest';
import {
  getTextareaCaretCoords,
  type CaretViewportCoords,
} from '../utils/caretCoords';
import {
  computeSubtitleMetrics,
  findMatchesInText,
  replaceAllOutsideTags,
  replaceRangeInText,
} from '../utils/tagUtils';
import {
  canMergeWithNext,
  getSplitSegmentCheck,
} from '../utils/segmentSplitMerge';
import { AutoSuggestPopover } from './AutoSuggestPopover';
import { ConfirmDialog } from './ConfirmDialog';
import { FindReplaceBar, type FindScope } from './FindReplaceBar';
import {
  compileGlossaryHighlighter,
  HighlightedSourceText,
  type CompiledGlossaryHighlighter,
} from './HighlightedSourceText';
import { SplitSegmentModal } from './SplitSegmentModal';

export type SegmentFilter =
  | 'all'
  | 'unconfirmed'
  | 'empty'
  | 'qa_errors'
  | 'ai_translated'
  | 'locked'
  | 'commented';

type ClearAction = 'targets' | 'reset';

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
  onToggleLockSegment: (segmentId: string) => void;
  onSetSegmentComment: (segmentId: string, comment: string) => void;
  onSplitSegment: (
    segmentId: string,
    sourceSplitPos: number,
    targetSplitPos?: number
  ) => void;
  onMergeSegmentWithNext: (segmentId: string) => void;
  onClearTargets: () => void;
  onResetProject: () => void;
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
  autoSuggestGlossary: CompiledAutoSuggestGlossary | null;
  autoSuggestEnabled: boolean;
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
  canSplit: boolean;
  splitDisabledReason?: string;
  canMergeNext: boolean;
  mergeDisabledReason?: string;
  onSelectSegment: (segmentId: string) => void;
  onSegmentTargetChange: (segmentId: string, newTarget: string) => void;
  onToggleConfirmSegment: (segmentId: string) => void;
  onPreTranslateSegment: (segmentId: string) => void;
  onToggleLockSegment: (segmentId: string) => void;
  onSetSegmentComment: (segmentId: string, comment: string) => void;
  onOpenSplitModal: (segmentId: string) => void;
  onMergeWithNext: (segmentId: string) => void;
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
  autoSuggestGlossary,
  autoSuggestEnabled,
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
  canSplit,
  splitDisabledReason,
  canMergeNext,
  mergeDisabledReason,
  onSelectSegment,
  onSegmentTargetChange,
  onToggleConfirmSegment,
  onPreTranslateSegment,
  onToggleLockSegment,
  onSetSegmentComment,
  onOpenSplitModal,
  onMergeWithNext,
  onInsertTerm,
  onInsertTag,
  onKeyDown,
  onRecordCursor,
  registerRowRef,
  registerTextareaRef,
}: SegmentRowProps) {
  // Row-local comment editor state (never touches sibling rows)
  const [commentOpen, setCommentOpen] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');

  // Row-local AutoSuggest state (keeps typing & popover navigation isolated to this row)
  const localTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const suggestDismissedRef = useRef(false);
  const [suggestState, setSuggestState] = useState<{
    items: AutoSuggestItem[];
    token: ActiveToken;
    activeIndex: number;
    coords: CaretViewportCoords;
  } | null>(null);

  const isLocked = Boolean(segment.locked);
  const comment = segment.comment ?? '';
  const hasComment = comment.trim().length > 0;

  const closeSuggest = useCallback(() => {
    setSuggestState(null);
  }, []);

  useEffect(() => {
    if (isLocked || !autoSuggestEnabled) {
      setSuggestState(null);
    }
  }, [isLocked, autoSuggestEnabled]);

  const runAutoSuggest = (
    textarea: HTMLTextAreaElement,
    targetValue: string,
    caretPos: number,
    manual: boolean
  ) => {
    if (isLocked || !autoSuggestEnabled) {
      setSuggestState(null);
      return;
    }
    if (!manual && suggestDismissedRef.current) {
      return;
    }
    const { items, token } = computeAutoSuggestions({
      source: segment.source,
      target: targetValue,
      caretPos,
      glossary: autoSuggestGlossary,
      manual,
    });
    if (items.length === 0) {
      setSuggestState(null);
      return;
    }
    const coords = getTextareaCaretCoords(textarea, caretPos);
    setSuggestState({
      items,
      token,
      activeIndex: 0,
      coords,
    });
  };

  const applySuggestion = (item: AutoSuggestItem) => {
    if (isLocked || !suggestState) return;
    const { token } = suggestState;
    const currentVal = segment.target;
    const safeStart = Math.max(0, Math.min(token.start, currentVal.length));
    const safeEnd = Math.max(safeStart, Math.min(token.end, currentVal.length));
    const nextVal =
      currentVal.slice(0, safeStart) + item.text + currentVal.slice(safeEnd);
    const nextCaret = safeStart + item.text.length;

    onSegmentTargetChange(segment.id, nextVal);
    suggestDismissedRef.current = false;
    setSuggestState(null);

    requestAnimationFrame(() => {
      const el = localTextareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCaret, nextCaret);
        onRecordCursor(segment.id, el);
      }
    });
  };

  const handleTextareaKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>
  ) => {
    const isCtrlOrMeta = e.ctrlKey || e.metaKey;

    // Manual AutoSuggest trigger: Ctrl+Space (works even with 0 characters)
    if (
      !isLocked &&
      autoSuggestEnabled &&
      isCtrlOrMeta &&
      !e.altKey &&
      !e.shiftKey &&
      (e.code === 'Space' || e.key === ' ')
    ) {
      e.preventDefault();
      e.stopPropagation();
      suggestDismissedRef.current = false;
      const ta = e.currentTarget;
      const caretPos = ta.selectionStart ?? ta.value.length;
      runAutoSuggest(ta, ta.value, caretPos, true);
      return;
    }

    if (suggestState && suggestState.items.length > 0) {
      if (!isCtrlOrMeta && !e.altKey) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          e.stopPropagation();
          setSuggestState((prev) =>
            prev
              ? {
                  ...prev,
                  activeIndex: (prev.activeIndex + 1) % prev.items.length,
                }
              : null
          );
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          e.stopPropagation();
          setSuggestState((prev) =>
            prev
              ? {
                  ...prev,
                  activeIndex:
                    (prev.activeIndex - 1 + prev.items.length) %
                    prev.items.length,
                }
              : null
          );
          return;
        }
        if ((e.key === 'Tab' || e.key === 'Enter') && !e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          const chosen =
            suggestState.items[suggestState.activeIndex] ??
            suggestState.items[0];
          if (chosen) {
            applySuggestion(chosen);
          }
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          suggestDismissedRef.current = true;
          setSuggestState(null);
          return;
        }
      }

      // Close popover on modifier shortcuts (Ctrl+Enter, Ctrl+L, Ctrl+1/2/3, Ctrl+F/H, Alt+T)
      // and let the existing shortcut proceed untouched
      if (isCtrlOrMeta || e.altKey) {
        setSuggestState(null);
      }
    }

    onKeyDown(e, segment.id, visibleIdx);
  };

  const openCommentEditor = () => {
    setCommentDraft(comment);
    setCommentOpen(true);
  };

  const saveComment = () => {
    onSetSegmentComment(segment.id, commentDraft);
    setCommentOpen(false);
  };

  const deleteComment = () => {
    onSetSegmentComment(segment.id, '');
    setCommentDraft('');
    setCommentOpen(false);
  };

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
            : isLocked
              ? 'bg-slate-900/40 hover:bg-slate-800/30'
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
            {isLocked && (
              <span
                className="inline-flex items-center gap-0.5 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-200"
                title="Kilitli segment — toplu işlemler ve yayılım bu segmente dokunmaz"
              >
                <Lock className="h-2.5 w-2.5" />
                Kilit
              </span>
            )}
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
        <div className="relative">
          {isLocked && (
            <span
              className="pointer-events-none absolute right-2 top-2 z-[1] inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200/90"
              aria-hidden="true"
            >
              <Lock className="h-2.5 w-2.5" />
              Salt-okunur
            </span>
          )}
          <textarea
            ref={(el) => {
              localTextareaRef.current = el;
              registerTextareaRef(segment.id, el);
            }}
            aria-label={`Hedef segment ${segment.index}`}
            aria-readonly={isLocked}
            aria-autocomplete={autoSuggestEnabled && !isLocked ? 'list' : 'none'}
            readOnly={isLocked}
            value={segment.target}
            onChange={(e) => {
              if (isLocked) return;
              const nextVal = e.target.value;
              const caretPos = e.target.selectionStart ?? nextVal.length;
              onSegmentTargetChange(segment.id, nextVal);
              onRecordCursor(segment.id, e.target);
              suggestDismissedRef.current = false;
              runAutoSuggest(e.target, nextVal, caretPos, false);
            }}
            onFocus={(e) => {
              onSelectSegment(segment.id);
              onRecordCursor(segment.id, e.currentTarget);
            }}
            onSelect={(e) => onRecordCursor(segment.id, e.currentTarget)}
            onKeyUp={(e) => {
              onRecordCursor(segment.id, e.currentTarget);
              if (
                suggestState &&
                (e.key === 'ArrowLeft' ||
                  e.key === 'ArrowRight' ||
                  e.key === 'Home' ||
                  e.key === 'End')
              ) {
                setSuggestState(null);
              }
            }}
            onClick={(e) => {
              onRecordCursor(segment.id, e.currentTarget);
              if (suggestState) {
                setSuggestState(null);
              }
            }}
            onBlur={(e) => {
              onRecordCursor(segment.id, e.currentTarget);
              setSuggestState(null);
            }}
            onKeyDown={handleTextareaKeyDown}
            rows={Math.max(
              2,
              segment.target.split('\n').length,
              Math.ceil((segment.target.length || 40) / 50)
            )}
            placeholder={
              isLocked
                ? 'Kilitli segment — düzenlemek için kilidi açın (Ctrl+L)'
                : isSubtitleMode
                  ? 'Altyazı çevirisini buraya yazın (satır kırmak için Enter)...'
                  : 'Çeviri eksik — yazın veya Alt+T ile AI Çevir kullanın...'
            }
            className={`w-full resize-y rounded-lg border px-3 py-2 text-sm leading-relaxed transition focus:outline-none focus:ring-2 ${
              isLocked
                ? 'cursor-default border-slate-700/50 bg-slate-900/50 pr-24 text-slate-400 opacity-80 placeholder-slate-600 focus:border-amber-500/40 focus:ring-amber-500/15'
                : isEmptyTarget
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
          {suggestState && (
            <AutoSuggestPopover
              items={suggestState.items}
              activeIndex={suggestState.activeIndex}
              coords={suggestState.coords}
              onSelect={applySuggestion}
              onHoverIndex={(idx) =>
                setSuggestState((prev) =>
                  prev ? { ...prev, activeIndex: idx } : null
                )
              }
              onDismiss={closeSuggest}
            />
          )}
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
              isLocked ||
              isTranslatingThis ||
              isBatchRunning ||
              !segment.source.trim()
            }
            onClick={(e) => {
              e.stopPropagation();
              onPreTranslateSegment(segment.id);
            }}
            aria-label={`Segment ${segment.index} için AI Çevir`}
            title={
              isLocked
                ? 'Kilitli segment — AI Çevir devre dışı'
                : 'Bağlamlı AI Ön Çevir (Alt+T)'
            }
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

          {/* Compact Lock + Comment icon buttons */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleLockSegment(segment.id);
              }}
              aria-pressed={isLocked}
              aria-label={
                isLocked
                  ? `Segment ${segment.index} kilidini aç`
                  : `Segment ${segment.index} kilitle`
              }
              title={
                isLocked
                  ? 'Kilitli — Kilidi açmak için tıklayın (Ctrl+L)'
                  : 'Segmenti kilitle (Ctrl+L)'
              }
              className={`inline-flex flex-1 items-center justify-center rounded-lg border px-2 py-1.5 transition ${
                isLocked
                  ? 'border-amber-500/45 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                  : 'border-slate-800 bg-slate-900/70 text-slate-500 hover:border-slate-700 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              {isLocked ? (
                <Lock className="h-3.5 w-3.5" />
              ) : (
                <Unlock className="h-3.5 w-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (commentOpen) {
                  setCommentOpen(false);
                } else {
                  openCommentEditor();
                }
              }}
              aria-expanded={commentOpen}
              aria-label={`Segment ${segment.index} notu`}
              title={hasComment ? `Not: ${comment}` : 'Not / yorum ekle'}
              className={`relative inline-flex flex-1 items-center justify-center rounded-lg border px-2 py-1.5 transition ${
                commentOpen
                  ? 'border-violet-500/50 bg-violet-500/20 text-violet-200'
                  : hasComment
                    ? 'border-violet-500/35 bg-violet-500/10 text-violet-300 hover:bg-violet-500/20'
                    : 'border-slate-800 bg-slate-900/70 text-slate-500 hover:border-slate-700 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              {hasComment && (
                <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-violet-400 ring-2 ring-[#111827]" />
              )}
            </button>
          </div>

          {/* Compact Split + Merge icon buttons */}
          <div className="flex items-center gap-1.5">
            <span
              className="flex flex-1"
              title={
                isBatchRunning
                  ? 'Toplu ön çeviri çalışırken bölme yapılamaz'
                  : canSplit
                    ? 'Segmenti böl (Alt+Shift+S)'
                    : (splitDisabledReason ?? 'Bu segment bölünemez')
              }
            >
              <button
                type="button"
                disabled={!canSplit || isBatchRunning}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenSplitModal(segment.id);
                }}
                aria-label={`Segment ${segment.index} böl`}
                className="inline-flex flex-1 items-center justify-center rounded-lg border border-slate-800 bg-slate-900/70 px-2 py-1.5 text-slate-400 transition hover:border-indigo-500/40 hover:bg-indigo-500/15 hover:text-indigo-200 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:border-slate-800 disabled:hover:bg-slate-900/70 disabled:hover:text-slate-400"
              >
                <Scissors className="h-3.5 w-3.5" />
              </button>
            </span>

            <span
              className="flex flex-1"
              title={
                isBatchRunning
                  ? 'Toplu ön çeviri çalışırken birleştirme yapılamaz'
                  : canMergeNext
                    ? 'Sonraki segment ile birleştir (Alt+Shift+M)'
                    : (mergeDisabledReason ?? 'Sonraki segment ile birleştirilemez')
              }
            >
              <button
                type="button"
                disabled={!canMergeNext || isBatchRunning}
                onClick={(e) => {
                  e.stopPropagation();
                  onMergeWithNext(segment.id);
                }}
                aria-label={`Segment ${segment.index} sonrakiyle birleştir`}
                className="inline-flex flex-1 items-center justify-center rounded-lg border border-slate-800 bg-slate-900/70 px-2 py-1.5 text-slate-400 transition hover:border-cyan-500/40 hover:bg-cyan-500/15 hover:text-cyan-200 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:border-slate-800 disabled:hover:bg-slate-900/70 disabled:hover:text-slate-400"
              >
                <Merge className="h-3.5 w-3.5" />
              </button>
            </span>
          </div>
        </div>
      </div>

      {/* Inline Comment / Note Editor */}
      {commentOpen ? (
        <div
          className="rounded-lg border border-violet-500/30 bg-violet-950/20 p-2.5 md:ml-[66px]"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-violet-200">
              <MessageSquare className="h-3.5 w-3.5" />
              Segment #{segment.index} Notu
            </span>
            <span className="hidden font-mono text-[10px] text-slate-500 sm:inline">
              Ctrl+Enter: Kaydet • Esc: Kapat
            </span>
          </div>
          <textarea
            autoFocus
            value={commentDraft}
            onChange={(e) => setCommentDraft(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                saveComment();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setCommentOpen(false);
              }
            }}
            rows={2}
            placeholder="Çevirmen / redaktör notu ekleyin (örn. terim teyidi, müşteri sorusu)..."
            className="w-full resize-y rounded-md border border-slate-700/70 bg-[#0B0F19] px-2.5 py-1.5 text-xs leading-relaxed text-slate-100 placeholder-slate-600 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
          />
          <div className="mt-2 flex items-center justify-end gap-1.5">
            {hasComment && (
              <button
                type="button"
                onClick={deleteComment}
                className="mr-auto inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-300 transition hover:bg-rose-500/20"
              >
                <Trash2 className="h-3 w-3" />
                Notu Sil
              </button>
            )}
            <button
              type="button"
              onClick={() => setCommentOpen(false)}
              className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:bg-slate-800"
            >
              İptal
            </button>
            <button
              type="button"
              disabled={commentDraft.trim() === comment.trim()}
              onClick={saveComment}
              className="rounded-md bg-violet-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Kaydet
            </button>
          </div>
        </div>
      ) : (
        hasComment && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openCommentEditor();
            }}
            title="Notu düzenlemek için tıklayın"
            className="flex items-start gap-1.5 rounded-md border border-violet-500/20 bg-violet-500/[0.06] px-2.5 py-1.5 text-left text-[11px] leading-relaxed text-violet-200/90 transition hover:bg-violet-500/10 md:ml-[66px]"
          >
            <MessageSquare className="mt-0.5 h-3 w-3 shrink-0 text-violet-400" />
            <span className="line-clamp-2 whitespace-pre-wrap break-words">
              {comment}
            </span>
          </button>
        )
      )}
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
  onToggleLockSegment,
  onSetSegmentComment,
  onSplitSegment,
  onMergeSegmentWithNext,
  onClearTargets,
  onResetProject,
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

  // "Temizle" dropdown + confirmation modal state
  const [clearMenuOpen, setClearMenuOpen] = useState(false);
  const [pendingClear, setPendingClear] = useState<ClearAction | null>(null);
  const clearMenuRef = useRef<HTMLDivElement | null>(null);

  // Split Segment Modal state
  const [splittingSegmentId, setSplittingSegmentId] = useState<string | null>(
    null
  );

  useEffect(() => {
    if (!clearMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        clearMenuRef.current &&
        !clearMenuRef.current.contains(e.target as Node)
      ) {
        setClearMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setClearMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [clearMenuOpen]);

  const closeConfirmDialog = useCallback(() => setPendingClear(null), []);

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
  const autoSuggestEnabled = qaEditorSettings?.autoSuggestEnabled ?? true;

  // Precompile glossary regex & lookup maps ONCE per glossary change instead of N times per render
  const compiledGlossary = useMemo(
    () => compileGlossaryHighlighter(glossaryTerms),
    [glossaryTerms]
  );

  const autoSuggestGlossary = useMemo(
    () => compileAutoSuggestGlossary(glossaryTerms),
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
    let emptyUnlocked = 0;
    let qaErrors = 0;
    let aiTranslated = 0;
    let locked = 0;
    let commented = 0;
    for (const s of segments) {
      const isEmpty = s.source.trim().length > 0 && s.target.trim().length === 0;
      if (!confirmedSegmentIds[s.id]) unconfirmed++;
      if (isEmpty) {
        empty++;
        if (!s.locked) emptyUnlocked++;
      }
      if (issuesBySegment.has(s.id)) qaErrors++;
      if (aiTranslatedSegmentIds[s.id]) aiTranslated++;
      if (s.locked) locked++;
      if (s.comment && s.comment.trim()) commented++;
    }
    return {
      all: segments.length,
      unconfirmed,
      empty,
      emptyUnlocked,
      qa_errors: qaErrors,
      ai_translated: aiTranslated,
      locked,
      commented,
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
      case 'locked':
        return segments.filter((s) => Boolean(s.locked));
      case 'commented':
        return segments.filter((s) => Boolean(s.comment && s.comment.trim()));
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

  const realIndexById = useMemo(() => {
    const map = new Map<string, number>();
    segments.forEach((s, idx) => map.set(s.id, idx));
    return map;
  }, [segments]);

  const splittingSegment = useMemo(
    () =>
      splittingSegmentId
        ? (segments.find((s) => s.id === splittingSegmentId) ?? null)
        : null,
    [splittingSegmentId, segments]
  );

  const splitMergeContextRef = useRef({
    segments,
    realIndexById,
    importedFile,
    isBatchRunning: Boolean(batchProgress),
  });
  splitMergeContextRef.current = {
    segments,
    realIndexById,
    importedFile,
    isBatchRunning: Boolean(batchProgress),
  };

  const handleRequestSplitSegment = useCallback(
    (segmentId: string) => {
      const ctx = splitMergeContextRef.current;
      if (ctx.isBatchRunning) return;
      const idx = ctx.realIndexById.get(segmentId);
      const seg = idx !== undefined ? ctx.segments[idx] : undefined;
      const check = getSplitSegmentCheck(seg);
      if (!check.canSplit) {
        if (check.reason) onNotify(check.reason);
        return;
      }
      onSelectSegment(segmentId);
      setSplittingSegmentId(segmentId);
    },
    [onNotify, onSelectSegment]
  );

  const handleConfirmSplitModal = useCallback(
    (
      segmentId: string,
      sourceSplitPos: number,
      targetSplitPos?: number
    ) => {
      setSplittingSegmentId(null);
      onSplitSegment(segmentId, sourceSplitPos, targetSplitPos);
      requestAnimationFrame(() => {
        const ta = textareaRefs.current[segmentId];
        if (ta) {
          ta.focus();
          const len = ta.value.length;
          ta.setSelectionRange(len, len);
        }
      });
    },
    [onSplitSegment]
  );

  const handleRequestMergeWithNext = useCallback(
    (segmentId: string) => {
      const ctx = splitMergeContextRef.current;
      if (ctx.isBatchRunning) return;
      const realIdx = ctx.realIndexById.get(segmentId);
      if (realIdx === undefined) return;

      const visibleList = visibleSegmentsRef.current;
      const visIdx = visibleList.findIndex((s) => s.id === segmentId);
      const nextVisibleSegmentId =
        visIdx !== -1 ? (visibleList[visIdx + 1]?.id ?? null) : null;

      const check = canMergeWithNext(ctx.segments, realIdx, {
        importedFile: ctx.importedFile,
        nextVisibleSegmentId,
      });
      if (!check.canMerge) {
        if (check.reason) onNotify(check.reason);
        return;
      }

      onMergeSegmentWithNext(segmentId);
      requestAnimationFrame(() => {
        const ta = textareaRefs.current[segmentId];
        if (ta && !ta.readOnly) {
          ta.focus();
          const len = ta.value.length;
          ta.setSelectionRange(len, len);
        }
      });
    },
    [onMergeSegmentWithNext, onNotify]
  );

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

  // Keyboard shortcuts: Ctrl+F (Find), Ctrl+H (Find & Replace),
  // Alt+Shift+S (Split active segment), Alt+Shift+M (Merge active segment with next)
  // NOTE: Never use Ctrl+Alt on Turkish Q keyboards (acts as AltGr).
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
          return;
        }
        if (key === 'h') {
          e.preventDefault();
          setFindOpen(true);
          setShowReplace(true);
          requestAnimationFrame(() => {
            findInputRef.current?.focus();
            findInputRef.current?.select();
          });
          return;
        }
      }

      if (
        highlightedSegmentId &&
        !splittingSegmentId &&
        pendingClear === null &&
        e.altKey &&
        e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.getModifierState?.('AltGraph')
      ) {
        const lowerKey = e.key.toLowerCase();
        if (e.code === 'KeyS' || lowerKey === 's') {
          e.preventDefault();
          handleRequestSplitSegment(highlightedSegmentId);
        } else if (e.code === 'KeyM' || lowerKey === 'm') {
          e.preventDefault();
          handleRequestMergeWithNext(highlightedSegmentId);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    highlightedSegmentId,
    splittingSegmentId,
    pendingClear,
    handleRequestSplitSegment,
    handleRequestMergeWithNext,
  ]);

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

  // Target-only tag-safe match count (for Replace / Replace All) — locked segments are excluded
  const targetMatches = useMemo<FlatMatch[]>(() => {
    if (!findOpen || !findQuery) return [];
    const results: FlatMatch[] = [];
    for (const seg of segments) {
      if (seg.locked) continue;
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
    if (!seg || seg.locked) return;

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
    let skippedLocked = 0;

    for (const seg of segments) {
      const res = replaceAllOutsideTags(
        seg.target,
        findQuery,
        replaceText,
        caseSensitive
      );
      if (res.count > 0) {
        if (seg.locked) {
          skippedLocked++;
          continue;
        }
        updates[seg.id] = res.text;
        totalReplaced += res.count;
      }
    }

    if (totalReplaced > 0) {
      onBulkUpdateTargets(updates);
      onNotify(
        `${totalReplaced} eşleşme değiştirildi (etiketler korundu)${
          skippedLocked > 0
            ? ` — ${skippedLocked} kilitli segment atlandı`
            : ''
        }.`
      );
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
      if (segment.locked) {
        onNotify(`Segment #${segment.index} kilitli — terim eklenmedi.`);
        return;
      }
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
    [
      isStructuredFile,
      segmentationMode,
      getInsertionRange,
      commitInsertion,
      onNotify,
    ]
  );

  const handleInsertTag = useCallback(
    (segmentId: string, tag: string) => {
      const segment = segmentsByIdRef.current.get(segmentId);
      if (!segment) return;
      if (segment.locked) {
        onNotify(`Segment #${segment.index} kilitli — etiket eklenmedi.`);
        return;
      }
      const currentVal = segment.target;
      const { start, end } = getInsertionRange(segment);
      const before = currentVal.slice(0, start);
      const after = currentVal.slice(end);
      const nextValue = before + tag + after;
      commitInsertion(segmentId, nextValue, before.length + tag.length);
    },
    [getInsertionRange, commitInsertion, onNotify]
  );

  const handleSegmentKeyDown = useCallback(
    (
      e: React.KeyboardEvent<HTMLTextAreaElement>,
      segmentId: string,
      visibleIdx: number
    ) => {
      // Alt+Shift+S (Split) & Alt+Shift+M (Merge with next) — Turkish Q / AltGr safe (no Ctrl/Meta)
      if (
        e.altKey &&
        e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.nativeEvent.getModifierState?.('AltGraph')
      ) {
        const lowerKey = e.key.toLowerCase();
        if (e.code === 'KeyS' || lowerKey === 's') {
          e.preventDefault();
          e.stopPropagation();
          handleRequestSplitSegment(segmentId);
          return;
        }
        if (e.code === 'KeyM' || lowerKey === 'm') {
          e.preventDefault();
          e.stopPropagation();
          handleRequestMergeWithNext(segmentId);
          return;
        }
      }

      // Alt+T -> Context-Aware AI Translate this segment
      if (
        e.altKey &&
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        e.key.toLowerCase() === 't'
      ) {
        e.preventDefault();
        e.stopPropagation();
        onPreTranslateSegment(segmentId);
        return;
      }

      // Ctrl+L -> Lock / Unlock this segment
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'l'
      ) {
        e.preventDefault();
        e.stopPropagation();
        onToggleLockSegment(segmentId);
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
    [
      onPreTranslateSegment,
      onConfirmSegment,
      onSelectSegment,
      onToggleLockSegment,
      handleRequestSplitSegment,
      handleRequestMergeWithNext,
    ]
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
                disabled={isBatchRunning || filterCounts.emptyUnlocked === 0}
                onClick={onPreTranslateEmptySegments}
                title="Boş hedef segmentleri bağlam, terimce ve TM ile toplu ön çevir (kilitli segmentler atlanır)"
                className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/40 bg-violet-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-violet-200 transition hover:bg-violet-500/25 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {batchProgress ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-violet-300" />
                )}
                <span>
                  Boşları Ön Çevir
                  {filterCounts.emptyUnlocked > 0
                    ? ` (${filterCounts.emptyUnlocked})`
                    : ''}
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

              {/* "Temizle" dropdown: Hedefleri Temizle / Projeyi Sıfırla */}
              <div className="relative" ref={clearMenuRef}>
                <button
                  type="button"
                  disabled={isBatchRunning}
                  onClick={() => setClearMenuOpen((v) => !v)}
                  aria-haspopup="menu"
                  aria-expanded={clearMenuOpen}
                  title="Hedefleri temizle veya projeyi sıfırla"
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
                    clearMenuOpen
                      ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
                      : 'border-slate-700/80 bg-slate-900 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Eraser className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Temizle</span>
                  <ChevronDown
                    className={`h-3 w-3 transition ${
                      clearMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {clearMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 top-full z-30 mt-1.5 w-64 overflow-hidden rounded-xl border border-slate-800 bg-[#111827] p-1 shadow-2xl"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setClearMenuOpen(false);
                        setPendingClear('targets');
                      }}
                      className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-slate-800/80"
                    >
                      <Eraser className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                      <span>
                        <span className="block text-xs font-semibold text-slate-100">
                          Hedefleri Temizle
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-snug text-slate-400">
                          Kilitli olmayan hedefleri ve onay durumlarını siler;
                          kaynak metinler korunur.
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setClearMenuOpen(false);
                        setPendingClear('reset');
                      }}
                      className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-rose-500/10"
                    >
                      <RotateCcw className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                      <span>
                        <span className="block text-xs font-semibold text-rose-200">
                          Projeyi Sıfırla
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-snug text-slate-400">
                          Aktif sekmedeki tüm segmentleri (kaynak + hedef)
                          tamamen temizler.
                        </span>
                      </span>
                    </button>
                  </div>
                )}
              </div>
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
                { id: 'locked', label: 'Kilitli', count: filterCounts.locked },
                {
                  id: 'commented',
                  label: 'Yorumlu',
                  count: filterCounts.commented,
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
                        : f.id === 'ai_translated' || f.id === 'commented'
                          ? 'bg-violet-500/20 text-violet-200 ring-1 ring-violet-500/40'
                          : f.id === 'locked'
                            ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-500/40'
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
            Alt+T: AI Çevir • Ctrl+Space: Öneri • Ctrl+L: Kilit • Alt+Shift+S/M: Böl/Birleştir • Ctrl+F/H: Bul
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
            <div>Hedef Segment (Ctrl+Enter • Alt+T • Ctrl+L)</div>
            <div className="text-center">İşlem</div>
          </div>

          {visibleSegments.map((segment, visibleIdx) => {
            const splitCheck = getSplitSegmentCheck(segment);
            const realIdx = realIndexById.get(segment.id) ?? -1;
            const nextVisibleSegmentId =
              visibleSegments[visibleIdx + 1]?.id ?? null;
            const mergeCheck = canMergeWithNext(segments, realIdx, {
              importedFile,
              nextVisibleSegmentId,
            });

            return (
              <SegmentRow
                key={segment.id}
                segment={segment}
                visibleIdx={visibleIdx}
                compiledGlossary={compiledGlossary}
                autoSuggestGlossary={autoSuggestGlossary}
                autoSuggestEnabled={autoSuggestEnabled}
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
                canSplit={splitCheck.canSplit}
                splitDisabledReason={splitCheck.reason}
                canMergeNext={mergeCheck.canMerge}
                mergeDisabledReason={mergeCheck.reason}
                onSelectSegment={onSelectSegment}
                onSegmentTargetChange={onSegmentTargetChange}
                onToggleConfirmSegment={onToggleConfirmSegment}
                onPreTranslateSegment={onPreTranslateSegment}
                onToggleLockSegment={onToggleLockSegment}
                onSetSegmentComment={onSetSegmentComment}
                onOpenSplitModal={handleRequestSplitSegment}
                onMergeWithNext={handleRequestMergeWithNext}
                onInsertTerm={handleInsertGlossaryTerm}
                onInsertTag={handleInsertTag}
                onKeyDown={handleSegmentKeyDown}
                onRecordCursor={recordCursor}
                registerRowRef={registerRowRef}
                registerTextareaRef={registerTextareaRef}
              />
            );
          })}
        </div>
      )}

      {/* Split Segment Modal */}
      <SplitSegmentModal
        segment={splittingSegment}
        onConfirmSplit={handleConfirmSplitModal}
        onCancel={() => setSplittingSegmentId(null)}
      />

      {/* Destructive action confirmation (dark-theme modal instead of window.confirm) */}
      <ConfirmDialog
        isOpen={pendingClear !== null}
        variant={pendingClear === 'reset' ? 'danger' : 'warning'}
        title={
          pendingClear === 'reset'
            ? 'Projeyi sıfırlamak istediğinize emin misiniz?'
            : 'Hedef metinler temizlensin mi?'
        }
        description={
          pendingClear === 'reset' ? (
            <>
              Aktif sekmedeki{' '}
              <strong className="text-slate-200">
                {segments.length} segmentin
              </strong>{' '}
              kaynak ve hedef metinleri, onay durumları, kilitleri ve notları
              kalıcı olarak silinecek. Bu işlem geri alınamaz.
            </>
          ) : (
            <>
              Kilitli olmayan{' '}
              <strong className="text-slate-200">
                {segments.length - filterCounts.locked} segmentin
              </strong>{' '}
              hedef metni ve onay durumu temizlenecek; kaynak metinler korunur.
              {filterCounts.locked > 0 && (
                <>
                  {' '}
                  <span className="text-amber-300">
                    {filterCounts.locked} kilitli segmente dokunulmayacak.
                  </span>
                </>
              )}
            </>
          )
        }
        confirmLabel={
          pendingClear === 'reset' ? 'Projeyi Sıfırla' : 'Hedefleri Temizle'
        }
        onCancel={closeConfirmDialog}
        onConfirm={() => {
          const action = pendingClear;
          setPendingClear(null);
          if (action === 'reset') {
            setActiveFilter('all');
            onResetProject();
          } else if (action === 'targets') {
            onClearTargets();
          }
        }}
      />
    </section>
  );
}
