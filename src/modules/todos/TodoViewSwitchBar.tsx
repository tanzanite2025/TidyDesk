import React from 'react';
import { Calendar, Columns3, Crosshair, GanttChart } from 'lucide-react';
import type { TodoBoardViewMode, TodoGanttScale } from './boardViewPreference';

interface TodoViewSwitchBarProps {
  viewMode: TodoBoardViewMode;
  ganttScale: TodoGanttScale;
  showUnscheduledInGantt: boolean;
  scheduledCount: number;
  unscheduledCount: number;
  overdueCount: number;
  onChangeViewMode: (mode: TodoBoardViewMode) => void;
  onChangeGanttScale: (scale: TodoGanttScale) => void;
  onToggleUnscheduledInGantt: () => void;
  onJumpToToday: () => void;
}

const GANTT_SCALE_LABELS: Array<{ value: TodoGanttScale; label: string }> = [
  { value: 'day', label: '日' },
  { value: 'week', label: '周' },
  { value: 'month', label: '月' }
];

/**
 * Compact view switcher directly below TodoFilterBar.
 * Left: Kanban vs Gantt view tabs; Right: view-specific summary or Gantt controls.
 */
export const TodoViewSwitchBar: React.FC<TodoViewSwitchBarProps> = ({
  viewMode,
  ganttScale,
  showUnscheduledInGantt,
  scheduledCount,
  unscheduledCount,
  overdueCount,
  onChangeViewMode,
  onChangeGanttScale,
  onToggleUnscheduledInGantt,
  onJumpToToday
}) => {
  return (
    <div className="border-b border-slate-200/80 bg-white/90">
      <div className="mx-auto flex w-full max-w-[1680px] flex-wrap items-center justify-between gap-2 px-5 py-1.5">
        <div className="inline-flex items-center rounded-lg border border-slate-200/90 bg-slate-100/80 p-0.5">
          <button
            type="button"
            onClick={() => onChangeViewMode('kanban')}
            data-testid="todo-view-kanban"
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-bold transition-all ${
              viewMode === 'kanban'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <Columns3 size={12} />
            看板视图
          </button>
          <button
            type="button"
            onClick={() => onChangeViewMode('gantt')}
            data-testid="todo-view-gantt"
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-bold transition-all ${
              viewMode === 'gantt'
                ? 'bg-white text-sky-700 shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <GanttChart size={12} />
            甘特图
          </button>
        </div>

        {viewMode === 'kanban' ? (
          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
            <button
              type="button"
              onClick={() => onChangeViewMode('gantt')}
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-slate-600 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
              title="切换至甘特图查看已排期时间轴"
            >
              <Calendar size={10} />
              已排期 {scheduledCount}
            </button>
            {overdueCount > 0 && (
              <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-rose-700">
                逾期 {overdueCount}
              </span>
            )}
            {unscheduledCount > 0 && (
              <span className="rounded-full border border-slate-200/80 bg-white px-2 py-0.5 text-slate-400">
                未排期 {unscheduledCount}
              </span>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onJumpToToday}
              data-testid="gantt-jump-today"
              className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[10px] font-bold text-sky-700 transition-colors hover:bg-sky-100"
              title="将时间轴自动定位到今天"
            >
              <Crosshair size={11} />
              今天
            </button>

            <div className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 p-0.5">
              {GANTT_SCALE_LABELS.map(option => {
                const active = ganttScale === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => onChangeGanttScale(option.value)}
                    data-testid={`gantt-scale-${option.value}`}
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold transition-colors ${
                      active
                        ? 'bg-slate-800 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onToggleUnscheduledInGantt}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-semibold transition-colors ${
                showUnscheduledInGantt
                  ? 'border-slate-300 bg-slate-100 text-slate-800'
                  : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
              }`}
              title="展开或收起未设置开始/截止日期的卡片清单"
            >
              未排期 ({unscheduledCount})
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
