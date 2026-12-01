import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Globe, Loader2, Lock, Settings, Users } from 'lucide-react';
import { nativeClient } from '../../native/native-client';
import type { AccountSessionSnapshot, RemoteWorkspaceInfo } from '../../types/todo';
import { formatWorkspaceLabel } from './archiveAndWorkspace';

/**
 * Compact workspace & account mode switcher pill for the Desktop Todo window header.
 */
export const TodoWorkspaceSwitchPill: React.FC = () => {
  const [session, setSession] = useState<AccountSessionSnapshot | null>(null);
  const [workspaces, setWorkspaces] = useState<RemoteWorkspaceInfo[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [isSwitching, setIsSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const loadSessionAndWorkspaces = useCallback(async (fetchList: boolean) => {
    if (!nativeClient.isAvailable()) return;
    try {
      const nextSession = await nativeClient.accounts.getSession();
      setSession(nextSession);
      if (
        fetchList &&
        nextSession.authMode === 'account' &&
        nativeClient.accounts.listWorkspaces
      ) {
        setIsLoadingList(true);
        try {
          const list = await nativeClient.accounts.listWorkspaces();
          setWorkspaces(list);
          setError(null);
        } finally {
          setIsLoadingList(false);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void loadSessionAndWorkspaces(false);
    if (!nativeClient.isAvailable()) return undefined;
    return nativeClient.accounts.onSessionChanged(nextSession => {
      setSession(nextSession);
      setIsOpen(false);
      setError(null);
    });
  }, [loadSessionAndWorkspaces]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onOutsideClick = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutsideClick);
    return () => window.removeEventListener('mousedown', onOutsideClick);
  }, [isOpen]);

  const isAccount = session?.authMode === 'account';
  const label = formatWorkspaceLabel(session, workspaces);

  const handleToggle = () => {
    const nextOpen = !isOpen;
    setIsOpen(nextOpen);
    setError(null);
    if (nextOpen) {
      void loadSessionAndWorkspaces(true);
    }
  };

  const handleSelectWorkspace = async (workspaceId: string) => {
    if (!session?.activeUserId || !nativeClient.isAvailable()) return;
    if (session.workspaceId === workspaceId) {
      setIsOpen(false);
      return;
    }
    setIsSwitching(true);
    setError(null);
    try {
      await nativeClient.accounts.switchSession({
        userId: session.activeUserId,
        serverEndpoint: session.serverEndpoint || undefined,
        workspaceId
      });
      setIsOpen(false);
    } catch (err) {
      setError(`切换工作区失败: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsSwitching(false);
    }
  };

  const openSettings = () => {
    setIsOpen(false);
    if (nativeClient.isAvailable()) {
      void nativeClient.resident.openSettings();
    }
  };

  return (
    <div
      ref={containerRef}
      className="relative"
      style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
    >
      <button
        type="button"
        onClick={handleToggle}
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
          isAccount
            ? 'border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100'
            : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
        }`}
        title={isAccount ? '点击切换云端工作区' : '当前为纯本地待办空间'}
      >
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            isAccount ? 'bg-emerald-500' : 'bg-amber-500'
          }`}
        />
        <span className="max-w-[140px] truncate">{label}</span>
        <ChevronDown size={11} className={isOpen ? 'rotate-180 transition-transform' : 'transition-transform'} />
      </button>

      {isOpen && (
        <div className="absolute left-0 top-full z-30 mt-1.5 w-64 rounded-xl border border-slate-200 bg-white p-2 text-[11px] text-slate-700 shadow-xl">
          {isAccount ? (
            <>
              <div className="flex items-center justify-between px-2 py-1 text-[10px] font-semibold text-slate-400">
                <span>切换工作区 ({session?.displayName || session?.activeUserId})</span>
                {isLoadingList && <Loader2 size={11} className="animate-spin text-sky-500" />}
              </div>

              {error && (
                <div className="mx-1 my-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] text-rose-700">
                  {error}
                </div>
              )}

              <div className="max-h-52 space-y-0.5 overflow-y-auto py-1">
                {workspaces.length === 0 && !isLoadingList ? (
                  <div className="px-2 py-2 text-center text-[10px] text-slate-400">
                    暂无更多工作区
                  </div>
                ) : (
                  workspaces.map(ws => {
                    const active = ws.workspaceId === session?.workspaceId;
                    return (
                      <button
                        key={ws.workspaceId}
                        type="button"
                        disabled={isSwitching}
                        onClick={() => void handleSelectWorkspace(ws.workspaceId)}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                          active
                            ? 'bg-sky-50 font-semibold text-sky-700'
                            : 'hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          {ws.isPrivate ? (
                            <Lock size={11} className="shrink-0 text-slate-400" />
                          ) : ws.workspaceId === 'default' ? (
                            <Globe size={11} className="shrink-0 text-sky-500" />
                          ) : (
                            <Users size={11} className="shrink-0 text-indigo-500" />
                          )}
                          <span className="truncate">{ws.title || ws.workspaceId}</span>
                        </div>
                        {active && <Check size={12} className="shrink-0 text-sky-600" />}
                      </button>
                    );
                  })
                )}
              </div>
            </>
          ) : (
            <div className="space-y-2 p-1.5">
              <div className="text-[11px] leading-4 text-slate-600">
                当前使用<span className="font-bold text-slate-900">纯本地数据库</span>，登录云端账号后可随时切换共享工作区与多人实时协同。
              </div>
            </div>
          )}

          <div className="mt-1 border-t border-slate-100 pt-1">
            <button
              type="button"
              onClick={openSettings}
              className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <Settings size={11} />
              <span>{isAccount ? '管理工作区与邀请码' : '前往设置登录账号'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
