import React from 'react';
import { nativeClient } from '../../native/native-client';
import type { ResidentSettings, ResidentSettingsUpdate } from '../../types/tidydesk-api';

interface ResidentSettingsCardProps {
  residentSettings: ResidentSettings | null;
  residentError: string;
  isSavingResident: boolean;
  onUpdateResident: (payload: ResidentSettingsUpdate) => void;
}

export const ResidentSettingsCard: React.FC<ResidentSettingsCardProps> = ({
  residentSettings,
  residentError,
  isSavingResident,
  onUpdateResident
}) => (
  <div className="mb-6">
    <h3 className="mb-3 text-[13px] font-semibold text-slate-700">驻留和启动</h3>
    <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="text-[12px] font-semibold text-slate-900">开机自动启动</div>
          <div className="mt-0.5 text-[11px] text-slate-500">登录 Windows 后自动启动 TidyDesk</div>
        </div>
        <button
          type="button"
          disabled={!residentSettings || isSavingResident}
          onClick={() => onUpdateResident({ autostartEnabled: !residentSettings?.autostartEnabled })}
          className={`min-w-16 rounded-full px-3 py-1.5 text-[11px] font-semibold transition-all disabled:opacity-50 ${
            residentSettings?.autostartEnabled
              ? 'border border-emerald-300 bg-emerald-50 text-emerald-700'
              : 'border border-slate-200 bg-slate-100 text-slate-500'
          }`}
        >
          {residentSettings?.autostartEnabled ? '已开启' : '已关闭'}
        </button>
      </div>

      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="text-[12px] font-semibold text-slate-900">启动后隐藏到托盘</div>
          <div className="mt-0.5 text-[11px] text-slate-500">启动时不显示桌面把手，适合开机静默驻留</div>
        </div>
        <button
          type="button"
          disabled={!residentSettings || isSavingResident}
          onClick={() => onUpdateResident({ launchMinimized: !residentSettings?.launchMinimized })}
          className={`min-w-16 rounded-full px-3 py-1.5 text-[11px] font-semibold transition-all disabled:opacity-50 ${
            residentSettings?.launchMinimized
              ? 'border border-emerald-300 bg-emerald-50 text-emerald-700'
              : 'border border-slate-200 bg-slate-100 text-slate-500'
          }`}
        >
          {residentSettings?.launchMinimized ? '已开启' : '已关闭'}
        </button>
      </div>

      <div className="flex gap-2 pt-1">
        <button
          type="button"
          onClick={() => nativeClient.resident.showHandle()}
          className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
        >
          显示把手
        </button>
        <button
          type="button"
          onClick={() => nativeClient.resident.hideHandle()}
          className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
        >
          隐藏到托盘
        </button>
      </div>

      {residentError && (
        <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
          {residentError}
        </div>
      )}
    </div>
  </div>
);
