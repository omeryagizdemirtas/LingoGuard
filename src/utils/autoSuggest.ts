import type { GlossaryTerm } from '../types/qa';
import { extractTags } from './tagUtils';

export type AutoSuggestCategory =
  | 'context_term'
  | 'tag'
  | 'number'
  | 'link'
  | 'glossary';

export type AutoSuggestBadgeLabel =
  | 'Terim'
  | 'Etiket'
  | 'Sayı'
  | 'Bağlantı'
  | 'Sözlük';

export interface AutoSuggestItem {
  id: string;
  text: string;
  category: AutoSuggestCategory;
  badgeLabel: AutoSuggestBadgeLabel;
  sourceHint?: string;
  missingInTarget?: boolean;
  matchLength: number;
}

export interface ActiveToken {
  prefix: string;
  start: number;
  end: number;
  isTagTrigger: boolean;
}

interface CompiledApprovedTerm {
  term: GlossaryTerm;
  sourceTrim: string;
  targetTrim: string;
  sourceLower: string;
  targetLower: string;
  targetPresenceRegexes: RegExp[];
}

export interface CompiledAutoSuggestGlossary {
  approvedTerms: CompiledApprovedTerm[];
  bySourceLower: Map<string, CompiledApprovedTerm[]>;
  sourceRegex: RegExp | null;
}

export interface AutoSuggestContext {
  source: string;
  target: string;
  caretPos: number;
  glossary: CompiledAutoSuggestGlossary | null;
  manual: boolean;
}

export interface AutoSuggestResult {
  items: AutoSuggestItem[];
  token: ActiveToken;
}

const MAX_SUGGESTIONS = 8;

const TR_SOFTENING_MAP: Record<string, string> = {
  k: 'ğ',
  p: 'b',
  ç: 'c',
  t: 'd',
};

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function lowerTr(input: string): string {
  return input.toLocaleLowerCase('tr-TR');
}

/**
 * Precompiles approved glossary entries once per glossary change so
 * per-keystroke AutoSuggest lookup stays O(sourceLen) + fast prefix scan.
 */
