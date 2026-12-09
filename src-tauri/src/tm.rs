use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::State;

pub struct TmState(pub Mutex<Connection>);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TmEntry {
    pub id: i64,
    pub source_text: String,
    pub target_text: String,
    pub project_name: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TmMatch {
    pub id: i64,
    pub source_text: String,
    pub target_text: String,
    pub project_name: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub score: u8,
}

#[derive(Debug, Clone, Deserialize)]
pub struct TmUpsertInput {
    pub source_text: String,
    pub target_text: String,
    pub project_name: String,
}

fn now_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn normalize_text(text: &str) -> String {
    text.trim()
        .replace('İ', "i")
        .to_lowercase()
        .replace('\u{0307}', "")
}

fn lock_conn<'a>(state: &'a State<'_, TmState>) -> Result<MutexGuard<'a, Connection>, String> {
    match state.0.lock() {
        Ok(guard) => Ok(guard),
        Err(poisoned) => {
            log::warn!("TM veritabanı kilidi kurtarıldı (poisoned mutex).");
            Ok(poisoned.into_inner())
        }
    }
}

pub fn init_database(db_path: &Path) -> Result<Connection, String> {
    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Veritabanı klasörü oluşturulamadı: {e}"))?;
    }

    let conn = Connection::open(db_path)
        .map_err(|e| format!("SQLite veritabanı açılamadı: {e}"))?;

    conn.busy_timeout(Duration::from_millis(5000))
        .map_err(|e| format!("SQLite bekleme zaman aşımı yapılandırılamadı: {e}"))?;

    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA temp_store = MEMORY;
        PRAGMA cache_size = -8000;
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS tm_entries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            source_text TEXT NOT NULL,
            source_norm TEXT NOT NULL UNIQUE,
            target_text TEXT NOT NULL,
            project_name TEXT NOT NULL DEFAULT '',
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_tm_source_norm ON tm_entries(source_norm);
        CREATE INDEX IF NOT EXISTS idx_tm_source_text ON tm_entries(source_text);
        CREATE INDEX IF NOT EXISTS idx_tm_updated_at ON tm_entries(updated_at DESC);
        ",
    )
    .map_err(|e| format!("tm_entries şeması veya indeksleri oluşturulamadı: {e}"))?;

    Ok(conn)
}

/// Bounded Levenshtein distance reusing caller-provided row buffers.
/// Returns `None` early if every cell in any DP row exceeds `max_dist`.
fn levenshtein_bounded(
    a: &[char],
    b: &[char],
    max_dist: usize,
    prev: &mut Vec<usize>,
    curr: &mut Vec<usize>,
) -> Option<usize> {
    let m = a.len();
    let n = b.len();
    if m.abs_diff(n) > max_dist {
        return None;
    }
    if m == 0 {
        return (n <= max_dist).then_some(n);
    }
    if n == 0 {
        return (m <= max_dist).then_some(m);
    }

    prev.clear();
    prev.extend(0..=n);
    curr.resize(n + 1, 0);

    for (i, &ca) in a.iter().enumerate() {
        curr[0] = i + 1;
        let mut row_min = curr[0];
        for (j, &cb) in b.iter().enumerate() {
            let cost = usize::from(ca != cb);
            let deletion = prev[j + 1] + 1;
            let insertion = curr[j] + 1;
            let substitution = prev[j] + cost;
            let val = deletion.min(insertion).min(substitution);
            curr[j + 1] = val;
            if val < row_min {
                row_min = val;
            }
        }
        if row_min > max_dist {
            return None;
        }
        std::mem::swap(prev, curr);
    }

    let dist = prev[n];
    (dist <= max_dist).then_some(dist)
}

