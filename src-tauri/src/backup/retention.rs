use super::{list_data_snapshots_in_dir, DataSnapshotSummary, SnapshotKind};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

pub const DEFAULT_MAX_TOTAL_SNAPSHOTS: usize = 20;
pub const DEFAULT_MAX_PRE_UPDATE_SNAPSHOTS: usize = 5;
pub const DEFAULT_MAX_PRE_RESTORE_SNAPSHOTS: usize = 5;
pub const DEFAULT_ORPHAN_TMP_MAX_AGE: Duration = Duration::from_secs(3600);
const TMP_SNAPSHOT_PREFIX: &str = ".tmp-snapshot-";

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BackupRetentionPolicy {
    pub max_total_snapshots: usize,
    pub max_pre_update_snapshots: usize,
    pub max_pre_restore_snapshots: usize,
}

impl Default for BackupRetentionPolicy {
    fn default() -> Self {
        Self {
            max_total_snapshots: DEFAULT_MAX_TOTAL_SNAPSHOTS,
            max_pre_update_snapshots: DEFAULT_MAX_PRE_UPDATE_SNAPSHOTS,
            max_pre_restore_snapshots: DEFAULT_MAX_PRE_RESTORE_SNAPSHOTS,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct RetentionReport {
    pub removed_snapshots: usize,
    pub removed_orphans: usize,
}

/// Remove abandoned `.tmp-snapshot-*` staging directories older than `stale_tmp_age`.
pub fn cleanup_stale_staging_dirs(
    backups_root: &Path,
    stale_tmp_age: Duration,
) -> Result<usize, String> {
    if !backups_root.exists() {
        return Ok(0);
    }
    let now = SystemTime::now();
    let mut removed = 0usize;
    for entry in fs::read_dir(backups_root)
        .map_err(|err| format!("读取备份根目录失败 {}: {err}", backups_root.display()))?
    {
        let entry = entry.map_err(|err| format!("读取备份目录项失败: {err}"))?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name.starts_with(TMP_SNAPSHOT_PREFIX) {
            continue;
        }
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        let Ok(modified) = metadata.modified() else {
            continue;
        };
        let Ok(elapsed) = now.duration_since(modified) else {
            continue;
        };
        if elapsed >= stale_tmp_age {
            fs::remove_dir_all(&path)
                .map_err(|err| format!("清理孤儿临时快照目录失败 {}: {err}", path.display()))?;
            removed += 1;
        }
    }
    Ok(removed)
}

fn is_pinned(item: &DataSnapshotSummary, pinned_resolved: &HashSet<PathBuf>) -> bool {
    if pinned_resolved.is_empty() {
        return false;
    }
    let resolved = crate::paths::resolve_path_for_comparison(Path::new(&item.snapshot_dir));
    pinned_resolved.contains(&resolved)
}

fn evict_automatic_excess(
    snapshots: Vec<DataSnapshotSummary>,
    kind: SnapshotKind,
    keep_limit: usize,
    pinned_resolved: &HashSet<PathBuf>,
) -> Result<(Vec<DataSnapshotSummary>, usize), String> {
    let mut kept_list = Vec::with_capacity(snapshots.len());
    let mut kept_healthy_of_kind = 0usize;
    let mut removed = 0usize;

    for item in snapshots {
        if item.kind != kind {
            kept_list.push(item);
            continue;
        }
        if is_pinned(&item, pinned_resolved) {
            if item.corrupt_error.is_none() {
                kept_healthy_of_kind += 1;
            }
            kept_list.push(item);
            continue;
        }
        // Keep corrupt snapshots visible in Stage 1 so issues aren't hidden silently;
        // Stage 2 will evict corrupt snapshots first if total quota is exceeded.
        if item.corrupt_error.is_some() {
            kept_list.push(item);
            continue;
        }
        if kept_healthy_of_kind < keep_limit {
            kept_healthy_of_kind += 1;
            kept_list.push(item);
            continue;
        }
        fs::remove_dir_all(&item.snapshot_dir).map_err(|err| {
            format!(
                "清理超限自动快照失败 {}: {err}",
                Path::new(&item.snapshot_dir).display()
            )
        })?;
        removed += 1;
    }

    Ok((kept_list, removed))
}

type EvictionPredicate = fn(&DataSnapshotSummary, &HashMap<&str, usize>) -> bool;

fn select_global_eviction_index(
    snapshots: &[DataSnapshotSummary],
    pinned_resolved: &HashSet<PathBuf>,
) -> Option<usize> {
    let mut scope_healthy_counts: HashMap<&str, usize> = HashMap::new();
    for item in snapshots {
        if item.corrupt_error.is_none() {
            *scope_healthy_counts
                .entry(item.scope_id.as_str())
                .or_insert(0) += 1;
        }
    }

    // `snapshots` is ordered newest-first, so scanning in reverse selects the oldest eligible item.
    let buckets: [EvictionPredicate; 5] = [
        |item, _| item.corrupt_error.is_some(),
        |item, counts| {
            item.kind != SnapshotKind::Manual
                && counts.get(item.scope_id.as_str()).copied().unwrap_or(0) > 1
        },
        |item, counts| {
            item.kind == SnapshotKind::Manual
                && counts.get(item.scope_id.as_str()).copied().unwrap_or(0) > 1
        },
        |item, _| item.kind != SnapshotKind::Manual,
        |item, _| item.kind == SnapshotKind::Manual,
    ];

    for matcher in buckets {
        if let Some((idx, _)) = snapshots.iter().enumerate().rev().find(|(_, item)| {
            !is_pinned(item, pinned_resolved) && matcher(item, &scope_healthy_counts)
        }) {
            return Some(idx);
        }
    }

    None
}

/// Enforce per-kind automatic limits, global snapshot ceiling, and stale staging cleanup.
pub fn apply_retention_policy_in_dir(
    backups_root: &Path,
    policy: BackupRetentionPolicy,
    pinned_dirs: &[&Path],
    stale_tmp_age: Duration,
) -> Result<RetentionReport, String> {
    if !backups_root.exists() {
        return Ok(RetentionReport::default());
    }

    let removed_orphans = cleanup_stale_staging_dirs(backups_root, stale_tmp_age)?;
    let pinned_resolved: HashSet<PathBuf> = pinned_dirs
        .iter()
        .map(|dir| crate::paths::resolve_path_for_comparison(dir))
        .collect();

    let snapshots = list_data_snapshots_in_dir(backups_root)?;
    let (snapshots, removed_pre_update) = evict_automatic_excess(
        snapshots,
        SnapshotKind::PreUpdate,
        policy.max_pre_update_snapshots,
        &pinned_resolved,
    )?;
    let (mut snapshots, removed_pre_restore) = evict_automatic_excess(
        snapshots,
        SnapshotKind::PreRestore,
        policy.max_pre_restore_snapshots,
        &pinned_resolved,
    )?;

    let mut removed_snapshots = removed_pre_update + removed_pre_restore;
    while snapshots.len() > policy.max_total_snapshots {
        let Some(evict_idx) = select_global_eviction_index(&snapshots, &pinned_resolved) else {
            break;
        };
        let victim = snapshots.remove(evict_idx);
        fs::remove_dir_all(&victim.snapshot_dir).map_err(|err| {
            format!(
                "清理超限历史快照失败 {}: {err}",
                Path::new(&victim.snapshot_dir).display()
            )
        })?;
        removed_snapshots += 1;
    }

    Ok(RetentionReport {
        removed_snapshots,
        removed_orphans,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::backup::{create_data_snapshot_with_kind, BackupSourceSpec};
    use std::sync::atomic::{AtomicU64, Ordering};

    static RETENTION_TEST_COUNTER: AtomicU64 = AtomicU64::new(1);

    fn temp_dir(label: &str) -> PathBuf {
        let seq = RETENTION_TEST_COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "tidydesk-retention-test-{label}-{}-{}",
            std::process::id(),
            seq
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_dummy_snapshot(
        backups_root: &Path,
        folder_name: &str,
        kind: SnapshotKind,
        scope_id: &str,
        created_at_ms: &str,
        source_file: &Path,
    ) -> PathBuf {
        let dir = backups_root.join(folder_name);
        create_data_snapshot_with_kind(
            &[BackupSourceSpec {
                archive_prefix: "tidydesk-local.db".to_string(),
                source_path: source_file.to_path_buf(),
                is_dir: false,
            }],
            &dir,
            kind,
            scope_id,
            "0.0.17",
            created_at_ms,
        )
        .unwrap();
        dir
    }

    #[test]
    fn retention_enforces_per_kind_auto_caps_and_global_ceiling_with_scope_protection() {
        let root = temp_dir("policy");
        let source_file = root.join("tidydesk-local.db");
        fs::write(&source_file, b"db").unwrap();
        let backups_root = root.join("backups");
        fs::create_dir_all(&backups_root).unwrap();

        // 7 pre-update snapshots -> Stage 1 caps to latest 5
        for idx in 1..=7 {
            write_dummy_snapshot(
                &backups_root,
                &format!("pre-update-{idx}"),
                SnapshotKind::PreUpdate,
                "local",
                &format!("{idx}00"),
                &source_file,
            );
        }
        // 6 pre-restore snapshots -> Stage 1 caps to latest 5
        for idx in 1..=6 {
            write_dummy_snapshot(
                &backups_root,
                &format!("pre-restore-{idx}"),
                SnapshotKind::PreRestore,
                "local",
                &format!("1{idx}00"),
                &source_file,
            );
        }
        // 12 manual snapshots in "local"
        for idx in 1..=12 {
            write_dummy_snapshot(
                &backups_root,
                &format!("snapshot-local-{idx}"),
                SnapshotKind::Manual,
                "local",
                &format!("2{idx:02}0"),
                &source_file,
            );
        }
        // 1 sole manual snapshot in "account-u1" (oldest timestamp, must be protected over redundant local snapshots!)
        let sole_other_scope = write_dummy_snapshot(
            &backups_root,
            "snapshot-u1-sole",
            SnapshotKind::Manual,
            "account-u1",
            "10",
            &source_file,
        );
        // 1 corrupt snapshot (must be evicted first!)
        let corrupt_dir = backups_root.join("snapshot-corrupt");
        fs::create_dir_all(&corrupt_dir).unwrap();
        fs::write(corrupt_dir.join("snapshot-manifest.json"), "{broken json").unwrap();

        let pinned_oldest_local = backups_root.join("pre-restore-2");
        let report = apply_retention_policy_in_dir(
            &backups_root,
            BackupRetentionPolicy::default(),
            &[pinned_oldest_local.as_path()],
            DEFAULT_ORPHAN_TMP_MAX_AGE,
        )
        .unwrap();

        let remaining = list_data_snapshots_in_dir(&backups_root).unwrap();
        assert_eq!(remaining.len(), DEFAULT_MAX_TOTAL_SNAPSHOTS);
        assert!(report.removed_snapshots >= 7);
        assert!(
            !corrupt_dir.exists(),
            "corrupt snapshot should be evicted first"
        );
        assert!(
            sole_other_scope.exists(),
            "sole healthy snapshot of another workspace must be preserved"
        );
        assert!(
            pinned_oldest_local.exists(),
            "pinned snapshot must never be evicted"
        );
        assert!(
            remaining
                .iter()
                .filter(|item| item.kind == SnapshotKind::PreUpdate)
                .count()
                <= DEFAULT_MAX_PRE_UPDATE_SNAPSHOTS
        );
        assert!(
            remaining
                .iter()
                .filter(|item| item.kind == SnapshotKind::PreRestore)
                .count()
                <= DEFAULT_MAX_PRE_RESTORE_SNAPSHOTS
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn retention_cleans_only_stale_orphan_temp_directories() {
        let root = temp_dir("orphans");
        let backups_root = root.join("backups");
        fs::create_dir_all(&backups_root).unwrap();

        let orphan_dir = backups_root.join(".tmp-snapshot-100-1");
        fs::create_dir_all(&orphan_dir).unwrap();
        fs::write(orphan_dir.join("partial.bin"), b"partial").unwrap();

        // When threshold is zero, the temp dir is treated as stale and cleaned up
        let removed_zero = cleanup_stale_staging_dirs(&backups_root, Duration::ZERO).unwrap();
        assert_eq!(removed_zero, 1);
        assert!(!orphan_dir.exists());

        // When threshold is 1 hour, a brand-new temp dir is preserved
        let active_tmp = backups_root.join(".tmp-snapshot-200-2");
        fs::create_dir_all(&active_tmp).unwrap();
        let removed_active =
            cleanup_stale_staging_dirs(&backups_root, DEFAULT_ORPHAN_TMP_MAX_AGE).unwrap();
        assert_eq!(removed_active, 0);
        assert!(active_tmp.exists());

        let _ = fs::remove_dir_all(&root);
    }
}
