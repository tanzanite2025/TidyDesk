use super::model::{create_todo_id, safe_todo_title};
use crate::capture::screen_gdi::encode_rgba_png_fast;
use image::metadata::Orientation;
use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use tauri::AppHandle;

pub const MAX_TODO_ATTACHMENT_BYTES: usize = 20 * 1024 * 1024;
pub const MAX_TODO_FILE_ATTACHMENT_BYTES: usize = 25 * 1024 * 1024;
pub const THUMB_MAX_EDGE_PX: u32 = 480;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProjectCardAttachmentMoveJournal {
    card_id: String,
    source_project_id: Option<String>,
    target_project_id: Option<String>,
    source_is_legacy: bool,
}

#[derive(Debug, Clone)]
pub(crate) struct ProjectCardAttachmentMove {
    source_dir: PathBuf,
    target_dir: PathBuf,
    journal_path: PathBuf,
}

pub const ALLOWED_TODO_FILE_EXT_MIME: &[(&str, &str)] = &[
    ("pdf", "application/pdf"),
    ("doc", "application/msword"),
    (
        "docx",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ),
    ("xls", "application/vnd.ms-excel"),
    (
        "xlsx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ),
    ("ppt", "application/vnd.ms-powerpoint"),
    (
        "pptx",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ),
    ("txt", "text/plain"),
    ("md", "text/markdown"),
    ("markdown", "text/markdown"),
    ("csv", "text/csv"),
    ("json", "application/json"),
    ("log", "text/plain"),
    ("yaml", "text/yaml"),
    ("yml", "text/yaml"),
    ("zip", "application/zip"),
    ("7z", "application/x-7z-compressed"),
];

pub(crate) fn validate_and_resolve_file_extension(
    file_name: &str,
) -> Result<(&'static str, &'static str), String> {
    let ext = Path::new(file_name.trim())
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.trim().to_ascii_lowercase())
        .unwrap_or_default();
    if ext.is_empty() {
        return Err("文件缺少扩展名，无法识别安全类型".to_string());
    }
    ALLOWED_TODO_FILE_EXT_MIME
        .iter()
        .find(|(allowed_ext, _)| *allowed_ext == ext.as_str())
        .copied()
        .ok_or_else(|| {
            format!(
                "不支持的文件格式 (.{ext})：仅支持 PDF、Word/Excel/PPT、文本/Markdown/CSV/JSON/YAML 与 ZIP/7Z"
            )
        })
}

pub fn todo_attachments_root(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(crate::accounts::account_todos_root(app)?.join("attachments"))
}

fn sanitize_path_segment(raw: &str, label: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || !trimmed
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-')
    {
        return Err(format!("Invalid todo {label} identifier"));
    }
    Ok(trimmed.to_string())
}

pub(crate) fn project_card_attachments_dir(
    app: &AppHandle,
    project_id: Option<&str>,
    card_id: &str,
) -> Result<PathBuf, String> {
    let root = todo_attachments_root(app)?;
    let project_segment = project_id
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("unassigned");
    let project_segment = sanitize_path_segment(project_segment, "project")?;
    let card_segment = sanitize_path_segment(card_id, "card")?;
    let dir = root
        .join("projects")
        .join(project_segment)
        .join("cards")
        .join(card_segment)
        .join("attachments");
    if !crate::is_path_inside(&dir, &root) {
        return Err("Unsafe todo project attachment directory".to_string());
    }
    Ok(dir)
}

pub(crate) fn project_attachments_directory(
    app: &AppHandle,
    project_id: Option<&str>,
) -> Result<PathBuf, String> {
    let root = todo_attachments_root(app)?;
    let project_segment = project_id
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("unassigned");
    let project_segment = sanitize_path_segment(project_segment, "project")?;
    let dir = root.join("projects").join(project_segment);
    if !crate::is_path_inside(&dir, &root) {
        return Err("Unsafe todo project directory".to_string());
    }
    Ok(dir)
}

fn legacy_card_attachments_dir(app: &AppHandle, card_id: &str) -> Result<PathBuf, String> {
    let root = todo_attachments_root(app)?;
    let card_segment = sanitize_path_segment(card_id, "card")?;
    Ok(root.join(card_segment))
}

fn project_card_attachment_move_journal_path(
    app: &AppHandle,
    card_id: &str,
) -> Result<PathBuf, String> {
    let root = todo_attachments_root(app)?;
    let card_segment = sanitize_path_segment(card_id, "card")?;
    let journal_dir = root.join("pending-project-moves");
    let journal_path = journal_dir.join(format!("{card_segment}.json"));
    if !crate::is_path_inside(&journal_path, &root) {
        return Err("Unsafe project attachment move journal path".to_string());
    }
    Ok(journal_path)
}

