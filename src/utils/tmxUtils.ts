import type { TmEntry, TmUpsertInput } from '../types/qa';
import { saveExportedFile, type SaveFileResult } from './downloadUtils';

const XML_NS = 'http://www.w3.org/XML/1998/namespace';

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatTmxDate(timestampMs: number): string {
  const d = new Date(timestampMs || Date.now());
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(
    d.getUTCDate()
  )}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(
    d.getUTCSeconds()
  )}Z`;
}

function getElementsByLocalName(
  root: Document | Element,
  localName: string
): Element[] {
  const byNs = Array.from(root.getElementsByTagNameNS('*', localName));
  if (byNs.length > 0) return byNs;
  return Array.from(root.getElementsByTagName(localName));
}

function getXmlLang(el: Element): string {
  return (
    el.getAttribute('xml:lang') ||
    el.getAttributeNS(XML_NS, 'lang') ||
    el.getAttribute('lang') ||
    ''
  ).toLowerCase();
}

export function buildTmxXml(
  entries: TmEntry[],
  sourceLang = 'en-US',
  targetLang = 'tr-TR'
): string {
  const creationDate = formatTmxDate(Date.now());

  const tuBlocks = entries.map((entry) => {
    const changed = formatTmxDate(entry.updated_at);
    const created = formatTmxDate(entry.created_at);
    const projectProp = entry.project_name
      ? `\n      <prop type="x-project">${escapeXml(entry.project_name)}</prop>`
      : '';

    return `    <tu creationdate="${created}" changedate="${changed}">${projectProp}
      <tuv xml:lang="${escapeXml(sourceLang)}">
        <seg>${escapeXml(entry.source_text)}</seg>
      </tuv>
      <tuv xml:lang="${escapeXml(targetLang)}">
        <seg>${escapeXml(entry.target_text)}</seg>
      </tuv>
    </tu>`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<tmx version="1.4">
  <header
    creationtool="LingoGuard"
    creationtoolversion="${__APP_VERSION__}"
    datatype="PlainText"
    segtype="sentence"
    adminlang="en-US"
    srclang="${escapeXml(sourceLang)}"
    o-tmf="LingoGuard"
    creationdate="${creationDate}"
  />
  <body>
${tuBlocks.join('\n')}
  </body>
</tmx>
`;
}

export async function downloadTmxFile(
  entries: TmEntry[],
  sourceLang = 'en-US',
  targetLang = 'tr-TR'
): Promise<SaveFileResult> {
  const xml = buildTmxXml(entries, sourceLang, targetLang);
  return saveExportedFile(
    'lingoguard-tm.tmx',
    xml,
    'application/xml;charset=utf-8'
  );
}

export function parseTmxXml(
  xmlContent: string,
  fallbackProjectName = 'TMX İçe Aktarım'
): TmUpsertInput[] {
  const cleaned = xmlContent.replace(/^\uFEFF/, '');
  if (cleaned.includes('\u0000')) {
    throw new Error(
      'Geçersiz TMX dosyası: İkili (binary) veri tespit edildi. Lütfen UTF-8/UTF-16 XML tabanlı bir .tmx dosyası seçin.'
    );
  }
  if (!cleaned.trim()) {
    throw new Error('Yüklenen TMX dosyası boş.');
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(cleaned, 'application/xml');

  const parseError = doc.querySelector('parsererror');
  if (parseError || !doc.documentElement) {
    throw new Error(
      'Geçersiz TMX / XML dosyası: XML söz dizimi bozuk olduğu için ayrıştırılamadı.'
    );
  }

  const rootLocal = (
    doc.documentElement.localName || doc.documentElement.nodeName
  ).toLowerCase();
  if (rootLocal !== 'tmx') {
    throw new Error(
      `Geçersiz TMX dosyası: Kök <tmx> etiketi yerine <${doc.documentElement.nodeName}> bulundu.`
    );
  }

  const header = getElementsByLocalName(doc, 'header')[0];
  const srcLangAttr = (header?.getAttribute('srclang') ?? '').toLowerCase();

  const tuElements = getElementsByLocalName(doc, 'tu');
  const results: TmUpsertInput[] = [];

  for (const tu of tuElements) {
    const tuvs = getElementsByLocalName(tu, 'tuv');
    if (tuvs.length < 2) continue;

    let srcTuv = tuvs[0];
    let tgtTuv = tuvs[1];

    if (srcLangAttr && srcLangAttr !== '*all*') {
      const matchedSrc = tuvs.find((tuv) => {
        const lang = getXmlLang(tuv);
        return (
          lang === srcLangAttr || lang.startsWith(srcLangAttr.split('-')[0])
        );
      });
      if (matchedSrc) {
        srcTuv = matchedSrc;
        tgtTuv = tuvs.find((t) => t !== matchedSrc) ?? tuvs[1];
      }
    }

    const srcSeg =
      getElementsByLocalName(srcTuv, 'seg')[0]?.textContent?.trim() ?? '';
    const tgtSeg =
      getElementsByLocalName(tgtTuv, 'seg')[0]?.textContent?.trim() ?? '';

    if (!srcSeg || !tgtSeg) continue;

    const projectProp = getElementsByLocalName(tu, 'prop')
      .find((p) => p.getAttribute('type') === 'x-project')
      ?.textContent?.trim();

    results.push({
      source_text: srcSeg,
      target_text: tgtSeg,
      project_name: projectProp || fallbackProjectName,
    });
  }

  return results;
}
