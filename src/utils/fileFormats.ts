import JSZip from 'jszip';
import type {
  ImportedFileFormat,
  ImportedFileInfo,
  Project,
  Segment,
} from '../types/qa';

export interface ImportedProjectPayload {
  projectName: string;
  importedFile: ImportedFileInfo;
  segments: Segment[];
  sourceText: string;
  targetText: string;
}

// In-memory store for large DOCX binary archives so huge Word docs never hit localStorage quota
const docxBinaryMemoryStore = new Map<string, ArrayBuffer>();

const WORD_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function triggerBlobDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function buildTranslatedFileName(originalName: string, ext: string): string {
  const dotIdx = originalName.lastIndexOf('.');
  const base = dotIdx > 0 ? originalName.slice(0, dotIdx) : originalName;
  return `${base}-ceviri.${ext}`;
}

export function detectFileFormat(fileName: string): ImportedFileFormat | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.srt')) return 'srt';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.xliff') || lower.endsWith('.xlf')) return 'xliff';
  return null;
}

/* ==========================================================================
   1. DOCX (Microsoft Word) — Import & Style-Preserving Round-Trip Export
   ========================================================================== */

function getRunFormattingKey(rEl: Element, serializer: XMLSerializer): string {
  const rPr = rEl.getElementsByTagNameNS(WORD_NS, 'rPr')[0];
  if (!rPr) return '';
  return serializer.serializeToString(rPr);
}

function hasInlineFormatting(rPrEl: Element | undefined): boolean {
  if (!rPrEl) return false;
  const notable = [
    'b',
    'i',
    'u',
    'strike',
    'highlight',
    'color',
    'vertAlign',
    'shd',
  ];
  return notable.some(
    (tag) => rPrEl.getElementsByTagNameNS(WORD_NS, tag).length > 0
  );
}

function getRunVisibleText(rEl: Element): string {
  let out = '';
  for (const child of Array.from(rEl.childNodes)) {
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    const local = el.localName;
    if (local === 't') {
      out += el.textContent ?? '';
    } else if (local === 'tab') {
      out += '\t';
    } else if (local === 'br') {
      out += '\n';
    }
  }
  return out;
}

