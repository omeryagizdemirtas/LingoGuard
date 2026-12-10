import { describe, expect, it } from 'vitest';
import type { GlossaryTerm } from '../../types/qa';
import {
  compileAutoSuggestGlossary,
  computeAutoSuggestions,
  extractActiveToken,
} from '../autoSuggest';

function makeTerm(
  id: string,
  source: string,
  target: string,
  extra?: Partial<GlossaryTerm>
): GlossaryTerm {
  return {
    id,
    source,
    target,
    domain: 'Teknik',
    ...extra,
  };
}

describe('autoSuggest', () => {
  it('prioritizes in-context terms before general glossary and caps at 8 deduplicated suggestions', () => {
    const terms: GlossaryTerm[] = [
      // General glossary terms (source not present in active segment)
      makeTerm('g1', 'alpha', 'sistem analizi'),
      makeTerm('g2', 'beta', 'sistem mimarisi'),
      makeTerm('g3', 'gamma', 'sistem günlüğü'),
      makeTerm('g4', 'delta', 'sistem yöneticisi'),
      makeTerm('g5', 'epsilon', 'sistem çekirdeği'),
      makeTerm('g6', 'zeta', 'sistem ayarları'),
      makeTerm('g7', 'eta', 'sistem yedekleme'),
      makeTerm('g8', 'theta', 'sistem izleme'),
      makeTerm('g9', 'iota', 'sistem güvenliği'),
      // Duplicate target with different casing (should be deduplicated)
      makeTerm('g-dup', 'kappa', 'Sistem Analizi'),
      // In-context terms (source IS present in active segment)
      makeTerm('c1', 'system error', 'sistem hatası'),
      makeTerm('c2', 'system panel', 'sistem paneli'),
      // Duplicate in-context target
      makeTerm('c1-dup', 'system error', 'Sistem Hatası'),
    ];

    const compiled = compileAutoSuggestGlossary(terms);
    const result = computeAutoSuggestions({
      source: 'The system panel reported a system error.',
      target: 'si',
      caretPos: 2,
      glossary: compiled,
      manual: false,
    });

    expect(result.items.length).toBe(8);

    // First two items must be the in-context terms (Terim), ahead of general glossary (Sözlük)
    expect(result.items[0].category).toBe('context_term');
    expect(result.items[0].badgeLabel).toBe('Terim');
    expect(result.items[1].category).toBe('context_term');
    expect(result.items[1].badgeLabel).toBe('Terim');

    const firstGeneralIdx = result.items.findIndex(
      (item) => item.category === 'glossary'
    );
    expect(firstGeneralIdx).toBe(2);

    // All remaining slots are general glossary entries
    for (let i = firstGeneralIdx; i < result.items.length; i++) {
      expect(result.items[i].category).toBe('glossary');
      expect(result.items[i].badgeLabel).toBe('Sözlük');
    }

    // Deduplication check (case-insensitive Turkish lower)
    const normalizedTexts = result.items.map((item) =>
      item.text.toLocaleLowerCase('tr-TR')
    );
    expect(new Set(normalizedTexts).size).toBe(result.items.length);
  });

  it('supports Turkish character-sensitive matching (İ/ı, çğıöşü)', () => {
    const terms: GlossaryTerm[] = [
      makeTerm('t1', 'process', 'İşlem'),
      makeTerm('t2', 'content', 'İçerik'),
      makeTerm('t3', 'heat', 'Isı'),
      makeTerm('t4', 'encryption', 'Şifreleme'),
      makeTerm('t5', 'learning', 'Öğrenme'),
    ];
    const compiled = compileAutoSuggestGlossary(terms);

    // Dotted 'i' / 'İ' must match 'İşlem' and NOT 'Isı'
    const dottedLower = computeAutoSuggestions({
      source: 'Start the process now.',
      target: 'iş',
      caretPos: 2,
      glossary: compiled,
      manual: false,
    });
    expect(dottedLower.items.map((i) => i.text)).toContain('İşlem');
    expect(dottedLower.items.map((i) => i.text)).not.toContain('Isı');

    // Uppercase 'İ' at caret matches lowercase/uppercase Turkish terms
    const dottedUpper = computeAutoSuggestions({
      source: 'Verify content integrity.',
      target: 'İç',
      caretPos: 2,
      glossary: compiled,
      manual: false,
    });
    expect(dottedUpper.items.map((i) => i.text)).toContain('İçerik');

    // Dotless 'ı' matches 'Isı' and NOT 'İşlem'
    const dotless = computeAutoSuggestions({
      source: 'Check the heat level.',
      target: 'ıs',
      caretPos: 2,
      glossary: compiled,
      manual: false,
    });
    expect(dotless.items.map((i) => i.text)).toContain('Isı');
    expect(dotless.items.map((i) => i.text)).not.toContain('İşlem');

    // Turkish diacritics in active token extraction and matching
    expect(extractActiveToken('Yeni şif', 8).prefix).toBe('şif');
    const diacritics = computeAutoSuggestions({
      source: 'Enable encryption and learning.',
      target: 'Yeni şif',
      caretPos: 8,
      glossary: compiled,
      manual: false,
    });
    expect(diacritics.items.map((i) => i.text)).toContain('Şifreleme');

    const oDiacritic = computeAutoSuggestions({
      source: 'Machine learning model.',
      target: 'öğ',
      caretPos: 2,
      glossary: compiled,
      manual: false,
    });
    expect(oDiacritic.items.map((i) => i.text)).toContain('Öğrenme');
  });

  it('recognizes Turkish consonant softening (k→ğ, p→b, ç→c, t→d) for missing-in-target detection', () => {
    const terms: GlossaryTerm[] = [
      makeTerm('k-soft', 'source', 'kaynak'),
      makeTerm('p-soft', 'book', 'kitap'),
      makeTerm('c-soft', 'tool', 'araç'),
      makeTerm('t-soft', 'bond', 'senet'),
      makeTerm('missing', 'report', 'rapor'),
    ];
    const compiled = compileAutoSuggestGlossary(terms);

    const source = 'Check the source, book, tool, bond, and report.';
    const target = 'Bu kaynağı, kitabı, aracı ve senedi inceledik ';

    // Manual Ctrl+Space at trailing space inspects all in-context terms
    const result = computeAutoSuggestions({
      source,
      target,
      caretPos: target.length,
      glossary: compiled,
      manual: true,
    });

    const byText = new Map(result.items.map((item) => [item.text, item]));

    // Softened inflections already present in target => missingInTarget: false
    expect(byText.get('kaynak')?.missingInTarget).toBe(false);
    expect(byText.get('kitap')?.missingInTarget).toBe(false);
    expect(byText.get('araç')?.missingInTarget).toBe(false);
    expect(byText.get('senet')?.missingInTarget).toBe(false);

    // 'rapor' is not present in target => missingInTarget: true and sorted first!
    expect(byText.get('rapor')?.missingInTarget).toBe(true);
    expect(result.items[0].text).toBe('rapor');
  });

  it('handles 1-char tag triggers ({, <, %), 2-char auto triggers, and 0-char manual (Ctrl+Space) triggers', () => {
    const terms: GlossaryTerm[] = [
      makeTerm('t1', 'account', 'hesap'),
      makeTerm('t2', 'unused', 'hedef'),
    ];
    const compiled = compileAutoSuggestGlossary(terms);
    const source = 'Hello {user}, click <b>here</b> to see %s account details.';

    // 1-char non-tag auto trigger => empty
    const oneCharWord = computeAutoSuggestions({
      source,
      target: 'h',
      caretPos: 1,
      glossary: compiled,
      manual: false,
    });
    expect(oneCharWord.items).toEqual([]);

    // 2-char auto trigger => opens with matching context & general terms
    const twoCharWord = computeAutoSuggestions({
      source,
      target: 'he',
      caretPos: 2,
      glossary: compiled,
      manual: false,
    });
    expect(twoCharWord.items.map((i) => i.text)).toEqual(['hesap', 'hedef']);

    // 1-char tag triggers: '{', '<', '%'
    const braceTrigger = computeAutoSuggestions({
      source,
      target: 'Merhaba {',
      caretPos: 9,
      glossary: compiled,
      manual: false,
    });
    expect(braceTrigger.token.isTagTrigger).toBe(true);
    expect(braceTrigger.items.map((i) => i.text)).toContain('{user}');
    expect(braceTrigger.items[0].category).toBe('tag');

    const angleTrigger = computeAutoSuggestions({
      source,
      target: 'Tıkla <',
      caretPos: 7,
      glossary: compiled,
      manual: false,
    });
    expect(angleTrigger.token.isTagTrigger).toBe(true);
    expect(angleTrigger.items.map((i) => i.text)).toEqual(['<b>', '</b>']);

    const percentTrigger = computeAutoSuggestions({
      source,
      target: 'Değer %',
      caretPos: 7,
      glossary: compiled,
      manual: false,
    });
    expect(percentTrigger.token.isTagTrigger).toBe(true);
    expect(percentTrigger.items.map((i) => i.text)).toContain('%s');

    // 1-char tag trigger when source has NO matching tag => stays closed
    const noMatchingTag = computeAutoSuggestions({
      source: 'Plain sentence without any tags.',
      target: '{',
      caretPos: 1,
      glossary: compiled,
      manual: false,
    });
    expect(noMatchingTag.items).toEqual([]);

    // 0-char auto trigger => closed
    const emptyAuto = computeAutoSuggestions({
      source,
      target: '',
      caretPos: 0,
      glossary: compiled,
      manual: false,
    });
    expect(emptyAuto.items).toEqual([]);

    // 0-char manual (Ctrl+Space) trigger => returns context terms & source placeables (no unrelated general glossary)
    const emptyManual = computeAutoSuggestions({
      source,
      target: '',
      caretPos: 0,
      glossary: compiled,
      manual: true,
    });
    const manualTexts = emptyManual.items.map((i) => i.text);
    expect(manualTexts).toContain('hesap');
    expect(manualTexts).toContain('{user}');
    expect(manualTexts).toContain('<b>');
    expect(manualTexts).toContain('%s');
    expect(manualTexts).not.toContain('hedef');
  });

  it('never re-suggests exact text already typed at caret and excludes forbidden terms', () => {
    const terms: GlossaryTerm[] = [
      makeTerm('ok1', 'source', 'kaynak'),
      makeTerm('ok2', 'bibliography', 'kaynakça'),
      makeTerm('ban1', 'source', 'kaynaklık', { forbidden: true }),
      makeTerm('ban2', '', 'kaynak-yasak', { forbidden: true }),
    ];
    const compiled = compileAutoSuggestGlossary(terms);

    // Typing 'kaynak' exactly at caret: 'kaynak' itself is NOT re-suggested, 'kaynakça' IS suggested,
    // and forbidden terms are completely excluded
    const exactMatch = computeAutoSuggestions({
      source: 'Open the source and {id} file.',
      target: 'kaynak',
      caretPos: 6,
      glossary: compiled,
      manual: false,
    });
    const texts = exactMatch.items.map((i) => i.text);
    expect(texts).not.toContain('kaynak');
    expect(texts).toContain('kaynakça');
    expect(texts).not.toContain('kaynaklık');
    expect(texts).not.toContain('kaynak-yasak');

    // Exact tag already typed at caret is not re-suggested
    const exactTag = computeAutoSuggestions({
      source: 'Open the source and {id} file.',
      target: '{id}',
      caretPos: 4,
      glossary: compiled,
      manual: false,
    });
    expect(exactTag.items.map((i) => i.text)).not.toContain('{id}');

    // Even in manual mode at prefix 'ka', forbidden terms never appear
    const manualCheck = computeAutoSuggestions({
      source: 'Open the source file.',
      target: 'ka',
      caretPos: 2,
      glossary: compiled,
      manual: true,
    });
    expect(manualCheck.items.map((i) => i.text)).toEqual([
      'kaynak',
      'kaynakça',
    ]);
  });
});
