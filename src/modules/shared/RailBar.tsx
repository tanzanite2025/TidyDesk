import React, { useEffect, useState } from 'react';
import { AlertTriangle, ListTodo, LoaderCircle, PencilLine, Scissors, Settings } from 'lucide-react';
import { nativeClient } from '../../native/native-client';
import type { TodoCounts, TodoUnreadCommentSummary } from '../../types/todo';
import type { RailModule, WindowAction } from '../../types/tidydesk-api';
import type { UpdateSnapshot } from '../../types/update';

function formatBadge(count: number) {
  if (count <= 0) return '';
  return count > 99 ? '99+' : String(count);
}

const EMPTY_UNREAD: TodoUnreadCommentSummary = {
  unreadTotal: 0,
  mentionTotal: 0,
  items: []
};

function isUpdateHighlight(snapshot: UpdateSnapshot | null): boolean {
  return (
    snapshot?.state === 'available' ||
    snapshot?.state === 'ready-to-install' ||
    snapshot?.state === 'ready-to-restart'
  );
}

/**
 * Compact 114x140 inner launcher dock inside a 142x168 transparent shadow-padded always-on-top window.
 */
export const RailBar: React.FC = () => {
  const [activeModule, setActiveModule] = useState<RailModule>(null);
  const [todoCounts, setTodoCounts] = useState<TodoCounts>({ total: 0, open: 0, done: 0 });
  const [unreadSummary, setUnreadSummary] = useState<TodoUnreadCommentSummary>(EMPTY_UNREAD);
  const [hasPendingUpdate, setHasPendingUpdate] = useState(false);
  const [isStartingScreenshot, setIsStartingScreenshot] = useState(false);
  const [screenshotError, setScreenshotError] = useState<string | null>(null);

  useEffect(() => {
    if (!screenshotError) return;
    const timeoutId = window.setTimeout(() => setScreenshotError(null), 8000);
    return () => window.clearTimeout(timeoutId);
  }, [screenshotError]);

  useEffect(() => {
    let disposed = false;

    const syncCounts = () => {
      if (!nativeClient.isAvailable()) {
        setTodoCounts({ total: 0, open: 0, done: 0 });
        setUnreadSummary(EMPTY_UNREAD);
        setHasPendingUpdate(false);
        return;
      }
      nativeClient.todos
        .getCounts()
        .then(next => {
          if (!disposed) setTodoCounts(next);
        })
        .catch(err => {
          console.error('[TIDYDESK] Failed to load todo counts for handle badge:', err);
        });
      nativeClient.todos
        .getUnreadCommentSummary()
        .then(next => {
          if (!disposed) setUnreadSummary(next);
        })
        .catch(err => {
          console.error('[TIDYDESK] Failed to load comment unread summary for handle badge:', err);
        });
      nativeClient.updates
        .getState()
        .then(snap => {
          if (!disposed) setHasPendingUpdate(isUpdateHighlight(snap));
        })
        .catch(err => {
          console.warn('[TIDYDESK] Failed to load update state for handle badge:', err);
        });
    };

    syncCounts();

    const unsubscribeCounts = nativeClient.todos.onCountsUpdated(next => {
      if (!disposed) setTodoCounts(next);
    });
    const unsubscribeTodos = nativeClient.todos.onUpdated(state => {
      if (!disposed && state?.counts) setTodoCounts(state.counts);
    });
    const unsubscribeUnread = nativeClient.todos.onUnreadCommentsUpdated?.(summary => {
      if (!disposed) setUnreadSummary(summary || EMPTY_UNREAD);
    });
    const unsubscribeSession = nativeClient.accounts.onSessionChanged(() => {
      syncCounts();
    });
    const unsubscribeModule = nativeClient.windows.onModuleState(payload => {
      if (!disposed) setActiveModule(payload.activeModule || null);
    });
    const unsubscribeUpdates = nativeClient.updates.onChange(snap => {
      if (!disposed) setHasPendingUpdate(isUpdateHighlight(snap));
    });
    const handleVisibilityOrFocus = () => {
      if (!document.hidden) syncCounts();
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      disposed = true;
      unsubscribeCounts?.();
      unsubscribeTodos?.();
      unsubscribeUnread?.();
      unsubscribeSession?.();
      unsubscribeModule?.();
      unsubscribeUpdates?.();
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, []);

  const openModule = (action: WindowAction) => {
    if (action === 'start-screenshot') {
      if (isStartingScreenshot) return;
      setScreenshotError(null);
      setIsStartingScreenshot(true);
      void nativeClient.windows.startScreenshot()
        .catch(err => {
          const message = err instanceof Error ? err.message : String(err);
          console.error('[TIDYDESK] Failed to start screenshot from handle:', err);
          setScreenshotError(message);
        })
        .finally(() => setIsStartingScreenshot(false));
      return;
    }

    if (action === 'open-todos') {
      const leadUnreadCardId =
        activeModule !== 'todos' && unreadSummary.unreadTotal > 0
          ? unreadSummary.items[0]?.cardId
          : undefined;
      void nativeClient.toolWindows.openTodo(leadUnreadCardId);
      return;
    }

    nativeClient.windows.control(action);
  };

  const unreadCommentBadge = formatBadge(unreadSummary.unreadTotal);
  const hasUnreadMentions = unreadSummary.mentionTotal > 0;
  const todoTitle = unreadSummary.unreadTotal > 0
    ? hasUnreadMentions
      ? `待办 ${todoCounts.open} 个未完成 · ${unreadSummary.unreadTotal} 条新评论（${unreadSummary.mentionTotal} 条 @你，点击直达）`
      : `待办 ${todoCounts.open} 个未完成 · ${unreadSummary.unreadTotal} 条新评论（点击查看）`
    : `待办 ${todoCounts.open} 个未完成`;

  const items: Array<{
    id: Exclude<RailModule, null> | 'screenshot';
    title: string;
    action: WindowAction;
    icon: React.ReactNode;
    accentIdle: string;
    accentActive: string;
    badge?: string;
    commentBadge?: string;
    hasMention?: boolean;
    hasUpdateDot?: boolean;
  }> = [
    {
      id: 'todos',
      title: todoTitle,
      action: 'open-todos',
      icon: <ListTodo size={20} strokeWidth={2} />,
      accentIdle: 'border-sky-300/80 bg-sky-50/75 text-sky-600 hover:border-sky-400 hover:bg-sky-50 hover:text-sky-700',
      accentActive: 'border-sky-500 bg-sky-100 text-sky-700 ring-2 ring-sky-200/80',
      badge: formatBadge(todoCounts.open),
      commentBadge: unreadCommentBadge,
      hasMention: hasUnreadMentions
    },
    {
      id: 'capture',
      title: '快捷记录',
      action: 'open-capture',
      icon: <PencilLine size={20} strokeWidth={2} />,
      accentIdle: 'border-amber-300/80 bg-amber-50/75 text-amber-600 hover:border-amber-400 hover:bg-amber-50 hover:text-amber-700',
      accentActive: 'border-amber-500 bg-amber-100 text-amber-700 ring-2 ring-amber-200/80'
    },
    {
      id: 'screenshot',
      title: '截图贴纸',
      action: 'start-screenshot',
      icon: <Scissors size={20} strokeWidth={2} />,
      accentIdle: 'border-emerald-300/80 bg-emerald-50/75 text-emerald-600 hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-700',
      accentActive: 'border-emerald-500 bg-emerald-100 text-emerald-700 ring-2 ring-emerald-200/80'
    },
    {
      id: 'settings',
      title: hasPendingUpdate ? '系统设置（有新版本可用）' : '系统设置',
      action: 'open-settings',
      icon: <Settings size={19} strokeWidth={2} />,
      accentIdle: 'border-violet-300/80 bg-violet-50/75 text-violet-600 hover:border-violet-400 hover:bg-violet-50 hover:text-violet-700',
      accentActive: 'border-violet-500 bg-violet-100 text-violet-700 ring-2 ring-violet-200/80',
      hasUpdateDot: hasPendingUpdate
    }
  ];

  return (
    <div className="h-screen w-full select-none bg-transparent p-3.5">
      <div
        className="h-full w-full rounded-[20px] border border-slate-400/85 bg-slate-50/[0.97] text-slate-800 shadow-[0_6px_16px_-2px_rgba(15,23,42,0.24),0_2px_6px_-1px_rgba(15,23,42,0.16),0_0_0_1px_rgba(15,23,42,0.12)] ring-1 ring-inset ring-white/95"
      >
        <div
          className="relative flex h-full w-full flex-col overflow-hidden rounded-[19px]"
          style={{
            WebkitAppRegion: 'drag',
            WebkitMaskImage: '-webkit-radial-gradient(white, white)'
          } as React.CSSProperties}
        >
          <div
            title="按住拖动悬浮把手位置"
            data-testid="handle-drag-bar"
            className="flex h-[26px] w-full shrink-0 items-center justify-center border-b border-slate-300/80 bg-slate-200/90"
          >
            <span className="h-1 w-8 rounded-full bg-slate-400/90" />
          </div>

          <div
            className="grid flex-1 grid-cols-2 gap-2 p-2"
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          >
            {items.map(item => {
              const isActive = activeModule === item.id;
              const isScreenshotError = item.id === 'screenshot' && Boolean(screenshotError);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => openModule(item.action)}
                  data-testid={`rail-${item.id}`}
                  className={`relative grid h-11 w-11 shrink-0 place-items-center rounded-xl border transition-all duration-150 active:scale-[0.95] ${
                    isScreenshotError
                      ? 'border-rose-500 bg-rose-100 text-rose-700 ring-2 ring-rose-200/80'
                      : isActive ? item.accentActive : item.accentIdle
                  }`}
                  title={isScreenshotError ? `截图启动失败：${screenshotError}` : item.title}
                  disabled={item.id === 'screenshot' && isStartingScreenshot}
                >
                  {item.id === 'screenshot' && isStartingScreenshot
                    ? <LoaderCircle className="animate-spin" size={20} strokeWidth={2} />
                    : isScreenshotError
                      ? <AlertTriangle size={20} strokeWidth={2} />
                      : item.icon}
                  {item.badge && (
                    <span className="pointer-events-none absolute -right-1 -top-1 grid min-h-4 min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[9px] font-black leading-4 text-white shadow-sm ring-2 ring-white">
                      {item.badge}
                    </span>
                  )}
                  {item.hasUpdateDot && (
                    <span
                      aria-label="有新版本"
                      className="pointer-events-none absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-white"
                    />
                  )}
                  {item.commentBadge && (
                    <span
                      role="button"
                      tabIndex={-1}
                      onClick={event => {
                        event.stopPropagation();
                        const targetCardId = unreadSummary.items[0]?.cardId;
                        if (targetCardId) {
                          void nativeClient.toolWindows.openTodo(targetCardId);
                        }
                      }}
                      className={`absolute -bottom-1 -left-1 grid min-h-4 min-w-4 place-items-center rounded-full px-1 text-[9px] font-black leading-4 shadow-sm ring-2 ring-white ${
                        item.hasMention
                          ? 'animate-pulse bg-amber-400 text-slate-950'
                          : 'bg-sky-500 text-white'
                      }`}
                    >
                      {item.hasMention ? '@' : item.commentBadge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {screenshotError && (
            <div
              role="alert"
              aria-live="assertive"
              className="pointer-events-none absolute bottom-4 left-4 right-4 z-20 rounded-lg border border-rose-300 bg-white/95 px-2 py-1.5 text-[9px] leading-3 text-rose-800 shadow-lg"
            >
              <div className="mb-0.5 flex items-center gap-1 font-bold">
                <AlertTriangle size={10} />
                <span>截图启动失败</span>
              </div>
              <p className="max-h-9 overflow-hidden break-words">{screenshotError}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
