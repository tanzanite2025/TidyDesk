#![cfg_attr(
    all(not(debug_assertions), target_os = "windows"),
    windows_subsystem = "windows"
)]

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::Manager;

mod accounts;
mod asset_protocol;
mod backup;
mod capture;
mod commands;
mod hotkeys;
mod local_db;
mod paths;
mod persistence;
mod quick_notes;
mod resident;
mod shell;
mod stickers;
mod sticky_notes;
mod sync;
mod todos;
mod tool_windows;
mod updates;
mod workspace_runtime;

pub use crate::paths::{
    is_path_inside, is_path_inside_resolved, resolve_path_for_comparison, timestamp_string,
};

use accounts::{
    accounts_change_password, accounts_create_workspace, accounts_create_workspace_invite,
    accounts_get_session, accounts_import_local_todos, accounts_join_workspace_by_invite,
    accounts_list_remote_sessions, accounts_list_workspace_invites,
    accounts_list_workspace_members, accounts_list_workspaces, accounts_login_with_password,
    accounts_logout_to_local, accounts_register_with_password, accounts_revoke_remote_session,
    accounts_revoke_workspace_invite, accounts_switch_session, AccountSessionState,
};
use backup::{
    backup_create_snapshot, backup_delete_snapshot, backup_get_overview, backup_list_snapshots,
    backup_restore_snapshot, backup_verify_snapshot, BackupStorageLockState,
};
use capture::{snip_cancel, snip_complete_selection, snip_get_background_image, SnipCaptureState};
use commands::clipboard::clipboard_read_text;
use commands::events::{events_send, UserInteractionState};
#[cfg(any(debug_assertions, feature = "e2e-tests"))]
use commands::tests::{
    tests_get_window_snapshot, tests_open_settings_window, tests_reset_window_state,
    tests_start_snip,
};
use commands::windows::{windows_control, windows_get_shell_state, windows_open_external_url};
use hotkeys::{
    hotkeys_get_settings, hotkeys_reset_defaults, hotkeys_retry_conflicts,
    hotkeys_set_recording_pause, hotkeys_update_binding, hotkeys_validate_binding,
    HotkeyRuntimeState,
};
use quick_notes::{
    quick_notes_create_note, quick_notes_delete_note, quick_notes_read_state,
    quick_notes_update_note, QuickNotesStoreState,
};
use resident::{
    resident_get_settings, resident_hide_handle, resident_open_settings, resident_show_handle,
    resident_update_settings,
};
use shell::{apply_window_bounds, ensure_handle_window, handle_window_bounds, ShellState};
use stickers::{
    schedule_restore_stickers, sticker_close, sticker_copy, sticker_get, sticker_save_as,
    sticker_toggle_pin, StickerStoreState,
};
use sticky_notes::{
    schedule_restore_sticky_notes, sticky_notes_list, sticky_notes_open, sticky_notes_unpin,
    sticky_notes_update_options, StickyNotesStoreState, StickyRuntimeState,
};
use sync::{
    sync_clear_outbox, sync_get_status, sync_list_outbox, sync_run_once, sync_set_realtime_enabled,
    SyncExecutionLockState, SyncOutboxState, SyncRealtimeState,
};
use todos::{
    todos_add_attachment_bytes, todos_add_card_comment, todos_archive_done_cards,
    todos_create_card, todos_delete_attachment, todos_delete_card, todos_delete_card_comment,
    todos_delete_card_draft, todos_ensure_project_directory, todos_get_card_detail,
    todos_get_card_draft, todos_get_counts, todos_get_unread_comment_summary,
    todos_import_projects, todos_list_archived_cards, todos_list_card_comments,
    todos_list_projects, todos_mark_all_comments_read, todos_mark_card_comments_read,
    todos_move_card, todos_open_attachment_file, todos_pick_and_add_attachment,
    todos_pick_and_add_file_attachment, todos_read_state, todos_set_card_cover,
    todos_start_snip_for_card, todos_update_attachment_meta, todos_update_card,
    todos_upsert_card_draft, todos_upsert_project, TodoStoreState,
};
use tool_windows::{
    close_todo_window, open_todo_window, todos_consume_pending_focus_card, TodoFocusCardState,
};
use updates::{
    updates_ack_prepare_for_update, updates_cancel_download, updates_check, updates_download,
    updates_get_metadata, updates_get_state, updates_install, UpdaterSessionState,
};

