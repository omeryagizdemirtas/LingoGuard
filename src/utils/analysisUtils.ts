import { batchBestTmScores } from '../services/tmService';
import type { CurrencyCode, Segment } from '../types/qa';
import {
  saveExportedFile,
  slugifyFileName,
  type SaveFileResult,
} from './downloadUtils';

export type MatchBucketKey =
  | 'repetition'
  | 'exact'
  | 'high_fuzzy'
  | 'low_fuzzy'
  | 'no_match';

export interface MatchBucketStats {
  key: MatchBucketKey;
  label: string;
  segments: number;
  words: number;
  wordPercent: number;
}

export interface ProjectAnalysisResult {
  buckets: MatchBucketStats[];
  totalSegments: number;
  totalWords: number;
}

export type MatchRatesMap = Record<MatchBucketKey, number>;

export const DEFAULT_MATCH_RATES: MatchRatesMap = {
  repetition: 20,
  exact: 20,
  high_fuzzy: 60,
  low_fuzzy: 80,
  no_match: 100,
};

export const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  TRY: '₺',
  USD: '$',
  EUR: '€',
};

const BUCKET_META: Array<{ key: MatchBucketKey; label: string }> = [
  { key: 'repetition', label: 'Tekrarlar (Repetitions)' },
  { key: 'exact', label: '%100 Tam Eşleşme (Exact Match)' },
  { key: 'high_fuzzy', label: '%75–99 Bulanık Eşleşme (High Fuzzy)' },
  { key: 'low_fuzzy', label: '%60–74 Bulanık Eşleşme (Low Fuzzy)' },
  { key: 'no_match', label: 'Yeni Kelimeler (No Match / < %60)' },
];

function normalizeForRepetition(text: string): string {
  return text.trim().replace(/İ/g, 'i').toLowerCase().replace(/\u0307/g, '');
}