fn write_project_card_attachment_move_journal(
    path: &Path,
    journal: &ProjectCardAttachmentMoveJournal,
) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "Project attachment move journal has no parent directory".to_string())?;
    fs::create_dir_all(parent)
        .map_err(|err| format!("failed to create project move journal directory: {err}"))?;
    let payload = serde_json::to_vec(journal)
        .map_err(|err| format!("failed to serialize project move journal: {err}"))?;
    let temporary_path = path.with_extension(format!("tmp.{}", crate::timestamp_string()));
    fs::write(&temporary_path, payload)
        .map_err(|err| format!("failed to write project move journal: {err}"))?;
    fs::rename(&temporary_path, path).map_err(|err| {
        let _ = fs::remove_file(&temporary_path);
        format!("failed to finalize project move journal: {err}")
    })
}

fn remove_project_card_attachment_move_journal(path: &Path) -> Result<(), String> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(format!("failed to remove project move journal: {err}")),
    }
}

fn move_project_card_attachment_directory_if_needed(
    source_dir: &Path,
    target_dir: &Path,
) -> Result<(), String> {
    let source_exists = source_dir.exists();
    let target_exists = target_dir.exists();
    match (source_exists, target_exists) {
        (true, false) if source_dir.is_dir() => {
            if let Some(parent) = target_dir.parent() {
                fs::create_dir_all(parent).map_err(|err| {
                    format!("failed to recreate project attachment directory: {err}")
                })?;
            }
            fs::rename(source_dir, target_dir)
                .map_err(|err| format!("failed to recover project attachment directory: {err}"))
        }
        (false, true) if target_dir.is_dir() => Ok(()),
        (true, true) => Err(format!(
            "both project attachment directories exist during move recovery: {} and {}",
            source_dir.display(),
            target_dir.display()
        )),
        (false, false) => Err(format!(
            "both project attachment directories are missing during move recovery: {} and {}",
            source_dir.display(),
            target_dir.display()
        )),
        _ => Err("project attachment move recovery found a non-directory path".to_string()),
    }
}

fn reconcile_card_attachment_move_with_saved_project(
    journal: &ProjectCardAttachmentMoveJournal,
    saved_project_id: Option<&str>,
    source_dir: &Path,
    target_dir: &Path,
    journal_path: &Path,
) -> Result<(), String> {
    if saved_project_id == journal.target_project_id.as_deref() {
        move_project_card_attachment_directory_if_needed(source_dir, target_dir)?;
    } else if saved_project_id == journal.source_project_id.as_deref() {
        move_project_card_attachment_directory_if_needed(target_dir, source_dir)?;
    } else {
        return Err(format!(
            "project move journal for TODO card {} does not match its saved project",
            journal.card_id
        ));
    }
    remove_project_card_attachment_move_journal(journal_path)
}

pub(crate) fn recover_project_card_attachment_moves(
    app: &AppHandle,
    index: &Value,
) -> Result<(), String> {
    let root = todo_attachments_root(app)?;
    let journal_dir = root.join("pending-project-moves");
    if !journal_dir.is_dir() {
        return Ok(());
    }

    let entries = fs::read_dir(&journal_dir)
        .map_err(|err| format!("failed to read project move journals: {err}"))?;
    for entry in entries {
        let entry =
            entry.map_err(|err| format!("failed to read project move journal entry: {err}"))?;
        let journal_path = entry.path();
        if !entry
            .file_type()
            .map_err(|err| format!("failed to inspect project move journal entry: {err}"))?
            .is_file()
        {
            return Err("project move journal directory contains a non-file entry".to_string());
        }
        if journal_path
            .extension()
            .and_then(|extension| extension.to_str())
            != Some("json")
        {
            remove_project_card_attachment_move_journal(&journal_path)?;
            continue;
        }
        let raw = fs::read(&journal_path)
            .map_err(|err| format!("failed to read project move journal: {err}"))?;
        let journal = serde_json::from_slice::<ProjectCardAttachmentMoveJournal>(&raw)
            .map_err(|err| format!("failed to parse project move journal: {err}"))?;
        let card_id = sanitize_path_segment(&journal.card_id, "card")?;
        let card = index["cards"]
            .as_array()
            .and_then(|cards| {
                cards
                    .iter()
                    .find(|card| card["id"].as_str() == Some(card_id.as_str()))
            })
            .ok_or_else(|| {
                format!("project move journal references missing TODO card {card_id}")
            })?;
        let current_project_id = card["projectId"].as_str();
        let legacy_source = legacy_card_attachments_dir(app, &card_id)?;
        let source_dir = if journal.source_is_legacy {
            legacy_source
        } else {
            project_card_attachments_dir(app, journal.source_project_id.as_deref(), &card_id)?
        };
        let target_dir =
            project_card_attachments_dir(app, journal.target_project_id.as_deref(), &card_id)?;

        reconcile_card_attachment_move_with_saved_project(
            &journal,
            current_project_id,
            &source_dir,
            &target_dir,
            &journal_path,
        )?;
    }
    Ok(())
}

