use super::attachments::project_attachments_directory;
use super::store::with_todo_store_lock;
use super::todo_project_store::{
    apply_synced_todo_project_records, import_legacy_todo_project_records,
    normalize_todo_project_record, read_todo_project_records, save_todo_project_record_with_outbox,
};
use std::collections::HashSet;
use std::fs;
use tauri::{AppHandle, Emitter};

pub use super::todo_project_store::TodoProjectRecord;

fn emit_todo_projects_updated(app: &AppHandle) {
    let _ = app.emit("todos:projects-updated", ());
}

fn verify_todo_project_preference_scope(
    app: &AppHandle,
    expected: Option<&str>,
) -> Result<(), String> {
    if let Some(expected) = expected {
        let scope = crate::workspace_runtime::active_workspace_scope_id(app)?;
        let current = if scope == "local" {
            "local:default".to_string()
        } else {
            format!("account:{scope}")
        };
        if expected != current {
            return Err("工作区已切换，请重新打开项目".into());
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn todos_list_projects(app: AppHandle) -> Result<Vec<TodoProjectRecord>, String> {
    tauri::async_runtime::spawn_blocking(move || read_todo_project_records(&app))
        .await
        .map_err(|err| format!("读取 TODO 项目任务失败: {err}"))?
}

#[tauri::command]
pub async fn todos_upsert_project(
    app: AppHandle,
    project: TodoProjectRecord,
    expected_scope: Option<String>,
) -> Result<TodoProjectRecord, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let project = normalize_todo_project_record(project)?;
        with_todo_store_lock(&app, |_| {
            verify_todo_project_preference_scope(&app, expected_scope.as_deref())?;
            save_todo_project_record_with_outbox(&app, &project)?;
            emit_todo_projects_updated(&app);
            Ok(project)
        })
    })
    .await
    .map_err(|err| format!("保存 TODO 项目任务失败: {err}"))?
}

#[tauri::command]
pub async fn todos_import_projects(
    app: AppHandle,
    projects: Vec<TodoProjectRecord>,
    expected_scope: Option<String>,
) -> Result<Vec<TodoProjectRecord>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let projects = projects
            .into_iter()
            .map(normalize_todo_project_record)
            .collect::<Result<Vec<_>, _>>()?;
        with_todo_store_lock(&app, |_| {
            verify_todo_project_preference_scope(&app, expected_scope.as_deref())?;
            let imported = import_legacy_todo_project_records(&app, &projects)?;
            if !imported.is_empty() {
                emit_todo_projects_updated(&app);
            }
            Ok(imported)
        })
    })
    .await
    .map_err(|err| format!("迁移 TODO 项目记录失败: {err}"))?
}

pub(crate) fn apply_synced_todo_projects(
    app: &AppHandle,
    projects: &[serde_json::Value],
    removed_project_ids: &[String],
    unsynced_project_ids: &HashSet<String>,
) -> Result<(), String> {
    with_todo_store_lock(app, |_| {
        let did_change = apply_synced_todo_project_records(
            app,
            projects,
            removed_project_ids,
            unsynced_project_ids,
        )?;
        if did_change {
            emit_todo_projects_updated(app);
        }
        Ok(())
    })
}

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
