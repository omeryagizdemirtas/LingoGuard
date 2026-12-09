import { CheckCircle2, FileText } from 'lucide-react';
import type { Segment } from '../types/qa';

interface ProgressBarProps {
  segments: Segment[];
  confirmedSegmentIds: Record<string, boolean>;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function ProgressBar({
  segments,
  confirmedSegmentIds,
}: ProgressBarProps) {
  const totalSegments = segments.length;
  const confirmedCount = segments.filter(
    (s) => Boolean(confirmedSegmentIds[s.id])
  ).length;
  const percentage =
    totalSegments > 0 ? Math.round((confirmedCount / totalSegments) * 100) : 0;

  const sourceWordCount = segments.reduce(
    (sum, s) => sum + countWords(s.source),
    0
  );
  const targetWordCount = segments.reduce(
    (sum, s) => sum + countWords(s.target),
    0
  );

  return (
    <div className="rounded-xl border border-slate-800/90 bg-[#111827]/85 px-4 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <CheckCircle2
            className={`h-3.5 w-3.5 ${
              percentage === 100 && totalSegments > 0
                ? 'text-emerald-400'
                : 'text-indigo-400'
            }`}
          />
          <span className="font-semibold text-slate-200">
            Çeviri İlerlemesi:
          </span>
          <span className="font-mono font-semibold text-emerald-300">
            %{percentage}
          </span>
          <span className="font-mono text-[11px] text-slate-400">
            ({confirmedCount}/{totalSegments} segment onaylandı)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1 font-mono">
            <FileText className="h-3 w-3 text-indigo-400" />
            Kaynak: <strong className="text-slate-200">{sourceWordCount}</strong> kelime
          </span>
          <span className="inline-flex items-center gap-1 font-mono">
            <FileText className="h-3 w-3 text-emerald-400" />
            Hedef: <strong className="text-slate-200">{targetWordCount}</strong> kelime
          </span>
          <span className="hidden text-slate-500 xl:inline">
            Kısayol: Hedef kutusunda <kbd className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono text-[10px] text-slate-300">Ctrl+Enter</kbd> ile onayla &amp; sonrakine geç
          </span>
        </div>
      </div>

      {/* Thin Progress Track */}
      <div
        className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90"
        role="progressbar"
        aria-valuenow={percentage}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Çeviri tamamlanma yüzdesi"
      >
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            percentage === 100 && totalSegments > 0
              ? 'bg-emerald-500'
              : 'bg-gradient-to-r from-indigo-500 via-violet-500 to-emerald-400'
          }`}
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  );
}
