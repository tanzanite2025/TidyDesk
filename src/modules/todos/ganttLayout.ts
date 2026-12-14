import type { TodoCard } from '../../types/todo';
import type { TodoGanttScale } from './boardViewPreference';
import {
  addCalendarDays,
  diffCalendarDays,
  localIsoDate,
  normalizeDueDateInput,
  normalizeDueTimeInput,
  validateScheduleWindow
} from './dueAndAssignee';

export type GanttCardScheduleKind = 'range' | 'start-only' | 'due-only' | 'unscheduled';
export type GanttDragEdge = 'move' | 'start' | 'end';

export interface GanttScaleConfig {
  dayWidthPx: number;
  paddingBeforeDays: number;
  paddingAfterDays: number;
  minSpanDays: number;
}

export const GANTT_SCALE_CONFIG: Record<TodoGanttScale, GanttScaleConfig> = {
  day: {
    dayWidthPx: 44,
    paddingBeforeDays: 7,
    paddingAfterDays: 14,
    minSpanDays: 24
  },
  week: {
    dayWidthPx: 22,
    paddingBeforeDays: 14,
    paddingAfterDays: 28,
    minSpanDays: 49
  },
  month: {
    dayWidthPx: 10,
    paddingBeforeDays: 30,
    paddingAfterDays: 60,
    minSpanDays: 120
  }
};

export interface GanttClassifiedItem {
  card: TodoCard;
  kind: GanttCardScheduleKind;
  startDate: string | null;
  startTime: string | null;
  dueDate: string | null;
  dueTime: string | null;
  anchorStartDate: string | null;
  anchorEndDate: string | null;
  spanDays: number;
  isOverdue: boolean;
  hasWindowConflict: boolean;
}

export interface GanttDayCell {
  index: number;
  isoDate: string;
  dayOfMonth: number;
  weekdayLabel: string;
  isWeekend: boolean;
  isToday: boolean;
  leftPx: number;
  widthPx: number;
}

export interface GanttHeaderGroup {
  key: string;
  label: string;
  leftPx: number;
  widthPx: number;
}

export interface GanttTimelineWindow {
  scale: TodoGanttScale;
  dayWidthPx: number;
  windowStartIso: string;
  windowEndIso: string;
  totalDays: number;
  totalWidthPx: number;
  todayIso: string;
  todayOffsetPx: number;
  days: GanttDayCell[];
  groups: GanttHeaderGroup[];
}

export interface GanttBarGeometry {
  leftPx: number;
  widthPx: number;
  kind: Exclude<GanttCardScheduleKind, 'unscheduled'>;
  isSameDay: boolean;
}

export type GanttDraggedScheduleResult =
  | { ok: true; startDate?: string; dueDate?: string }
  | { ok: false; error: string };

const WEEKDAY_SHORT_ZH = ['日', '一', '二', '三', '四', '五', '六'];

function parseIsoParts(isoDate: string): [number, number, number] {
  const [y, m, d] = isoDate.split('-').map(Number);
  return [y, m, d];
}

function isoWeekMonday(isoDate: string): string {
  const [y, m, d] = parseIsoParts(isoDate);
  const dt = new Date(y, m - 1, d);
  const offsetFromMonday = (dt.getDay() + 6) % 7;
  return addCalendarDays(isoDate, -offsetFromMonday);
}

/**
 * Classify a TodoCard into one of the four deterministic Gantt schedule shapes.
 */
export function classifyCardGanttItem(
  card: TodoCard,
  todayIso = localIsoDate(0)
): GanttClassifiedItem {
  const startDate = normalizeDueDateInput(card.startDate);
  const dueDate = normalizeDueDateInput(card.dueDate);
  const startTime = startDate ? normalizeDueTimeInput(card.startTime) : null;
  const dueTime = dueDate ? normalizeDueTimeInput(card.dueTime) : null;
  const isOverdue = Boolean(
    dueDate && card.columnId !== 'done' && diffCalendarDays(dueDate, todayIso) < 0
  );

  if (startDate && dueDate) {
    const windowConflict = validateScheduleWindow({
      startDate,
      startTime,
      dueDate,
      dueTime
    });
    const rawSpan = diffCalendarDays(dueDate, startDate) + 1;
    const clampedEnd = rawSpan >= 1 ? dueDate : startDate;
    return {
      card,
      kind: 'range',
      startDate,
      startTime,
      dueDate,
      dueTime,
      anchorStartDate: startDate,
      anchorEndDate: clampedEnd,
      spanDays: Math.max(1, rawSpan),
      isOverdue,
      hasWindowConflict: Boolean(windowConflict)
    };
  }

  if (startDate) {
    return {
      card,
      kind: 'start-only',
      startDate,
      startTime,
      dueDate: null,
      dueTime: null,
      anchorStartDate: startDate,
      anchorEndDate: startDate,
      spanDays: 1,
      isOverdue: false,
      hasWindowConflict: false
    };
  }

  if (dueDate) {
    return {
      card,
      kind: 'due-only',
      startDate: null,
      startTime: null,
      dueDate,
      dueTime,
      anchorStartDate: dueDate,
      anchorEndDate: dueDate,
      spanDays: 1,
      isOverdue,
      hasWindowConflict: false
    };
  }

  return {
    card,
    kind: 'unscheduled',
    startDate: null,
    startTime: null,
    dueDate: null,
    dueTime: null,
    anchorStartDate: null,
    anchorEndDate: null,
    spanDays: 0,
    isOverdue: false,
    hasWindowConflict: false
  };
}