async function importDocxFile(file: File): Promise<ImportedProjectPayload> {
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('Geçersiz .docx dosyası: word/document.xml bulunamadı.');
  }

  const xmlText = await docFile.async('string');
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('Word belge XML içeriği ayrıştırılamadı.');
  }

  const serializer = new XMLSerializer();
  const paragraphs = Array.from(doc.getElementsByTagNameNS(WORD_NS, 'p'));
  const segments: Segment[] = [];
  let segIndex = 1;

  paragraphs.forEach((pEl, pIdx) => {
    // Collect direct child runs (skip nested runs inside sub-paragraphs)
    const runs = Array.from(pEl.childNodes).filter(
      (n): n is Element =>
        n.nodeType === Node.ELEMENT_NODE && (n as Element).localName === 'r'
    );
    if (runs.length === 0) return;

    const runInfos = runs
      .map((rEl) => {
        const text = getRunVisibleText(rEl);
        const rPrEl = rEl.getElementsByTagNameNS(WORD_NS, 'rPr')[0];
        const rPrXml = getRunFormattingKey(rEl, serializer);
        return { text, rPrEl, rPrXml };
      })
      .filter((info) => info.text.length > 0);

    if (runInfos.length === 0) return;

    // Determine whether paragraph has mixed inline styles (e.g. bold/italic spans)
    const distinctKeys = new Set(runInfos.map((r) => r.rPrXml));
    const hasMixedFormatting =
      distinctKeys.size > 1 &&
      runInfos.some((r) => hasInlineFormatting(r.rPrEl));

    // Merge consecutive runs sharing the same formatting key
    const merged: Array<{ text: string; rPrXml: string; isStyled: boolean }> =
      [];
    for (const info of runInfos) {
      const prev = merged[merged.length - 1];
      if (prev && prev.rPrXml === info.rPrXml) {
        prev.text += info.text;
      } else {
        merged.push({
          text: info.text,
          rPrXml: info.rPrXml,
          isStyled: hasInlineFormatting(info.rPrEl),
        });
      }
    }

    let sourceStr = '';
    const docxTags: Record<string, string> = {};

    if (!hasMixedFormatting) {
      sourceStr = merged.map((m) => m.text).join('');
    } else {
      // Base formatting is the most common (or unstyled) run style
      const baseKey =
        merged.find((m) => !m.isStyled)?.rPrXml ?? merged[0].rPrXml;
      let tagNum = 1;
      for (const span of merged) {
        if (span.rPrXml !== baseKey && span.text.trim().length > 0) {
          const id = String(tagNum++);
          docxTags[id] = span.rPrXml;
          sourceStr += `[${id}]${span.text}[/${id}]`;
        } else {
          sourceStr += span.text;
        }
      }
    }

    const trimmed = sourceStr.trim();
    if (!trimmed) return;

    segments.push({
      id: `seg-${segIndex}`,
      index: segIndex,
      lineGroup: segIndex - 1,
      source: trimmed,
      target: '',
      meta: {
        paragraphIndex: pIdx,
        docxTags: Object.keys(docxTags).length > 0 ? docxTags : undefined,
      },
    });
    segIndex++;
  });

  if (segments.length === 0) {
    throw new Error('.docx dosyasında okunabilir metin paragrafı bulunamadı.');
  }

  const assetKey = `docx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  docxBinaryMemoryStore.set(assetKey, buffer);

  // Persist base64 to localStorage if file is <= 1.2 MB so reloads preserve DOCX export
  const originalPayload =
    buffer.byteLength <= 1_200_000 ? arrayBufferToBase64(buffer) : undefined;

  return {
    projectName: file.name,
    importedFile: {
      format: 'docx',
      fileName: file.name,
      originalPayload,
      docxAssetKey: assetKey,
    },
    segments,
    sourceText: segments.map((s) => s.source).join('\n'),
    targetText: segments.map((s) => s.target).join('\n'),
  };
}

function buildDocxRun(
  doc: Document,
  text: string,
  rPrXml: string | null
): Element {
  const rEl = doc.createElementNS(WORD_NS, 'w:r');
  if (rPrXml) {
    const parser = new DOMParser();
    const rPrDoc = parser.parseFromString(rPrXml, 'application/xml');
    if (rPrDoc.documentElement && !rPrDoc.querySelector('parsererror')) {
      rEl.appendChild(doc.importNode(rPrDoc.documentElement, true));
    }
  }

  const lines = text.split('\n');
  lines.forEach((line, idx) => {
    if (idx > 0) {
      rEl.appendChild(doc.createElementNS(WORD_NS, 'w:br'));
    }
    const tEl = doc.createElementNS(WORD_NS, 'w:t');
    tEl.setAttributeNS(XML_NS, 'xml:space', 'preserve');
    tEl.textContent = line;
    rEl.appendChild(tEl);
  });

  return rEl;
}

async function exportDocxProject(
  project: Project,
  segments: Segment[]
): Promise<void> {
  const info = project.importedFile;
  if (!info || info.format !== 'docx') {
    throw new Error('Bu proje .docx olarak içe aktarılmamış.');
  }

  let buffer: ArrayBuffer | undefined;
  if (info.docxAssetKey && docxBinaryMemoryStore.has(info.docxAssetKey)) {
    buffer = docxBinaryMemoryStore.get(info.docxAssetKey);
  } else if (info.originalPayload) {
    buffer = base64ToArrayBuffer(info.originalPayload);
  }

  if (!buffer) {
    throw new Error(
      'Orijinal .docx arşivi bellekte bulunamadı (dosya çok büyük olduğu için sayfa yenilendikten sonra yeniden içe aktarılmalıdır).'
    );
  }

  const zip = await JSZip.loadAsync(buffer);
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('word/document.xml bulunamadı.');
  }

  const xmlText = await docFile.async('string');
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const serializer = new XMLSerializer();
  const paragraphs = Array.from(doc.getElementsByTagNameNS(WORD_NS, 'p'));

  for (const seg of segments) {
    const pIdx = seg.meta?.paragraphIndex;
    if (pIdx === undefined || !paragraphs[pIdx]) continue;

    const pEl = paragraphs[pIdx];
    const finalText = seg.target.trim().length > 0 ? seg.target : seg.source;
    const docxTags = seg.meta?.docxTags;

    const existingRuns = Array.from(pEl.childNodes).filter(
      (n): n is Element =>
        n.nodeType === Node.ELEMENT_NODE && (n as Element).localName === 'r'
    );
    if (existingRuns.length === 0) continue;

    // Preserve base rPr from the first non-styled run (or first run)
    const baseRun =
      existingRuns.find(
        (r) => !hasInlineFormatting(r.getElementsByTagNameNS(WORD_NS, 'rPr')[0])
      ) ?? existingRuns[0];
    const baseRPrXml = getRunFormattingKey(baseRun, serializer) || null;

    // Remove old text runs while keeping <w:pPr>, bookmarks, etc.
    for (const oldRun of existingRuns) {
      pEl.removeChild(oldRun);
    }

    if (!docxTags || Object.keys(docxTags).length === 0) {
      // Strip any stray [N] tags if user typed them manually
      const cleanText = finalText.replace(/\[\/?\d+\]/g, '');
      pEl.appendChild(buildDocxRun(doc, cleanText, baseRPrXml));
    } else {
      // Rebuild inline formatted runs from [N]...[/N] markers
      const tagRegex = /\[(\d+)\]([\s\S]*?)\[\/\1\]/g;
      let lastIdx = 0;
      for (const m of finalText.matchAll(tagRegex)) {
        const start = m.index ?? 0;
        if (start > lastIdx) {
          const plain = finalText.slice(lastIdx, start);
          pEl.appendChild(buildDocxRun(doc, plain, baseRPrXml));
        }
        const tagId = m[1];
        const innerText = m[2];
        const rPrXml = docxTags[tagId] ?? baseRPrXml;
        pEl.appendChild(buildDocxRun(doc, innerText, rPrXml));
        lastIdx = start + m[0].length;
      }
      if (lastIdx < finalText.length) {
        const tail = finalText.slice(lastIdx).replace(/\[\/?\d+\]/g, '');
        pEl.appendChild(buildDocxRun(doc, tail, baseRPrXml));
      }
    }
  }

  const updatedXml = serializer.serializeToString(doc);
  zip.file('word/document.xml', updatedXml);
  const outBlob = await zip.generateAsync({
    type: 'blob',
    mimeType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });

  triggerBlobDownload(buildTranslatedFileName(info.fileName, 'docx'), outBlob);
}

/* ==========================================================================
   2. SRT (SubRip Subtitles) — Import & Timecode-Preserving Export
   ========================================================================== */

function parseSrtTimeToMs(timeStr: string): number {
  const m = timeStr
    .trim()
    .match(/^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})$/);
  if (!m) return 0;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  const ss = Number(m[3]);
  const ms = Number(m[4].padEnd(3, '0'));
  return ((hh * 60 + mm) * 60 + ss) * 1000 + ms;
}

async function importSrtFile(file: File): Promise<ImportedProjectPayload> {
  const raw = (await file.text()).replace(/^\uFEFF/, '');
  const blocks = raw
    .trim()
    .split(/\r?\n\s*\r?\n/)
    .filter((b) => b.trim().length > 0);

  const segments: Segment[] = [];
  let segIndex = 1;

  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    const timeLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIdx === -1) continue;

    const srtIndex =
      timeLineIdx > 0 && /^\d+$/.test(lines[timeLineIdx - 1].trim())
        ? Number(lines[timeLineIdx - 1].trim())
        : segIndex;

    const timeParts = lines[timeLineIdx].split('-->');
    const startTime = timeParts[0]?.trim() ?? '00:00:00,000';
    const endTime = (timeParts[1]?.trim() ?? '00:00:01,000').split(/\s+/)[0];
    const startMs = parseSrtTimeToMs(startTime);
    const endMs = parseSrtTimeToMs(endTime);
    const durationSec = Math.max(0.1, (endMs - startMs) / 1000);

    const textBody = lines
      .slice(timeLineIdx + 1)
      .join('\n')
      .trim();
    if (!textBody) continue;

    segments.push({
      id: `seg-${segIndex}`,
      index: segIndex,
      lineGroup: segIndex - 1,
      source: textBody,
      target: '',
      meta: {
        srtIndex,
        startTime,
        endTime,
        durationSec: Number(durationSec.toFixed(2)),
      },
    });
    segIndex++;
  }

  if (segments.length === 0) {
    throw new Error('.srt dosyasında geçerli altyazı bloğu bulunamadı.');
  }

  return {
    projectName: file.name,
    importedFile: {
      format: 'srt',
      fileName: file.name,
    },
    segments,
    sourceText: segments.map((s) => s.source).join('\n'),
    targetText: segments.map((s) => s.target).join('\n'),
  };
}

function exportSrtProject(project: Project, segments: Segment[]): void {
  const info = project.importedFile;
  if (!info || info.format !== 'srt') {
    throw new Error('Bu proje .srt olarak içe aktarılmamış.');
  }

  const blocks = segments.map((seg, idx) => {
    const num = seg.meta?.srtIndex ?? idx + 1;
    const start = seg.meta?.startTime ?? '00:00:00,000';
    const end = seg.meta?.endTime ?? '00:00:02,000';
    const text = seg.target.trim().length > 0 ? seg.target.trim() : seg.source;
    return `${num}\r\n${start} --> ${end}\r\n${text}`;
  });

  const content = blocks.join('\r\n\r\n') + '\r\n';
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  triggerBlobDownload(buildTranslatedFileName(info.fileName, 'srt'), blob);
}

/* ==========================================================================
   3. JSON (Localization Key-Value Files) — Import & Structure-Preserving Export
   ========================================================================== */

type JsonPathPart = string | number;

function formatJsonPath(parts: JsonPathPart[]): string {
  return parts.reduce<string>((acc, part) => {
    if (typeof part === 'number') {
      return `${acc}[${part}]`;
    }
    return acc ? `${acc}.${part}` : part;
  }, '');
}

function parseJsonPath(path: string): JsonPathPart[] {
  const parts: JsonPathPart[] = [];
  const tokenRe = /([^.[\]]+)|\[(\d+)\]/g;
  for (const m of path.matchAll(tokenRe)) {
    if (m[1] !== undefined) parts.push(m[1]);
    else if (m[2] !== undefined) parts.push(Number(m[2]));
  }
  return parts;
}

function setAtJsonPath(root: unknown, path: string, value: string): void {
  const parts = parseJsonPath(path);
  if (parts.length === 0) return;
  let current: Record<string | number, unknown> = root as Record<
    string | number,
    unknown
  >;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (current[key] === undefined || current[key] === null) return;
    current = current[key] as Record<string | number, unknown>;
  }
  current[parts[parts.length - 1]] = value;
}

async function importJsonFile(file: File): Promise<ImportedProjectPayload> {
  const raw = (await file.text()).replace(/^\uFEFF/, '');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Geçersiz JSON dosyası: söz dizimi hatası.');
  }

  const segments: Segment[] = [];
  let segIndex = 1;

  const walk = (node: unknown, path: JsonPathPart[]) => {
    if (typeof node === 'string') {
      if (node.trim().length === 0) return;
      segments.push({
        id: `seg-${segIndex}`,
        index: segIndex,
        lineGroup: segIndex - 1,
        source: node,
        target: '',
        meta: {
          keyPath: formatJsonPath(path),
        },
      });
      segIndex++;
    } else if (Array.isArray(node)) {
      node.forEach((item, idx) => walk(item, [...path, idx]));
    } else if (node !== null && typeof node === 'object') {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        walk(v, [...path, k]);
      }
    }
  };

  walk(parsed, []);

  if (segments.length === 0) {
    throw new Error('JSON dosyasında çevrilebilir metin değeri bulunamadı.');
  }

  return {
    projectName: file.name,
    importedFile: {
      format: 'json',
      fileName: file.name,
      originalPayload: raw,
    },
    segments,
    sourceText: segments.map((s) => s.source).join('\n'),
    targetText: segments.map((s) => s.target).join('\n'),
  };
}

function exportJsonProject(project: Project, segments: Segment[]): void {
  const info = project.importedFile;
  if (!info || info.format !== 'json' || !info.originalPayload) {
    throw new Error('Orijinal JSON yapısı bulunamadı.');
  }

  const clone = JSON.parse(info.originalPayload) as unknown;
  for (const seg of segments) {
    const keyPath = seg.meta?.keyPath;
    if (!keyPath) continue;
    const finalText = seg.target.trim().length > 0 ? seg.target : seg.source;
    setAtJsonPath(clone, keyPath, finalText);
  }

  const outJson = JSON.stringify(clone, null, 2) + '\n';
  const blob = new Blob([outJson], { type: 'application/json;charset=utf-8' });
  triggerBlobDownload(buildTranslatedFileName(info.fileName, 'json'), blob);
}

/* ==========================================================================
   4. XLIFF (.xliff / .xlf) — Import (1.2 & 2.0) & Lossless XML Export
   ========================================================================== */

async function importXliffFile(file: File): Promise<ImportedProjectPayload> {
  const raw = (await file.text()).replace(/^\uFEFF/, '');
  const parser = new DOMParser();
  const doc = parser.parseFromString(raw, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('Geçersiz XLIFF / XML dosyası: ayrıştırma hatası.');
  }

  const segments: Segment[] = [];
  let segIndex = 1;

  // Try XLIFF 1.2 <trans-unit> first
  const transUnits = Array.from(doc.getElementsByTagName('trans-unit'));
  if (transUnits.length > 0) {
    transUnits.forEach((tu, idx) => {
      const srcEl = tu.getElementsByTagName('source')[0];
      const tgtEl = tu.getElementsByTagName('target')[0];
      const src = srcEl?.textContent?.trim() ?? '';
      const tgt = tgtEl?.textContent?.trim() ?? '';
      if (!src && !tgt) return;

      segments.push({
        id: `seg-${segIndex}`,
        index: segIndex,
        lineGroup: segIndex - 1,
        source: src,
        target: tgt,
        meta: {
          unitId: tu.getAttribute('id') ?? String(idx),
          xliffVersion: '1.2',
        },
      });
      segIndex++;
    });
  } else {
    // Fallback to XLIFF 2.0 <unit> / <segment>
    const xliffSegments = Array.from(doc.getElementsByTagName('segment'));
    xliffSegments.forEach((segEl, idx) => {
      const srcEl = segEl.getElementsByTagName('source')[0];
      const tgtEl = segEl.getElementsByTagName('target')[0];
      const src = srcEl?.textContent?.trim() ?? '';
      const tgt = tgtEl?.textContent?.trim() ?? '';
      if (!src && !tgt) return;

      const parentUnitId =
        segEl.parentElement?.getAttribute('id') ?? String(idx);
      segments.push({
        id: `seg-${segIndex}`,
        index: segIndex,
        lineGroup: segIndex - 1,
        source: src,
        target: tgt,
        meta: {
          unitId: `${parentUnitId}:${idx}`,
          xliffVersion: '2.0',
        },
      });
      segIndex++;
    });
  }

  if (segments.length === 0) {
    throw new Error('XLIFF dosyasında <source> segmenti bulunamadı.');
  }

  return {
    projectName: file.name,
    importedFile: {
      format: 'xliff',
      fileName: file.name,
      originalPayload: raw,
    },
    segments,
    sourceText: segments.map((s) => s.source).join('\n'),
    targetText: segments.map((s) => s.target).join('\n'),
  };
}

function exportXliffProject(project: Project, segments: Segment[]): void {
  const info = project.importedFile;
  if (!info || info.format !== 'xliff' || !info.originalPayload) {
    throw new Error('Orijinal XLIFF içeriği bulunamadı.');
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(info.originalPayload, 'application/xml');
  const ns = doc.documentElement.namespaceURI;

  const createTargetEl = (text: string) => {
    const el = ns
      ? doc.createElementNS(ns, 'target')
      : doc.createElement('target');
    el.textContent = text;
    return el;
  };

  const transUnits = Array.from(doc.getElementsByTagName('trans-unit'));
  if (transUnits.length > 0) {
    const byId = new Map<string, Element>();
    transUnits.forEach((tu, idx) =>
      byId.set(tu.getAttribute('id') ?? String(idx), tu)
    );

    for (const seg of segments) {
      const unitId = seg.meta?.unitId;
      if (!unitId) continue;
      const tu = byId.get(unitId);
      if (!tu) continue;
      const finalText = seg.target.trim().length > 0 ? seg.target : seg.source;
      const existingTarget = tu.getElementsByTagName('target')[0];
      if (existingTarget) {
        existingTarget.textContent = finalText;
      } else {
        const srcEl = tu.getElementsByTagName('source')[0];
        const newTarget = createTargetEl(finalText);
        if (srcEl && srcEl.nextSibling) {
          tu.insertBefore(newTarget, srcEl.nextSibling);
        } else {
          tu.appendChild(newTarget);
        }
      }
    }
  } else {
    const xliffSegments = Array.from(doc.getElementsByTagName('segment'));
    xliffSegments.forEach((segEl, idx) => {
      const parentUnitId =
        segEl.parentElement?.getAttribute('id') ?? String(idx);
      const key = `${parentUnitId}:${idx}`;
      const match = segments.find((s) => s.meta?.unitId === key);
      if (!match) return;
      const finalText =
        match.target.trim().length > 0 ? match.target : match.source;
      const existingTarget = segEl.getElementsByTagName('target')[0];
      if (existingTarget) {
        existingTarget.textContent = finalText;
      } else {
        segEl.appendChild(createTargetEl(finalText));
      }
    });
  }

  const serializer = new XMLSerializer();
  const outXml = serializer.serializeToString(doc);
  const ext = info.fileName.toLowerCase().endsWith('.xlf') ? 'xlf' : 'xliff';
  const blob = new Blob([outXml], { type: 'application/xml;charset=utf-8' });
  triggerBlobDownload(buildTranslatedFileName(info.fileName, ext), blob);
}

/* ==========================================================================
   Unified Entrypoints
   ========================================================================== */

export async function importTranslationFile(
  file: File
): Promise<ImportedProjectPayload> {
  const format = detectFileFormat(file.name);
  if (!format) {
    throw new Error(
      `Desteklenmeyen dosya biçimi: "${file.name}". Desteklenen formatlar: .docx, .srt, .json, .xliff / .xlf`
    );
  }

  switch (format) {
    case 'docx':
      return importDocxFile(file);
    case 'srt':
      return importSrtFile(file);
    case 'json':
      return importJsonFile(file);
    case 'xliff':
      return importXliffFile(file);
  }
}

export async function exportOriginalFormat(
  project: Project,
  segments: Segment[]
): Promise<void> {
  const format = project.importedFile?.format;
  if (!format) {
    throw new Error('Bu proje dışa aktarılacak orijinal bir dosya içermiyor.');
  }

  switch (format) {
    case 'docx':
      await exportDocxProject(project, segments);
      break;
    case 'srt':
      exportSrtProject(project, segments);
      break;
    case 'json':
      exportJsonProject(project, segments);
      break;
    case 'xliff':
      exportXliffProject(project, segments);
      break;
  }
}