/// Pre-computed query context for zero-allocation-per-row fuzzy matching.
struct PreparedFuzzyQuery {
    query_norm: String,
    q_chars: Vec<char>,
    q_word_total: usize,
    q_word_counts: HashMap<String, usize>,
    used_word_counts: HashMap<String, usize>,
    c_chars_buf: Vec<char>,
    prev_buf: Vec<usize>,
    curr_buf: Vec<usize>,
}

impl PreparedFuzzyQuery {
    fn new(query_norm: String) -> Self {
        let q_chars: Vec<char> = query_norm.chars().collect();
        let mut q_word_counts: HashMap<String, usize> = HashMap::new();
        let mut q_word_total = 0usize;

        for token in query_norm
            .split(|c: char| !c.is_alphanumeric())
            .filter(|s| !s.is_empty())
        {
            *q_word_counts.entry(token.to_string()).or_insert(0) += 1;
            q_word_total += 1;
        }

        Self {
            query_norm,
            q_chars,
            q_word_total,
            used_word_counts: HashMap::with_capacity(q_word_counts.len()),
            q_word_counts,
            c_chars_buf: Vec::with_capacity(128),
            prev_buf: Vec::with_capacity(128),
            curr_buf: Vec::with_capacity(128),
        }
    }

    fn word_dice_against(&mut self, candidate_norm: &str) -> f64 {
        let mut c_word_total = 0usize;
        let mut intersection = 0usize;
        self.used_word_counts.clear();

        for token in candidate_norm
            .split(|c: char| !c.is_alphanumeric())
            .filter(|s| !s.is_empty())
        {
            c_word_total += 1;
            if let Some(&avail) = self.q_word_counts.get(token) {
                let used = self
                    .used_word_counts
                    .get(token)
                    .copied()
                    .unwrap_or(0);
                if used < avail {
                    if let Some(slot) = self.used_word_counts.get_mut(token) {
                        *slot += 1;
                    } else {
                        self.used_word_counts.insert(token.to_string(), 1);
                    }
                    intersection += 1;
                }
            }
        }

        if self.q_word_total == 0 && c_word_total == 0 {
            return 1.0;
        }
        if self.q_word_total == 0 || c_word_total == 0 {
            return 0.0;
        }

        (2.0 * intersection as f64) / ((self.q_word_total + c_word_total) as f64)
    }

    fn score_against(&mut self, candidate_norm: &str, threshold: u8) -> u8 {
        if self.query_norm.is_empty() || candidate_norm.is_empty() {
            return 0;
        }
        if self.query_norm == candidate_norm {
            return 100;
        }

        let q_len = self.q_chars.len();
        let c_len = candidate_norm.chars().count();
        let max_len = q_len.max(c_len);
        let min_len = q_len.min(c_len);

        if max_len == 0 {
            return 0;
        }

        let len_ratio = min_len as f64 / max_len as f64;
        if len_ratio < 0.35 {
            return 0;
        }

        let min_required_blended = (threshold as f64 - 0.5).max(0.0);

        // Quick length upper-bound check before tokenizing
        if (0.65 * len_ratio + 0.35) * 100.0 < min_required_blended {
            return 0;
        }

        // Compute fast O(words) Sorensen-Dice first to tighten Levenshtein bound
        let dice_sim = self.word_dice_against(candidate_norm);
        if (0.65 * len_ratio + 0.35 * dice_sim) * 100.0 < min_required_blended {
            return 0;
        }

        let min_char_sim =
            (((min_required_blended / 100.0) - 0.35 * dice_sim) / 0.65).max(0.0);
        if min_char_sim > 1.0 {
            return 0;
        }
        let max_dist = ((1.0 - min_char_sim) * (max_len as f64) + 1e-9).floor() as usize;

        self.c_chars_buf.clear();
        self.c_chars_buf.extend(candidate_norm.chars());

        let Some(dist) = levenshtein_bounded(
            &self.q_chars,
            &self.c_chars_buf,
            max_dist,
            &mut self.prev_buf,
            &mut self.curr_buf,
        ) else {
            return 0;
        };

        let char_sim = 1.0 - (dist as f64 / max_len as f64);
        let blended = (0.65 * char_sim + 0.35 * dice_sim) * 100.0;
        blended.round().clamp(0.0, 99.0) as u8
    }
}

