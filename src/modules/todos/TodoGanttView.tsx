import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronDown, ChevronRight, Plus } from 'lucide-react';
import type { TodoCard, TodoColumn } from '../../types/todo';
import type { TodoGanttScale } from './boardViewPreference';
import { localIsoDate } from './dueAndAssignee';
import {
  computeGanttTimelineWindow,
  partitionGanttItems,
  type GanttClassifiedItem
} from './ganttLayout';
import { getTodoPriorityMeta } from './priority';
import { GANTT_ROW_HEIGHT_PX, TodoGanttBarRow } from './TodoGanttBarRow';

const LEFT_PANE_WIDTH_PX = 276;

export interface TodoGanttViewHandle {
  jumpToToday: () => void;
}

interface TodoGanttViewProps {
  columns: TodoColumn[];
  filteredCardsByColumn: Record<string, TodoCard[]>;
  ganttScale: TodoGanttScale;
  showUnscheduledInGantt: boolean;
  selectedCardId: string | null;
  onSelectCard: (cardId: string) => void;
  onCreateCardInColumn: (columnId: string) => void;
  onCommitSchedule: (
    cardId: string,
    patch: { startDate?: string; dueDate?: string }
  ) => void;
  onScheduleRejected: (errorMessage: string) => void;
}

function columnGroupAccent(columnId: string) {
  if (columnId === 'doing') {
    return {
      dot: 'bg-amber-500',
      badge: 'bg-amber-50 text-amber-700'
    };
  }
  if (columnId === 'done') {
    return {
      dot: 'bg-emerald-500',
      badge: 'bg-emerald-50 text-emerald-700'
    };
  }
  return {
    dot: 'bg-sky-500',
    badge: 'bg-sky-50 text-sky-700'
  };
}

/**
 * Interactive single-scroll Gantt workspace with a sticky left task tree
 * and a sticky dual-tier calendar timeline header.
 */
