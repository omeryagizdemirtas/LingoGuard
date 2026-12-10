import { searchTmFuzzy } from '../services/tmService';
import {
  LANGUAGE_OPTIONS,
  type GeminiSettings,
  type GlossaryTerm,
  type LanguageCode,
  type Segment,
} from '../types/qa';
import { extractTags } from '../utils/tagUtils';
import { requestGeminiJson } from './geminiClient';

export interface PreTranslateContextOptions {
  segments: Segment[];
  segmentIndexInList: number;
  glossaryTerms: GlossaryTerm[];
  settings: GeminiSettings;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  signal?: AbortSignal;
}

interface GeminiTranslationPayload {
  translation?: string;
}

export interface BuildPreTranslatePromptInput {
  current: Segment;
  prevSeg: Segment | null;
  nextSeg: Segment | null;
  glossaryTerms: GlossaryTerm[];
  srcLangLabel: string;
  tgtLangLabel: string;
  tmHintBlock?: string;
}

export function buildPreTranslatePrompt({
  current,
  prevSeg,
  nextSeg,
  glossaryTerms,
  srcLangLabel,
  tgtLangLabel,
  tmHintBlock = '',
}: BuildPreTranslatePromptInput): string {
  const approvedTerms = glossaryTerms.filter(
    (t) => !t.forbidden && t.source.trim() && t.target.trim()
  );
  const forbiddenTerms = glossaryTerms.filter(
    (t) => t.forbidden && t.target.trim()
  );

  const glossaryBlock =
    approvedTerms.length > 0
      ? `\nZorunlu Terimce (Termbase) Karşılıkları:\n${approvedTerms
          .map(
            (t) =>
              `- [${t.domain}] "${t.source}" => "${t.target}"${
                t.note ? ` (Not: ${t.note})` : ''
              }`
          )
          .join('\n')}\n`
      : '';

  const forbiddenBlock =
    forbiddenTerms.length > 0
      ? `\nYASAKLI TERİMLER (Hedef çeviride KESİNLİKLE KULLANMA):\n${forbiddenTerms
          .map(
            (t) =>
              `- "${t.target}"${t.source ? ` (Kaynak: "${t.source}")` : ''}${
                t.note ? ` — ${t.note}` : ''
              }`
          )
          .join('\n')}\n`
      : '';

  const tags = extractTags(current.source).map((t) => t.tag);
  const tagsBlock =
    tags.length > 0
      ? `\nKRİTİK ETİKET KORUMA KURALI: Kaynak metinde şu etiketler/yer tutucular var: ${tags
          .map((t) => `"${t}"`)
          .join(
            ', '
          )}. Bu etiketlerin TAMAMINI hiçbir karakterini değiştirmeden, çevirmeden ve eksiltmeden hedef çeviride doğru konumda koru!\n`
      : '';

  const contextLines: string[] = [];
  if (prevSeg && prevSeg.source.trim()) {
    contextLines.push(
      `- Önceki Segment Kaynak: "${prevSeg.source}"${
        prevSeg.target.trim() ? ` | Önceki Hedef: "${prevSeg.target}"` : ''
      }`
    );
  }
  if (nextSeg && nextSeg.source.trim()) {
    contextLines.push(`- Sonraki Segment Kaynak: "${nextSeg.source}"`);
  }
  const contextBlock =
    contextLines.length > 0
      ? `\nKomşu Segment Bağlamı (üslup ve anlam tutarlılığı için):\n${contextLines.join(
          '\n'
        )}\n`
      : '';

  const trimmedComment = current.comment?.trim() ?? '';
  const commentBlock =
    trimmedComment.length > 0
      ? `\nÇevirmen Notu / Bağlam: ${trimmedComment}\n`
      : '';

  return `Sen profesyonel bir çevirmen ve yerelleştirme uzmanısın.
Aşağıdaki kaynak metni ${srcLangLabel} dilinden ${tgtLangLabel} diline doğal, doğru ve bağlama uygun şekilde çevir.

Kurallar:
- Yalnızca hedef çeviriyi üret; açıklama, tırnak veya ekstra not ekleme.
- Kaynak metindeki tüm etiketleri/yer tutucuları ([1], [/1], {name}, {{var}}, %s, <b>, <i>, \\n vb.) birebir koru.
- Terimce kurallarına uy ve yasaklı terimleri kesinlikle kullanma.
${contextBlock}${commentBlock}${glossaryBlock}${forbiddenBlock}${tmHintBlock}${tagsBlock}
Çevrilecek Kaynak Segment:
"""
${current.source}
"""`;
}

export async function preTranslateSegmentWithContext({
  segments,
  segmentIndexInList,
  glossaryTerms,
  settings,
  sourceLang,
  targetLang,
  signal,
}: PreTranslateContextOptions): Promise<string> {
  const apiKey = settings.apiKey.trim();
  if (!apiKey) {
    throw new Error(
      'AI Ön Çeviri için Ayarlar → AI & API sekmesinden geçerli bir Gemini API anahtarı girin.'
    );
  }

  const current = segments[segmentIndexInList];
  if (!current || !current.source.trim()) {
    return '';
  }

  const prevSeg = segments[segmentIndexInList - 1] ?? null;
  const nextSeg = segments[segmentIndexInList + 1] ?? null;

  const srcLangLabel =
    LANGUAGE_OPTIONS.find((l) => l.code === sourceLang)?.label ?? sourceLang;
  const tgtLangLabel =
    LANGUAGE_OPTIONS.find((l) => l.code === targetLang)?.label ?? targetLang;

  // Lookup closest local TM fuzzy match for terminology/style alignment
  let tmHintBlock = '';
  try {
    const tmMatches = await searchTmFuzzy(current.source, 60, 1);
    if (tmMatches.length > 0) {
      const best = tmMatches[0];
      tmHintBlock = `\nEn Yakın Çeviri Belleği (TM) Eşleşmesi (%${best.score} benzerlik):\n- TM Kaynak: "${best.source_text}"\n- TM Çeviri: "${best.target_text}"\n`;
    }
  } catch {
    // ignore TM lookup failure
  }

  const prompt = buildPreTranslatePrompt({
    current,
    prevSeg,
    nextSeg,
    glossaryTerms,
    srcLangLabel,
    tgtLangLabel,
    tmHintBlock,
  });

  const requestBody = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          translation: { type: 'STRING' },
        },
        required: ['translation'],
      },
    },
  };

  const parsed = await requestGeminiJson<GeminiTranslationPayload>({
    apiKey,
    model: settings.model || 'gemini-2.5-flash',
    requestBody,
    timeoutMs: 30_000,
    maxRetries: 2,
    signal,
    contextLabel: 'Gemini Ön Çeviri',
  });

  if (typeof parsed?.translation !== 'string' || !parsed.translation.trim()) {
    throw new Error(
      'Gemini Ön Çeviri geçerli bir çeviri metni üretmedi. Lütfen tekrar deneyin.'
    );
  }

  return parsed.translation.trim();
}
