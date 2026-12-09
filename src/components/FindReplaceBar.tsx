import {
  ChevronDown,
  ChevronUp,
  Replace,
  ReplaceAll,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';

export type FindScope = 'both' | 'source' | 'target';

interface FindReplaceBarProps {
  isOpen: boolean;
  showReplace: boolean;
  onToggleReplace: () => void;
  onClose: () => void;
  findQuery: string;
  onFindQueryChange: (val: string) => void;
  replaceText: string;
  onReplaceTextChange: (val: string) => void;
  scope: FindScope;
  onScopeChange: (scope: FindScope) => void;
  caseSensitive: boolean;
  onToggleCaseSensitive: () => void;
  totalMatches: number;
  currentMatchIndex: number; // 0-based
  targetMatchCount: number;
  onNextMatch: () => void;
  onPrevMatch: () => void;
  onReplaceCurrent: () => void;
  onReplaceAll: () => void;
  findInputRef: React.RefObject<HTMLInputElement | null>;
}

export function FindReplaceBar({
  isOpen,
  showReplace,
  onToggleReplace,
  onClose,
  findQuery,
  onFindQueryChange,
  replaceText,
  onReplaceTextChange,
  scope,
  onScopeChange,
  caseSensitive,
  onToggleCaseSensitive,
  totalMatches,
  currentMatchIndex,
  targetMatchCount,
  onNextMatch,
  onPrevMatch,
  onReplaceCurrent,
  onReplaceAll,
  findInputRef,
}: FindReplaceBarProps) {
  if (!isOpen) return null;

  return (
    <div
      className="border-b border-slate-800/90 bg-[#0D1322] px-4 py-3"
      role="region"
      aria-label="Bul ve Değiştir"
    >
      {/* Find Row */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onToggleReplace}
          aria-expanded={showReplace}
          aria-label={
            showReplace ? 'Değiştir satırını gizle' : 'Değiştir satırını göster'
          }
          title="Bul & Değiştir (Ctrl+H)"
          className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border text-slate-300 transition ${
            showReplace
              ? 'border-indigo-500/50 bg-indigo-500/20 text-indigo-200'
              : 'border-slate-700/80 bg-slate-900 hover:bg-slate-800'
          }`}
        >
          <Replace className="h-3.5 w-3.5" />
        </button>

        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            ref={findInputRef}
            id="editor-find-input"
            type="text"
            aria-label="Projede bul"
            value={findQuery}
            onChange={(e) => onFindQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                if (e.shiftKey) onPrevMatch();
                else onNextMatch();
              }
            }}
            placeholder="Kaynak veya hedef metinde ara..."
            className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F19] py-1.5 pl-8 pr-20 text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
          <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 font-mono text-[10px] text-slate-400">
            {findQuery
              ? totalMatches > 0
                ? `${currentMatchIndex + 1} / ${totalMatches}`
                : '0 eşleşme'
              : ''}
          </span>
        </div>

        {/* Scope Selector */}
        <div
          className="inline-flex rounded-lg border border-slate-800 bg-[#0B0F19] p-0.5 text-[11px]"
          role="group"
          aria-label="Arama kapsamı"
        >
          {(
            [
              { id: 'both', label: 'Her İkisi' },
              { id: 'source', label: 'Kaynak' },
              { id: 'target', label: 'Hedef' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onScopeChange(item.id)}
              className={`rounded-md px-2 py-1 font-medium transition ${
                scope === item.id
                  ? 'bg-indigo-500/20 text-indigo-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Case Sensitive Toggle */}
        <button
          type="button"
          onClick={onToggleCaseSensitive}
          aria-pressed={caseSensitive}
          title="Büyük/küçük harf duyarlı"
          className={`rounded-lg border px-2 py-1.5 font-mono text-xs font-bold transition ${
            caseSensitive
              ? 'border-indigo-500/60 bg-indigo-500/20 text-indigo-200'
              : 'border-slate-700/80 bg-slate-900 text-slate-400 hover:text-slate-200'
          }`}
        >
          Aa
        </button>

        {/* Prev / Next */}
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            disabled={totalMatches === 0}
            onClick={onPrevMatch}
            aria-label="Önceki eşleşme"
            title="Önceki eşleşme (Shift+Enter)"
            className="rounded-lg border border-slate-700/80 bg-slate-900 p-1.5 text-slate-300 transition hover:bg-slate-800 disabled:opacity-40"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={totalMatches === 0}
            onClick={onNextMatch}
            aria-label="Sonraki eşleşme"
            title="Sonraki eşleşme (Enter)"
            className="rounded-lg border border-slate-700/80 bg-slate-900 p-1.5 text-slate-300 transition hover:bg-slate-800 disabled:opacity-40"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Arama çubuğunu kapat"
          title="Kapat (Esc)"
          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Replace Row (Ctrl+H) */}
      {showReplace && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 pl-10">
          <input
            id="editor-replace-input"
            type="text"
            aria-label="Hedef metinde değiştir"
            value={replaceText}
            onChange={(e) => onReplaceTextChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                onReplaceCurrent();
              }
            }}
            placeholder="Hedef segmentlerde bununla değiştir..."
            className="min-w-[200px] flex-1 rounded-lg border border-slate-700/80 bg-[#0B0F19] px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />

          <button
            type="button"
            disabled={!findQuery || targetMatchCount === 0}
            onClick={onReplaceCurrent}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Replace className="h-3.5 w-3.5" />
            Değiştir
          </button>

          <button
            type="button"
            disabled={!findQuery || targetMatchCount === 0}
            onClick={onReplaceAll}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ReplaceAll className="h-3.5 w-3.5" />
            Tümünü Değiştir ({targetMatchCount})
          </button>

          <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
            <ShieldCheck className="h-3 w-3 text-cyan-400" />
            Etiketler korunur
          </span>
        </div>
      )}
    </div>
  );
}
