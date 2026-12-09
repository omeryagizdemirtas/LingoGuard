export interface GeminiRequestOptions {
  apiKey: string;
  model: string;
  requestBody: Record<string, unknown>;
  timeoutMs?: number;
  maxRetries?: number;
  signal?: AbortSignal;
  contextLabel?: string;
}

interface GeminiEnvelope {
  candidates?: Array<{
    finishReason?: string;
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
  promptFeedback?: {
    blockReason?: string;
  };
  error?: {
    message?: string;
  };
}

function redactSecret(message: string, secret: string): string {
  if (!message || !secret) return message;
  const trimmed = secret.trim();
  if (trimmed.length < 6) return message;
  return message.split(trimmed).join('[REDACTED_API_KEY]');
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('İşlem iptal edildi.', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    function onAbort() {
      clearTimeout(timer);
      reject(new DOMException('İşlem iptal edildi.', 'AbortError'));
    }

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Strips optional Markdown code fences (```json ... ```) and extracts the
 * outermost JSON object if extra prose surrounded the structured response.
 */
export function parseGeminiJsonText<T>(rawText: string, contextLabel: string): T {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error(`${contextLabel}: Gemini API boş yanıt döndürdü.`);
  }

  const fenceStripped = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(fenceStripped) as T;
  } catch {
    const firstBrace = fenceStripped.indexOf('{');
    const lastBrace = fenceStripped.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const candidate = fenceStripped.slice(firstBrace, lastBrace + 1);
      try {
        return JSON.parse(candidate) as T;
      } catch {
        // fall through to Turkish error below
      }
    }
    throw new Error(
      `${contextLabel}: Gemini API yanıtı geçerli JSON biçiminde ayrıştırılamadı (yanıt kesilmiş veya bozuk olabilir).`
    );
  }
}

/**
 * Executes a Google Gemini `generateContent` request with:
 * - Header-based `x-goog-api-key` auth (never exposes API key in URLs)
 * - Per-request timeout + caller `AbortSignal` composition
 * - Automatic exponential backoff on 429 / 502 / 503 / 504
 * - Mid-stream network disconnect & malformed JSON protection
 */
export async function requestGeminiJson<T>({
  apiKey,
  model,
  requestBody,
  timeoutMs = 35_000,
  maxRetries = 2,
  signal,
  contextLabel = 'Gemini API',
}: GeminiRequestOptions): Promise<T> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error(
      'Gemini API anahtarı bulunamadı. Lütfen Ayarlar → AI & API sekmesinden geçerli bir anahtar girin.'
    );
  }

  const safeModel = (model || 'gemini-2.5-flash').trim();
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    safeModel
  )}:generateContent`;

  let attempt = 0;

  while (true) {
    if (signal?.aborted) {
      throw new DOMException('İşlem iptal edildi.', 'AbortError');
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error(
        'İnternet bağlantısı yok (çevrimdışı). Ağ bağlantınızı kontrol edip tekrar deneyin.'
      );
    }

    const controller = new AbortController();
    let timedOut = false;

    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const forwardAbort = () => controller.abort();
    signal?.addEventListener('abort', forwardAbort, { once: true });

    let response: Response;
    let bodyText: string;

    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': cleanKey,
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });

      bodyText = await response.text();
    } catch (err) {
      clearTimeout(timeoutId);
      signal?.removeEventListener('abort', forwardAbort);

      if (signal?.aborted) {
        throw new DOMException('İşlem iptal edildi.', 'AbortError');
      }

      if (timedOut) {
        if (attempt < maxRetries) {
          attempt++;
          await abortableSleep(1200 * attempt, signal);
          continue;
        }
        throw new Error(
          `${contextLabel} zaman aşımına uğradı (${Math.round(
            timeoutMs / 1000
          )} sn). Ağ bağlantınızı kontrol edip tekrar deneyin.`
        );
      }

      if (attempt < maxRetries) {
        attempt++;
        await abortableSleep(1200 * attempt, signal);
        continue;
      }

      throw new Error(
        `${contextLabel} sunucusuna ulaşılamadı veya bağlantı koptu. İnternet bağlantınızı kontrol edin.`
      );
    } finally {
      clearTimeout(timeoutId);
      signal?.removeEventListener('abort', forwardAbort);
    }

    // Retry transient rate limits (429) or gateway/server overload (502, 503, 504)
    const isTransientStatus =
      response.status === 429 ||
      response.status === 502 ||
      response.status === 503 ||
      response.status === 504;

    if (!response.ok) {
      if (isTransientStatus && attempt < maxRetries) {
        attempt++;
        const retryAfterHeader = Number(response.headers.get('retry-after'));
        const retryDelayMs =
          Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
            ? Math.min(8_000, retryAfterHeader * 1000)
            : 1600 * Math.pow(2, attempt - 1);
        await abortableSleep(retryDelayMs, signal);
        continue;
      }

      let detail = '';
      try {
        const errEnvelope = JSON.parse(bodyText) as GeminiEnvelope;
        detail = redactSecret(errEnvelope.error?.message ?? '', cleanKey);
      } catch {
        detail = '';
      }

      if (
        response.status === 400 ||
        response.status === 401 ||
        response.status === 403
      ) {
        throw new Error(
          `Gemini API anahtarı geçersiz veya yetkisiz (${response.status}).${
            detail ? ` Detay: ${detail}` : ''
          }`
        );
      }
      if (response.status === 429) {
        throw new Error(
          'Gemini API hız / kota limiti aşıldı (429). Kısa bir süre bekleyip tekrar deneyin.'
        );
      }
      if (response.status >= 500) {
        throw new Error(
          `Gemini API sunucusu geçici olarak yanıt veremiyor (${response.status}). Lütfen biraz sonra tekrar deneyin.`
        );
      }
      throw new Error(
        `${contextLabel} hatası (${response.status}).${
          detail ? ` ${detail}` : ''
        }`
      );
    }

    let envelope: GeminiEnvelope;
    try {
      envelope = JSON.parse(bodyText) as GeminiEnvelope;
    } catch {
      throw new Error(
        `${contextLabel} sunucu yanıtı bozuk veya eksik alındı. Lütfen tekrar deneyin.`
      );
    }

    if (envelope.promptFeedback?.blockReason) {
      throw new Error(
        `${contextLabel} güvenlik filtresi nedeniyle engellendi (${envelope.promptFeedback.blockReason}).`
      );
    }

    const candidate = envelope.candidates?.[0];
    if (candidate?.finishReason === 'SAFETY') {
      throw new Error(
        `${contextLabel} yanıtı içerik güvenliği politikası nedeniyle durduruldu.`
      );
    }

    const rawCandidateText =
      candidate?.content?.parts
        ?.map((p) => p.text ?? '')
        .join('')
        .trim() ?? '';

    if (!rawCandidateText) {
      throw new Error(`${contextLabel} boş içerik döndürdü.`);
    }

    return parseGeminiJsonText<T>(rawCandidateText, contextLabel);
  }
}
