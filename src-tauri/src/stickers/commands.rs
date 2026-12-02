use super::model::{
    is_sticker_visible, next_sticker_group, sanitize_sticker_id, StickerDataPayload,
    StickerPinResultPayload, StickerRecord, StickerStateFile, StickerUpdatedPayload,
    StickerWindowBounds, STICKER_UPDATED_EVENT,
};
use super::native_window::{
    close_native_sticker, ensure_native_sticker, sync_native_stickers_visibility,
    update_native_sticker_pin,
};
use super::store::{
    ensure_storage, images_root, mutate_sticker_state, read_sticker_state, upsert_sticker,
};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tauri_plugin_notification::NotificationExt;

pub fn notify_sticker_message(app: &AppHandle, title: &str, body: &str) {
    if let Err(err) = app
        .notification()
        .builder()
        .title(title)
        .body(body)
        .auto_cancel()
        .show()
    {
        eprintln!("[TIDYDESK] Failed to show sticker notification: {err}");
    }
}

fn collect_visible_stickers(state: &StickerStateFile) -> Vec<StickerRecord> {
    state
        .stickers
        .iter()
        .filter(|sticker| is_sticker_visible(state, sticker))
        .cloned()
        .collect()
}

pub fn schedule_restore_stickers(app: AppHandle) {
    tauri::async_runtime::spawn_blocking(move || {
        std::thread::sleep(Duration::from_millis(600));
        let state = match mutate_sticker_state(&app, |state| {
            state
                .stickers
                .retain(|sticker| Path::new(&sticker.image_path).exists());
            Ok(state.clone())
        }) {
            Ok(snapshot) => snapshot,
            Err(err) => {
                eprintln!("[TIDYDESK] Failed to read stickers for delayed restore: {err}");
                return;
            }
        };

        for sticker in &state.stickers {
            if !is_sticker_visible(&state, sticker) {
                continue;
            }
            if let Err(err) = ensure_native_sticker(&app, sticker) {
                eprintln!("[TIDYDESK] Failed to restore sticker {}: {err}", sticker.id);
            }
        }
    });
}

pub fn create_sticker_from_png(
    app: &AppHandle,
    png: &[u8],
    bounds: StickerWindowBounds,
) -> Result<String, String> {
    let sticker_id = format!(
        "sticker-{}-{}",
        crate::timestamp_string(),
        std::process::id()
    );
    let image_path = images_root(app)?.join(format!("{sticker_id}.png"));
    fs::write(&image_path, png).map_err(|err| format!("failed to write sticker image: {err}"))?;

    let (sticker, visible_after_create) = mutate_sticker_state(app, |state| {
        let sticker = StickerRecord {
            id: sticker_id.clone(),
            image_path: image_path.display().to_string(),
            bounds,
            always_on_top: false,
            created_at: crate::timestamp_string(),
            group_id: state.active_group_id.clone(),
        };
        // Pasting a new sticker while hidden should immediately reveal the active group.
        state.all_hidden = false;
        upsert_sticker(state, sticker.clone());
        Ok((sticker, collect_visible_stickers(state)))
    })?;
    if let Err(err) = ensure_native_sticker(app, &sticker) {
        let _ = mutate_sticker_state(app, |state| {
            state.stickers.retain(|item| item.id != sticker_id);
            Ok(())
        });
        let _ = fs::remove_file(&image_path);
        return Err(err);
    }
    let _ = sync_native_stickers_visibility(app, &visible_after_create);
    Ok(sticker_id)
}

pub fn toggle_all_stickers_visibility(app: &AppHandle) -> Result<(bool, usize), String> {
    ensure_storage(app)?;
    let (now_hidden, visible_stickers, active_group_count) = mutate_sticker_state(app, |state| {
        state.all_hidden = !state.all_hidden;
        let active_count = state
            .stickers
            .iter()
            .filter(|s| s.group_id == state.active_group_id)
            .count();
        Ok((
            state.all_hidden,
            collect_visible_stickers(state),
            active_count,
        ))
    })?;
    sync_native_stickers_visibility(app, &visible_stickers)?;
    Ok((now_hidden, active_group_count))
}