export function compileAutoSuggestGlossary(
  glossaryTerms: GlossaryTerm[]
): CompiledAutoSuggestGlossary | null {
  if (!glossaryTerms || glossaryTerms.length === 0) return null;

  const approvedTerms: CompiledApprovedTerm[] = [];
  const bySourceLower = new Map<string, CompiledApprovedTerm[]>();

  for (const term of glossaryTerms) {
    if (term.forbidden) continue;
    const targetTrim = term.target.trim();
    if (!targetTrim) continue;

    const sourceTrim = term.source.trim();
    const sourceLower = lowerTr(sourceTrim);
    const targetLower = lowerTr(targetTrim);

    // Build Turkish morphology-aware stems (consonant softening: k->ğ, p->b, ç->c, t->d)
    const stems = [targetLower];
    const lastChar = targetLower.slice(-1);
    if (targetLower.length >= 4 && TR_SOFTENING_MAP[lastChar]) {
      stems.push(targetLower.slice(0, -1) + TR_SOFTENING_MAP[lastChar]);
    }

    const targetPresenceRegexes = stems.map(
      (stem) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(stem)}`, 'u')
    );

    const compiled: CompiledApprovedTerm = {
      term,
      sourceTrim,
      targetTrim,
      sourceLower,
      targetLower,
      targetPresenceRegexes,
    };

    approvedTerms.push(compiled);

    if (sourceLower) {
      const bucket = bySourceLower.get(sourceLower);
      if (bucket) {
        bucket.push(compiled);
      } else {
        bySourceLower.set(sourceLower, [compiled]);
      }
    }
  }

  if (approvedTerms.length === 0) return null;

  const uniqueSources = Array.from(bySourceLower.keys()).sort(
    (a, b) => b.length - a.length
  );

  const sourceRegex =
    uniqueSources.length > 0
      ? new RegExp(
          `(?<![\\p{L}\\p{N}])(${uniqueSources
            .map((k) => {
              const sample = bySourceLower.get(k)?.[0]?.sourceTrim ?? k;
              return escapeRegex(sample);
            })
            .join('|')})(?![\\p{L}\\p{N}])`,
          'giu'
        )
      : null;

  return {
    approvedTerms,
    bySourceLower,
    sourceRegex,
  };
}

const URL_FRAGMENT_RE = /(?:https?:\/\/|www\.)[^\s<>()[\]"']*$/i;
const EMAIL_FRAGMENT_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]*$/;
const TAG_FRAGMENT_RE =
  /(?:\{\{[^{}\s]*|\{[a-zA-Z0-9_.-]*|<\/?[a-zA-Z0-9_:-]*|%(?:\d+\$)?(?:\.\d+)?[a-zA-Z0-9$.]*|\[\/?\d*)$/;
const NUMBER_FRAGMENT_RE = /(?:[%$€£₺]?\d[\d.,:/-]*)$/;
const WORD_FRAGMENT_RE = /[\p{L}\p{N}_-]+$/u;

/**
 * Extracts the active word/tag/number/URL fragment immediately to the left of the caret.
 * Supports Turkish letters (çğıöşüÇĞİÖŞÜ) via Unicode `\p{L}`.
 */
export function extractActiveToken(
  target: string,
  caretPos: number
): ActiveToken {
  const safeCaret = Math.max(0, Math.min(caretPos, target.length));
  const left = target.slice(0, safeCaret);

  if (!left) {
    return { prefix: '', start: safeCaret, end: safeCaret, isTagTrigger: false };
  }

  const patterns = [
    URL_FRAGMENT_RE,
    EMAIL_FRAGMENT_RE,
    TAG_FRAGMENT_RE,
    NUMBER_FRAGMENT_RE,
    WORD_FRAGMENT_RE,
  ];

  for (const re of patterns) {
    const match = left.match(re);
    if (match && match[0].length > 0) {
      const prefix = match[0];
      const start = safeCaret - prefix.length;
      const isTagTrigger =
        prefix === '{' || prefix === '<' || prefix === '%';
      return { prefix, start, end: safeCaret, isTagTrigger };
    }
  }

  return { prefix: '', start: safeCaret, end: safeCaret, isTagTrigger: false };
}

interface ExtractedPlaceable {
  text: string;
  textLower: string;
  category: 'tag' | 'number' | 'link';
  badgeLabel: 'Etiket' | 'Sayı' | 'Bağlantı';
  order: number;
}

const URL_RE = /(?:https?:\/\/|(?<![\p{L}\p{N}@./])www\.)[^\s<>()[\]"']+/giu;
const EMAIL_RE =
  /(?<![\p{L}\p{N}._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}(?![\p{L}\p{N}])/gu;
const DATE_RE =
  /(?<![\p{L}\p{N}])(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})(?![\p{L}\p{N}])/gu;
const NUMBER_OR_MEASURE_RE =
  /(?<![\p{L}\p{N}])(?:[%$€£₺]\s?\d+(?:[.,]\d+)*|\d+(?:[.,]\d+)*(?:\s?(?:%|TL|USD|EUR|TRY|GBP|ms|sn|dk|sa|km|cm|mm|kg|mg|GB|MB|KB|TB|GHz|MHz|px|em|rem|°C|°F)(?![\p{L}\p{N}]))?)/gu;

function trimTrailingLinkPunctuation(raw: string): string {
  let out = raw;
  while (out.length > 0 && /[.,;:!?)'"\]]$/.test(out)) {
    const last = out[out.length - 1];
    if (
      last === ')' &&
      (out.match(/\(/g)?.length ?? 0) >= (out.match(/\)/g)?.length ?? 0)
    ) {
      break;
    }
    out = out.slice(0, -1);
  }
  return out;
}

function maskRange(chars: string[], start: number, end: number): void {
  for (let i = start; i < end && i < chars.length; i++) {
    chars[i] = ' ';
  }
}

function extractSourcePlaceables(source: string): ExtractedPlaceable[] {
  if (!source) return [];

  const results: ExtractedPlaceable[] = [];
  const maskedChars = source.split('');
  let order = 0;

  // 1. Inline tags & placeholders (reusing tagUtils.extractTags)
  const tags = extractTags(source);
  for (const t of tags) {
    results.push({
      text: t.tag,
      textLower: lowerTr(t.tag),
      category: 'tag',
      badgeLabel: 'Etiket',
      order: order++,
    });
    maskRange(maskedChars, t.start, t.end);
  }

  // 2. URLs and email addresses
  const afterTags = maskedChars.join('');
  for (const m of afterTags.matchAll(URL_RE)) {
    const start = m.index ?? 0;
    const cleaned = trimTrailingLinkPunctuation(m[0]);
    if (!cleaned) continue;
    results.push({
      text: cleaned,
      textLower: lowerTr(cleaned),
      category: 'link',
      badgeLabel: 'Bağlantı',
      order: order++,
    });
    maskRange(maskedChars, start, start + cleaned.length);
  }

  const afterUrls = maskedChars.join('');
  for (const m of afterUrls.matchAll(EMAIL_RE)) {
    const start = m.index ?? 0;
    const raw = m[0];
    results.push({
      text: raw,
      textLower: lowerTr(raw),
      category: 'link',
      badgeLabel: 'Bağlantı',
      order: order++,
    });
    maskRange(maskedChars, start, start + raw.length);
  }

  // 3. Dates (extracted before standalone numbers so date components aren't split)
  const afterLinks = maskedChars.join('');
  for (const m of afterLinks.matchAll(DATE_RE)) {
    const start = m.index ?? 0;
    const raw = m[0];
    results.push({
      text: raw,
      textLower: lowerTr(raw),
      category: 'number',
      badgeLabel: 'Sayı',
      order: order++,
    });
    maskRange(maskedChars, start, start + raw.length);
  }

  // 4. Numbers, percentages, currencies & measurements
  const afterDates = maskedChars.join('');
  for (const m of afterDates.matchAll(NUMBER_OR_MEASURE_RE)) {
    const raw = m[0].trim();
    if (!raw) continue;
    results.push({
      text: raw,
      textLower: lowerTr(raw),
      category: 'number',
      badgeLabel: 'Sayı',
      order: order++,
    });
  }

  return results;
}

const PLACEABLE_CATEGORY_RANK: Record<'tag' | 'number' | 'link', number> = {
  tag: 0,
  number: 1,
  link: 2,
};

/**
 * Computes up to 8 deduplicated AutoSuggest items in strict priority order:
 * 1. In-context glossary terms matching the active segment's source
 * 2. Source placeables (tags, numbers/dates/percentages, URLs/emails) — missing-in-target first
 * 3. General approved glossary terms matching the typed prefix
 */
export function computeAutoSuggestions(
  ctx: AutoSuggestContext
): AutoSuggestResult {
  const token = extractActiveToken(ctx.target, ctx.caretPos);
  const prefix = token.prefix;
  const prefixLower = lowerTr(prefix);

  // Automatic trigger gate: >= 2 chars, OR 1-char tag trigger ({, <, %)
  if (!ctx.manual) {
    if (prefix.length === 0) {
      return { items: [], token };
    }
    if (prefix.length === 1 && !token.isTagTrigger) {
      return { items: [], token };
    }
  }

  // Target text excluding the currently typed prefix (for accurate missing-in-target checks)
  const targetOther =
    ctx.target.slice(0, token.start) + ' ' + ctx.target.slice(token.end);
  const targetOtherLower = lowerTr(targetOther);

  // Extract & filter Tier 2 placeables first so 1-char tag trigger can verify a matching source tag exists
  const rawPlaceables = extractSourcePlaceables(ctx.source);
  const matchedPlaceables = rawPlaceables
    .filter((p) => {
      if (prefixLower.length > 0) {
        if (!p.textLower.startsWith(prefixLower)) return false;
        // Do not suggest text identical to what is already typed at the caret
        if (p.category === 'tag') {
          if (p.text === prefix) return false;
        } else if (p.textLower === prefixLower) {
          return false;
        }
      }
      return true;
    })
    .map((p) => {
      const missingInTarget =
        p.category === 'tag'
          ? !targetOther.includes(p.text)
          : !targetOtherLower.includes(p.textLower);
      return { ...p, missingInTarget };
    });

  // Strict 1-char auto-trigger gate: only open for `{`, `<`, or `%` if a source tag matches
  if (!ctx.manual && prefix.length === 1 && token.isTagTrigger) {
    const hasMatchingSourceTag = matchedPlaceables.some(
      (p) => p.category === 'tag'
    );
    if (!hasMatchingSourceTag) {
      return { items: [], token };
    }
  }

  const dedupeSeen = new Set<string>();
  const finalItems: AutoSuggestItem[] = [];

  const pushUnique = (item: AutoSuggestItem): boolean => {
    if (finalItems.length >= MAX_SUGGESTIONS) return false;
    const key =
      item.category === 'tag' ? `tag:${item.text}` : `txt:${lowerTr(item.text)}`;
    if (dedupeSeen.has(key)) return true;
    dedupeSeen.add(key);
    finalItems.push(item);
    return finalItems.length < MAX_SUGGESTIONS;
  };

  // Tier 1: In-context glossary terms found in active segment source
  if (ctx.glossary?.sourceRegex && ctx.source) {
    const matchedSourceKeys = new Set<string>();
    for (const m of ctx.source.matchAll(ctx.glossary.sourceRegex)) {
      matchedSourceKeys.add(lowerTr(m[0]));
    }

    const contextCandidates: Array<{
      compiled: CompiledApprovedTerm;
      missingInTarget: boolean;
    }> = [];

    for (const srcKey of matchedSourceKeys) {
      const bucket = ctx.glossary.bySourceLower.get(srcKey);
      if (!bucket) continue;
      for (const compiled of bucket) {
        if (prefixLower.length > 0) {
          if (!compiled.targetLower.startsWith(prefixLower)) continue;
          if (compiled.targetLower === prefixLower) continue;
        }
        const alreadyInTarget = compiled.targetPresenceRegexes.some((re) =>
          re.test(targetOtherLower)
        );
        contextCandidates.push({
          compiled,
          missingInTarget: !alreadyInTarget,
        });
      }
    }

    contextCandidates.sort(
      (a, b) =>
        Number(b.missingInTarget) - Number(a.missingInTarget) ||
        a.compiled.targetTrim.length - b.compiled.targetTrim.length
    );

    for (const { compiled, missingInTarget } of contextCandidates) {
      const keepGoing = pushUnique({
        id: `ctx-${compiled.term.id}`,
        text: compiled.targetTrim,
        category: 'context_term',
        badgeLabel: 'Terim',
        sourceHint: compiled.sourceTrim,
        missingInTarget,
        matchLength: prefix.length,
      });
      if (!keepGoing) return { items: finalItems, token };
    }
  }

  // Tier 2: Source placeables (missing-in-target prioritized, then tag -> number -> link)
  matchedPlaceables.sort(
    (a, b) =>
      Number(b.missingInTarget) - Number(a.missingInTarget) ||
      PLACEABLE_CATEGORY_RANK[a.category] -
        PLACEABLE_CATEGORY_RANK[b.category] ||
      a.order - b.order
  );

  for (const p of matchedPlaceables) {
    const keepGoing = pushUnique({
      id: `plc-${p.category}-${p.order}-${p.text}`,
      text: p.text,
      category: p.category,
      badgeLabel: p.badgeLabel,
      missingInTarget: p.missingInTarget,
      matchLength: prefix.length,
    });
    if (!keepGoing) return { items: finalItems, token };
  }

  // Tier 3: General glossary terms (only when a prefix is typed)
  const allowGeneralGlossary =
    ctx.glossary &&
    ((ctx.manual && prefix.length >= 1) || (!ctx.manual && prefix.length >= 2));

  if (allowGeneralGlossary && ctx.glossary) {
    const generalMatches: CompiledApprovedTerm[] = [];
    for (const compiled of ctx.glossary.approvedTerms) {
      if (!compiled.targetLower.startsWith(prefixLower)) continue;
      if (compiled.targetLower === prefixLower) continue;
      generalMatches.push(compiled);
    }

    generalMatches.sort(
      (a, b) =>
        a.targetTrim.length - b.targetTrim.length ||
        a.targetLower.localeCompare(b.targetLower, 'tr-TR')
    );

    for (const compiled of generalMatches) {
      const keepGoing = pushUnique({
        id: `gls-${compiled.term.id}`,
        text: compiled.targetTrim,
        category: 'glossary',
        badgeLabel: 'Sözlük',
        sourceHint: compiled.sourceTrim || undefined,
        matchLength: prefix.length,
      });
      if (!keepGoing) return { items: finalItems, token };
    }
  }

  return { items: finalItems, token };
}
