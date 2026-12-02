use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

const HOTKEY_SETTINGS_FILE: &str = "hotkeys.json";
pub(super) const HOTKEY_SETTINGS_VERSION: u32 = 2;
pub(super) const DEFAULT_START_SNIP: &str = "f1";
pub(super) const DEFAULT_SNIP_AUTO_COPY: &str = "ctrl+f1";
pub(super) const DEFAULT_CUSTOM_SNIP: &str = "shift+f1";
pub(super) const DEFAULT_PASTE_PENDING_STICKER: &str = "f3";
pub(super) const DEFAULT_TOGGLE_STICKERS_VISIBILITY: &str = "shift+f3";
pub(super) const DEFAULT_SWITCH_STICKER_GROUP: &str = "ctrl+f3";

#[derive(Clone, Debug, Deserialize, Eq, Hash, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum HotkeyAction {
    StartSnip,
    SnipAutoCopy,
    CustomSnip,
    PastePendingSticker,
    ToggleAllStickersVisibility,
    SwitchStickerGroup,
    ToggleQuickCapture,
    NewStickyNote,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct StoredHotkeyBinding {
    pub action: HotkeyAction,
    pub accelerator: Option<String>,
    pub enabled: bool,
    pub updated_at: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct HotkeySettingsFile {
    pub version: u32,
    pub bindings: Vec<StoredHotkeyBinding>,
}

pub(super) fn action_label(action: &HotkeyAction) -> &'static str {
    match action {
        HotkeyAction::StartSnip => "截屏",
        HotkeyAction::SnipAutoCopy => "截屏并自动复制",
        HotkeyAction::CustomSnip => "自定义截屏",
        HotkeyAction::PastePendingSticker => "贴图",
        HotkeyAction::ToggleAllStickersVisibility => "隐藏/显示所有贴图",
        HotkeyAction::SwitchStickerGroup => "切换到另一贴图组",
        HotkeyAction::ToggleQuickCapture => "打开/收起快捷记录",
        HotkeyAction::NewStickyNote => "一键新建桌面便签",
    }
}

fn parse_hotkey_settings_tolerant(raw: &str) -> Result<HotkeySettingsFile, serde_json::Error> {
    let mut doc: serde_json::Value = serde_json::from_str(raw)?;
    if let Some(bindings) = doc.get_mut("bindings").and_then(|v| v.as_array_mut()) {
        bindings.retain(|item| {
            item.get("action").and_then(|v| v.as_str()) != Some("toggle_files_drawer")
        });
    }
    serde_json::from_value(doc)
}

pub(super) fn read_hotkey_settings(app: &AppHandle) -> Result<HotkeySettingsFile, String> {
    ensure_hotkey_storage(app)?;
    let path = hotkey_settings_path(app)?;
    let raw = match fs::read_to_string(&path) {
        Ok(content) => content,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            let settings = default_hotkey_settings();
            write_hotkey_settings(app, &settings)?;
            return Ok(settings);
        }
        Err(err) => return Err(format!("failed to read hotkey settings: {err}")),
    };
    match parse_hotkey_settings_tolerant(&raw) {
        Ok(settings) => {
            let needs_persist = settings.version < HOTKEY_SETTINGS_VERSION;
            let normalized = normalize_settings(settings);
            if needs_persist {
                write_hotkey_settings(app, &normalized)?;
            }
            Ok(normalized)
        }
        Err(err) => {
            let backup_path = crate::persistence::backup_corrupt_file(&path, "hotkey settings")?;
            eprintln!(
                "[TIDYDESK] Backed up corrupt hotkey settings to {}: {err}",
                backup_path.display()
            );
            let settings = default_hotkey_settings();
            write_hotkey_settings(app, &settings)?;
            Ok(settings)
        }
    }
}

pub(super) fn write_hotkey_settings(
    app: &AppHandle,
    settings: &HotkeySettingsFile,
) -> Result<(), String> {
    crate::persistence::atomic_write_json(&hotkey_settings_path(app)?, settings, "hotkey settings")
}

fn normalize_settings(settings: HotkeySettingsFile) -> HotkeySettingsFile {
    let upgrade_legacy_paste = settings.version < HOTKEY_SETTINGS_VERSION;
    let mut bindings = Vec::new();
    for action in all_actions() {
        if let Some(binding) = settings
            .bindings
            .iter()
            .find(|binding| binding.action == action)
        {
            let mut next = binding.clone();
            if upgrade_legacy_paste
                && next.action == HotkeyAction::PastePendingSticker
                && next
                    .accelerator
                    .as_deref()
                    .map(|acc| acc.eq_ignore_ascii_case("ctrl+alt+v"))
                    .unwrap_or(false)
            {
                next.accelerator = Some(DEFAULT_PASTE_PENDING_STICKER.to_string());
            }
            bindings.push(next);
        } else {
            bindings.push(default_binding(action));
        }
    }
    HotkeySettingsFile {
        version: HOTKEY_SETTINGS_VERSION,
        bindings,
    }
}

pub(super) fn default_hotkey_settings() -> HotkeySettingsFile {
    HotkeySettingsFile {
        version: HOTKEY_SETTINGS_VERSION,
        bindings: all_actions().into_iter().map(default_binding).collect(),
    }
}

