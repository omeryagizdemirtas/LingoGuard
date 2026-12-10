import type { Segment, SegmentationMode } from '../types/qa';

const ABBREVIATIONS = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'sr',
  'jr',
  'vs',
  'etc',
  'eg',
  'ie',
  'e.g',
  'i.e',
  'fig',
  'no',
  'inc',
  'ltd',
  'st',
  'co',
  'corp',
  'dept',
  'est',
  'approx',
  'vb',
  'bkz',
  'örn',
  'yy',
  'av',
  'doç',
  'yrd',
]);

/**
 * Splits a single line into sentences while avoiding false splits on
 * common abbreviations, decimal/version numbers, and domain names.
 */
export function splitLineIntoSentences(line: string): string[] {
  const trimmed = line.trim();
  if (!trimmed) return [];

  const sentences: string[] = [];
  let start = 0;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch !== '.' && ch !== '!' && ch !== '?') continue;

    // Handle ellipsis ("...") or repeated punctuation ("?!")
    let endPunct = i;
    while (
      endPunct + 1 < trimmed.length &&
      (trimmed[endPunct + 1] === '.' ||
        trimmed[endPunct + 1] === '!' ||
        trimmed[endPunct + 1] === '?')
    ) {
      endPunct++;
    }

    // Consume closing quote/parenthesis right after punctuation
    let afterPunct = endPunct + 1;
    while (
      afterPunct < trimmed.length &&
      ['"', "'", '”', '’', ')', ']'].includes(trimmed[afterPunct])
    ) {
      afterPunct++;
    }

    // Sentence boundary must be followed by end-of-string or whitespace
    if (afterPunct < trimmed.length && !/\s/.test(trimmed[afterPunct])) {
      i = endPunct;
      continue;
    }

    // Check if the dot belongs to an abbreviation or number
    if (ch === '.' && endPunct === i) {
      const before = trimmed.slice(start, i);
      const lastTokenMatch = before.match(/([A-Za-zÇĞİÖŞÜçğıöşü0-9.]+)$/);
      const lastToken = lastTokenMatch ? lastTokenMatch[1] : '';

      // Single-letter initials like "A." or "U.S."
      if (/^[A-Za-zÇĞİÖŞÜçğıöşü]$/.test(lastToken)) {
        i = endPunct;
        continue;
      }

      // Known abbreviations
      if (ABBREVIATIONS.has(lastToken.toLocaleLowerCase('tr-TR'))) {
        i = endPunct;
        continue;
      }

      // Ordinal numbers in Turkish like "1. madde" or "20. yüzyıl" when followed by lowercase word
      if (/^\d+$/.test(lastToken)) {
        const rest = trimmed.slice(afterPunct).trimStart();
        if (rest.length > 0 && /^[a-zçğıöşü]/.test(rest)) {
          i = endPunct;
          continue;
        }
      }
    }

    const segmentText = trimmed.slice(start, afterPunct).trim();
    if (segmentText) {
      sentences.push(segmentText);
    }

    // Advance start past whitespace
    let nextStart = afterPunct;
    while (nextStart < trimmed.length && /\s/.test(trimmed[nextStart])) {
      nextStart++;
    }
    start = nextStart;
    i = Math.max(i, nextStart - 1);
  }

  if (start < trimmed.length) {
    const tail = trimmed.slice(start).trim();
    if (tail) {
      sentences.push(tail);
    }
  }

  return sentences;
}

function splitLinesTrimTrailing(text: string): string[] {
  if (!text) return [];
  const lines = text.split(/\r?\n/);
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') {
    lines.pop();
  }
  return lines;
}

/**
 * Aligns source and target texts into paired segments based on the selected mode.
 */
export function buildSegments(
  sourceText: string,
  targetText: string,
  mode: SegmentationMode
): Segment[] {
  const sourceLines = splitLinesTrimTrailing(sourceText);
  const targetLines = splitLinesTrimTrailing(targetText);

  if (sourceLines.length === 0 && targetLines.length === 0) {
    return [];
  }

  const segments: Segment[] = [];
  let counter = 1;

  if (mode === 'line') {
    const maxLines = Math.max(sourceLines.length, targetLines.length);
    for (let lineIdx = 0; lineIdx < maxLines; lineIdx++) {
      const src = (sourceLines[lineIdx] ?? '').trim();
      const tgt = (targetLines[lineIdx] ?? '').trim();
      if (!src && !tgt) continue;
      segments.push({
        id: `seg-${counter}`,
        index: counter,
        lineGroup: lineIdx,
        source: src,
        target: tgt,
      });
      counter++;
    }
    return segments;
  }

  // Auto mode (Line + Sentence):
  // If one side is a single multi-sentence paragraph and the other side has multiple lines,
  // flatten both sides by sentence so they still pair naturally.
  const oneSideSingleLine =
    (sourceLines.length === 1 && targetLines.length > 1) ||
    (targetLines.length === 1 && sourceLines.length > 1);

  if (oneSideSingleLine) {
    const srcSentences = sourceLines.flatMap(splitLineIntoSentences);
    const tgtSentences = targetLines.flatMap(splitLineIntoSentences);
    const maxLen = Math.max(srcSentences.length, tgtSentences.length);
    for (let i = 0; i < maxLen; i++) {
      segments.push({
        id: `seg-${counter}`,
        index: counter,
        lineGroup: i,
        source: srcSentences[i] ?? '',
        target: tgtSentences[i] ?? '',
      });
      counter++;
    }
    return segments;
  }

  // Standard line-by-line alignment with sentence splitting inside each line pair.
  // Preserves blank lines in target as missing translations without shifting subsequent lines!
  const maxLines = Math.max(sourceLines.length, targetLines.length);
  for (let lineIdx = 0; lineIdx < maxLines; lineIdx++) {
    const rawSrc = sourceLines[lineIdx] ?? '';
    const rawTgt = targetLines[lineIdx] ?? '';
    const srcSentences = splitLineIntoSentences(rawSrc);
    const tgtSentences = splitLineIntoSentences(rawTgt);

    if (srcSentences.length === 0 && tgtSentences.length === 0) {
      continue;
    }

    const pairCount = Math.max(srcSentences.length, tgtSentences.length);
    for (let s = 0; s < pairCount; s++) {
      segments.push({
        id: `seg-${counter}`,
        index: counter,
        lineGroup: lineIdx,
        source: srcSentences[s] ?? '',
        target: tgtSentences[s] ?? '',
      });
      counter++;
    }
  }

  return segments;
}

/**
 * Reconstructs the source text string from segments while preserving lineGroup structure.
 */
export function reconstructSourceText(segments: Segment[]): string {
  if (segments.length === 0) return '';

  const maxGroup = Math.max(...segments.map((s) => s.lineGroup));
  const grouped: string[][] = Array.from({ length: maxGroup + 1 }, () => []);

  for (const seg of segments) {
    grouped[seg.lineGroup].push(seg.source.trim());
  }

  return grouped
    .map((parts) => parts.filter((p) => p.length > 0).join(' '))
    .join('\n');
}

/**
 * Reconstructs the target text string from segments while preserving lineGroup structure.
 */
export function reconstructTargetText(segments: Segment[]): string {
  if (segments.length === 0) return '';

  const maxGroup = Math.max(...segments.map((s) => s.lineGroup));
  const grouped: string[][] = Array.from({ length: maxGroup + 1 }, () => []);

  for (const seg of segments) {
    grouped[seg.lineGroup].push(seg.target.trim());
  }

  return grouped
    .map((parts) => parts.filter((p) => p.length > 0).join(' '))
    .join('\n');
}
