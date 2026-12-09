import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Trash2,
} from 'lucide-react';
import type { GlossaryParseResult } from '../types/qa';

interface GlossaryPanelProps {
  isOpen: boolean;
  onToggle: () => void;
  rawText: string;
  onChange: (value: string) => void;
  parsed: GlossaryParseResult;
}

export function GlossaryPanel({
  isOpen,
  onToggle,
  rawText,
  onChange,
  parsed,
}: GlossaryPanelProps) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-800/90 bg-[#111827]/80 shadow-sm">
      {/* Collapsible Header */}
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-slate-800/40"
        aria-expanded={isOpen}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-500/15 text-violet-300">
            <BookOpen className="h-4 w-4" />
          </div>
          <span className="text-sm font-semibold text-slate-100">
            Terimce (Glossary)
          </span>
          <span className="rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-0.5 font-mono text-[11px] text-slate-300">
            {parsed.terms.length} terim
          </span>
          {parsed.invalidLines.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300">
              <AlertTriangle className="h-3 w-3" />
              {parsed.invalidLines.length} hatalı satır
            </span>
          )}
          <span className="hidden text-xs text-slate-500 md:inline">
            Her satıra &ldquo;kaynak terim = hedef terim&rdquo; biçiminde ekleyin
          </span>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400">
          <span>{isOpen ? 'Gizle' : 'Düzenle'}</span>
          {isOpen ? (
            <ChevronUp className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </div>
      </button>

      {/* Expandable Body */}
      {isOpen && (
        <div className="border-t border-slate-800/80 bg-[#0D1322]/70 p-4">
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Input Area */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="glossary-input"
                  className="text-xs font-medium text-slate-300"
                >
                  Terim Listesi (Satır satır: <code className="text-indigo-300">kaynak = hedef</code>)
                </label>
                {rawText.trim().length > 0 && (
                  <button
                    type="button"
                    onClick={() => onChange('')}
                    className="inline-flex items-center gap-1 text-xs text-slate-400 transition hover:text-rose-300"
                  >
                    <Trash2 className="h-3 w-3" />
                    Temizle
                  </button>
                )}
              </div>
              <textarea
                id="glossary-input"
                value={rawText}
                onChange={(e) => onChange(e.target.value)}
                rows={5}
                placeholder={`Dashboard = Kontrol Paneli\nWorkspace = Çalışma Alanı\nSubscription = Abonelik`}
                className="w-full resize-y rounded-lg border border-slate-700/80 bg-[#0B0F19] p-3 font-mono text-xs leading-relaxed text-slate-100 placeholder-slate-600 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            {/* Parsed Preview */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-slate-300">
                Aktif Terim Önizlemesi
              </span>
              <div className="min-h-[122px] rounded-lg border border-slate-800 bg-[#0B0F19]/80 p-3">
                {parsed.terms.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Henüz geçerli terim tanımlanmadı. Sol kutuya{' '}
                    <code className="text-slate-400">kaynak = hedef</code>{' '}
                    formatında terim ekleyebilirsiniz.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {parsed.terms.map((term) => (
                      <div
                        key={term.id}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/70 bg-slate-900 px-2.5 py-1 text-xs"
                      >
                        <span className="font-medium text-slate-200">
                          {term.source}
                        </span>
                        <ArrowRight className="h-3 w-3 text-indigo-400" />
                        <span className="font-medium text-emerald-300">
                          {term.target}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {parsed.invalidLines.length > 0 && (
                  <div className="mt-3 rounded-lg border border-amber-500/25 bg-amber-500/10 p-2.5 text-xs text-amber-200">
                    <p className="font-medium text-amber-300">
                      Biçim uyarısı (&ldquo;=&rdquo; eksik veya boş terim):
                    </p>
                    <ul className="mt-1 list-inside list-disc space-y-0.5 text-[11px] text-amber-200/80">
                      {parsed.invalidLines.map((line) => (
                        <li key={line.lineNumber}>
                          Satır {line.lineNumber}:{' '}
                          <code className="text-amber-100">{line.text}</code>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
