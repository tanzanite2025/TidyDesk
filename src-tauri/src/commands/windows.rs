use crate::capture::open_snip_window;
use crate::shell::{close_active_module, shell_snapshot, update_shell_state, ShellState};
use crate::tool_windows::{
    close_capture_window, close_settings_window, open_or_toggle_capture_window,
    open_or_toggle_settings_window, open_todo_window,
};
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use url::Url;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowControlPayload {
    action: String,
}

#[cfg(target_os = "windows")]
fn open_url_in_os_browser(raw_url: &str) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let wide_verb: Vec<u16> = "open\0".encode_utf16().collect();
    let wide_url: Vec<u16> = std::ffi::OsStr::new(raw_url)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let result = unsafe {
        ShellExecuteW(
            None,
            PCWSTR(wide_verb.as_ptr()),
            PCWSTR(wide_url.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    if (result.0 as isize) <= 32 {
        return Err(format!(
            "无法调用系统浏览器打开链接 (code {})",
            result.0 as isize
        ));
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn open_url_in_os_browser(_raw_url: &str) -> Result<(), String> {
    Err("打开外部链接仅支持 Windows 桌面端".to_string())
}

#[tauri::command]
pub async fn windows_open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim().to_string();
    let parsed = Url::parse(&trimmed).map_err(|err| format!("[CRITICAL] 无效链接: {err}"))?;
    if !matches!(parsed.scheme(), "http" | "https") || parsed.host_str().is_none() {
        return Err(format!(
            "[CRITICAL] 仅支持打开 http/https 外部链接，已拒绝: {}",
            parsed.scheme()
        ));
    }
    let safe_url = parsed.to_string();
    tauri::async_runtime::spawn_blocking(move || open_url_in_os_browser(&safe_url))
        .await
        .map_err(|err| format!("open external url task failed: {err}"))?
}

#[tauri::command]
pub fn windows_get_shell_state(shell: tauri::State<'_, ShellState>) -> Result<Value, String> {
    let snapshot = shell_snapshot(&shell)?;
    Ok(json!({
        "expanded": snapshot.expanded,
        "activeModule": snapshot.active_module,
    }))
}

#[tauri::command]
pub async fn windows_control(
    app: AppHandle,
    payload: WindowControlPayload,
) -> Result<Value, String> {
    match payload.action.as_str() {
        "close" => {
            tauri::async_runtime::spawn_blocking(move || {
                let shell = app.state::<ShellState>();
                close_active_module(&app, &shell)
            })
            .await
            .map_err(|err| format!("close shell window task failed: {err}"))??;
        }
        "minimize" => {
            tauri::async_runtime::spawn_blocking(move || {
                let shell = app.state::<ShellState>();
                let current = shell_snapshot(&shell)?;
                if let Some(module) = current.active_module {
                    if let Some(window) = app.get_webview_window(&module) {
                        window.minimize().map_err(|err| err.to_string())?;
                    }
                    update_shell_state(&app, &shell, false, None)?;
                }
                Ok::<(), String>(())
            })
            .await
            .map_err(|err| format!("minimize shell window task failed: {err}"))??;
        }
        "open-todos" => {
            open_todo_window(app, None).await?;
        }
        "open-capture" => {
            open_or_toggle_capture_window(&app, true).await?;
        }
        "close-capture" => {
            tauri::async_runtime::spawn_blocking(move || close_capture_window(&app))
                .await
                .map_err(|err| format!("close capture task failed: {err}"))??;
        }
        "open-settings" => {
            open_or_toggle_settings_window(&app, true).await?;
        }
        "close-settings" => {
            tauri::async_runtime::spawn_blocking(move || close_settings_window(&app))
                .await
                .map_err(|err| format!("close settings task failed: {err}"))??;
        }
        "close-panel" => {
            tauri::async_runtime::spawn_blocking(move || {
                let shell = app.state::<ShellState>();
                if shell_snapshot(&shell)?.active_module.as_deref() == Some("todos") {
                    return Err("Todo window lifecycle is managed by close_todo_window".to_string());
                }
                close_active_module(&app, &shell)
            })
            .await
            .map_err(|err| format!("close panel task failed: {err}"))??;
        }
        "start-screenshot" => {
            let app_handle = app.clone();
            let start_result =
                tauri::async_runtime::spawn_blocking(move || open_snip_window(&app_handle))
                    .await
                    .map_err(|err| format!("start screenshot task failed: {err}"))?;
            if let Err(err) = start_result {
                crate::stickers::notify_sticker_message(&app, "截图启动失败", &err);
                return Err(err);
            }
        }
        _ => return Err(format!("Unsupported window action: {}", payload.action)),
    }

    Ok(json!({ "success": true }))
}
