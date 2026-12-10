// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { runDeterministicQa } from '../../engine/deterministicQa';
import { buildPreTranslatePrompt } from '../../engine/geminiPreTranslate';
import { buildQaPrompt } from '../../engine/geminiQa';
import type { GlossaryTerm, Project, Segment, TmEntry } from '../../types/qa';
import { buildMqmHtmlReport, calculateMqmScore } from '../mqmUtils';
import { extractTags, maskTagsForNumberCheck } from '../tagUtils';
import { buildTbxXml, parseGlossaryTbx } from '../tbxUtils';
import { buildTmxXml, parseTmxXml } from '../tmxUtils';

function makeSegment(
  index: number,
  source: string,
  target: string,
  meta?: Segment['meta']
): Segment {
  return {
    id: `seg-${index}`,
    index,
    lineGroup: index - 1,
    source,
    target,
    meta,
  };
}

describe('tagUtils & deterministic QA engine', () => {
  it('extracts all supported tag kinds while ignoring Turkish percentages like %20', () => {
    const sample =
      'Merhaba [1]{user}[/1], {{org.name}} için <b>%1$s</b> indirim (%20) uygulandı\\nDetaylar: %d';
    const tags = extractTags(sample);

    expect(tags.map((t) => ({ tag: t.tag, kind: t.kind }))).toEqual([
      { tag: '[1]', kind: 'docx' },
      { tag: '{user}', kind: 'placeholder' },
      { tag: '[/1]', kind: 'docx' },
      { tag: '{{org.name}}', kind: 'placeholder' },
      { tag: '<b>', kind: 'html' },
      { tag: '%1$s', kind: 'printf' },
      { tag: '</b>', kind: 'html' },
      { tag: '\\n', kind: 'escape' },
      { tag: '%d', kind: 'printf' },
    ]);

    // Masking replaces tag digits so numbers inside tags do not look like standalone numbers
    const masked = maskTagsForNumberCheck('Item [1] has {0} errors out of 5.');
    expect(masked).not.toContain('[1]');
    expect(masked).not.toContain('{0}');
    expect(masked).toContain('5.');
  });

  it('detects missing and extra tags in QA while allowing valid reordered tags', () => {
    const segments: Segment[] = [
      // Missing {name} and </b>
      makeSegment(
        1,
        'Welcome <b>{name}</b> to LingoGuard.',
        'LingoGuard uygulamasına <b> hoş geldiniz.'
      ),
      // Extra %d tag
      makeSegment(2, 'Saved %s successfully.', '%s başarıyla %d kaydedildi.'),
      // Valid reordered tags (should pass with 0 tag_mismatch issues)
      makeSegment(
        3,
        '{count} files uploaded by {user}.',
        '{user} tarafından {count} dosya yüklendi.'
      ),
    ];

    const issues = runDeterministicQa(segments, []);
    const tagIssues = issues.filter((i) => i.category === 'tag_mismatch');

    expect(tagIssues).toHaveLength(2);
    expect(tagIssues[0].segmentIndex).toBe(1);
    expect(tagIssues[0].severity).toBe('critical');
    expect(tagIssues[0].description).toContain('{name}');
    expect(tagIssues[0].description).toContain('</b>');

    expect(tagIssues[1].segmentIndex).toBe(2);
    expect(tagIssues[1].severity).toBe('critical');
    expect(tagIssues[1].description).toContain('%d');
  });

  it('flags forbidden terms (including Turkish inflections) and core deterministic QA checks', () => {
    const glossary: GlossaryTerm[] = [
      {
        id: 'g-forbid-global',
        source: '',
        target: 'kliklemek',
        domain: 'Teknik',
        note: 'Bunun yerine "tıklamak" kullanın.',
        forbidden: true,
      },
      {
        id: 'g-forbid-soft',
        source: 'book',
        target: 'kitap',
        domain: 'Genel',
        forbidden: true,
      },
      {
        id: 'g-approved',
        source: 'dashboard',
        target: 'kontrol paneli',
        domain: 'Teknik',
      },
    ];

    const segments: Segment[] = [
      // Missing translation
      makeSegment(1, 'Untranslated line.', ''),
      // Global forbidden term + approved glossary violation
      makeSegment(
        2,
        'Open the dashboard and click submit.',
        'Ana ekranı açın ve göndermek için kliklemek gerekir.'
      ),
      // Source-scoped forbidden term with Turkish consonant softening (kitap -> kitabı)
      makeSegment(3, 'Open the book now.', 'Şimdi kitabı açın.'),
      // Number & date mismatch
      makeSegment(
        4,
        'Invoice dated May 14, 2026 totals 149.90 USD.',
        '15 Mayıs 2026 tarihli fatura toplamı 199,90 USD tutarındadır.'
      ),
      // Valid localized date & decimal number + approved glossary compliance
      makeSegment(
        5,
        'On May 14, 2026 the dashboard cost was 149.90 USD.',
        '14 Mayıs 2026 tarihinde kontrol paneli maliyeti 149,90 USD idi.'
      ),
      // Cross-segment inconsistency (same source as #6/#7, different target)
      makeSegment(6, 'Save changes', 'Değişiklikleri kaydet'),
      makeSegment(7, 'Save changes', 'Ayarları sakla'),
      // Subtitle CPS / line length limit violation
      makeSegment(
        8,
        'Short subtitle.',
        'Bu altyazı satırı kırk iki karakter sınırını belirgin şekilde aşan çok uzun bir metindir.',
        { durationSec: 1.5 }
      ),
    ];

    const issues = runDeterministicQa(segments, glossary);

    expect(
      issues.some(
        (i) => i.segmentIndex === 1 && i.category === 'missing_translation'
      )
    ).toBe(true);

    const forbiddenSeg2 = issues.find(
      (i) => i.segmentIndex === 2 && i.category === 'forbidden_term'
    );
    expect(forbiddenSeg2).toBeDefined();
    expect(forbiddenSeg2?.severity).toBe('critical');
    expect(forbiddenSeg2?.description).toContain('kliklemek');

    expect(
      issues.some(
        (i) => i.segmentIndex === 2 && i.category === 'glossary_violation'
      )
    ).toBe(true);

    expect(
      issues.some(
        (i) => i.segmentIndex === 3 && i.category === 'forbidden_term'
      )
    ).toBe(true);

    const seg4Issues = issues.filter(
      (i) => i.segmentIndex === 4 && i.category === 'number_date_mismatch'
    );
    expect(seg4Issues).toHaveLength(2); // 1 date mismatch + 1 number mismatch
    expect(seg4Issues.every((i) => Boolean(i.suggestedFix))).toBe(true);

    // Segment 5 should have zero issues
    expect(issues.filter((i) => i.segmentIndex === 5)).toHaveLength(0);

    // Inconsistency between #6 and #7
    expect(
      issues.some((i) => i.category === 'source_to_target_inconsistency')
    ).toBe(true);

    // Subtitle limit violation on #8
    expect(
      issues.some(
        (i) => i.segmentIndex === 8 && i.category === 'subtitle_limit'
      )
    ).toBe(true);
  });
});