export function countSourceWords(text: string): number {
  const cleaned = text.replace(/\[\/?\d+\]|<\/?[a-zA-Z][^<>]*>/g, ' ').trim();
  if (!cleaned) return 0;
  // Support CJK languages (e.g. Japanese) that don't use spaces between words
  const cjkChars = cleaned.match(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/g);
  if (cjkChars && cjkChars.length > cleaned.length * 0.4) {
    return cjkChars.length;
  }
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export async function analyzeProjectSegments(
  segments: Segment[]
): Promise<ProjectAnalysisResult> {
  const counts: Record<MatchBucketKey, { segments: number; words: number }> = {
    repetition: { segments: 0, words: 0 },
    exact: { segments: 0, words: 0 },
    high_fuzzy: { segments: 0, words: 0 },
    low_fuzzy: { segments: 0, words: 0 },
    no_match: { segments: 0, words: 0 },
  };

  const seenNormalizedSources = new Set<string>();
  const uniqueEntries: Array<{ rawSrc: string; words: number }> = [];

  for (const seg of segments) {
    const rawSrc = seg.source.trim();
    if (!rawSrc) continue;

    const words = countSourceWords(rawSrc);
    const norm = normalizeForRepetition(rawSrc);

    if (seenNormalizedSources.has(norm)) {
      counts.repetition.segments += 1;
      counts.repetition.words += words;
    } else {
      seenNormalizedSources.add(norm);
      uniqueEntries.push({ rawSrc, words });
    }
  }

  // Evaluate all unique segments in a single batch IPC / memory pass
  if (uniqueEntries.length > 0) {
    const topScores = await batchBestTmScores(
      uniqueEntries.map((u) => u.rawSrc),
      60
    );

    for (let i = 0; i < uniqueEntries.length; i++) {
      const topScore = topScores[i] ?? 0;
      const words = uniqueEntries[i].words;
      let bucket: MatchBucketKey = 'no_match';

      if (topScore >= 100) {
        bucket = 'exact';
      } else if (topScore >= 75) {
        bucket = 'high_fuzzy';
      } else if (topScore >= 60) {
        bucket = 'low_fuzzy';
      }

      counts[bucket].segments += 1;
      counts[bucket].words += words;
    }
  }

  const totalSegments = Object.values(counts).reduce(
    (sum, c) => sum + c.segments,
    0
  );
  const totalWords = Object.values(counts).reduce((sum, c) => sum + c.words, 0);

  const buckets: MatchBucketStats[] = BUCKET_META.map(({ key, label }) => ({
    key,
    label,
    segments: counts[key].segments,
    words: counts[key].words,
    wordPercent:
      totalWords > 0
        ? Number(((counts[key].words / totalWords) * 100).toFixed(1))
        : 0,
  }));

  return {
    buckets,
    totalSegments,
    totalWords,
  };
}

export async function exportAnalysisAsMarkdown(
  projectName: string,
  langPairLabel: string,
  result: ProjectAnalysisResult,
  rates: MatchRatesMap,
  unitPrice: number,
  currency: CurrencyCode
): Promise<SaveFileResult> {
  const sym = CURRENCY_SYMBOLS[currency];
  let totalWeighted = 0;
  let totalCost = 0;

  const lines: string[] = [
    `# LingoGuard Proje Analiz & Fiyat Matrisi — ${projectName}`,
    '',
    `- **Tarih:** ${new Date().toLocaleString('tr-TR')}`,
    `- **Dil Çifti:** ${langPairLabel}`,
    `- **Birim Kelime Fiyatı:** ${unitPrice.toFixed(2)} ${currency} (${sym})`,
    '',
    '| Kategori | Segment | Kelime | Dağılım (%) | Çarpan (%) | Ağırlıklı Kelime | Tutar |',
    '| :--- | ---: | ---: | ---: | ---: | ---: | ---: |',
  ];

  for (const b of result.buckets) {
    const rate = rates[b.key];
    const weighted = (b.words * rate) / 100;
    const cost = weighted * unitPrice;
    totalWeighted += weighted;
    totalCost += cost;
    lines.push(
      `| ${b.label} | ${b.segments} | ${b.words} | %${b.wordPercent.toFixed(
        1
      )} | %${rate} | ${weighted.toFixed(1)} | ${sym}${cost.toFixed(2)} |`
    );
  }

  lines.push(
    `| **Genel Toplam** | **${result.totalSegments}** | **${
      result.totalWords
    }** | **%100.0** | — | **${totalWeighted.toFixed(
      1
    )}** | **${sym}${totalCost.toFixed(2)}** |`
  );

  return saveExportedFile(
    `${slugifyFileName(projectName)}-analiz.md`,
    lines.join('\n') + '\n',
    'text/markdown;charset=utf-8'
  );
}

export async function exportAnalysisAsCsv(
  projectName: string,
  result: ProjectAnalysisResult,
  rates: MatchRatesMap,
  unitPrice: number,
  currency: CurrencyCode
): Promise<SaveFileResult> {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const headers = [
    'Kategori',
    'Segment',
    'Kelime',
    'Dağılım (%)',
    'Ücret Çarpanı (%)',
    'Ağırlıklı Kelime',
    `Tutar (${currency})`,
  ];

  let totalWeighted = 0;
  let totalCost = 0;

  const rows = result.buckets.map((b) => {
    const rate = rates[b.key];
    const weighted = (b.words * rate) / 100;
    const cost = weighted * unitPrice;
    totalWeighted += weighted;
    totalCost += cost;
    return [
      b.label,
      b.segments,
      b.words,
      b.wordPercent.toFixed(1),
      rate,
      weighted.toFixed(1),
      cost.toFixed(2),
    ]
      .map(esc)
      .join(',');
  });

  rows.push(
    [
      'Genel Toplam',
      result.totalSegments,
      result.totalWords,
      '100.0',
      '',
      totalWeighted.toFixed(1),
      totalCost.toFixed(2),
    ]
      .map(esc)
      .join(',')
  );

  const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows].join('\r\n');
  return saveExportedFile(
    `${slugifyFileName(projectName)}-analiz.csv`,
    csv,
    'text/csv;charset=utf-8'
  );
}
