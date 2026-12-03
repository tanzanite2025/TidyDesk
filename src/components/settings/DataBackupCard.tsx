import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  HardDriveDownload,
  RotateCcw,
  ShieldCheck,
  Trash2
} from 'lucide-react';
import { nativeClient } from '../../native/native-client';
import type {
  BackupRetentionPolicy,
  DataSnapshotSummary,
  SnapshotKind
} from '../../types/tidydesk-api';

type SnapshotFilter = 'all' | 'manual' | 'auto';

const DEFAULT_POLICY: BackupRetentionPolicy = {
  maxTotalSnapshots: 20,
  maxPreUpdateSnapshots: 5,
  maxPreRestoreSnapshots: 5
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatSnapshotTime(msText: string): string {
  const parsed = Number(msText);
  if (!Number.isFinite(parsed) || parsed <= 0) return msText;
  return new Date(parsed).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

function getKindMeta(kind: SnapshotKind): { label: string; badgeClass: string } {
  switch (kind) {
    case 'pre-update':
      return {
        label: '更新前自动',
        badgeClass: 'border border-amber-200 bg-amber-50 text-amber-700'
      };
    case 'pre-restore':
      return {
        label: '恢复前保护',
        badgeClass: 'border border-indigo-200 bg-indigo-50 text-indigo-700'
      };
    case 'manual':
      return {
        label: '手动快照',
        badgeClass: 'border border-sky-200 bg-sky-50 text-sky-700'
      };
  }
}

/**
 * Local snapshot backup, SHA-256 integrity verification, safe restore, and retention management card.
 */
export const DataBackupCard: React.FC = () => {
  const [snapshots, setSnapshots] = React.useState<DataSnapshotSummary[]>([]);
  const [totalBytes, setTotalBytes] = React.useState(0);
  const [policy, setPolicy] = React.useState<BackupRetentionPolicy>(DEFAULT_POLICY);
  const [filter, setFilter] = React.useState<SnapshotFilter>('all');
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');

  const applyOverview = React.useCallback(
    (overview: {
      snapshots: DataSnapshotSummary[];
      totalBytes: number;
      policy: BackupRetentionPolicy;
    }) => {
      setSnapshots(overview.snapshots);
      setTotalBytes(overview.totalBytes);
      setPolicy(overview.policy);
    },
    []
  );

  const loadOverview = React.useCallback(async () => {
    if (!nativeClient.isAvailable()) return;
    try {
      const overview = await nativeClient.backup.getOverview();
      applyOverview(overview);
    } catch (err) {
      setError(`读取快照列表失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [applyOverview]);

  React.useEffect(() => {
    void loadOverview();
    return nativeClient.accounts.onSessionChanged(() => {
      void loadOverview();
    });
  }, [loadOverview]);

  const handleCreate = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const created = await nativeClient.backup.createSnapshot();
      await loadOverview();
      setNotice(
        `快照备份成功：共 ${created.fileCount} 个文件 (${formatBytes(created.totalBytes)})，作用域 ${created.scopeId}`
      );
    } catch (err) {
      setError(`创建快照失败: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async (snapshot: DataSnapshotSummary) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const report = await nativeClient.backup.verifySnapshot(snapshot.snapshotDir);
      setNotice(
        `SHA-256 校验通过：${report.verifiedFiles} 个文件完整无篡改 (${formatBytes(report.totalBytes)})`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async (snapshot: DataSnapshotSummary) => {
    if (
      !confirm(
        `确认恢复到快照「${formatSnapshotTime(snapshot.createdAtMs)}」（作用域：${snapshot.scopeId}）？\n系统会在恢复前先自动备份当前全部数据，避免误覆盖丢失。`
      )
    ) {
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const summary = await nativeClient.backup.restoreSnapshot(snapshot.snapshotDir);
      await loadOverview();
      setNotice(`已安全恢复 ${summary.restoredFiles} 个文件，并自动保留恢复前保护快照。`);
    } catch (err) {
      setError(`快照恢复失败: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (snapshot: DataSnapshotSummary) => {
    const kindMeta = getKindMeta(snapshot.kind);
    const label = snapshot.corruptError
      ? `异常快照「${snapshot.folderName}」`
      : `${kindMeta.label}「${formatSnapshotTime(snapshot.createdAtMs)}」（${formatBytes(snapshot.totalBytes)}）`;
    if (!confirm(`确认永久删除${label}？删除后无法恢复该备份副本。`)) {
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const nextOverview = await nativeClient.backup.deleteSnapshot(snapshot.snapshotDir);
      applyOverview(nextOverview);
      setNotice(`已删除${label}。`);
    } catch (err) {
      setError(`删除快照失败: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const filteredSnapshots = React.useMemo(() => {
    if (filter === 'manual') {
      return snapshots.filter(item => item.kind === 'manual');
    }
    if (filter === 'auto') {
      return snapshots.filter(item => item.kind !== 'manual');
    }
    return snapshots;
  }, [filter, snapshots]);

  const manualCount = React.useMemo(
    () => snapshots.filter(item => item.kind === 'manual').length,
    [snapshots]
  );
  const autoCount = snapshots.length - manualCount;

  return (
    <div className="mb-6">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-[13px] font-semibold text-slate-700">数据安全与快照备份</h3>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
            {snapshots.length} / {policy.maxTotalSnapshots} 份 · {formatBytes(totalBytes)}
          </span>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleCreate()}
          className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-[11px] font-semibold text-sky-700 transition-colors hover:bg-sky-100 disabled:opacity-50"
        >
          <HardDriveDownload size={13} />
          立即备份快照
        </button>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
        <div className="text-[11px] leading-4 text-slate-500">
          备份范围：当前工作区的待办看板、卡片正文与附件、速记、桌面便签及离线同步队列（带 SHA-256 校验清单）。系统最多保留{' '}
          {policy.maxTotalSnapshots} 份快照（更新前/恢复前保护各最多 {policy.maxPreUpdateSnapshots} 份），超限自动清理最旧副本。
        </div>

        {snapshots.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `全部 (${snapshots.length})` },
                { id: 'manual', label: `手动 (${manualCount})` },
                { id: 'auto', label: `自动保护 (${autoCount})` }
              ] as const
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-medium transition-colors ${
                  filter === tab.id
                    ? 'bg-slate-800 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}

        {error && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
            <AlertCircle size={14} className="mt-0.5 shrink-0" />
            <span className="break-all">{error}</span>
          </div>
        )}

        {notice && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-700">
            <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
            <span className="break-all">{notice}</span>
          </div>
        )}

        {snapshots.length === 0 ? (
          <div className="mt-3 rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-3 py-3 text-center text-[11px] text-slate-500">
            暂无本地数据快照，点击右上角「立即备份快照」创建第一份可校验副本。
          </div>
        ) : filteredSnapshots.length === 0 ? (
          <div className="mt-3 rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-3 py-3 text-center text-[11px] text-slate-500">
            当前筛选分类下暂无快照。
          </div>
        ) : (
          <div className="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1">
            {filteredSnapshots.map(item => {
              const badge = getKindMeta(item.kind);
              return (
                <div
                  key={item.snapshotDir}
                  className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 ${
                    item.corruptError
                      ? 'border-rose-200 bg-rose-50'
                      : 'border-slate-200 bg-slate-50/70'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-800">
                      <span>{formatSnapshotTime(item.createdAtMs)}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${badge.badgeClass}`}>
                        {badge.label}
                      </span>
                      <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-normal text-slate-600">
                        {item.scopeId}
                      </span>
                    </div>
                    {item.corruptError ? (
                      <div className="mt-0.5 break-all text-[10px] text-rose-700">
                        清单异常：{item.corruptError}
                      </div>
                    ) : (
                      <div className="mt-0.5 text-[10px] text-slate-500">
                        {item.fileCount} 文件 · {formatBytes(item.totalBytes)} · v{item.appVersion}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy || Boolean(item.corruptError)}
                      onClick={() => void handleVerify(item)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                    >
                      <ShieldCheck size={12} className="text-emerald-600" />
                      校验
                    </button>
                    <button
                      type="button"
                      disabled={busy || Boolean(item.corruptError)}
                      onClick={() => void handleRestore(item)}
                      className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-40"
                    >
                      <RotateCcw size={12} />
                      恢复
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDelete(item)}
                      aria-label={`删除快照 ${item.folderName}`}
                      className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-white px-2 py-1 text-[10px] font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-40"
                    >
                      <Trash2 size={12} />
                      删除
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