pub fn switch_to_next_sticker_group(app: &AppHandle) -> Result<(String, String, usize), String> {
    ensure_storage(app)?;
    let (group_id, group_name, group_count, visible_stickers) =
        mutate_sticker_state(app, |state| {
            let next_group = next_sticker_group(state)
                .ok_or_else(|| "no sticker group available".to_string())?;
            state.active_group_id = next_group.id.clone();
            state.all_hidden = false;
            let count = state
                .stickers
                .iter()
                .filter(|s| s.group_id == state.active_group_id)
                .count();
            Ok((
                next_group.id,
                next_group.name,
                count,
                collect_visible_stickers(state),
            ))
        })?;
    sync_native_stickers_visibility(app, &visible_stickers)?;
    Ok((group_id, group_name, group_count))
}

pub fn move_sticker_to_next_group_by_id(
    app: &AppHandle,
    sticker_id: &str,
) -> Result<String, String> {
    ensure_storage(app)?;
    let (target_group_name, visible_stickers) = mutate_sticker_state(app, |state| {
        let next_group =
            next_sticker_group(state).ok_or_else(|| "no sticker group available".to_string())?;
        let Some(sticker) = state.stickers.iter_mut().find(|item| item.id == sticker_id) else {
            return Err("Sticker not found".to_string());
        };
        let target = if sticker.group_id == next_group.id {
            state
                .groups
                .iter()
                .find(|g| g.id != sticker.group_id)
                .cloned()
                .unwrap_or(next_group)
        } else {
            next_group
        };
        sticker.group_id = target.id.clone();
        Ok((target.name, collect_visible_stickers(state)))
    })?;
    sync_native_stickers_visibility(app, &visible_stickers)?;
    Ok(target_group_name)
}

pub fn toggle_sticker_pin_by_id(app: &AppHandle, sticker_id: &str) -> Result<Option<bool>, String> {
    ensure_storage(app)?;
    let Some(always_on_top) = mutate_sticker_state(app, |state| {
        let Some(sticker) = state.stickers.iter_mut().find(|item| item.id == sticker_id) else {
            return Ok(None);
        };
        sticker.always_on_top = !sticker.always_on_top;
        Ok(Some(sticker.always_on_top))
    })?
    else {
        return Ok(None);
    };

    update_native_sticker_pin(sticker_id, always_on_top)?;

    app.emit(
        STICKER_UPDATED_EVENT,
        StickerUpdatedPayload {
            id: sticker_id.to_string(),
            always_on_top,
        },
    )
    .map_err(|err| err.to_string())?;

    Ok(Some(always_on_top))
}

pub fn copy_sticker_by_id(app: &AppHandle, sticker_id: &str) -> Result<(), String> {
    ensure_storage(app)?;
    let state = read_sticker_state(app)?;
    let Some(sticker) = state.stickers.iter().find(|item| item.id == sticker_id) else {
        return Err("Sticker not found".to_string());
    };
    let png_bytes = fs::read(&sticker.image_path)
        .map_err(|err| format!("failed to read sticker image: {err}"))?;
    crate::capture::copy_png_bytes_to_clipboard(&png_bytes)
}

pub fn save_sticker_as_by_id(app: &AppHandle, sticker_id: &str) -> Result<Option<PathBuf>, String> {
    ensure_storage(app)?;
    let state = read_sticker_state(app)?;
    let Some(sticker) = state.stickers.iter().find(|item| item.id == sticker_id) else {
        return Err("Sticker not found".to_string());
    };
    let source_path = PathBuf::from(&sticker.image_path);
    if !source_path.exists() {
        return Err("Sticker image does not exist".to_string());
    }
    let png_bytes =
        fs::read(&source_path).map_err(|err| format!("failed to read sticker image: {err}"))?;
    let default_name = format!("TidyDesk-{}.png", sticker.id);
    crate::capture::save_png_bytes_with_dialog(&png_bytes, "保存截图贴纸", &default_name)
}