#[tauri::command]
pub fn tm_upsert(
    state: State<'_, TmState>,
    source_text: String,
    target_text: String,
    project_name: String,
) -> Result<TmEntry, String> {
    let src_trimmed = source_text.trim().to_string();
    let tgt_trimmed = target_text.trim().to_string();
    if src_trimmed.is_empty() || tgt_trimmed.is_empty() {
        return Err("Kaynak ve hedef metin boş olamaz.".to_string());
    }

    let source_norm = normalize_text(&src_trimmed);
    let now = now_millis();

    let conn = lock_conn(&state)?;

    conn.execute(
        "
        INSERT INTO tm_entries (source_text, source_norm, target_text, project_name, created_at, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6)
        ON CONFLICT(source_norm) DO UPDATE SET
            source_text = excluded.source_text,
            target_text = excluded.target_text,
            project_name = excluded.project_name,
            updated_at = excluded.updated_at
        ",
        params![src_trimmed, source_norm, tgt_trimmed, project_name, now, now],
    )
    .map_err(|e| format!("TM kaydı yazılamadı: {e}"))?;

    let entry = conn
        .query_row(
            "SELECT id, source_text, target_text, project_name, created_at, updated_at
             FROM tm_entries WHERE source_norm = ?1",
            params![source_norm],
            |row| {
                Ok(TmEntry {
                    id: row.get(0)?,
                    source_text: row.get(1)?,
                    target_text: row.get(2)?,
                    project_name: row.get(3)?,
                    created_at: row.get(4)?,
                    updated_at: row.get(5)?,
                })
            },
        )
        .map_err(|e| format!("TM kaydı okunamadı: {e}"))?;

    Ok(entry)
}

#[tauri::command]
pub fn tm_bulk_upsert(
    state: State<'_, TmState>,
    entries: Vec<TmUpsertInput>,
) -> Result<usize, String> {
    if entries.is_empty() {
        return Ok(0);
    }

    let mut conn = lock_conn(&state)?;

    let tx = conn
        .transaction()
        .map_err(|e| format!("Veritabanı işlemi (transaction) başlatılamadı: {e}"))?;

    let now = now_millis();
    let mut count = 0usize;

    {
        let mut stmt = tx
            .prepare_cached(
                "
                INSERT INTO tm_entries (source_text, source_norm, target_text, project_name, created_at, updated_at)
                VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                ON CONFLICT(source_norm) DO UPDATE SET
                    source_text = excluded.source_text,
                    target_text = excluded.target_text,
                    project_name = excluded.project_name,
                    updated_at = excluded.updated_at
                ",
            )
            .map_err(|e| format!("Sorgu hazırlanamadı: {e}"))?;

        for item in entries {
            let src = item.source_text.trim();
            let tgt = item.target_text.trim();
            if src.is_empty() || tgt.is_empty() {
                continue;
            }
            let norm = normalize_text(src);
            if norm.is_empty() {
                continue;
            }
            stmt.execute(params![src, norm, tgt, item.project_name, now, now])
                .map_err(|e| format!("Toplu TM kaydı hatası: {e}"))?;
            count += 1;
        }
    }

    tx.commit()
        .map_err(|e| format!("Toplu TM işlemi onaylanamadı: {e}"))?;

    Ok(count)
}

