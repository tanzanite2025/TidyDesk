import React from 'react';
import { Bell, Calendar, RotateCcw, Search, Tag, User, X } from 'lucide-react';
import { TODO_PRIORITY_OPTIONS } from './priority';
import {
  EMPTY_TODO_FILTER,
  hasActiveTodoFilter,
  type TodoFilterCriteria
} from './tagsAndFilter';

interface TodoFilterBarProps {
  criteria: TodoFilterCriteria;
  availableTags: string[];
  totalCount: number;
  matchedCount: number;
  unreadTotal: number;
  currentUserId?: string | null;
  compact?: boolean;
  onChange: (next: TodoFilterCriteria) => void;
}

/**
 * Compact cross-platform filter toolbar shared by Desktop Kanban and Mobile Todo views.
 */
export const TodoFilterBar: React.FC<TodoFilterBarProps> = ({
  criteria,
  availableTags,
  totalCount,
  matchedCount,
  unreadTotal,
  currentUserId,
  compact = false,
  onChange
}) => {
  const activeFilter = hasActiveTodoFilter(criteria);

  return (
    <div
      className={
        compact
          ? 'border-b border-slate-200 bg-slate-50/90 px-4 py-2'
          : 'border-b border-slate-200/80 bg-slate-50/80'
      }
    >
      <div
        className={
          compact
            ? 'flex flex-col gap-2'
            : 'mx-auto flex w-full max-w-[1680px] flex-wrap items-center gap-2 px-5 py-2'
        }
      >
        <div className="relative min-w-[170px] flex-1">
          <Search
            size={13}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            value={criteria.query}
            onChange={event => onChange({ ...criteria, query: event.target.value })}
            placeholder="搜索待办标题、正文或标签..."
            className="h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-7 text-[11px] font-medium text-slate-800 outline-none placeholder:text-slate-400 focus:border-sky-400"
          />
          {criteria.query && (
            <button
              type="button"
              onClick={() => onChange({ ...criteria, query: '' })}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              title="清空搜索词"
            >
              <X size={12} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onChange({ ...criteria, priority: 'all' })}
            className={`rounded-full px-2.5 py-1 text-[10px] font-semibold transition-colors ${
              criteria.priority === 'all'
                ? 'bg-slate-800 text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            全部
          </button>
          {TODO_PRIORITY_OPTIONS.map(option => {
            const active = criteria.priority === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() =>
                  onChange({ ...criteria, priority: active ? 'all' : option.value })
                }
                className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold transition-colors ${
                  active
                    ? option.chipActiveClass
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${option.dotClass}`} />
                {option.label}
              </button>
            );
          })}

          {availableTags.length > 0 && (
            <div className="relative inline-flex items-center">
              <Tag
                size={11}
                className="pointer-events-none absolute left-2 text-slate-400"
              />
              <select
                value={criteria.tag}
                onChange={event => onChange({ ...criteria, tag: event.target.value })}
                className={`h-7 rounded-full border pl-6 pr-2.5 text-[10px] font-semibold outline-none transition-colors ${
                  criteria.tag !== 'all'
                    ? 'border-sky-300 bg-sky-50 text-sky-700'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                }`}
                title="按标签筛选"
              >
                <option value="all">全部标签 ({availableTags.length})</option>
                {availableTags.map(tag => (
                  <option key={tag} value={tag}>
                    #{tag}
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={() => onChange({ ...criteria, onlyUnread: !criteria.onlyUnread })}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold transition-colors ${
              criteria.onlyUnread
                ? 'border border-amber-300 bg-amber-100 text-amber-800'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
            }`}
            title="只看有未读评论或 @提及 的卡片"
          >
            <Bell size={10} />
            未读{unreadTotal > 0 ? ` (${unreadTotal})` : ''}
          </button>

          <button
            type="button"
            onClick={() =>
              onChange({ ...criteria, dueTodayOrOverdue: !criteria.dueTodayOrOverdue })
            }
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold transition-colors ${
              criteria.dueTodayOrOverdue
                ? 'border border-rose-300 bg-rose-100 text-rose-800'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
            }`}
            title="只看今天到期或已逾期的未完成待办"
          >
            <Calendar size={10} />
            今日/逾期
          </button>

          {currentUserId && (
            <button
              type="button"
              onClick={() =>
                onChange({ ...criteria, onlyAssignedToMe: !criteria.onlyAssignedToMe })
              }
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold transition-colors ${
                criteria.onlyAssignedToMe
                  ? 'border border-indigo-300 bg-indigo-100 text-indigo-800'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
              }`}
              title="只看指派给我的待办"
            >
              <User size={10} />
              指派给我
            </button>
          )}

          {activeFilter && (
            <>
              <span className="font-mono text-[10px] font-medium text-slate-500">
                {matchedCount}/{totalCount}
              </span>
              <button
                type="button"
                onClick={() => onChange(EMPTY_TODO_FILTER)}
                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                title="清空全部筛选条件"
              >
                <RotateCcw size={10} />
                重置
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