pub fn close_sticker_by_id(app: &AppHandle, sticker_id: &str) -> Result<(), String> {
    ensure_storage(app)?;
    let state = read_sticker_state(app)?;
    let sticker = state
        .stickers
        .iter()
        .find(|item| item.id == sticker_id)
        .cloned();

    close_native_sticker(sticker_id)?;
    let Some(sticker) = sticker else {
        return Ok(());
    };

    let image_path = PathBuf::from(&sticker.image_path);
    let staged_delete_path = if image_path.exists() {
        let delete_path = staged_sticker_delete_path(&image_path, sticker_id);
        fs::rename(&image_path, &delete_path)
            .map_err(|err| format!("failed to stage sticker image deletion: {err}"))?;
        Some(delete_path)
    } else {
        None
    };

    if let Err(err) = mutate_sticker_state(app, |state| {
        state.stickers.retain(|item| item.id != sticker_id);
        Ok(())
    }) {
        if let Some(delete_path) = &staged_delete_path {
            let _ = fs::rename(delete_path, &image_path);
        }
        let _ = ensure_native_sticker(app, &sticker);
        return Err(err);
    }

    if let Some(delete_path) = staged_delete_path {
        if let Err(err) = fs::remove_file(&delete_path) {
            eprintln!(
                "[TIDYDESK] Failed to remove staged sticker image {}: {err}",
                delete_path.display()
            );
        }
    }
    Ok(())
}

#[tauri::command]
pub fn sticker_get(
    app: AppHandle,
    sticker_id: String,
) -> Result<Option<StickerDataPayload>, String> {
    ensure_storage(&app)?;
    let state = read_sticker_state(&app)?;
    let Some(sticker) = state.stickers.iter().find(|item| item.id == sticker_id) else {
        return Ok(None);
    };
    let image_path = PathBuf::from(&sticker.image_path);
    if !image_path.exists() {
        return Ok(None);
    }

    Ok(Some(StickerDataPayload {
        id: sticker.id.clone(),
        image_path: image_path.display().to_string(),
        always_on_top: sticker.always_on_top,
        created_at: sticker.created_at.clone(),
    }))
}

#[tauri::command]
pub async fn sticker_toggle_pin(
    app: AppHandle,
    sticker_id: String,
) -> Result<StickerPinResultPayload, String> {
    tauri::async_runtime::spawn_blocking(move || {
        match toggle_sticker_pin_by_id(&app, &sticker_id)? {
            Some(always_on_top) => Ok(StickerPinResultPayload {
                success: true,
                always_on_top: Some(always_on_top),
            }),
            None => Ok(StickerPinResultPayload {
                success: false,
                always_on_top: None,
            }),
        }
    })
    .await
    .map_err(|err| format!("sticker toggle pin task failed: {err}"))?
}

#[tauri::command]
pub async fn sticker_copy(app: AppHandle, sticker_id: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || copy_sticker_by_id(&app, &sticker_id))
        .await
        .map_err(|err| format!("sticker copy task failed: {err}"))??;
    Ok(json!({ "success": true }))
}

#[tauri::command]
pub async fn sticker_save_as(app: AppHandle, sticker_id: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || match save_sticker_as_by_id(&app, &sticker_id)? {
        Some(file_path) => Ok(json!({
            "success": true,
            "filePath": file_path.display().to_string(),
        })),
        None => Ok(json!({ "success": false, "canceled": true })),
    })
    .await
    .map_err(|err| format!("sticker save as task failed: {err}"))?
}

#[tauri::command]
pub async fn sticker_close(app: AppHandle, sticker_id: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || close_sticker_by_id(&app, &sticker_id))
        .await
        .map_err(|err| format!("sticker close task failed: {err}"))??;
    Ok(json!({ "success": true }))
}

fn staged_sticker_delete_path(image_path: &Path, sticker_id: &str) -> PathBuf {
    let file_name = image_path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("sticker.png");
    image_path.with_file_name(format!(
        "{file_name}.{}.{}.deleting",
        sanitize_sticker_id(sticker_id),
        crate::timestamp_string()
    ))
}