#[tauri::command]
pub fn tm_search_fuzzy(
    state: State<'_, TmState>,
    query: String,
    min_score: Option<u8>,
    limit: Option<usize>,
) -> Result<Vec<TmMatch>, String> {
    let query_norm = normalize_text(&query);
    if query_norm.is_empty() {
        return Ok(Vec::new());
    }

    let threshold = min_score.unwrap_or(60);
    let max_results = limit.unwrap_or(10);
    if max_results == 0 {
        return Ok(Vec::new());
    }

    let conn = lock_conn(&state)?;

    // O(log N) B-Tree index shortcut when caller only needs top-1 match and an exact 100% match exists
    if max_results == 1 {
        let exact = conn
            .query_row(
                "SELECT id, source_text, target_text, project_name, created_at, updated_at
                 FROM tm_entries WHERE source_norm = ?1",
                params![&query_norm],
                |row| {
                    Ok(TmMatch {
                        id: row.get(0)?,
                        source_text: row.get(1)?,
                        target_text: row.get(2)?,
                        project_name: row.get(3)?,
                        created_at: row.get(4)?,
                        updated_at: row.get(5)?,
                        score: 100,
                    })
                },
            )
            .optional()
            .map_err(|e| format!("TM tam eşleşme sorgusu başarısız: {e}"))?;

        if let Some(hit) = exact {
            if hit.score >= threshold {
                return Ok(vec![hit]);
            }
        }
    }

    let mut stmt = conn
        .prepare_cached(
            "SELECT id, source_text, source_norm, target_text, project_name, created_at, updated_at
             FROM tm_entries",
        )
        .map_err(|e| format!("TM sorgusu hazırlanamadı: {e}"))?;

    let rows = stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, i64>(5)?,
                row.get::<_, i64>(6)?,
            ))
        })
        .map_err(|e| format!("TM verileri okunamadı: {e}"))?;

    let mut matcher = PreparedFuzzyQuery::new(query_norm);
    let mut matches: Vec<TmMatch> = Vec::new();

    for row_result in rows {
        let (id, source_text, source_norm, target_text, project_name, created_at, updated_at) =
            row_result.map_err(|e| format!("Satır okuma hatası: {e}"))?;

        let score = matcher.score_against(&source_norm, threshold);
        if score >= threshold {
            matches.push(TmMatch {
                id,
                source_text,
                target_text,
                project_name,
                created_at,
                updated_at,
                score,
            });
        }
    }

    matches.sort_by(|a, b| {
        b.score
            .cmp(&a.score)
            .then_with(|| b.updated_at.cmp(&a.updated_at))
    });
    matches.truncate(max_results);

    Ok(matches)
}

/// Batch top-score evaluator for Project Analysis Matrix (500+ segments in a single IPC call).
#[tauri::command]
pub fn tm_batch_best_scores(
    state: State<'_, TmState>,
    queries: Vec<String>,
    min_score: Option<u8>,
) -> Result<Vec<u8>, String> {
    if queries.is_empty() {
        return Ok(Vec::new());
    }

    let threshold = min_score.unwrap_or(60);
    let conn = lock_conn(&state)?;

    let mut stmt = conn
        .prepare_cached("SELECT source_norm FROM tm_entries")
        .map_err(|e| format!("TM toplu analiz sorgusu hazırlanamadı: {e}"))?;

    let rows = stmt
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|e| format!("TM toplu analiz verileri okunamadı: {e}"))?;

    let mut norms: Vec<String> = Vec::new();
    for r in rows {
        norms.push(r.map_err(|e| format!("TM satır hatası: {e}"))?);
    }

    if norms.is_empty() {
        return Ok(vec![0; queries.len()]);
    }

    let exact_set: HashSet<&str> = norms.iter().map(|s| s.as_str()).collect();
    let mut memo: HashMap<String, u8> = HashMap::with_capacity(queries.len());
    let mut scores: Vec<u8> = Vec::with_capacity(queries.len());

    for q in queries {
        let q_norm = normalize_text(&q);
        if q_norm.is_empty() {
            scores.push(0);
            continue;
        }
        if let Some(&cached) = memo.get(&q_norm) {
            scores.push(cached);
            continue;
        }
        if exact_set.contains(q_norm.as_str()) {
            let s = if 100 >= threshold { 100 } else { 0 };
            memo.insert(q_norm, s);
            scores.push(s);
            continue;
        }

        let mut matcher = PreparedFuzzyQuery::new(q_norm.clone());
        let mut best = 0u8;
        for cand in &norms {
            let dynamic_min = threshold.max(best.saturating_add(1));
            let s = matcher.score_against(cand, dynamic_min);
            if s > best {
                best = s;
                if best >= 99 {
                    break;
                }
            }
        }
        memo.insert(q_norm, best);
        scores.push(best);
    }

    Ok(scores)
}

