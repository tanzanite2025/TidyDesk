import { describe, expect, it } from 'vitest';
import {
  addCalendarDays,
  advanceDueDateByRecurrence,
  buildCalendarMonthGrid,
  computeFollowupStartDate,
  diffCalendarDays,
  evaluateDueDateBadge,
  formatRecurrenceLabel,
  localIsoDate,
  normalizeDueDateInput,
  normalizeDueTimeInput,
  normalizeTodoRecurrence,
  resolveCreateStartSchedule,
  resolveInitialCalendarMonth,
  shiftCalendarMonth,
  validateScheduleWindow
} from '../dueAndAssignee';

describe('todo dueDate, dueTime and recurrence helpers', () => {
  it('validates ISO calendar dates including leap years and HH:mm times', () => {
    expect(normalizeDueDateInput('2026-12-02')).toBe('2026-12-02');
    expect(normalizeDueDateInput('2024-02-29')).toBe('2024-02-29');
    expect(normalizeDueDateInput('2026-02-29')).toBeNull();
    expect(normalizeDueDateInput('invalid')).toBeNull();
    expect(normalizeDueDateInput('')).toBeNull();

    expect(normalizeDueTimeInput('9:5')).toBe('09:05');
    expect(normalizeDueTimeInput('23:59')).toBe('23:59');
    expect(normalizeDueTimeInput('24:00')).toBeNull();
    expect(normalizeDueTimeInput('12:60')).toBeNull();
    expect(normalizeTodoRecurrence('WEEKLY')).toBe('weekly');
    expect(normalizeTodoRecurrence('unknown')).toBe('none');
    expect(formatRecurrenceLabel('monthly')).toBe('每月重复');
  });

  it('evaluates overdue, intraday time expiry, today, soon, upcoming, and done urgency states', () => {
    const today = '2026-12-02';
    expect(evaluateDueDateBadge('2026-11-30', 'todo', today)?.urgency).toBe('overdue');
    expect(evaluateDueDateBadge('2026-11-30', 'todo', today)?.label).toContain('已逾期 2天');
    expect(evaluateDueDateBadge('2026-12-02', 'doing', today, '18:00', '10:00')?.urgency).toBe(
      'today'
    );
    expect(evaluateDueDateBadge('2026-12-02', 'doing', today, '09:00', '10:00')?.urgency).toBe(
      'overdue'
    );
    expect(evaluateDueDateBadge('2026-12-02', 'doing', today, '09:00', '10:00')?.label).toContain(
      '今日超时 09:00'
    );
    expect(evaluateDueDateBadge('2026-12-03', 'todo', today)?.urgency).toBe('soon');
    expect(evaluateDueDateBadge('2026-12-10', 'todo', today)?.urgency).toBe('upcoming');
    expect(evaluateDueDateBadge('2026-11-30', 'done', today)?.urgency).toBe('done');
    expect(localIsoDate(1, new Date(2026, 11, 2))).toBe('2026-12-03');
  });

  it('advances recurring due dates cleanly across daily, weekly, and month-end boundaries', () => {
    expect(advanceDueDateByRecurrence('2026-12-31', 'daily')).toBe('2027-01-01');
    expect(advanceDueDateByRecurrence('2026-12-28', 'weekly')).toBe('2027-01-04');
    expect(advanceDueDateByRecurrence('2024-01-31', 'monthly')).toBe('2024-02-29');
    expect(advanceDueDateByRecurrence('2026-01-31', 'monthly')).toBe('2026-02-28');
  });

  it('builds 42-cell Sunday-first calendar grids across leap years and year boundaries', () => {
    // 2024-02 starts on Thursday (day 4), leap year -> 29 days
    const leapFeb = buildCalendarMonthGrid(2024, 1, '2024-02-29');
    expect(leapFeb).toHaveLength(42);
    expect(leapFeb[0]).toEqual({
      isoDate: '2024-01-28',
      dayNumber: 28,
      inCurrentMonth: false,
      isToday: false
    });
    expect(leapFeb[4]).toEqual({
      isoDate: '2024-02-01',
      dayNumber: 1,
      inCurrentMonth: true,
      isToday: false
    });
    expect(leapFeb[32]).toEqual({
      isoDate: '2024-02-29',
      dayNumber: 29,
      inCurrentMonth: true,
      isToday: true
    });
    expect(leapFeb[33]).toEqual({
      isoDate: '2024-03-01',
      dayNumber: 1,
      inCurrentMonth: false,
      isToday: false
    });

    expect(shiftCalendarMonth(2026, 11, 1)).toEqual({ year: 2027, monthIndex: 0 });
    expect(shiftCalendarMonth(2026, 0, -1)).toEqual({ year: 2025, monthIndex: 11 });
    expect(resolveInitialCalendarMonth('2027-03-15')).toEqual({ year: 2027, monthIndex: 2 });
    expect(resolveInitialCalendarMonth('', new Date(2026, 11, 2))).toEqual({
      year: 2026,
      monthIndex: 11
    });
  });

  it('defaults start schedule on create, enforces start <= due window, and preserves duration span on recurrence', () => {
    expect(
      resolveCreateStartSchedule({
        todayIso: '2026-12-02',
        nowHm: '18:30'
      })
    ).toEqual({ startDate: '2026-12-02', startTime: '18:30' });

    expect(
      resolveCreateStartSchedule({
        rawStartDate: '',
        rawStartTime: '18:30',
        todayIso: '2026-12-02',
        nowHm: '18:30'
      })
    ).toEqual({ startDate: null, startTime: null });

    expect(
      validateScheduleWindow({
        startDate: '2026-12-05',
        dueDate: '2026-12-04'
      })
    ).toBe('截止日期不能早于开始日期');

    expect(
      validateScheduleWindow({
        startDate: '2026-12-02',
        startTime: '18:30',
        dueDate: '2026-12-02',
        dueTime: '18:00'
      })
    ).toBe('同一天内，截止时间不能早于开始时间');

    expect(
      validateScheduleWindow({
        startDate: '2026-12-02',
        startTime: '18:30',
        dueDate: '2026-12-02',
        dueTime: null
      })
    ).toBeNull();

    // 2-day span (Nov 30 -> Dec 2) shifts cleanly to (Dec 7 -> Dec 9)
    expect(computeFollowupStartDate('2026-11-30', '2026-12-02', '2026-12-09')).toBe('2026-12-07');
    expect(diffCalendarDays('2026-12-05', '2026-12-02')).toBe(3);
    expect(addCalendarDays('2024-02-28', 2)).toBe('2024-03-01');
    expect(addCalendarDays('2026-01-02', -5)).toBe('2025-12-28');
    expect(() => addCalendarDays('invalid', 1)).toThrow(/CRITICAL/);
  });
});
