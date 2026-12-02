use super::store::{read_hotkey_settings, HotkeyAction, StoredHotkeyBinding};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum HotkeyRegistrationStatus {
    Registered,
    Conflict,
    Disabled,
    #[default]
    Unset,
}

#[derive(Clone, Debug, Default)]
pub(super) struct RuntimeHotkeyBinding {
    pub registered_accelerator: Option<String>,
    pub status: HotkeyRegistrationStatus,
    pub message: Option<String>,
}

#[derive(Debug, Default)]
struct HotkeyRuntimeInner {
    bindings: HashMap<HotkeyAction, RuntimeHotkeyBinding>,
    recording_paused: bool,
}

#[derive(Debug, Default)]
pub struct HotkeyRuntimeState(Mutex<HotkeyRuntimeInner>);

pub fn register_configured_hotkeys(app: &AppHandle) {
    crate::capture::clear_pending_sticker_cache(app);
    match read_hotkey_settings(app) {
        Ok(settings) => {
            for binding in settings.bindings {
                register_stored_binding(app, binding);
            }
        }
        Err(err) => eprintln!("[TIDYDESK] Failed to read hotkey settings: {err}"),
    }
}

pub(super) fn retry_conflict_bindings(app: &AppHandle) -> Result<(), String> {
    let settings = read_hotkey_settings(app)?;
    for binding in settings.bindings {
        if !binding.enabled {
            continue;
        }
        let status = runtime_status(app, &binding.action)?;
        if matches!(
            status.status,
            HotkeyRegistrationStatus::Conflict | HotkeyRegistrationStatus::Unset
        ) && binding.accelerator.is_some()
        {
            register_stored_binding(app, binding);
        }
    }
    Ok(())
}

pub(super) fn set_recording_pause(app: &AppHandle, paused: bool) -> Result<(), String> {
    if paused {
        let to_unregister: Vec<String> = {
            let state = app.state::<HotkeyRuntimeState>();
            let mut inner = state
                .0
                .lock()
                .map_err(|_| "failed to lock hotkey runtime state".to_string())?;
            if inner.recording_paused {
                return Ok(());
            }
            inner.recording_paused = true;
            inner
                .bindings
                .values()
                .filter_map(|binding| binding.registered_accelerator.clone())
                .collect()
        };
        for acc in to_unregister {
            unregister_registered_accelerator(app, Some(&acc));
        }
        return Ok(());
    }

    let was_paused = {
        let state = app.state::<HotkeyRuntimeState>();
        let mut inner = state
            .0
            .lock()
            .map_err(|_| "failed to lock hotkey runtime state".to_string())?;
        let prev = inner.recording_paused;
        inner.recording_paused = false;
        prev
    };
    if !was_paused {
        return Ok(());
    }

    let settings = read_hotkey_settings(app)?;
    for binding in settings.bindings {
        register_stored_binding(app, binding);
    }
    Ok(())
}

pub(super) fn clear_recording_pause_flag(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<HotkeyRuntimeState>();
    let mut inner = state
        .0
        .lock()
        .map_err(|_| "failed to lock hotkey runtime state".to_string())?;
    inner.recording_paused = false;
    Ok(())
}

fn register_stored_binding(app: &AppHandle, binding: StoredHotkeyBinding) {
    if !binding.enabled {
        let _ = set_runtime_status(
            app,
            binding.action,
            RuntimeHotkeyBinding {
                registered_accelerator: None,
                status: HotkeyRegistrationStatus::Disabled,
                message: Some("快捷键已关闭".to_string()),
            },
        );
        return;
    }
    let Some(accelerator) = binding.accelerator else {
        let _ = set_runtime_status(
            app,
            binding.action,
            RuntimeHotkeyBinding {
                registered_accelerator: None,
                status: HotkeyRegistrationStatus::Unset,
                message: Some("未设置快捷键".to_string()),
            },
        );
        return;
    };
    match register_action_shortcut(app, binding.action.clone(), &accelerator) {
        Ok(()) => {
            let _ = set_runtime_status(
                app,
                binding.action,
                RuntimeHotkeyBinding {
                    registered_accelerator: Some(accelerator),
                    status: HotkeyRegistrationStatus::Registered,
                    message: Some("快捷键已生效".to_string()),
                },
            );
        }
        Err(err) => {
            let _ = set_runtime_status(
                app,
                binding.action,
                RuntimeHotkeyBinding {
                    registered_accelerator: None,
                    status: HotkeyRegistrationStatus::Conflict,
                    message: Some(format!("系统或其他应用已占用: {err}")),
                },
            );
        }
    }
}

