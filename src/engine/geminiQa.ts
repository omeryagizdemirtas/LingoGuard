import {
  CATEGORY_LABELS,
  LANGUAGE_OPTIONS,
  type GeminiSettings,
  type GlossaryTerm,
  type IssueCategory,
  type LanguageCode,
  type QaIssue,
  type Segment,
  type Severity,
} from '../types/qa';
import { requestGeminiJson } from './geminiClient';

interface GeminiRawIssue {
  segmentIndex: number;
  category: 'mistranslation' | 'register_inconsistency' | 'unnatural_phrasing';
  severity: Severity;
  title: string;
  description: string;
  suggestedFix?: string;
}

interface GeminiQaPayload {
  issues: GeminiRawIssue[];
}

const VALID_AI_CATEGORIES = new Set<IssueCategory>([
  'mistranslation',
  'register_inconsistency',
  'unnatural_phrasing',
]);

const VALID_SEVERITIES = new Set<Severity>([
  'critical',
  'warning',
  'suggestion',
]);

const QA_BATCH_CHUNK_SIZE = 40;

export const AVAILABLE_GEMINI_MODELS = [
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Önerilen — Hızlı)' },
  { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro (Derin Analiz)' },
  { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' },
];

const QA_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    issues: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          segmentIndex: { type: 'INTEGER' },
          category: {
            type: 'STRING',
            enum: [
              'mistranslation',
              'register_inconsistency',
              'unnatural_phrasing',
            ],
          },
          severity: {
            type: 'STRING',
            enum: ['critical', 'warning', 'suggestion'],
          },
          title: { type: 'STRING' },
          description: { type: 'STRING' },
          suggestedFix: { type: 'STRING' },
        },
        required: [
          'segmentIndex',
          'category',
          'severity',
          'title',
          'description',
          'suggestedFix',
        ],
      },
    },
  },
  required: ['issues'],
};

export function buildQaPrompt(
  batch: Segment[],
  glossaryBlock: string,
  sourceLang: LanguageCode,
  targetLang: LanguageCode,
  srcLangLabel: string,
  tgtLangLabel: string
): string {
  const segmentsJson = JSON.stringify(
    batch.map((s) => ({
      segmentIndex: s.index,
      source: s.source,
      target: s.target,
    })),
    null,
    2
  );

  const commentedSegments = batch.filter((s) => Boolean(s.comment?.trim()));
  const notesBlock =
    commentedSegments.length > 0
      ? `\nÇevirmen Notu / Bağlam:\n${commentedSegments
          .map((s) => `- Segment #${s.index}: ${s.comment!.trim()}`)
          .join('\n')}\n`
      : '';

  return `Sen uzman bir çeviri kalite kontrol (Translation QA) editörüsün.
Çeviri Yönü: Kaynak Dil = ${srcLangLabel} → Hedef Dil = ${tgtLangLabel}.
Aşağıdaki ${sourceLang} → ${targetLang} segment çiftlerini yalnızca şu 3 semantik kategoride titizlikle denetle:

1. "mistranslation" — Anlam Kayması (Mistranslation): Kaynaktaki (${srcLangLabel}) anlamın hedef dilde (${tgtLangLabel}) yanlış aktarılması, ters çevrilmesi veya kritik anlam bozulması. (Önem: "critical")
2. "register_inconsistency" — Üslup/Register Tutarsızlığı: Hedef dilde (${tgtLangLabel}) resmi/samimi ton, hitap biçimi veya üslup tutarsızlığı. (Önem: "warning")
3. "unnatural_phrasing" — Çeviri Kokusu (Unnatural Phrasing): Hedef dilde (${tgtLangLabel}) doğal olmayan, kaynak dilin söz dizimine aşırı bağlı veya yapay ifadeler. (Önem: "suggestion")