export function partitionGanttItems(
  cards: TodoCard[],
  todayIso = localIsoDate(0)
): {
  scheduled: GanttClassifiedItem[];
  unscheduled: GanttClassifiedItem[];
} {
  const scheduled: GanttClassifiedItem[] = [];
  const unscheduled: GanttClassifiedItem[] = [];
  for (const card of cards) {
    if (card.archived || (card.deletedAt !== null && card.deletedAt !== undefined)) continue;
    const item = classifyCardGanttItem(card, todayIso);
    if (item.kind === 'unscheduled') {
      unscheduled.push(item);
    } else {
      scheduled.push(item);
    }
  }
  return { scheduled, unscheduled };
}

export function summarizeBoardScheduleStats(
  cards: TodoCard[],
  todayIso = localIsoDate(0)
): {
  scheduledCount: number;
  unscheduledCount: number;
  overdueCount: number;
} {
  const { scheduled, unscheduled } = partitionGanttItems(cards, todayIso);
  const overdueCount = scheduled.filter(item => item.isOverdue).length;
  return {
    scheduledCount: scheduled.length,
    unscheduledCount: unscheduled.length,
    overdueCount
  };
}

/**
 * Compute continuous day cells and top-tier month/week header groups enclosing all items & today.
 */
export function computeGanttTimelineWindow(
  items: GanttClassifiedItem[],
  scale: TodoGanttScale,
  todayIso = localIsoDate(0)
): GanttTimelineWindow {
  const cfg = GANTT_SCALE_CONFIG[scale];
  const cleanToday = normalizeDueDateInput(todayIso) ?? localIsoDate(0);

  let minDate = cleanToday;
  let maxDate = cleanToday;
  for (const item of items) {
    if (item.anchorStartDate && item.anchorStartDate < minDate) {
      minDate = item.anchorStartDate;
    }
    if (item.anchorEndDate && item.anchorEndDate > maxDate) {
      maxDate = item.anchorEndDate;
    }
  }

  const windowStartIso = addCalendarDays(minDate, -cfg.paddingBeforeDays);
  let windowEndIso = addCalendarDays(maxDate, cfg.paddingAfterDays);
  const rawSpan = diffCalendarDays(windowEndIso, windowStartIso) + 1;
  if (rawSpan < cfg.minSpanDays) {
    windowEndIso = addCalendarDays(windowStartIso, cfg.minSpanDays - 1);
  }
  const totalDays = diffCalendarDays(windowEndIso, windowStartIso) + 1;

  const days: GanttDayCell[] = [];
  const groups: GanttHeaderGroup[] = [];
  for (let i = 0; i < totalDays; i += 1) {
    const isoDate = addCalendarDays(windowStartIso, i);
    const [y, m, d] = parseIsoParts(isoDate);
    const weekday = new Date(y, m - 1, d).getDay();
    const leftPx = i * cfg.dayWidthPx;

    days.push({
      index: i,
      isoDate,
      dayOfMonth: d,
      weekdayLabel: WEEKDAY_SHORT_ZH[weekday],
      isWeekend: weekday === 0 || weekday === 6,
      isToday: isoDate === cleanToday,
      leftPx,
      widthPx: cfg.dayWidthPx
    });

    const groupKey =
      scale === 'week'
        ? isoWeekMonday(isoDate)
        : `${y}-${String(m).padStart(2, '0')}`;
    const lastGroup = groups[groups.length - 1];
    if (lastGroup && lastGroup.key === groupKey) {
      lastGroup.widthPx += cfg.dayWidthPx;
    } else {
      let label: string;
      if (scale === 'week') {
        const weekEndIso = addCalendarDays(groupKey, 6);
        const [, sm, sd] = parseIsoParts(groupKey);
        const [, em, ed] = parseIsoParts(weekEndIso);
        label = `${sm}/${sd}-${em}/${ed}`;
      } else {
        label = `${y}年${m}月`;
      }
      groups.push({
        key: groupKey,
        label,
        leftPx,
        widthPx: cfg.dayWidthPx
      });
    }
  }

  return {
    scale,
    dayWidthPx: cfg.dayWidthPx,
    windowStartIso,
    windowEndIso,
    totalDays,
    totalWidthPx: totalDays * cfg.dayWidthPx,
    todayIso: cleanToday,
    todayOffsetPx: diffCalendarDays(cleanToday, windowStartIso) * cfg.dayWidthPx,
    days,
    groups
  };
}

