use super::http_transport::{HttpSyncClient, SyncUploadError};
use super::outbox::{
    read_outbox_entries, remove_acked_outbox_entries, OutboxEntityKind, OutboxEntry,
    OutboxOperation,
};
use crate::accounts::credentials::load_account_token;
use crate::accounts::session::load_session;
use crate::todos::store::read_todo_index_unlocked;
use crate::todos::{
    apply_synced_card_comments, apply_synced_todo_changes, build_desktop_comment_notification,
    emit_unread_comment_summary, ensure_project_card_attachments_dir, find_remote_attachment_blob,
    MissingThumbTarget,
};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex, OnceLock};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::NotificationExt;

#[derive(Default)]
pub struct SyncExecutionLockState(pub tauri::async_runtime::Mutex<()>);

pub struct SyncExecutionReport {
    pub pushed_count: usize,
    pub pulled_cards: usize,
    pub pulled_notes: usize,
    pub conflicts_count: usize,
    pub remaining_pending: usize,
    pub fetched_thumbs: usize,
    pub isolated_attachments: usize,
    pub skipped_attachments: usize,
}

struct AttachmentSyncOutcome {
    uploaded_blobs: HashMap<String, (String, String)>,
    poison_ack_keys: Vec<(OutboxEntityKind, String, String)>,
    deferred_attachment_ids: HashSet<String>,
}

fn project_id_for_card(app: &AppHandle, card_id: &str) -> Option<String> {
    read_todo_index_unlocked(app)
        .ok()?
        .get("cards")?
        .as_array()?
        .iter()
        .find(|card| card["id"].as_str() == Some(card_id))?
        .get("projectId")?
        .as_str()
        .map(str::to_string)
}

fn read_local_blob_classified(path: &Path, label: &str) -> Result<Vec<u8>, SyncUploadError> {
    fs::read(path).map_err(|err| {
        let msg = format!("读取{label} {} 失败: {err}", path.display());
        if err.kind() == std::io::ErrorKind::NotFound {
            SyncUploadError::Permanent(msg)
        } else {
            SyncUploadError::Transient(msg)
        }
    })
}

fn partition_push_entries(
    entries: Vec<OutboxEntry>,
    poison_ids: &HashSet<String>,
    deferred_ids: &HashSet<String>,
) -> Vec<OutboxEntry> {
    entries
        .into_iter()
        .filter(|entry| {
            if entry.entity_kind == OutboxEntityKind::Attachment
                && entry.operation == OutboxOperation::Upsert
            {
                return !poison_ids.contains(&entry.entity_id)
                    && !deferred_ids.contains(&entry.entity_id);
            }
            true
        })
        .collect()
}

fn enrich_attachment_array_remote_keys(
    atts: &mut [Value],
    uploaded_blobs: &HashMap<String, (String, String)>,
) {
    for att in atts {
        let Some(att_id) = att["id"].as_str() else {
            continue;
        };
        if let Some((thumb_key, orig_key)) = uploaded_blobs.get(att_id) {
            att["syncState"] = json!("synced");
            if !thumb_key.is_empty() {
                att["remoteThumbKey"] = json!(thumb_key);
            }
            if !orig_key.is_empty() {
                att["remoteOriginalKey"] = json!(orig_key);
            }
        }
    }
}

fn enrich_card_outbox_media_keys(
    entries: &mut [OutboxEntry],
    uploaded_blobs: &HashMap<String, (String, String)>,
) {
    if uploaded_blobs.is_empty() {
        return;
    }
    for entry in entries.iter_mut() {
        if entry.entity_kind != OutboxEntityKind::Card || entry.operation != OutboxOperation::Upsert
        {
            continue;
        }
        if let Some(atts) = entry.payload["attachments"].as_array_mut() {
            enrich_attachment_array_remote_keys(atts, uploaded_blobs);
        }
        if let Some(subtasks) = entry.payload["subtasks"].as_array_mut() {
            for sub in subtasks {
                if let Some(atts) = sub["attachments"].as_array_mut() {
                    enrich_attachment_array_remote_keys(atts, uploaded_blobs);
                }
            }
        }
    }
}