pub(crate) fn migrate_legacy_project_card_attachments_dir(
    app: &AppHandle,
    project_id: Option<&str>,
    card_id: &str,
) -> Result<(), String> {
    let legacy = legacy_card_attachments_dir(app, card_id)?;
    if legacy.is_dir() {
        ensure_project_card_attachments_dir(app, project_id, card_id)?;
    }
    Ok(())
}

pub(crate) fn ensure_project_card_attachments_dir(
    app: &AppHandle,
    project_id: Option<&str>,
    card_id: &str,
) -> Result<PathBuf, String> {
    let target = project_card_attachments_dir(app, project_id, card_id)?;
    let legacy = legacy_card_attachments_dir(app, card_id)?;
    if legacy.is_dir() && target.is_dir() {
        for entry in fs::read_dir(&legacy)
            .map_err(|err| format!("failed to inspect legacy card attachments: {err}"))?
        {
            let entry =
                entry.map_err(|err| format!("failed to inspect legacy card attachment: {err}"))?;
            if !entry
                .file_type()
                .map_err(|err| format!("failed to inspect legacy card attachment type: {err}"))?
                .is_file()
            {
                return Err(
                    "legacy card attachment directory contains an unsupported nested entry"
                        .to_string(),
                );
            }
            let destination = target.join(entry.file_name());
            if destination.exists() {
                let source_bytes = fs::read(entry.path())
                    .map_err(|err| format!("failed to read legacy card attachment: {err}"))?;
                let destination_bytes = fs::read(&destination)
                    .map_err(|err| format!("failed to read migrated card attachment: {err}"))?;
                if source_bytes != destination_bytes {
                    return Err(format!(
                        "legacy and project attachment files conflict at {}",
                        destination.display()
                    ));
                }
                fs::remove_file(entry.path()).map_err(|err| {
                    format!("failed to remove duplicate legacy attachment: {err}")
                })?;
            } else {
                fs::rename(entry.path(), &destination).map_err(|err| {
                    format!("failed to resume legacy attachment migration: {err}")
                })?;
            }
        }
        fs::remove_dir(&legacy)
            .map_err(|err| format!("failed to finish legacy attachment migration: {err}"))?;
        return Ok(target);
    }
    if target.is_dir() {
        return Ok(target);
    }
    if legacy.is_dir() {
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)
                .map_err(|err| format!("failed to create project attachment directory: {err}"))?;
        }
        fs::rename(&legacy, &target)
            .map_err(|err| format!("failed to migrate legacy card attachments: {err}"))?;
        return Ok(target);
    }
    fs::create_dir_all(&target)
        .map_err(|err| format!("failed to create project attachment directory: {err}"))?;
    Ok(target)
}

pub(crate) fn move_project_card_attachments(
    app: &AppHandle,
    card_id: &str,
    old_project_id: Option<&str>,
    new_project_id: Option<&str>,
) -> Result<Option<ProjectCardAttachmentMove>, String> {
    let old_dir = project_card_attachments_dir(app, old_project_id, card_id)?;
    let legacy_dir = legacy_card_attachments_dir(app, card_id)?;
    let source_is_legacy = !old_dir.is_dir() && legacy_dir.is_dir();
    let source = if source_is_legacy {
        legacy_dir
    } else if old_dir.is_dir() {
        old_dir
    } else {
        return Ok(None);
    };
    let target = project_card_attachments_dir(app, new_project_id, card_id)?;
    if source == target {
        return Ok(None);
    }
    if target.exists() {
        return Err("目标项目已存在该 TODO 的附件目录".to_string());
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|err| {
            format!("failed to create target project attachment directory: {err}")
        })?;
    }
    let journal_path = project_card_attachment_move_journal_path(app, card_id)?;
    let journal = ProjectCardAttachmentMoveJournal {
        card_id: card_id.to_string(),
        source_project_id: old_project_id.map(str::to_string),
        target_project_id: new_project_id.map(str::to_string),
        source_is_legacy,
    };
    write_project_card_attachment_move_journal(&journal_path, &journal)?;
    fs::rename(&source, &target)
        .map_err(|err| format!("failed to move todo attachments between projects: {err}"))?;
    Ok(Some(ProjectCardAttachmentMove {
        source_dir: source,
        target_dir: target,
        journal_path,
    }))
}

pub(crate) fn rollback_project_card_attachment_move(
    moved: Option<&ProjectCardAttachmentMove>,
) -> Result<(), String> {
    if let Some(moved) = moved {
        move_project_card_attachment_directory_if_needed(&moved.target_dir, &moved.source_dir)?;
        remove_project_card_attachment_move_journal(&moved.journal_path)?;
    }
    Ok(())
}

