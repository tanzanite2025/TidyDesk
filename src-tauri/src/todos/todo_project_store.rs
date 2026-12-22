use rusqlite::{params, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use tauri::AppHandle;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TodoProjectRecord {
    pub id: String,
    pub name: String,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub deleted_at: Option<String>,
}

pub(super) fn normalize_todo_project_record(
    mut project: TodoProjectRecord,
) -> Result<TodoProjectRecord, String> {
    project.id = project.id.trim().to_string();
    if project.id.is_empty()
        || !project
            .id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-')
    {
        return Err("Invalid todo project identifier".to_string());
    }

    project.name = project
        .name
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    project.name = project.name.chars().take(80).collect();
    if project.name.is_empty() {
        return Err("项目名称不能为空".to_string());
    }
    if project.created_at.trim().is_empty() {
        return Err("项目创建时间不能为空".to_string());
    }
    if project.updated_at.trim().is_empty() {
        project.updated_at = project.created_at.clone();
    }
    Ok(project)
}

pub(super) fn read_todo_project_records(app: &AppHandle) -> Result<Vec<TodoProjectRecord>, String> {
    let conn = crate::local_db::open_workspace_db(app)?;
    let mut stmt = conn
        .prepare(
            "SELECT payload_json FROM todo_projects
             WHERE deleted_at IS NULL
             ORDER BY rowid ASC",
        )
        .map_err(|err| format!("查询 TODO 项目记录失败: {err}"))?;
    let rows = stmt
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|err| format!("读取 TODO 项目记录失败: {err}"))?;
    let mut projects = Vec::new();
    for row in rows {
        let payload = row.map_err(|err| format!("读取 TODO 项目行失败: {err}"))?;
        let project = serde_json::from_str::<TodoProjectRecord>(&payload)
            .map_err(|err| format!("解析 TODO 项目记录失败: {err}"))?;
        if project.deleted_at.is_none() {
            projects.push(project);
        }
    }
    Ok(projects)
}

pub(super) fn todo_project_outbox_item(
    project: &TodoProjectRecord,
) -> Result<crate::sync::OutboxBatchItem, String> {
    Ok(crate::sync::OutboxBatchItem {
        entity_kind: crate::sync::OutboxEntityKind::TodoProject,
        entity_id: project.id.clone(),
        operation: crate::sync::OutboxOperation::Upsert,
        payload: serde_json::to_value(project)
            .map_err(|err| format!("生成 TODO 项目同步数据失败: {err}"))?,
    })
}

fn write_todo_project_in_transaction(
    tx: &Transaction<'_>,
    project: &TodoProjectRecord,
) -> Result<(), String> {
    let payload =
        serde_json::to_string(project).map_err(|err| format!("序列化 TODO 项目记录失败: {err}"))?;
    tx.execute(
        "INSERT INTO todo_projects (id, updated_at, deleted_at, payload_json)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(id) DO UPDATE SET
           updated_at = excluded.updated_at,
           deleted_at = excluded.deleted_at,
           payload_json = excluded.payload_json",
        params![project.id, project.updated_at, project.deleted_at, payload],
    )
    .map_err(|err| format!("保存 TODO 项目记录失败: {err}"))?;
    Ok(())
}

pub(super) fn save_todo_project_record_with_outbox(
    app: &AppHandle,
    project: &TodoProjectRecord,
) -> Result<(), String> {
    let item = todo_project_outbox_item(project)?;
    crate::sync::outbox::persist_workspace_change_with_outbox(app, &[item], |tx| {
        write_todo_project_in_transaction(tx, project)
    })
}

fn read_existing_todo_project_ids(app: &AppHandle) -> Result<HashSet<String>, String> {
    let conn = crate::local_db::open_workspace_db(app)?;
    let mut stmt = conn
        .prepare("SELECT id FROM todo_projects")
        .map_err(|err| format!("查询已有 TODO 项目 ID 失败: {err}"))?;
    let rows = stmt
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|err| format!("读取已有 TODO 项目 ID 失败: {err}"))?;
    let mut known_ids = HashSet::new();
    for row in rows {
        known_ids.insert(row.map_err(|err| format!("解析已有 TODO 项目 ID 失败: {err}"))?);
    }
    Ok(known_ids)
}

pub(super) fn import_legacy_todo_project_records(
    app: &AppHandle,
    projects: &[TodoProjectRecord],
) -> Result<Vec<TodoProjectRecord>, String> {
    let known_ids = read_existing_todo_project_ids(app)?;
    let missing_projects = projects
        .iter()
        .filter(|project| !known_ids.contains(&project.id))
        .cloned()
        .collect::<Vec<_>>();
    let items = missing_projects
        .iter()
        .map(todo_project_outbox_item)
        .collect::<Result<Vec<_>, _>>()?;
    let mut imported = Vec::new();

    crate::sync::outbox::persist_workspace_change_with_outbox(app, &items, |tx| {
        let mut stmt = tx
            .prepare("SELECT id FROM todo_projects")
            .map_err(|err| format!("查询事务内 TODO 项目 ID 失败: {err}"))?;
        let rows = stmt
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(|err| format!("读取事务内 TODO 项目 ID 失败: {err}"))?;
        let mut transaction_ids = HashSet::new();
        for row in rows {
            transaction_ids
                .insert(row.map_err(|err| format!("解析事务内 TODO 项目 ID 失败: {err}"))?);
        }
        drop(stmt);

        for project in &missing_projects {
            if transaction_ids.contains(&project.id) {
                continue;
            }
            write_todo_project_in_transaction(tx, project)?;
            transaction_ids.insert(project.id.clone());
            imported.push(project.clone());
        }
        Ok(())
    })?;

    Ok(imported)
}

pub(super) fn apply_synced_todo_project_records(
    app: &AppHandle,
    projects: &[Value],
    removed_project_ids: &[String],
    unsynced_project_ids: &HashSet<String>,
) -> Result<bool, String> {
    let mut conn = crate::local_db::open_workspace_db(app)?;
    let tx = crate::local_db::begin_immediate_tx(&mut conn)
        .map_err(|err| format!("开启远端 TODO 项目合并事务失败: {err}"))?;
    let mut did_change = false;

    for value in projects {
        let remote = serde_json::from_value::<TodoProjectRecord>(value.clone())
            .map_err(|err| format!("解析远端 TODO 项目记录失败: {err}"))?;
        let remote = normalize_todo_project_record(remote)?;
        if unsynced_project_ids.contains(&remote.id) {
            continue;
        }
        let existing_updated_at: Option<String> = tx
            .query_row(
                "SELECT updated_at FROM todo_projects WHERE id = ?1",
                [&remote.id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|err| format!("读取本地 TODO 项目版本失败: {err}"))?;
        if existing_updated_at
            .as_deref()
            .is_some_and(|updated_at| updated_at > remote.updated_at.as_str())
        {
            continue;
        }
        write_todo_project_in_transaction(&tx, &remote)?;
        did_change = true;
    }

    for project_id in removed_project_ids {
        if unsynced_project_ids.contains(project_id) {
            continue;
        }
        tx.execute("DELETE FROM todo_projects WHERE id = ?1", [project_id])
            .map_err(|err| format!("删除远端 TODO 项目记录失败: {err}"))?;
        did_change = true;
    }

    tx.commit()
        .map_err(|err| format!("提交远端 TODO 项目合并事务失败: {err}"))?;
    Ok(did_change)
}
