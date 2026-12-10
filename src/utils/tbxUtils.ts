import {
  TERM_DOMAINS,
  type GlossaryTerm,
  type TermDomain,
} from '../types/qa';
import {
  saveExportedFile,
  slugifyFileName,
  type SaveFileResult,
} from './downloadUtils';

const XML_NS = 'http://www.w3.org/XML/1998/namespace';

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeDomain(raw: string | undefined): TermDomain {
  if (!raw) return 'Genel';
  const lowered = raw.trim().toLocaleLowerCase('tr-TR');
  const found = TERM_DOMAINS.find(
    (d) => d.toLocaleLowerCase('tr-TR') === lowered
  );
  return found ?? 'Genel';
}

function getElementsByLocalNames(
  root: Document | Element,
  localNames: string[]
): Element[] {
  const results: Element[] = [];
  for (const name of localNames) {
    const byNs = Array.from(root.getElementsByTagNameNS('*', name));
    if (byNs.length > 0) {
      results.push(...byNs);
    } else {
      results.push(...Array.from(root.getElementsByTagName(name)));
    }
  }
  return results;
}

function getXmlLang(el: Element): string {
  return (
    el.getAttribute('xml:lang') ||
    el.getAttributeNS(XML_NS, 'lang') ||
    el.getAttribute('lang') ||
    ''
  ).toLowerCase();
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
  if (cleaned.includes('\u0000')) {
    throw new Error(
      'Geçersiz CSV dosyası: İkili (binary) veri tespit edildi. Excel (.xlsx) dosyasını doğrudan yeniden adlandırmak yerine "CSV UTF-8" olarak kaydedin.'
    );
  }

  const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    throw new Error('Yüklenen CSV terimce dosyası boş.');
  }

  // Auto-detect comma vs semicolon vs tab delimiter
  const firstLine = lines[0];
  const semiCount = firstLine.match(/;/g)?.length ?? 0;
  const commaCount = firstLine.match(/,/g)?.length ?? 0;
  const tabCount = firstLine.match(/\t/g)?.length ?? 0;
  const delimiter =
    tabCount > semiCount && tabCount > commaCount
      ? '\t'
      : semiCount > commaCount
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
    const forbidden = [
      'true',
      '1',
      'evet',
      'yasaklı',
      'yasakli',
      'forbidden',
      'yes',
    ].includes(forbiddenFlag);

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

export async function exportGlossaryAsCsv(
  projectName: string,
  terms: GlossaryTerm[]
): Promise<SaveFileResult> {
  const esc = (v: string) =>
    `"${v.replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
  const headers = [
    'Kaynak Terim',
    'Hedef Terim',
    'Alan',
    'Kullanım Notu',
    'Yasaklı',
  ];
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
  const safeName = slugifyFileName(projectName, 'terimce');
  return saveExportedFile(
    `${safeName}-terimce.csv`,
    csv,
    'text/csv;charset=utf-8'
  );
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
        <p>Exported from LingoGuard v${__APP_VERSION__}</p>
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

export async function exportGlossaryAsTbx(
  projectName: string,
  terms: GlossaryTerm[],
  sourceLangIso = 'en-US',
  targetLangIso = 'tr-TR'
): Promise<SaveFileResult> {
  const xml = buildTbxXml(terms, sourceLangIso, targetLangIso);
  const safeName = slugifyFileName(projectName, 'terimce');
  return saveExportedFile(
    `${safeName}-terimce.tbx`,
    xml,
    'application/xml;charset=utf-8'
  );
}

export function parseGlossaryTbx(
  rawXml: string,
  sourceLangIso = 'en-US'
): GlossaryTerm[] {
  const cleaned = rawXml.replace(/^\uFEFF/, '');
  if (cleaned.includes('\u0000')) {
    throw new Error(
      'Geçersiz TBX dosyası: İkili (binary) veri tespit edildi. Lütfen XML tabanlı bir .tbx terimce dosyası yükleyin.'
    );
  }
  if (!cleaned.trim()) {
    throw new Error('Yüklenen TBX terimce dosyası boş.');
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(cleaned, 'application/xml');
  if (doc.querySelector('parsererror') || !doc.documentElement) {
    throw new Error(
      'Geçersiz TBX / XML dosyası: XML söz dizimi bozuk olduğu için ayrıştırılamadı.'
    );
  }

  const rootLocal = (
    doc.documentElement.localName || doc.documentElement.nodeName
  ).toLowerCase();
  if (rootLocal !== 'martif' && rootLocal !== 'tbx') {
    throw new Error(
      `Geçersiz TBX dosyası: Kök <martif> veya <tbx> etiketi yerine <${doc.documentElement.nodeName}> bulundu.`
    );
  }

  // Namespace-safe lookup supporting both TBX v2 (<martif>/<termEntry>/<langSet>)
  // and TBX v3 ISO 30042 (<tbx xmlns="...">/<conceptEntry>/<langSec>)
  const termEntries = getElementsByLocalNames(doc, [
    'termEntry',
    'conceptEntry',
  ]);
  const srcPrefix = sourceLangIso.toLowerCase().split('-')[0];
  const terms: GlossaryTerm[] = [];

  termEntries.forEach((entry, idx) => {
    const langSets = getElementsByLocalNames(entry, ['langSet', 'langSec']);
    if (langSets.length === 0) return;

    // Support 1-language forbidden term entries as well as standard bilingual entries
    if (langSets.length === 1) {
      const onlySet = langSets[0];
      const termText =
        getElementsByLocalNames(onlySet, ['term'])[0]?.textContent?.trim() ??
        '';
      const adminNote = getElementsByLocalNames(onlySet, ['termNote'])
        .find((n) => n.getAttribute('type') === 'administrativeStatus')
        ?.textContent?.toLowerCase() ?? '';
      if (
        termText &&
        (adminNote.includes('forbidden') ||
          adminNote.includes('notrecommended') ||
          adminNote.includes('yasak'))
      ) {
        const domainText = getElementsByLocalNames(entry, ['descrip'])
          .find((d) => d.getAttribute('type') === 'subjectField')
          ?.textContent?.trim();
        const noteText =
          getElementsByLocalNames(entry, ['note'])[0]?.textContent?.trim() ||
          undefined;
        terms.push({
          id: `tbx-${Date.now()}-${idx}`,
          source: '',
          target: termText,
          domain: normalizeDomain(domainText),
          note: noteText,
          forbidden: true,
        });
      }
      return;
    }

    let srcSet = langSets[0];
    let tgtSet = langSets[1];

    const matchedSrc = langSets.find((ls) => {
      const lang = getXmlLang(ls);
      return lang === sourceLangIso.toLowerCase() || lang.startsWith(srcPrefix);
    });

    if (matchedSrc) {
      srcSet = matchedSrc;
      tgtSet = langSets.find((ls) => ls !== matchedSrc) ?? langSets[1];
    }

    const source =
      getElementsByLocalNames(srcSet, ['term'])[0]?.textContent?.trim() ?? '';
    const target =
      getElementsByLocalNames(tgtSet, ['term'])[0]?.textContent?.trim() ?? '';
    if (!target) return;

    const domainText = getElementsByLocalNames(entry, ['descrip'])
      .find((d) => d.getAttribute('type') === 'subjectField')
      ?.textContent?.trim();
    const noteText =
      getElementsByLocalNames(entry, ['note'])[0]?.textContent?.trim() ||
      undefined;

    const adminStatus =
      getElementsByLocalNames(tgtSet, ['termNote'])
        .find((n) => n.getAttribute('type') === 'administrativeStatus')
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
