use super::model::{
    current_local_date_and_hm, is_card_deleted, normalize_stored_due_date,
    normalize_stored_due_time, shift_iso_date_days,
};
use super::store::{read_due_reminder_candidates_unlocked, with_todo_store_lock};
use std::collections::HashMap;
use std::time::Duration;
use tauri::AppHandle;
use tauri_plugin_notification::NotificationExt;

const REMINDER_WINDOW_MINUTES: u32 = 5;
const MAX_FIRED_KEYS_CACHE: usize = 2000;

fn parse_hm_minutes(hm: &str) -> Option<u32> {
    let mut parts = hm.split(':');
    let h: u32 = parts.next()?.parse().ok()?;
    let m: u32 = parts.next()?.parse().ok()?;
    if parts.next().is_some() || h > 23 || m > 59 {
        return None;
    }
    Some(h * 60 + m)
}

fn is_due_within_window(
    due_date: &str,
    due_minutes: u32,
    today_iso: &str,
    yesterday_iso: Option<&str>,
    now_minutes: u32,
) -> bool {
    if due_date == today_iso {
        return now_minutes >= due_minutes
            && now_minutes <= due_minutes.saturating_add(REMINDER_WINDOW_MINUTES);
    }
    if let Some(prev_day) = yesterday_iso {
        if due_date == prev_day && now_minutes < REMINDER_WINDOW_MINUTES {
            let minutes_since_due = 1440u32
                .saturating_add(now_minutes)
                .saturating_sub(due_minutes);
            return minutes_since_due <= REMINDER_WINDOW_MINUTES;
        }
    }
    false
}

pub(crate) fn collect_due_reminder_alerts_from_cards(
    cards: &[serde_json::Value],
    today_iso: &str,
    yesterday_iso: Option<&str>,
    now_minutes: u32,
) -> Vec<(String, String, String, String)> {
    let mut alerts = Vec::new();
    for card in cards {
        if is_card_deleted(card) || card["archived"].as_bool().unwrap_or(false) {
            continue;
        }
        if card["columnId"].as_str() == Some("done") {
            continue;
        }
        let Some(due_date) = normalize_stored_due_date(card["dueDate"].as_str()) else {
            continue;
        };
        let Some(due_time) = normalize_stored_due_time(card["dueTime"].as_str()) else {
            continue;
        };
        let Some(due_minutes) = parse_hm_minutes(&due_time) else {
            continue;
        };
        if is_due_within_window(
            &due_date,
            due_minutes,
            today_iso,
            yesterday_iso,
            now_minutes,
        ) {
            let card_id = card["id"].as_str().unwrap_or_default().to_string();
            let title = card["title"].as_str().unwrap_or("未命名待办").to_string();
            alerts.push((card_id, title, due_date, due_time));
        }
    }
    alerts
}

fn prune_stale_fired_keys(
    fired_keys: &mut HashMap<String, String>,
    today_iso: &str,
    yesterday_iso: Option<&str>,
) {
    if fired_keys.len() > MAX_FIRED_KEYS_CACHE {
        fired_keys.retain(|_, due_date| {
            due_date == today_iso || yesterday_iso.is_some_and(|prev| prev == due_date)
        });
    }
}

/// Start a lightweight background ticker for due-time Todo notifications (runs locally, zero network calls).
pub fn schedule_todo_due_reminders(app: AppHandle) {
    tauri::async_runtime::spawn_blocking(move || {
        let mut fired_keys: HashMap<String, String> = HashMap::new();
        loop {
            std::thread::sleep(Duration::from_secs(30));
            let (today_iso, now_minutes) = current_local_date_and_hm();
            let yesterday_iso = shift_iso_date_days(&today_iso, -1);
            let Ok(alerts) = with_todo_store_lock(&app, |_| {
                let candidates = read_due_reminder_candidates_unlocked(&app)?;
                Ok(collect_due_reminder_alerts_from_cards(
                    &candidates,
                    &today_iso,
                    yesterday_iso.as_deref(),
                    now_minutes,
                ))
            }) else {
                continue;
            };

            let actor_id = crate::accounts::current_actor_id(&app);
            let workspace_id = crate::accounts::session::load_session(&app)
                .map(|s| s.workspace_id)
                .unwrap_or_else(|_| "default".to_string());
            let scope_key = format!("{actor_id}:{workspace_id}");
            for (card_id, title, due_date, due_time) in alerts {
                let dedupe_key = format!("{scope_key}:{card_id}:{due_date}:{due_time}");
                if fired_keys.contains_key(&dedupe_key) {
                    continue;
                }
                fired_keys.insert(dedupe_key, due_date);
                let _ = app
                    .notification()
                    .builder()
                    .title("TidyDesk 待办到期提醒")
                    .body(format!("{title}（截止 {due_time}）"))
                    .show();
            }
            prune_stale_fired_keys(&mut fired_keys, &today_iso, yesterday_iso.as_deref());
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    #[test]
    fn due_reminder_window_matches_active_cards_across_same_day_and_midnight() {
        let cards = vec![
            json!({
                "id": "c-hit",
                "title": "站点发布评审",
                "columnId": "doing",
                "archived": false,
                "deletedAt": Value::Null,
                "dueDate": "2026-12-02",
                "dueTime": "14:30"
            }),
            json!({
                "id": "c-midnight",
                "title": "跨零点任务",
                "columnId": "todo",
                "archived": false,
                "deletedAt": Value::Null,
                "dueDate": "2026-12-01",
                "dueTime": "23:58"
            }),
            json!({
                "id": "c-done",
                "title": "已完成忽略",
                "columnId": "done",
                "archived": false,
                "deletedAt": Value::Null,
                "dueDate": "2026-12-02",
                "dueTime": "14:30"
            }),
            json!({
                "id": "c-early",
                "title": "未到时间",
                "columnId": "todo",
                "archived": false,
                "deletedAt": Value::Null,
                "dueDate": "2026-12-02",
                "dueTime": "15:00"
            }),
        ];

        let hits = collect_due_reminder_alerts_from_cards(
            &cards,
            "2026-12-02",
            Some("2026-12-01"),
            14 * 60 + 32,
        );
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].0, "c-hit");

        let midnight_hits =
            collect_due_reminder_alerts_from_cards(&cards, "2026-12-02", Some("2026-12-01"), 2);
        assert_eq!(midnight_hits.len(), 1);
        assert_eq!(midnight_hits[0].0, "c-midnight");
    }

    #[test]
    fn prune_stale_fired_keys_retains_active_today_and_yesterday_entries() {
        let mut keys = HashMap::new();
        for idx in 0..=MAX_FIRED_KEYS_CACHE {
            keys.insert(format!("old-{idx}"), "2026-11-28".to_string());
        }
        keys.insert("today-active".to_string(), "2026-12-02".to_string());
        keys.insert("yesterday-active".to_string(), "2026-12-01".to_string());

        prune_stale_fired_keys(&mut keys, "2026-12-02", Some("2026-12-01"));
        assert_eq!(keys.len(), 2);
        assert!(keys.contains_key("today-active"));
        assert!(keys.contains_key("yesterday-active"));
    }
}