pub(crate) fn rollback_project_card_attachment_moves(
    moved_directories: &[ProjectCardAttachmentMove],
) -> Result<(), String> {
    let mut rollback_errors = Vec::new();
    for moved in moved_directories.iter().rev() {
        if let Err(err) = rollback_project_card_attachment_move(Some(moved)) {
            rollback_errors.push(err);
        }
    }
    if rollback_errors.is_empty() {
        Ok(())
    } else {
        Err(rollback_errors.join("; "))
    }
}

pub(crate) fn finish_project_card_attachment_move(
    moved: &ProjectCardAttachmentMove,
) -> Result<(), String> {
    remove_project_card_attachment_move_journal(&moved.journal_path)
}

pub(super) fn sanitize_card_id_segment(card_id: &str) -> Result<String, String> {
    let trimmed = card_id.trim();
    if trimmed.is_empty()
        || !trimmed
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err("Invalid todo card identifier".to_string());
    }
    Ok(trimmed.to_string())
}

const SHA256_INITIAL_STATE: [u32; 8] = [
    0x6a09_e667,
    0xbb67_ae85,
    0x3c6e_f372,
    0xa54f_f53a,
    0x510e_527f,
    0x9b05_688c,
    0x1f83_d9ab,
    0x5be0_cd19,
];

const SHA256_ROUND_CONSTANTS: [u32; 64] = [
    0x428a_2f98,
    0x7137_4491,
    0xb5c0_fbcf,
    0xe9b5_dba5,
    0x3956_c25b,
    0x59f1_11f1,
    0x923f_82a4,
    0xab1c_5ed5,
    0xd807_aa98,
    0x1283_5b01,
    0x2431_85be,
    0x550c_7dc3,
    0x72be_5d74,
    0x80de_b1fe,
    0x9bdc_06a7,
    0xc19b_f174,
    0xe49b_69c1,
    0xefbe_4786,
    0x0fc1_9dc6,
    0x240c_a1cc,
    0x2de9_2c6f,
    0x4a74_84aa,
    0x5cb0_a9dc,
    0x76f9_88da,
    0x983e_5152,
    0xa831_c66d,
    0xb003_27c8,
    0xbf59_7fc7,
    0xc6e0_0bf3,
    0xd5a7_9147,
    0x06ca_6351,
    0x1429_2967,
    0x27b7_0a85,
    0x2e1b_2138,
    0x4d2c_6dfc,
    0x5338_0d13,
    0x650a_7354,
    0x766a_0abb,
    0x81c2_c92e,
    0x9272_2c85,
    0xa2bf_e8a1,
    0xa81a_664b,
    0xc24b_8b70,
    0xc76c_51a3,
    0xd192_e819,
    0xd699_0624,
    0xf40e_3585,
    0x106a_a070,
    0x19a4_c116,
    0x1e37_6c08,
    0x2748_774c,
    0x34b0_bcb5,
    0x391c_0cb3,
    0x4ed8_aa4a,
    0x5b9c_ca4f,
    0x682e_6ff3,
    0x748f_82ee,
    0x78a5_636f,
    0x84c8_7814,
    0x8cc7_0208,
    0x90be_fffa,
    0xa450_6ceb,
    0xbef9_a3f7,
    0xc671_78f2,
];

