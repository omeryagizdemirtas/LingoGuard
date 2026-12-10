use base64::Engine;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::sync::MutexGuard;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;

use crate::tm::TmState;

#[derive(Debug, Clone, Serialize)]
pub struct LoadedProjectsPayload {
    pub projects_json: Vec<String>,
    pub active_project_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProjectBlobPayload {
    pub file_name: String,
    pub mime_type: String,
    pub data_base64: String,
}

fn now_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn lock_conn<'a>(state: &'a State<'_, TmState>) -> Result<MutexGuard<'a, Connection>, String> {
    match state.0.lock() {
        Ok(guard) => Ok(guard),
        Err(poisoned) => {
            log::warn!("Veritabanı kilidi kurtarıldı (poisoned mutex).");
            Ok(poisoned.into_inner())
        }
    }
}

pub fn init_project_tables(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS projects (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            data_json TEXT NOT NULL,
            sort_order INTEGER NOT NULL DEFAULT 0,
            updated_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_projects_sort
            ON projects(sort_order ASC, updated_at ASC);

        CREATE TABLE IF NOT EXISTS project_blobs (
            project_id TEXT PRIMARY KEY,
            file_name TEXT NOT NULL,
            mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
            data BLOB NOT NULL,
            updated_at INTEGER NOT NULL,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS app_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        ",
    )
    .map_err(|e| format!("Proje tabloları oluşturulamadı: {e}"))?;

    Ok(())
}

fn load_all_projects_inner(conn: &Connection) -> Result<LoadedProjectsPayload, String> {
    let mut stmt = conn
        .prepare("SELECT data_json FROM projects ORDER BY sort_order ASC, updated_at ASC")
        .map_err(|e| format!("Projeler okunamadı: {e}"))?;

    let rows = stmt
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|e| format!("Proje satırları okunamadı: {e}"))?;

    let mut projects_json = Vec::new();
    for row in rows {
        projects_json.push(row.map_err(|e| format!("Proje verisi çözümlenemedi: {e}"))?);
    }

    let active_project_id: Option<String> = conn
        .query_row(
            "SELECT value FROM app_meta WHERE key = 'active_project_id'",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| format!("Aktif proje bilgisi okunamadı: {e}"))?;

    Ok(LoadedProjectsPayload {
        projects_json,
        active_project_id,
    })
}

#[allow(clippy::too_many_arguments)]
fn save_project_inner(
    conn: &mut Connection,
    id: &str,
    name: &str,
    data_json: &str,
    updated_at: i64,
    sort_order: Option<i64>,
    blob_base64: Option<&str>,
    blob_file_name: Option<&str>,
    blob_mime_type: Option<&str>,
    clear_blob: bool,
) -> Result<(), String> {
    let trimmed_id = id.trim();
    if trimmed_id.is_empty() {
        return Err("Proje kimliği (id) boş olamaz.".to_string());
    }

    let decoded_blob = match blob_base64 {
        Some(b64) if !b64.trim().is_empty() => {
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(b64.trim())
                .map_err(|e| format!("Proje dosya verisi (base64) çözümlenemedi: {e}"))?;
            Some(bytes)
        }
        _ => None,
    };

    let tx = conn
        .transaction()
        .map_err(|e| format!("Proje kayıt işlemi (transaction) başlatılamadı: {e}"))?;

    let effective_sort: i64 = match sort_order {
        Some(order) => order,
        None => {
            let existing: Option<i64> = tx
                .query_row(
                    "SELECT sort_order FROM projects WHERE id = ?1",
                    params![trimmed_id],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|e| format!("Proje sırası sorgulanamadı: {e}"))?;
            match existing {
                Some(order) => order,
                None => tx
                    .query_row(
                        "SELECT COALESCE(MAX(sort_order) + 1, 0) FROM projects",
                        [],
                        |row| row.get(0),
                    )
                    .unwrap_or(0),
            }
        }
    };

    let ts = if updated_at > 0 {
        updated_at
    } else {
        now_millis()
    };

    tx.execute(
        "
        INSERT INTO projects (id, name, data_json, sort_order, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5)
        ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            data_json = excluded.data_json,
            sort_order = excluded.sort_order,
            updated_at = excluded.updated_at
        ",
        params![trimmed_id, name, data_json, effective_sort, ts],
    )
    .map_err(|e| format!("Proje kaydedilemedi: {e}"))?;

    if let Some(bytes) = decoded_blob {
        let file_name = blob_file_name.unwrap_or("document.bin");
        let mime_type = blob_mime_type.unwrap_or("application/octet-stream");
        tx.execute(
            "
            INSERT INTO project_blobs (project_id, file_name, mime_type, data, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5)
            ON CONFLICT(project_id) DO UPDATE SET
                file_name = excluded.file_name,
                mime_type = excluded.mime_type,
                data = excluded.data,
                updated_at = excluded.updated_at
            ",
            params![trimmed_id, file_name, mime_type, bytes, ts],
        )
        .map_err(|e| format!("Proje orijinal dosyası kaydedilemedi: {e}"))?;
    } else if clear_blob {
        tx.execute(
            "DELETE FROM project_blobs WHERE project_id = ?1",
            params![trimmed_id],
        )
        .map_err(|e| format!("Eski proje dosyası temizlenemedi: {e}"))?;
    }

    tx.commit()
        .map_err(|e| format!("Proje kaydı tamamlanamadı: {e}"))?;

    Ok(())
}

fn load_project_blob_inner(
    conn: &Connection,
    project_id: &str,
) -> Result<Option<ProjectBlobPayload>, String> {
    let row = conn
        .query_row(
            "SELECT file_name, mime_type, data FROM project_blobs WHERE project_id = ?1",
            params![project_id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, Vec<u8>>(2)?,
                ))
            },
        )
        .optional()
        .map_err(|e| format!("Proje orijinal dosyası okunamadı: {e}"))?;

    Ok(row.map(|(file_name, mime_type, data)| ProjectBlobPayload {
        file_name,
        mime_type,
        data_base64: base64::engine::general_purpose::STANDARD.encode(data),
    }))
}

