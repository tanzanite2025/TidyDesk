import { describe, expect, it } from 'vitest';
import {
  advanceDueDateByRecurrence,
  evaluateDueDateBadge,
  formatRecurrenceLabel,
  localIsoDate,
  normalizeDueDateInput,
  normalizeDueTimeInput,
  normalizeTodoRecurrence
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
});