/// Cross-platform pure-Rust FIPS 180-4 SHA-256 hex digest (replaces Win32 BCrypt for mobile portability).
pub(crate) fn compute_sha256_hex(bytes: &[u8]) -> Result<String, String> {
    let mut state = SHA256_INITIAL_STATE;
    let bit_len = (bytes.len() as u64).wrapping_mul(8);
    let mut padded = Vec::with_capacity(bytes.len() + 72);
    padded.extend_from_slice(bytes);
    padded.push(0x80);
    while padded.len() % 64 != 56 {
        padded.push(0);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in padded.as_chunks::<64>().0 {
        let mut w = [0u32; 64];
        for (slot, word_bytes) in w[..16].iter_mut().zip(chunk.as_chunks::<4>().0) {
            *slot = u32::from_be_bytes(*word_bytes);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }

        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = state;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = h
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(SHA256_ROUND_CONSTANTS[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            h = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }

        let next = [a, b, c, d, e, f, g, h];
        for (slot, delta) in state.iter_mut().zip(next.iter()) {
            *slot = slot.wrapping_add(*delta);
        }
    }

    let mut hex = String::with_capacity(64);
    for word in state {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{word:08x}");
    }
    Ok(hex)
}

fn orientation_exif_code(orientation: Orientation) -> u8 {
    match orientation {
        Orientation::NoTransforms => 1,
        Orientation::FlipHorizontal => 2,
        Orientation::Rotate180 => 3,
        Orientation::FlipVertical => 4,
        Orientation::Rotate90FlipH => 5,
        Orientation::Rotate90 => 6,
        Orientation::Rotate270FlipH => 7,
        Orientation::Rotate270 => 8,
    }
}

pub(super) fn classify_orientation_kind(width: u32, height: u32) -> &'static str {
    if height > width {
        "portrait"
    } else if width > height {
        "landscape"
    } else {
        "square"
    }
}

pub(super) fn default_focal_point(orientation_kind: &str) -> (f64, f64) {
    if orientation_kind == "portrait" {
        (0.5, 0.36)
    } else {
        (0.5, 0.5)
    }
}

fn validate_and_encode_image_pair(bytes: &[u8]) -> Result<PreparedImagePair, String> {
    if bytes.is_empty() {
        return Err("图片内容为空".to_string());
    }
    if bytes.len() > MAX_TODO_ATTACHMENT_BYTES {
        return Err(format!(
            "图片超过大小限制（最大 {} MB）",
            MAX_TODO_ATTACHMENT_BYTES / (1024 * 1024)
        ));
    }

    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|err| format!("识别图片格式失败: {err}"))?;
    let mut decode_limits = image::Limits::default();
    decode_limits.max_image_width = Some(16_384);
    decode_limits.max_image_height = Some(16_384);
    decode_limits.max_alloc = Some(512 * 1024 * 1024);
    reader.limits(decode_limits);
    let guessed_format = reader.format();
    let mut decoder = reader
        .into_decoder()
        .map_err(|err| format!("不支持或损坏的图片格式: {err}"))?;
    let exif_orientation = decoder.orientation().unwrap_or(Orientation::NoTransforms);
    let exif_code = orientation_exif_code(exif_orientation);
    let mut decoded = DynamicImage::from_decoder(decoder)
        .map_err(|err| format!("不支持或损坏的图片格式: {err}"))?;
    decoded.apply_orientation(exif_orientation);

    let width = decoded.width();
    let height = decoded.height();
    if width == 0 || height == 0 {
        return Err("图片尺寸无效".to_string());
    }

    let (ext, mime_type, original_bytes) = match guessed_format {
        Some(ImageFormat::Png) => ("png", "image/png", bytes.to_vec()),
        Some(ImageFormat::Jpeg) => ("jpg", "image/jpeg", bytes.to_vec()),
        Some(ImageFormat::WebP) => ("webp", "image/webp", bytes.to_vec()),
        _ => {
            let rgba = decoded.to_rgba8();
            let normalized_png = encode_rgba_png_fast(rgba.as_raw(), width, height)?;
            ("png", "image/png", normalized_png)
        }
    };

    let sha256 = compute_sha256_hex(&original_bytes)?;
    let orientation_kind = classify_orientation_kind(width, height);
    let aspect_ratio = ((width as f64 / height as f64) * 10000.0).round() / 10000.0;
    let (focal_x, focal_y) = default_focal_point(orientation_kind);

    let thumb = if width > THUMB_MAX_EDGE_PX || height > THUMB_MAX_EDGE_PX {
        decoded.thumbnail(THUMB_MAX_EDGE_PX, THUMB_MAX_EDGE_PX)
    } else {
        decoded
    };
    let thumb_rgba = thumb.to_rgba8();
    let (thumb_w, thumb_h) = thumb_rgba.dimensions();
    let thumb_png = encode_rgba_png_fast(thumb_rgba.as_raw(), thumb_w.max(1), thumb_h.max(1))?;

    Ok(PreparedImagePair {
        ext,
        mime_type,
        width,
        height,
        aspect_ratio,
        orientation_kind,
        exif_code,
        focal_x,
        focal_y,
        sha256,
        original_bytes,
        thumb_png,
    })
}

struct PreparedImagePair {
    ext: &'static str,
    mime_type: &'static str,
    width: u32,
    height: u32,
    aspect_ratio: f64,
    orientation_kind: &'static str,
    exif_code: u8,
    focal_x: f64,
    focal_y: f64,
    sha256: String,
    original_bytes: Vec<u8>,
    thumb_png: Vec<u8>,
}

/// Validate image payload, write both original file and orientation-corrected thumbnail, and return attachment metadata.
pub(super) fn save_image_attachment(
    app: &AppHandle,
    card_id: &str,
    project_id: Option<&str>,
    original_name: &str,
    bytes: &[u8],
) -> Result<Value, String> {
    let dir = ensure_project_card_attachments_dir(app, project_id, card_id)?;
    save_image_attachment_to_dir(&dir, original_name, bytes)
}

