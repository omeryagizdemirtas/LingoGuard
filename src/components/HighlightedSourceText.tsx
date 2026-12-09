import { useMemo } from 'react';
import type { GlossaryTerm } from '../types/qa';
import { extractTags, type TagMatch } from '../utils/tagUtils';

interface HighlightedSourceTextProps {
  text: string;
  glossaryTerms: GlossaryTerm[];
  onInsertTerm: (targetTerm: string) => void;
  onInsertTag: (tag: string) => void;
}

type RenderPart =
  | { type: 'text'; content: string }
  | {
      type: 'term';
      content: string;
      term: GlossaryTerm;
      forbiddenAlternatives: string[];
    }
  | { type: 'tag'; content: string; kind: TagMatch['kind'] };

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getTagBadgeClasses(kind: TagMatch['kind']): string {
  switch (kind) {
    case 'docx':
      return 'border-cyan-500/50 bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/35';
    case 'html':
      return 'border-fuchsia-500/50 bg-fuchsia-500/20 text-fuchsia-200 hover:bg-fuchsia-500/35';
    case 'placeholder':
      return 'border-amber-500/50 bg-amber-500/20 text-amber-200 hover:bg-amber-500/35';
    case 'printf':
      return 'border-orange-500/50 bg-orange-500/20 text-orange-200 hover:bg-orange-500/35';
    case 'escape':
      return 'border-sky-500/50 bg-sky-500/20 text-sky-200 hover:bg-sky-500/35';
  }
}

function splitGlossaryTerms(
  plainText: string,
  glossaryTerms: GlossaryTerm[]
): RenderPart[] {
  if (!plainText || glossaryTerms.length === 0) {
    return plainText ? [{ type: 'text', content: plainText }] : [];
  }

  const withSource = glossaryTerms.filter((t) => t.source.trim().length > 0);
  if (withSource.length === 0) {
    return [{ type: 'text', content: plainText }];
  }

  // Group approved term + any forbidden alternatives sharing the same source term
  const approvedByKey = new Map<string, GlossaryTerm>();
  const forbiddenByKey = new Map<string, string[]>();
  const anyByKey = new Map<string, GlossaryTerm>();

  for (const term of withSource) {
    const key = term.source.trim().toLocaleLowerCase('tr-TR');
    if (term.forbidden) {
      const list = forbiddenByKey.get(key) ?? [];
      list.push(term.target);
      forbiddenByKey.set(key, list);
      if (!anyByKey.has(key)) anyByKey.set(key, term);
    } else {
      if (!approvedByKey.has(key)) approvedByKey.set(key, term);
      anyByKey.set(key, term);
    }
  }

  const uniqueSources = Array.from(anyByKey.values()).sort(
    (a, b) => b.source.length - a.source.length
  );

  const pattern = uniqueSources
    .map((t) => escapeRegex(t.source.trim()))
    .join('|');
  const regex = new RegExp(
    `(?<![\\p{L}\\p{N}])(${pattern})(?![\\p{L}\\p{N}])`,
    'giu'
  );

  const parts: RenderPart[] = [];
  let lastIndex = 0;

  for (const match of plainText.matchAll(regex)) {
    const matchIndex = match.index ?? 0;
    const matchedText = match[0];

    if (matchIndex > lastIndex) {
      parts.push({
        type: 'text',
        content: plainText.slice(lastIndex, matchIndex),
      });
    }

    const key = matchedText.toLocaleLowerCase('tr-TR');
    const chosenTerm = approvedByKey.get(key) ?? anyByKey.get(key);
    if (chosenTerm) {
      parts.push({
        type: 'term',
        content: matchedText,
        term: chosenTerm,
        forbiddenAlternatives: forbiddenByKey.get(key) ?? [],
      });
    } else {
      parts.push({ type: 'text', content: matchedText });
    }

    lastIndex = matchIndex + matchedText.length;
  }

  if (lastIndex < plainText.length) {
    parts.push({ type: 'text', content: plainText.slice(lastIndex) });
  }

  return parts;
}

