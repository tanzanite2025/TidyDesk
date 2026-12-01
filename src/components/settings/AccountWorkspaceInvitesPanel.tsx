import React, { useState } from 'react';
import { Check, Copy, Plus, ShieldOff, Ticket, Users } from 'lucide-react';
import type { RemoteWorkspaceInfo, WorkspaceInviteInfo } from '../../types/todo';

interface AccountWorkspacePanelProps {
  activeWorkspaceId: string;
  workspaces: RemoteWorkspaceInfo[];
  invites: WorkspaceInviteInfo[];
  busyAction: boolean;
  onSwitchWorkspace: (workspaceId: string) => void;
  onCreateWorkspace: (title: string) => Promise<void>;
  onJoinByInvite: (inviteCode: string) => Promise<void>;
  onCreateInvite: (role: 'admin' | 'member' | 'viewer', maxUses: number) => Promise<void>;
  onRevokeInvite: (inviteCode: string) => Promise<void>;
  onRefreshWorkspaces: () => Promise<void>;
}

/**
 * Workspace switcher, shared workspace creator, and invite code generator/join panel.
 */
export const AccountWorkspacePanel: React.FC<AccountWorkspacePanelProps> = ({
  activeWorkspaceId,
  workspaces,
  invites,
  busyAction,
  onSwitchWorkspace,
  onCreateWorkspace,
  onJoinByInvite,
  onCreateInvite,
  onRevokeInvite,
  onRefreshWorkspaces
}) => {
  const [newWsTitle, setNewWsTitle] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'member' | 'viewer'>('member');
  const [inviteMaxUses, setInviteMaxUses] = useState(5);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const activeWs = workspaces.find(w => w.workspaceId === activeWorkspaceId);
  const canManageInvites =
    activeWs &&
    !activeWs.isPrivate &&
    (activeWs.role === 'owner' || activeWs.role === 'admin');

  const copyInviteCode = (code: string) => {
    void navigator.clipboard.writeText(code).then(() => {
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode(prev => (prev === code ? null : prev)), 1800);
    });
  };

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-3 text-[11px]">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
          <Users size={12} className="text-sky-600" />
          我的工作区与邀请协同
        </span>
        <button
          type="button"
          disabled={busyAction}
          onClick={() => void onRefreshWorkspaces()}
          className="text-[10px] text-sky-600 hover:text-sky-700 disabled:opacity-50"
        >
          刷新列表
        </button>
      </div>

      {/* 工作区切换列表 */}
      <div className="flex flex-wrap gap-1.5">
        {workspaces.map(ws => {
          const isCurrent = ws.workspaceId === activeWorkspaceId;
          return (
            <button
              key={ws.workspaceId}
              type="button"
              disabled={busyAction || isCurrent}
              onClick={() => onSwitchWorkspace(ws.workspaceId)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10px] font-medium transition-colors ${
                isCurrent
                  ? 'border-sky-300 bg-sky-50 text-sky-800'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span>{ws.title}</span>
              <span className="rounded bg-slate-200/80 px-1 py-0.2 font-mono text-[9px] text-slate-600">
                {ws.isPrivate ? '私有' : ws.role}
              </span>
            </button>
          );
        })}
      </div>

      {/* 新建共享工作区 + 邀请码加入 */}
      <div className="grid grid-cols-2 gap-2">
        <div className="flex gap-1">
          <input
            value={newWsTitle}
            onChange={e => setNewWsTitle(e.target.value)}
            placeholder="新建共享工作区名称"
            className="min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-sky-400 focus:bg-white"
          />
          <button
            type="button"
            disabled={busyAction || !newWsTitle.trim()}
            onClick={() => {
              const title = newWsTitle.trim();
              if (!title) return;
              void onCreateWorkspace(title).then(() => setNewWsTitle(''));
            }}
            className="inline-flex shrink-0 items-center gap-1 rounded-md bg-sky-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-sky-500 disabled:opacity-40"
          >
            <Plus size={11} />
            新建
          </button>
        </div>

        <div className="flex gap-1">
          <input
            value={joinCode}
            onChange={e => setJoinCode(e.target.value)}
            placeholder="输入邀请码 td_inv_..."
            className="min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[10px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-emerald-400 focus:bg-white"
          />
          <button
            type="button"
            disabled={busyAction || !joinCode.trim()}
            onClick={() => {
              const code = joinCode.trim();
              if (!code) return;
              void onJoinByInvite(code).then(() => setJoinCode(''));
            }}
            className="inline-flex shrink-0 items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
          >
            <Ticket size={11} />
            加入
          </button>
        </div>
      </div>

      {/* 邀请码管理区（仅当前共享工作区 owner / admin 显示） */}
      {canManageInvites && (
        <div className="space-y-2 border-t border-slate-200 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] font-semibold text-slate-700">
              当前工作区邀请码（{activeWs?.title}）
            </span>
            <div className="flex items-center gap-1.5">
              <select
                value={inviteRole}
                onChange={e => setInviteRole(e.target.value as 'admin' | 'member' | 'viewer')}
                className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-800 outline-none"
              >
                <option value="member">成员（可读写）</option>
                <option value="viewer">访客（只读）</option>
                <option value="admin">管理员（可发邀请）</option>
              </select>
              <input
                type="number"
                min={1}
                max={100}
                value={inviteMaxUses}
                onChange={e => setInviteMaxUses(Math.max(1, Number(e.target.value) || 1))}
                title="可用次数"
                className="w-12 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-center text-[10px] text-slate-800 outline-none"
              />
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void onCreateInvite(inviteRole, inviteMaxUses)}
                className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
              >
                生成邀请码
              </button>
            </div>
          </div>

          {invites.length > 0 && (
            <div className="space-y-1">
              {invites.map(inv => {
                const revoked = Boolean(inv.revokedAt);
                const exhausted = inv.maxUses > 0 && inv.usedCount >= inv.maxUses;
                const inactive = revoked || exhausted;
                return (
                  <div
                    key={inv.inviteCode}
                    className={`flex items-center justify-between gap-2 rounded border border-slate-200 px-2 py-1 text-[10px] ${
                      inactive ? 'bg-slate-100 text-slate-400' : 'bg-slate-50 text-slate-800'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate font-mono">{inv.inviteCode}</span>
                      <span className="rounded bg-slate-200/80 px-1 text-[9px] text-slate-600">
                        {inv.role} · {inv.usedCount}/{inv.maxUses || '∞'}
                      </span>
                      {revoked && <span className="text-rose-600">已撤回</span>}
                      {!revoked && exhausted && <span className="text-amber-600">已用完</span>}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {!inactive && (
                        <>
                          <button
                            type="button"
                            onClick={() => copyInviteCode(inv.inviteCode)}
                            className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-sky-600 hover:bg-sky-50"
                          >
                            {copiedCode === inv.inviteCode ? <Check size={10} /> : <Copy size={10} />}
                            {copiedCode === inv.inviteCode ? '已复制' : '复制'}
                          </button>
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => void onRevokeInvite(inv.inviteCode)}
                            className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-rose-600 hover:bg-rose-50"
                          >
                            <ShieldOff size={10} />
                            撤回
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
