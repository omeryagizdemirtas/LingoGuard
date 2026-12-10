import type {
  ImportedFileFormat,
  ImportedFileInfo,
  Project,
  Segment,
  SegmentMeta,
} from '../types/qa';
import { computeSrtDurationSec } from './fileFormats';
import { reconstructSourceText, reconstructTargetText } from './segmenter';

export type StructuralFormat = ImportedFileFormat | 'po' | 'txt';

export type CanMergeContext =
  | StructuralFormat
  | ImportedFileInfo
  | {
      format?: StructuralFormat;
      importedFile?: ImportedFileInfo;
      /**
       * Optional ID of the next row currently visible in the editor UI.
       * When a filter/search hides intermediate rows, passing the next visible row's ID
       * (or `null` when at the end of the filtered view) blocks merging non-adjacent segments.
       */
      nextVisibleSegmentId?: string | null;
    }
  | null
  | undefined;

export interface SplitCheckResult {
  allowed: boolean;
  canSplit: boolean;
  reason?: string;
}

export interface MergeCheckResult {
  allowed: boolean;
  canMerge: boolean;
  reason?: string;
}

export interface SplitPreviewResult {
  valid: boolean;
  reason?: string;
  sourcePart1: string;
  sourcePart2: string;
  targetPart1: string;
  targetPart2: string;
}

const COMMON_ABBREVIATIONS = new Set([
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
  'vb',
  'bkz',
  'örn',
  'yy',
  'av',
  'doç',
]);

function isSurrogateSplit(text: string, pos: number): boolean {
  if (pos <= 0 || pos >= text.length) return false;
  const prevCode = text.charCodeAt(pos - 1);
  const nextCode = text.charCodeAt(pos);
  return (
    prevCode >= 0xd800 &&
    prevCode <= 0xdbff &&
    nextCode >= 0xdc00 &&
    nextCode <= 0xdfff
  );
}

function clampSafeSplitOffset(text: string, rawPos: number): number {
  const clamped = Math.max(0, Math.min(Math.trunc(rawPos), text.length));
  if (isSurrogateSplit(text, clamped)) {
    return clamped + 1 <= text.length ? clamped + 1 : clamped - 1;
  }
  return clamped;
}

function deriveExportGroupId(seg: Segment): string {
  const m = seg.meta;
  if (m?.exportGroupId) return m.exportGroupId;
  if (m?.paragraphIndex !== undefined) return `docx-p-${m.paragraphIndex}`;
  if (m?.startTime !== undefined || m?.srtIndex !== undefined) {
    return `srt-cue-${m.srtIndex ?? seg.id}`;
  }
  if (Array.isArray(m?.jsonPath) && m.jsonPath.length > 0) {
    return `json-jp-${JSON.stringify(m.jsonPath)}`;
  }
  if (m?.keyPath) return `json-kp-${m.keyPath}`;
  if (m?.xliffOrderIndex !== undefined) return `xliff-ord-${m.xliffOrderIndex}`;
  if (m?.unitId) return `xliff-unit-${m.unitId}`;
  if (m?.poMsgId !== undefined) {
    return `po-${m.poContext ?? ''}:${m.poMsgId}`;
  }
  return `grp-${seg.id}`;
}