pub(super) fn default_binding(action: HotkeyAction) -> StoredHotkeyBinding {
    let (accelerator, enabled) = match action {
        HotkeyAction::StartSnip => (Some(DEFAULT_START_SNIP.to_string()), true),
        HotkeyAction::SnipAutoCopy => (Some(DEFAULT_SNIP_AUTO_COPY.to_string()), true),
        HotkeyAction::CustomSnip => (Some(DEFAULT_CUSTOM_SNIP.to_string()), true),
        HotkeyAction::PastePendingSticker => {
            (Some(DEFAULT_PASTE_PENDING_STICKER.to_string()), true)
        }
        HotkeyAction::ToggleAllStickersVisibility => {
            (Some(DEFAULT_TOGGLE_STICKERS_VISIBILITY.to_string()), true)
        }
        HotkeyAction::SwitchStickerGroup => (Some(DEFAULT_SWITCH_STICKER_GROUP.to_string()), true),
        HotkeyAction::ToggleQuickCapture | HotkeyAction::NewStickyNote => (None, false),
    };
    StoredHotkeyBinding {
        action,
        accelerator,
        enabled,
        updated_at: crate::timestamp_string(),
    }
}

pub(super) fn all_actions() -> Vec<HotkeyAction> {
    vec![
        HotkeyAction::StartSnip,
        HotkeyAction::SnipAutoCopy,
        HotkeyAction::CustomSnip,
        HotkeyAction::PastePendingSticker,
        HotkeyAction::ToggleAllStickersVisibility,
        HotkeyAction::SwitchStickerGroup,
        HotkeyAction::ToggleQuickCapture,
        HotkeyAction::NewStickyNote,
    ]
}

pub(super) fn update_stored_binding(
    settings: &mut HotkeySettingsFile,
    action: HotkeyAction,
    accelerator: Option<String>,
    enabled: bool,
    updated_at: String,
) {
    if let Some(binding) = settings
        .bindings
        .iter_mut()
        .find(|binding| binding.action == action)
    {
        binding.accelerator = accelerator;
        binding.enabled = enabled;
        binding.updated_at = updated_at;
        return;
    }
    settings.bindings.push(StoredHotkeyBinding {
        action,
        accelerator,
        enabled,
        updated_at,
    });
}

fn ensure_hotkey_storage(app: &AppHandle) -> Result<(), String> {
    fs::create_dir_all(hotkey_root(app)?)
        .map_err(|err| format!("failed to create hotkey storage: {err}"))
}

fn hotkey_root(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("hotkeys"))
        .map_err(|err| format!("failed to resolve app data directory: {err}"))
}

pub(crate) fn hotkey_settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(hotkey_root(app)?.join(HOTKEY_SETTINGS_FILE))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_toggle_files_drawer_is_ignored_without_wiping_other_hotkeys() {
        let raw = r#"{
            "version": 1,
            "bindings": [
                { "action": "paste_pending_sticker", "accelerator": "ctrl+shift+v", "enabled": true, "updatedAt": "100" },
                { "action": "toggle_files_drawer", "accelerator": "alt+d", "enabled": true, "updatedAt": "100" }
            ]
        }"#;
        let parsed = parse_hotkey_settings_tolerant(raw).expect("legacy hotkeys json should parse");
        let normalized = normalize_settings(parsed);
        assert_eq!(normalized.bindings.len(), all_actions().len());
        let paste = normalized
            .bindings
            .iter()
            .find(|item| item.action == HotkeyAction::PastePendingSticker)
            .expect("paste binding preserved");
        assert_eq!(paste.accelerator.as_deref(), Some("ctrl+shift+v"));
        assert!(paste.enabled);

        let untouched_v1_raw = r#"{
            "version": 1,
            "bindings": [
                { "action": "paste_pending_sticker", "accelerator": "ctrl+alt+v", "enabled": true, "updatedAt": "100" }
            ]
        }"#;
        let v1_parsed = parse_hotkey_settings_tolerant(untouched_v1_raw)
            .expect("legacy untouched v1 should parse");
        let v2_upgraded = normalize_settings(v1_parsed);
        assert_eq!(v2_upgraded.version, HOTKEY_SETTINGS_VERSION);
        let find_acc = |action: HotkeyAction| -> Option<String> {
            v2_upgraded
                .bindings
                .iter()
                .find(|item| item.action == action)
                .and_then(|item| item.accelerator.clone())
        };
        assert_eq!(find_acc(HotkeyAction::StartSnip).as_deref(), Some("f1"));
        assert_eq!(
            find_acc(HotkeyAction::SnipAutoCopy).as_deref(),
            Some("ctrl+f1")
        );
        assert_eq!(
            find_acc(HotkeyAction::CustomSnip).as_deref(),
            Some("shift+f1")
        );
        assert_eq!(
            find_acc(HotkeyAction::PastePendingSticker).as_deref(),
            Some("f3")
        );
        assert_eq!(
            find_acc(HotkeyAction::ToggleAllStickersVisibility).as_deref(),
            Some("shift+f3")
        );
        assert_eq!(
            find_acc(HotkeyAction::SwitchStickerGroup).as_deref(),
            Some("ctrl+f3")
        );
    }
}
