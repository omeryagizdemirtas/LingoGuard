mod export;
mod projects;
mod tm;

use export::save_export_file;
use projects::{
    delete_project, init_project_tables, load_all_projects, load_project_blob, save_project,
    save_projects_order,
};
use std::sync::Mutex;
use tauri::Manager;
use tm::{
    init_database, tm_batch_best_scores, tm_bulk_upsert, tm_count, tm_delete, tm_list_all,
    tm_search_concordance, tm_search_fuzzy, tm_upsert, TmState,
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            let app_data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("app_data_dir çözümlenemedi: {e}"))?;
            let db_path = app_data_dir.join("lingoguard_tm.db");
            let conn = init_database(&db_path)?;
            init_project_tables(&conn)?;
            app.manage(TmState(Mutex::new(conn)));

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            tm_upsert,
            tm_bulk_upsert,
            tm_search_fuzzy,
            tm_batch_best_scores,
            tm_search_concordance,
            tm_list_all,
            tm_count,
            tm_delete,
            save_export_file,
            load_all_projects,
            save_project,
            load_project_blob,
            delete_project,
            save_projects_order,
        ])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
