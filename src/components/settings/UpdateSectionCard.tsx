import React from 'react';
import { AlertCircle, Check, Download, RefreshCw, X } from 'lucide-react';
import type { ResidentSettings, ResidentSettingsUpdate } from '../../types/tidydesk-api';
import type { UpdateSnapshot } from '../../types/update';

interface UpdateSectionCardProps {
  residentSettings: ResidentSettings | null;
  isSavingResident: boolean;
  snapshot: UpdateSnapshot | null;
  isReady: boolean;
  isChecking: boolean;
  isDownloading: boolean;
  isInstalling: boolean;
  onUpdateResident: (payload: ResidentSettingsUpdate) => void;
  onCheckForUpdates: () => Promise<void>;
  onDownloadUpdate: () => Promise<void>;
  onCancelDownload: () => Promise<void>;
  onInstallUpdate: () => Promise<void>;
}

function updateStatusTone(snapshot: UpdateSnapshot | null) {
  if (!snapshot) return 'border-slate-200 bg-white text-slate-700';
  if (snapshot.state === 'available') return 'border-sky-200 bg-sky-50 text-sky-800';
  if (snapshot.state === 'up-to-date' || snapshot.state === 'ready-to-install' || snapshot.state === 'ready-to-restart') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-800';
  }
  if (snapshot.state === 'error' || snapshot.state === 'unsupported') {
    return 'border-amber-200 bg-amber-50 text-amber-800';
  }
  return 'border-slate-200 bg-white text-slate-700';
}

