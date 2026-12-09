import { invoke } from '@tauri-apps/api/core';
import type { TmEntry, TmMatch, TmUpsertInput } from '../types/qa';

const TM_STORAGE_KEY = 'lingoguard_tm_fallback_v1';

interface StoredTmEntry extends TmEntry {
  source_norm: string;
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function getTmBackendLabel(): 'SQLite' | 'localStorage' {
  return isTauriRuntime() ? 'SQLite' : 'localStorage';
}

function normalizeTmText(text: string): string {
  return text.trim().replace(/İ/g, 'i').toLowerCase().replace(/\u0307/g, '');
}

function loadLocalEntries(): StoredTmEntry[] {
  try {
    const raw = localStorage.getItem(TM_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StoredTmEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalEntries(entries: StoredTmEntry[]): void {
  try {
    localStorage.setItem(TM_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // ignore storage quota errors
  }
}

function levenshteinDistance(a: string[], b: string[]): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  let curr = new Array<number>(n + 1).fill(0);

  for (let i = 0; i < m; i++) {
    curr[0] = i + 1;
    for (let j = 0; j < n; j++) {
      const cost = a[i] === b[j] ? 0 : 1;
      curr[j + 1] = Math.min(prev[j + 1] + 1, curr[j] + 1, prev[j] + cost);
    }
    [prev, curr] = [curr, prev];
  }

  return prev[n];
}

function tokenizeWords(norm: string): string[] {
  return norm
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 0);
}

function wordSorensenDice(aWords: string[], bWords: string[]): number {
  if (aWords.length === 0 && bWords.length === 0) return 1;
  if (aWords.length === 0 || bWords.length === 0) return 0;

  const counts = new Map<string, number>();
  for (const w of aWords) {
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }

  let intersection = 0;
  for (const w of bWords) {
    const c = counts.get(w) ?? 0;
    if (c > 0) {
      counts.set(w, c - 1);
      intersection++;
    }
  }

  return (2 * intersection) / (aWords.length + bWords.length);
}

function computeSimilarityScore(queryNorm: string, candidateNorm: string): number {
  if (!queryNorm || !candidateNorm) return 0;
  if (queryNorm === candidateNorm) return 100;

  const qChars = Array.from(queryNorm);
  const cChars = Array.from(candidateNorm);
  const maxLen = Math.max(qChars.length, cChars.length);
  const minLen = Math.min(qChars.length, cChars.length);

  if (maxLen > 0 && minLen / maxLen < 0.35) {
    return 0;
  }

  const dist = levenshteinDistance(qChars, cChars);
  const charSim = 1 - dist / maxLen;
  const diceSim = wordSorensenDice(
    tokenizeWords(queryNorm),
    tokenizeWords(candidateNorm)
  );

  const blended = Math.round((0.65 * charSim + 0.35 * diceSim) * 100);
  return Math.max(0, Math.min(99, blended));
}

function stripNorm(entry: StoredTmEntry): TmEntry {
  return {
    id: entry.id,
    source_text: entry.source_text,
    target_text: entry.target_text,
    project_name: entry.project_name,
    created_at: entry.created_at,
    updated_at: entry.updated_at,
  };
}

export async function upsertTmEntry(
  sourceText: string,
  targetText: string,
  projectName: string
): Promise<TmEntry | null> {
  const src = sourceText.trim();
  const tgt = targetText.trim();
  if (!src || !tgt) return null;

  if (isTauriRuntime()) {
    return invoke<TmEntry>('tm_upsert', {
      sourceText: src,
      targetText: tgt,
      projectName,
    });
  }

  const entries = loadLocalEntries();
  const norm = normalizeTmText(src);
  const now = Date.now();
  const existingIdx = entries.findIndex((e) => e.source_norm === norm);

  if (existingIdx !== -1) {
    const updated: StoredTmEntry = {
      ...entries[existingIdx],
      source_text: src,
      target_text: tgt,
      project_name: projectName,
      updated_at: now,
    };
    entries[existingIdx] = updated;
    saveLocalEntries(entries);
    return stripNorm(updated);
  }

  const nextId =
    entries.length > 0 ? Math.max(...entries.map((e) => e.id)) + 1 : 1;
  const created: StoredTmEntry = {
    id: nextId,
    source_text: src,
    source_norm: norm,
    target_text: tgt,
    project_name: projectName,
    created_at: now,
    updated_at: now,
  };
  entries.push(created);
  saveLocalEntries(entries);
  return stripNorm(created);
}

export async function bulkUpsertTmEntries(
  items: TmUpsertInput[]
): Promise<number> {
  const valid = items
    .map((item) => ({
      source_text: item.source_text.trim(),
      target_text: item.target_text.trim(),
      project_name: item.project_name.trim() || 'TMX İçe Aktarım',
    }))
    .filter((item) => item.source_text.length > 0 && item.target_text.length > 0);

  if (valid.length === 0) return 0;

  if (isTauriRuntime()) {
    return invoke<number>('tm_bulk_upsert', { entries: valid });
  }

  const entries = loadLocalEntries();
  let nextId =
    entries.length > 0 ? Math.max(...entries.map((e) => e.id)) + 1 : 1;
  const byNorm = new Map<string, number>();
  entries.forEach((e, idx) => byNorm.set(e.source_norm, idx));
  const now = Date.now();

  for (const item of valid) {
    const norm = normalizeTmText(item.source_text);
    const existingIdx = byNorm.get(norm);
    if (existingIdx !== undefined) {
      entries[existingIdx] = {
        ...entries[existingIdx],
        source_text: item.source_text,
        target_text: item.target_text,
        project_name: item.project_name,
        updated_at: now,
      };
    } else {
      byNorm.set(norm, entries.length);
      entries.push({
        id: nextId++,
        source_text: item.source_text,
        source_norm: norm,
        target_text: item.target_text,
        project_name: item.project_name,
        created_at: now,
        updated_at: now,
      });
    }
  }

  saveLocalEntries(entries);
  return valid.length;
}

export async function searchTmFuzzy(
  query: string,
  minScore = 60,
  limit = 10
): Promise<TmMatch[]> {
  const queryNorm = normalizeTmText(query);
  if (!queryNorm) return [];

  if (isTauriRuntime()) {
    return invoke<TmMatch[]>('tm_search_fuzzy', {
      query,
      minScore,
      limit,
    });
  }

  const entries = loadLocalEntries();
  const matches: TmMatch[] = [];

  for (const entry of entries) {
    const score = computeSimilarityScore(queryNorm, entry.source_norm);
    if (score >= minScore) {
      matches.push({ ...stripNorm(entry), score });
    }
  }

  matches.sort((a, b) => b.score - a.score || b.updated_at - a.updated_at);
  return matches.slice(0, limit);
}

export async function searchTmConcordance(
  query: string,
  limit = 50
): Promise<TmEntry[]> {
  const needle = normalizeTmText(query);
  if (!needle) return [];

  if (isTauriRuntime()) {
    return invoke<TmEntry[]>('tm_search_concordance', { query, limit });
  }

  const entries = loadLocalEntries()
    .slice()
    .sort((a, b) => b.updated_at - a.updated_at);

  const results: TmEntry[] = [];
  for (const entry of entries) {
    if (
      normalizeTmText(entry.source_text).includes(needle) ||
      normalizeTmText(entry.target_text).includes(needle)
    ) {
      results.push(stripNorm(entry));
      if (results.length >= limit) break;
    }
  }
  return results;
}

export async function listAllTmEntries(): Promise<TmEntry[]> {
  if (isTauriRuntime()) {
    return invoke<TmEntry[]>('tm_list_all');
  }
  return loadLocalEntries()
    .slice()
    .sort((a, b) => b.updated_at - a.updated_at)
    .map(stripNorm);
}

export async function getTmCount(): Promise<number> {
  if (isTauriRuntime()) {
    return invoke<number>('tm_count');
  }
  return loadLocalEntries().length;
}

export async function deleteTmEntry(id: number): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>('tm_delete', { id });
  }
  const entries = loadLocalEntries();
  const next = entries.filter((e) => e.id !== id);
  if (next.length === entries.length) return false;
  saveLocalEntries(next);
  return true;
}
