import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '../services/tmService';

export interface SaveFileResult {
  saved: boolean;
  savedPath?: string;
}

export function slugifyFileName(
  name: string,
  fallback = 'lingoguard-proje'
): string {
  const cleaned = name
    .trim()
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .toLocaleLowerCase('tr-TR')
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ş/g, 's')
    .replace(/ü/g, 'u')
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  return cleaned || fallback;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  return uint8ArrayToBase64(new Uint8Array(buffer));
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function contentToUint8Array(
  content: string | Blob | Uint8Array
): Promise<Uint8Array> {
  if (content instanceof Uint8Array) {
    return content;
  }
  if (typeof content === 'string') {
    return new TextEncoder().encode(content);
  }
  const buf = await content.arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Saves/downloads an exported file reliably across both standard browsers
 * and Tauri v2 desktop windows (WebView2 native OS Save As dialog).
 */
export async function saveExportedFile(
  filename: string,
  content: string | Blob | Uint8Array,
  mimeType: string
): Promise<SaveFileResult> {
  if (isTauriRuntime()) {
    const bytes = await contentToUint8Array(content);
    const contentBase64 = uint8ArrayToBase64(bytes);
    const savedPath = await invoke<string | null>('save_export_file', {
      defaultName: filename,
      contentBase64,
    });
    if (!savedPath) {
      return { saved: false };
    }
    return { saved: true, savedPath };
  }

  const blob =
    content instanceof Blob
      ? content
      : new Blob(
          [
            content instanceof Uint8Array
              ? (content as unknown as BlobPart)
              : content,
          ],
          { type: mimeType }
        );
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();

  setTimeout(() => {
    if (link.parentNode) {
      link.parentNode.removeChild(link);
    }
  }, 200);

  // Keep Object URL alive long enough for browser "Ask where to save" dialogs
  setTimeout(() => URL.revokeObjectURL(url), 30_000);

  return { saved: true };
}