#[cfg(any(debug_assertions, feature = "e2e-tests"))]
macro_rules! tidydesk_generate_handler {
    () => {
        tauri::generate_handler![
            windows_control,
            windows_get_shell_state,
            windows_open_external_url,
            tests_open_settings_window,
            tests_start_snip,
            tests_get_window_snapshot,
            tests_reset_window_state,
            clipboard_read_text,
            events_send,
            snip_complete_selection,
            snip_cancel,
            snip_get_background_image,
            sticker_get,
            sticker_toggle_pin,
            sticker_copy,
            sticker_save_as,
            sticker_close,
            updates_get_metadata,
            updates_get_state,
            updates_check,
            updates_download,
            updates_cancel_download,
            updates_install,
            updates_ack_prepare_for_update,
            todos_read_state,
            todos_get_counts,
            todos_create_card,
            todos_update_card,
            todos_archive_done_cards,
            todos_list_archived_cards,
            todos_get_card_draft,
            todos_upsert_card_draft,
            todos_delete_card_draft,
            todos_delete_card,
            todos_move_card,
            todos_get_card_detail,
            todos_ensure_project_directory,
            todos_list_projects,
            todos_upsert_project,
            todos_import_projects,
            todos_add_attachment_bytes,
            todos_pick_and_add_attachment,
            todos_pick_and_add_file_attachment,
            todos_open_attachment_file,
            todos_delete_attachment,
            todos_set_card_cover,
            todos_update_attachment_meta,
            todos_start_snip_for_card,
            todos_list_card_comments,
            todos_add_card_comment,
            todos_delete_card_comment,
            todos_get_unread_comment_summary,
            todos_mark_card_comments_read,
            todos_mark_all_comments_read,
            todos_consume_pending_focus_card,
            accounts_get_session,
            accounts_switch_session,
            accounts_login_with_password,
            accounts_register_with_password,
            accounts_change_password,
            accounts_list_remote_sessions,
            accounts_revoke_remote_session,
            accounts_list_workspaces,
            accounts_list_workspace_members,
            accounts_create_workspace,
            accounts_create_workspace_invite,
            accounts_list_workspace_invites,
            accounts_revoke_workspace_invite,
            accounts_join_workspace_by_invite,
            accounts_logout_to_local,
            accounts_import_local_todos,
            sync_get_status,
            sync_list_outbox,
            sync_clear_outbox,
            sync_run_once,
            sync_set_realtime_enabled,
            quick_notes_read_state,
            quick_notes_create_note,
            quick_notes_update_note,
            quick_notes_delete_note,
            sticky_notes_list,
            sticky_notes_open,
            sticky_notes_unpin,
            sticky_notes_update_options,
            resident_get_settings,
            resident_update_settings,
            resident_show_handle,
            resident_hide_handle,
            resident_open_settings,
            hotkeys_get_settings,
            hotkeys_validate_binding,
            hotkeys_update_binding,
            hotkeys_reset_defaults,
            hotkeys_retry_conflicts,
            hotkeys_set_recording_pause,
            open_todo_window,
            close_todo_window,
            backup_list_snapshots,
            backup_get_overview,
            backup_create_snapshot,
            backup_verify_snapshot,
            backup_restore_snapshot,
            backup_delete_snapshot
        ]
    };
}

#[cfg(not(any(debug_assertions, feature = "e2e-tests")))]
macro_rules! tidydesk_generate_handler {
    () => {
        tauri::generate_handler![
            windows_control,
            windows_get_shell_state,
            windows_open_external_url,
            clipboard_read_text,
            events_send,
            snip_complete_selection,
            snip_cancel,
            snip_get_background_image,
            sticker_get,
            sticker_toggle_pin,
            sticker_copy,
            sticker_save_as,
            sticker_close,
            updates_get_metadata,
            updates_get_state,
            updates_check,
            updates_download,
            updates_cancel_download,
            updates_install,
            updates_ack_prepare_for_update,
            todos_read_state,
            todos_get_counts,
            todos_create_card,
            todos_update_card,
            todos_archive_done_cards,
            todos_list_archived_cards,
            todos_get_card_draft,
            todos_upsert_card_draft,
            todos_delete_card_draft,
            todos_delete_card,
            todos_move_card,
            todos_get_card_detail,
            todos_ensure_project_directory,
            todos_list_projects,
            todos_upsert_project,
            todos_import_projects,
            todos_add_attachment_bytes,
            todos_pick_and_add_attachment,
            todos_pick_and_add_file_attachment,
            todos_open_attachment_file,
            todos_delete_attachment,
            todos_set_card_cover,
            todos_update_attachment_meta,
            todos_start_snip_for_card,
            todos_list_card_comments,
            todos_add_card_comment,
            todos_delete_card_comment,
            todos_get_unread_comment_summary,
            todos_mark_card_comments_read,
            todos_mark_all_comments_read,
            todos_consume_pending_focus_card,
            accounts_get_session,
            accounts_switch_session,
            accounts_login_with_password,
            accounts_register_with_password,
            accounts_change_password,
            accounts_list_remote_sessions,
            accounts_revoke_remote_session,
            accounts_list_workspaces,
            accounts_list_workspace_members,
            accounts_create_workspace,
            accounts_create_workspace_invite,
            accounts_list_workspace_invites,
            accounts_revoke_workspace_invite,
            accounts_join_workspace_by_invite,
            accounts_logout_to_local,
            accounts_import_local_todos,
            sync_get_status,
            sync_list_outbox,
            sync_clear_outbox,
            sync_run_once,
            sync_set_realtime_enabled,
            quick_notes_read_state,
            quick_notes_create_note,
            quick_notes_update_note,
            quick_notes_delete_note,
            sticky_notes_list,
            sticky_notes_open,
            sticky_notes_unpin,
            sticky_notes_update_options,
            resident_get_settings,
            resident_update_settings,
            resident_show_handle,
            resident_hide_handle,
            resident_open_settings,
            hotkeys_get_settings,
            hotkeys_validate_binding,
            hotkeys_update_binding,
            hotkeys_reset_defaults,
            hotkeys_retry_conflicts,
            hotkeys_set_recording_pause,
            open_todo_window,
            close_todo_window,
            backup_list_snapshots,
            backup_get_overview,
            backup_create_snapshot,
            backup_verify_snapshot,
            backup_restore_snapshot,
            backup_delete_snapshot
        ]
    };
}

