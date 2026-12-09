import type { GlossaryInvalidLine, GlossaryParseResult, GlossaryTerm } from '../types/qa';

export function parseGlossaryText(rawText: string): GlossaryParseResult {
  const lines = rawText.split(/\r?\n/);
  const terms: GlossaryTerm[] = [];
  const invalidLines: GlossaryInvalidLine[] = [];

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) {
      return;
    }

    const eqIndex = trimmed.indexOf('=');
    if (eqIndex === -1) {
      invalidLines.push({ lineNumber: idx + 1, text: trimmed });
      return;
    }

    const source = trimmed.slice(0, eqIndex).trim();
    const target = trimmed.slice(eqIndex + 1).trim();

    if (!source || !target) {
      invalidLines.push({ lineNumber: idx + 1, text: trimmed });
      return;
    }

    terms.push({
      id: `term-${idx + 1}`,
      source,
      target,
      lineNumber: idx + 1,
    });
  });

  return { terms, invalidLines };
}
