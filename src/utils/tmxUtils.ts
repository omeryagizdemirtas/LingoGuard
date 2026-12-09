import type { TmEntry, TmUpsertInput } from '../types/qa';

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
    creationtoolversion="0.5.0"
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

export function downloadTmxFile(
  entries: TmEntry[],
  sourceLang = 'en-US',
  targetLang = 'tr-TR'
): void {
  const xml = buildTmxXml(entries, sourceLang, targetLang);
  const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'lingoguard-tm.tmx';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function parseTmxXml(
  xmlContent: string,
  fallbackProjectName = 'TMX İçe Aktarım'
): TmUpsertInput[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlContent, 'application/xml');

  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    throw new Error('Geçersiz TMX / XML dosyası: ayrıştırma hatası oluştu.');
  }

  const header = doc.querySelector('header');
  const srcLangAttr = (header?.getAttribute('srclang') ?? '').toLowerCase();

  const tuElements = Array.from(doc.querySelectorAll('tu'));
  const results: TmUpsertInput[] = [];

  for (const tu of tuElements) {
    const tuvs = Array.from(tu.querySelectorAll('tuv'));
    if (tuvs.length < 2) continue;

    let srcTuv = tuvs[0];
    let tgtTuv = tuvs[1];

    if (srcLangAttr && srcLangAttr !== '*all*') {
      const matchedSrc = tuvs.find((tuv) => {
        const lang = (
          tuv.getAttribute('xml:lang') ||
          tuv.getAttribute('lang') ||
          ''
        ).toLowerCase();
        return lang === srcLangAttr || lang.startsWith(srcLangAttr.split('-')[0]);
      });
      if (matchedSrc) {
        srcTuv = matchedSrc;
        tgtTuv = tuvs.find((t) => t !== matchedSrc) ?? tuvs[1];
      }
    }

    const srcSeg = srcTuv.querySelector('seg')?.textContent?.trim() ?? '';
    const tgtSeg = tgtTuv.querySelector('seg')?.textContent?.trim() ?? '';

    if (!srcSeg || !tgtSeg) continue;

    const projectProp = Array.from(tu.querySelectorAll('prop'))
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