describe('TMX, TBX, and MQM standards & __APP_VERSION__', () => {
  it('round-trips TMX XML export and import with __APP_VERSION__ header', () => {
    const entries: TmEntry[] = [
      {
        id: 1,
        source_text: 'Save & close <dialog>',
        target_text: 'Kaydet & kapat <pencere>',
        project_name: 'LingoGuard UI',
        created_at: 1700000000000,
        updated_at: 1700003600000,
      },
      {
        id: 2,
        source_text: 'Settings updated.',
        target_text: 'Ayarlar güncellendi.',
        project_name: 'Türkçe Modül',
        created_at: 1700000000000,
        updated_at: 1700007200000,
      },
    ];

    const tmxXml = buildTmxXml(entries, 'en-US', 'tr-TR');
    expect(__APP_VERSION__).toMatch(/^\d+\.\d+\.\d+/);
    expect(tmxXml).toContain(`creationtoolversion="${__APP_VERSION__}"`);

    const parsed = parseTmxXml(tmxXml);
    expect(parsed).toEqual([
      {
        source_text: 'Save & close <dialog>',
        target_text: 'Kaydet & kapat <pencere>',
        project_name: 'LingoGuard UI',
      },
      {
        source_text: 'Settings updated.',
        target_text: 'Ayarlar güncellendi.',
        project_name: 'Türkçe Modül',
      },
    ]);
  });

  it('round-trips TBX XML export and import preserving domains, notes, forbidden flags, and __APP_VERSION__', () => {
    const terms: GlossaryTerm[] = [
      {
        id: 'tbx-1',
        source: 'Translation Memory',
        target: 'Çeviri Belleği',
        domain: 'Teknik',
        note: 'Kısaltma olarak TM kullanılabilir.',
        forbidden: false,
      },
      {
        id: 'tbx-2',
        source: 'Cancel',
        target: 'Vazgeçmek',
        domain: 'Hukuk',
        note: 'Bunun yerine İptal kullanın.',
        forbidden: true,
      },
    ];

    const tbxXml = buildTbxXml(terms, 'en-US', 'tr-TR');
    expect(tbxXml).toContain(`Exported from LingoGuard v${__APP_VERSION__}`);
    expect(tbxXml).toContain('forbiddenTerm-admn-sts');

    const parsed = parseGlossaryTbx(tbxXml, 'en-US');
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      source: 'Translation Memory',
      target: 'Çeviri Belleği',
      domain: 'Teknik',
      note: 'Kısaltma olarak TM kullanılabilir.',
      forbidden: false,
    });
    expect(parsed[1]).toMatchObject({
      source: 'Cancel',
      target: 'Vazgeçmek',
      domain: 'Hukuk',
      note: 'Bunun yerine İptal kullanın.',
      forbidden: true,
    });
  });

  it('renders MQM HTML report with __APP_VERSION__ and computes accurate MQM verdicts', () => {
    const segments = [
      makeSegment(1, 'Hello world', 'Merhaba dünya'),
      makeSegment(2, 'Open file', ''),
    ];
    const issues = runDeterministicQa(segments, []);
    const summary = calculateMqmScore(segments, issues);

    // 1 critical issue = 5 penalty over wordFloor 100 => score 95.0 (pass)
    expect(summary.criticalCount).toBe(1);
    expect(summary.totalPenalty).toBe(5);
    expect(summary.score).toBe(95);
    expect(summary.verdict).toBe('pass');

    const project: Project = {
      id: 'p-mqm',
      name: 'Demo Proje',
      sourceText: '',
      targetText: '',
      glossaryText: '',
      segmentationMode: 'line',
      confirmedSegmentIds: { 'seg-1': true },
      updatedAt: Date.now(),
    };

    const html = buildMqmHtmlReport(project, segments, issues, 'EN', 'TR');
    expect(html).toContain(`LingoGuard v${__APP_VERSION__}`);
    expect(html).toContain('Demo Proje');
  });

  it('includes segment translator comment in Gemini pre-translate and QA prompts only when non-empty', () => {
    const baseSeg = makeSegment(1, 'Welcome back.', 'Tekrar hoş geldin.');
    const emptyCommentSeg: Segment = { ...baseSeg, comment: '   ' };
    const commentedSeg: Segment = {
      ...baseSeg,
      comment: 'Resmi hitap ("hoş geldiniz") kullanılmalı.',
    };

    const prePromptWithout = buildPreTranslatePrompt({
      current: baseSeg,
      prevSeg: null,
      nextSeg: null,
      glossaryTerms: [],
      srcLangLabel: 'İngilizce (EN)',
      tgtLangLabel: 'Türkçe (TR)',
    });
    const prePromptWhitespace = buildPreTranslatePrompt({
      current: emptyCommentSeg,
      prevSeg: null,
      nextSeg: null,
      glossaryTerms: [],
      srcLangLabel: 'İngilizce (EN)',
      tgtLangLabel: 'Türkçe (TR)',
    });
    const prePromptWith = buildPreTranslatePrompt({
      current: commentedSeg,
      prevSeg: null,
      nextSeg: null,
      glossaryTerms: [],
      srcLangLabel: 'İngilizce (EN)',
      tgtLangLabel: 'Türkçe (TR)',
    });

    expect(prePromptWithout).not.toContain('Çevirmen Notu / Bağlam');
    expect(prePromptWhitespace).toBe(prePromptWithout);
    expect(prePromptWith).toContain(
      'Çevirmen Notu / Bağlam: Resmi hitap ("hoş geldiniz") kullanılmalı.'
    );

    const qaPromptWithout = buildQaPrompt(
      [baseSeg],
      '',
      'EN',
      'TR',
      'İngilizce (EN)',
      'Türkçe (TR)'
    );
    const qaPromptWhitespace = buildQaPrompt(
      [emptyCommentSeg],
      '',
      'EN',
      'TR',
      'İngilizce (EN)',
      'Türkçe (TR)'
    );
    const qaPromptWith = buildQaPrompt(
      [commentedSeg],
      '',
      'EN',
      'TR',
      'İngilizce (EN)',
      'Türkçe (TR)'
    );

    expect(qaPromptWithout).not.toContain('Çevirmen Notu / Bağlam');
    expect(qaPromptWhitespace).toBe(qaPromptWithout);
    expect(qaPromptWith).toContain('Çevirmen Notu / Bağlam:');
    expect(qaPromptWith).toContain(
      '- Segment #1: Resmi hitap ("hoş geldiniz") kullanılmalı.'
    );
  });
});
