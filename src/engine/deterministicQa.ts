import {
  CATEGORY_LABELS,
  DEFAULT_QA_EDITOR_SETTINGS,
  type GlossaryTerm,
  type QaEditorSettings,
  type QaIssue,
  type Segment,
} from '../types/qa';
import {
  computeSubtitleMetrics,
  extractTags,
  maskTagsForNumberCheck,
} from '../utils/tagUtils';

interface ExtractedDate {
  raw: string;
  start: number;
  end: number;
  year: number;
  month: number;
  day: number;
  ambiguousSwap?: { year: number; month: number; day: number };
  style: 'tr-named' | 'en-named' | 'iso' | 'slash' | 'dot';
}

interface ExtractedNumber {
  raw: string;
  start: number;
  end: number;
  candidates: number[]; // Possible numeric interpretations (handles 1,250 vs 1.250)
}

const MONTH_MAP: Record<string, number> = {
  january: 1,
  jan: 1,
  ocak: 1,
  oca: 1,
  february: 2,
  feb: 2,
  şubat: 2,
  subat: 2,
  şub: 2,
  march: 3,
  mar: 3,
  mart: 3,
  april: 4,
  apr: 4,
  nisan: 4,
  nis: 4,
  may: 5,
  mayıs: 5,
  mayis: 5,
  june: 6,
  jun: 6,
  haziran: 6,
  haz: 6,
  july: 7,
  jul: 7,
  temmuz: 7,
  tem: 7,
  august: 8,
  aug: 8,
  ağustos: 8,
  agustos: 8,
  ağu: 8,
  september: 9,
  sep: 9,
  sept: 9,
  eylül: 9,
  eylul: 9,
  eyl: 9,
  october: 10,
  oct: 10,
  ekim: 10,
  eki: 10,
  november: 11,
  nov: 11,
  kasım: 11,
  kasim: 11,
  kas: 11,
  december: 12,
  dec: 12,
  aralık: 12,
  aralik: 12,
  ara: 12,
};

const TR_MONTH_NAMES = [
  '',
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
];

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const MONTH_PATTERN = Object.keys(MONTH_MAP)
  .sort((a, b) => b.length - a.length)
  .map(escapeRegex)
  .join('|');

const TR_MONTH_KEYS = new Set([
  'ocak',
  'şubat',
  'subat',
  'mart',
  'nisan',
  'mayıs',
  'mayis',
  'haziran',
  'temmuz',
  'ağustos',
  'agustos',
  'eylül',
  'eylul',
  'ekim',
  'kasım',
  'kasim',
  'aralık',
  'aralik',
]);

const ISO_DATE_RE = /\b(\d{4})([-/.])(\d{1,2})\2(\d{1,2})\b/g;
const EN_NAMED_DATE_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(${MONTH_PATTERN})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,\\s*|\\s+)(\\d{4})(?![\\p{L}\\p{N}])`,
  'giu'
);
const DMY_NAMED_DATE_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(\\d{1,2})\\s+(${MONTH_PATTERN})\\.?\\s+(\\d{4})(?![\\p{L}\\p{N}])`,
  'giu'
);
const NUMERIC_DATE_RE = /\b(\d{1,2})([-/.])(\d{1,2})\2(\d{2,4})\b/g;

function normalizeYear(rawYear: number): number {
  if (rawYear < 100) {
    return rawYear >= 70 ? 1900 + rawYear : 2000 + rawYear;
  }
  return rawYear;
}

