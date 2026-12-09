export interface TagMatch {
  tag: string;
  start: number;
  end: number;
  kind: 'docx' | 'html' | 'placeholder' | 'printf' | 'escape';
}

export interface SubtitleMetrics {
  durationSec: number;
  totalChars: number;
  cps: number;
  lineLengths: number[];
  maxLineLength: number;
  cpsExceeded: boolean;
  lineLengthExceeded: boolean;
}

/**
 * Combined regex matching common CAT / Word / Software / Subtitle tags:
 * 1. Numbered inline Word/CAT tags: [1], [/1]
 * 2. Double-brace placeholders: {{name}}, {{ user.name }}
 * 3. Single-brace placeholders: {0}, {name}, {count}
 * 4. HTML/XML inline tags: <b>, </b>, <i>, <br/>, <font color="...">
 * 5. Printf / iOS / Android specifiers: %s, %d, %1$s, %.2f (avoids matching Turkish %20!)
 * 6. Literal escape sequences: \n, \t
 */
const COMBINED_TAG_PATTERN =
  '(\\[\\/?\\d+\\])|(\\{\\{[^{}]+\\}\\})|(\\{[a-zA-Z0-9_.-]+\\})|(<\\/?[a-zA-Z][a-zA-Z0-9-]*(?:\\s+[^<>]*?)?\\s*\\/?>)|(%(?:\\d+\\$)?(?:\\.\\d+)?[sdifuxXoegc])|(\\\\[nt])';

export function extractTags(text: string): TagMatch[] {
  if (!text) return [];
  const regex = new RegExp(COMBINED_TAG_PATTERN, 'g');
  const matches: TagMatch[] = [];

  for (const m of text.matchAll(regex)) {
    const start = m.index ?? 0;
    const tag = m[0];
    let kind: TagMatch['kind'] = 'placeholder';
    if (m[1]) kind = 'docx';
    else if (m[2] || m[3]) kind = 'placeholder';
    else if (m[4]) kind = 'html';
    else if (m[5]) kind = 'printf';
    else if (m[6]) kind = 'escape';

    matches.push({
      tag,
      start,
      end: start + tag.length,
      kind,
    });
  }

  return matches;
}

/**
 * Masks tag spans with spaces so numeric digits inside tags like [1], {0}, %1$s
 * do not trigger false-positive number mismatch warnings.
 */
export function maskTagsForNumberCheck(text: string): string {
  const tags = extractTags(text);
  if (tags.length === 0) return text;
  const chars = text.split('');
  for (const t of tags) {
    for (let i = t.start; i < t.end && i < chars.length; i++) {
      chars[i] = ' ';
    }
  }
  return chars.join('');
}

/**
 * Computes Netflix/broadcast-style subtitle metrics for an .srt segment target text.
 * Strips HTML formatting tags (<i>, <b>, <font>, etc.) before counting characters.
 */
export function computeSubtitleMetrics(
  text: string,
  durationSec: number,
  maxCps = 20,
  maxLineLengthLimit = 42
): SubtitleMetrics {
  const safeDuration = Math.max(durationSec, 0.1);
  // Remove HTML subtitle tags before measuring visible characters
  const visible = text.replace(/<\/?[a-zA-Z][^<>]*>/g, '');
  const lines = visible.length > 0 ? visible.split(/\r?\n/) : [];
  const lineLengths = lines.map((line) => line.trim().length);
  const maxLineLength =
    lineLengths.length > 0 ? Math.max(...lineLengths) : 0;
  const totalChars = lineLengths.reduce((acc, len) => acc + len, 0);
  const cps = totalChars > 0 ? Number((totalChars / safeDuration).toFixed(1)) : 0;

  return {
    durationSec: Number(durationSec.toFixed(2)),
    totalChars,
    cps,
    lineLengths,
    maxLineLength,
    cpsExceeded: cps > maxCps,
    lineLengthExceeded: maxLineLength > maxLineLengthLimit,
  };
}

export interface TextMatchRange {
  start: number;
  end: number;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Finds all occurrences of `query` in `text`, optionally skipping occurrences
 * that overlap any protected tag span (`[1]`, `{name}`, `<b>`, `%s`, `\n`, etc.).
 */
export function findMatchesInText(
  text: string,
  query: string,
  caseSensitive: boolean,
  skipTags = false
): TextMatchRange[] {
  if (!text || !query) return [];
  const tags = skipTags ? extractTags(text) : [];
  const flags = caseSensitive ? 'gu' : 'giu';
  const re = new RegExp(escapeRegExp(query), flags);
  const ranges: TextMatchRange[] = [];

  for (const m of text.matchAll(re)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (end === start) continue;

    if (skipTags && tags.some((t) => start < t.end && end > t.start)) {
      continue;
    }
    ranges.push({ start, end });
  }

  return ranges;
}

/**
 * Replaces a single match range (or all matches) in `text` while strictly
 * protecting all tag spans (`[1]`, `{name}`, `<b>`, `%s`, `\n`, etc.).
 */
export function replaceAllOutsideTags(
  text: string,
  query: string,
  replacement: string,
  caseSensitive: boolean
): { text: string; count: number } {
  const ranges = findMatchesInText(text, query, caseSensitive, true);
  if (ranges.length === 0) return { text, count: 0 };

  let out = '';
  let cursor = 0;
  for (const r of ranges) {
    out += text.slice(cursor, r.start) + replacement;
    cursor = r.end;
  }
  out += text.slice(cursor);
  return { text: out, count: ranges.length };
}

export function replaceRangeInText(
  text: string,
  range: TextMatchRange,
  replacement: string
): string {
  return text.slice(0, range.start) + replacement + text.slice(range.end);
}
