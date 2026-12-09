import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Calculator,
  FileCode2,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import type { CurrencyCode, LanguageCode, Segment } from '../types/qa';
import {
  CURRENCY_SYMBOLS,
  DEFAULT_MATCH_RATES,
  analyzeProjectSegments,
  exportAnalysisAsCsv,
  exportAnalysisAsMarkdown,
  type MatchBucketKey,
  type MatchRatesMap,
  type ProjectAnalysisResult,
} from '../utils/analysisUtils';

interface AnalysisViewProps {
  projectName: string;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  segments: Segment[];
  tmVersion: number;
  onNotify: (message: string, variant?: 'success' | 'error' | 'info') => void;
}

const BUCKET_COLORS: Record<MatchBucketKey, string> = {
  repetition: 'bg-sky-500',
  exact: 'bg-emerald-500',
  high_fuzzy: 'bg-orange-500',
  low_fuzzy: 'bg-yellow-500',
  no_match: 'bg-indigo-500',
};

const DEFAULT_UNIT_PRICES: Record<CurrencyCode, number> = {
  TRY: 2.5,
  USD: 0.1,
  EUR: 0.09,
};

export function AnalysisView({
  projectName,
  sourceLang,
  targetLang,
  segments,
  tmVersion,
  onNotify,
}: AnalysisViewProps) {
  const [result, setResult] = useState<ProjectAnalysisResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const [currency, setCurrency] = useState<CurrencyCode>('TRY');
  const [unitPrice, setUnitPrice] = useState<number>(DEFAULT_UNIT_PRICES.TRY);
  const [rates, setRates] = useState<MatchRatesMap>(DEFAULT_MATCH_RATES);

  const runAnalysis = async () => {
    setIsLoading(true);
    try {
      const summary = await analyzeProjectSegments(segments);
      setResult(summary);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void runAnalysis();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segments, tmVersion]);

  const handleCurrencyChange = (nextCurrency: CurrencyCode) => {
    setCurrency(nextCurrency);
    setUnitPrice(DEFAULT_UNIT_PRICES[nextCurrency]);
  };

  const handleRateChange = (key: MatchBucketKey, rawVal: string) => {
    const parsed = Number(rawVal);
    const safe = Number.isFinite(parsed) ? Math.max(0, Math.min(200, parsed)) : 0;
    setRates((prev) => ({ ...prev, [key]: safe }));
  };

  const totals = useMemo(() => {
    if (!result) {
      return { weightedWords: 0, totalCost: 0, savingsPercent: 0 };
    }
    let weightedWords = 0;
    for (const b of result.buckets) {
      weightedWords += (b.words * rates[b.key]) / 100;
    }
    const totalCost = weightedWords * unitPrice;
    const fullPriceWords = result.totalWords;
    const savingsPercent =
      fullPriceWords > 0
        ? Math.max(
            0,
            Math.round(((fullPriceWords - weightedWords) / fullPriceWords) * 100)
          )
        : 0;
    return { weightedWords, totalCost, savingsPercent };
  }, [result, rates, unitPrice]);

  const sym = CURRENCY_SYMBOLS[currency];
  const langPairLabel = `${sourceLang} → ${targetLang}`;

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300">
            <BarChart3 className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-slate-100">
                Proje Analiz &amp; Fiyat Matrisi
              </h2>
              <span className="rounded border border-indigo-500/35 bg-indigo-500/10 px-2 py-0.5 font-mono text-[11px] font-medium text-indigo-300">
                {langPairLabel}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              {projectName} — SQLite Çeviri Belleği (TM) ve proje içi tekrar
              karşılaştırması
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void runAnalysis()}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Yenile
          </button>
          <button
            type="button"
            disabled={!result || result.totalSegments === 0}
            onClick={() => {
              if (!result) return;
              void exportAnalysisAsMarkdown(
                projectName,
                langPairLabel,
                result,
                rates,
                unitPrice,
                currency
              )
                .then((res) => {
                  if (res.saved) {
                    onNotify('Analiz raporu (.md) kaydedildi.');
                  }
                })
                .catch((err) => {
                  onNotify(
                    err instanceof Error
                      ? err.message
                      : 'Analiz raporu (.md) dışa aktarılamadı.',
                    'error'
                  );
                });
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-violet-500/50 hover:bg-slate-800 disabled:opacity-40"
          >
            <FileCode2 className="h-3.5 w-3.5 text-violet-400" />
            Analizi İndir (.md)
          </button>
          <button
            type="button"
            disabled={!result || result.totalSegments === 0}
            onClick={() => {
              if (!result) return;
              void exportAnalysisAsCsv(
                projectName,
                result,
                rates,
                unitPrice,
                currency
              )
                .then((res) => {
                  if (res.saved) {
                    onNotify('Analiz raporu (.csv) kaydedildi.');
                  }
                })
                .catch((err) => {
                  onNotify(
                    err instanceof Error
                      ? err.message
                      : 'Analiz raporu (.csv) dışa aktarılamadı.',
                    'error'
                  );
                });
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-amber-500/50 hover:bg-slate-800 disabled:opacity-40"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-amber-400" />
            Analizi İndir (.csv)
          </button>
        </div>
      </div>

      {/* Pricing Controls & KPI Summary */}
      <div className="grid gap-3 md:grid-cols-12">
        <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-800 bg-[#111827]/90 p-4 md:col-span-5">
          <div className="min-w-[110px] flex-1">
            <label
              htmlFor="analysis-currency"
              className="mb-1 block text-[11px] font-medium text-slate-400"
            >
              Para Birimi
            </label>
            <select
              id="analysis-currency"
              value={currency}
              onChange={(e) =>
                handleCurrencyChange(e.target.value as CurrencyCode)
              }
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F19] px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value="TRY">TRY (₺)</option>
              <option value="USD">USD ($)</option>
              <option value="EUR">EUR (€)</option>
            </select>
          </div>

          <div className="min-w-[140px] flex-1">
            <label
              htmlFor="analysis-unit-price"
              className="mb-1 block text-[11px] font-medium text-slate-400"
            >
              Birim Kelime Fiyatı ({sym})
            </label>
            <input
              id="analysis-unit-price"
              type="number"
              min={0}
              step="0.01"
              value={unitPrice}
              onChange={(e) => {
                const v = Number(e.target.value);
                setUnitPrice(Number.isFinite(v) && v >= 0 ? v : 0);
              }}
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F19] px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 md:col-span-7">
          <div className="rounded-xl border border-slate-800 bg-[#111827]/90 p-4">
            <div className="text-[11px] font-medium text-slate-400">
              Toplam Kelime
            </div>
            <div className="mt-1 font-mono text-xl font-bold text-slate-100">
              {result?.totalWords ?? 0}
            </div>
            <div className="text-[11px] text-slate-500">
              {result?.totalSegments ?? 0} segment
            </div>
          </div>

          <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-4">
            <div className="text-[11px] font-medium text-indigo-300">
              Ağırlıklı Kelime
            </div>
            <div className="mt-1 font-mono text-xl font-bold text-white">
              {totals.weightedWords.toFixed(1)}
            </div>
            <div className="text-[11px] text-indigo-300/80">
              %{totals.savingsPercent} TM/tekrar tasarrufu
            </div>
          </div>

          <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4">
            <div className="flex items-center gap-1 text-[11px] font-medium text-emerald-300">
              <Calculator className="h-3.5 w-3.5" />
              Toplam Tutar
            </div>
            <div className="mt-1 font-mono text-xl font-bold text-emerald-200">
              {sym}
              {totals.totalCost.toFixed(2)}
            </div>
            <div className="text-[11px] text-emerald-300/80">
              {currency} tahmini bütçe
            </div>
          </div>
        </div>
      </div>

      {/* Full-Page Match Matrix Table */}
      {isLoading || !result ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-800 bg-[#111827]/85 py-16 text-xs text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
          Segmentler Çeviri Belleği (TM) ile karşılaştırılıyor...
        </div>
      ) : result.totalSegments === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#111827]/85 p-12 text-center text-xs text-slate-400">
          Analiz edilecek segment bulunamadı. Önce aktif projeye bir dosya veya
          metin yükleyin.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-800/90 bg-[#111827]/85">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-[#0D1322] text-[11px] uppercase tracking-wider text-slate-400">
                <th className="px-4 py-3.5 font-semibold">Eşleşme Kategorisi</th>
                <th className="px-3 py-3.5 text-right font-semibold">Segment</th>
                <th className="px-3 py-3.5 text-right font-semibold">Kelime</th>
                <th className="px-3 py-3.5 text-right font-semibold">Dağılım</th>
                <th className="px-3 py-3.5 text-right font-semibold">
                  Ücret Çarpanı (%)
                </th>
                <th className="px-3 py-3.5 text-right font-semibold">
                  Ağırlıklı Kelime
                </th>
                <th className="px-4 py-3.5 text-right font-semibold">Tutar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {result.buckets.map((bucket) => {
                const rate = rates[bucket.key];
                const weighted = (bucket.words * rate) / 100;
                const cost = weighted * unitPrice;

                return (
                  <tr
                    key={bucket.key}
                    className="transition hover:bg-slate-800/30"
                  >
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ${BUCKET_COLORS[bucket.key]}`}
                        />
                        <span className="font-medium text-slate-200">
                          {bucket.label}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-right font-mono text-slate-300">
                      {bucket.segments}
                    </td>
                    <td className="px-3 py-3.5 text-right font-mono font-semibold text-slate-100">
                      {bucket.words}
                    </td>
                    <td className="px-3 py-3.5 text-right font-mono text-slate-300">
                      <div className="flex items-center justify-end gap-2">
                        <div className="hidden h-1.5 w-20 overflow-hidden rounded-full bg-slate-800 sm:block">
                          <div
                            className={`h-full rounded-full ${BUCKET_COLORS[bucket.key]}`}
                            style={{ width: `${bucket.wordPercent}%` }}
                          />
                        </div>
                        <span>%{bucket.wordPercent.toFixed(1)}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          max={200}
                          step={5}
                          aria-label={`${bucket.label} ücret çarpanı`}
                          value={rate}
                          onChange={(e) =>
                            handleRateChange(bucket.key, e.target.value)
                          }
                          className="w-16 rounded-md border border-slate-700 bg-[#0B0F19] px-2 py-1 text-right font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                        />
                        <span className="font-mono text-slate-500">%</span>
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-right font-mono text-indigo-200">
                      {weighted.toFixed(1)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono font-semibold text-emerald-300">
                      {sym}
                      {cost.toFixed(2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-700 bg-[#0D1322]/90 font-semibold text-slate-100">
                <td className="px-4 py-3.5">Genel Toplam</td>
                <td className="px-3 py-3.5 text-right font-mono">
                  {result.totalSegments}
                </td>
                <td className="px-3 py-3.5 text-right font-mono">
                  {result.totalWords}
                </td>
                <td className="px-3 py-3.5 text-right font-mono">%100.0</td>
                <td className="px-3 py-3.5 text-right font-mono text-slate-500">
                  —
                </td>
                <td className="px-3 py-3.5 text-right font-mono text-indigo-300">
                  {totals.weightedWords.toFixed(1)}
                </td>
                <td className="px-4 py-3.5 text-right font-mono text-base text-emerald-300">
                  {sym}
                  {totals.totalCost.toFixed(2)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
