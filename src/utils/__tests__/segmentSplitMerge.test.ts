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
  exportOriginalFormat,
  importTranslationFile,
  type ImportedProjectPayload,
} from '../fileFormats';
import { buildSegments } from '../segmenter';
import {
  canMergeWithNext,
  canSplitSegment,
  commitSplitOrMergeToProject,
  findSmartSplitPosition,
  mergeSegments,
  previewSplitSegment,
  splitSegmentAt,
} from '../segmentSplitMerge';

const WORD_NS =
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

function makePlainProject(
  sourceText: string,
  targetText = '',
  confirmedSegmentIds: Record<string, boolean> = {}
): { project: Project; segments: Segment[] } {
  const segments = buildSegments(sourceText, targetText, 'line');
  const project: Project = {
    id: 'plain-proj-1',
    name: 'Düz Metin Projesi',
    sourceText,
    targetText,
    glossaryText: '',
    segmentationMode: 'line',
    confirmedSegmentIds,
    aiTranslatedSegmentIds: {},
    updatedAt: Date.now(),
  };
  return { project, segments };
}

function makeImportedProject(
  imported: ImportedProjectPayload,
  segments: Segment[]
): Project {
  return {
    id: 'imported-proj-1',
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

function makeTextFile(
  content: string,
  name: string,
  type = 'text/plain'
): File {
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

async function createMinimalDocxBytes(
  documentXml: string
): Promise<Uint8Array> {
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

describe('segmentSplitMerge — 1. Plain text split & merge', () => {
  it('splits a plain-text segment keeping target in Part 1 and merges it back cleanly', () => {
    const { segments } = makePlainProject(
      'Zero line.\nWelcome to LingoGuard. Please check your settings.\nThird line.',
      'Sıfırıncı satır.\nLingoGuard uygulamasına hoş geldiniz. Lütfen ayarlarınızı kontrol edin.\nÜçüncü satır.'
    );

    expect(segments).toHaveLength(3);
    const untouchedFirstRef = segments[0];

    const smartPos = findSmartSplitPosition(segments[1].source);
    expect(segments[1].source.slice(0, smartPos).trim()).toBe(
      'Welcome to LingoGuard.'
    );
    expect(segments[1].source.slice(smartPos).trim()).toBe(
      'Please check your settings.'
    );

    // Split without targetSplitPos -> keeps target on Part 1, Part 2 target starts empty
    const afterSplit = splitSegmentAt(segments, 1, smartPos);
    expect(afterSplit).toHaveLength(4);
    // Preceding untouched segment preserves exact object identity for React.memo O(1)
    expect(afterSplit[0]).toBe(untouchedFirstRef);

    expect(afterSplit[1].id).toBe(segments[1].id);
    expect(afterSplit[2].id).not.toBe(segments[1].id);
    expect(new Set(afterSplit.map((s) => s.id)).size).toBe(4);
    expect(afterSplit.map((s) => s.index)).toEqual([1, 2, 3, 4]);

    expect(afterSplit[1].source).toBe('Welcome to LingoGuard.');
    expect(afterSplit[2].source).toBe('Please check your settings.');
    expect(afterSplit[1].target).toBe(segments[1].target);
    expect(afterSplit[2].target).toBe('');

    // Re-merge restores original text without trailing space from empty Part 2 target
    const remerged = mergeSegments(afterSplit, 1);
    expect(remerged).toHaveLength(3);
    expect(remerged[0]).toBe(untouchedFirstRef);
    expect(remerged.map((s) => s.index)).toEqual([1, 2, 3]);
    expect(remerged[1].source).toBe(
      'Welcome to LingoGuard. Please check your settings.'
    );
    expect(remerged[1].target).toBe(segments[1].target);
  });

  it('splits both source and target when targetSplitPos is provided and rejects empty halves', () => {
    const { segments } = makePlainProject(
      'Save the file. Close the window.',
      'Dosyayı kaydedin. Pencereyi kapatın.'
    );

    const srcPos = findSmartSplitPosition(segments[0].source);
    const tgtPos = findSmartSplitPosition(segments[0].target);

    const split = splitSegmentAt(segments, 0, srcPos, tgtPos);
    expect(split).toHaveLength(2);
    expect(split[0].source).toBe('Save the file.');
    expect(split[0].target).toBe('Dosyayı kaydedin.');
    expect(split[1].source).toBe('Close the window.');
    expect(split[1].target).toBe('Pencereyi kapatın.');

    // Splitting at start/end or whitespace-only side is rejected
    expect(previewSplitSegment(segments[0], 0).valid).toBe(false);
    expect(
      previewSplitSegment(segments[0], segments[0].source.length).valid
    ).toBe(false);
    expect(() => splitSegmentAt(segments, 0, 0)).toThrow();
    expect(() =>
      splitSegmentAt(segments, 0, segments[0].source.length)
    ).toThrow();
  });

  it('computes smart split positions across sentences, line breaks, abbreviations, and word boundaries', () => {
    // Line break priority
    const multiline = 'First line\nSecond line';
    const nlPos = findSmartSplitPosition(multiline);
    expect(multiline.slice(0, nlPos).trim()).toBe('First line');
    expect(multiline.slice(nlPos).trim()).toBe('Second line');

    // Skips "Dr." abbreviation in favor of real sentence end
    const withAbbrev = 'Ask Dr. Smith today. Then send the report.';
    const abbrevPos = findSmartSplitPosition(withAbbrev);
    expect(withAbbrev.slice(0, abbrevPos).trim()).toBe('Ask Dr. Smith today.');
    expect(withAbbrev.slice(abbrevPos).trim()).toBe('Then send the report.');

    // Falls back to central word boundary when no sentence punctuation exists
    const clause = 'Open the project settings panel now';
    const wordPos = findSmartSplitPosition(clause);
    expect(clause.slice(0, wordPos).trim().length).toBeGreaterThan(0);
    expect(clause.slice(wordPos).trim().length).toBeGreaterThan(0);
  });
});

describe('segmentSplitMerge — 2. Lock & filter / non-consecutive protections', () => {
  it('blocks splitting and merging when a segment is locked or too short', () => {
    const { segments } = makePlainProject(
      'First segment.\nSecond segment.\nThird segment.'
    );
    const withLock: Segment[] = [
      segments[0],
      { ...segments[1], locked: true },
      segments[2],
    ];

    // Segment #2 is locked -> cannot split #2, cannot merge #1+#2, cannot merge #2+#3
    expect(canSplitSegment(withLock[0])).toBe(true);
    expect(canSplitSegment(withLock[1])).toBe(false);
    expect(canSplitSegment({ ...withLock[0], source: ' A ' })).toBe(false);
    expect(() => splitSegmentAt(withLock, 1, 5)).toThrow(/kilitli/i);

    const merge12 = canMergeWithNext(withLock, 0);
    expect(merge12.canMerge).toBe(false);
    expect(merge12.reason).toMatch(/kilitli/i);

    const merge23 = canMergeWithNext(withLock, 1);
    expect(merge23.canMerge).toBe(false);
    expect(merge23.reason).toMatch(/kilitli/i);

    // Last segment cannot merge with next
    const mergeLast = canMergeWithNext(withLock, 2);
    expect(mergeLast.canMerge).toBe(false);
    expect(mergeLast.reason).toBeTruthy();

    expect(() => mergeSegments(withLock, 0)).toThrow(/kilitli/i);
    expect(() => mergeSegments(withLock, 1)).toThrow(/kilitli/i);
  });

  it('blocks merging non-consecutive rows when an editor filter or search hides intermediate segments', () => {
    const { segments } = makePlainProject(
      'Row one.\nRow two.\nRow three.',
      '\nÇevrildi.\n'
    );

    // Simulate filtering for empty targets: visible rows are #1 and #3 (#2 is hidden)
    const filteredEmptyRows = segments.filter((s) => s.target.trim() === '');
    expect(filteredEmptyRows.map((s) => s.index)).toEqual([1, 3]);

    // Case A: Passing filtered slice directly detects non-consecutive display indices (#1 and #3)
    const sliceCheck = canMergeWithNext(filteredEmptyRows, 0);
    expect(sliceCheck.canMerge).toBe(false);
    expect(sliceCheck.reason).toMatch(/ardışık/i);
    expect(() => mergeSegments(filteredEmptyRows, 0)).toThrow(/ardışık/i);

    // Case B: Passing full array + UI's nextVisibleSegmentId (#3 instead of real neighbor #2)
    const uiFilteredCheck = canMergeWithNext(segments, 0, {
      nextVisibleSegmentId: filteredEmptyRows[1].id,
    });
    expect(uiFilteredCheck.canMerge).toBe(false);
    expect(uiFilteredCheck.reason).toMatch(/filtre/i);

    // Case C: When two filtered rows ARE genuinely consecutive (#1 and #2 both visible), merge is allowed
    const trulyAdjacentCheck = canMergeWithNext(segments, 0, {
      nextVisibleSegmentId: segments[1].id,
    });
    expect(trulyAdjacentCheck.canMerge).toBe(true);
  });
});

describe('segmentSplitMerge — 3. Comments, draft status reset & SQLite serialization', () => {
  it('preserves comment on Part 1 during split, joins comments newline-separated on merge, and resets status to draft', () => {
    const { project, segments } = makePlainProject(
      'Alpha sentence. Beta sentence.\nGamma sentence.\nDelta sentence.',
      'Alfa cümlesi. Beta cümlesi.\nGama cümlesi.\nDelta cümlesi.'
    );

    const commentedSegments: Segment[] = [
      { ...segments[0], comment: 'Müşteri terim notu 1' },
      { ...segments[1], comment: 'Redaktör notu 2' },
      segments[2],
    ];

    const seededProject: Project = {
      ...project,
      confirmedSegmentIds: {
        [commentedSegments[0].id]: true,
        [commentedSegments[1].id]: true,
        [commentedSegments[2].id]: true,
      },
      aiTranslatedSegmentIds: {
        [commentedSegments[0].id]: true,
      },
    };

    // 1. Split segment #1
    const splitPos = findSmartSplitPosition(commentedSegments[0].source);
    const afterSplit = splitSegmentAt(commentedSegments, 0, splitPos);
    expect(afterSplit[0].comment).toBe('Müşteri terim notu 1');
    expect(afterSplit[1].comment).toBeUndefined();

    const projAfterSplit = commitSplitOrMergeToProject(
      seededProject,
      afterSplit,
      [afterSplit[0].id, afterSplit[1].id]
    );
    // Split parts return to draft, while untouched segment #3 remains confirmed
    expect(projAfterSplit.confirmedSegmentIds[afterSplit[0].id]).toBeUndefined();
    expect(projAfterSplit.confirmedSegmentIds[afterSplit[1].id]).toBeUndefined();
    expect(
      projAfterSplit.aiTranslatedSegmentIds?.[afterSplit[0].id]
    ).toBeUndefined();
    expect(projAfterSplit.confirmedSegmentIds[commentedSegments[2].id]).toBe(
      true
    );

    // 2. Re-merge Part 1 & Part 2, then merge with former segment #2 (which also has a comment)
    const reunited = mergeSegments(afterSplit, 0);
    expect(reunited[0].comment).toBe('Müşteri terim notu 1');

    const mergedWithSecond = mergeSegments(reunited, 0);
    expect(mergedWithSecond[0].comment).toBe(
      'Müşteri terim notu 1\nRedaktör notu 2'
    );

    const projAfterMerge = commitSplitOrMergeToProject(
      projAfterSplit,
      mergedWithSecond,
      [mergedWithSecond[0].id],
      [reunited[1].id]
    );
    expect(
      projAfterMerge.confirmedSegmentIds[mergedWithSecond[0].id]
    ).toBeUndefined();
    expect(projAfterMerge.confirmedSegmentIds[reunited[1].id]).toBeUndefined();
    expect(projAfterMerge.confirmedSegmentIds[commentedSegments[2].id]).toBe(
      true
    );

    // Verify full JSON round-trip (as stored in SQLite projects.data_json)
    const persistedJson = JSON.stringify(projAfterMerge);
    const hydrated = JSON.parse(persistedJson) as Project;
    expect(hydrated.structuredSegments).toHaveLength(2);
    expect(hydrated.structuredSegments?.[0].comment).toBe(
      'Müşteri terim notu 1\nRedaktör notu 2'
    );
  });
});

describe('segmentSplitMerge — 4. Format round-trip tests (.docx, .srt, .xliff, .json)', () => {
  beforeEach(() => {
    capturedExports.length = 0;
  });

  it('round-trips .docx when a paragraph is split into 2 parts, translated separately, and exported', async () => {
    const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${WORD_NS}">
  <w:body>
    <w:p>
      <w:r><w:t xml:space="preserve">First sentence with </w:t></w:r>
      <w:r><w:rPr><w:b/></w:rPr><w:t>bold emphasis</w:t></w:r>
      <w:r><w:t>. Second sentence in same paragraph.</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t>Footer paragraph stays intact.</w:t></w:r>
    </w:p>
  </w:body>
</w:document>`;

    const docxBytes = await createMinimalDocxBytes(docXml);
    const imported = await importTranslationFile(
      makeBinaryFile(
        docxBytes,
        'split-test.docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      )
    );

    expect(imported.segments).toHaveLength(2);
    const splitPos = findSmartSplitPosition(imported.segments[0].source);
    const splitSegs = splitSegmentAt(imported.segments, 0, splitPos);
    expect(splitSegs).toHaveLength(3);

    // Translate the two split halves independently + translate paragraph 2
    const translated: Segment[] = [
      {
        ...splitSegs[0],
        target: '[1]Kalın vurgulu[/1] birinci cümle.',
      },
      {
        ...splitSegs[1],
        target: 'Aynı paragraftaki ikinci cümle.',
      },
      {
        ...splitSegs[2],
        target: 'Alt bilgi paragrafı korundu.',
      },
    ];

    await exportOriginalFormat(
      makeImportedProject(imported, translated),
      translated
    );
    expect(capturedExports).toHaveLength(1);

    const outZip = await JSZip.loadAsync(
      capturedExports[0].content as Uint8Array
    );
    const outXml = await outZip.file('word/document.xml')!.async('string');
    const parsedDoc = new DOMParser().parseFromString(
      outXml,
      'application/xml'
    );
    expect(parsedDoc.querySelector('parsererror')).toBeNull();

    const paragraphs = Array.from(parsedDoc.getElementsByTagNameNS(WORD_NS, 'p'));
    expect(paragraphs).toHaveLength(2);

    const getPText = (p: Element) =>
      Array.from(p.getElementsByTagNameNS(WORD_NS, 't'))
        .map((t) => t.textContent ?? '')
        .join('');

    expect(getPText(paragraphs[0])).toBe(
      'Kalın vurgulu birinci cümle. Aynı paragraftaki ikinci cümle.'
    );
    expect(getPText(paragraphs[1])).toBe('Alt bilgi paragrafı korundu.');

    // Inline bold run inside the split & recombined paragraph is preserved
    const boldRuns = Array.from(
      paragraphs[0].getElementsByTagNameNS(WORD_NS, 'r')
    ).filter((r) => r.getElementsByTagNameNS(WORD_NS, 'b').length > 0);
    expect(boldRuns).toHaveLength(1);
    expect(boldRuns[0].textContent).toBe('Kalın vurgulu');
  });

  it('round-trips .docx when two consecutive paragraphs are merged, translated, and exported without index shift', async () => {
    const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${WORD_NS}">
  <w:body>
    <w:p><w:r><w:t>Part A of heading.</w:t></w:r></w:p>
    <w:p><w:r><w:t>Part B of heading.</w:t></w:r></w:p>
    <w:p><w:r><w:t>Final third paragraph.</w:t></w:r></w:p>
  </w:body>
</w:document>`;

    const docxBytes = await createMinimalDocxBytes(docXml);
    const imported = await importTranslationFile(
      makeBinaryFile(
        docxBytes,
        'merge-test.docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      )
    );

    expect(imported.segments).toHaveLength(3);
    expect(canMergeWithNext(imported.segments, 0, 'docx').canMerge).toBe(true);

    const mergedSegs = mergeSegments(imported.segments, 0, 'docx');
    expect(mergedSegs).toHaveLength(2);
    expect(mergedSegs[0].source).toBe('Part A of heading. Part B of heading.');

    const translated: Segment[] = [
      { ...mergedSegs[0], target: 'Başlığın birleştirilmiş A ve B tam çevirisi.' },
      { ...mergedSegs[1], target: 'Üçüncü son paragraf.' },
    ];

    await exportOriginalFormat(
      makeImportedProject(imported, translated),
      translated
    );
    expect(capturedExports).toHaveLength(1);

    const outZip = await JSZip.loadAsync(
      capturedExports[0].content as Uint8Array
    );
    const outXml = await outZip.file('word/document.xml')!.async('string');
    const parsedDoc = new DOMParser().parseFromString(
      outXml,
      'application/xml'
    );
    expect(parsedDoc.querySelector('parsererror')).toBeNull();

    const paragraphs = Array.from(parsedDoc.getElementsByTagNameNS(WORD_NS, 'p'));
    expect(paragraphs).toHaveLength(2);

    const getPText = (p: Element) =>
      Array.from(p.getElementsByTagNameNS(WORD_NS, 't'))
        .map((t) => t.textContent ?? '')
        .join('');

    expect(getPText(paragraphs[0])).toBe(
      'Başlığın birleştirilmiş A ve B tam çevirisi.'
    );
    expect(getPText(paragraphs[1])).toBe('Üçüncü son paragraf.');
  });

  it('preserves colliding inline DOCX tags ([1] bold + [1] italic) and OOXML <w:tc> table cell schema when merging paragraphs', async () => {
    const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${WORD_NS}">
  <w:body>
    <w:p>
      <w:r><w:t xml:space="preserve">Read </w:t></w:r>
      <w:r><w:rPr><w:b/></w:rPr><w:t>Section A</w:t></w:r>
    </w:p>
    <w:tbl>
      <w:tr>
        <w:tc>
          <w:p>
            <w:r><w:t xml:space="preserve">and </w:t></w:r>
            <w:r><w:rPr><w:i/></w:rPr><w:t>Note B</w:t></w:r>
          </w:p>
        </w:tc>
      </w:tr>
    </w:tbl>
  </w:body>
</w:document>`;

    const docxBytes = await createMinimalDocxBytes(docXml);
    const imported = await importTranslationFile(
      makeBinaryFile(
        docxBytes,
        'table-merge.docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      )
    );

    expect(imported.segments).toHaveLength(2);
    // Both paragraphs originally use tag [1] for different styles (<w:b/> vs <w:i/>)
    expect(imported.segments[0].source).toBe('Read [1]Section A[/1]');
    expect(imported.segments[1].source).toBe('and [1]Note B[/1]');

    const merged = mergeSegments(imported.segments, 0, 'docx');
    expect(merged).toHaveLength(1);
    expect(merged[0].source).toBe('Read [1]Section A[/1] and [2]Note B[/2]');

    const translated: Segment[] = [
      {
        ...merged[0],
        target: '[1]Bölüm A[/1] ve [2]Not B[/2] metnini okuyun',
      },
    ];

    await exportOriginalFormat(
      makeImportedProject(imported, translated),
      translated
    );

    const outZip = await JSZip.loadAsync(
      capturedExports[0].content as Uint8Array
    );
    const outXml = await outZip.file('word/document.xml')!.async('string');
    const parsedDoc = new DOMParser().parseFromString(
      outXml,
      'application/xml'
    );
    expect(parsedDoc.querySelector('parsererror')).toBeNull();

    // Table cell <w:tc> must still contain an empty <w:p> so OOXML remains strictly valid
    const tcEl = parsedDoc.getElementsByTagNameNS(WORD_NS, 'tc')[0];
    expect(tcEl.getElementsByTagNameNS(WORD_NS, 'p')).toHaveLength(1);

    const p0 = parsedDoc.getElementsByTagNameNS(WORD_NS, 'p')[0];
    const boldRuns = Array.from(p0.getElementsByTagNameNS(WORD_NS, 'r')).filter(
      (r) => r.getElementsByTagNameNS(WORD_NS, 'b').length > 0
    );
    const italicRuns = Array.from(
      p0.getElementsByTagNameNS(WORD_NS, 'r')
    ).filter((r) => r.getElementsByTagNameNS(WORD_NS, 'i').length > 0);
    expect(boldRuns[0]?.textContent).toBe('Bölüm A');
    expect(italicRuns[0]?.textContent).toBe('Not B');
  });

  it('round-trips XLIFF 2.0 (.xliff) split segments into their original <unit>/<segment>', async () => {
    const rawXliff20 = `<?xml version="1.0" encoding="UTF-8"?>
<xliff version="2.0" xmlns="urn:oasis:names:tc:xliff:document:2.0" srcLang="en" trgLang="tr">
  <file id="f1">
    <unit id="u1">
      <segment>
        <source>Upload complete. Check the report.</source>
      </segment>
    </unit>
    <unit id="u2">
      <segment>
        <source>Close</source>
      </segment>
    </unit>
  </file>
</xliff>`;

    const imported = await importTranslationFile(
      makeTextFile(rawXliff20, 'v2.xliff', 'application/xml')
    );
    expect(canMergeWithNext(imported.segments, 0, 'xliff').canMerge).toBe(
      false
    );

    const splitSegs = splitSegmentAt(
      imported.segments,
      0,
      findSmartSplitPosition(imported.segments[0].source)
    );
    const translated: Segment[] = [
      { ...splitSegs[0], target: 'Yükleme tamamlandı.' },
      { ...splitSegs[1], target: 'Raporu inceleyin.' },
      { ...splitSegs[2], target: 'Kapat' },
    ];

    await exportOriginalFormat(
      makeImportedProject(imported, translated),
      translated
    );
    const reimported = await importTranslationFile(
      makeTextFile(
        capturedExports[0].content as string,
        'v2-ceviri.xliff',
        'application/xml'
      )
    );
    expect(reimported.segments).toHaveLength(2);
    expect(reimported.segments[0].target).toBe(
      'Yükleme tamamlandı. Raporu inceleyin.'
    );
    expect(reimported.segments[1].target).toBe('Kapat');
  });

  it('round-trips .srt for both split cues (preserving timecode) and merged cues (start1 --> end2 & sequential numbering)', async () => {
    const rawSrt = [
      '1',
      '00:00:01,000 --> 00:00:04,000',
      'Wait a moment. Listen carefully.',
      '',
      '2',
      '00:00:05,000 --> 00:00:07,500',
      'The door is opening,',
      '',
      '3',
      '00:00:08,000 --> 00:00:10,500',
      'step inside quickly!',
      '',
    ].join('\r\n');

    const imported = await importTranslationFile(
      makeTextFile(rawSrt, 'scene.srt')
    );
    expect(imported.segments).toHaveLength(3);

    // 1. Split Cue #1 into 2 parts & export -> Cue #1 keeps 00:00:01,000 --> 00:00:04,000
    const splitCue1 = splitSegmentAt(
      imported.segments,
      0,
      findSmartSplitPosition(imported.segments[0].source)
    );
    expect(splitCue1).toHaveLength(4);

    // 2. Merge Cue #2 and Cue #3 (now at indices 2 and 3) -> 00:00:05,000 --> 00:00:10,500 (5.5s)
    const afterSplitAndMerge = mergeSegments(splitCue1, 2, 'srt');
    expect(afterSplitAndMerge).toHaveLength(3);
    expect(afterSplitAndMerge[2].meta).toMatchObject({
      startTime: '00:00:05,000',
      endTime: '00:00:10,500',
      durationSec: 5.5,
    });

    const translated: Segment[] = [
      { ...afterSplitAndMerge[0], target: 'Bir saniye bekle.' },
      { ...afterSplitAndMerge[1], target: 'Dikkatle dinle.' },
      {
        ...afterSplitAndMerge[2],
        target: 'Kapı açılıyor, hemen içeri gir!',
      },
    ];

    await exportOriginalFormat(
      makeImportedProject(imported, translated),
      translated
    );
    expect(capturedExports).toHaveLength(1);

    const exportedSrt = capturedExports[0].content as string;
    const reimported = await importTranslationFile(
      makeTextFile(exportedSrt, 'scene-ceviri.srt')
    );

    // Cue 1 (recombined from split) + Cue 2 (merged from old cues 2 & 3) => 2 sequential cues (1, 2)
    expect(reimported.segments).toHaveLength(2);
    expect(reimported.segments[0]).toMatchObject({
      source: 'Bir saniye bekle. Dikkatle dinle.',
      meta: {
        srtIndex: 1,
        startTime: '00:00:01,000',
        endTime: '00:00:04,000',
        durationSec: 3,
      },
    });
    expect(reimported.segments[1]).toMatchObject({
      source: 'Kapı açılıyor, hemen içeri gir!',
      meta: {
        srtIndex: 2,
        startTime: '00:00:05,000',
        endTime: '00:00:10,500',
        durationSec: 5.5,
      },
    });
  });

  it('round-trips split .json keys cleanly while blocking cross-key merges', async () => {
    const rawJson = JSON.stringify(
      {
        onboarding: {
          intro: 'Welcome aboard. Start your first check.',
          cta: 'Run QA',
        },
        version: 1,
      },
      null,
      2
    );

    const imported = await importTranslationFile(
      makeTextFile(rawJson, 'tr.json', 'application/json')
    );
    expect(imported.segments).toHaveLength(2);

    // Merging across two different JSON keys ("onboarding.intro" vs "onboarding.cta") MUST be blocked
    const crossKeyCheck = canMergeWithNext(imported.segments, 0, 'json');
    expect(crossKeyCheck.canMerge).toBe(false);
    expect(crossKeyCheck.reason).toContain('onboarding.intro');
    expect(crossKeyCheck.reason).toContain('onboarding.cta');
    expect(() => mergeSegments(imported.segments, 0, 'json')).toThrow(/JSON/);

    // Splitting a single JSON key ("onboarding.intro") into 2 parts & translating both separately
    const splitSegs = splitSegmentAt(
      imported.segments,
      0,
      findSmartSplitPosition(imported.segments[0].source)
    );
    expect(splitSegs).toHaveLength(3);

    // Same-key split parts CAN be merged back if desired, while Part 2 + "onboarding.cta" is STILL blocked
    expect(canMergeWithNext(splitSegs, 0, 'json').canMerge).toBe(true);
    expect(canMergeWithNext(splitSegs, 1, 'json').canMerge).toBe(false);

    const translated: Segment[] = [
      { ...splitSegs[0], target: 'Aramıza hoş geldiniz.' },
      { ...splitSegs[1], target: 'İlk denetiminizi başlatın.' },
      { ...splitSegs[2], target: 'QA Çalıştır' },
    ];

    await exportOriginalFormat(
      makeImportedProject(imported, translated),
      translated
    );
    const parsedOut = JSON.parse(capturedExports[0].content as string) as {
      onboarding: { intro: string; cta: string };
      version: number;
    };

    expect(parsedOut.onboarding.intro).toBe(
      'Aramıza hoş geldiniz. İlk denetiminizi başlatın.'
    );
    expect(parsedOut.onboarding.cta).toBe('QA Çalıştır');
    expect(parsedOut.version).toBe(1);
  });

  it('round-trips split .xliff units cleanly while blocking cross-unit merges (plus PO boundary guard)', async () => {
    const rawXliff = `<?xml version="1.0" encoding="UTF-8"?>
<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">
  <file original="app.ts" source-language="en-US" target-language="tr-TR" datatype="plaintext">
    <body>
      <trans-unit id="u_banner">
        <source>System update complete. Restart to apply.</source>
      </trans-unit>
      <trans-unit id="u_button">
        <source>Restart Now</source>
      </trans-unit>
    </body>
  </file>
</xliff>`;

    const imported = await importTranslationFile(
      makeTextFile(rawXliff, 'messages.xlf', 'application/xml')
    );
    expect(imported.segments).toHaveLength(2);

    // Merging across different XLIFF trans-units ("u_banner" vs "u_button") MUST be blocked
    const crossUnitCheck = canMergeWithNext(imported.segments, 0, 'xliff');
    expect(crossUnitCheck.canMerge).toBe(false);
    expect(crossUnitCheck.reason).toContain('u_banner');
    expect(crossUnitCheck.reason).toContain('u_button');
    expect(() => mergeSegments(imported.segments, 0, 'xliff')).toThrow(/XLIFF/);

    // Split "u_banner" into 2 sub-segments, translate separately, and export
    const splitSegs = splitSegmentAt(
      imported.segments,
      0,
      findSmartSplitPosition(imported.segments[0].source)
    );
    expect(splitSegs).toHaveLength(3);
    expect(canMergeWithNext(splitSegs, 0, 'xliff').canMerge).toBe(true);
    expect(canMergeWithNext(splitSegs, 1, 'xliff').canMerge).toBe(false);

    const translated: Segment[] = [
      { ...splitSegs[0], target: 'Sistem güncellemesi tamamlandı.' },
      { ...splitSegs[1], target: 'Uygulamak için yeniden başlatın.' },
      { ...splitSegs[2], target: 'Şimdi Yeniden Başlat' },
    ];

    await exportOriginalFormat(
      makeImportedProject(imported, translated),
      translated
    );
    const exportedXml = capturedExports[0].content as string;
    const reimported = await importTranslationFile(
      makeTextFile(exportedXml, 'messages-ceviri.xlf', 'application/xml')
    );

    expect(reimported.segments).toHaveLength(2);
    expect(reimported.segments[0]).toMatchObject({
      source: 'System update complete. Restart to apply.',
      target:
        'Sistem güncellemesi tamamlandı. Uygulamak için yeniden başlatın.',
      meta: { unitId: 'u_banner' },
    });
    expect(reimported.segments[1]).toMatchObject({
      source: 'Restart Now',
      target: 'Şimdi Yeniden Başlat',
      meta: { unitId: 'u_button' },
    });

    // PO unit boundary protection check
    const poSegs: Segment[] = [
      {
        id: 'po-1',
        index: 1,
        lineGroup: 0,
        source: 'File',
        target: 'Dosya',
        meta: { poMsgId: 'menu.file' },
      },
      {
        id: 'po-2',
        index: 2,
        lineGroup: 1,
        source: 'Edit',
        target: 'Düzenle',
        meta: { poMsgId: 'menu.edit' },
      },
    ];
    expect(canMergeWithNext(poSegs, 0, 'po').canMerge).toBe(false);
  });
});
