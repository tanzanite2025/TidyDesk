use crate::local_db::open_workspace_db;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;
use tauri::AppHandle;

pub(crate) fn sanitize_draft_target_key(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 128 {
        return Err("[CRITICAL] Invalid todo draft target key".to_string());
    }
    if trimmed == "create"
        || trimmed
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Ok(trimmed.to_string());
    }
    Err("[CRITICAL] Unsafe characters in todo draft target key".to_string())
}

pub(crate) fn draft_get_in_conn(
    conn: &Connection,
    target_key: &str,
) -> Result<Option<Value>, String> {
    let key = sanitize_draft_target_key(target_key)?;
    let raw_json: Option<String> = conn
        .query_row(
            "SELECT payload_json FROM todo_drafts WHERE target_key = ?1",
            params![key],
            |row| row.get(0),
        )
        .optional()
        .map_err(|err| format!("读取待办草稿失败 ({key}): {err}"))?;

    match raw_json {
        Some(json_str) => {
            let parsed: Value = serde_json::from_str(&json_str)
                .map_err(|err| format!("[CRITICAL] 待办草稿 JSON 损坏 ({key}): {err}"))?;
            if !parsed.is_object() {
                return Err(format!("[CRITICAL] 待办草稿结构异常 ({key})"));
            }
            Ok(Some(parsed))
        }
        None => Ok(None),
    }
}

pub(crate) fn draft_upsert_in_conn(
    conn: &Connection,
    target_key: &str,
    payload: &Value,
) -> Result<(), String> {
    let key = sanitize_draft_target_key(target_key)?;
    if !payload.is_object() {
        return Err("[CRITICAL] Todo draft payload must be a JSON object".to_string());
    }
    let json_str = serde_json::to_string(payload)
        .map_err(|err| format!("序列化待办草稿失败 ({key}): {err}"))?;
    let updated_at = payload["savedAt"]
        .as_u64()
        .map(|n| n.to_string())
        .unwrap_or_else(crate::timestamp_string);

    conn.execute(
        "INSERT OR REPLACE INTO todo_drafts (target_key, payload_json, updated_at) VALUES (?1, ?2, ?3)",
        params![key, json_str, updated_at],
    )
    .map_err(|err| format!("写入待办草稿失败 ({key}): {err}"))?;
    Ok(())
}

pub(crate) fn draft_delete_in_conn(conn: &Connection, target_key: &str) -> Result<(), String> {
    let key = sanitize_draft_target_key(target_key)?;
    conn.execute(
        "DELETE FROM todo_drafts WHERE target_key = ?1",
        params![key],
    )
    .map_err(|err| format!("删除待办草稿失败 ({key}): {err}"))?;
    Ok(())
}

#[tauri::command]
pub async fn todos_get_card_draft(
    app: AppHandle,
    target_key: String,
) -> Result<Option<Value>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let conn = open_workspace_db(&app)?;
        draft_get_in_conn(&conn, &target_key)
    })
    .await
    .map_err(|err| format!("todo get draft task failed: {err}"))?
}

#[tauri::command]
pub async fn todos_upsert_card_draft(
    app: AppHandle,
    target_key: String,
    payload: Value,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let conn = open_workspace_db(&app)?;
        draft_upsert_in_conn(&conn, &target_key, &payload)
    })
    .await
    .map_err(|err| format!("todo upsert draft task failed: {err}"))?
}

#[tauri::command]
pub async fn todos_delete_card_draft(app: AppHandle, target_key: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let conn = open_workspace_db(&app)?;
        draft_delete_in_conn(&conn, &target_key)
    })
    .await
    .map_err(|err| format!("todo delete draft task failed: {err}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::fs;

    #[test]
    fn todo_drafts_crud_and_validation_work_cleanly() {
        let dir = std::env::temp_dir().join(format!(
            "tidydesk-todo-drafts-test-{}-{}",
            std::process::id(),
            crate::timestamp_string()
        ));
        let _ = fs::remove_dir_all(&dir);
        let db_path = dir.join("tidydesk-local.db");
        let conn = crate::local_db::open_workspace_db_at(&db_path).unwrap();

        assert!(sanitize_draft_target_key("../bad").is_err());
        assert!(sanitize_draft_target_key("").is_err());

        assert!(draft_get_in_conn(&conn, "create").unwrap().is_none());

        let draft = json!({
            "cardId": Value::Null,
            "title": "跨重启草稿",
            "content": "完整表单正文",
            "columnId": "doing",
            "priority": "urgent",
            "dueDate": "2026-12-31",
            "assigneeId": "alice",
            "assigneeName": "Alice",
            "tags": ["核心", "收口"],
            "subtasks": [{ "id": "s1", "title": "步骤一", "completed": false }],
            "savedAt": 1700000000000u64
        });
        draft_upsert_in_conn(&conn, "create", &draft).unwrap();

        let loaded = draft_get_in_conn(&conn, "create").unwrap().unwrap();
        assert_eq!(loaded["title"], json!("跨重启草稿"));
        assert_eq!(loaded["priority"], json!("urgent"));
        assert_eq!(loaded["dueDate"], json!("2026-12-31"));
        assert_eq!(loaded["tags"], json!(["核心", "收口"]));
        assert_eq!(loaded["subtasks"][0]["title"], json!("步骤一"));

        draft_delete_in_conn(&conn, "create").unwrap();
        assert!(draft_get_in_conn(&conn, "create").unwrap().is_none());

        drop(conn);
        let _ = fs::remove_dir_all(&dir);
    }
}
