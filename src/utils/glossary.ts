import type {
  GlossaryInvalidLine,
  GlossaryParseResult,
  GlossaryTerm,
  Project,
} from '../types/qa';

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
      domain: 'Genel',
      forbidden: false,
      lineNumber: idx + 1,
    });
  });

  return { terms, invalidLines };
}

export function serializeGlossaryToText(terms: GlossaryTerm[]): string {
  return terms
    .filter((t) => !t.forbidden && t.source.trim() && t.target.trim())
    .map((t) => `${t.source} = ${t.target}`)
    .join('\n');
}

/**
 * Resolves a project's active termbase with full backwards compatibility
 * for older projects that only stored plain `glossaryText`.
 */
export function resolveProjectGlossary(project: Project): GlossaryTerm[] {
  if (Array.isArray(project.glossaryEntries)) {
    return project.glossaryEntries;
  }
  return parseGlossaryText(project.glossaryText).terms;
}
