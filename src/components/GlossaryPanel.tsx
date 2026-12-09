import { useRef, useState } from 'react';
import {
  ArrowRight,
  Ban,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Download,
  FileCode2,
  FileSpreadsheet,
  Plus,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  TERM_DOMAINS,
  type GlossaryTerm,
  type TermDomain,
} from '../types/qa';
import { parseGlossaryText } from '../utils/glossary';

interface GlossaryPanelProps {
  isOpen?: boolean;
  onToggle?: () => void;
  fullPage?: boolean;
  terms: GlossaryTerm[];
  onAddTerm: (term: Omit<GlossaryTerm, 'id'>) => void;
  onDeleteTerm: (id: string) => void;
  onToggleForbidden: (id: string) => void;
  onClearTerms: () => void;
  onBulkAddTerms: (terms: GlossaryTerm[]) => void;
  onImportCsv: (file: File) => void;
  onExportCsv: () => void;
  onImportTbx: (file: File) => void;
  onExportTbx: () => void;
}

const DOMAIN_BADGE_CLASSES: Record<TermDomain, string> = {
  Genel: 'border-slate-600/60 bg-slate-800/80 text-slate-300',
  Hukuk: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  Teknik: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300',
  Oyun: 'border-fuchsia-500/40 bg-fuchsia-500/15 text-fuchsia-300',
  Akademik: 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300',
  Tıp: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
};