async fn upload_single_attachment_entry(
    app: &AppHandle,
    client: &HttpSyncClient,
    entry: &OutboxEntry,
) -> Result<(String, String), SyncUploadError> {
    let att_id = &entry.entity_id;
    let card_id = entry.payload["cardId"].as_str().ok_or_else(|| {
        SyncUploadError::Permanent(format!("附件 {att_id} 缺少 cardId，无法同步上传"))
    })?;
    let sha256 = entry.payload["sha256"].as_str().ok_or_else(|| {
        SyncUploadError::Permanent(format!("附件 {att_id} 缺少 sha256 摘要，无法同步上传"))
    })?;
    let att_kind = entry.payload["kind"].as_str().unwrap_or("image");
    let file_name = entry.payload["fileName"]
        .as_str()
        .ok_or_else(|| SyncUploadError::Permanent(format!("附件 {att_id} 缺少文件名")))?;

    if att_kind == "file" {
        let mime_type = entry.payload["mimeType"]
            .as_str()
            .unwrap_or("application/octet-stream");
        let original_name = entry.payload["originalName"]
            .as_str()
            .filter(|v| !v.trim().is_empty())
            .unwrap_or(file_name);
        let presigned = client
            .presign_file_media(sha256, mime_type, original_name)
            .await?;
        let file_key = presigned
            .file_key
            .filter(|v| !v.is_empty())
            .ok_or_else(|| {
                SyncUploadError::Transient(format!("服务端未返回文件附件 {att_id} 的上传键"))
            })?;
        let file_upload_path = presigned
            .file_upload_path
            .filter(|v| !v.is_empty())
            .ok_or_else(|| {
                SyncUploadError::Transient(format!("服务端未返回文件附件 {att_id} 的上传地址"))
            })?;
        if !presigned.deduplicated {
            let dir = ensure_project_card_attachments_dir(
                app,
                project_id_for_card(app, card_id).as_deref(),
                card_id,
            )
            .map_err(SyncUploadError::Transient)?;
            let local_path = dir.join(file_name);
            let file_bytes = read_local_blob_classified(&local_path, "本地文件附件")?;
            client
                .upload_blob(&file_upload_path, file_bytes, sha256)
                .await?;
        }
        return Ok((String::new(), file_key));
    }

    let mime_type = entry.payload["mimeType"].as_str().unwrap_or("image/png");
    let thumb_name = entry.payload["thumbFileName"].as_str().unwrap_or("");
    let presigned = client.presign_media(sha256, mime_type).await?;
    if !presigned.deduplicated {
        let dir = ensure_project_card_attachments_dir(
            app,
            project_id_for_card(app, card_id).as_deref(),
            card_id,
        )
        .map_err(SyncUploadError::Transient)?;
        if !thumb_name.is_empty() {
            let thumb_path = dir.join(thumb_name);
            if thumb_path.is_file() {
                let thumb_bytes = read_local_blob_classified(&thumb_path, "本地缩略图")?;
                client
                    .upload_blob(&presigned.thumb_upload_path, thumb_bytes, sha256)
                    .await?;
            }
        }
        let orig_path = dir.join(file_name);
        let orig_bytes = read_local_blob_classified(&orig_path, "本地原图")?;
        client
            .upload_blob(&presigned.original_upload_path, orig_bytes, sha256)
            .await?;
    }
    Ok((presigned.thumb_key, presigned.original_key))
}

async fn upload_pending_attachments(
    app: &AppHandle,
    client: &HttpSyncClient,
    entries: &[OutboxEntry],
) -> Result<AttachmentSyncOutcome, String> {
    let mut uploaded_blobs = HashMap::new();
    let mut poison_ack_keys = Vec::new();
    let mut deferred_attachment_ids = HashSet::new();

    for entry in entries {
        if entry.entity_kind != OutboxEntityKind::Attachment
            || entry.operation != OutboxOperation::Upsert
        {
            continue;
        }
        match upload_single_attachment_entry(app, client, entry).await {
            Ok(keys) => {
                uploaded_blobs.insert(entry.entity_id.clone(), keys);
            }
            Err(SyncUploadError::Auth(msg)) => return Err(msg),
            Err(SyncUploadError::Permanent(msg)) => {
                eprintln!(
                    "[TIDYDESK][SYNC] Isolating permanent poison attachment {} from outbox: {msg}",
                    entry.entity_id
                );
                poison_ack_keys.push((
                    OutboxEntityKind::Attachment,
                    entry.entity_id.clone(),
                    entry.updated_at.clone(),
                ));
            }
            Err(SyncUploadError::Transient(msg)) => {
                eprintln!(
                    "[TIDYDESK][SYNC] Deferring transient attachment upload {} for next sync: {msg}",
                    entry.entity_id
                );
                deferred_attachment_ids.insert(entry.entity_id.clone());
            }
        }
    }

    Ok(AttachmentSyncOutcome {
        uploaded_blobs,
        poison_ack_keys,
        deferred_attachment_ids,
    })
}

