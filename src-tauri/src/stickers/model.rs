use serde::{Deserialize, Serialize};

pub const STICKER_UPDATED_EVENT: &str = "sticker-updated";
pub const DEFAULT_STICKER_GROUP_ID: &str = "default";
pub const SECONDARY_STICKER_GROUP_ID: &str = "group-2";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StickerGroup {
    pub id: String,
    pub name: String,
}

pub fn default_sticker_group_id() -> String {
    DEFAULT_STICKER_GROUP_ID.to_string()
}

pub fn default_sticker_groups() -> Vec<StickerGroup> {
    vec![
        StickerGroup {
            id: DEFAULT_STICKER_GROUP_ID.to_string(),
            name: "贴图组 1".to_string(),
        },
        StickerGroup {
            id: SECONDARY_STICKER_GROUP_ID.to_string(),
            name: "贴图组 2".to_string(),
        },
    ]
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StickerStateFile {
    #[serde(default)]
    pub stickers: Vec<StickerRecord>,
    #[serde(default = "default_sticker_groups")]
    pub groups: Vec<StickerGroup>,
    #[serde(default = "default_sticker_group_id")]
    pub active_group_id: String,
    #[serde(default)]
    pub all_hidden: bool,
}

impl Default for StickerStateFile {
    fn default() -> Self {
        Self {
            stickers: Vec::new(),
            groups: default_sticker_groups(),
            active_group_id: default_sticker_group_id(),
            all_hidden: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StickerRecord {
    pub id: String,
    pub image_path: String,
    pub bounds: StickerWindowBounds,
    pub always_on_top: bool,
    pub created_at: String,
    #[serde(default = "default_sticker_group_id")]
    pub group_id: String,
}

pub fn normalize_sticker_state(state: &mut StickerStateFile) {
    if state.groups.is_empty() {
        state.groups = default_sticker_groups();
    } else if state.groups.len() == 1 && state.groups[0].id == DEFAULT_STICKER_GROUP_ID {
        state.groups.push(StickerGroup {
            id: SECONDARY_STICKER_GROUP_ID.to_string(),
            name: "贴图组 2".to_string(),
        });
    }
    if !state.groups.iter().any(|g| g.id == state.active_group_id) {
        state.active_group_id = state.groups[0].id.clone();
    }
    for sticker in &mut state.stickers {
        if sticker.group_id.trim().is_empty()
            || !state.groups.iter().any(|g| g.id == sticker.group_id)
        {
            sticker.group_id = DEFAULT_STICKER_GROUP_ID.to_string();
        }
    }
}

pub fn next_sticker_group(state: &StickerStateFile) -> Option<StickerGroup> {
    if state.groups.len() <= 1 {
        return state.groups.first().cloned();
    }
    let idx = state
        .groups
        .iter()
        .position(|g| g.id == state.active_group_id)
        .unwrap_or(0);
    let next_idx = (idx + 1) % state.groups.len();
    Some(state.groups[next_idx].clone())
}

pub fn is_sticker_visible(state: &StickerStateFile, sticker: &StickerRecord) -> bool {
    !state.all_hidden && sticker.group_id == state.active_group_id
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StickerWindowBounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StickerDataPayload {
    pub id: String,
    pub image_path: String,
    pub always_on_top: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StickerPinResultPayload {
    pub success: bool,
    pub always_on_top: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StickerUpdatedPayload {
    pub id: String,
    pub always_on_top: bool,
}

pub fn sanitize_sticker_id(value: &str) -> String {
    value
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
                ch
            } else {
                '_'
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_sticker_state_normalizes_groups_and_visibility() {
        let legacy_json = r#"{
          "stickers": [
            {
              "id": "sticker-1",
              "image_path": "C:/tmp/a.png",
              "bounds": { "x": 10, "y": 20, "width": 100, "height": 80 },
              "always_on_top": true,
              "created_at": "1000"
            }
          ]
        }"#;
        let mut parsed: StickerStateFile =
            serde_json::from_str(legacy_json).expect("legacy JSON should parse");
        normalize_sticker_state(&mut parsed);

        assert_eq!(parsed.groups.len(), 2);
        assert_eq!(parsed.active_group_id, DEFAULT_STICKER_GROUP_ID);
        assert!(!parsed.all_hidden);
        assert_eq!(parsed.stickers[0].group_id, DEFAULT_STICKER_GROUP_ID);
        assert!(is_sticker_visible(&parsed, &parsed.stickers[0]));

        let next = next_sticker_group(&parsed).expect("next group should exist");
        assert_eq!(next.id, SECONDARY_STICKER_GROUP_ID);
        parsed.active_group_id = next.id;
        assert!(!is_sticker_visible(&parsed, &parsed.stickers[0]));

        parsed.active_group_id = DEFAULT_STICKER_GROUP_ID.to_string();
        parsed.all_hidden = true;
        assert!(!is_sticker_visible(&parsed, &parsed.stickers[0]));
    }
}
