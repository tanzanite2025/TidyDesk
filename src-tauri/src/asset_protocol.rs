use crate::capture::SnipCaptureState;
use std::fs;
use tauri::http::{header, Response, StatusCode};
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum AssetRoute {
    SnipCurrent,
    IconPng(String),
    StickerPng(String),
    TodoAttachment {
        project_id: Option<String>,
        card_id: String,
        file_name: String,
        content_type: &'static str,
    },
}

/// Build the platform-appropriate URL for TidyDesk's custom read-only asset protocol.
pub fn asset_url(route: &str) -> String {
    let clean = route.trim_start_matches('/');
    if cfg!(target_os = "windows") {
        format!("http://tidydesk-asset.localhost/{clean}")
    } else {
        format!("tidydesk-asset://localhost/{clean}")
    }
}

pub(crate) fn parse_asset_route(raw_path: &str) -> Option<AssetRoute> {
    if raw_path.contains('\\')
        || raw_path.contains("..")
        || raw_path.contains('?')
        || raw_path.contains('#')
        || raw_path.contains("//")
        || raw_path.bytes().any(|b| b.is_ascii_control())
    {
        return None;
    }

    let trimmed = raw_path.trim_start_matches('/');
    if trimmed == "snip/current" {
        return Some(AssetRoute::SnipCurrent);
    }

    if let Some(filename) = trimmed.strip_prefix("icons/") {
        if let Some(stem) = filename.strip_suffix(".png") {
            let valid_hex =
                stem.len() == 32 && stem.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'));
            if valid_hex && !filename.contains('/') {
                return Some(AssetRoute::IconPng(filename.to_string()));
            }
        }
        return None;
    }

    if let Some(filename) = trimmed.strip_prefix("stickers/") {
        if let Some(stem) = filename.strip_suffix(".png") {
            let valid_id = !stem.is_empty()
                && !filename.contains('/')
                && stem
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
            if valid_id {
                return Some(AssetRoute::StickerPng(filename.to_string()));
            }
        }
        return None;
    }

    if let Some(rest) = trimmed.strip_prefix("todos/") {
        let parts: Vec<&str> = rest.split('/').collect();
        let (project_id, card_id, file_name) = match parts.as_slice() {
            [card_id, file_name] => (None, *card_id, *file_name),
            ["project", project_id, card_id, file_name] => {
                (Some(*project_id), *card_id, *file_name)
            }
            _ => return None,
        };
        let valid_card_id = !card_id.is_empty()
            && card_id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
        if !valid_card_id {
            return None;
        }
        if let Some(project_id) = project_id {
            let valid_project_id = !project_id.is_empty()
                && project_id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
            if !valid_project_id {
                return None;
            }
        }
        let valid_file_name = !file_name.is_empty()
            && !file_name.starts_with('.')
            && file_name
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.');
        if !valid_file_name {
            return None;
        }
        let lower = file_name.to_ascii_lowercase();
        let content_type = if lower.ends_with(".png") {
            "image/png"
        } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
            "image/jpeg"
        } else if lower.ends_with(".webp") {
            "image/webp"
        } else if lower.ends_with(".pdf") {
            "application/pdf"
        } else if lower.ends_with(".xls") {
            "application/vnd.ms-excel"
        } else if lower.ends_with(".xlsx") {
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        } else if lower.ends_with(".csv") {
            "text/csv"
        } else if lower.ends_with(".txt") || lower.ends_with(".md") {
            "text/plain; charset=utf-8"
        } else {
            return None;
        };
        return Some(AssetRoute::TodoAttachment {
            project_id: project_id.map(str::to_string),
            card_id: card_id.to_string(),
            file_name: file_name.to_string(),
            content_type,
        });
    }

    None
}

fn build_response(
    status: StatusCode,
    content_type: &str,
    cache_control: &str,
    body: Vec<u8>,
) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::CACHE_CONTROL, cache_control)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(body)
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

fn text_error(status: StatusCode, message: &'static str) -> Response<Vec<u8>> {
    build_response(
        status,
        "text/plain; charset=utf-8",
        "no-store",
        message.as_bytes().to_vec(),
    )
}