async fn prefetch_missing_thumbnails(
    app: &AppHandle,
    client: &HttpSyncClient,
    targets: Vec<MissingThumbTarget>,
) -> usize {
    let mut fetched = 0usize;
    for target in targets {
        let Ok(bytes) = client
            .download_blob("thumb", &target.remote_thumb_key)
            .await
        else {
            continue;
        };
        let Ok(dir) = ensure_project_card_attachments_dir(
            app,
            project_id_for_card(app, &target.card_id).as_deref(),
            &target.card_id,
        ) else {
            continue;
        };
        let dest = dir.join(&target.thumb_file_name);
        if write_blob_atomically(&dest, &bytes).is_ok() {
            fetched += 1;
        }
    }
    fetched
}

fn write_blob_atomically(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|err| format!("failed to create media cache dir: {err}"))?;
    }
    let tmp = path.with_extension(format!("tmp.{}", crate::timestamp_string()));
    fs::write(&tmp, bytes).map_err(|err| format!("failed to write temp media blob: {err}"))?;
    fs::rename(&tmp, path).map_err(|err| {
        let _ = fs::remove_file(&tmp);
        format!("failed to finalize media blob: {err}")
    })
}

/// Run one explicit push-then-pull incremental sync cycle for the active account.
pub async fn execute_account_sync(app: &AppHandle) -> Result<SyncExecutionReport, String> {
    let exec_lock = app.state::<SyncExecutionLockState>();
    let _sync_guard = exec_lock.0.lock().await;

    let session = load_session(app)?;
    let user_id = session
        .active_user_id
        .as_deref()
        .ok_or_else(|| "纯本地模式未启用账号同步".to_string())?;
    let endpoint = session
        .server_endpoint
        .as_deref()
        .ok_or_else(|| "未配置云端同步服务端地址".to_string())?;
    let token = load_account_token(app, user_id)?
        .ok_or_else(|| "缺少有效的账号 Token，请重新输入凭据后重试".to_string())?;

    let client =
        HttpSyncClient::new(endpoint, user_id, &token)?.with_workspace(&session.workspace_id)?;
    let entries = read_outbox_entries(app)?;
    let attachment_outcome = upload_pending_attachments(app, &client, &entries).await?;
    let uploaded_blobs = attachment_outcome.uploaded_blobs;
    let isolated_attachments = attachment_outcome.poison_ack_keys.len();
    let skipped_attachments = attachment_outcome.deferred_attachment_ids.len();
    let poison_ids: HashSet<String> = attachment_outcome
        .poison_ack_keys
        .iter()
        .map(|(_, id, _)| id.clone())
        .collect();
    let mut push_entries = partition_push_entries(
        entries,
        &poison_ids,
        &attachment_outcome.deferred_attachment_ids,
    );
    enrich_card_outbox_media_keys(&mut push_entries, &uploaded_blobs);

    let sent_timestamps: HashMap<(String, String), String> = push_entries
        .iter()
        .map(|entry| {
            (
                (format!("{:?}", entry.entity_kind), entry.entity_id.clone()),
                entry.updated_at.clone(),
            )
        })
        .collect();

    let push_res = client.push_changes(&push_entries).await?;
    let mut acked_keys = attachment_outcome.poison_ack_keys;
    for ack in &push_res.acked {
        if let Some(ts) =
            sent_timestamps.get(&(format!("{:?}", ack.entity_kind), ack.entity_id.clone()))
        {
            acked_keys.push((ack.entity_kind.clone(), ack.entity_id.clone(), ts.clone()));
        }
    }
    let remaining_pending = remove_acked_outbox_entries(app, &acked_keys)?;

    let mut still_unsynced_cards = HashSet::new();
    let mut still_unsynced_comments = HashSet::new();
    let mut still_unsynced_projects = HashSet::new();
    for remaining in read_outbox_entries(app)? {
        match remaining.entity_kind {
            OutboxEntityKind::Card => {
                still_unsynced_cards.insert(remaining.entity_id);
            }
            OutboxEntityKind::CardComment => {
                still_unsynced_comments.insert(remaining.entity_id);
            }
            OutboxEntityKind::TodoProject => {
                still_unsynced_projects.insert(remaining.entity_id);
            }
            _ => {}
        }
    }

    let had_prior_cursor = session
        .last_sync_cursor
        .as_deref()
        .map(str::trim)
        .is_some_and(|v| !v.is_empty());

    let pull_res = client
        .pull_changes(session.last_sync_cursor.as_deref())
        .await?;

    let mut remote_cards_by_id: HashMap<String, Value> = HashMap::new();
    for card in push_res.merged_cards {
        if let Some(id) = card["id"].as_str() {
            remote_cards_by_id.insert(id.to_string(), card);
        }
    }
    for card in &pull_res.cards {
        if let Some(id) = card["id"].as_str() {
            remote_cards_by_id.insert(id.to_string(), card.clone());
        }
    }
    let merged_to_apply: Vec<Value> = remote_cards_by_id.into_values().collect();
    let pulled_cards_count = pull_res.cards.len();

    let missing_thumbs = apply_synced_todo_changes(
        app,
        &merged_to_apply,
        &pull_res.removed_card_ids,
        &uploaded_blobs,
        &still_unsynced_cards,
    )?;

    let fetched_thumbs = prefetch_missing_thumbnails(app, &client, missing_thumbs).await;

    let comment_sync_res = apply_synced_card_comments(
        app,
        &pull_res.card_comments,
        &pull_res.removed_card_comment_ids,
        &still_unsynced_comments,
    )?;

    crate::quick_notes::apply_pulled_quick_notes(
        app,
        &pull_res.quick_notes,
        &pull_res.removed_quick_note_ids,
    )?;

    let mut merged_projects_by_id = HashMap::new();
    for project in push_res
        .merged_todo_projects
        .iter()
        .chain(pull_res.todo_projects.iter())
    {
        if let Some(project_id) = project["id"].as_str() {
            merged_projects_by_id.insert(project_id.to_string(), project.clone());
        }
    }
    let merged_projects_to_apply: Vec<Value> = merged_projects_by_id.into_values().collect();
    crate::todos::apply_synced_todo_projects(
        app,
        &merged_projects_to_apply,
        &pull_res.removed_todo_project_ids,
        &still_unsynced_projects,
    )?;

    let next_cursor = if !pull_res.next_cursor.is_empty() {
        Some(pull_res.next_cursor)
    } else if !push_res.next_cursor.is_empty() {
        Some(push_res.next_cursor)
    } else {
        session.last_sync_cursor
    };

    crate::accounts::update_sync_cursor_and_timestamp(app, next_cursor, crate::timestamp_string())?;
    crate::todos::commands::refresh_and_emit_active_todo_state(app)?;
    let unread_summary = emit_unread_comment_summary(app)?;

    if had_prior_cursor && !comment_sync_res.new_alerts.is_empty() {
        if let Some(notif) = build_desktop_comment_notification(&comment_sync_res.new_alerts) {
            if let Err(err) = app
                .notification()
                .builder()
                .title(&notif.title)
                .body(&notif.body)
                .auto_cancel()
                .show()
            {
                eprintln!("[TIDYDESK] Failed to show comment notification: {err}");
            }
            let _ = app.emit(
                "todo-comment-notification",
                json!({
                    "title": notif.title,
                    "body": notif.body,
                    "cardId": notif.card_id,
                    "mentionCount": notif.mention_count,
                    "commentCount": notif.comment_count,
                    "unreadTotal": unread_summary.unread_total,
                    "mentionTotal": unread_summary.mention_total,
                }),
            );
        }
    }

    Ok(SyncExecutionReport {
        pushed_count: push_res.acked.len(),
        pulled_cards: pulled_cards_count,
        pulled_notes: pull_res.quick_notes.len() + pull_res.removed_quick_note_ids.len(),
        conflicts_count: push_res.conflicts.len(),
        remaining_pending,
        fetched_thumbs,
        isolated_attachments,
        skipped_attachments,
    })
}

