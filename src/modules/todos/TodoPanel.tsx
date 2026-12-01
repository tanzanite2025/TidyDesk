import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, RefreshCw, X } from 'lucide-react';
import { TodoProvider, useTodos } from '../../context/TodoContext';
import { nativeClient } from '../../native/native-client';
import type { TodoColumn } from '../../types/todo';
import { clearCommentDraftCache } from './TodoCommentsSection';
import { TodoCardModal } from './TodoCardModal';
import { TodoCardTile } from './TodoCardTile';
import { TodoCommentNotificationBanner, TodoUnreadBell } from './TodoUnreadBell';

const TodoPanelInner: React.FC = () => {
  const {
    board,
    cards,
    cardsByColumn,
    counts,
    unreadSummary,
    latestCommentNotification,
    isLoading,
    error,
    refreshTodos,
    createCard,
    moveCard,
    markCardCommentsRead,
    markAllCommentsRead,
    consumePendingFocusCard,
    onFocusCardRequested,
    dismissCommentNotification,
    clearError
  } = useTodos();

  const [quickTitle, setQuickTitle] = useState('');
  const [isCreatingQuick, setIsCreatingQuick] = useState(false);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [createModalColumnId, setCreateModalColumnId] = useState<string | null>(null);
  const [draggingCardId, setDraggingCardId] = useState<string | null>(null);
  const [boardNotice, setBoardNotice] = useState<string | null>(null);
  const [pendingFocusCardId, setPendingFocusCardId] = useState<string | null>(null);

  const openCardSafely = useCallback(
    (cardId: string) => {
      const target = cards.find(card => card.id === cardId && !card.deletedAt && !card.archived);
      if (!target) {
        setBoardNotice('该待办卡片已被删除或归档，已自动清理失效提醒。');
        void markCardCommentsRead(cardId);
        return;
      }
      setBoardNotice(null);
      setCreateModalColumnId(null);
      setSelectedCardId(cardId);
    },
    [cards, markCardCommentsRead]
  );

  const selectedCardSummary = useMemo(() => {
    if (!selectedCardId || !board) return null;
    return (
      board.columns
        .flatMap(column => cardsByColumn[column.id] || [])
        .find(card => card.id === selectedCardId) || null
    );
  }, [board, cardsByColumn, selectedCardId]);

  useEffect(() => {
    if (!nativeClient.isAvailable()) return undefined;
    const unsubSession = nativeClient.accounts.onSessionChanged(() => {
      clearCommentDraftCache();
      setSelectedCardId(null);
      setCreateModalColumnId(null);
      setPendingFocusCardId(null);
    });
    const unsubFocus = onFocusCardRequested(cardId => {
      void consumePendingFocusCard();
      setPendingFocusCardId(cardId);
    });
    void consumePendingFocusCard().then(pendingCardId => {
      if (pendingCardId) {
        setPendingFocusCardId(pendingCardId);
      }
    });
    return () => {
      unsubSession?.();
      unsubFocus();
    };
  }, [consumePendingFocusCard, onFocusCardRequested]);

  useEffect(() => {
    if (!pendingFocusCardId || isLoading || !board) return;
    const targetId = pendingFocusCardId;
    setPendingFocusCardId(null);
    openCardSafely(targetId);
  }, [board, isLoading, openCardSafely, pendingFocusCardId]);

  const submitQuickCard = async (event: React.FormEvent) => {
    event.preventDefault();
    const title = quickTitle.trim();
    if (!title || isCreatingQuick) return;

    setIsCreatingQuick(true);
    try {
      const created = await createCard({ title, content: '', columnId: 'todo' });
      if (created) {
        setQuickTitle('');
      }
    } finally {
      setIsCreatingQuick(false);
    }
  };

  const dropOnColumn = (event: React.DragEvent, column: TodoColumn) => {
    event.preventDefault();
    const cardId = event.dataTransfer.getData('text/plain') || draggingCardId;
    setDraggingCardId(null);
    if (!cardId) return;
    const sourceCard = cards.find(card => card.id === cardId);
    if (sourceCard?.columnId === column.id) return;
    void moveCard({ id: cardId, columnId: column.id });
  };

  const preventExternalFileNavigation = (event: React.DragEvent) => {
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
    }
  };

  const columnAccent = (columnId: string) => {
    if (columnId === 'doing') {
      return {
        border: 'border-amber-200/80',
        dot: 'bg-amber-500',
        count: 'bg-amber-50 text-amber-700'
      };
    }
    if (columnId === 'done') {
      return {
        border: 'border-emerald-200/80',
        dot: 'bg-emerald-500',
        count: 'bg-emerald-50 text-emerald-700'
      };
    }
    return {
      border: 'border-sky-200/80',
      dot: 'bg-sky-500',
      count: 'bg-sky-50 text-sky-700'
    };
  };

  return (
    <div
      onDragOver={preventExternalFileNavigation}
      onDrop={preventExternalFileNavigation}
      className="relative flex h-screen w-full flex-col overflow-hidden bg-[#f4f6fb] text-slate-800"
    >
      {/* Top Window Header */}
      <div
        className="flex items-center justify-between border-b border-slate-200/90 bg-white px-5 py-3.5"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      >
        <div className="min-w-0">
          <div className="truncate text-[14px] font-black tracking-tight text-slate-900">{board?.title || '待办'}</div>
          <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400">
            {counts.open} open / {counts.done} done
          </div>
        </div>
        <div
          className="flex items-center gap-1"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          <TodoUnreadBell
            unreadSummary={unreadSummary}
            onOpenCard={openCardSafely}
            onMarkAllRead={() => void markAllCommentsRead()}
          />
          <button
            type="button"
            onClick={refreshTodos}
            title="刷新"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
          </button>
          <button
            type="button"
            onClick={() => nativeClient.isAvailable() && void nativeClient.toolWindows.closeTodo()}
            data-testid="todo-close"
            title="关闭"
            className="rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Quick Create Bar + Detailed Modal Create Button (bounded max width for 2K/4K) */}
      <div className="border-b border-slate-200/90 bg-white/80">
        <form
          onSubmit={submitQuickCard}
          className="mx-auto flex w-full max-w-[1680px] flex-wrap items-center gap-2 px-5 py-3"
        >
          <input
            value={quickTitle}
            onChange={event => setQuickTitle(event.target.value)}
            className="h-10 min-w-[200px] flex-1 rounded-lg border border-slate-200 bg-slate-50/70 px-3 text-[12px] font-medium text-slate-800 outline-none placeholder:text-slate-400 focus:border-sky-400 focus:bg-white"
            placeholder="快速添加一条待办（回车立即建立）..."
          />
          <button
            type="submit"
            disabled={isCreatingQuick || !quickTitle.trim()}
            className="grid h-10 w-10 place-items-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-sm hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 disabled:cursor-not-allowed disabled:opacity-40"
            title="快速添加"
          >
            {isCreatingQuick ? <Loader2 size={15} className="animate-spin" /> : <Plus size={16} />}
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedCardId(null);
              setCreateModalColumnId('todo');
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-500 px-3.5 text-[12px] font-bold text-white shadow-sm hover:bg-sky-600"
          >
            <Plus size={15} />
            新建任务
          </button>
        </form>
      </div>

      <TodoCommentNotificationBanner
        notification={latestCommentNotification}
        onOpenCard={openCardSafely}
        onDismiss={dismissCommentNotification}
      />

      {(boardNotice || error) && (
        <div className="mx-auto mt-3 flex w-full max-w-[1680px] items-center gap-2 px-5">
          <div className="flex flex-1 items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-[11px] text-rose-700">
            <span className="flex-1">{boardNotice || error}</span>
            <button
              type="button"
              onClick={() => {
                setBoardNotice(null);
                clearError();
              }}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* Responsive Kanban Board Container */}
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
        {!board ? (
          <div className="grid h-full place-items-center text-[12px] text-slate-400">
            {isLoading ? <Loader2 className="animate-spin text-sky-500" size={24} /> : '待办数据不可用'}
          </div>
        ) : (
          <div className="mx-auto grid min-h-full w-full max-w-[1680px] grid-cols-3 gap-3.5">
            {board.columns.map(column => {
              const columnCards = cardsByColumn[column.id] || [];
              const accent = columnAccent(column.id);
              return (
                <section
                  key={column.id}
                  onDragOver={event => event.preventDefault()}
                  onDrop={event => dropOnColumn(event, column)}
                  className={`flex min-w-0 flex-col rounded-xl border ${accent.border} bg-white/80 shadow-sm`}
                >
                  <div className="flex items-center justify-between border-b border-slate-100 px-3.5 py-2.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${accent.dot}`} />
                      <div className="truncate text-[12px] font-bold text-slate-800">{column.title}</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold ${accent.count}`}>
                        {columnCards.length}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCardId(null);
                          setCreateModalColumnId(column.id);
                        }}
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        title={`在「${column.title}」中新建任务`}
                      >
                        <Plus size={13} />
                      </button>
                    </div>
                  </div>
                  <div className="flex-1 space-y-2.5 p-2.5">
                    {columnCards.map(card => (
                      <TodoCardTile
                        key={card.id}
                        card={card}
                        isSelected={card.id === selectedCardId}
                        onSelect={() => {
                          setCreateModalColumnId(null);
                          setSelectedCardId(card.id);
                        }}
                        onDragStart={event => {
                          event.dataTransfer.setData('text/plain', card.id);
                          event.dataTransfer.effectAllowed = 'move';
                          setDraggingCardId(card.id);
                        }}
                      />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>

      {/* Unified Create / Detail Centered Modal */}
      {(createModalColumnId !== null || selectedCardSummary !== null) && (
        <TodoCardModal
          mode={selectedCardSummary ? 'detail' : 'create'}
          defaultColumnId={createModalColumnId || 'todo'}
          selectedCardSummary={selectedCardSummary}
          onSwitchToDetail={cardId => {
            setCreateModalColumnId(null);
            setSelectedCardId(cardId);
          }}
          onClose={() => {
            setCreateModalColumnId(null);
            setSelectedCardId(null);
          }}
        />
      )}
    </div>
  );
};

export const TodoPanelApp: React.FC = () => (
  <TodoProvider client={nativeClient}>
    <TodoPanelInner />
  </TodoProvider>
);