fn main() {
    let result = tauri::Builder::default()
        .register_uri_scheme_protocol("tidydesk-asset", |ctx, request| {
            asset_protocol::handle_asset_request(ctx.app_handle(), request.uri().path())
        })
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let app_handle = app.clone();
            tauri::async_runtime::spawn_blocking(move || {
                let _ = crate::resident::show_handle_window(&app_handle);
            });
        }))
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .app_name("TidyDesk")
                .build(),
        )
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(ShellState::default())
        .manage(UserInteractionState::default())
        .manage(StickerStoreState::default())
        .manage(SnipCaptureState::default())
        .manage(TodoStoreState::default())
        .manage(TodoFocusCardState::default())
        .manage(AccountSessionState::default())
        .manage(SyncOutboxState::default())
        .manage(SyncExecutionLockState::default())
        .manage(BackupStorageLockState::default())
        .manage(SyncRealtimeState::default())
        .manage(QuickNotesStoreState::default())
        .manage(StickyNotesStoreState::default())
        .manage(StickyRuntimeState::default())
        .manage(UpdaterSessionState::default())
        .manage(HotkeyRuntimeState::default())
        .setup(|app| {
            let show_handle =
                MenuItem::with_id(app, "show_handle", "显示桌面把手", true, None::<&str>)?;
            let hide_handle =
                MenuItem::with_id(app, "hide_handle", "隐藏到托盘", true, None::<&str>)?;
            let settings = MenuItem::with_id(app, "settings", "设置", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_handle, &hide_handle, &settings, &quit])?;
            let tray_icon = app.default_window_icon().cloned().ok_or_else(|| {
                std::io::Error::new(
                    std::io::ErrorKind::NotFound,
                    "[CRITICAL] Default window icon not found for system tray",
                )
            })?;
            let _tray = TrayIconBuilder::with_id("main")
                .icon(tray_icon)
                .menu(&menu)
                .show_menu_on_left_click(false)
                .tooltip("TidyDesk")
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show_handle" => {
                        let app_handle = app.clone();
                        tauri::async_runtime::spawn_blocking(move || {
                            let _ = crate::resident::show_handle_window(&app_handle);
                        });
                    }
                    "hide_handle" => {
                        let app_handle = app.clone();
                        tauri::async_runtime::spawn_blocking(move || {
                            let _ = crate::resident::hide_handle_window(&app_handle);
                        });
                    }
                    "settings" => {
                        let app_handle = app.clone();
                        tauri::async_runtime::spawn_blocking(move || {
                            let _ = crate::resident::open_resident_settings(&app_handle);
                        });
                    }
                    "quit" => {
                        crate::sticky_notes::mark_app_exiting(app);
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app_handle = tray.app_handle().clone();
                        tauri::async_runtime::spawn_blocking(move || {
                            let _ = crate::resident::show_handle_window(&app_handle);
                        });
                    }
                })
                .build(app)?;
            let handle = app.handle().clone();
            let resident_settings = resident::read_resident_settings(&handle);
            if resident_settings.auto_update_check_enabled {
                updates::start_update_auto_check(
                    handle.clone(),
                    std::time::Duration::from_secs(15),
                );
            }
            hotkeys::register_configured_hotkeys(&handle);
            let _ = ensure_handle_window(&handle);
            if let Ok(bounds) = handle_window_bounds(&handle) {
                let _ = apply_window_bounds(&handle, "handle", bounds);
            }
            if !resident_settings.launch_minimized {
                if let Some(window) = handle.get_webview_window("handle") {
                    let _ = window.show();
                    let _ = window.set_always_on_top(true);
                }
            }
            schedule_restore_stickers(handle.clone());
            schedule_restore_sticky_notes(handle.clone());
            sync::schedule_restore_realtime_sync(handle.clone());
            todos::schedule_todo_due_reminders(handle.clone());
            Ok(())
        })
        .invoke_handler(tidydesk_generate_handler!())
        .build(tauri::generate_context!());
    match result {
        Ok(app) => {
            app.run(|app_handle, event| match event {
                tauri::RunEvent::ExitRequested { api, code, .. } => {
                    if code.is_none() {
                        api.prevent_exit();
                        return;
                    }
                    crate::sticky_notes::mark_app_exiting(app_handle);
                }
                tauri::RunEvent::Exit => {
                    crate::sticky_notes::mark_app_exiting(app_handle);
                }
                _ => {}
            });
        }
        Err(err) => {
            eprintln!("[TIDYDESK] failed to run TidyDesk: {err}");
            std::process::exit(1);
        }
    }
}