function extractDates(text: string): ExtractedDate[] {
  const results: ExtractedDate[] = [];
  const occupied: Array<[number, number]> = [];

  const isOverlapping = (start: number, end: number) =>
    occupied.some(([s, e]) => start < e && end > s);

  const addMatch = (d: ExtractedDate) => {
    if (d.month < 1 || d.month > 12 || d.day < 1 || d.day > 31) return;
    if (isOverlapping(d.start, d.end)) return;
    occupied.push([d.start, d.end]);
    results.push(d);
  };

  // 1. ISO dates: YYYY-MM-DD, YYYY/MM/DD, YYYY.MM.DD
  for (const m of text.matchAll(ISO_DATE_RE)) {
    const start = m.index ?? 0;
    addMatch({
      raw: m[0],
      start,
      end: start + m[0].length,
      year: Number(m[1]),
      month: Number(m[3]),
      day: Number(m[4]),
      style: 'iso',
    });
  }

  // 2. Named Month DD, YYYY (e.g., "May 14, 2026" or "May 14th, 2026")
  for (const m of text.matchAll(EN_NAMED_DATE_RE)) {
    const month = MONTH_MAP[m[1].toLocaleLowerCase('tr-TR')];
    if (!month) continue;
    const start = m.index ?? 0;
    addMatch({
      raw: m[0],
      start,
      end: start + m[0].length,
      year: Number(m[3]),
      month,
      day: Number(m[2]),
      style: 'en-named',
    });
  }

  // 3. DD Month YYYY (e.g., "14 Mayıs 2026", "14 May 2026")
  for (const m of text.matchAll(DMY_NAMED_DATE_RE)) {
    const monthKey = m[2].toLocaleLowerCase('tr-TR');
    const month = MONTH_MAP[monthKey];
    if (!month) continue;
    const start = m.index ?? 0;
    addMatch({
      raw: m[0],
      start,
      end: start + m[0].length,
      year: Number(m[3]),
      month,
      day: Number(m[1]),
      style: TR_MONTH_KEYS.has(monthKey) ? 'tr-named' : 'en-named',
    });
  }

  // 4. Numeric DMY or MDY: DD/MM/YYYY, MM/DD/YYYY, DD.MM.YYYY, DD-MM-YYYY
  for (const m of text.matchAll(NUMERIC_DATE_RE)) {
    const start = m.index ?? 0;
    const p1 = Number(m[1]);
    const p2 = Number(m[3]);
    const year = normalizeYear(Number(m[4]));
    const sep = m[2];
    const style = sep === '.' ? 'dot' : 'slash';

    if (p1 > 12 && p2 <= 12) {
      addMatch({ raw: m[0], start, end: start + m[0].length, year, month: p2, day: p1, style });
    } else if (p2 > 12 && p1 <= 12) {
      addMatch({ raw: m[0], start, end: start + m[0].length, year, month: p1, day: p2, style });
    } else if (p1 <= 12 && p2 <= 12) {
      addMatch({
        raw: m[0],
        start,
        end: start + m[0].length,
        year,
        month: p2,
        day: p1,
        ambiguousSwap: { year, month: p1, day: p2 },
        style,
      });
    }
  }

  return results;
}

function datesEqual(a: ExtractedDate, b: ExtractedDate): boolean {
  const aVariants = [{ year: a.year, month: a.month, day: a.day }];
  if (a.ambiguousSwap) aVariants.push(a.ambiguousSwap);

  const bVariants = [{ year: b.year, month: b.month, day: b.day }];
  if (b.ambiguousSwap) bVariants.push(b.ambiguousSwap);

  return aVariants.some((av) =>
    bVariants.some((bv) => av.year === bv.year && av.month === bv.month && av.day === bv.day)
  );
}

function formatDateMatchingStyle(srcDate: ExtractedDate, targetStyle: ExtractedDate['style']): string {
  const dd = String(srcDate.day).padStart(2, '0');
  const mm = String(srcDate.month).padStart(2, '0');
  switch (targetStyle) {
    case 'tr-named':
      return `${srcDate.day} ${TR_MONTH_NAMES[srcDate.month]} ${srcDate.year}`;
    case 'iso':
      return `${srcDate.year}-${mm}-${dd}`;
    case 'dot':
      return `${dd}.${mm}.${srcDate.year}`;
    case 'slash':
      return `${dd}/${mm}/${srcDate.year}`;
    default:
      return `${srcDate.day} ${TR_MONTH_NAMES[srcDate.month]} ${srcDate.year}`;
  }
}