fn save_image_attachment_to_dir(
    dir: &Path,
    original_name: &str,
    bytes: &[u8],
) -> Result<Value, String> {
    let prepared = validate_and_encode_image_pair(bytes)?;
    fs::create_dir_all(dir)
        .map_err(|err| format!("failed to create todo attachment directory: {err}"))?;

    let attachment_id = create_todo_id("att");
    let file_name = format!("{attachment_id}.{}", prepared.ext);
    let thumb_file_name = format!("thumb_{attachment_id}.png");
    let original_path = dir.join(&file_name);
    let thumb_path = dir.join(&thumb_file_name);

    fs::write(&original_path, &prepared.original_bytes)
        .map_err(|err| format!("failed to write todo attachment file: {err}"))?;
    if let Err(err) = fs::write(&thumb_path, &prepared.thumb_png) {
        let _ = fs::remove_file(&original_path);
        return Err(format!("failed to write todo thumbnail file: {err}"));
    }

    let safe_name = safe_todo_title(original_name, &file_name);
    Ok(json!({
        "id": attachment_id,
        "kind": "image",
        "originalName": safe_name,
        "fileName": file_name,
        "thumbFileName": thumb_file_name,
        "width": prepared.width,
        "height": prepared.height,
        "aspectRatio": prepared.aspect_ratio,
        "orientation": prepared.orientation_kind,
        "exifOrientation": prepared.exif_code,
        "focalPoint": {
            "x": prepared.focal_x,
            "y": prepared.focal_y
        },
        "previewMode": "cover",
        "sha256": prepared.sha256,
        "syncState": "local",
        "sizeBytes": prepared.original_bytes.len(),
        "mimeType": prepared.mime_type,
        "createdAt": crate::timestamp_string(),
    }))
}

/// Validate allowed office/document/archive file payload, write atomically to card dir, and return attachment metadata.
pub(super) fn save_file_attachment(
    app: &AppHandle,
    card_id: &str,
    project_id: Option<&str>,
    original_name: &str,
    bytes: &[u8],
) -> Result<Value, String> {
    let dir = ensure_project_card_attachments_dir(app, project_id, card_id)?;
    save_file_attachment_to_dir(&dir, original_name, bytes)
}

fn save_file_attachment_to_dir(
    dir: &Path,
    original_name: &str,
    bytes: &[u8],
) -> Result<Value, String> {
    if bytes.is_empty() {
        return Err("文件内容为空，无法作为附件上传".to_string());
    }
    if bytes.len() > MAX_TODO_FILE_ATTACHMENT_BYTES {
        return Err(format!(
            "文件超过大小限制（上限 {} MB）",
            MAX_TODO_FILE_ATTACHMENT_BYTES / (1024 * 1024)
        ));
    }
    let (ext, mime_type) = validate_and_resolve_file_extension(original_name)?;
    let sha256 = compute_sha256_hex(bytes)?;
    fs::create_dir_all(dir)
        .map_err(|err| format!("failed to create todo attachment directory: {err}"))?;

    let attachment_id = create_todo_id("att");
    let file_name = format!("{attachment_id}.{ext}");
    let target_path = dir.join(&file_name);
    fs::write(&target_path, bytes)
        .map_err(|err| format!("failed to write todo file attachment: {err}"))?;

    let safe_name = safe_todo_title(original_name, &file_name);
    Ok(json!({
        "id": attachment_id,
        "kind": "file",
        "originalName": safe_name,
        "fileName": file_name,
        "width": 0,
        "height": 0,
        "sha256": sha256,
        "syncState": "local",
        "sizeBytes": bytes.len(),
        "mimeType": mime_type,
        "createdAt": crate::timestamp_string(),
    }))
}

pub(super) fn attachment_asset_url(
    project_id: Option<&str>,
    card_id: &str,
    file_name: &str,
) -> String {
    let project = project_id
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("unassigned");
    crate::asset_protocol::asset_url(&format!("todos/project/{project}/{card_id}/{file_name}"))
}

pub(super) fn enrich_attachment_view(
    project_id: Option<&str>,
    card_id: &str,
    attachment: &Value,
) -> Value {
    let mut view = attachment.clone();
    if view["syncState"].as_str().is_none() {
        view["syncState"] = json!("local");
    }
    if let Some(file_name) = attachment["fileName"].as_str() {
        view["assetUrl"] = json!(attachment_asset_url(project_id, card_id, file_name));
    }
    if view["kind"].as_str() == Some("file") {
        return view;
    }
    if let Some(thumb_name) = attachment["thumbFileName"].as_str() {
        view["thumbUrl"] = json!(attachment_asset_url(project_id, card_id, thumb_name));
    } else if let Some(file_name) = attachment["fileName"].as_str() {
        view["thumbUrl"] = json!(attachment_asset_url(project_id, card_id, file_name));
    }

    let w = view["width"].as_u64().unwrap_or(0) as u32;
    let h = view["height"].as_u64().unwrap_or(0) as u32;
    let orientation_kind = view["orientation"]
        .as_str()
        .map(str::to_string)
        .unwrap_or_else(|| classify_orientation_kind(w.max(1), h.max(1)).to_string());
    view["orientation"] = json!(orientation_kind);
    if view["aspectRatio"].as_f64().is_none() && w > 0 && h > 0 {
        let ratio = ((w as f64 / h as f64) * 10000.0).round() / 10000.0;
        view["aspectRatio"] = json!(ratio);
    }
    if !view["focalPoint"].is_object() {
        let (fx, fy) = default_focal_point(&orientation_kind);
        view["focalPoint"] = json!({ "x": fx, "y": fy });
    }
    if view["previewMode"]
        .as_str()
        .filter(|m| *m == "cover" || *m == "contain")
        .is_none()
    {
        view["previewMode"] = json!("cover");
    }
    view
}

