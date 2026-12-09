use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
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

pub fn init_database(db_path: &Path) -> Result<Connection, String> {
    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Veritabanı klasörü oluşturulamadı: {e}"))?;
    }

    let conn = Connection::open(db_path)
        .map_err(|e| format!("SQLite veritabanı açılamadı: {e}"))?;

    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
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
        ",
    )
    .map_err(|e| format!("tm_entries tablosu oluşturulamadı: {e}"))?;

    Ok(conn)
}

fn levenshtein_distance(a: &[char], b: &[char]) -> usize {
    let m = a.len();
    let n = b.len();
    if m == 0 {
        return n;
    }
    if n == 0 {
        return m;
    }

    let mut prev: Vec<usize> = (0..=n).collect();
    let mut curr: Vec<usize> = vec![0; n + 1];

    for (i, &ca) in a.iter().enumerate() {
        curr[0] = i + 1;
        for (j, &cb) in b.iter().enumerate() {
            let cost = if ca == cb { 0 } else { 1 };
            let deletion = prev[j + 1] + 1;
            let insertion = curr[j] + 1;
            let substitution = prev[j] + cost;
            curr[j + 1] = deletion.min(insertion).min(substitution);
        }
        std::mem::swap(&mut prev, &mut curr);
    }

    prev[n]
}

fn tokenize_words(norm: &str) -> Vec<String> {
    norm.split(|c: char| !c.is_alphanumeric())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .collect()
}

fn word_sorensen_dice(a_words: &[String], b_words: &[String]) -> f64 {
    if a_words.is_empty() && b_words.is_empty() {
        return 1.0;
    }
    if a_words.is_empty() || b_words.is_empty() {
        return 0.0;
    }

    let mut counts: HashMap<&str, usize> = HashMap::new();
    for w in a_words {
        *counts.entry(w.as_str()).or_insert(0) += 1;
    }

    let mut intersection = 0usize;
    for w in b_words {
        if let Some(c) = counts.get_mut(w.as_str()) {
            if *c > 0 {
                *c -= 1;
                intersection += 1;
            }
        }
    }

    (2.0 * intersection as f64) / ((a_words.len() + b_words.len()) as f64)
}

fn compute_similarity_score(query_norm: &str, candidate_norm: &str) -> u8 {
    if query_norm.is_empty() || candidate_norm.is_empty() {
        return 0;
    }
    if query_norm == candidate_norm {
        return 100;
    }

    let q_chars: Vec<char> = query_norm.chars().collect();
    let c_chars: Vec<char> = candidate_norm.chars().collect();
    let max_len = q_chars.len().max(c_chars.len());
    let min_len = q_chars.len().min(c_chars.len());

    // Fast reject if lengths are way too far apart to reach ~50%+
    if max_len > 0 && (min_len as f64 / max_len as f64) < 0.35 {
        return 0;
    }

    let dist = levenshtein_distance(&q_chars, &c_chars);
    let char_sim = 1.0 - (dist as f64 / max_len as f64);

    let q_words = tokenize_words(query_norm);
    let c_words = tokenize_words(candidate_norm);
    let dice_sim = word_sorensen_dice(&q_words, &c_words);

    let blended = (0.65 * char_sim + 0.35 * dice_sim) * 100.0;
    let rounded = blended.round().clamp(0.0, 99.0) as u8;
    rounded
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

    let conn = state
        .0
        .lock()
        .map_err(|_| "TM veritabanı kilidi alınamadı.".to_string())?;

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
    let mut conn = state
        .0
        .lock()
        .map_err(|_| "TM veritabanı kilidi alınamadı.".to_string())?;

    let tx = conn
        .transaction()
        .map_err(|e| format!("İşlem başlatılamadı: {e}"))?;

    let now = now_millis();
    let mut count = 0usize;

    {
        let mut stmt = tx
            .prepare(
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

    let conn = state
        .0
        .lock()
        .map_err(|_| "TM veritabanı kilidi alınamadı.".to_string())?;

    let mut stmt = conn
        .prepare(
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

    let mut matches: Vec<TmMatch> = Vec::new();
    for row_result in rows {
        let (id, source_text, source_norm, target_text, project_name, created_at, updated_at) =
            row_result.map_err(|e| format!("Satır okuma hatası: {e}"))?;

        let score = compute_similarity_score(&query_norm, &source_norm);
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

    let conn = state
        .0
        .lock()
        .map_err(|_| "TM veritabanı kilidi alınamadı.".to_string())?;

    let mut stmt = conn
        .prepare(
            "SELECT id, source_text, target_text, project_name, created_at, updated_at
             FROM tm_entries
             ORDER BY updated_at DESC",
        )
        .map_err(|e| format!("Concordance sorgusu hazırlanamadı: {e}"))?;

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
        .map_err(|e| format!("Concordance verileri okunamadı: {e}"))?;

    let mut results: Vec<TmEntry> = Vec::new();
    for row_result in rows {
        let entry = row_result.map_err(|e| format!("Satır okuma hatası: {e}"))?;
        if normalize_text(&entry.source_text).contains(&needle)
            || normalize_text(&entry.target_text).contains(&needle)
        {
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
    let conn = state
        .0
        .lock()
        .map_err(|_| "TM veritabanı kilidi alınamadı.".to_string())?;

    let mut stmt = conn
        .prepare(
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
    let conn = state
        .0
        .lock()
        .map_err(|_| "TM veritabanı kilidi alınamadı.".to_string())?;

    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM tm_entries", [], |row| row.get(0))
        .map_err(|e| format!("TM sayımı yapılamadı: {e}"))?;

    Ok(count.max(0) as usize)
}

#[tauri::command]
pub fn tm_delete(state: State<'_, TmState>, id: i64) -> Result<bool, String> {
    let conn = state
        .0
        .lock()
        .map_err(|_| "TM veritabanı kilidi alınamadı.".to_string())?;

    let affected = conn
        .execute("DELETE FROM tm_entries WHERE id = ?1", params![id])
        .map_err(|e| format!("TM kaydı silinemedi: {e}"))?;

    Ok(affected > 0)
}