fn delete_project_inner(conn: &mut Connection, project_id: &str) -> Result<bool, String> {
    let tx = conn
        .transaction()
        .map_err(|e| format!("Proje silme işlemi başlatılamadı: {e}"))?;

    tx.execute(
        "DELETE FROM project_blobs WHERE project_id = ?1",
        params![project_id],
    )
    .map_err(|e| format!("Proje dosyası silinemedi: {e}"))?;

    let affected = tx
        .execute("DELETE FROM projects WHERE id = ?1", params![project_id])
        .map_err(|e| format!("Proje silinemedi: {e}"))?;

    tx.commit()
        .map_err(|e| format!("Proje silme işlemi tamamlanamadı: {e}"))?;

    Ok(affected > 0)
}

fn save_projects_order_inner(
    conn: &mut Connection,
    project_ids: &[String],
    active_project_id: Option<&str>,
) -> Result<(), String> {
    let tx = conn
        .transaction()
        .map_err(|e| format!("Proje sıralama işlemi başlatılamadı: {e}"))?;

    {
        let mut stmt = tx
            .prepare("UPDATE projects SET sort_order = ?1 WHERE id = ?2")
            .map_err(|e| format!("Proje sıralama sorgusu hazırlanamadı: {e}"))?;

        for (idx, id) in project_ids.iter().enumerate() {
            stmt.execute(params![idx as i64, id])
                .map_err(|e| format!("Proje sırası güncellenemedi: {e}"))?;
        }
    }

    if let Some(active_id) = active_project_id {
        tx.execute(
            "
            INSERT INTO app_meta (key, value)
            VALUES ('active_project_id', ?1)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value
            ",
            params![active_id],
        )
        .map_err(|e| format!("Aktif proje kaydedilemedi: {e}"))?;
    }

    tx.commit()
        .map_err(|e| format!("Proje sırası kaydedilemedi: {e}"))?;

    Ok(())
}

