import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Archive, Loader2, RotateCcw, Search, Trash2, X } from 'lucide-react';
import type { ArchivedTodoCardsPage, TodoCard, TodoColumn } from '../../types/todo';
import { queryArchivedCardsPage } from './archiveAndWorkspace';
import { getTodoPriorityMeta } from './priority';
import { getTodoTagBadgeClass } from './tagsAndFilter';

const ARCHIVE_PAGE_SIZE = 20;

interface TodoArchiveDrawerProps {
  archivedCards: TodoCard[];
  columns: TodoColumn[];
  onQueryPage?: (params: {
    query?: string;
    offset?: number;
    limit?: number;
  }) => Promise<ArchivedTodoCardsPage>;
  onRestore: (cardId: string) => Promise<void>;
  onDelete: (cardId: string) => Promise<void>;
  onClose: () => void;
}

/**
 * Shared light-mode modal drawer for searching, paginating, restoring, or deleting archived Todo cards.
 */
export const TodoArchiveDrawer: React.FC<TodoArchiveDrawerProps> = ({
  archivedCards,
  columns,
  onQueryPage,
  onRestore,
  onDelete,
  onClose
}) => {
  const [query, setQuery] = useState('');
  const [busyCardId, setBusyCardId] = useState<string | null>(null);
  const [pagedItems, setPagedItems] = useState<TodoCard[] | null>(null);
  const [pagedTotal, setPagedTotal] = useState<number>(archivedCards.length);
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingPage, setIsLoadingPage] = useState(false);

  const columnTitleMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const col of columns) {
      map[col.id] = col.title;
    }
    return map;
  }, [columns]);

  const loadPage = useCallback(
    async (offset: number, append: boolean) => {
      if (!onQueryPage) return;
      setIsLoadingPage(true);
      try {
        const res = await onQueryPage({
          query: query.trim() || undefined,
          offset,
          limit: ARCHIVE_PAGE_SIZE
        });
        setPagedItems(prev => (append && prev ? [...prev, ...res.items] : res.items));
        setPagedTotal(res.total);
        setHasMore(res.hasMore);
      } finally {
        setIsLoadingPage(false);
      }
    },
    [onQueryPage, query]
  );

  useEffect(() => {
    if (!onQueryPage) return;
    let active = true;
    const timer = window.setTimeout(() => {
      if (!active) return;
      void loadPage(0, false);
    }, 120);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [onQueryPage, loadPage, archivedCards]);

  const fallbackPage = useMemo(
    () => queryArchivedCardsPage(archivedCards, { query, offset: 0, limit: 200 }),
    [archivedCards, query]
  );

  const visibleCards = onQueryPage && pagedItems !== null ? pagedItems : fallbackPage.items;
  const totalCount = onQueryPage && pagedItems !== null ? pagedTotal : fallbackPage.total;

  const handleAction = async (cardId: string, fn: () => Promise<void>) => {
    setBusyCardId(cardId);
    try {
      await fn();
    } finally {
      setBusyCardId(prev => (prev === cardId ? null : prev));
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[82dvh] w-full max-w-[600px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-[#f4f6fb] text-slate-800 shadow-2xl"
        onClick={event => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3.5">
          <div className="flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-600">
              <Archive size={15} />
            </span>
            <div>
              <h3 className="text-[14px] font-black text-slate-900">
                已归档待办（{query.trim() ? `${totalCount}/${archivedCards.length}` : archivedCards.length}）
              </h3>
              <p className="text-[10px] text-slate-500">
                归档后的任务会从主看板隐藏，随时可恢复或彻底删除
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            title="关闭归档视图"
          >
            <X size={15} />
          </button>
        </div>

        <div className="border-b border-slate-200 bg-white/80 px-4 py-2.5">
          <div className="relative">
            <Search
              size={13}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="搜索已归档任务标题、正文或标签..."
              className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-7 text-[11px] text-slate-800 outline-none placeholder:text-slate-400 focus:border-sky-400 focus:bg-white"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
          {visibleCards.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white/75 px-4 py-10 text-center text-[12px] text-slate-500">
              {isLoadingPage
                ? '正在检索归档记录...'
                : archivedCards.length === 0
                  ? '暂无已归档待办。在「已完成」列点击归档按钮即可保持看板整洁。'
                  : '未找到匹配的已归档任务'}
            </div>
          ) : (
            <>
              {visibleCards.map(card => {
                const priorityMeta = getTodoPriorityMeta(card.priority);
                const isBusy = busyCardId === card.id;
                return (
                  <div
                    key={card.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[12px] font-bold text-slate-900">{card.title}</span>
                        <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[9px] font-semibold text-slate-500">
                          {columnTitleMap[card.columnId] || card.columnId}
                        </span>
                        {priorityMeta.showTileBadge && (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-bold ${priorityMeta.badgeClass}`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${priorityMeta.dotClass}`} />
                            {priorityMeta.label}
                          </span>
                        )}
                      </div>
                      {card.summaryText && (
                        <p className="mt-1 line-clamp-2 text-[10px] leading-4 text-slate-500">
                          {card.summaryText}
                        </p>
                      )}
                      {(card.tags || []).length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {card.tags.slice(0, 4).map(tag => (
                            <span
                              key={tag}
                              className={`rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${getTodoTagBadgeClass(tag)}`}
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleAction(card.id, () => onRestore(card.id))}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[10px] font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-45"
                      >
                        <RotateCcw size={11} />
                        恢复
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          if (!confirm(`确认彻底删除归档任务「${card.title}」？此操作不可撤销。`)) {
                            return;
                          }
                          void handleAction(card.id, () => onDelete(card.id));
                        }}
                        className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100 disabled:opacity-45"
                        title="彻底删除"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}

              {onQueryPage && hasMore && (
                <div className="pt-2 text-center">
                  <button
                    type="button"
                    disabled={isLoadingPage}
                    onClick={() => void loadPage(visibleCards.length, true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 disabled:opacity-50"
                  >
                    {isLoadingPage && <Loader2 size={12} className="animate-spin" />}
                    <span>
                      加载更多（剩余 {Math.max(0, totalCount - visibleCards.length)} 条）
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