function jsonPathsEqual(
  a?: Array<string | number>,
  b?: Array<string | number>
): boolean {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function resolveMergeContext(ctx?: CanMergeContext): {
  format?: StructuralFormat;
  nextVisibleSegmentId?: string | null;
} {
  if (!ctx) return {};
  if (typeof ctx === 'string') return { format: ctx };
  if ('fileName' in ctx && 'format' in ctx) {
    return { format: ctx.format };
  }
  return {
    format: ctx.format ?? ctx.importedFile?.format,
    nextVisibleSegmentId: ctx.nextVisibleSegmentId,
  };
}

function inferFormatFromSegments(
  segA: Segment,
  segB: Segment,
  explicitFormat?: StructuralFormat
): StructuralFormat {
  if (explicitFormat) return explicitFormat;
  const ma = segA.meta;
  const mb = segB.meta;
  if (
    ma?.keyPath !== undefined ||
    mb?.keyPath !== undefined ||
    (Array.isArray(ma?.jsonPath) && ma.jsonPath.length > 0) ||
    (Array.isArray(mb?.jsonPath) && mb.jsonPath.length > 0)
  ) {
    return 'json';
  }
  if (
    ma?.unitId !== undefined ||
    mb?.unitId !== undefined ||
    ma?.xliffOrderIndex !== undefined ||
    mb?.xliffOrderIndex !== undefined
  ) {
    return 'xliff';
  }
  if (ma?.poMsgId !== undefined || mb?.poMsgId !== undefined) {
    return 'po';
  }
  if (
    ma?.startTime !== undefined ||
    mb?.startTime !== undefined ||
    ma?.srtIndex !== undefined ||
    mb?.srtIndex !== undefined
  ) {
    return 'srt';
  }
  if (ma?.paragraphIndex !== undefined || mb?.paragraphIndex !== undefined) {
    return 'docx';
  }
  return 'txt';
}

/**
 * Returns true if two segments originate from the exact same structural unit
 * (e.g., two parts previously split from the same JSON key, XLIFF unit, DOCX paragraph, SRT cue, or PO entry).
 */
export function areSameStructuralOrigin(
  segA: Segment,
  segB: Segment
): boolean {
  const ma = segA.meta;
  const mb = segB.meta;
  if (!ma || !mb) return false;

  if (ma.exportGroupId && ma.exportGroupId === mb.exportGroupId) {
    return true;
  }
  if (
    ma.paragraphIndex !== undefined &&
    ma.paragraphIndex === mb.paragraphIndex
  ) {
    return true;
  }
  if (jsonPathsEqual(ma.jsonPath, mb.jsonPath)) {
    return true;
  }
  if (ma.keyPath && ma.keyPath === mb.keyPath) {
    return true;
  }
  if (
    ma.xliffOrderIndex !== undefined &&
    ma.xliffOrderIndex === mb.xliffOrderIndex
  ) {
    return true;
  }
  if (ma.unitId && ma.unitId === mb.unitId) {
    return true;
  }
  if (
    ma.poMsgId !== undefined &&
    ma.poMsgId === mb.poMsgId &&
    (ma.poContext ?? '') === (mb.poContext ?? '')
  ) {
    return true;
  }
  return false;
}

/**
 * Detailed eligibility check for splitting a segment (includes human-readable Turkish reason).
 */
export function getSplitSegmentCheck(
  segment: Segment | null | undefined
): SplitCheckResult {
  if (!segment) {
    return {
      allowed: false,
      canSplit: false,
      reason: 'Bölünecek segment bulunamadı.',
    };
  }
  if (segment.locked) {
    return {
      allowed: false,
      canSplit: false,
      reason: `Segment #${segment.index} kilitli olduğu için bölünemez. Önce kilidi açın (Ctrl+L).`,
    };
  }
  const codePointLen = Array.from(segment.source.trim()).length;
  if (codePointLen < 2) {
    return {
      allowed: false,
      canSplit: false,
      reason:
        'Kaynak metin bölünebilmek için boşluklar hariç en az 2 karakter içermelidir.',
    };
  }
  return { allowed: true, canSplit: true };
}

/**
 * Returns true when a segment is unlocked and its trimmed source text is long enough to split (>= 2 chars).
 */
export function canSplitSegment(segment: Segment | null | undefined): boolean {
  return getSplitSegmentCheck(segment).canSplit;
}

/**
 * Computes a smart default cursor position for splitting a text:
 * 1. First valid sentence boundary (`. `, `? `, `! `) or line break (`\n`)
 * 2. Closest word boundary (`\s+`) to the midpoint of the string
 * 3. Midpoint character boundary fallback
 */
export function findSmartSplitPosition(text: string): number {
  if (!text || text.length < 2) return 0;

  const producesTwoParts = (pos: number): boolean => {
    const safe = clampSafeSplitOffset(text, pos);
    return (
      text.slice(0, safe).trim().length > 0 &&
      text.slice(safe).trim().length > 0
    );
  };

  // 1. Sentence-ending punctuation followed by whitespace, or explicit line break (\n)
  const boundaryRe = /([.?!…]+["'”’)\]]*)(?=[ \t]+\S)|(\r?\n)/g;
  let fallbackAbbrevPos: number | null = null;

  for (const m of text.matchAll(boundaryRe)) {
    const start = m.index ?? 0;
    if (m[2] !== undefined) {
      // Line break (\n): position right at the newline
      if (producesTwoParts(start)) {
        return clampSafeSplitOffset(text, start);
      }
      continue;
    }

    const punctSpan = m[1];
    const candidatePos = start + punctSpan.length;
    if (!producesTwoParts(candidatePos)) continue;

    // Avoid false positive on abbreviations like "Dr. Smith" if a real sentence break follows
    if (punctSpan === '.') {
      const before = text.slice(0, start);
      const tokenMatch = before.match(/([A-Za-zÇĞİÖŞÜçğıöşü0-9.]+)$/);
      const token = (tokenMatch?.[1] ?? '').toLocaleLowerCase('tr-TR');
      if (
        token.length === 1 ||
        COMMON_ABBREVIATIONS.has(token) ||
        (/^\d+$/.test(token) &&
          /^[a-zçğıöşü]/.test(text.slice(candidatePos).trimStart()))
      ) {
        if (fallbackAbbrevPos === null) {
          fallbackAbbrevPos = candidatePos;
        }
        continue;
      }
    }

    return clampSafeSplitOffset(text, candidatePos);
  }

  if (fallbackAbbrevPos !== null) {
    return clampSafeSplitOffset(text, fallbackAbbrevPos);
  }

  // 2. Word boundary closest to the middle of the text
  const mid = text.length / 2;
  let bestWordPos: number | null = null;
  let bestDist = Number.POSITIVE_INFINITY;

  for (const m of text.matchAll(/\s+/g)) {
    const pos = m.index ?? 0;
    if (!producesTwoParts(pos)) continue;
    const dist = Math.abs(pos - mid);
    if (dist < bestDist) {
      bestDist = dist;
      bestWordPos = pos;
    }
  }

  if (bestWordPos !== null) {
    return clampSafeSplitOffset(text, bestWordPos);
  }

  // 3. Single continuous token fallback (no spaces)
  const midPos = clampSafeSplitOffset(text, Math.floor(text.length / 2));
  if (producesTwoParts(midPos)) return midPos;

  for (let i = 1; i < text.length; i++) {
    const safe = clampSafeSplitOffset(text, i);
    if (producesTwoParts(safe)) return safe;
  }

  return 0;
}

/**
 * Non-throwing preview helper used by `SplitSegmentModal` to render live Part 1 / Part 2 previews.
 */
export function previewSplitSegment(
  segment: Segment,
  sourceSplitPos: number,
  targetSplitPos?: number
): SplitPreviewResult {
  const baseCheck = getSplitSegmentCheck(segment);
  if (!baseCheck.allowed) {
    return {
      valid: false,
      reason: baseCheck.reason,
      sourcePart1: segment.source,
      sourcePart2: '',
      targetPart1: segment.target,
      targetPart2: '',
    };
  }

  const safeSrcPos = clampSafeSplitOffset(segment.source, sourceSplitPos);
  const sourcePart1 = segment.source.slice(0, safeSrcPos).trim();
  const sourcePart2 = segment.source.slice(safeSrcPos).trim();

  let targetPart1 = segment.target;
  let targetPart2 = '';
  if (targetSplitPos !== undefined) {
    const safeTgtPos = clampSafeSplitOffset(segment.target, targetSplitPos);
    targetPart1 = segment.target.slice(0, safeTgtPos).trim();
    targetPart2 = segment.target.slice(safeTgtPos).trim();
  }

  if (!sourcePart1 || !sourcePart2) {
    return {
      valid: false,
      reason:
        'Bölme noktası kaynak metnin başında veya sonunda olamaz (boş parça oluşturulamaz).',
      sourcePart1,
      sourcePart2,
      targetPart1,
      targetPart2,
    };
  }

  return {
    valid: true,
    sourcePart1,
    sourcePart2,
    targetPart1,
    targetPart2,
  };
}

/**
 * Checks whether `segments[index]` and `segments[index + 1]` can be safely merged,
 * enforcing bounds, lock protection, filter/search consecutiveness, and structural format boundaries.
 */
export function canMergeWithNext(
  segments: Segment[],
  index: number,
  fileMeta?: CanMergeContext
): MergeCheckResult {
  if (!Array.isArray(segments) || !Number.isInteger(index) || index < 0) {
    return {
      allowed: false,
      canMerge: false,
      reason: 'Geçersiz segment dizini.',
    };
  }

  if (index >= segments.length - 1) {
    return {
      allowed: false,
      canMerge: false,
      reason:
        'Son segment kendisinden sonra gelen bir segment olmadığı için birleştirilemez.',
    };
  }

  const segA = segments[index];
  const segB = segments[index + 1];

  // Filter / Non-consecutive protection:
  // 1) If a filtered array slice is passed directly, display indices will have a gap (e.g. #1 followed by #3)
  if (segB.index !== segA.index + 1) {
    return {
      allowed: false,
      canMerge: false,
      reason: `Filtre veya arama aktifken gerçek dizide ardışık olmayan segmentler (#${segA.index} ve #${segB.index}) birleştirilemez.`,
    };
  }

  // 2) If full segments array is passed along with the UI's nextVisibleSegmentId, block when the real neighbor is hidden
  const { format: explicitFormat, nextVisibleSegmentId } =
    resolveMergeContext(fileMeta);
  if (
    nextVisibleSegmentId !== undefined &&
    nextVisibleSegmentId !== segB.id
  ) {
    return {
      allowed: false,
      canMerge: false,
      reason: `Aktif filtre görünümünde sonraki ardışık segment (#${segB.index}) gizli olduğu için birleştirme yapılamaz. Birleştirmek için "Tümü" filtresine geçin.`,
    };
  }

  // Lock protection
  if (segA.locked && segB.locked) {
    return {
      allowed: false,
      canMerge: false,
      reason: `Segment #${segA.index} ve #${segB.index} kilitli olduğu için birleştirilemez.`,
    };
  }
  if (segA.locked) {
    return {
      allowed: false,
      canMerge: false,
      reason: `Segment #${segA.index} kilitli olduğu için birleştirilemez. Önce kilidi açın (Ctrl+L).`,
    };
  }
  if (segB.locked) {
    return {
      allowed: false,
      canMerge: false,
      reason: `Sonraki segment (#${segB.index}) kilitli olduğu için birleştirilemez. Önce kilidi açın.`,
    };
  }

  // Sub-segments previously split from the SAME structural unit can always be merged back
  if (areSameStructuralOrigin(segA, segB)) {
    return { allowed: true, canMerge: true };
  }

  const effectiveFormat = inferFormatFromSegments(segA, segB, explicitFormat);

  if (effectiveFormat === 'json') {
    const keyA = segA.meta?.keyPath ?? JSON.stringify(segA.meta?.jsonPath ?? '?');
    const keyB = segB.meta?.keyPath ?? JSON.stringify(segB.meta?.jsonPath ?? '?');
    return {
      allowed: false,
      canMerge: false,
      reason: `Farklı JSON anahtarlarına ("${keyA}" ve "${keyB}") ait segmentler anahtar bütünlüğünü bozmamak için birleştirilemez.`,
    };
  }

  if (effectiveFormat === 'xliff') {
    const unitA =
      segA.meta?.unitId ?? String(segA.meta?.xliffOrderIndex ?? '?');
    const unitB =
      segB.meta?.unitId ?? String(segB.meta?.xliffOrderIndex ?? '?');
    return {
      allowed: false,
      canMerge: false,
      reason: `Farklı XLIFF çeviri birimlerine ("${unitA}" ve "${unitB}") ait segmentler XML birim bütünlüğünü korumak için birleştirilemez.`,
    };
  }

  if (effectiveFormat === 'po') {
    return {
      allowed: false,
      canMerge: false,
      reason:
        'Farklı PO çeviri birimlerine (msgid) ait segmentler anahtar bütünlüğünü korumak için birleştirilemez.',
    };
  }

  // Plain text ('txt'), SubRip ('.srt'), and Word ('.docx') support consecutive merging
  return { allowed: true, canMerge: true };
}

function generateUniqueSplitId(segments: Segment[], baseId: string): string {
  const existing = new Set(segments.map((s) => s.id));
  const cleanBase = baseId.replace(/-s\d+$/, '');
  let counter = 1;
  while (existing.has(`${cleanBase}-s${counter}`)) {
    counter++;
  }
  return `${cleanBase}-s${counter}`;
}

/**
 * Splits `segments[index]` at `sourceSplitPos` (and optionally `targetSplitPos`),
 * returning a new re-indexed `Segment[]` array while preserving object references
 * for all preceding untouched segments.
 */
export function splitSegmentAt(
  segments: Segment[],
  index: number,
  sourceSplitPos: number,
  targetSplitPos?: number
): Segment[] {
  if (!Array.isArray(segments) || !Number.isInteger(index) || index < 0 || index >= segments.length) {
    throw new Error('Geçersiz segment dizini.');
  }

  const seg = segments[index];
  const eligibility = getSplitSegmentCheck(seg);
  if (!eligibility.allowed) {
    throw new Error(eligibility.reason ?? 'Bu segment bölünemez.');
  }

  const safeSrcPos = clampSafeSplitOffset(seg.source, sourceSplitPos);
  const rawLeft = seg.source.slice(0, safeSrcPos);
  const rawRight = seg.source.slice(safeSrcPos);
  const source1 = rawLeft.trim();
  const source2 = rawRight.trim();

  if (!source1 || !source2) {
    throw new Error(
      'Bölme işlemi boş kaynak parça oluşturamaz. Lütfen metin içinde geçerli bir bölme noktası seçin.'
    );
  }

  // Detect whether the split boundary spanned a line break (\n) or horizontal space
  const leftContentEnd = rawLeft.trimEnd().length;
  const rightLeadingWsLen = rawRight.length - rawRight.trimStart().length;
  const removedGap = seg.source.slice(
    leftContentEnd,
    safeSrcPos + rightLeadingWsLen
  );
  const joinSep: ' ' | '\n' = /\r?\n/.test(removedGap) ? '\n' : ' ';

  let target1 = seg.target;
  let target2 = '';
  if (targetSplitPos !== undefined) {
    const safeTgtPos = clampSafeSplitOffset(seg.target, targetSplitPos);
    target1 = seg.target.slice(0, safeTgtPos).trim();
    target2 = seg.target.slice(safeTgtPos).trim();
  }

  let part1Meta: SegmentMeta | undefined;
  let part2Meta: SegmentMeta | undefined;

  if (seg.meta) {
    const groupId = deriveExportGroupId(seg);
    part1Meta = {
      ...seg.meta,
      exportGroupId: groupId,
    };
    const { consumedParagraphIndices: _omitConsumed, ...restMeta } = seg.meta;
    part2Meta = {
      ...restMeta,
      exportGroupId: groupId,
      joinWithPrev: joinSep,
    };
  } else if (joinSep === '\n') {
    part2Meta = { joinWithPrev: '\n' };
  }

  const part1: Segment = {
    id: seg.id,
    index: index + 1,
    lineGroup: seg.lineGroup,
    source: source1,
    target: target1,
    ...(part1Meta ? { meta: part1Meta } : {}),
    ...(seg.comment ? { comment: seg.comment } : {}),
  };

  const part2: Segment = {
    id: generateUniqueSplitId(segments, seg.id),
    index: index + 2,
    lineGroup: seg.lineGroup,
    source: source2,
    target: target2,
    ...(part2Meta ? { meta: part2Meta } : {}),
  };

  const next: Segment[] = new Array(segments.length + 1);
  // Preserve exact references for all segments before `index` (O(1) for React.memo)
  for (let i = 0; i < index; i++) {
    next[i] = segments[i];
  }
  next[index] = part1;
  next[index + 1] = part2;
  for (let i = index + 1; i < segments.length; i++) {
    const s = segments[i];
    next[i + 1] = { ...s, index: i + 2 };
  }

  return next;
}

function smartJoinTexts(
  textA: string,
  textB: string,
  preferredSep: ' ' | '\n' = ' '
): string {
  const hasA = textA.trim().length > 0;
  const hasB = textB.trim().length > 0;
  if (!hasA && !hasB) return '';
  if (!hasA) return textB.trim();
  if (!hasB) return textA.trim();

  if (
    preferredSep === '\n' ||
    /\r?\n[ \t]*$/.test(textA) ||
    /^[ \t]*\r?\n/.test(textB)
  ) {
    return `${textA.trimEnd()}\n${textB.trimStart()}`;
  }
  return `${textA.trimEnd()} ${textB.trimStart()}`;
}

function renumberCollidingDocxTags(
  tagsA: Record<string, string> | undefined,
  tagsB: Record<string, string> | undefined,
  sourceB: string,
  targetB: string
): {
  mergedTags: Record<string, string> | undefined;
  sourceB: string;
  targetB: string;
} {
  if (!tagsA && !tagsB) {
    return { mergedTags: undefined, sourceB, targetB };
  }
  if (!tagsB) {
    return { mergedTags: { ...tagsA }, sourceB, targetB };
  }
  if (!tagsA) {
    return { mergedTags: { ...tagsB }, sourceB, targetB };
  }

  const mergedTags: Record<string, string> = { ...tagsA };
  const remap = new Map<string, string>();
  let nextNumericId =
    Math.max(
      0,
      ...Object.keys(tagsA)
        .concat(Object.keys(tagsB))
        .map((k) => Number(k))
        .filter(Number.isFinite)
    ) + 1;

  for (const [id, rPrXml] of Object.entries(tagsB)) {
    if (mergedTags[id] === undefined) {
      mergedTags[id] = rPrXml;
    } else if (mergedTags[id] !== rPrXml) {
      const freshId = String(nextNumericId++);
      mergedTags[freshId] = rPrXml;
      remap.set(id, freshId);
    }
  }

  if (remap.size === 0) {
    return { mergedTags, sourceB, targetB };
  }

  const rewriteTags = (text: string) =>
    text.replace(/\[(\/?)(\d+)\]/g, (full, slash: string, num: string) => {
      const mapped = remap.get(num);
      return mapped ? `[${slash}${mapped}]` : full;
    });

  return {
    mergedTags,
    sourceB: rewriteTags(sourceB),
    targetB: rewriteTags(targetB),
  };
}

function cleanEmptyMeta(meta: SegmentMeta | undefined): SegmentMeta | undefined {
  if (!meta) return undefined;
  const hasDefinedValue = Object.values(meta).some((v) => v !== undefined);
  return hasDefinedValue ? meta : undefined;
}

/**
 * Merges `segments[index]` and `segments[index + 1]` into a single segment,
 * combining sources, targets, comments, and round-trip metadata (including SRT timecodes
 * and DOCX consumed paragraph tracking).
 */
export function mergeSegments(
  segments: Segment[],
  index: number,
  fileMeta?: CanMergeContext
): Segment[] {
  const check = canMergeWithNext(segments, index, fileMeta);
  if (!check.allowed) {
    throw new Error(check.reason ?? 'Bu iki segment birleştirilemez.');
  }

  const segA = segments[index];
  const segB = segments[index + 1];
  const preferredSep: ' ' | '\n' = segB.meta?.joinWithPrev ?? ' ';

  const {
    mergedTags,
    sourceB: adjustedSourceB,
    targetB: adjustedTargetB,
  } = renumberCollidingDocxTags(
    segA.meta?.docxTags,
    segB.meta?.docxTags,
    segB.source,
    segB.target
  );

  const mergedSource = smartJoinTexts(segA.source, adjustedSourceB, preferredSep);
  const mergedTarget = smartJoinTexts(segA.target, adjustedTargetB, preferredSep);

  const commentParts = [segA.comment?.trim(), segB.comment?.trim()].filter(
    (c): c is string => Boolean(c && c.length > 0)
  );
  const mergedComment =
    commentParts.length > 0 ? commentParts.join('\n') : undefined;

  let mergedMeta: SegmentMeta | undefined;
  let unifySrtGroup:
    | {
        oldGroupIds: Set<string>;
        newGroupId: string;
        startTime?: string;
        endTime?: string;
        durationSec?: number;
      }
    | undefined;
  let unifyDocxParagraph:
    | {
        fromParagraphIndex: number;
        toParagraphIndex: number;
        toGroupId: string;
      }
    | undefined;

  if (segA.meta || segB.meta) {
    const baseMeta: SegmentMeta = {
      ...(segB.meta ?? {}),
      ...(segA.meta ?? {}),
    };
    // Preserve segA's joinWithPrev (its link to index-1), never segB's consumed joinWithPrev
    if (segA.meta?.joinWithPrev) {
      baseMeta.joinWithPrev = segA.meta.joinWithPrev;
    } else {
      delete baseMeta.joinWithPrev;
    }

    if (mergedTags && Object.keys(mergedTags).length > 0) {
      baseMeta.docxTags = mergedTags;
    } else {
      delete baseMeta.docxTags;
    }

    // DOCX paragraph merge handling
    if (segA.meta?.paragraphIndex !== undefined) {
      const targetPIdx = segA.meta.paragraphIndex;
      baseMeta.paragraphIndex = targetPIdx;
      const consumed = new Set<number>(segA.meta.consumedParagraphIndices ?? []);
      if (
        segB.meta?.paragraphIndex !== undefined &&
        segB.meta.paragraphIndex !== targetPIdx
      ) {
        consumed.add(segB.meta.paragraphIndex);
        unifyDocxParagraph = {
          fromParagraphIndex: segB.meta.paragraphIndex,
          toParagraphIndex: targetPIdx,
          toGroupId: deriveExportGroupId(segA),
        };
      }
      for (const c of segB.meta?.consumedParagraphIndices ?? []) {
        if (c !== targetPIdx) consumed.add(c);
      }
      if (consumed.size > 0) {
        baseMeta.consumedParagraphIndices = Array.from(consumed).sort(
          (a, b) => a - b
        );
      } else {
        delete baseMeta.consumedParagraphIndices;
      }
    }

    // SRT cue merge handling (start1 --> end2 + updated durationSec)
    if (
      segA.meta?.startTime !== undefined ||
      segB.meta?.endTime !== undefined
    ) {
      const startTime = segA.meta?.startTime ?? segB.meta?.startTime;
      const endTime = segB.meta?.endTime ?? segA.meta?.endTime;
      const computedDuration = computeSrtDurationSec(startTime, endTime);
      const fallbackDuration =
        segA.meta?.durationSec !== undefined &&
        segB.meta?.durationSec !== undefined &&
        !areSameStructuralOrigin(segA, segB)
          ? Number((segA.meta.durationSec + segB.meta.durationSec).toFixed(2))
          : segA.meta?.durationSec ?? segB.meta?.durationSec;

      baseMeta.startTime = startTime;
      baseMeta.endTime = endTime;
      baseMeta.durationSec = computedDuration ?? fallbackDuration;

      if (!areSameStructuralOrigin(segA, segB)) {
        const oldGroupIds = new Set<string>();
        if (segA.meta?.exportGroupId) oldGroupIds.add(segA.meta.exportGroupId);
        if (segB.meta?.exportGroupId) oldGroupIds.add(segB.meta.exportGroupId);
        if (oldGroupIds.size > 0) {
          const unifiedGroupId = deriveExportGroupId(segA);
          baseMeta.exportGroupId = unifiedGroupId;
          unifySrtGroup = {
            oldGroupIds,
            newGroupId: unifiedGroupId,
            startTime,
            endTime,
            durationSec: baseMeta.durationSec,
          };
        }
      }
    }

    mergedMeta = cleanEmptyMeta(baseMeta);
  }

  // Compact lineGroup if segB was the sole segment on a later lineGroup
  const lineShift =
    segB.lineGroup > segA.lineGroup &&
    !segments.some(
      (s, idx) => idx > index + 1 && s.lineGroup === segB.lineGroup
    )
      ? segB.lineGroup - segA.lineGroup
      : 0;

  const mergedSegment: Segment = {
    id: segA.id,
    index: index + 1,
    lineGroup: segA.lineGroup,
    source: mergedSource,
    target: mergedTarget,
    ...(mergedMeta ? { meta: mergedMeta } : {}),
    ...(mergedComment ? { comment: mergedComment } : {}),
  };

  const next: Segment[] = new Array(segments.length - 1);

  for (let i = 0; i < index; i++) {
    const s = segments[i];
    if (
      unifySrtGroup &&
      s.meta?.exportGroupId &&
      unifySrtGroup.oldGroupIds.has(s.meta.exportGroupId)
    ) {
      next[i] = {
        ...s,
        meta: {
          ...s.meta,
          exportGroupId: unifySrtGroup.newGroupId,
          startTime: unifySrtGroup.startTime,
          endTime: unifySrtGroup.endTime,
          durationSec: unifySrtGroup.durationSec,
        },
      };
    } else {
      next[i] = s;
    }
  }

  next[index] = mergedSegment;

  for (let i = index + 2; i < segments.length; i++) {
    const s = segments[i];
    let updatedMeta = s.meta;
    if (
      unifySrtGroup &&
      s.meta?.exportGroupId &&
      unifySrtGroup.oldGroupIds.has(s.meta.exportGroupId)
    ) {
      updatedMeta = {
        ...s.meta,
        exportGroupId: unifySrtGroup.newGroupId,
        startTime: unifySrtGroup.startTime,
        endTime: unifySrtGroup.endTime,
        durationSec: unifySrtGroup.durationSec,
      };
    } else if (
      unifyDocxParagraph &&
      s.meta?.paragraphIndex === unifyDocxParagraph.fromParagraphIndex
    ) {
      updatedMeta = {
        ...s.meta,
        paragraphIndex: unifyDocxParagraph.toParagraphIndex,
        exportGroupId: unifyDocxParagraph.toGroupId,
      };
    }

    const nextLineGroup =
      lineShift > 0 && s.lineGroup >= segB.lineGroup
        ? s.lineGroup - lineShift
        : s.lineGroup;

    next[i - 1] = {
      ...s,
      index: i,
      lineGroup: nextLineGroup,
      ...(updatedMeta ? { meta: updatedMeta } : {}),
    };
  }

  return next;
}

/**
 * Applies a split or merge segment list transition onto a `Project`,
 * resetting affected segments to `draft` (unconfirmed, non-AI-draft) and syncing
 * both structured and plain-text project fields for SQLite persistence.
 */
export function commitSplitOrMergeToProject(
  project: Project,
  nextSegments: Segment[],
  draftSegmentIds: string[],
  removedSegmentIds: string[] = []
): Project {
  const nextConfirmed = { ...project.confirmedSegmentIds };
  const nextAiMap = { ...(project.aiTranslatedSegmentIds ?? {}) };

  for (const id of draftSegmentIds) {
    delete nextConfirmed[id];
    delete nextAiMap[id];
  }
  for (const id of removedSegmentIds) {
    delete nextConfirmed[id];
    delete nextAiMap[id];
  }

  if (project.importedFile) {
    return {
      ...project,
      structuredSegments: nextSegments,
      sourceText: nextSegments.map((s) => s.source).join('\n'),
      targetText: nextSegments.map((s) => s.target).join('\n'),
      confirmedSegmentIds: nextConfirmed,
      aiTranslatedSegmentIds: nextAiMap,
    };
  }

  // Plain-text projects promote to `structuredSegments` so custom split/merge boundaries
  // and untouched segment IDs persist losslessly across reloads & SQLite saves.
  const nextLocks: Record<string, boolean> = {};
  const nextComments: Record<string, string> = {};
  for (const seg of nextSegments) {
    if (seg.locked) nextLocks[seg.id] = true;
    if (seg.comment && seg.comment.trim()) nextComments[seg.id] = seg.comment;
  }

  return {
    ...project,
    structuredSegments: nextSegments,
    sourceText: reconstructSourceText(nextSegments),
    targetText: reconstructTargetText(nextSegments),
    confirmedSegmentIds: nextConfirmed,
    aiTranslatedSegmentIds: nextAiMap,
    lockedSegmentIds: nextLocks,
    segmentComments: nextComments,
  };
}