pub(super) fn remove_attachment_files(
    app: &AppHandle,
    card_id: &str,
    project_id: Option<&str>,
    attachment: &Value,
) -> Result<(), String> {
    let dir = ensure_project_card_attachments_dir(app, project_id, card_id)?;
    for key in ["fileName", "thumbFileName"] {
        if let Some(name) = attachment[key].as_str().filter(|v| !v.is_empty()) {
            let path = dir.join(name);
            if path.parent() == Some(dir.as_path()) {
                match fs::remove_file(&path) {
                    Ok(()) => {}
                    Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
                    Err(err) => {
                        return Err(format!("failed to remove todo attachment {name}: {err}"))
                    }
                }
            }
        }
    }
    Ok(())
}

pub(super) fn stage_card_attachments_delete(
    app: &AppHandle,
    card_id: &str,
    project_id: Option<&str>,
) -> Result<Option<(PathBuf, PathBuf)>, String> {
    let dir = ensure_project_card_attachments_dir(app, project_id, card_id)?;
    match fs::metadata(&dir) {
        Ok(meta) if meta.is_dir() => {
            let suffix = sanitize_card_id_segment(card_id)?;
            let staged =
                dir.with_file_name(format!("{suffix}.{}.deleting", crate::timestamp_string()));
            fs::rename(&dir, &staged)
                .map_err(|err| format!("failed to stage todo attachments deletion: {err}"))?;
            Ok(Some((dir, staged)))
        }
        Ok(_) => Err("todo attachment directory path is not a directory".to_string()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(format!("failed to inspect todo attachments dir: {err}")),
    }
}

pub(super) fn rollback_card_attachments_delete(staged: Option<&(PathBuf, PathBuf)>) {
    if let Some((original, staged_dir)) = staged {
        if let Err(err) = fs::rename(staged_dir, original) {
            eprintln!(
                "[TIDYDESK] Failed to rollback todo attachments dir {}: {err}",
                original.display()
            );
        }
    }
}

pub(super) fn finalize_card_attachments_delete(staged: Option<&(PathBuf, PathBuf)>) {
    if let Some((_, staged_dir)) = staged {
        if let Err(err) = fs::remove_dir_all(staged_dir) {
            eprintln!(
                "[TIDYDESK] Failed to delete staged todo attachments dir {}: {err}",
                staged_dir.display()
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_test_dir(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        std::env::temp_dir().join(format!("tidydesk-todo-att-{name}-{nanos}"))
    }

    #[test]
    fn compute_sha256_hex_matches_rfc_vector() {
        assert_eq!(
            compute_sha256_hex(b"").unwrap(),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(
            compute_sha256_hex(b"abc").unwrap(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(
            compute_sha256_hex(b"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")
                .unwrap(),
            "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1"
        );
    }

    #[test]
    fn attachment_move_rollback_and_restart_follow_committed_project_without_losing_files() {
        let root = temp_test_dir("project-move");
        let source = root.join("unassigned").join("card");
        let target = root.join("project").join("card");
        let journal_path = root.join("pending-project-moves/card.json");
        let journal = ProjectCardAttachmentMoveJournal {
            card_id: "card".into(),
            source_project_id: None,
            target_project_id: Some("project".into()),
            source_is_legacy: false,
        };
        fs::create_dir_all(&source).unwrap();
        fs::write(source.join("subtask.pdf"), b"document").unwrap();
        fs::write(source.join("cover.png"), b"cover").unwrap();
        let moved = ProjectCardAttachmentMove {
            source_dir: source.clone(),
            target_dir: target.clone(),
            journal_path: journal_path.clone(),
        };
        write_project_card_attachment_move_journal(&journal_path, &journal).unwrap();
        move_project_card_attachment_directory_if_needed(&source, &target).unwrap();
        rollback_project_card_attachment_move(Some(&moved)).unwrap();
        assert!(!target.exists() && !journal_path.exists());
        for saved_project in [None, Some("project")] {
            write_project_card_attachment_move_journal(&journal_path, &journal).unwrap();
            move_project_card_attachment_directory_if_needed(&source, &target).unwrap();
            let recovered = serde_json::from_slice(&fs::read(&journal_path).unwrap()).unwrap();
            reconcile_card_attachment_move_with_saved_project(
                &recovered,
                saved_project,
                &source,
                &target,
                &journal_path,
            )
            .unwrap();
            let committed = if saved_project.is_some() {
                &target
            } else {
                &source
            };
            assert_eq!(
                fs::read(committed.join("subtask.pdf")).unwrap(),
                b"document"
            );
            assert_eq!(fs::read(committed.join("cover.png")).unwrap(), b"cover");
            assert!(!journal_path.exists());
        }
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn save_image_attachment_generates_bounded_thumbnail_and_metadata() {
        let dir = temp_test_dir("thumb");
        let big_width = 960u32;
        let big_height = 480u32;
        let pixels = vec![120u8; (big_width * big_height * 4) as usize];
        let png_bytes = encode_rgba_png_fast(&pixels, big_width, big_height).unwrap();

        let saved = save_image_attachment_to_dir(&dir, "board-photo.png", &png_bytes).unwrap();
        let file_name = saved["fileName"].as_str().unwrap();
        let thumb_name = saved["thumbFileName"].as_str().unwrap();

        assert_eq!(saved["width"], json!(960));
        assert_eq!(saved["height"], json!(480));
        assert_eq!(saved["orientation"], json!("landscape"));
        assert_eq!(saved["previewMode"], json!("cover"));
        assert_eq!(saved["focalPoint"], json!({ "x": 0.5, "y": 0.5 }));
        assert_eq!(saved["sha256"].as_str().map(str::len), Some(64));
        assert_eq!(saved["mimeType"], json!("image/png"));
        assert!(dir.join(file_name).is_file());
        assert!(dir.join(thumb_name).is_file());

        let thumb_img = image::open(dir.join(thumb_name)).unwrap();
        assert!(thumb_img.width() <= THUMB_MAX_EDGE_PX);
        assert!(thumb_img.height() <= THUMB_MAX_EDGE_PX);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn portrait_image_uses_subject_biased_focal_point() {
        let dir = temp_test_dir("portrait");
        let pixels = vec![90u8; (300 * 600 * 4) as usize];
        let png_bytes = encode_rgba_png_fast(&pixels, 300, 600).unwrap();

        let saved = save_image_attachment_to_dir(&dir, "phone-shot.png", &png_bytes).unwrap();
        assert_eq!(saved["orientation"], json!("portrait"));
        assert_eq!(saved["focalPoint"], json!({ "x": 0.5, "y": 0.36 }));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn save_image_attachment_rejects_corrupt_bytes() {
        let dir = temp_test_dir("invalid");
        let err = save_image_attachment_to_dir(&dir, "bad.png", b"not-an-image").unwrap_err();
        assert!(err.contains("不支持或损坏的图片格式"));
        assert!(!dir.exists());
    }

    #[test]
    fn validate_and_encode_rejects_oversized_and_svg_payloads() {
        let dir = temp_test_dir("limits");
        let svg = b"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"10\" height=\"10\"></svg>";
        let svg_err = save_image_attachment_to_dir(&dir, "vector.svg", svg).unwrap_err();
        assert!(svg_err.contains("不支持或损坏的图片格式"));
        assert!(!dir.exists());

        let too_big = vec![0u8; MAX_TODO_ATTACHMENT_BYTES + 1];
        let size_err = validate_and_encode_image_pair(&too_big).err().unwrap();
        assert!(size_err.contains("图片超过大小限制"));
    }

    #[test]
    fn save_file_attachment_stores_allowed_document_and_rejects_unsafe_types() {
        let dir = temp_test_dir("doc-files");
        let saved =
            save_file_attachment_to_dir(&dir, "季度汇报.pdf", b"%PDF-1.7 mock body").unwrap();
        assert_eq!(saved["kind"], json!("file"));
        assert_eq!(saved["mimeType"], json!("application/pdf"));
        assert_eq!(saved["originalName"], json!("季度汇报.pdf"));
        let file_name = saved["fileName"].as_str().unwrap();
        assert!(file_name.ends_with(".pdf"));
        assert!(dir.join(file_name).is_file());

        let unsafe_err =
            save_file_attachment_to_dir(&dir, "payload.html", b"<script>alert(1)</script>")
                .unwrap_err();
        assert!(unsafe_err.contains("不支持的文件格式"));
        let exe_err = save_file_attachment_to_dir(&dir, "run.exe", b"MZ").unwrap_err();
        assert!(exe_err.contains("不支持的文件格式"));

        let _ = fs::remove_dir_all(&dir);
    }
}