Kurallar:
- Yalnızca gerçek, somut hataları raporla; sorunsuz segmentler için hata uydurma.
- Sayı/tarih veya boş çeviri gibi saf kural hatalarını tekrar raporlamana gerek yok; semantik kaliteye odaklan.
- Tüm "title" ve "description" alanlarını açık ve profesyonel Türkçe ile yaz.
- Her hata için "suggestedFix" alanına o segmentin hedef dildeki (${tgtLangLabel}) DÜZELTİLMİŞ TAM HEDEF METNİNİ yaz.
${glossaryBlock}${notesBlock}
Denetlenecek Segmentler:
${segmentsJson}`;
}

export async function runGeminiQa(
  segments: Segment[],
  glossaryTerms: GlossaryTerm[],
  settings: GeminiSettings,
  sourceLang: LanguageCode = 'EN',
  targetLang: LanguageCode = 'TR',
  signal?: AbortSignal
): Promise<QaIssue[]> {
  const apiKey = settings.apiKey.trim();
  if (!apiKey) {
    return [];
  }

  const analyzableSegments = segments.filter(
    (s) => s.source.trim().length > 0 && s.target.trim().length > 0
  );

  if (analyzableSegments.length === 0) {
    return [];
  }

  const srcLangLabel =
    LANGUAGE_OPTIONS.find((l) => l.code === sourceLang)?.label ?? sourceLang;
  const tgtLangLabel =
    LANGUAGE_OPTIONS.find((l) => l.code === targetLang)?.label ?? targetLang;

  const glossaryBlock =
    glossaryTerms.length > 0
      ? `\nAktif Terimce (Termbase):\n${glossaryTerms
          .map((t) => {
            const flag = t.forbidden
              ? '[YASAKLI TERİM — KULLANMAYIN]'
              : `[${t.domain}]`;
            const note = t.note ? ` (Not: ${t.note})` : '';
            return `- ${flag} "${t.source || '*'}" => "${t.target}"${note}`;
          })
          .join('\n')}\n`
      : '';

  const segmentByIndex = new Map<number, Segment>();
  for (const s of segments) {
    segmentByIndex.set(s.index, s);
  }

  const chunks: Segment[][] = [];
  for (let i = 0; i < analyzableSegments.length; i += QA_BATCH_CHUNK_SIZE) {
    chunks.push(analyzableSegments.slice(i, i + QA_BATCH_CHUNK_SIZE));
  }

  const collectedIssues: QaIssue[] = [];
  let issueSeq = 1;

  for (let chunkIdx = 0; chunkIdx < chunks.length; chunkIdx++) {
    const prompt = buildQaPrompt(
      chunks[chunkIdx],
      glossaryBlock,
      sourceLang,
      targetLang,
      srcLangLabel,
      tgtLangLabel
    );

    const requestBody = {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.15,
        responseMimeType: 'application/json',
        responseSchema: QA_RESPONSE_SCHEMA,
      },
    };

    const parsed = await requestGeminiJson<GeminiQaPayload>({
      apiKey,
      model: settings.model || 'gemini-2.5-flash',
      requestBody,
      timeoutMs: 45_000,
      maxRetries: 2,
      signal,
      contextLabel: 'Gemini Semantik QA',
    });

    const rawIssues = Array.isArray(parsed?.issues) ? parsed.issues : [];
    for (const item of rawIssues) {
      if (!item || typeof item !== 'object') continue;
      const seg = segmentByIndex.get(Number(item.segmentIndex));
      if (!seg) continue;

      const category: IssueCategory = VALID_AI_CATEGORIES.has(item.category)
        ? item.category
        : 'unnatural_phrasing';

      const defaultSeverity: Severity =
        category === 'mistranslation'
          ? 'critical'
          : category === 'register_inconsistency'
            ? 'warning'
            : 'suggestion';

      const severity: Severity = VALID_SEVERITIES.has(item.severity)
        ? item.severity
        : defaultSeverity;

      collectedIssues.push({
        id: `ai-${issueSeq++}-${seg.index}`,
        segmentId: seg.id,
        segmentIndex: seg.index,
        engine: 'ai',
        category,
        categoryLabel: CATEGORY_LABELS[category],
        severity,
        title:
          typeof item.title === 'string' && item.title.trim()
            ? item.title.trim()
            : CATEGORY_LABELS[category],
        description:
          typeof item.description === 'string' ? item.description.trim() : '',
        suggestedFix:
          typeof item.suggestedFix === 'string' && item.suggestedFix.trim()
            ? item.suggestedFix.trim()
            : undefined,
      });
    }
  }

  return collectedIssues;
}
