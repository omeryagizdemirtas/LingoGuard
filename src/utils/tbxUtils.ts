import { TERM_DOMAINS, type GlossaryTerm, type TermDomain } from '../types/qa';

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function triggerDownload(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function normalizeDomain(raw: string | undefined): TermDomain {
  if (!raw) return 'Genel';
  const lowered = raw.trim().toLocaleLowerCase('tr-TR');
  const found = TERM_DOMAINS.find(
    (d) => d.toLocaleLowerCase('tr-TR') === lowered
  );
  return found ?? 'Genel';
}

/* ==========================================================================
   CSV Termbase Import / Export
   ========================================================================== */

function parseCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function parseGlossaryCsv(rawCsv: string): GlossaryTerm[] {
  const cleaned = rawCsv.replace(/^\uFEFF/, '');
  const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];

  // Auto-detect comma vs semicolon delimiter
  const firstLine = lines[0];
  const delimiter =
    (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0)
      ? ';'
      : ',';

  const parsedRows = lines.map((line) => parseCsvLine(line, delimiter));

  // Skip header row if it looks like column titles
  const headerProbe = (parsedRows[0]?.[0] ?? '').toLocaleLowerCase('tr-TR');
  const startIdx =
    headerProbe.includes('kaynak') ||
    headerProbe.includes('source') ||
    headerProbe === 'term'
      ? 1
      : 0;

  const terms: GlossaryTerm[] = [];
  for (let i = startIdx; i < parsedRows.length; i++) {
    const row = parsedRows[i];
    const source = (row[0] ?? '').trim();
    const target = (row[1] ?? '').trim();
    if (!target || (!source && !row[4])) continue;

    const domain = normalizeDomain(row[2]);
    const note = (row[3] ?? '').trim() || undefined;
    const forbiddenFlag = (row[4] ?? '').trim().toLocaleLowerCase('tr-TR');
    const forbidden = ['true', '1', 'evet', 'yasaklı', 'yasakli', 'forbidden', 'yes'].includes(
      forbiddenFlag
    );

    terms.push({
      id: `csv-${Date.now()}-${i}`,
      source,
      target,
      domain,
      note,
      forbidden,
    });
  }

  return terms;
}

export function exportGlossaryAsCsv(
  projectName: string,
  terms: GlossaryTerm[]
): void {
  const esc = (v: string) => `"${v.replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
  const headers = ['Kaynak Terim', 'Hedef Terim', 'Alan', 'Kullanım Notu', 'Yasaklı'];
  const rows = terms.map((t) =>
    [
      t.source,
      t.target,
      t.domain,
      t.note ?? '',
      t.forbidden ? 'Evet' : 'Hayır',
    ]
      .map(esc)
      .join(',')
  );

  const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows].join('\r\n');
  const safeName = projectName.trim().replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase() || 'terimce';
  triggerDownload(`${safeName}-terimce.csv`, csv, 'text/csv;charset=utf-8');
}

/* ==========================================================================
   TBX (TermBase eXchange XML) Import / Export
   ========================================================================== */

export function buildTbxXml(
  terms: GlossaryTerm[],
  sourceLangIso = 'en-US',
  targetLangIso = 'tr-TR'
): string {
  const entriesXml = terms.map((term, idx) => {
    const domainBlock = `\n        <descrip type="subjectField">${escapeXml(
      term.domain
    )}</descrip>`;
    const noteBlock = term.note
      ? `\n        <note>${escapeXml(term.note)}</note>`
      : '';
    const forbiddenBlock = term.forbidden
      ? `\n            <termNote type="administrativeStatus">forbiddenTerm-admn-sts</termNote>`
      : '';

    return `      <termEntry id="te-${idx + 1}">${domainBlock}${noteBlock}
        <langSet xml:lang="${escapeXml(sourceLangIso)}">
          <tig>
            <term>${escapeXml(term.source)}</term>
          </tig>
        </langSet>
        <langSet xml:lang="${escapeXml(targetLangIso)}">
          <tig>
            <term>${escapeXml(term.target)}</term>${forbiddenBlock}
          </tig>
        </langSet>
      </termEntry>`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<martif type="TBX" xml:lang="${escapeXml(sourceLangIso)}">
  <martifHeader>
    <fileDesc>
      <titleStmt>
        <title>LingoGuard Termbase Export</title>
      </titleStmt>
      <sourceDesc>
        <p>Exported from LingoGuard v0.5.0</p>
      </sourceDesc>
    </fileDesc>
  </martifHeader>
  <text>
    <body>
${entriesXml.join('\n')}
    </body>
  </text>
</martif>
`;
}

export function exportGlossaryAsTbx(
  projectName: string,
  terms: GlossaryTerm[],
  sourceLangIso = 'en-US',
  targetLangIso = 'tr-TR'
): void {
  const xml = buildTbxXml(terms, sourceLangIso, targetLangIso);
  const safeName = projectName.trim().replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase() || 'terimce';
  triggerDownload(`${safeName}-terimce.tbx`, xml, 'application/xml;charset=utf-8');
}

export function parseGlossaryTbx(
  rawXml: string,
  sourceLangIso = 'en-US'
): GlossaryTerm[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawXml, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('Geçersiz TBX / XML dosyası: ayrıştırma hatası.');
  }

  const termEntries = Array.from(doc.querySelectorAll('termEntry, conceptEntry'));
  const srcPrefix = sourceLangIso.toLowerCase().split('-')[0];
  const terms: GlossaryTerm[] = [];

  termEntries.forEach((entry, idx) => {
    const langSets = Array.from(entry.querySelectorAll('langSet, langSec'));
    if (langSets.length < 2) return;

    let srcSet = langSets[0];
    let tgtSet = langSets[1];

    const matchedSrc = langSets.find((ls) => {
      const lang = (
        ls.getAttribute('xml:lang') ||
        ls.getAttribute('lang') ||
        ''
      ).toLowerCase();
      return lang === sourceLangIso.toLowerCase() || lang.startsWith(srcPrefix);
    });

    if (matchedSrc) {
      srcSet = matchedSrc;
      tgtSet = langSets.find((ls) => ls !== matchedSrc) ?? langSets[1];
    }

    const source = srcSet.querySelector('term')?.textContent?.trim() ?? '';
    const target = tgtSet.querySelector('term')?.textContent?.trim() ?? '';
    if (!target) return;

    const domainText = entry
      .querySelector('descrip[type="subjectField"]')
      ?.textContent?.trim();
    const noteText =
      entry.querySelector('note')?.textContent?.trim() || undefined;

    const adminStatus =
      tgtSet
        .querySelector('termNote[type="administrativeStatus"]')
        ?.textContent?.toLowerCase() ?? '';
    const forbidden =
      adminStatus.includes('forbidden') ||
      adminStatus.includes('notrecommended') ||
      adminStatus.includes('yasak');

    terms.push({
      id: `tbx-${Date.now()}-${idx}`,
      source,
      target,
      domain: normalizeDomain(domainText),
      note: noteText,
      forbidden,
    });
  });

  return terms;
}
