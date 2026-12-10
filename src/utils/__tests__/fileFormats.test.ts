// @vitest-environment jsdom
import JSZip from 'jszip';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project, Segment } from '../../types/qa';

interface CapturedExport {
  filename: string;
  content: string | Blob | Uint8Array;
  mimeType: string;
}

const capturedExports: CapturedExport[] = [];

vi.mock('../downloadUtils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../downloadUtils')>();
  return {
    ...actual,
    saveExportedFile: vi.fn(
      async (
        filename: string,
        content: string | Blob | Uint8Array,
        mimeType: string
      ) => {
        capturedExports.push({ filename, content, mimeType });
        return { saved: true, savedPath: filename };
      }
    ),
  };
});

import {
  detectFileFormat,
  exportOriginalFormat,
  importTranslationFile,
  type ImportedProjectPayload,
} from '../fileFormats';

function makeProject(
  imported: ImportedProjectPayload,
  segments: Segment[]
): Project {
  return {
    id: 'test-proj-1',
    name: imported.projectName,
    sourceText: segments.map((s) => s.source).join('\n'),
    targetText: segments.map((s) => s.target).join('\n'),
    glossaryText: '',
    segmentationMode: 'line',
    confirmedSegmentIds: {},
    importedFile: imported.importedFile,
    structuredSegments: segments,
    updatedAt: Date.now(),
  };
}

function makeTextFile(content: string, name: string, type = 'text/plain'): File {
  const file = new File([content], name, { type });
  if (typeof file.text !== 'function') {
    Object.defineProperty(file, 'text', {
      value: async () => content,
    });
  }
  return file;
}

function makeBinaryFile(bytes: Uint8Array, name: string, type: string): File {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const arrayBuffer = copy.buffer;
  const file = new File([arrayBuffer], name, { type });
  if (typeof file.arrayBuffer !== 'function') {
    Object.defineProperty(file, 'arrayBuffer', {
      value: async () => arrayBuffer,
    });
  }
  return file;
}

async function createMinimalDocxBytes(documentXml: string): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );
  zip.file('word/document.xml', documentXml);
  return zip.generateAsync({ type: 'uint8array' });
}

