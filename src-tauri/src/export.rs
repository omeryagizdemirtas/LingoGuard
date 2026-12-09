use base64::Engine;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

fn sanitize_default_filename(raw: &str) -> String {
    let file_only = raw
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(raw)
        .trim();

    let cleaned: String = file_only
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '-',
            c if c.is_control() => '-',
            other => other,
        })
        .collect();

    let trimmed = cleaned.trim_matches(|c: char| c == '.' || c.is_whitespace());
    if trimmed.is_empty() {
        "lingoguard-cikti.txt".to_string()
    } else {
        trimmed.to_string()
    }
}

fn filter_for_extension(ext: &str) -> (&'static str, Vec<&'static str>) {
    match ext {
        "docx" => ("Word Belgesi (*.docx)", vec!["docx"]),
        "srt" => ("SubRip Altyazı Dosyası (*.srt)", vec!["srt"]),
        "json" => ("JSON Yerelleştirme Dosyası (*.json)", vec!["json"]),
        "xliff" => ("XLIFF Çeviri Dosyası (*.xliff)", vec!["xliff", "xlf"]),
        "xlf" => ("XLIFF Çeviri Dosyası (*.xlf)", vec!["xlf", "xliff"]),
        "tmx" => ("TMX Çeviri Belleği (*.tmx)", vec!["tmx"]),
        "tbx" => ("TBX Terimce Dosyası (*.tbx)", vec!["tbx"]),
        "csv" => ("CSV Tablo Dosyası (*.csv)", vec!["csv"]),
        "md" => ("Markdown Raporu (*.md)", vec!["md"]),
        "html" => ("HTML QA Sertifikası (*.html)", vec!["html"]),
        "txt" => ("Düz Metin Dosyası (*.txt)", vec!["txt"]),
        _ => ("Tüm Dosyalar (*.*)", vec!["*"]),
    }
}

#[tauri::command]
pub async fn save_export_file(
    app: AppHandle,
    default_name: String,
    content_base64: String,
) -> Result<Option<String>, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(content_base64.trim())
        .map_err(|e| format!("Dışa aktarma verisi çözümlenemedi: {e}"))?;

    let safe_name = sanitize_default_filename(&default_name);
    let ext = PathBuf::from(&safe_name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    let default_dir = app.path().download_dir().ok();

    let chosen_path = tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = rfd::FileDialog::new().set_file_name(&safe_name);
        if let Some(dir) = default_dir {
            if dir.exists() {
                dialog = dialog.set_directory(dir);
            }
        }
        if !ext.is_empty() {
            let (label, exts) = filter_for_extension(&ext);
            dialog = dialog.add_filter(label, &exts);
        }
        dialog.save_file()
    })
    .await
    .map_err(|e| format!("Kaydetme penceresi açılamadı: {e}"))?;

    let Some(target_path) = chosen_path else {
        return Ok(None);
    };

    if let Some(parent) = target_path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Hedef klasör oluşturulamadı: {e}"))?;
        }
    }

    std::fs::write(&target_path, &bytes)
        .map_err(|e| format!("Dosya diske kaydedilemedi: {e}"))?;

    Ok(Some(target_path.to_string_lossy().into_owned()))
}