export function HighlightedSourceText({
  text,
  glossaryTerms,
  onInsertTerm,
  onInsertTag,
}: HighlightedSourceTextProps) {
  const parts = useMemo<RenderPart[]>(() => {
    if (!text) return [];
    const tags = extractTags(text);
    if (tags.length === 0) {
      return splitGlossaryTerms(text, glossaryTerms);
    }

    const result: RenderPart[] = [];
    let cursor = 0;

    for (const t of tags) {
      if (t.start > cursor) {
        result.push(
          ...splitGlossaryTerms(text.slice(cursor, t.start), glossaryTerms)
        );
      }
      result.push({ type: 'tag', content: t.tag, kind: t.kind });
      cursor = t.end;
    }

    if (cursor < text.length) {
      result.push(...splitGlossaryTerms(text.slice(cursor), glossaryTerms));
    }

    return result;
  }, [text, glossaryTerms]);

  return (
    <span className="whitespace-pre-wrap">
      {parts.map((part, idx) => {
        if (part.type === 'tag') {
          return (
            <span key={idx} className="group/tag relative mx-0.5 inline-block">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  onInsertTag(part.content);
                }}
                title={`Etiket: ${part.content} (Hedef imlece eklemek için tıklayın)`}
                className={`inline-flex cursor-pointer items-center rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-none transition ${getTagBadgeClasses(
                  part.kind
                )}`}
              >
                {part.content}
              </button>

              <span className="pointer-events-none invisible absolute bottom-full left-1/2 z-30 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-lg border border-cyan-500/40 bg-[#111827] px-2 py-1 text-[10px] shadow-xl opacity-0 transition group-hover/tag:visible group-hover/tag:opacity-100">
                <span className="font-mono font-semibold text-cyan-300">
                  {part.content}
                </span>
                <span className="ml-1.5 text-slate-400">• etiket ekle</span>
              </span>
            </span>
          );
        }

        if (part.type === 'term') {
          const isOnlyForbidden = Boolean(part.term.forbidden);
          const targetTerm = part.term.target;
          const tooltipTitle = isOnlyForbidden
            ? `[${part.term.domain}] Yasaklı: ${targetTerm}${
                part.term.note ? ` — ${part.term.note}` : ''
              }`
            : `[${part.term.domain}] ${targetTerm}${
                part.term.note ? ` — ${part.term.note}` : ''
              }`;

          return (
            <span key={idx} className="group/term relative inline-block">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!isOnlyForbidden) {
                    onInsertTerm(targetTerm);
                  }
                }}
                title={tooltipTitle}
                className={`inline cursor-pointer rounded-sm border-b-2 px-1 py-0.5 font-medium transition ${
                  isOnlyForbidden
                    ? 'border-rose-400/90 bg-rose-500/20 text-rose-100 hover:bg-rose-500/35'
                    : 'border-violet-400/90 bg-violet-500/20 text-violet-100 hover:bg-violet-500/35 hover:text-white'
                }`}
              >
                {part.content}
              </button>

              {/* Rich MultiTerm Hover Tooltip (Domain + Target + Usage Note + Forbidden warning) */}
              <span className="pointer-events-none invisible absolute bottom-full left-1/2 z-40 mb-1.5 w-max max-w-[270px] -translate-x-1/2 rounded-xl border border-violet-500/40 bg-[#111827] p-2.5 text-left text-[11px] shadow-2xl opacity-0 transition group-hover/term:visible group-hover/term:opacity-100">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded border border-cyan-500/40 bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-300">
                    {part.term.domain}
                  </span>
                  {isOnlyForbidden ? (
                    <span className="font-semibold text-rose-300">
                      Yasaklı: {targetTerm}
                    </span>
                  ) : (
                    <span className="font-semibold text-emerald-300">
                      {targetTerm}
                    </span>
                  )}
                </span>

                {part.term.note && (
                  <span className="mt-1 block whitespace-normal text-[10px] leading-snug text-slate-300">
                    {part.term.note}
                  </span>
                )}

                {!isOnlyForbidden && part.forbiddenAlternatives.length > 0 && (
                  <span className="mt-1 block whitespace-normal text-[10px] text-rose-300">
                    Yasaklı: {part.forbiddenAlternatives.join(', ')}
                  </span>
                )}

                {!isOnlyForbidden && (
                  <span className="mt-1 block text-[10px] text-slate-400">
                    Hedefe eklemek için tıklayın
                  </span>
                )}
              </span>
            </span>
          );
        }

        return <span key={idx}>{part.content}</span>;
      })}
    </span>
  );
}
