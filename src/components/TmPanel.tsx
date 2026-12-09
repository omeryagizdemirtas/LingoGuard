import { useRef } from 'react';
import {
  Database,
  Download,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { getTmBackendLabel } from '../services/tmService';
import type { Segment, TmEntry, TmMatch } from '../types/qa';
import { computeWordDiff } from '../utils/wordDiff';

interface TmPanelProps {
  tmCount: number;
  activeSegment: Segment | null;
  fuzzyMatches: TmMatch[];
  isSearchingFuzzy: boolean;
  concordanceQuery: string;
  onConcordanceQueryChange: (q: string) => void;
  concordanceResults: TmEntry[];
  isSearchingConcordance: boolean;
  onApplyTmTarget: (targetText: string, label?: string) => void;
  onDeleteTmEntry: (id: number) => void;
  onImportTmxFile: (file: File) => void;
  onExportTmx: () => void;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
}

function getScoreBadgeClasses(score: number): string {
  if (score >= 100) {
    return 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300';
  }
  if (score >= 75) {
    return 'border-orange-500/45 bg-orange-500/15 text-orange-300';
  }
  return 'border-yellow-500/45 bg-yellow-500/15 text-yellow-300';
}

function formatDateShort(ts: number): string {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleDateString('tr-TR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function HighlightQueryText({
  text,
  query,
}: {
  text: string;
  query: string;
}) {
  const trimmed = query.trim();
  if (!trimmed) return <>{text}</>;

  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'giu');
  const parts = text.split(regex);

  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <mark
            key={i}
            className="rounded bg-amber-400/30 px-0.5 font-semibold text-amber-200"
          >
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

export function TmPanel({
  tmCount,
  activeSegment,
  fuzzyMatches,
  isSearchingFuzzy,
  concordanceQuery,
  onConcordanceQueryChange,
  concordanceResults,
  isSearchingConcordance,
  onApplyTmTarget,
  onDeleteTmEntry,
  onImportTmxFile,
  onExportTmx,
  searchInputRef,
}: TmPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const backendLabel = getTmBackendLabel();
  const isConcordanceMode = concordanceQuery.trim().length > 0;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImportTmxFile(file);
    }
    e.target.value = '';
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* TM Summary & TMX Import/Export Bar */}
      <div className="border-b border-slate-800/80 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/35 bg-indigo-500/10 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-indigo-200">
              <Database className="h-3 w-3 text-indigo-400" />
              {tmCount} kayıtlı segment
            </span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                backendLabel === 'SQLite'
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-slate-800 text-slate-400'
              }`}
              title={
                backendLabel === 'SQLite'
                  ? 'Yerel SQLite veritabanı aktif (lingoguard_tm.db)'
                  : 'Tarayıcı geliştirme modu (localStorage yedeği)'
              }
            >
              {backendLabel}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".tmx,.xml"
              onChange={handleFileChange}
              className="hidden"
              aria-label="TMX dosyası seç"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition hover:border-indigo-500/50 hover:bg-slate-800"
              title="Standart TMX (.tmx) dosyasından çeviri belleği içe aktar"
            >
              <Upload className="h-3 w-3 text-indigo-400" />
              TMX İçe Aktar
            </button>
            <button
              type="button"
              disabled={tmCount === 0}
              onClick={onExportTmx}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition hover:border-emerald-500/50 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
              title="Çeviri belleğini standart TMX (.tmx) formatında indir"
            >
              <Download className="h-3 w-3 text-emerald-400" />
              TMX Dışa Aktar
            </button>
          </div>
        </div>

        {/* Concordance Search Input (F3) */}
        <div className="relative mt-3">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            ref={searchInputRef}
            type="text"
            aria-label="Bağlam içi arama (Concordance)"
            value={concordanceQuery}
            onChange={(e) => onConcordanceQueryChange(e.target.value)}
            placeholder="Bağlam içi arama (Concordance)... (Seç + F3)"
            className="w-full rounded-lg border border-slate-700/80 bg-[#0B0F19] py-2 pl-8 pr-8 text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
          {concordanceQuery && (
            <button
              type="button"
              onClick={() => onConcordanceQueryChange('')}
              aria-label="Aramayı temizle"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Results Body */}
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {isConcordanceMode ? (
          /* Concordance Search Results */
          <>
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>
                <strong className="text-amber-300">
                  &ldquo;{concordanceQuery.trim()}&rdquo;
                </strong>{' '}
                için bağlam içi arama
              </span>
              <span className="font-mono text-slate-300">
                {isSearchingConcordance
                  ? 'Aranıyor...'
                  : `${concordanceResults.length} sonuç`}
              </span>
            </div>

            {!isSearchingConcordance && concordanceResults.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-[#0B0F19]/60 p-6 text-center text-xs text-slate-400">
                Çeviri belleğinde bu ifadeyi içeren kayıt bulunamadı.
              </div>
            ) : (
              concordanceResults.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl border border-slate-800 bg-[#0D1322] p-3.5 transition hover:border-slate-700"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                      Concordance
                    </span>
                    <div className="flex items-center gap-2">
                      {entry.project_name && (
                        <span className="max-w-[130px] truncate text-[10px] text-slate-500">
                          {entry.project_name}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteTmEntry(entry.id)}
                        aria-label="TM kaydını sil"
                        title="Bu TM kaydını sil"
                        className="rounded p-1 text-slate-500 transition hover:bg-rose-500/15 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="mt-2 text-xs leading-relaxed text-slate-300">
                    <HighlightQueryText
                      text={entry.source_text}
                      query={concordanceQuery}
                    />
                  </p>
                  <div className="mt-2 rounded-lg border border-slate-800 bg-[#0B0F19] p-2.5 text-xs leading-relaxed text-emerald-100/95">
                    <HighlightQueryText
                      text={entry.target_text}
                      query={concordanceQuery}
                    />
                  </div>

                  {activeSegment && (
                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] text-slate-500">
                        {formatDateShort(entry.updated_at)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onApplyTmTarget(
                            entry.target_text,
                            `Segment #${activeSegment.index}`
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-md bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 transition hover:bg-emerald-400"
                      >
                        <Wand2 className="h-3 w-3" />
                        #{activeSegment.index}&apos;e Uygula
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </>
        ) : (
          /* Fuzzy Matches for Focused Segment */
          <>
            {!activeSegment ? (
              <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-indigo-400">
                  <Database className="h-5 w-5" />
                </div>
                <p className="text-sm font-medium text-slate-200">
                  Bir segment seçin
                </p>
                <p className="max-w-xs text-xs leading-relaxed text-slate-500">
                  Soldaki editörde herhangi bir segmente odaklandığınızda,
                  çeviri belleğindeki %60–%100 benzer eşleşmeler ve kelime
                  farkları burada otomatik listelenir.
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
                    <span>
                      Segment{' '}
                      <strong className="font-mono text-indigo-300">
                        #{activeSegment.index}
                      </strong>{' '}
                      eşleşmeleri
                    </span>
                  </span>
                  {fuzzyMatches.length > 0 && (
                    <span className="font-mono text-[10px] text-slate-500">
                      Ctrl+1 / 2 / 3
                    </span>
                  )}
                </div>

                {isSearchingFuzzy ? (
                  <div className="rounded-lg border border-slate-800 bg-[#0B0F19]/60 p-4 text-center text-xs text-slate-400">
                    Çeviri belleği taranıyor...
                  </div>
                ) : fuzzyMatches.length === 0 ? (
                  <div className="rounded-xl border border-slate-800 bg-[#0B0F19]/60 p-6 text-center">
                    <p className="text-xs font-medium text-slate-300">
                      %60 ve üzeri TM eşleşmesi bulunamadı
                    </p>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
                      Segmentleri <code className="text-slate-300">Ctrl+Enter</code>{' '}
                      veya onay butonuyla onayladığınızda çeviri belleğine
                      otomatik eklenir.
                    </p>
                  </div>
                ) : (
                  fuzzyMatches.map((match, idx) => {
                    const diffTokens = computeWordDiff(
                      activeSegment.source,
                      match.source_text
                    );

                    return (
                      <div
                        key={match.id}
                        className="rounded-xl border border-slate-800 bg-[#0D1322] p-3.5 transition hover:border-slate-700"
                      >
                        {/* Score & Shortcut Row */}
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold ${getScoreBadgeClasses(
                                match.score
                              )}`}
                            >
                              %{match.score}
                              {match.score === 100 ? ' Tam' : ''}
                            </span>

                            {idx < 3 && (
                              <kbd className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                                Ctrl+{idx + 1}
                              </kbd>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            {match.project_name && (
                              <span
                                className="max-w-[115px] truncate text-[10px] text-slate-500"
                                title={match.project_name}
                              >
                                {match.project_name}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => onDeleteTmEntry(match.id)}
                              aria-label="TM kaydını sil"
                              title="Bu TM kaydını sil"
                              className="rounded p-1 text-slate-500 transition hover:bg-rose-500/15 hover:text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Source Word-Level Diff */}
                        <div className="mt-2.5 rounded-lg border border-slate-800/80 bg-[#0B0F19]/80 p-2.5 text-xs leading-relaxed">
                          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                            Kaynak Farkı (Diff)
                          </div>
                          <div className="flex flex-wrap gap-x-1 gap-y-0.5">
                            {diffTokens.map((tok, tIdx) => {
                              if (tok.type === 'removed') {
                                return (
                                  <span
                                    key={tIdx}
                                    className="rounded bg-rose-500/20 px-1 text-rose-300 line-through"
                                    title="Mevcut kaynakta var, TM kaydında yok"
                                  >
                                    {tok.text}
                                  </span>
                                );
                              }
                              if (tok.type === 'added') {
                                return (
                                  <span
                                    key={tIdx}
                                    className="rounded bg-emerald-500/20 px-1 text-emerald-300 underline decoration-emerald-400/70"
                                    title="TM kaydında farklı/ek kelime"
                                  >
                                    {tok.text}
                                  </span>
                                );
                              }
                              return (
                                <span key={tIdx} className="text-slate-300">
                                  {tok.text}
                                </span>
                              );
                            })}
                          </div>
                        </div>

                        {/* TM Target & Apply */}
                        <div className="mt-2.5 rounded-lg border border-emerald-500/25 bg-emerald-950/20 p-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
                              Kayıtlı Çeviri
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                onApplyTmTarget(
                                  match.target_text,
                                  `%${match.score} TM eşleşmesi`
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 shadow-sm shadow-emerald-500/20 transition hover:bg-emerald-400"
                            >
                              <Wand2 className="h-3 w-3" />
                              Uygula
                            </button>
                          </div>
                          <p className="mt-1.5 text-xs leading-relaxed text-emerald-100/95">
                            {match.target_text}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