#[tauri::command]
pub fn load_all_projects(state: State<'_, TmState>) -> Result<LoadedProjectsPayload, String> {
    let conn = lock_conn(&state)?;
    load_all_projects_inner(&conn)
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub fn save_project(
    state: State<'_, TmState>,
    id: String,
    name: String,
    data_json: String,
    updated_at: i64,
    sort_order: Option<i64>,
    blob_base64: Option<String>,
    blob_file_name: Option<String>,
    blob_mime_type: Option<String>,
    clear_blob: Option<bool>,
) -> Result<(), String> {
    let mut conn = lock_conn(&state)?;
    save_project_inner(
        &mut conn,
        &id,
        &name,
        &data_json,
        updated_at,
        sort_order,
        blob_base64.as_deref(),
        blob_file_name.as_deref(),
        blob_mime_type.as_deref(),
        clear_blob.unwrap_or(false),
    )
}

#[tauri::command]
pub fn load_project_blob(
    state: State<'_, TmState>,
    project_id: String,
) -> Result<Option<ProjectBlobPayload>, String> {
    let conn = lock_conn(&state)?;
    load_project_blob_inner(&conn, &project_id)
}

#[tauri::command]
pub fn delete_project(state: State<'_, TmState>, project_id: String) -> Result<bool, String> {
    let mut conn = lock_conn(&state)?;
    delete_project_inner(&mut conn, &project_id)
}

#[tauri::command]
pub fn save_projects_order(
    state: State<'_, TmState>,
    project_ids: Vec<String>,
    active_project_id: Option<String>,
) -> Result<(), String> {
    let mut conn = lock_conn(&state)?;
    save_projects_order_inner(&mut conn, &project_ids, active_project_id.as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup_mem_db() -> Connection {
        let conn = Connection::open_in_memory().expect("in-memory sqlite");
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        init_project_tables(&conn).expect("init_project_tables");
        conn
    }

    #[test]
    fn save_load_order_blob_and_delete_roundtrip() {
        let mut conn = setup_mem_db();
        let raw_bytes = vec![0x50, 0x4B, 0x03, 0x04, 0x14, 0x00];
        let b64 = base64::engine::general_purpose::STANDARD.encode(&raw_bytes);

        save_project_inner(
            &mut conn,
            "proj-1",
            "Word Projesi",
            r#"{"id":"proj-1","name":"Word Projesi"}"#,
            1000,
            Some(0),
            Some(&b64),
            Some("test.docx"),
            Some("application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
            false,
        )
        .unwrap();

        save_project_inner(
            &mut conn,
            "proj-2",
            "Metin Projesi",
            r#"{"id":"proj-2","name":"Metin Projesi"}"#,
            2000,
            Some(1),
            None,
            None,
            None,
            false,
        )
        .unwrap();

        // Reorder and set active project
        save_projects_order_inner(
            &mut conn,
            &["proj-2".to_string(), "proj-1".to_string()],
            Some("proj-1"),
        )
        .unwrap();

        let loaded = load_all_projects_inner(&conn).unwrap();
        assert_eq!(loaded.projects_json.len(), 2);
        assert!(loaded.projects_json[0].contains("proj-2"));
        assert!(loaded.projects_json[1].contains("proj-1"));
        assert_eq!(loaded.active_project_id.as_deref(), Some("proj-1"));

        // Updating project metadata without blob should preserve existing blob
        save_project_inner(
            &mut conn,
            "proj-1",
            "Word Projesi (Güncel)",
            r#"{"id":"proj-1","name":"Word Projesi (Güncel)"}"#,
            3000,
            None,
            None,
            None,
            None,
            false,
        )
        .unwrap();

        let blob = load_project_blob_inner(&conn, "proj-1")
            .unwrap()
            .expect("blob should still exist");
        assert_eq!(blob.file_name, "test.docx");
        assert_eq!(blob.data_base64, b64);

        // Deleting project also removes its blob
        assert!(delete_project_inner(&mut conn, "proj-1").unwrap());
        assert!(load_project_blob_inner(&conn, "proj-1").unwrap().is_none());
    }
}
