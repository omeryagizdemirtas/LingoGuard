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

function levenshteinBounded(
  a: string[],
  b: string[],
  maxDist: number
): number | null {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > maxDist) return null;
  if (m === 0) return n <= maxDist ? n : null;
  if (n === 0) return m <= maxDist ? m : null;

  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  let curr = new Array<number>(n + 1).fill(0);

  for (let i = 0; i < m; i++) {
    curr[0] = i + 1;
    let rowMin = curr[0];
    for (let j = 0; j < n; j++) {
      const cost = a[i] === b[j] ? 0 : 1;
      const val = Math.min(prev[j + 1] + 1, curr[j] + 1, prev[j] + cost);
      curr[j + 1] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return null;
    [prev, curr] = [curr, prev];
  }

  return prev[n] <= maxDist ? prev[n] : null;
}

function tokenizeWords(norm: string): string[] {
  return norm.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 0);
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

function computeSimilarityScore(
  queryNorm: string,
  qChars: string[],
  qWords: string[],
  candidateNorm: string,
  minScore: number
): number {
  if (!queryNorm || !candidateNorm) return 0;
  if (queryNorm === candidateNorm) return 100;

  const cChars = Array.from(candidateNorm);
  const maxLen = Math.max(qChars.length, cChars.length);
  const minLen = Math.min(qChars.length, cChars.length);

  if (maxLen === 0) return 0;
  const lenRatio = minLen / maxLen;
  if (lenRatio < 0.35) return 0;

  const minRequiredBlended = Math.max(0, minScore - 0.5);
  if ((0.65 * lenRatio + 0.35) * 100 < minRequiredBlended) {
    return 0;
  }

  const diceSim = wordSorensenDice(qWords, tokenizeWords(candidateNorm));
  if ((0.65 * lenRatio + 0.35 * diceSim) * 100 < minRequiredBlended) {
    return 0;
  }

  const minCharSim = Math.max(
    0,
    (minRequiredBlended / 100 - 0.35 * diceSim) / 0.65
  );
  if (minCharSim > 1) return 0;

  const maxDist = Math.floor((1 - minCharSim) * maxLen + 1e-9);
  const dist = levenshteinBounded(qChars, cChars, maxDist);
  if (dist === null) return 0;

  const charSim = 1 - dist / maxLen;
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
    entries.length > 0 ? entries.reduce((mx, e) => Math.max(mx, e.id), 0) + 1 : 1;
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
    .filter(
      (item) => item.source_text.length > 0 && item.target_text.length > 0
    );

  if (valid.length === 0) return 0;

  if (isTauriRuntime()) {
    return invoke<number>('tm_bulk_upsert', { entries: valid });
  }

  const entries = loadLocalEntries();
  let nextId =
    entries.length > 0 ? entries.reduce((mx, e) => Math.max(mx, e.id), 0) + 1 : 1;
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
  const qChars = Array.from(queryNorm);
  const qWords = tokenizeWords(queryNorm);
  const matches: TmMatch[] = [];

  for (const entry of entries) {
    const score = computeSimilarityScore(
      queryNorm,
      qChars,
      qWords,
      entry.source_norm,
      minScore
    );
    if (score >= minScore) {
      matches.push({ ...stripNorm(entry), score });
    }
  }

  matches.sort((a, b) => b.score - a.score || b.updated_at - a.updated_at);
  return matches.slice(0, limit);
}

export async function batchBestTmScores(
  queries: string[],
  minScore = 60
): Promise<number[]> {
  if (queries.length === 0) return [];

  if (isTauriRuntime()) {
    return invoke<number[]>('tm_batch_best_scores', {
      queries,
      minScore,
    });
  }

  const entries = loadLocalEntries();
  if (entries.length === 0) {
    return queries.map(() => 0);
  }

  const norms = entries.map((e) => e.source_norm);
  const exactSet = new Set(norms);
  const memo = new Map<string, number>();

  return queries.map((q) => {
    const qNorm = normalizeTmText(q);
    if (!qNorm) return 0;
    const cached = memo.get(qNorm);
    if (cached !== undefined) return cached;

    if (exactSet.has(qNorm)) {
      const s = 100 >= minScore ? 100 : 0;
      memo.set(qNorm, s);
      return s;
    }

    const qChars = Array.from(qNorm);
    const qWords = tokenizeWords(qNorm);
    let best = 0;
    for (const cand of norms) {
      const dynamicMin = Math.max(minScore, best + 1);
      const s = computeSimilarityScore(qNorm, qChars, qWords, cand, dynamicMin);
      if (s > best) {
        best = s;
        if (best >= 99) break;
      }
    }
    memo.set(qNorm, best);
    return best;
  });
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
      entry.source_norm.includes(needle) ||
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