pub(super) fn register_action_shortcut(
    app: &AppHandle,
    action: HotkeyAction,
    accelerator: &str,
) -> Result<(), String> {
    let callback_action = action.clone();
    app.global_shortcut()
        .on_shortcut(accelerator, move |app, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                handle_hotkey_action(app, &callback_action);
            }
        })
        .map_err(|err| err.to_string())
}

fn handle_hotkey_action(app: &AppHandle, action: &HotkeyAction) {
    match action {
        HotkeyAction::StartSnip => {
            let app_clone = app.clone();
            tauri::async_runtime::spawn_blocking(move || {
                if crate::capture::is_snip_session_busy(&app_clone) {
                    return;
                }
                if let Err(err) = crate::capture::open_snip_window(&app_clone) {
                    eprintln!("[TIDYDESK] Failed to open snip via hotkey: {err}");
                    crate::stickers::notify_sticker_message(&app_clone, "截屏失败", &err);
                }
            });
        }
        HotkeyAction::SnipAutoCopy => {
            let app_clone = app.clone();
            tauri::async_runtime::spawn_blocking(move || {
                if crate::capture::is_snip_session_busy(&app_clone) {
                    return;
                }
                if let Err(err) = crate::capture::open_snip_window_auto_copy(&app_clone) {
                    eprintln!("[TIDYDESK] Failed to open auto-copy snip via hotkey: {err}");
                    crate::stickers::notify_sticker_message(&app_clone, "截屏并复制失败", &err);
                }
            });
        }
        HotkeyAction::CustomSnip => {
            let app_clone = app.clone();
            tauri::async_runtime::spawn_blocking(move || {
                if crate::capture::is_snip_session_busy(&app_clone) {
                    return;
                }
                if let Err(err) = crate::capture::open_snip_window_custom(&app_clone) {
                    eprintln!("[TIDYDESK] Failed to open custom snip via hotkey: {err}");
                    crate::stickers::notify_sticker_message(&app_clone, "自定义截屏失败", &err);
                }
            });
        }
        HotkeyAction::PastePendingSticker => {
            let app_clone = app.clone();
            tauri::async_runtime::spawn_blocking(move || {
                if let Err(err) = crate::capture::paste_pending_sticker(&app_clone) {
                    eprintln!("[TIDYDESK] Failed to paste pending sticker: {err}");
                    crate::stickers::notify_sticker_message(&app_clone, "截图贴纸失败", &err);
                }
            });
        }
        HotkeyAction::ToggleAllStickersVisibility => {
            let app_clone = app.clone();
            tauri::async_runtime::spawn_blocking(move || {
                match crate::stickers::toggle_all_stickers_visibility(&app_clone) {
                    Ok((now_hidden, active_count)) => {
                        let summary = if now_hidden {
                            format!("已隐藏当前贴图组 {active_count} 张贴纸，再按一次恢复")
                        } else {
                            format!("已显示当前贴图组 {active_count} 张贴纸")
                        };
                        crate::stickers::notify_sticker_message(
                            &app_clone,
                            if now_hidden {
                                "贴图已隐藏"
                            } else {
                                "贴图已恢复显示"
                            },
                            &summary,
                        );
                    }
                    Err(err) => {
                        eprintln!("[TIDYDESK] Failed to toggle stickers visibility: {err}");
                        crate::stickers::notify_sticker_message(
                            &app_clone,
                            "切换贴图显示失败",
                            &err,
                        );
                    }
                }
            });
        }
        HotkeyAction::SwitchStickerGroup => {
            let app_clone = app.clone();
            tauri::async_runtime::spawn_blocking(move || {
                match crate::stickers::switch_to_next_sticker_group(&app_clone) {
                    Ok((_group_id, group_name, count)) => {
                        crate::stickers::notify_sticker_message(
                            &app_clone,
                            &format!("已切换至「{group_name}」"),
                            &format!("当前组共有 {count} 张贴纸"),
                        );
                    }
                    Err(err) => {
                        eprintln!("[TIDYDESK] Failed to switch sticker group: {err}");
                        crate::stickers::notify_sticker_message(&app_clone, "切换贴图组失败", &err);
                    }
                }
            });
        }
        HotkeyAction::ToggleQuickCapture => {
            let app_clone = app.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(err) =
                    crate::tool_windows::open_or_toggle_capture_window(&app_clone, true).await
                {
                    eprintln!("[TIDYDESK] Failed to toggle quick capture via hotkey: {err}");
                }
            });
        }
        HotkeyAction::NewStickyNote => {
            let app_clone = app.clone();
            tauri::async_runtime::spawn_blocking(move || {
                match crate::quick_notes::create_blank_sticky_note(&app_clone) {
                    Ok(note_id) => {
                        if let Err(err) =
                            crate::sticky_notes::open_sticky_note_sync(&app_clone, &note_id)
                        {
                            eprintln!(
                                "[TIDYDESK] Failed to open new sticky note via hotkey: {err}"
                            );
                        }
                    }
                    Err(err) => {
                        eprintln!("[TIDYDESK] Failed to create sticky note via hotkey: {err}");
                    }
                }
            });
        }
    }
}