const BLOB_DOWNLOAD_RECV_TIMEOUT_SECS: u64 = 180;
const MAX_TRACKED_DOWNLOAD_LOCKS: usize = 256;

static INFLIGHT_BLOB_DOWNLOADS: OnceLock<Mutex<HashMap<String, Arc<Mutex<()>>>>> = OnceLock::new();

fn prune_idle_download_locks(map: &mut HashMap<String, Arc<Mutex<()>>>) {
    if map.len() >= MAX_TRACKED_DOWNLOAD_LOCKS {
        map.retain(|_, lock| Arc::strong_count(lock) > 1);
    }
}

fn acquire_blob_download_lock(dedup_key: &str) -> Arc<Mutex<()>> {
    let registry = INFLIGHT_BLOB_DOWNLOADS.get_or_init(|| Mutex::new(HashMap::new()));
    let mut map = registry.lock().unwrap_or_else(|poison| poison.into_inner());
    if let Some(existing) = map.get(dedup_key) {
        return Arc::clone(existing);
    }
    prune_idle_download_locks(&mut map);
    let created = Arc::new(Mutex::new(()));
    map.insert(dedup_key.to_string(), Arc::clone(&created));
    created
}

/// Download and atomically cache a missing attachment blob from sync server, returning explicit errors.
pub fn download_and_cache_todo_attachment(
    app: &AppHandle,
    card_id: &str,
    file_name: &str,
) -> Result<Vec<u8>, String> {
    let session = load_session(app)?;
    let user_id = session
        .active_user_id
        .ok_or_else(|| "当前处于纯本地模式，无法从云端拉取附件".to_string())?;
    let endpoint = session
        .server_endpoint
        .ok_or_else(|| "未配置同步服务端地址，无法拉取云端附件".to_string())?;
    let token = load_account_token(app, &user_id)?
        .ok_or_else(|| "登录凭证缺失，请重新登录后再下载附件".to_string())?;
    let workspace_id = session.workspace_id;
    let (blob_kind, remote_key, cache_path) = find_remote_attachment_blob(app, card_id, file_name)?
        .ok_or_else(|| "该附件尚未上传到云端，无法下载".to_string())?;

    let dedup_key = format!("{user_id}:{workspace_id}:{card_id}:{file_name}");
    let key_lock = acquire_blob_download_lock(&dedup_key);
    let _inflight_guard = key_lock.lock().unwrap_or_else(|poison| poison.into_inner());

    // Another concurrent caller may have populated the local cache while we waited on the key lock.
    if cache_path.is_file() {
        if let Ok(cached) = fs::read(&cache_path) {
            return Ok(cached);
        }
    }

    let (tx, rx) = std::sync::mpsc::channel();
    tauri::async_runtime::spawn(async move {
        let res = async {
            let client =
                HttpSyncClient::new(&endpoint, &user_id, &token)?.with_workspace(&workspace_id)?;
            client.download_blob(blob_kind, &remote_key).await
        }
        .await;
        let _ = tx.send(res);
    });

    let bytes = rx
        .recv_timeout(std::time::Duration::from_secs(
            BLOB_DOWNLOAD_RECV_TIMEOUT_SECS,
        ))
        .map_err(|_| "下载云端附件超时，请检查网络连接".to_string())??;
    write_blob_atomically(&cache_path, &bytes)?;
    Ok(bytes)
}

