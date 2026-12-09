import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Database,
  Download,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { getTmBackendLabel, listAllTmEntries } from '../services/tmService';
import type { TmEntry } from '../types/qa';

interface TmManagerViewProps {
  tmVersion: number;
  onDeleteTmEntry: (id: number) => void;
  onImportTmxFile: (file: File) => void;
  onExportTmx: () => void;
}

function HighlightMatch({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'giu'));
  return (
    <>
      {parts.map((part, idx) =>
        idx % 2 === 1 ? (
          <mark
            key={idx}
            className="rounded bg-amber-400/30 px-0.5 font-semibold text-amber-200"
          >
            {part}
          </mark>
        ) : (
          <span key={idx}>{part}</span>
        )
      )}
    </>
  );
}

function formatTimestamp(ts: number): string {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString('tr-TR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

const INITIAL_VISIBLE_ROWS = 150;

export function TmManagerView({
  tmVersion,
  onDeleteTmEntry,
  onImportTmxFile,
  onExportTmx,
}: TmManagerViewProps) {
  const [entries, setEntries] = useState<TmEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_VISIBLE_ROWS);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const backendLabel = getTmBackendLabel();

  const loadEntries = async () => {
    setIsLoading(true);
    try {
      const all = await listAllTmEntries();
      setEntries(all);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadEntries();
  }, [tmVersion]);

  useEffect(() => {
    setVisibleLimit(INITIAL_VISIBLE_ROWS);
  }, [query, tmVersion]);

  const filtered = useMemo(() => {
    const q = query.trim().replace(/İ/g, 'i').toLowerCase().replace(/\u0307/g, '');
    if (!q) return entries;
    return entries.filter((e) => {
      const s = e.source_text.replace(/İ/g, 'i').toLowerCase().replace(/\u0307/g, '');
      const t = e.target_text.replace(/İ/g, 'i').toLowerCase().replace(/\u0307/g, '');
      const p = e.project_name.replace(/İ/g, 'i').toLowerCase().replace(/\u0307/g, '');
      return s.includes(q) || t.includes(q) || p.includes(q);
    });
  }, [entries, query]);

  const visibleEntries = useMemo(
    () => filtered.slice(0, visibleLimit),
    [filtered, visibleLimit]
  );

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        accept=".tmx,.xml"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImportTmxFile(f);
          e.target.value = '';
        }}
        className="hidden"
        aria-label="TMX dosyası içe aktar"
      />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
            <Database className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-slate-100">
                Çeviri Belleği (TM) Yönetimi
              </h2>
              <span className="rounded-full border border-indigo-500/35 bg-indigo-500/10 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-indigo-200">
                {entries.length} kayıt
              </span>
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                  backendLabel === 'SQLite'
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {backendLabel}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Onayladığınız tüm segment çiftlerini arayın, yönetin veya standart
              .tmx olarak içe/dışa aktarın.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadEntries()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Yenile
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-2 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-500/25"
          >
            <Upload className="h-3.5 w-3.5" />
            TMX İçe Aktar
          </button>
          <button
            type="button"
            disabled={entries.length === 0}
            onClick={onExportTmx}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            TMX Dışa Aktar
          </button>
        </div>
      </div>

      {/* Search Bar */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
        <input
          type="text"
          aria-label="TM kayıtlarında ara"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Kaynak metin, hedef çeviri veya proje adına göre ara..."
          className="w-full rounded-xl border border-slate-800 bg-[#111827] py-2.5 pl-10 pr-10 text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Aramayı temizle"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Full Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-800/90 bg-[#111827]/85">
        {isLoading ? (
          <div className="py-14 text-center text-xs text-slate-400">
            Çeviri belleği yükleniyor...
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-slate-300">
              {entries.length === 0
                ? 'Çeviri belleğinde henüz kayıt yok'
                : 'Arama kriterine uyan kayıt bulunamadı'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {entries.length === 0
                ? 'Editörde segmentleri Ctrl+Enter ile onayladığınızda otomatik kaydedilir veya üstten .tmx dosyası içe aktarabilirsiniz.'
                : 'Farklı bir kelime deneyebilir veya aramayı temizleyebilirsiniz.'}
            </p>
          </div>
        ) : (
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-[#0D1322] text-[11px] uppercase tracking-wider text-slate-400">
                <th className="w-12 px-4 py-3 font-semibold">#</th>
                <th className="px-4 py-3 font-semibold">Kaynak Metin</th>
                <th className="px-4 py-3 font-semibold">Hedef Çeviri</th>
                <th className="w-36 px-3 py-3 font-semibold">Proje</th>
                <th className="w-36 px-3 py-3 font-semibold">Güncellenme</th>
                <th className="w-16 px-3 py-3 text-center font-semibold">Sil</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {visibleEntries.map((entry, idx) => (
                <tr
                  key={entry.id}
                  className="align-top transition hover:bg-slate-800/30"
                >
                  <td className="px-4 py-3 font-mono text-slate-500">
                    {idx + 1}
                  </td>
                  <td className="px-4 py-3 leading-relaxed text-slate-200">
                    <HighlightMatch text={entry.source_text} query={query} />
                  </td>
                  <td className="px-4 py-3 leading-relaxed text-emerald-200/95">
                    <HighlightMatch text={entry.target_text} query={query} />
                  </td>
                  <td className="px-3 py-3 text-[11px] text-slate-400">
                    {entry.project_name || '—'}
                  </td>
                  <td className="px-3 py-3 font-mono text-[11px] text-slate-500">
                    {formatTimestamp(entry.updated_at)}
                  </td>
                  <td className="px-3 py-3 text-center">
                    <button
                      type="button"
                      onClick={() => onDeleteTmEntry(entry.id)}
                      aria-label="TM kaydını sil"
                      title="Kaydı Sil"
                      className="rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-500/15 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {!isLoading && filtered.length > visibleLimit && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-[#0D1322]/90 px-4 py-3 text-xs text-slate-400">
            <span>
              Toplam <strong className="text-slate-200">{filtered.length}</strong>{' '}
              kayıttan ilk{' '}
              <strong className="text-slate-200">{visibleEntries.length}</strong>{' '}
              tanesi gösteriliyor.
            </span>
            <button
              type="button"
              onClick={() =>
                setVisibleLimit((prev) => prev + INITIAL_VISIBLE_ROWS)
              }
              className="rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-500/25"
            >
              +{Math.min(INITIAL_VISIBLE_ROWS, filtered.length - visibleLimit)}{' '}
              Kayıt Daha Göster
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