pub(super) fn registered_accelerator(
    app: &AppHandle,
    action: &HotkeyAction,
) -> Result<Option<String>, String> {
    let state = app.state::<HotkeyRuntimeState>();
    let inner = state
        .0
        .lock()
        .map_err(|_| "failed to lock hotkey runtime state".to_string())?;
    Ok(inner
        .bindings
        .get(action)
        .and_then(|binding| binding.registered_accelerator.clone()))
}

pub(super) fn unregister_registered_accelerator(app: &AppHandle, accelerator: Option<&str>) {
    if let Some(accelerator) = accelerator {
        if app.global_shortcut().is_registered(accelerator) {
            if let Err(err) = app.global_shortcut().unregister(accelerator) {
                eprintln!("[TIDYDESK] Failed to unregister hotkey {accelerator}: {err}");
            }
        }
    }
}

pub(super) fn runtime_status(
    app: &AppHandle,
    action: &HotkeyAction,
) -> Result<RuntimeHotkeyBinding, String> {
    let state = app.state::<HotkeyRuntimeState>();
    let inner = state
        .0
        .lock()
        .map_err(|_| "failed to lock hotkey runtime state".to_string())?;
    Ok(inner.bindings.get(action).cloned().unwrap_or_default())
}

pub(super) fn set_runtime_status(
    app: &AppHandle,
    action: HotkeyAction,
    status: RuntimeHotkeyBinding,
) -> Result<(), String> {
    let state = app.state::<HotkeyRuntimeState>();
    let mut inner = state
        .0
        .lock()
        .map_err(|_| "failed to lock hotkey runtime state".to_string())?;
    inner.bindings.insert(action, status);
    Ok(())
}

pub(super) fn reset_runtime_and_register_all(
    app: &AppHandle,
    settings: &super::store::HotkeySettingsFile,
) -> Result<Vec<(HotkeyAction, String)>, String> {
    clear_recording_pause_flag(app)?;
    let mut failures = Vec::new();
    for binding in &settings.bindings {
        register_stored_binding(app, binding.clone());
        if binding.enabled {
            let status = runtime_status(app, &binding.action)?;
            if matches!(status.status, HotkeyRegistrationStatus::Conflict) {
                failures.push((
                    binding.action.clone(),
                    status
                        .message
                        .unwrap_or_else(|| "系统或其他应用已占用".to_string()),
                ));
            }
        }
    }
    Ok(failures)
}