function parseNumberCandidates(raw: string): number[] {
  const hasDot = raw.includes('.');
  const hasComma = raw.includes(',');

  if (!hasDot && !hasComma) {
    const val = Number(raw);
    return Number.isFinite(val) ? [val] : [];
  }

  if (hasDot && hasComma) {
    const lastDot = raw.lastIndexOf('.');
    const lastComma = raw.lastIndexOf(',');
    const normalized =
      lastDot > lastComma
        ? raw.replace(/,/g, '')
        : raw.replace(/\./g, '').replace(',', '.');
    const val = Number(normalized);
    return Number.isFinite(val) ? [val] : [];
  }

  const sep = hasComma ? ',' : '.';
  const parts = raw.split(sep);

  // Multiple separators => definitely thousands grouping (e.g. 1,250,000 or 1.250.000)
  if (parts.length > 2) {
    const val = Number(parts.join(''));
    return Number.isFinite(val) ? [val] : [];
  }

  const [left, right] = parts;
  // Single separator followed by exactly 3 digits could be thousands grouping OR decimal
  if (right.length === 3 && left.length >= 1 && left.length <= 3 && !left.startsWith('0')) {
    const asThousands = Number(left + right);
    const asDecimal = Number(`${left}.${right}`);
    return [asThousands, asDecimal].filter(Number.isFinite);
  }

  const asDecimal = Number(`${left}.${right}`);
  return Number.isFinite(asDecimal) ? [asDecimal] : [];
}

function extractNumbers(text: string, dateSpans: Array<[number, number]>): ExtractedNumber[] {
  // Mask out date spans so date digits aren't double-checked as standalone numbers
  const chars = text.split('');
  for (const [start, end] of dateSpans) {
    for (let i = start; i < end && i < chars.length; i++) {
      chars[i] = ' ';
    }
  }
  const masked = chars.join('');

  const results: ExtractedNumber[] = [];
  const numRe = /(?<![\p{L}\p{N}])\d+(?:[.,]\d+)*/gu;

  for (const m of masked.matchAll(numRe)) {
    const raw = m[0];
    const start = m.index ?? 0;
    const candidates = parseNumberCandidates(raw);
    if (candidates.length > 0) {
      results.push({
        raw,
        start,
        end: start + raw.length,
        candidates,
      });
    }
  }

  return results;
}

function numbersMatch(a: ExtractedNumber, b: ExtractedNumber): boolean {
  return a.candidates.some((av) => b.candidates.some((bv) => Math.abs(av - bv) < 1e-9));
}

function formatNumberForTurkish(rawSourceNumber: string): string {
  // Convert US decimal style (e.g., 149.90) to TR comma decimal if applicable
  if (/^\d+\.\d{1,2}$/.test(rawSourceNumber)) {
    return rawSourceNumber.replace('.', ',');
  }
  return rawSourceNumber;
}

function replaceAtSpan(text: string, start: number, end: number, replacement: string): string {
  return text.slice(0, start) + replacement + text.slice(end);
}

interface CompiledGlossaryRule {
  term: GlossaryTerm;
  sourceRe: RegExp | null;
  targetStemRegexes: RegExp[];
}

const SOFTENING_MAP: Record<string, string> = {
  k: 'ğ',
  p: 'b',
  ç: 'c',
  t: 'd',
};