/**
 * Compute pixel bar geometry inside `timelineWindow` for a scheduled Gantt item.
 */
export function computeGanttBarGeometry(
  item: GanttClassifiedItem,
  timeline: GanttTimelineWindow
): GanttBarGeometry | null {
  if (item.kind === 'unscheduled' || !item.anchorStartDate || !item.anchorEndDate) {
    return null;
  }
  const startDayOffset = diffCalendarDays(item.anchorStartDate, timeline.windowStartIso);
  if (item.kind === 'range') {
    const leftPx = startDayOffset * timeline.dayWidthPx + 2;
    const widthPx = Math.max(
      timeline.dayWidthPx - 4,
      item.spanDays * timeline.dayWidthPx - 4
    );
    return {
      leftPx,
      widthPx,
      kind: 'range',
      isSameDay: item.startDate === item.dueDate
    };
  }
  if (item.kind === 'start-only') {
    const leftPx = startDayOffset * timeline.dayWidthPx + 3;
    const idealTail = Math.max(timeline.dayWidthPx * 1.35, 28);
    const widthPx = Math.max(18, Math.min(idealTail, timeline.totalWidthPx - leftPx - 2));
    return {
      leftPx,
      widthPx,
      kind: 'start-only',
      isSameDay: true
    };
  }
  const dueOffset = diffCalendarDays(item.anchorEndDate, timeline.windowStartIso);
  const leftPx = dueOffset * timeline.dayWidthPx + 3;
  const widthPx = Math.max(timeline.dayWidthPx - 6, 16);
  return {
    leftPx,
    widthPx,
    kind: 'due-only',
    isSameDay: true
  };
}

/**
 * Convert a drag delta (in whole calendar days) on move / start-handle / end-handle
 * into a validated schedule update patch, failing cleanly on inverted windows.
 */
export function computeDraggedScheduleUpdate(
  item: GanttClassifiedItem,
  deltaDays: number,
  edge: GanttDragEdge
): GanttDraggedScheduleResult {
  const wholeDelta = Math.trunc(deltaDays);
  if (item.kind === 'unscheduled') {
    return { ok: false, error: '未排期任务请先设置开始或截止日期' };
  }

  let nextStart = item.startDate;
  let nextDue = item.dueDate;

  if (item.kind === 'range' && item.startDate && item.dueDate) {
    if (edge === 'move') {
      nextStart = addCalendarDays(item.startDate, wholeDelta);
      nextDue = addCalendarDays(item.dueDate, wholeDelta);
    } else if (edge === 'start') {
      nextStart = addCalendarDays(item.startDate, wholeDelta);
    } else {
      nextDue = addCalendarDays(item.dueDate, wholeDelta);
    }
  } else if (item.kind === 'start-only' && item.startDate) {
    if (edge === 'move' || edge === 'start') {
      nextStart = addCalendarDays(item.startDate, wholeDelta);
    } else {
      nextDue = addCalendarDays(item.startDate, wholeDelta);
    }
  } else if (item.kind === 'due-only' && item.dueDate) {
    if (edge === 'move' || edge === 'end') {
      nextDue = addCalendarDays(item.dueDate, wholeDelta);
    } else {
      nextStart = addCalendarDays(item.dueDate, wholeDelta);
    }
  }

  const conflict = validateScheduleWindow({
    startDate: nextStart,
    startTime: nextStart ? item.startTime : null,
    dueDate: nextDue,
    dueTime: nextDue ? item.dueTime : null
  });
  if (conflict) {
    return { ok: false, error: conflict };
  }

  return {
    ok: true,
    ...(nextStart !== item.startDate ? { startDate: nextStart ?? undefined } : {}),
    ...(nextDue !== item.dueDate ? { dueDate: nextDue ?? undefined } : {})
  };
}
