import React from 'react';
import { AlertCircle, CheckCircle2, HardDriveDownload, RotateCcw, ShieldCheck } from 'lucide-react';
import { nativeClient } from '../../native/native-client';
import type { DataSnapshotSummary } from '../../types/tidydesk-api';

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

function classifySnapshot(folderName: string): { label: string; badgeClass: string } {
  if (folderName.startsWith('pre-update-')) {
    return {
      label: '更新前自动',
      badgeClass: 'border border-amber-200 bg-amber-50 text-amber-700'
    };
  }
  if (folderName.startsWith('pre-restore-')) {
    return {
      label: '恢复前保护',
      badgeClass: 'border border-indigo-200 bg-indigo-50 text-indigo-700'
    };
  }
  return {
    label: '手动快照',
    badgeClass: 'border border-sky-200 bg-sky-50 text-sky-700'
  };
}

/**
 * Local snapshot backup, SHA-256 integrity verification, and safe pre-backed restore card.
 */
export const DataBackupCard: React.FC = () => {
  const [snapshots, setSnapshots] = React.useState<DataSnapshotSummary[]>([]);
  const [showAllSnapshots, setShowAllSnapshots] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');

  const loadSnapshots = React.useCallback(async () => {
    if (!nativeClient.isAvailable()) return;
    try {
      const items = await nativeClient.backup.listSnapshots();
      setSnapshots(items);
    } catch (err) {
      setError(`读取快照列表失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, []);

  React.useEffect(() => {
    void loadSnapshots();
    return nativeClient.accounts.onSessionChanged(() => {
      void loadSnapshots();
    });
  }, [loadSnapshots]);

  const handleCreate = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const created = await nativeClient.backup.createSnapshot();
      await loadSnapshots();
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
      await loadSnapshots();
      setNotice(`已安全恢复 ${summary.restoredFiles} 个文件，并自动保留恢复前保护快照。`);
    } catch (err) {
      setError(`快照恢复失败: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-6">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-slate-700">数据安全与快照备份</h3>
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
          备份范围：当前工作区的待办看板、卡片正文与附件、速记、桌面便签及离线同步队列（带 SHA-256 校验清单）。
        </div>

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
        ) : (
          <div className="mt-3 space-y-2">
            {(showAllSnapshots ? snapshots : snapshots.slice(0, 5)).map(item => {
              const badge = classifySnapshot(item.folderName);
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
                  </div>
                </div>
              );
            })}
            {snapshots.length > 5 && (
              <button
                type="button"
                onClick={() => setShowAllSnapshots(prev => !prev)}
                className="w-full rounded-lg border border-dashed border-slate-200 bg-slate-50/60 py-1.5 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
              >
                {showAllSnapshots
                  ? '收起历史快照（仅显示最新 5 份）'
                  : `查看全部 ${snapshots.length} 份快照（含手动 / 更新前自动备份）`}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