/// Serve read-only memory screenshots, cached app/file icons, and sticker PNGs.
pub fn handle_asset_request(app: &AppHandle, uri_path: &str) -> Response<Vec<u8>> {
    let Some(route) = parse_asset_route(uri_path) else {
        return text_error(StatusCode::FORBIDDEN, "Forbidden asset route");
    };

    match route {
        AssetRoute::SnipCurrent => {
            let state = app.state::<SnipCaptureState>();
            let snapshot = state
                .frozen_image_bytes
                .lock()
                .ok()
                .and_then(|guard| guard.as_ref().map(|(_, bytes)| bytes.clone()));
            match snapshot {
                Some(bytes) => build_response(
                    StatusCode::OK,
                    "image/png",
                    "no-store",
                    bytes.as_ref().clone(),
                ),
                None => text_error(StatusCode::NOT_FOUND, "No frozen screenshot available"),
            }
        }
        AssetRoute::IconPng(filename) => {
            let Ok(cache_dir) = app.path().app_cache_dir() else {
                return text_error(StatusCode::NOT_FOUND, "Icon cache directory unavailable");
            };
            let path = cache_dir.join("icons").join(&filename);
            match fs::read(path) {
                Ok(bytes) => {
                    build_response(StatusCode::OK, "image/png", "public, max-age=86400", bytes)
                }
                Err(_) => text_error(StatusCode::NOT_FOUND, "Cached icon not found"),
            }
        }
        AssetRoute::StickerPng(filename) => {
            let Ok(images_dir) = crate::stickers::store::images_root(app) else {
                return text_error(StatusCode::NOT_FOUND, "Sticker storage unavailable");
            };
            let path = images_dir.join(&filename);
            match fs::read(path) {
                Ok(bytes) => {
                    build_response(StatusCode::OK, "image/png", "public, max-age=86400", bytes)
                }
                Err(_) => text_error(StatusCode::NOT_FOUND, "Sticker image not found"),
            }
        }
        AssetRoute::TodoAttachment {
            project_id,
            card_id,
            file_name,
            content_type,
        } => {
            let path = if let Some(project_id) = project_id.as_deref() {
                crate::todos::project_card_attachments_dir(app, Some(project_id), &card_id)
                    .ok()
                    .map(|dir| dir.join(&file_name))
            } else {
                crate::todos::todo_attachments_root(app)
                    .ok()
                    .map(|root| root.join(&card_id).join(&file_name))
            };
            let Some(path) = path else {
                return text_error(StatusCode::NOT_FOUND, "Todo attachment storage unavailable");
            };
            let bytes = fs::read(&path).or_else(|_| {
                crate::todos::todo_attachments_root(app)
                    .map(|root| fs::read(root.join(&card_id).join(&file_name)))
                    .unwrap_or_else(|_| Err(std::io::Error::from(std::io::ErrorKind::NotFound)))
            });
            match bytes {
                Ok(bytes) => build_response(StatusCode::OK, content_type, "no-store", bytes),
                Err(_) => {
                    if let Some(fetched) =
                        crate::sync::try_lazy_fetch_todo_attachment(app, &card_id, &file_name)
                    {
                        build_response(StatusCode::OK, content_type, "no-store", fetched)
                    } else {
                        text_error(StatusCode::NOT_FOUND, "Todo attachment not found")
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_asset_route_accepts_expected_paths() {
        assert_eq!(
            parse_asset_route("/snip/current"),
            Some(AssetRoute::SnipCurrent)
        );
        assert_eq!(
            parse_asset_route("/icons/0123456789abcdef0123456789abcdef.png"),
            Some(AssetRoute::IconPng(
                "0123456789abcdef0123456789abcdef.png".to_string()
            ))
        );
        assert_eq!(
            parse_asset_route("/stickers/sticker-123_abc.png"),
            Some(AssetRoute::StickerPng("sticker-123_abc.png".to_string()))
        );
        assert_eq!(
            parse_asset_route("/todos/card-1_a/att-1.png"),
            Some(AssetRoute::TodoAttachment {
                project_id: None,
                card_id: "card-1_a".to_string(),
                file_name: "att-1.png".to_string(),
                content_type: "image/png",
            })
        );
        assert_eq!(
            parse_asset_route("/todos/card-1_a/photo.webp"),
            Some(AssetRoute::TodoAttachment {
                project_id: None,
                card_id: "card-1_a".to_string(),
                file_name: "photo.webp".to_string(),
                content_type: "image/webp",
            })
        );
        assert_eq!(
            parse_asset_route("/todos/project/project-1/card-1_a/report.pdf"),
            Some(AssetRoute::TodoAttachment {
                project_id: Some("project-1".to_string()),
                card_id: "card-1_a".to_string(),
                file_name: "report.pdf".to_string(),
                content_type: "application/pdf",
            })
        );
        assert_eq!(
            parse_asset_route("/todos/project/project-1/card-1_a/table.xlsx"),
            Some(AssetRoute::TodoAttachment {
                project_id: Some("project-1".to_string()),
                card_id: "card-1_a".to_string(),
                file_name: "table.xlsx".to_string(),
                content_type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            })
        );
    }

    #[test]
    fn parse_asset_route_rejects_traversal_and_unknown_routes() {
        assert_eq!(parse_asset_route("/../secret.png"), None);
        assert_eq!(parse_asset_route("/icons/..\\evil.png"), None);
        assert_eq!(parse_asset_route("/icons/nothex.png"), None);
        assert_eq!(parse_asset_route("/stickers/.png"), None);
        assert_eq!(parse_asset_route("/stickers/a/b.png"), None);
        assert_eq!(parse_asset_route("/todos/card-1/sub/a.png"), None);
        assert_eq!(parse_asset_route("/todos/card-1/.hidden.png"), None);
        assert_eq!(parse_asset_route("/todos/card-1/script.svg"), None);
        assert_eq!(parse_asset_route("/other/file.png"), None);
    }
}
