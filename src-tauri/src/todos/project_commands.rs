use super::attachments::project_attachments_directory;
use std::fs;
use tauri::AppHandle;

/// Create the physical directory owned by a TODO project.
#[tauri::command]
pub async fn todos_ensure_project_directory(
    app: AppHandle,
    project_id: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        if project_id.trim().is_empty() {
            return Err("Missing todo project id".to_string());
        }
        let directory = project_attachments_directory(&app, Some(&project_id))?.join("cards");
        fs::create_dir_all(&directory)
            .map_err(|err| format!("failed to create todo project directory: {err}"))
    })
    .await
    .map_err(|err| format!("todo project directory task failed: {err}"))?
}