export const TodoGanttView = React.forwardRef<TodoGanttViewHandle, TodoGanttViewProps>(
  (
    {
      columns,
      filteredCardsByColumn,
      ganttScale,
      showUnscheduledInGantt,
      selectedCardId,
      onSelectCard,
      onCreateCardInColumn,
      onCommitSchedule,
      onScheduleRejected
    },
    ref
  ) => {
    const scrollContainerRef = useRef<HTMLDivElement | null>(null);
    const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
    const [unscheduledExpanded, setUnscheduledExpanded] = useState(true);
    const [dropPreviewDayIso, setDropPreviewDayIso] = useState<string | null>(null);

    const todayIso = localIsoDate(0);

    const columnGroups = useMemo(() => {
      const groups: Array<{
        column: TodoColumn;
        scheduled: GanttClassifiedItem[];
        unscheduled: GanttClassifiedItem[];
      }> = [];
      const allScheduled: GanttClassifiedItem[] = [];
      const allUnscheduled: GanttClassifiedItem[] = [];

      for (const column of columns) {
        const cards = filteredCardsByColumn[column.id] || [];
        const { scheduled, unscheduled } = partitionGanttItems(cards, todayIso);
        groups.push({ column, scheduled, unscheduled });
        allScheduled.push(...scheduled);
        allUnscheduled.push(...unscheduled);
      }

      return { groups, allScheduled, allUnscheduled };
    }, [columns, filteredCardsByColumn, todayIso]);

    const timeline = useMemo(
      () => computeGanttTimelineWindow(columnGroups.allScheduled, ganttScale, todayIso),
      [columnGroups.allScheduled, ganttScale, todayIso]
    );

    const jumpToToday = useCallback(() => {
      const container = scrollContainerRef.current;
      if (!container) return;
      const rightViewportWidth = Math.max(240, container.clientWidth - LEFT_PANE_WIDTH_PX);
      const targetLeft = Math.max(0, timeline.todayOffsetPx - rightViewportWidth * 0.32);
      container.scrollTo({ left: targetLeft, behavior: 'smooth' });
    }, [timeline.todayOffsetPx]);

    useImperativeHandle(
      ref,
      () => ({
        jumpToToday
      }),
      [jumpToToday]
    );

    const todayOffsetRef = useRef(timeline.todayOffsetPx);
    todayOffsetRef.current = timeline.todayOffsetPx;

    // Center viewport around today on initial open or scale switch without hijacking edits
    useEffect(() => {
      const container = scrollContainerRef.current;
      if (!container) return;
      const rightViewportWidth = Math.max(240, container.clientWidth - LEFT_PANE_WIDTH_PX);
      const targetLeft = Math.max(0, todayOffsetRef.current - rightViewportWidth * 0.32);
      container.scrollLeft = targetLeft;
    }, [ganttScale]);

    const toggleGroup = (columnId: string) => {
      setCollapsedGroups(prev => ({ ...prev, [columnId]: !prev[columnId] }));
    };

    const resolveTrackDayIso = (event: React.DragEvent<HTMLDivElement>): string | null => {
      if (timeline.days.length === 0) return null;
      const rect = event.currentTarget.getBoundingClientRect();
      const offsetX = event.clientX - rect.left;
      const dayIdx = Math.max(
        0,
        Math.min(timeline.days.length - 1, Math.floor(offsetX / timeline.dayWidthPx))
      );
      return timeline.days[dayIdx]?.isoDate ?? null;
    };

    const handleTimelineTrackDragOver = (event: React.DragEvent<HTMLDivElement>) => {
      if (!event.dataTransfer?.types.includes('application/x-tidydesk-unscheduled')) {
        return;
      }
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      const hoverIso = resolveTrackDayIso(event);
      if (hoverIso && hoverIso !== dropPreviewDayIso) {
        setDropPreviewDayIso(hoverIso);
      }
    };

    const handleTimelineTrackDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
      const nextTarget = event.relatedTarget as Node | null;
      if (nextTarget && event.currentTarget.contains(nextTarget)) return;
      if (dropPreviewDayIso !== null) {
        setDropPreviewDayIso(null);
      }
    };

    const handleTimelineTrackDrop = (event: React.DragEvent<HTMLDivElement>) => {
      const cardId = event.dataTransfer.getData('application/x-tidydesk-unscheduled');
      const droppedIso = resolveTrackDayIso(event);
      setDropPreviewDayIso(null);
      if (!cardId || !droppedIso) return;
      event.preventDefault();
      onCommitSchedule(cardId, { startDate: droppedIso, dueDate: droppedIso });
    };

    const totalBoardWidthPx = LEFT_PANE_WIDTH_PX + timeline.totalWidthPx;

    return (
      <div className="mx-auto flex h-full min-h-0 w-full max-w-[1680px] flex-col gap-3">
        <div
          ref={scrollContainerRef}
          className="todo-gantt-scroll-container relative min-h-0 flex-1 overflow-x-auto overflow-y-auto rounded-xl border border-slate-200/90 bg-white shadow-sm"
        >
          <div style={{ width: `${totalBoardWidthPx}px`, minWidth: '100%' }}>
            {/* Sticky Dual-Tier Header */}
            <div className="sticky top-0 z-30 flex border-b border-slate-200 bg-slate-50/95 backdrop-blur-xs">
              <div
                style={{ width: `${LEFT_PANE_WIDTH_PX}px` }}
                className="sticky left-0 z-40 flex shrink-0 items-center justify-between border-r border-slate-200 bg-slate-50 px-3.5 py-2"
              >
                <span className="text-[11px] font-bold tracking-wide text-slate-600">
                  任务排期 ({columnGroups.allScheduled.length})
                </span>
                <span className="text-[10px] font-medium text-slate-400">
                  点击条带打开详情
                </span>
              </div>

              <div
                className="relative shrink-0 select-none"
                style={{ width: `${timeline.totalWidthPx}px`, height: '50px' }}
              >
                {/* Top tier: Month / Week groups */}
                <div className="relative h-6 border-b border-slate-200/80">
                  {timeline.groups.map(group => (
                    <div
                      key={group.key}
                      style={{ left: `${group.leftPx}px`, width: `${group.widthPx}px` }}
                      className="absolute top-0 flex h-full items-center border-r border-slate-200/70 px-2 text-[10px] font-bold text-slate-600"
                    >
                      <span className="truncate">{group.label}</span>
                    </div>
                  ))}
                </div>

                {/* Bottom tier: Day cells */}
                <div className="relative h-[26px]">
                  {timeline.days.map(day => (
                    <div
                      key={day.isoDate}
                      style={{ left: `${day.leftPx}px`, width: `${day.widthPx}px` }}
                      className={`absolute top-0 flex h-full flex-col items-center justify-center border-r border-slate-100 text-[9px] leading-tight ${
                        day.isToday
                          ? 'bg-sky-50 font-bold text-sky-700'
                          : day.isWeekend
                            ? 'bg-slate-100/70 text-slate-400'
                            : 'text-slate-500'
                      }`}
                    >
                      {ganttScale === 'day' && (
                        <>
                          <span>{day.dayOfMonth}</span>
                          <span className="text-[8px] opacity-75">{day.weekdayLabel}</span>
                        </>
                      )}
                      {ganttScale === 'week' && <span>{day.dayOfMonth}</span>}
                      {ganttScale === 'month' && (day.dayOfMonth === 1 || day.dayOfMonth === 15) && (
                        <span className="text-[8px] font-semibold">{day.dayOfMonth}</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Body Rows grouped by Board Column */}
            <div className="relative">
              {columnGroups.allScheduled.length === 0 ? (
                <div className="flex border-b border-slate-100">
                  <div
                    style={{ width: `${LEFT_PANE_WIDTH_PX}px` }}
                    className="sticky left-0 z-20 flex h-28 shrink-0 items-center justify-center border-r border-slate-200 bg-white px-4 text-center text-[11px] text-slate-400"
                  >
                    暂无已排期任务
                  </div>
                  <div
                    onDragOver={handleTimelineTrackDragOver}
                    onDragLeave={handleTimelineTrackDragLeave}
                    onDrop={handleTimelineTrackDrop}
                    style={{ width: `${timeline.totalWidthPx}px` }}
                    className="relative flex h-28 shrink-0 items-center justify-center"
                  >
                    {timeline.days.map(day => {
                      const isDropTarget = dropPreviewDayIso === day.isoDate;
                      return (
                        <div
                          key={day.isoDate}
                          style={{ left: `${day.leftPx}px`, width: `${day.widthPx}px` }}
                          className={`pointer-events-none absolute top-0 bottom-0 border-r border-slate-100/80 ${
                            isDropTarget
                              ? 'bg-sky-200/45 ring-1 ring-inset ring-sky-400'
                              : day.isToday
                                ? 'bg-sky-50/35'
                                : day.isWeekend
                                  ? 'bg-slate-50/60'
                                  : ''
                          }`}
                        />
                      );
                    })}
                    <div
                      style={{
                        left: `${timeline.todayOffsetPx + Math.floor(timeline.dayWidthPx / 2)}px`
                      }}
                      className="pointer-events-none absolute top-0 bottom-0 z-[5] w-px bg-sky-500/70"
                    />
                    <span className="pointer-events-none relative z-10 rounded-full border border-dashed border-slate-200 bg-white/90 px-3 py-1 text-[11px] text-slate-400">
                      当前筛选暂无已排期任务；新建任务或拖入下方未排期任务到任意日期格即可排期
                    </span>
                  </div>
                </div>
              ) : (
                columnGroups.groups.map(({ column, scheduled }) => {
                  const isCollapsed = Boolean(collapsedGroups[column.id]);
                  const accent = columnGroupAccent(column.id);
                  return (
                    <div key={column.id}>
                      {/* Column Group Header Row */}
                      <div className="flex border-b border-slate-100 bg-slate-50/70">
                        <div
                          style={{ width: `${LEFT_PANE_WIDTH_PX}px` }}
                          className="sticky left-0 z-20 flex h-8 shrink-0 items-center justify-between border-r border-slate-200 bg-slate-50/95 px-2.5"
                        >
                          <button
                            type="button"
                            onClick={() => toggleGroup(column.id)}
                            className="flex min-w-0 items-center gap-1.5 text-[11px] font-bold text-slate-700 hover:text-slate-900"
                          >
                            {isCollapsed ? (
                              <ChevronRight size={13} className="shrink-0 text-slate-400" />
                            ) : (
                              <ChevronDown size={13} className="shrink-0 text-slate-400" />
                            )}
                            <span className={`h-2 w-2 shrink-0 rounded-full ${accent.dot}`} />
                            <span className="truncate">{column.title}</span>
                            <span
                              className={`rounded-full px-1.5 py-0.2 font-mono text-[9px] font-bold ${accent.badge}`}
                            >
                              {scheduled.length}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onCreateCardInColumn(column.id)}
                            className="rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                            title={`在「${column.title}」中新建任务`}
                          >
                            <Plus size={12} />
                          </button>
                        </div>

                        <div
                          style={{ width: `${timeline.totalWidthPx}px` }}
                          onDragOver={handleTimelineTrackDragOver}
                          onDragLeave={handleTimelineTrackDragLeave}
                          onDrop={handleTimelineTrackDrop}
                          className="relative h-8 shrink-0"
                        >
                          {dropPreviewDayIso && (
                            <div
                              style={{
                                left: `${
                                  (timeline.days.find(d => d.isoDate === dropPreviewDayIso)?.leftPx ??
                                    0)
                                }px`,
                                width: `${timeline.dayWidthPx}px`
                              }}
                              className="pointer-events-none absolute top-0 bottom-0 bg-sky-200/45 ring-1 ring-inset ring-sky-400"
                            />
                          )}
                          <div
                            style={{
                              left: `${timeline.todayOffsetPx + Math.floor(timeline.dayWidthPx / 2)}px`
                            }}
                            className="pointer-events-none absolute top-0 bottom-0 z-[5] w-px bg-sky-400/50"
                          />
                        </div>
                      </div>

                      {!isCollapsed &&
                        scheduled.map(item => {
                          const priorityMeta = getTodoPriorityMeta(item.card.priority);
                          const isSelected = item.card.id === selectedCardId;
                          const subtaskTotal = item.card.subtaskTotal ?? item.card.subtasks?.length ?? 0;
                          const subtaskCompleted =
                            item.card.subtaskCompleted ??
                            (item.card.subtasks || []).filter(s => s.completed).length;

                          return (
                            <div
                              key={item.card.id}
                              className={`group flex border-b border-slate-100/90 transition-colors ${
                                isSelected ? 'bg-sky-50/40' : 'hover:bg-slate-50/60'
                              }`}
                            >
                              {/* Sticky Left Task Row Cell */}
                              <button
                                type="button"
                                onClick={() => onSelectCard(item.card.id)}
                                style={{
                                  width: `${LEFT_PANE_WIDTH_PX}px`,
                                  height: `${GANTT_ROW_HEIGHT_PX}px`
                                }}
                                className={`sticky left-0 z-20 flex shrink-0 items-center gap-2 border-r border-slate-200 px-3 text-left transition-colors ${
                                  isSelected
                                    ? 'bg-sky-50'
                                    : 'bg-white group-hover:bg-slate-50'
                                }`}
                              >
                                <span
                                  className={`h-4 w-1 shrink-0 rounded-full ${
                                    priorityMeta.stripeClass || 'bg-slate-200'
                                  }`}
                                />
                                <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-slate-800">
                                  {item.card.title}
                                </span>
                                {subtaskTotal > 0 && (
                                  <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9px] text-slate-500">
                                    {subtaskCompleted}/{subtaskTotal}
                                  </span>
                                )}
                              </button>

                              {/* Right Timeline Track */}
                              <div
                                onDragOver={handleTimelineTrackDragOver}
                                onDragLeave={handleTimelineTrackDragLeave}
                                onDrop={handleTimelineTrackDrop}
                                className="relative shrink-0"
                                style={{
                                  width: `${timeline.totalWidthPx}px`,
                                  height: `${GANTT_ROW_HEIGHT_PX}px`
                                }}
                              >
                                {/* Vertical grid lines & weekend shading */}
                                {timeline.days.map(day => {
                                  const isDropTarget = dropPreviewDayIso === day.isoDate;
                                  return (
                                    <div
                                      key={day.isoDate}
                                      style={{ left: `${day.leftPx}px`, width: `${day.widthPx}px` }}
                                      className={`pointer-events-none absolute top-0 bottom-0 border-r border-slate-100/80 ${
                                        isDropTarget
                                          ? 'bg-sky-200/45 ring-1 ring-inset ring-sky-400'
                                          : day.isToday
                                            ? 'bg-sky-50/35'
                                            : day.isWeekend
                                              ? 'bg-slate-50/60'
                                              : ''
                                      }`}
                                    />
                                  );
                                })}

                                {/* Today vertical anchor line */}
                                <div
                                  style={{
                                    left: `${
                                      timeline.todayOffsetPx + Math.floor(timeline.dayWidthPx / 2)
                                    }px`
                                  }}
                                  className="pointer-events-none absolute top-0 bottom-0 z-[5] w-px bg-sky-500/70"
                                />

                                <TodoGanttBarRow
                                  item={item}
                                  timeline={timeline}
                                  isSelected={isSelected}
                                  onSelectCard={onSelectCard}
                                  onCommitSchedule={onCommitSchedule}
                                  onScheduleRejected={onScheduleRejected}
                                />
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Collapsible Unscheduled Cards Pool */}
        {showUnscheduledInGantt && columnGroups.allUnscheduled.length > 0 && (
          <div className="shrink-0 rounded-xl border border-slate-200/90 bg-white/90 shadow-xs">
            <button
              type="button"
              onClick={() => setUnscheduledExpanded(prev => !prev)}
              className="flex w-full items-center justify-between px-4 py-2 text-left text-[11px] font-bold text-slate-700 hover:bg-slate-50"
            >
              <span className="inline-flex items-center gap-1.5">
                {unscheduledExpanded ? (
                  <ChevronDown size={13} className="text-slate-400" />
                ) : (
                  <ChevronRight size={13} className="text-slate-400" />
                )}
                <Calendar size={12} className="text-slate-400" />
                未排期任务 ({columnGroups.allUnscheduled.length})
              </span>
              <span className="text-[10px] font-normal text-slate-400">
                点击打开详情，或直接拖到上方日期轴快速排期
              </span>
            </button>

            {unscheduledExpanded && (
              <div className="flex flex-wrap gap-2 border-t border-slate-100 px-4 py-2.5">
                {columnGroups.allUnscheduled.map(({ card }) => {
                  const priorityMeta = getTodoPriorityMeta(card.priority);
                  return (
                    <button
                      key={card.id}
                      type="button"
                      draggable
                      onDragStart={event => {
                        event.dataTransfer.setData('application/x-tidydesk-unscheduled', card.id);
                        event.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragEnd={() => setDropPreviewDayIso(null)}
                      onClick={() => onSelectCard(card.id)}
                      className="inline-flex max-w-[260px] cursor-grab items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-left text-[11px] font-medium text-slate-700 transition-colors hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-900 active:cursor-grabbing"
                    >
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${priorityMeta.dotClass}`}
                      />
                      <span className="truncate">{card.title}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }
);

TodoGanttView.displayName = 'TodoGanttView';
