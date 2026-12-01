import React from 'react';
import type { UpdateMetadata } from '../../types/update';

interface AppInfoCardProps {
  metadata: UpdateMetadata | null;
}

export const AppInfoCard: React.FC<AppInfoCardProps> = ({ metadata }) => (
  <div className="mb-6">
    <h3 className="mb-3 text-[13px] font-semibold text-slate-700">应用信息</h3>
    <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex justify-between text-[12px]">
        <span className="text-slate-500">应用名称</span>
        <span className="font-medium text-slate-900">{metadata?.name || 'TidyDesk'}</span>
      </div>
      <div className="flex justify-between text-[12px]">
        <span className="text-slate-500">当前版本</span>
        <span className="font-medium text-slate-900">v{metadata?.version || '加载中...'}</span>
      </div>
      <div className="flex justify-between text-[12px]">
        <span className="text-slate-500">运行模式</span>
        <span className="font-medium text-slate-900">{metadata?.isPackaged ? '生产模式' : '开发模式'}</span>
      </div>
      <div className="flex justify-between text-[12px]">
        <span className="text-slate-500">运行壳</span>
        <span className="font-medium uppercase text-slate-900">{metadata?.runtime || '加载中...'}</span>
      </div>
    </div>
  </div>
);