describe('fileFormats round-trip', () => {
  beforeEach(() => {
    capturedExports.length = 0;
  });

  it('detects supported file formats accurately', () => {
    expect(detectFileFormat('document.docx')).toBe('docx');
    expect(detectFileFormat('subtitles.SRT')).toBe('srt');
    expect(detectFileFormat('locales/en.json')).toBe('json');
    expect(detectFileFormat('messages.xliff')).toBe('xliff');
    expect(detectFileFormat('messages.xlf')).toBe('xliff');
    expect(detectFileFormat('notes.txt')).toBeNull();
  });

  it('round-trips .srt preserving timecodes, cue indices, and multi-line translations', async () => {
    const rawSrt = [
      '1',
      '00:00:01,500 --> 00:00:04,250',
      'Hello, <i>world</i>!',
      '',
      '2',
      '00:00:05,000 --> 00:00:08,750',
      'First line of dialogue.',
      'Second line of dialogue.',
      '',
    ].join('\r\n');

    const imported = await importTranslationFile(
      makeTextFile(rawSrt, 'episode-01.srt')
    );

    expect(imported.importedFile.format).toBe('srt');
    expect(imported.segments).toHaveLength(2);
    expect(imported.segments[0].meta).toMatchObject({
      srtIndex: 1,
      startTime: '00:00:01,500',
      endTime: '00:00:04,250',
      durationSec: 2.75,
    });
    expect(imported.segments[1].source).toBe(
      'First line of dialogue.\nSecond line of dialogue.'
    );

    const translated: Segment[] = [
      { ...imported.segments[0], target: 'Merhaba, <i>dünya</i>!' },
      {
        ...imported.segments[1],
        target: 'Diyaloğun ilk satırı.\nDiyaloğun ikinci satırı.',
      },
    ];

    const saveRes = await exportOriginalFormat(
      makeProject(imported, translated),
      translated
    );
    expect(saveRes.saved).toBe(true);
    expect(capturedExports).toHaveLength(1);
    expect(capturedExports[0].filename).toBe('episode-01-ceviri.srt');

    const exportedSrt = capturedExports[0].content as string;
    const reimported = await importTranslationFile(
      makeTextFile(exportedSrt, capturedExports[0].filename)
    );

    expect(reimported.segments).toHaveLength(2);
    expect(reimported.segments[0].source).toBe('Merhaba, <i>dünya</i>!');
    expect(reimported.segments[0].meta).toMatchObject({
      srtIndex: 1,
      startTime: '00:00:01,500',
      endTime: '00:00:04,250',
      durationSec: 2.75,
    });
    expect(reimported.segments[1].source).toBe(
      'Diyaloğun ilk satırı.\nDiyaloğun ikinci satırı.'
    );
    expect(reimported.segments[1].meta).toMatchObject({
      srtIndex: 2,
      startTime: '00:00:05,000',
      endTime: '00:00:08,750',
      durationSec: 3.75,
    });
  });

  it('round-trips .json preserving nested keys, dot keys, arrays, and non-string primitives', async () => {
    const originalObj = {
      app: {
        title: 'LingoGuard Studio',
        version: 2,
        beta: false,
        nullable: null,
        actions: ['Save', 'Cancel'],
      },
      'auth.login.title': 'Sign in to your account',
    };
    const rawJson = JSON.stringify(originalObj, null, 2);

    const imported = await importTranslationFile(
      makeTextFile(rawJson, 'en-US.json', 'application/json')
    );

    expect(imported.importedFile.format).toBe('json');
    expect(imported.segments).toHaveLength(4);
    expect(imported.segments.map((s) => s.meta?.keyPath)).toEqual([
      'app.title',
      'app.actions[0]',
      'app.actions[1]',
      'auth.login.title',
    ]);

    const targets = [
      'LingoGuard Stüdyo',
      'Kaydet',
      'İptal',
      'Hesabınıza giriş yapın',
    ];
    const translated = imported.segments.map((seg, i) => ({
      ...seg,
      target: targets[i],
    }));

    const saveRes = await exportOriginalFormat(
      makeProject(imported, translated),
      translated
    );
    expect(saveRes.saved).toBe(true);
    expect(capturedExports[0].filename).toBe('en-US-ceviri.json');

    const exportedJson = capturedExports[0].content as string;
    const parsedOut = JSON.parse(exportedJson) as typeof originalObj;

    // Non-string primitives and exact key hierarchy are preserved
    expect(parsedOut.app.version).toBe(2);
    expect(parsedOut.app.beta).toBe(false);
    expect(parsedOut.app.nullable).toBeNull();
    expect(parsedOut.app.title).toBe('LingoGuard Stüdyo');
    expect(parsedOut.app.actions).toEqual(['Kaydet', 'İptal']);
    expect(parsedOut['auth.login.title']).toBe('Hesabınıza giriş yapın');

    // Re-importing exported JSON yields all translated values with identical key paths
    const reimported = await importTranslationFile(
      makeTextFile(exportedJson, capturedExports[0].filename, 'application/json')
    );
    expect(reimported.segments.map((s) => s.source)).toEqual(targets);
    expect(reimported.segments.map((s) => s.meta?.keyPath)).toEqual([
      'app.title',
      'app.actions[0]',
      'app.actions[1]',
      'auth.login.title',
    ]);
  });

  it('round-trips XLIFF 1.2 (.xlf) preserving namespaces, unit IDs, and escaped translations', async () => {
    const rawXliff12 = `<?xml version="1.0" encoding="UTF-8"?>
<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">
  <file original="ui.ts" source-language="en-US" target-language="tr-TR" datatype="plaintext">
    <body>
      <trans-unit id="welcome_msg">
        <source>Welcome to LingoGuard</source>
      </trans-unit>
      <trans-unit id="terms_notice">
        <source>Read terms &amp; conditions</source>
        <target>Eski çeviri</target>
      </trans-unit>
    </body>
  </file>
</xliff>`;

    const imported = await importTranslationFile(
      makeTextFile(rawXliff12, 'ui.xlf', 'application/xml')
    );

    expect(imported.importedFile.format).toBe('xliff');
    expect(imported.segments).toHaveLength(2);
    expect(imported.segments[0]).toMatchObject({
      source: 'Welcome to LingoGuard',
      target: '',
      meta: { unitId: 'welcome_msg', xliffVersion: '1.2', xliffOrderIndex: 0 },
    });
    expect(imported.segments[1]).toMatchObject({
      source: 'Read terms & conditions',
      target: 'Eski çeviri',
      meta: { unitId: 'terms_notice', xliffVersion: '1.2', xliffOrderIndex: 1 },
    });

    const translated: Segment[] = [
      { ...imported.segments[0], target: "LingoGuard'a hoş geldiniz" },
      { ...imported.segments[1], target: 'Şartlar & koşulları okuyun' },
    ];

    const saveRes = await exportOriginalFormat(
      makeProject(imported, translated),
      translated
    );
    expect(saveRes.saved).toBe(true);
    expect(capturedExports[0].filename).toBe('ui-ceviri.xlf');

    const exportedXml = capturedExports[0].content as string;
    const reimported = await importTranslationFile(
      makeTextFile(exportedXml, capturedExports[0].filename, 'application/xml')
    );

    expect(reimported.segments).toHaveLength(2);
    expect(reimported.segments[0]).toMatchObject({
      source: 'Welcome to LingoGuard',
      target: "LingoGuard'a hoş geldiniz",
      meta: { unitId: 'welcome_msg', xliffVersion: '1.2' },
    });
    expect(reimported.segments[1]).toMatchObject({
      source: 'Read terms & conditions',
      target: 'Şartlar & koşulları okuyun',
      meta: { unitId: 'terms_notice', xliffVersion: '1.2' },
    });
  });

  it('round-trips XLIFF 2.0 (.xliff) preserving unit/segment structure and translations', async () => {
    const rawXliff20 = `<?xml version="1.0" encoding="UTF-8"?>
<xliff version="2.0" xmlns="urn:oasis:names:tc:xliff:document:2.0" srcLang="en" trgLang="tr">
  <file id="f1">
    <unit id="u1">
      <segment>
        <source>Export finished</source>
      </segment>
    </unit>
    <unit id="u2">
      <segment>
        <source>Open folder</source>
        <target>Eski klasör</target>
      </segment>
    </unit>
  </file>
</xliff>`;

    const imported = await importTranslationFile(
      makeTextFile(rawXliff20, 'app.xliff', 'application/xml')
    );

    expect(imported.segments).toHaveLength(2);
    expect(imported.segments[0].meta?.xliffVersion).toBe('2.0');

    const translated: Segment[] = [
      { ...imported.segments[0], target: 'Dışa aktarma tamamlandı' },
      { ...imported.segments[1], target: 'Klasörü aç' },
    ];

    await exportOriginalFormat(makeProject(imported, translated), translated);
    expect(capturedExports[0].filename).toBe('app-ceviri.xliff');

    const exportedXml = capturedExports[0].content as string;
    const reimported = await importTranslationFile(
      makeTextFile(exportedXml, capturedExports[0].filename, 'application/xml')
    );

    expect(reimported.segments).toHaveLength(2);
    expect(reimported.segments[0]).toMatchObject({
      source: 'Export finished',
      target: 'Dışa aktarma tamamlandı',
      meta: { unitId: 'u1:0', xliffVersion: '2.0' },
    });
    expect(reimported.segments[1]).toMatchObject({
      source: 'Open folder',
      target: 'Klasörü aç',
      meta: { unitId: 'u2:1', xliffVersion: '2.0' },
    });
  });

  it('round-trips in-memory .docx preserving valid WordprocessingML XML and inline bold formatting', async () => {
    const WORD_NS =
      'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${WORD_NS}">
  <w:body>
    <w:p>
      <w:pPr><w:jc w:val="left"/></w:pPr>
      <w:r><w:t>Welcome to LingoGuard</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t xml:space="preserve">Please read </w:t></w:r>
      <w:r><w:rPr><w:b/></w:rPr><w:t>important terms</w:t></w:r>
      <w:r><w:t xml:space="preserve"> carefully.</w:t></w:r>
    </w:p>
  </w:body>
</w:document>`;

    const docxBytes = await createMinimalDocxBytes(docXml);
    const docxFile = makeBinaryFile(
      docxBytes,
      'sozlesme.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );

    const imported = await importTranslationFile(docxFile);

    expect(imported.importedFile.format).toBe('docx');
    expect(imported.segments).toHaveLength(2);
    expect(imported.segments[0].source).toBe('Welcome to LingoGuard');
    expect(imported.segments[1].source).toBe(
      'Please read [1]important terms[/1] carefully.'
    );
    expect(imported.segments[1].meta?.docxTags?.['1']).toContain('w:b');

    const translated: Segment[] = [
      { ...imported.segments[0], target: 'LingoGuard uygulamasına hoş geldiniz' },
      {
        ...imported.segments[1],
        target: 'Lütfen [1]önemli şartları[/1] dikkatlice okuyun.',
      },
    ];

    const saveRes = await exportOriginalFormat(
      makeProject(imported, translated),
      translated
    );
    expect(saveRes.saved).toBe(true);
    expect(capturedExports).toHaveLength(1);
    expect(capturedExports[0].filename).toBe('sozlesme-ceviri.docx');

    const exportedBytes = capturedExports[0].content as Uint8Array;
    expect(exportedBytes).toBeInstanceOf(Uint8Array);

    // Inspect exported word/document.xml directly for valid XML & preserved formatting
    const outZip = await JSZip.loadAsync(exportedBytes);
    const outDocXml = await outZip.file('word/document.xml')?.async('string');
    expect(outDocXml).toBeDefined();

    const parsedDoc = new DOMParser().parseFromString(
      outDocXml!,
      'application/xml'
    );
    expect(parsedDoc.querySelector('parsererror')).toBeNull();

    const paragraphs = Array.from(parsedDoc.getElementsByTagNameNS(WORD_NS, 'p'));
    expect(paragraphs).toHaveLength(2);
    const getParagraphText = (p: Element) =>
      Array.from(p.getElementsByTagNameNS(WORD_NS, 't'))
        .map((t) => t.textContent ?? '')
        .join('');
    expect(getParagraphText(paragraphs[0])).toBe(
      'LingoGuard uygulamasına hoş geldiniz'
    );
    expect(getParagraphText(paragraphs[1])).toBe(
      'Lütfen önemli şartları dikkatlice okuyun.'
    );

    // Bold run formatting is preserved on the tagged span
    const boldRuns = Array.from(
      paragraphs[1].getElementsByTagNameNS(WORD_NS, 'r')
    ).filter((r) => r.getElementsByTagNameNS(WORD_NS, 'b').length > 0);
    expect(boldRuns).toHaveLength(1);
    expect(boldRuns[0].textContent).toBe('önemli şartları');

    // Re-importing the exported .docx confirms full lossless round-trip
    const reimported = await importTranslationFile(
      makeBinaryFile(
        exportedBytes,
        capturedExports[0].filename,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      )
    );
    expect(reimported.segments[0].source).toBe(
      'LingoGuard uygulamasına hoş geldiniz'
    );
    expect(reimported.segments[1].source).toBe(
      'Lütfen [1]önemli şartları[/1] dikkatlice okuyun.'
    );
  });
});