export const UpdateSectionCard: React.FC<UpdateSectionCardProps> = ({
  residentSettings,
  isSavingResident,
  snapshot,
  isReady,
  isChecking,
  isDownloading,
  isInstalling,
  onUpdateResident,
  onCheckForUpdates,
  onDownloadUpdate,
  onCancelDownload,
  onInstallUpdate
}) => {
  const showCheckButton =
    Boolean(snapshot?.canCheck) &&
    snapshot?.state !== 'checking' &&
    snapshot?.state !== 'downloading' &&
    snapshot?.state !== 'installing' &&
    snapshot?.state !== 'ready-to-restart';

  const showDownloadButton =
    Boolean(snapshot?.canDownload) &&
    (snapshot?.state === 'available' || (snapshot?.state === 'error' && Boolean(snapshot.availableVersion)));

  const showInstallButton =
    Boolean(snapshot?.canInstall) &&
    (snapshot?.state === 'ready-to-install' || (snapshot?.state === 'error' && Boolean(snapshot.availableVersion)));

  return (
    <div>
      <h3 className="mb-3 text-[13px] font-semibold text-slate-700">软件更新</h3>

      <div className="mb-3 flex items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
        <div>
          <div className="text-[12px] font-semibold text-slate-900">自动检查更新</div>
          <div className="mt-0.5 text-[11px] text-slate-500">启动后后台检查；检查成功后当天不重复提醒</div>
        </div>
        <button
          type="button"
          disabled={!residentSettings || isSavingResident}
          onClick={() => onUpdateResident({ autoUpdateCheckEnabled: !residentSettings?.autoUpdateCheckEnabled })}
          className={`min-w-16 rounded-full px-3 py-1.5 text-[11px] font-semibold transition-all disabled:opacity-50 ${
            residentSettings?.autoUpdateCheckEnabled
              ? 'border border-emerald-300 bg-emerald-50 text-emerald-700'
              : 'border border-slate-200 bg-slate-100 text-slate-500'
          }`}
        >
          {residentSettings?.autoUpdateCheckEnabled ? '已开启' : '已关闭'}
        </button>
      </div>

      {(snapshot || !isReady) && (
        <div className={`mb-3 rounded-lg border p-3 text-[12px] ${updateStatusTone(snapshot)}`}>
          {!isReady && (
            <div className="flex items-center gap-2">
              <RefreshCw size={14} className="animate-spin" />
              <span>正在初始化更新服务...</span>
            </div>
          )}

          {snapshot?.state === 'checking' && (
            <div className="flex items-center gap-2">
              <RefreshCw size={14} className="animate-spin" />
              <span>正在检查更新...</span>
            </div>
          )}

          {snapshot?.state === 'available' && (
            <div>
              <div className="flex items-center gap-2 font-semibold">
                <AlertCircle size={14} />
                <span>发现新版本: v{snapshot.availableVersion || '新版本'}</span>
              </div>
              {snapshot.message && (
                <div className="mt-1 text-[11px] opacity-80">{snapshot.message}</div>
              )}
              {snapshot.releaseNotes && (
                <div className="mt-2 whitespace-pre-line rounded border border-sky-200/70 bg-white/80 px-2.5 py-2 text-[11px] leading-relaxed text-slate-700">
                  {snapshot.releaseNotes}
                </div>
              )}
            </div>
          )}

          {snapshot?.state === 'up-to-date' && (
            <div className="flex items-center gap-2">
              <Check size={14} />
              <span>已是最新版本</span>
            </div>
          )}

          {snapshot?.state === 'downloading' && (
            <div>
              <div className="flex items-center gap-2">
                <Download size={14} className="animate-bounce" />
                <span>
                  {snapshot.message || `正在下载更新... ${snapshot.percent?.toFixed(1) ?? '0.0'}%`}
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full bg-sky-500 transition-all duration-300"
                  style={{ width: `${snapshot.percent || 0}%` }}
                />
              </div>
            </div>
          )}

          {snapshot?.state === 'ready-to-install' && (
            <div>
              <div className="flex items-center gap-2 font-semibold">
                <Check size={14} />
                <span>更新 v{snapshot.availableVersion || ''} 已完成校验，准备安装</span>
              </div>
              {snapshot.releaseNotes && (
                <div className="mt-2 whitespace-pre-line rounded border border-emerald-200/70 bg-white/80 px-2.5 py-2 text-[11px] leading-relaxed text-slate-700">
                  {snapshot.releaseNotes}
                </div>
              )}
            </div>
          )}

          {snapshot?.state === 'installing' && (
            <div className="flex items-center gap-2 font-semibold">
              <RefreshCw size={14} className="animate-spin" />
              <span>{snapshot.message || '正在准备安装更新...'}</span>
            </div>
          )}

          {snapshot?.state === 'ready-to-restart' && (
            <div className="flex items-center gap-2 font-semibold">
              <Check size={14} />
              <span>{snapshot.message || '更新已安装，重启后生效'}</span>
            </div>
          )}

          {snapshot?.state === 'error' && (
            <div>
              <div className="flex items-center gap-2 font-semibold">
                <AlertCircle size={14} />
                <span>
                  {snapshot.availableVersion
                    ? `更新 v${snapshot.availableVersion} 操作失败`
                    : '更新失败'}
                </span>
              </div>
              <div className="mt-1 text-[11px] opacity-80">{snapshot.message}</div>
            </div>
          )}

          {snapshot?.state === 'unsupported' && (
            <div className="flex items-center gap-2">
              <AlertCircle size={14} />
              <span>{snapshot.message}</span>
            </div>
          )}

          {snapshot?.state === 'idle' && (
            <div className="flex items-center gap-2">
              <RefreshCw size={14} />
              <span>更新系统已就绪，可手动检查更新。</span>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {showDownloadButton && (
          <button
            type="button"
            onClick={() => void onDownloadUpdate()}
            disabled={isDownloading}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-sky-600 px-4 py-2.5 text-[12px] font-semibold text-white transition-all hover:bg-sky-500 disabled:opacity-50"
          >
            <Download size={14} />
            {snapshot?.state === 'error' ? '重试下载' : '下载更新'}
          </button>
        )}

        {snapshot?.state === 'downloading' && (
          <button
            type="button"
            onClick={() => void onCancelDownload()}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-[12px] font-semibold text-slate-700 transition-all hover:bg-rose-50 hover:text-rose-700"
          >
            <X size={14} />
            取消下载
          </button>
        )}

        {showInstallButton && (
          <button
            type="button"
            onClick={() => void onInstallUpdate()}
            disabled={isInstalling}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-[12px] font-semibold text-white transition-all hover:bg-emerald-500 disabled:opacity-50"
          >
            <Check size={14} />
            {snapshot?.state === 'error' ? '重试安装并重启' : '安装并重启'}
          </button>
        )}

        {showCheckButton && (
          <button
            type="button"
            onClick={() => void onCheckForUpdates()}
            disabled={isChecking}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-[12px] font-semibold text-slate-700 shadow-xs transition-all hover:bg-slate-100 disabled:opacity-50"
          >
            <RefreshCw size={14} className={isChecking ? 'animate-spin' : ''} />
            {isChecking ? '检查中...' : showDownloadButton || snapshot?.state === 'error' ? '重新检查' : '检查更新'}
          </button>
        )}
      </div>
    </div>
  );
};