/// Download a missing attachment blob lazily when requested by the custom asset protocol.
pub fn try_lazy_fetch_todo_attachment(
    app: &AppHandle,
    card_id: &str,
    file_name: &str,
) -> Option<Vec<u8>> {
    download_and_cache_todo_attachment(app, card_id, file_name).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn poison_attachment_partition_excludes_broken_and_deferred_but_keeps_healthy_and_cards() {
        let entries = vec![
            OutboxEntry {
                entity_kind: OutboxEntityKind::Attachment,
                entity_id: "att-poison".to_string(),
                operation: OutboxOperation::Upsert,
                payload: json!({ "cardId": "c1" }),
                actor_id: "u1".to_string(),
                updated_at: "100".to_string(),
            },
            OutboxEntry {
                entity_kind: OutboxEntityKind::Attachment,
                entity_id: "att-deferred".to_string(),
                operation: OutboxOperation::Upsert,
                payload: json!({ "cardId": "c1" }),
                actor_id: "u1".to_string(),
                updated_at: "101".to_string(),
            },
            OutboxEntry {
                entity_kind: OutboxEntityKind::Attachment,
                entity_id: "att-ok".to_string(),
                operation: OutboxOperation::Upsert,
                payload: json!({ "cardId": "c2" }),
                actor_id: "u1".to_string(),
                updated_at: "102".to_string(),
            },
            OutboxEntry {
                entity_kind: OutboxEntityKind::Attachment,
                entity_id: "att-delete".to_string(),
                operation: OutboxOperation::Delete,
                payload: json!({ "cardId": "c3" }),
                actor_id: "u1".to_string(),
                updated_at: "103".to_string(),
            },
            OutboxEntry {
                entity_kind: OutboxEntityKind::Card,
                entity_id: "c1".to_string(),
                operation: OutboxOperation::Upsert,
                payload: json!({ "title": "仍需正常同步的卡片" }),
                actor_id: "u1".to_string(),
                updated_at: "104".to_string(),
            },
        ];

        let poison_ids = HashSet::from(["att-poison".to_string()]);
        let deferred_ids = HashSet::from(["att-deferred".to_string()]);
        let kept = partition_push_entries(entries, &poison_ids, &deferred_ids);
        let kept_ids: Vec<String> = kept.into_iter().map(|e| e.entity_id).collect();
        assert_eq!(kept_ids, vec!["att-ok", "att-delete", "c1"]);
    }

    #[test]
    fn missing_local_blob_and_http_status_classification_distinguish_poison_from_transient() {
        let missing = read_local_blob_classified(
            Path::new("Z:/nonexistent_tidydesk_path_12345/missing.pdf"),
            "本地文件附件",
        );
        assert!(matches!(missing, Err(SyncUploadError::Permanent(_))));

        assert!(matches!(
            HttpSyncClient::classify_upload_status(reqwest::StatusCode::UNAUTHORIZED, "401".into()),
            SyncUploadError::Auth(_)
        ));
        assert!(matches!(
            HttpSyncClient::classify_upload_status(
                reqwest::StatusCode::PAYLOAD_TOO_LARGE,
                "413".into()
            ),
            SyncUploadError::Permanent(_)
        ));
        assert!(matches!(
            HttpSyncClient::classify_upload_status(
                reqwest::StatusCode::TOO_MANY_REQUESTS,
                "429".into()
            ),
            SyncUploadError::Transient(_)
        ));
        assert!(matches!(
            HttpSyncClient::classify_upload_status(reqwest::StatusCode::BAD_GATEWAY, "502".into()),
            SyncUploadError::Transient(_)
        ));
    }

    #[test]
    fn inflight_download_lock_dedups_same_key_and_prunes_idle_entries() {
        let a1 = acquire_blob_download_lock("u1:default:c1:report.pdf");
        let a2 = acquire_blob_download_lock("u1:default:c1:report.pdf");
        let b1 = acquire_blob_download_lock("u1:default:c2:report.pdf");
        assert!(Arc::ptr_eq(&a1, &a2));
        assert!(!Arc::ptr_eq(&a1, &b1));

        let mut fake_map = HashMap::new();
        for idx in 0..MAX_TRACKED_DOWNLOAD_LOCKS {
            fake_map.insert(format!("idle-{idx}"), Arc::new(Mutex::new(())));
        }
        let held = Arc::new(Mutex::new(()));
        fake_map.insert("active-held".to_string(), Arc::clone(&held));

        prune_idle_download_locks(&mut fake_map);
        assert_eq!(fake_map.len(), 1);
        assert!(fake_map.contains_key("active-held"));
    }
}
