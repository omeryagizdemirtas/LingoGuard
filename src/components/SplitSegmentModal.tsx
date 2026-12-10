import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, RotateCcw, Scissors, X } from 'lucide-react';
import type { Segment } from '../types/qa';
import {
  findSmartSplitPosition,
  previewSplitSegment,
} from '../utils/segmentSplitMerge';

interface SplitSegmentModalProps {
  segment: Segment | null;
  onConfirmSplit: (
    segmentId: string,
    sourceSplitPos: number,
    targetSplitPos?: number
  ) => void;
  onCancel: () => void;
}

/**
 * Dark-themed modal for splitting a segment at a precise cursor offset.
 * Positions the caret automatically at the first sentence/line break (or central word boundary)
 * and renders a live Part 1 / Part 2 preview before committing.
 */
export function SplitSegmentModal({
  segment,
  onConfirmSplit,
  onCancel,
}: SplitSegmentModalProps) {
  const sourceTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const targetTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const smartSourcePos = useMemo(
    () => (segment ? findSmartSplitPosition(segment.source) : 0),
    [segment]
  );
  const smartTargetPos = useMemo(
    () => (segment ? findSmartSplitPosition(segment.target) : 0),
    [segment]
  );

  const [sourceSplitPos, setSourceSplitPos] = useState(0);
  const [splitTargetToo, setSplitTargetToo] = useState(false);
  const [targetSplitPos, setTargetSplitPos] = useState(0);

  const hasNonEmptyTarget = Boolean(segment && segment.target.trim().length > 0);
  const canSplitTargetText = Boolean(
    segment && Array.from(segment.target.trim()).length >= 2
  );

  // Initialize caret at smart split boundary whenever a segment opens
  useEffect(() => {
    if (!segment) return;
    setSourceSplitPos(smartSourcePos);
    setSplitTargetToo(false);
    setTargetSplitPos(smartTargetPos);

    requestAnimationFrame(() => {
      const el = sourceTextareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(smartSourcePos, smartSourcePos);
      }
    });
  }, [segment, smartSourcePos, smartTargetPos]);

  const preview = useMemo(() => {
    if (!segment) return null;
    return previewSplitSegment(
      segment,
      sourceSplitPos,
      hasNonEmptyTarget && splitTargetToo ? targetSplitPos : undefined
    );
  }, [
    segment,
    sourceSplitPos,
    hasNonEmptyTarget,
    splitTargetToo,
    targetSplitPos,
  ]);

  useEffect(() => {
    if (!segment) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey && !e.altKey) {
        const active = document.activeElement;
        if (
          active instanceof HTMLButtonElement &&
          active.dataset.modalRole === 'cancel'
        ) {
          return;
        }
        if (preview?.valid) {
          e.preventDefault();
          e.stopPropagation();
          onConfirmSplit(
            segment.id,
            sourceSplitPos,
            hasNonEmptyTarget && splitTargetToo ? targetSplitPos : undefined
          );
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    segment,
    preview,
    sourceSplitPos,
    hasNonEmptyTarget,
    splitTargetToo,
    targetSplitPos,
    onConfirmSplit,
    onCancel,
  ]);

  if (!segment || !preview) return null;

  const syncSourceCaret = (el: HTMLTextAreaElement) => {
    setSourceSplitPos(el.selectionStart ?? 0);
  };

  const syncTargetCaret = (el: HTMLTextAreaElement) => {
    setTargetSplitPos(el.selectionStart ?? 0);
  };

  const handleResetSmartPos = () => {
    setSourceSplitPos(smartSourcePos);
    requestAnimationFrame(() => {
      const el = sourceTextareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(smartSourcePos, smartSourcePos);
      }
    });
  };

  const handleEnableTargetSplit = (enable: boolean) => {
    setSplitTargetToo(enable);
    if (enable) {
      setTargetSplitPos(smartTargetPos);
      requestAnimationFrame(() => {
        const el = targetTextareaRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(smartTargetPos, smartTargetPos);
        }
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="split-segment-modal-title"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-[#111827] shadow-2xl"
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-800/90 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-300">
              <Scissors className="h-4.5 w-4.5" />
            </div>
            <div>
              <h3
                id="split-segment-modal-title"
                className="text-sm font-semibold text-slate-100"
              >
                Segment #{segment.index} Böl (Split)
              </h3>
              <p className="mt-0.5 text-xs text-slate-400">
                Kaynak metin kutusuna tıklayarak veya yön tuşlarıyla bölme
                noktasını seçin. Onaylamak için{' '}
                <kbd className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono text-[10px] text-slate-300">
                  Enter
                </kbd>
                , iptal için{' '}
                <kbd className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono text-[10px] text-slate-300">
                  Esc
                </kbd>
                .
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Kapat"
            className="rounded-md p-1 text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Modal Body */}
        <div className="space-y-4 overflow-y-auto px-5 py-4">
          {/* Source Split Selector */}
          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="split-source-textarea"
                className="text-xs font-semibold text-slate-200"
              >
                Kaynak Metin (Bölme Noktası Seçimi)
              </label>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] text-slate-400">
                  İmleç: {sourceSplitPos} / {segment.source.length}
                </span>
                {sourceSplitPos !== smartSourcePos && (
                  <button
                    type="button"
                    onClick={handleResetSmartPos}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] font-medium text-indigo-300 transition hover:bg-slate-800"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Akıllı Nokta
                  </button>
                )}
              </div>
            </div>
            <textarea
              id="split-source-textarea"
              ref={sourceTextareaRef}
              readOnly
              value={segment.source}
              onClick={(e) => syncSourceCaret(e.currentTarget)}
              onKeyUp={(e) => syncSourceCaret(e.currentTarget)}
              onSelect={(e) => syncSourceCaret(e.currentTarget)}
              rows={Math.min(
                6,
                Math.max(
                  3,
                  segment.source.split('\n').length,
                  Math.ceil(segment.source.length / 72)
                )
              )}
              className="w-full cursor-text resize-y rounded-lg border border-indigo-500/45 bg-[#0B0F19] px-3 py-2 text-sm leading-relaxed text-slate-100 caret-indigo-400 selection:bg-indigo-500/30 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
            />
          </div>

          {/* Optional Target Handling when target text is non-empty */}
          {hasNonEmptyTarget && (
            <div className="rounded-xl border border-slate-800 bg-[#0D1322]/75 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-200">
                  Mevcut Hedef Çeviri Seçeneği
                </span>
                <div
                  className="inline-flex rounded-lg border border-slate-800 bg-[#0B0F19] p-0.5 text-[11px]"
                  role="group"
                  aria-label="Hedef metin bölme seçeneği"
                >
                  <button
                    type="button"
                    aria-pressed={!splitTargetToo}
                    onClick={() => handleEnableTargetSplit(false)}
                    className={`rounded-md px-2.5 py-1 font-medium transition ${
                      !splitTargetToo
                        ? 'bg-indigo-500/20 text-indigo-200 ring-1 ring-indigo-500/40'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Hedefi 1. parçada tut
                  </button>
                  <button
                    type="button"
                    disabled={!canSplitTargetText}
                    aria-pressed={splitTargetToo}
                    onClick={() => handleEnableTargetSplit(true)}
                    className={`rounded-md px-2.5 py-1 font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
                      splitTargetToo
                        ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-500/40'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Hedef metni de böl
                  </button>
                </div>
              </div>

              {splitTargetToo && (
                <div className="mt-2.5">
                  <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
                    <label htmlFor="split-target-textarea">
                      Hedef metin içinde bölme imlecini konumlandırın:
                    </label>
                    <span className="font-mono">
                      İmleç: {targetSplitPos} / {segment.target.length}
                    </span>
                  </div>
                  <textarea
                    id="split-target-textarea"
                    ref={targetTextareaRef}
                    readOnly
                    value={segment.target}
                    onClick={(e) => syncTargetCaret(e.currentTarget)}
                    onKeyUp={(e) => syncTargetCaret(e.currentTarget)}
                    onSelect={(e) => syncTargetCaret(e.currentTarget)}
                    rows={Math.min(
                      5,
                      Math.max(
                        2,
                        segment.target.split('\n').length,
                        Math.ceil(segment.target.length / 72)
                      )
                    )}
                    className="w-full cursor-text resize-y rounded-lg border border-emerald-500/40 bg-[#0B0F19] px-3 py-2 text-sm leading-relaxed text-slate-100 caret-emerald-400 selection:bg-emerald-500/30 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/25"
                  />
                </div>
              )}
            </div>
          )}

          {/* Validation Warning if cursor is at the start/end */}
          {!preview.valid && preview.reason && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              <span>{preview.reason}</span>
            </div>
          )}

          {/* Live Part 1 / Part 2 Preview */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Canlı Bölme Önizlemesi
              </span>
              <span className="font-mono text-[11px] text-slate-500">
                Her iki parça da Taslak durumuna alınır
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {/* Part 1 */}
              <div className="flex flex-col gap-2 rounded-xl border border-slate-800 bg-[#0B0F19]/90 p-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-indigo-500/35 bg-indigo-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-200">
                    Parça 1 • #{segment.index}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500">
                    {preview.sourcePart1.length} krk
                  </span>
                </div>
                <p className="min-h-[2.25rem] whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-200">
                  {preview.sourcePart1 || (
                    <span className="italic text-rose-400">
                      (Boş parça — geçersiz)
                    </span>
                  )}
                </p>
                {hasNonEmptyTarget && (
                  <div className="border-t border-slate-800/80 pt-2">
                    <span className="block font-mono text-[10px] uppercase text-emerald-400/80">
                      Hedef 1
                    </span>
                    <p className="mt-0.5 whitespace-pre-wrap break-words text-xs leading-relaxed text-emerald-200/90">
                      {preview.targetPart1 || (
                        <span className="italic text-slate-500">(Boş)</span>
                      )}
                    </p>
                  </div>
                )}
              </div>

              {/* Part 2 */}
              <div className="flex flex-col gap-2 rounded-xl border border-slate-800 bg-[#0B0F19]/90 p-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-cyan-500/35 bg-cyan-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-cyan-200">
                    Parça 2 • #{segment.index + 1} (Yeni)
                  </span>
                  <span className="font-mono text-[10px] text-slate-500">
                    {preview.sourcePart2.length} krk
                  </span>
                </div>
                <p className="min-h-[2.25rem] whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-200">
                  {preview.sourcePart2 || (
                    <span className="italic text-rose-400">
                      (Boş parça — geçersiz)
                    </span>
                  )}
                </p>
                {hasNonEmptyTarget && (
                  <div className="border-t border-slate-800/80 pt-2">
                    <span className="block font-mono text-[10px] uppercase text-emerald-400/80">
                      Hedef 2
                    </span>
                    <p className="mt-0.5 whitespace-pre-wrap break-words text-xs leading-relaxed text-emerald-200/90">
                      {preview.targetPart2 || (
                        <span className="italic text-slate-500">(Boş)</span>
                      )}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-800 bg-[#0D1322]/70 px-5 py-3">
          <button
            type="button"
            data-modal-role="cancel"
            onClick={onCancel}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
          >
            Vazgeç (Esc)
          </button>
          <button
            type="button"
            disabled={!preview.valid}
            onClick={() =>
              onConfirmSplit(
                segment.id,
                sourceSplitPos,
                hasNonEmptyTarget && splitTargetToo ? targetSplitPos : undefined
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-md shadow-indigo-600/20 transition hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Scissors className="h-3.5 w-3.5" />
            <span>Segmenti Böl (Enter)</span>
          </button>
        </div>
      </div>
    </div>
  );
}
