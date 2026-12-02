import type { TodoRecurrence } from '../../types/todo';

export type DueDateUrgency = 'done' | 'overdue' | 'today' | 'soon' | 'upcoming';

export interface DueDateBadgeInfo {
  urgency: DueDateUrgency;
  label: string;
  badgeClass: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HM_TIME_RE = /^(\d{1,2}):(\d{1,2})$/;

export const TODO_RECURRENCE_OPTIONS: Array<{ value: TodoRecurrence; label: string }> = [
  { value: 'none', label: '不重复' },
  { value: 'daily', label: '每天' },
  { value: 'weekly', label: '每周' },
  { value: 'monthly', label: '每月' }
];

/**
 * Return local calendar YYYY-MM-DD string offset by `offsetDays`.
 */
export function localIsoDate(offsetDays = 0, now = new Date()): string {
  const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays);
  const year = dt.getFullYear();
  const month = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function localHmTime(now = new Date()): string {
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export function normalizeDueDateInput(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!ISO_DATE_RE.test(trimmed)) return null;
  const [y, m, d] = trimmed.split('-').map(Number);
  const parsed = new Date(y, m - 1, d);
  if (
    parsed.getFullYear() !== y ||
    parsed.getMonth() !== m - 1 ||
    parsed.getDate() !== d
  ) {
    return null;
  }
  return trimmed;
}

export function normalizeDueTimeInput(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const match = trimmed.match(HM_TIME_RE);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function normalizeTodoRecurrence(raw?: string | null): TodoRecurrence {
  const normalized = (raw || '').trim().toLowerCase();
  if (normalized === 'daily' || normalized === 'weekly' || normalized === 'monthly') {
    return normalized;
  }
  return 'none';
}

export function formatRecurrenceLabel(raw?: string | null): string | null {
  const rec = normalizeTodoRecurrence(raw);
  if (rec === 'daily') return '每天重复';
  if (rec === 'weekly') return '每周重复';
  if (rec === 'monthly') return '每月重复';
  return null;
}

export function advanceDueDateByRecurrence(
  baseDueDate: string | null | undefined,
  recurrence: TodoRecurrence,
  todayIso = localIsoDate()
): string {
  const seed = normalizeDueDateInput(baseDueDate) || normalizeDueDateInput(todayIso) || localIsoDate();
  const [y, m, d] = seed.split('-').map(Number);
  if (recurrence === 'daily') {
    const dt = new Date(y, m - 1, d + 1);
    return localIsoDate(0, dt);
  }
  if (recurrence === 'weekly') {
    const dt = new Date(y, m - 1, d + 7);
    return localIsoDate(0, dt);
  }
  if (recurrence === 'monthly') {
    const targetMonthIndex = m; // 0-indexed next month
    const nextYear = y + Math.floor(targetMonthIndex / 12);
    const nextMonthZeroBased = targetMonthIndex % 12;
    const lastDayOfTargetMonth = new Date(nextYear, nextMonthZeroBased + 1, 0).getDate();
    const clampedDay = Math.min(d, lastDayOfTargetMonth);
    return localIsoDate(0, new Date(nextYear, nextMonthZeroBased, clampedDay));
  }
  return seed;
}

/**
 * Compute whole-day difference (`targetIso - baseIso`) in local calendar days.
 */
export function diffCalendarDays(targetIso: string, baseIso: string): number {
  const cleanTarget = normalizeDueDateInput(targetIso);
  const cleanBase = normalizeDueDateInput(baseIso);
  if (!cleanTarget || !cleanBase) {
    throw new Error(`[CRITICAL] Invalid ISO date for diffCalendarDays: ${targetIso} vs ${baseIso}`);
  }
  const [ty, tm, td] = cleanTarget.split('-').map(Number);
  const [cy, cm, cd] = cleanBase.split('-').map(Number);
  const targetUtc = Date.UTC(ty, tm - 1, td);
  const todayUtc = Date.UTC(cy, cm - 1, cd);
  return Math.round((targetUtc - todayUtc) / 86_400_000);
}

/**
 * Shift a valid `YYYY-MM-DD` local calendar date by `deltaDays` days.
 */
export function addCalendarDays(baseIso: string, deltaDays: number): string {
  const cleanBase = normalizeDueDateInput(baseIso);
  if (!cleanBase) {
    throw new Error(`[CRITICAL] Invalid ISO date for addCalendarDays: ${baseIso}`);
  }
  const [y, m, d] = cleanBase.split('-').map(Number);
  return localIsoDate(0, new Date(y, m - 1, d + Math.trunc(deltaDays)));
}

/**
 * Evaluate due-date + optional HH:mm urgency and return semantic light-mode badge styling.
 */
export function evaluateDueDateBadge(
  dueDate: string | null | undefined,
  columnId: string,
  todayIso = localIsoDate(),
  dueTime?: string | null,
  nowHm = localHmTime()
): DueDateBadgeInfo | null {
  const normalized = normalizeDueDateInput(dueDate);
  if (!normalized) return null;
  const cleanTime = normalizeDueTimeInput(dueTime);
  const timeSuffix = cleanTime ? ` ${cleanTime}` : '';
  const shortDate = normalized.slice(5);

  if (columnId === 'done') {
    return {
      urgency: 'done',
      label: `${shortDate}${timeSuffix}`,
      badgeClass: 'border-emerald-200 bg-emerald-50/70 text-emerald-700'
    };
  }

  const diffDays = diffCalendarDays(normalized, todayIso);
  if (diffDays < 0) {
    return {
      urgency: 'overdue',
      label: `已逾期 ${Math.abs(diffDays)}天 (${shortDate}${timeSuffix})`,
      badgeClass: 'border-rose-300 bg-rose-50 text-rose-700'
    };
  }
  if (diffDays === 0) {
    if (cleanTime && nowHm > cleanTime) {
      return {
        urgency: 'overdue',
        label: `今日超时 ${cleanTime}`,
        badgeClass: 'border-rose-300 bg-rose-50 text-rose-700'
      };
    }
    return {
      urgency: 'today',
      label: cleanTime ? `今天 ${cleanTime}` : '今天到期',
      badgeClass: 'border-amber-300 bg-amber-50 text-amber-800'
    };
  }
  if (diffDays === 1) {
    return {
      urgency: 'soon',
      label: `明天${timeSuffix} (${shortDate})`,
      badgeClass: 'border-sky-200 bg-sky-50 text-sky-700'
    };
  }
  if (diffDays <= 3) {
    return {
      urgency: 'soon',
      label: `${diffDays}天后${timeSuffix} (${shortDate})`,
      badgeClass: 'border-sky-200 bg-sky-50 text-sky-700'
    };
  }
  return {
    urgency: 'upcoming',
    label: `${shortDate}${timeSuffix}`,
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-600'
  };
}

export interface CalendarDayCell {
  isoDate: string;
  dayNumber: number;
  inCurrentMonth: boolean;
  isToday: boolean;
}

export interface CalendarYearMonth {
  year: number;
  monthIndex: number;
}

/**
 * Shift `(year, monthIndex)` by `deltaMonths` cleanly across year boundaries (`monthIndex` is 0-11).
 */
export function shiftCalendarMonth(
  year: number,
  monthIndex: number,
  deltaMonths: number
): CalendarYearMonth {
  const shifted = new Date(year, monthIndex + deltaMonths, 1);
  return {
    year: shifted.getFullYear(),
    monthIndex: shifted.getMonth()
  };
}

/**
 * Resolve the initial calendar month from a stored YYYY-MM-DD value, falling back to `now`.
 */
export function resolveInitialCalendarMonth(
  selectedIso?: string | null,
  now = new Date()
): CalendarYearMonth {
  const normalized = normalizeDueDateInput(selectedIso);
  if (normalized) {
    const [y, m] = normalized.split('-').map(Number);
    return { year: y, monthIndex: m - 1 };
  }
  return { year: now.getFullYear(), monthIndex: now.getMonth() };
}

/**
 * Build a stable 6x7 (42-cell) Sunday-first calendar grid for `(year, monthIndex)`.
 */
export function buildCalendarMonthGrid(
  year: number,
  monthIndex: number,
  todayIso = localIsoDate(0)
): CalendarDayCell[] {
  const firstDay = new Date(year, monthIndex, 1);
  const leadingOffset = firstDay.getDay();
  const cells: CalendarDayCell[] = [];
  for (let i = 0; i < 42; i += 1) {
    const cellDate = new Date(year, monthIndex, 1 - leadingOffset + i);
    const isoDate = localIsoDate(0, cellDate);
    cells.push({
      isoDate,
      dayNumber: cellDate.getDate(),
      inCurrentMonth: cellDate.getFullYear() === year && cellDate.getMonth() === monthIndex,
      isToday: isoDate === todayIso
    });
  }
  return cells;
}

/**
 * Validate `[startDate+startTime, dueDate+dueTime]` invariant and return an explicit error or `null`.
 */
export function validateScheduleWindow(params: {
  startDate?: string | null;
  startTime?: string | null;
  dueDate?: string | null;
  dueTime?: string | null;
}): string | null {
  const startDate = normalizeDueDateInput(params.startDate);
  const dueDate = normalizeDueDateInput(params.dueDate);
  const startTime = startDate ? normalizeDueTimeInput(params.startTime) : null;
  const dueTime = dueDate ? normalizeDueTimeInput(params.dueTime) : null;

  if (startDate && dueDate) {
    if (dueDate < startDate) {
      return '截止日期不能早于开始日期';
    }
    if (startDate === dueDate && startTime && dueTime && dueTime < startTime) {
      return '同一天内，截止时间不能早于开始时间';
    }
  }
  return null;
}

/**
 * Default omitted `startDate`/`startTime` on card creation to local now while preserving explicit clearing.
 */
export function resolveCreateStartSchedule(params: {
  rawStartDate?: string | null;
  rawStartTime?: string | null;
  todayIso?: string;
  nowHm?: string;
}): { startDate: string | null; startTime: string | null } {
  const todayIso = params.todayIso ?? localIsoDate(0);
  const nowHm = params.nowHm ?? localHmTime();
  if (params.rawStartDate === undefined || params.rawStartDate === null) {
    const startTime =
      params.rawStartTime === undefined || params.rawStartTime === null
        ? normalizeDueTimeInput(nowHm)
        : normalizeDueTimeInput(params.rawStartTime);
    return { startDate: todayIso, startTime };
  }
  const startDate = normalizeDueDateInput(params.rawStartDate);
  const startTime = startDate ? normalizeDueTimeInput(params.rawStartTime) : null;
  return { startDate, startTime };
}

/**
 * Preserve the original `[startDate, dueDate]` day span when spawning the next recurring occurrence.
 */
export function computeFollowupStartDate(
  sourceStartDate: string | null | undefined,
  sourceDueDate: string | null | undefined,
  nextDueDate: string
): string | null {
  const startIso = normalizeDueDateInput(sourceStartDate);
  if (!startIso) return null;
  const dueIso = normalizeDueDateInput(sourceDueDate);
  if (!dueIso) return nextDueDate;
  const spanDays = Math.max(0, diffCalendarDays(dueIso, startIso));
  const [ny, nm, nd] = nextDueDate.split('-').map(Number);
  return localIsoDate(0, new Date(ny, nm - 1, nd - spanDays));
}