export function GlossaryPanel({
  isOpen = true,
  onToggle,
  fullPage = false,
  terms,
  onAddTerm,
  onDeleteTerm,
  onToggleForbidden,
  onClearTerms,
  onBulkAddTerms,
  onImportCsv,
  onExportCsv,
  onImportTbx,
  onExportTbx,
}: GlossaryPanelProps) {
  const [sourceInput, setSourceInput] = useState('');
  const [targetInput, setTargetInput] = useState('');
  const [domainInput, setDomainInput] = useState<TermDomain>('Genel');
  const [noteInput, setNoteInput] = useState('');
  const [forbiddenInput, setForbiddenInput] = useState(false);

  const [showQuickText, setShowQuickText] = useState(false);
  const [quickRawText, setQuickRawText] = useState('');

  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const tbxInputRef = useRef<HTMLInputElement | null>(null);

  const forbiddenCount = terms.filter((t) => t.forbidden).length;
  const expanded = fullPage || isOpen;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const src = sourceInput.trim();
    const tgt = targetInput.trim();
    if (!tgt || (!src && !forbiddenInput)) return;

    onAddTerm({
      source: src,
      target: tgt,
      domain: domainInput,
      note: noteInput.trim() || undefined,
      forbidden: forbiddenInput,
    });

    setSourceInput('');
    setTargetInput('');
    setNoteInput('');
    setForbiddenInput(false);
  };

  const handleQuickImport = () => {
    const parsed = parseGlossaryText(quickRawText);
    if (parsed.terms.length > 0) {
      onBulkAddTerms(
        parsed.terms.map((t, idx) => ({
          ...t,
          id: `quick-${Date.now()}-${idx}`,
          domain: domainInput,
        }))
      );
      setQuickRawText('');
      setShowQuickText(false);
    }
  };

  return (
    <section className="overflow-hidden rounded-xl border border-slate-800/90 bg-[#111827]/80 shadow-sm">
      {/* Hidden File Inputs for CSV & TBX */}
      <input
        ref={csvInputRef}
        type="file"
        accept=".csv"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImportCsv(f);
          e.target.value = '';
        }}
        className="hidden"
        aria-label="CSV terimce dosyası içe aktar"
      />
      <input
        ref={tbxInputRef}
        type="file"
        accept=".tbx,.xml"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImportTbx(f);
          e.target.value = '';
        }}
        className="hidden"
        aria-label="TBX terimce dosyası içe aktar"
      />

      {/* Header */}
      {fullPage ? (
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-slate-100">
                  Gelişmiş Terimce (Termbase)
                </h2>
                <span className="rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-0.5 font-mono text-[11px] text-slate-300">
                  {terms.length} terim
                </span>
                {forbiddenCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/35 bg-rose-500/15 px-2 py-0.5 font-mono text-[11px] font-medium text-rose-300">
                    <Ban className="h-3 w-3" />
                    {forbiddenCount} yasaklı
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400">
                Alan etiketi, kullanım notu, yasaklı terim koruması ve CSV / TBX
                içe–dışa aktarma
              </p>
            </div>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={onToggle}
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-slate-800/40"
          aria-expanded={expanded}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-500/15 text-violet-300">
              <BookOpen className="h-4 w-4" />
            </div>
            <span className="text-sm font-semibold text-slate-100">
              Gelişmiş Terimce (Termbase)
            </span>
            <span className="rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-0.5 font-mono text-[11px] text-slate-300">
              {terms.length} terim
            </span>
            {forbiddenCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/35 bg-rose-500/15 px-2 py-0.5 font-mono text-[11px] font-medium text-rose-300">
                <Ban className="h-3 w-3" />
                {forbiddenCount} yasaklı
              </span>
            )}
            <span className="hidden text-xs text-slate-500 lg:inline">
              Alan etiketi, kullanım notu, yasaklı terim koruması ve CSV/TBX desteği
            </span>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span>{expanded ? 'Gizle' : 'Yönet'}</span>
            {expanded ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </div>
        </button>
      )}

      {/* Expandable Body */}
      {expanded && (
        <div className="space-y-4 border-t border-slate-800/80 bg-[#0D1322]/75 p-4">
          {/* Import / Export / Quick-Paste Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => csvInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition hover:border-amber-500/50 hover:bg-slate-800"
              >
                <Upload className="h-3 w-3 text-amber-400" />
                CSV İçe Aktar
              </button>
              <button
                type="button"
                disabled={terms.length === 0}
                onClick={onExportCsv}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition hover:border-amber-500/50 hover:bg-slate-800 disabled:opacity-40"
              >
                <FileSpreadsheet className="h-3 w-3 text-amber-400" />
                CSV Dışa Aktar
              </button>
              <button
                type="button"
                onClick={() => tbxInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition hover:border-violet-500/50 hover:bg-slate-800"
              >
                <Upload className="h-3 w-3 text-violet-400" />
                TBX İçe Aktar
              </button>
              <button
                type="button"
                disabled={terms.length === 0}
                onClick={onExportTbx}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition hover:border-violet-500/50 hover:bg-slate-800 disabled:opacity-40"
              >
                <Download className="h-3 w-3 text-violet-400" />
                TBX Dışa Aktar
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowQuickText((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:bg-slate-800"
              >
                <FileCode2 className="h-3 w-3 text-indigo-400" />
                {showQuickText ? 'Toplu Metni Gizle' : 'Toplu Ekle (=)'}
              </button>
              {terms.length > 0 && (
                <button
                  type="button"
                  onClick={onClearTerms}
                  className="inline-flex items-center gap-1 text-xs text-slate-400 transition hover:text-rose-300"
                >
                  <Trash2 className="h-3 w-3" />
                  Tümünü Sil
                </button>
              )}
            </div>
          </div>

          {/* Add New Term Form */}
          <form
            onSubmit={handleSubmit}
            className="grid gap-2.5 rounded-xl border border-slate-800 bg-[#0B0F19]/85 p-3 md:grid-cols-12"
          >
            <div className="md:col-span-3">
              <label
                htmlFor="term-source-input"
                className="mb-1 block text-[11px] font-medium text-slate-400"
              >
                Kaynak Terim {forbiddenInput ? '(Opsiyonel)' : '*'}
              </label>
              <input
                id="term-source-input"
                type="text"
                value={sourceInput}
                onChange={(e) => setSourceInput(e.target.value)}
                placeholder="Örn. Dashboard"
                className="w-full rounded-lg border border-slate-700/80 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-600 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="md:col-span-3">
              <label
                htmlFor="term-target-input"
                className="mb-1 block text-[11px] font-medium text-slate-400"
              >
                {forbiddenInput ? 'Yasaklı Hedef İfade *' : 'Hedef Terim *'}
              </label>
              <input
                id="term-target-input"
                type="text"
                value={targetInput}
                onChange={(e) => setTargetInput(e.target.value)}
                placeholder={
                  forbiddenInput ? 'Örn. çalışma ortamı' : 'Örn. Kontrol Paneli'
                }
                className={`w-full rounded-lg border bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-600 focus:outline-none ${
                  forbiddenInput
                    ? 'border-rose-500/60 focus:border-rose-400'
                    : 'border-slate-700/80 focus:border-indigo-500'
                }`}
              />
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="term-domain-select"
                className="mb-1 block text-[11px] font-medium text-slate-400"
              >
                Alan Etiketi
              </label>
              <select
                id="term-domain-select"
                value={domainInput}
                onChange={(e) => setDomainInput(e.target.value as TermDomain)}
                className="w-full rounded-lg border border-slate-700/80 bg-[#111827] px-2 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
              >
                {TERM_DOMAINS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-4">
              <label
                htmlFor="term-note-input"
                className="mb-1 block text-[11px] font-medium text-slate-400"
              >
                Kullanım Notu
              </label>
              <input
                id="term-note-input"
                type="text"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="Örn. Yalnızca resmi başlıkta kullanılır..."
                className="w-full rounded-lg border border-slate-700/80 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-600 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 md:col-span-12">
              <label className="inline-flex cursor-pointer select-none items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={forbiddenInput}
                  onChange={(e) => setForbiddenInput(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 accent-rose-500"
                />
                <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
                <span>
                  <strong className="text-rose-300">Yasaklı Terim (Forbidden)</strong>{' '}
                  — hedef metinde geçerse Kritik hata ver
                </span>
              </label>

              <button
                type="submit"
                disabled={!targetInput.trim() || (!sourceInput.trim() && !forbiddenInput)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                Terim Ekle
              </button>
            </div>
          </form>

          {/* Optional Quick Bulk Text Paste ("kaynak = hedef") */}
          {showQuickText && (
            <div className="rounded-xl border border-slate-800 bg-[#0B0F19]/85 p-3">
              <label
                htmlFor="glossary-quick-textarea"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Toplu Hızlı Ekleme (Her satıra{' '}
                <code className="text-indigo-300">kaynak = hedef</code>)
              </label>
              <textarea
                id="glossary-quick-textarea"
                rows={3}
                value={quickRawText}
                onChange={(e) => setQuickRawText(e.target.value)}
                placeholder={`Dashboard = Kontrol Paneli\nWorkspace = Çalışma Alanı`}
                className="w-full rounded-lg border border-slate-700 bg-[#111827] p-2.5 font-mono text-xs text-slate-100 placeholder-slate-600 focus:border-indigo-500 focus:outline-none"
              />
              <div className="mt-2 flex justify-end">
                <button
                  type="button"
                  onClick={handleQuickImport}
                  className="rounded-lg bg-violet-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-400"
                >
                  Satırları Terimceye Ekle
                </button>
              </div>
            </div>
          )}

          {/* Termbase Entries List */}
          {terms.length === 0 ? (
            <p className="rounded-lg border border-slate-800 bg-[#0B0F19]/60 p-4 text-center text-xs text-slate-500">
              Henüz terim tanımlanmadı. Yukarıdaki formdan terim ekleyebilir
              veya CSV / TBX dosyası içe aktarabilirsiniz.
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {terms.map((term) => (
                <div
                  key={term.id}
                  className={`flex flex-col justify-between gap-2 rounded-xl border p-3 text-xs transition ${
                    term.forbidden
                      ? 'border-rose-500/40 bg-rose-950/20'
                      : 'border-slate-800 bg-[#0B0F19]/80 hover:border-slate-700'
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${DOMAIN_BADGE_CLASSES[term.domain]}`}
                        >
                          {term.domain}
                        </span>
                        {term.forbidden && (
                          <span className="inline-flex items-center gap-1 rounded border border-rose-500/50 bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-200">
                            <Ban className="h-2.5 w-2.5" />
                            YASAKLI
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onToggleForbidden(term.id)}
                          title={
                            term.forbidden
                              ? 'Onaylı terim yap'
                              : 'Yasaklı terim olarak işaretle'
                          }
                          className={`rounded p-1 transition ${
                            term.forbidden
                              ? 'text-rose-300 hover:bg-rose-500/20'
                              : 'text-slate-500 hover:bg-slate-800 hover:text-rose-300'
                          }`}
                        >
                          <Ban className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteTerm(term.id)}
                          aria-label="Terimi sil"
                          className="rounded p-1 text-slate-500 transition hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-semibold text-slate-200">
                        {term.source || '(Tüm segmentler)'}
                      </span>
                      <ArrowRight className="h-3 w-3 text-indigo-400" />
                      <span
                        className={`font-semibold ${
                          term.forbidden
                            ? 'text-rose-300 line-through'
                            : 'text-emerald-300'
                        }`}
                      >
                        {term.target}
                      </span>
                    </div>

                    {term.note && (
                      <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
                        {term.note}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
