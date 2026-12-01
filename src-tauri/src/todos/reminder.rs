use super::model::{
    current_local_date_and_hm, is_card_deleted, normalize_stored_due_date,
    normalize_stored_due_time,
};
use super::store::{read_todo_index_unlocked, with_todo_store_lock};
use std::collections::HashSet;
use std::time::Duration;
use tauri::AppHandle;
use tauri_plugin_notification::NotificationExt;

fn parse_hm_minutes(hm: &str) -> Option<u32> {
    let mut parts = hm.split(':');
    let h: u32 = parts.next()?.parse().ok()?;
    let m: u32 = parts.next()?.parse().ok()?;
    if parts.next().is_some() || h > 23 || m > 59 {
        return None;
    }
    Some(h * 60 + m)
}

pub(crate) fn collect_due_reminder_alerts(
    index: &serde_json::Value,
    today_iso: &str,
    now_minutes: u32,
) -> Vec<(String, String, String, String)> {
    const WINDOW_MINUTES: u32 = 5;
    let mut alerts = Vec::new();
    for card in index["cards"].as_array().into_iter().flatten() {
        if is_card_deleted(card) || card["archived"].as_bool().unwrap_or(false) {
            continue;
        }
        if card["columnId"].as_str() == Some("done") {
            continue;
        }
        let Some(due_date) = normalize_stored_due_date(card["dueDate"].as_str()) else {
            continue;
        };
        if due_date != today_iso {
            continue;
        }
        let Some(due_time) = normalize_stored_due_time(card["dueTime"].as_str()) else {
            continue;
        };
        let Some(due_minutes) = parse_hm_minutes(&due_time) else {
            continue;
        };
        if now_minutes >= due_minutes && now_minutes <= due_minutes.saturating_add(WINDOW_MINUTES) {
            let card_id = card["id"].as_str().unwrap_or_default().to_string();
            let title = card["title"].as_str().unwrap_or("未命名待办").to_string();
            alerts.push((card_id, title, due_date, due_time));
        }
    }
    alerts
}

/// Start a lightweight background ticker for due-time Todo notifications (runs locally, zero network calls).
pub fn schedule_todo_due_reminders(app: AppHandle) {
    tauri::async_runtime::spawn_blocking(move || {
        let mut fired_keys: HashSet<String> = HashSet::new();
        loop {
            std::thread::sleep(Duration::from_secs(30));
            let Ok(alerts) = with_todo_store_lock(&app, |_| {
                let index = read_todo_index_unlocked(&app)?;
                let (today_iso, now_minutes) = current_local_date_and_hm();
                Ok(collect_due_reminder_alerts(&index, &today_iso, now_minutes))
            }) else {
                continue;
            };

            let scope_key = crate::accounts::current_actor_id(&app);
            for (card_id, title, due_date, due_time) in alerts {
                let dedupe_key = format!("{scope_key}:{card_id}:{due_date}:{due_time}");
                if !fired_keys.insert(dedupe_key) {
                    continue;
                }
                let _ = app
                    .notification()
                    .builder()
                    .title("TidyDesk 待办到期提醒")
                    .body(format!("{title}（截止 {due_time}）"))
                    .show();
            }
            if fired_keys.len() > 2000 {
                fired_keys.clear();
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    #[test]
    fn due_reminder_window_matches_active_cards_within_five_minutes() {
        let index = json!({
            "cards": [
                {
                    "id": "c-hit",
                    "title": "站点发布评审",
                    "columnId": "doing",
                    "archived": false,
                    "deletedAt": Value::Null,
                    "dueDate": "2026-12-02",
                    "dueTime": "14:30"
                },
                {
                    "id": "c-done",
                    "title": "已完成忽略",
                    "columnId": "done",
                    "archived": false,
                    "deletedAt": Value::Null,
                    "dueDate": "2026-12-02",
                    "dueTime": "14:30"
                },
                {
                    "id": "c-early",
                    "title": "未到时间",
                    "columnId": "todo",
                    "archived": false,
                    "deletedAt": Value::Null,
                    "dueDate": "2026-12-02",
                    "dueTime": "15:00"
                }
            ]
        });
        let hits = collect_due_reminder_alerts(&index, "2026-12-02", 14 * 60 + 32);
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].0, "c-hit");
        assert_eq!(hits[0].3, "14:30");
    }
}