#[tauri::command]
pub fn tm_search_concordance(
    state: State<'_, TmState>,
    query: String,
    limit: Option<usize>,
) -> Result<Vec<TmEntry>, String> {
    let needle = normalize_text(&query);
    if needle.is_empty() {
        return Ok(Vec::new());
    }
    let max_results = limit.unwrap_or(50);
    if max_results == 0 {
        return Ok(Vec::new());
    }

    let conn = lock_conn(&state)?;

    let mut stmt = conn
        .prepare_cached(
            "SELECT id, source_text, source_norm, target_text, project_name, created_at, updated_at
             FROM tm_entries
             ORDER BY updated_at DESC",
        )
        .map_err(|e| format!("Concordance sorgusu hazırlanamadı: {e}"))?;

    let rows = stmt
        .query_map([], |row| {
            Ok((
                TmEntry {
                    id: row.get(0)?,
                    source_text: row.get(1)?,
                    target_text: row.get(3)?,
                    project_name: row.get(4)?,
                    created_at: row.get(5)?,
                    updated_at: row.get(6)?,
                },
                row.get::<_, String>(2)?,
            ))
        })
        .map_err(|e| format!("Concordance verileri okunamadı: {e}"))?;

    let mut results: Vec<TmEntry> = Vec::new();
    for row_result in rows {
        let (entry, source_norm) =
            row_result.map_err(|e| format!("Satır okuma hatası: {e}"))?;
        if source_norm.contains(&needle) || normalize_text(&entry.target_text).contains(&needle) {
            results.push(entry);
            if results.len() >= max_results {
                break;
            }
        }
    }

    Ok(results)
}

#[tauri::command]
pub fn tm_list_all(state: State<'_, TmState>) -> Result<Vec<TmEntry>, String> {
    let conn = lock_conn(&state)?;

    let mut stmt = conn
        .prepare_cached(
            "SELECT id, source_text, target_text, project_name, created_at, updated_at
             FROM tm_entries
             ORDER BY updated_at DESC",
        )
        .map_err(|e| format!("TM listeleme hatası: {e}"))?;

    let rows = stmt
        .query_map([], |row| {
            Ok(TmEntry {
                id: row.get(0)?,
                source_text: row.get(1)?,
                target_text: row.get(2)?,
                project_name: row.get(3)?,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })
        .map_err(|e| format!("TM verileri okunamadı: {e}"))?;

    let mut items = Vec::new();
    for r in rows {
        items.push(r.map_err(|e| format!("Satır hatası: {e}"))?);
    }
    Ok(items)
}

#[tauri::command]
pub fn tm_count(state: State<'_, TmState>) -> Result<usize, String> {
    let conn = lock_conn(&state)?;

    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM tm_entries", [], |row| row.get(0))
        .map_err(|e| format!("TM sayımı yapılamadı: {e}"))?;

    Ok(count.max(0) as usize)
}

#[tauri::command]
pub fn tm_delete(state: State<'_, TmState>, id: i64) -> Result<bool, String> {
    let conn = lock_conn(&state)?;

    let affected = conn
        .execute("DELETE FROM tm_entries WHERE id = ?1", params![id])
        .map_err(|e| format!("TM kaydı silinemedi: {e}"))?;

    Ok(affected > 0)
}
