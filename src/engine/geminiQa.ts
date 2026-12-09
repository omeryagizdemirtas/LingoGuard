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

const VALID_SEVERITIES = new Set<Severity>(['critical', 'warning', 'suggestion']);

export const AVAILABLE_GEMINI_MODELS = [
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Önerilen — Hızlı)' },
  { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro (Derin Analiz)' },
  { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' },
];

export async function runGeminiQa(
  segments: Segment[],
  glossaryTerms: GlossaryTerm[],
  settings: GeminiSettings,
  sourceLang: LanguageCode = 'EN',
  targetLang: LanguageCode = 'TR'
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
            const flag = t.forbidden ? '[YASAKLI TERİM — KULLANMAYIN]' : `[${t.domain}]`;
            const note = t.note ? ` (Not: ${t.note})` : '';
            return `- ${flag} "${t.source || '*'}" => "${t.target}"${note}`;
          })
          .join('\n')}\n`
      : '';

  const segmentsJson = JSON.stringify(
    analyzableSegments.map((s) => ({
      segmentIndex: s.index,
      source: s.source,
      target: s.target,
    })),
    null,
    2
  );

  const prompt = `Sen uzman bir çeviri kalite kontrol (Translation QA) editörüsün.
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
${glossaryBlock}
Denetlenecek Segmentler:
${segmentsJson}`;

  const model = settings.model || 'gemini-2.5-flash';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const requestBody = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.15,
      responseMimeType: 'application/json',
      responseSchema: {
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
                  enum: ['mistranslation', 'register_inconsistency', 'unnatural_phrasing'],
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
      },
    },
  };

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    });
  } catch {
    throw new Error(
      'Gemini API sunucusuna ulaşılamadı. İnternet bağlantınızı kontrol edin.'
    );
  }

  if (!response.ok) {
    let detail = '';
    try {
      const errJson = (await response.json()) as { error?: { message?: string } };
      detail = errJson.error?.message ?? '';
    } catch {
      // ignore json parse error
    }

    if (response.status === 400 || response.status === 401 || response.status === 403) {
      throw new Error(
        `Gemini API anahtarı geçersiz veya yetkisiz (${response.status}).${
          detail ? ` Detay: ${detail}` : ''
        }`
      );
    }
    if (response.status === 429) {
      throw new Error(
        'Gemini API istek kotası aşıldı (429). Kısa süre sonra tekrar deneyin.'
      );
    }
    throw new Error(
      `Gemini API hatası (${response.status}).${detail ? ` ${detail}` : ''}`
    );
  }

  const data = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };

  const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    return [];
  }

  let parsed: GeminiQaPayload;
  try {
    parsed = JSON.parse(rawText) as GeminiQaPayload;
  } catch {
    throw new Error('Gemini API yanıtı geçerli JSON formatında ayrıştırılamadı.');
  }

  const segmentByIndex = new Map<number, Segment>();
  segments.forEach((s) => segmentByIndex.set(s.index, s));

  const issues: QaIssue[] = [];
  (parsed.issues ?? []).forEach((item, idx) => {
    const seg = segmentByIndex.get(Number(item.segmentIndex));
    if (!seg) return;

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

    issues.push({
      id: `ai-${idx + 1}-${seg.index}`,
      segmentId: seg.id,
      segmentIndex: seg.index,
      engine: 'ai',
      category,
      categoryLabel: CATEGORY_LABELS[category],
      severity,
      title: item.title?.trim() || CATEGORY_LABELS[category],
      description: item.description?.trim() || '',
      suggestedFix: item.suggestedFix?.trim() || undefined,
    });
  });

  return issues;
}