function compileGlossaryRules(
  glossaryTerms: GlossaryTerm[]
): CompiledGlossaryRule[] {
  return glossaryTerms.map((term) => {
    const srcTrim = term.source.trim();
    const sourceRe = srcTrim
      ? new RegExp(
          `(?<![\\p{L}\\p{N}])${escapeRegex(srcTrim)}(?![\\p{L}\\p{N}])`,
          'iu'
        )
      : null;

    const normalizedTerm = term.target.trim().toLocaleLowerCase('tr-TR');
    const stems: string[] = [];
    if (normalizedTerm) {
      stems.push(normalizedTerm);
      const lastChar = normalizedTerm.slice(-1);
      if (normalizedTerm.length >= 4 && SOFTENING_MAP[lastChar]) {
        stems.push(normalizedTerm.slice(0, -1) + SOFTENING_MAP[lastChar]);
      }
    }

    const targetStemRegexes = stems.map(
      (cand) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(cand)}`, 'u')
    );

    return {
      term,
      sourceRe,
      targetStemRegexes,
    };
  });
}

function normalizeForInconsistency(text: string): string {
  return text.trim().replace(/İ/g, 'i').toLowerCase().replace(/\u0307/g, '');
}

function formatConflictingSegmentsLabel(indices: number[]): string {
  const uniqueSorted = Array.from(new Set(indices)).sort((a, b) => a - b);
  if (uniqueSorted.length <= 1) {
    return `Segment #${uniqueSorted[0] ?? ''}`;
  }
  if (uniqueSorted.length === 2) {
    return `Segment #${uniqueSorted[0]} ve #${uniqueSorted[1]} çelişiyor`;
  }
  const head = uniqueSorted
    .slice(0, -1)
    .map((n) => `#${n}`)
    .join(', ');
  const tail = `#${uniqueSorted[uniqueSorted.length - 1]}`;
  return `Segment ${head} ve ${tail} çelişiyor`;
}

export function runDeterministicQa(
  segments: Segment[],
  glossaryTerms: GlossaryTerm[],
  qaSettings: QaEditorSettings = DEFAULT_QA_EDITOR_SETTINGS
): QaIssue[] {
  const issues: QaIssue[] = [];
  let issueCounter = 1;

  const nextId = () => `det-${issueCounter++}`;
  const compiledGlossary = qaSettings.checkGlossary
    ? compileGlossaryRules(glossaryTerms)
    : [];

  for (const segment of segments) {
    const src = segment.source.trim();
    const tgt = segment.target.trim();

    // 1. Missing Translation Check
    if (src.length > 0 && tgt.length === 0) {
      issues.push({
        id: nextId(),
        segmentId: segment.id,
        segmentIndex: segment.index,
        engine: 'deterministic',
        category: 'missing_translation',
        categoryLabel: CATEGORY_LABELS.missing_translation,
        severity: 'critical',
        title: 'Eksik çeviri tespit edildi',
        description:
          'Kaynak segment metin içeriyor ancak karşılık gelen hedef çeviri tamamen boş bırakılmış.',
      });
      continue; // Skip other checks for an empty target segment
    }

    if (src.length === 0 && tgt.length > 0) {
      issues.push({
        id: nextId(),
        segmentId: segment.id,
        segmentIndex: segment.index,
        engine: 'deterministic',
        category: 'missing_translation',
        categoryLabel: CATEGORY_LABELS.missing_translation,
        severity: 'warning',
        title: 'Kaynağı olmayan hedef segment',
        description:
          'Hedef metinde içerik bulunuyor ancak karşılık gelen kaynak segment boş. Segment hizalamasını kontrol edin.',
      });
      continue;
    }

    if (!src && !tgt) continue;

    // 2. Date & Number Mismatch Check
    if (qaSettings.checkNumbersAndDates) {
    const srcDates = extractDates(src);
    const tgtDates = extractDates(tgt);

    const matchedTgtDateIndices = new Set<number>();
    const missingSrcDates: ExtractedDate[] = [];

    for (const sd of srcDates) {
      const matchIdx = tgtDates.findIndex(
        (td, idx) => !matchedTgtDateIndices.has(idx) && datesEqual(sd, td)
      );
      if (matchIdx !== -1) {
        matchedTgtDateIndices.add(matchIdx);
      } else {
        missingSrcDates.push(sd);
      }
    }

    const extraTgtDates = tgtDates.filter((_, idx) => !matchedTgtDateIndices.has(idx));

    if (missingSrcDates.length > 0 || extraTgtDates.length > 0) {
      const parts: string[] = [];
      if (missingSrcDates.length > 0) {
        parts.push(
          `Kaynakta olup hedefte eşleşmeyen tarih(ler): ${missingSrcDates
            .map((d) => `"${d.raw}"`)
            .join(', ')}`
        );
      }
      if (extraTgtDates.length > 0) {
        parts.push(
          `Hedefte farklı/fazla tarih(ler): ${extraTgtDates
            .map((d) => `"${d.raw}"`)
            .join(', ')}`
        );
      }

      let suggestedFix: string | undefined;
      if (missingSrcDates.length === 1 && extraTgtDates.length === 1) {
        const replacement = formatDateMatchingStyle(missingSrcDates[0], extraTgtDates[0].style);
        suggestedFix = replaceAtSpan(
          segment.target,
          extraTgtDates[0].start,
          extraTgtDates[0].end,
          replacement
        );
      }

      issues.push({
        id: nextId(),
        segmentId: segment.id,
        segmentIndex: segment.index,
        engine: 'deterministic',
        category: 'number_date_mismatch',
        categoryLabel: CATEGORY_LABELS.number_date_mismatch,
        severity: 'critical',
        title: 'Tarih uyuşmazlığı tespit edildi',
        description: `${parts.join('. ')}.`,
        suggestedFix,
      });
    }

    const srcNumbers = extractNumbers(
      maskTagsForNumberCheck(src),
      srcDates.map((d) => [d.start, d.end])
    );
    const tgtNumbers = extractNumbers(
      maskTagsForNumberCheck(tgt),
      tgtDates.map((d) => [d.start, d.end])
    );

    const matchedTgtNumIndices = new Set<number>();
    const missingSrcNums: ExtractedNumber[] = [];

    for (const sn of srcNumbers) {
      const matchIdx = tgtNumbers.findIndex(
        (tn, idx) => !matchedTgtNumIndices.has(idx) && numbersMatch(sn, tn)
      );
      if (matchIdx !== -1) {
        matchedTgtNumIndices.add(matchIdx);
      } else {
        missingSrcNums.push(sn);
      }
    }

    const extraTgtNums = tgtNumbers.filter((_, idx) => !matchedTgtNumIndices.has(idx));

    if (missingSrcNums.length > 0 || extraTgtNums.length > 0) {
      const parts: string[] = [];
      if (missingSrcNums.length > 0) {
        parts.push(
          `Kaynakta geçen ancak hedefte eksik/farklı sayı(lar): ${missingSrcNums
            .map((n) => `"${n.raw}"`)
            .join(', ')}`
        );
      }
      if (extraTgtNums.length > 0) {
        parts.push(
          `Hedefte beklenmeyen/farklı sayı(lar): ${extraTgtNums
            .map((n) => `"${n.raw}"`)
            .join(', ')}`
        );
      }

      let suggestedFix: string | undefined;
      if (missingSrcNums.length === 1 && extraTgtNums.length === 1) {
        const replacement = formatNumberForTurkish(missingSrcNums[0].raw);
        suggestedFix = replaceAtSpan(
          segment.target,
          extraTgtNums[0].start,
          extraTgtNums[0].end,
          replacement
        );
      }

      issues.push({
        id: nextId(),
        segmentId: segment.id,
        segmentIndex: segment.index,
        engine: 'deterministic',
        category: 'number_date_mismatch',
        categoryLabel: CATEGORY_LABELS.number_date_mismatch,
        severity: 'critical',
        title: 'Sayı uyuşmazlığı tespit edildi',
        description: `${parts.join('. ')}.`,
        suggestedFix,
      });
    }
    }

    // 3. Length Anomaly Check
    if (qaSettings.checkLengthAnomaly && src.length >= 18) {
      const ratio = tgt.length / src.length;
      const pct = Math.round(ratio * 100);
      const minRatio = qaSettings.minLengthRatioPct / 100;
      const maxRatio = qaSettings.maxLengthRatioPct / 100;

      if (ratio < minRatio) {
        issues.push({
          id: nextId(),
          segmentId: segment.id,
          segmentIndex: segment.index,
          engine: 'deterministic',
          category: 'length_anomaly',
          categoryLabel: CATEGORY_LABELS.length_anomaly,
          severity: 'warning',
          title: 'Hedef metin aşırı kısa',
          description: `Hedef metin, kaynak metnin yalnızca %${pct}'i uzunluğunda (${tgt.length} / ${src.length} karakter; alt sınır: %${qaSettings.minLengthRatioPct}). Atlanmış bilgi veya eksik çeviri olabilir.`,
        });
      } else if (ratio > maxRatio) {
        issues.push({
          id: nextId(),
          segmentId: segment.id,
          segmentIndex: segment.index,
          engine: 'deterministic',
          category: 'length_anomaly',
          categoryLabel: CATEGORY_LABELS.length_anomaly,
          severity: 'warning',
          title: 'Hedef metin aşırı uzun',
          description: `Hedef metin, kaynak metnin %${pct}'i uzunluğunda (${tgt.length} / ${src.length} karakter; üst sınır: %${qaSettings.maxLengthRatioPct}). Gereksiz ekleme veya tekrar bulunabilir.`,
        });
      }
    }

    // 4. Glossary Violation & Forbidden Term Checks
    if (qaSettings.checkGlossary && compiledGlossary.length > 0) {
      const normalizedTgtLower = tgt.toLocaleLowerCase('tr-TR');
      for (const rule of compiledGlossary) {
        const { term, sourceRe, targetStemRegexes } = rule;
        if (targetStemRegexes.length === 0) continue;

        const hasTarget = targetStemRegexes.some((re) =>
          re.test(normalizedTgtLower)
        );

        // 4a. Forbidden Term Check (Critical!)
        if (term.forbidden) {
          const sourceApplies = !sourceRe || sourceRe.test(src);
          if (sourceApplies && hasTarget) {
            const noteSuffix = term.note ? ` Not: ${term.note}` : '';
            issues.push({
              id: nextId(),
              segmentId: segment.id,
              segmentIndex: segment.index,
              engine: 'deterministic',
              category: 'forbidden_term',
              categoryLabel: CATEGORY_LABELS.forbidden_term,
              severity: 'critical',
              title: `Yasaklı terim kullanımı: "${term.target}"`,
              description: `Hedef çeviride [${term.domain}] alanı için yasaklı olarak işaretlenen "${term.target}" ifadesi geçiyor.${noteSuffix}`,
            });
          }
          continue;
        }

        // 4b. Approved Term Compliance Check
        if (sourceRe && sourceRe.test(src) && !hasTarget) {
          let suggestedFix: string | undefined;
          if (sourceRe.test(segment.target)) {
            suggestedFix = segment.target.replace(sourceRe, term.target);
          }

          const noteSuffix = term.note ? ` (${term.note})` : '';
          issues.push({
            id: nextId(),
            segmentId: segment.id,
            segmentIndex: segment.index,
            engine: 'deterministic',
            category: 'glossary_violation',
            categoryLabel: CATEGORY_LABELS.glossary_violation,
            severity: 'warning',
            title: `Terimce ihlali: "${term.source}"`,
            description: `Kaynak metinde "${term.source}" terimi geçiyor; [${term.domain}] terimcesine göre hedefte "${term.target}" karşılığı kullanılmalı ancak bulunamadı.${noteSuffix}`,
            suggestedFix,
          });
        }
      }
    }

    // 4b. Tag Mismatch Check (Missing / Extra placeholders & inline tags)
    if (qaSettings.checkTags) {
    const srcTags = extractTags(src);
    const tgtTags = extractTags(tgt);
    if (srcTags.length > 0 || tgtTags.length > 0) {
      const tgtPool = tgtTags.map((t) => t.tag);
      const missingTags: string[] = [];

      for (const st of srcTags) {
        const foundIdx = tgtPool.indexOf(st.tag);
        if (foundIdx !== -1) {
          tgtPool.splice(foundIdx, 1);
        } else {
          missingTags.push(st.tag);
        }
      }

      const extraTags = tgtPool;
      if (missingTags.length > 0 || extraTags.length > 0) {
        const parts: string[] = [];
        if (missingTags.length > 0) {
          parts.push(
            `Kaynakta olup hedefte eksik etiket(ler): ${missingTags
              .map((t) => `"${t}"`)
              .join(', ')}`
          );
        }
        if (extraTags.length > 0) {
          parts.push(
            `Hedefte fazla/eşleşmeyen etiket(ler): ${extraTags
              .map((t) => `"${t}"`)
              .join(', ')}`
          );
        }

        issues.push({
          id: nextId(),
          segmentId: segment.id,
          segmentIndex: segment.index,
          engine: 'deterministic',
          category: 'tag_mismatch',
          categoryLabel: CATEGORY_LABELS.tag_mismatch,
          severity: 'critical',
          title:
            missingTags.length > 0 && extraTags.length === 0
              ? `Eksik etiket: ${missingTags.join(', ')}`
              : 'Etiket (Tag) uyuşmazlığı tespit edildi',
          description: `${parts.join('. ')}. Kaynak segmentteki etiket rozetlerine tıklayarak hedefe ekleyebilirsiniz.`,
        });
      }
    }
    }

    // 4c. Subtitle (.srt) Constraints Check
    if (segment.meta?.durationSec !== undefined) {
      const subMetrics = computeSubtitleMetrics(
        tgt,
        segment.meta.durationSec,
        qaSettings.maxSubtitleCps,
        qaSettings.maxSubtitleLineLength
      );
      if (subMetrics.cpsExceeded || subMetrics.lineLengthExceeded) {
        const alerts: string[] = [];
        if (subMetrics.cpsExceeded) {
          alerts.push(
            `okuma hızı ${subMetrics.cps} CPS (limit: ${qaSettings.maxSubtitleCps} CPS)`
          );
        }
        if (subMetrics.lineLengthExceeded) {
          alerts.push(
            `en uzun satır ${subMetrics.maxLineLength} karakter (limit: ${qaSettings.maxSubtitleLineLength} karakter)`
          );
        }
        issues.push({
          id: nextId(),
          segmentId: segment.id,
          segmentIndex: segment.index,
          engine: 'deterministic',
          category: 'subtitle_limit',
          categoryLabel: CATEGORY_LABELS.subtitle_limit,
          severity: 'warning',
          title: 'Altyazı kısıtı aşıldı',
          description: `Altyazı segmentinde ${alerts.join(' ve ')}. Okunabilirlik için metni kısaltın veya satıra bölün.`,
        });
      }
    }
  }

  // 5. ApSIC Xbench-style Inconsistency Checks (Cross-segment)
  if (!qaSettings.checkInconsistency) {
    return issues;
  }
  const translatedSegments = segments.filter(
    (s) => s.source.trim().length > 0 && s.target.trim().length > 0
  );

  // 5a. Source-to-Target Inconsistency: same normalized source -> different normalized targets
  const bySource = new Map<string, Segment[]>();
  for (const seg of translatedSegments) {
    const key = normalizeForInconsistency(seg.source);
    const list = bySource.get(key) ?? [];
    list.push(seg);
    bySource.set(key, list);
  }

  for (const group of bySource.values()) {
    if (group.length < 2) continue;

    const distinctTargets = new Set(
      group.map((s) => normalizeForInconsistency(s.target))
    );
    if (distinctTargets.size < 2) continue;

    const allIndices = group.map((s) => s.index);
    const conflictTitle = formatConflictingSegmentsLabel(allIndices);

    for (const seg of group) {
      const segNormTarget = normalizeForInconsistency(seg.target);
      const conflictingPeers = group
        .filter((other) => other.id !== seg.id && normalizeForInconsistency(other.target) !== segNormTarget)
        .map((other) => ({
          segmentId: other.id,
          segmentIndex: other.index,
          source: other.source,
          target: other.target,
        }));

      if (conflictingPeers.length === 0) continue;

      issues.push({
        id: nextId(),
        segmentId: seg.id,
        segmentIndex: seg.index,
        engine: 'deterministic',
        category: 'source_to_target_inconsistency',
        categoryLabel: CATEGORY_LABELS.source_to_target_inconsistency,
        severity: 'warning',
        title: conflictTitle,
        description:
          'Aynı kaynak metin farklı segmentlerde farklı şekillerde çevrilmiş. Tutarlılığı sağlamak için diğer segmentteki çeviriyi bu segmente uygulayabilirsiniz.',
        suggestedFix: conflictingPeers[0].target,
        applyButtonLabel: 'Diğer segmentteki çeviriyi buraya uygula',
        conflictingSegments: conflictingPeers,
      });
    }
  }

  // 5b. Target-to-Source Inconsistency: different normalized sources -> same normalized target
  const byTarget = new Map<string, Segment[]>();
  for (const seg of translatedSegments) {
    const key = normalizeForInconsistency(seg.target);
    const list = byTarget.get(key) ?? [];
    list.push(seg);
    byTarget.set(key, list);
  }

  for (const group of byTarget.values()) {
    if (group.length < 2) continue;

    const distinctSources = new Set(
      group.map((s) => normalizeForInconsistency(s.source))
    );
    if (distinctSources.size < 2) continue;

    const allIndices = group.map((s) => s.index);
    const conflictTitle = formatConflictingSegmentsLabel(allIndices);

    for (const seg of group) {
      const segNormSource = normalizeForInconsistency(seg.source);
      const conflictingPeers = group
        .filter((other) => other.id !== seg.id && normalizeForInconsistency(other.source) !== segNormSource)
        .map((other) => ({
          segmentId: other.id,
          segmentIndex: other.index,
          source: other.source,
          target: other.target,
        }));

      if (conflictingPeers.length === 0) continue;

      issues.push({
        id: nextId(),
        segmentId: seg.id,
        segmentIndex: seg.index,
        engine: 'deterministic',
        category: 'target_to_source_inconsistency',
        categoryLabel: CATEGORY_LABELS.target_to_source_inconsistency,
        severity: 'warning',
        title: conflictTitle,
        description:
          'Kaynak metinde farklı anlamlara sahip segmentler hedef metinde birebir aynı şekilde çevrilmiş. Anlam ayrımını korumak için çelişen segmentleri inceleyin.',
        conflictingSegments: conflictingPeers,
      });
    }
  }

  return issues;
}
