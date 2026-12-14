import { describe, expect, it } from 'vitest';
import type { TodoCard } from '../../../types/todo';
import {
  classifyCardGanttItem,
  computeDraggedScheduleUpdate,
  computeGanttBarGeometry,
  computeGanttTimelineWindow,
  GANTT_SCALE_CONFIG,
  partitionGanttItems,
  summarizeBoardScheduleStats
} from '../ganttLayout';

function makeCard(overrides: Partial<TodoCard> = {}): TodoCard {
  return {
    id: overrides.id ?? 'card-1',
    boardId: overrides.boardId ?? 'board-1',
    columnId: overrides.columnId ?? 'todo',
    title: overrides.title ?? '示例任务',
    content: '',
    position: 'a0',
    priority: 'normal',
    startDate: null,
    startTime: null,
    dueDate: null,
    dueTime: null,
    recurrence: 'none',
    assigneeId: null,
    assigneeName: null,
    tags: [],
    archived: false,
    unreadCommentCount: 0,
    commentCount: 0,
    revision: 1,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    deletedAt: null,
    subtasks: [],
    attachments: [],
    ...overrides
  };
}

describe('ganttLayout pure engine', () => {
  it('classifies range, start-only, due-only, and unscheduled cards accurately', () => {
    const today = '2026-12-02';
    const rangeCard = classifyCardGanttItem(
      makeCard({
        id: 'range',
        columnId: 'doing',
        startDate: '2026-12-01',
        startTime: '09:00',
        dueDate: '2026-12-04',
        dueTime: '18:00'
      }),
      today
    );
    expect(rangeCard.kind).toBe('range');
    expect(rangeCard.spanDays).toBe(4);
    expect(rangeCard.isOverdue).toBe(false);

    const startOnly = classifyCardGanttItem(
      makeCard({
        id: 'start-only',
        startDate: '2026-12-02',
        startTime: '18:30'
      }),
      today
    );
    expect(startOnly.kind).toBe('start-only');
    expect(startOnly.spanDays).toBe(1);
    expect(startOnly.isOverdue).toBe(false);

    const dueOnlyOverdue = classifyCardGanttItem(
      makeCard({
        id: 'due-only',
        columnId: 'todo',
        dueDate: '2026-11-30'
      }),
      today
    );
    expect(dueOnlyOverdue.kind).toBe('due-only');
    expect(dueOnlyOverdue.isOverdue).toBe(true);

    const doneOverdueIgnored = classifyCardGanttItem(
      makeCard({
        id: 'done',
        columnId: 'done',
        dueDate: '2026-11-20'
      }),
      today
    );
    expect(doneOverdueIgnored.isOverdue).toBe(false);

    const unscheduled = classifyCardGanttItem(makeCard({ id: 'none' }), today);
    expect(unscheduled.kind).toBe('unscheduled');

    const { scheduled, unscheduled: unschedList } = partitionGanttItems(
      [
        rangeCard.card,
        startOnly.card,
        dueOnlyOverdue.card,
        unscheduled.card,
        makeCard({ id: 'deleted', deletedAt: '' }),
        makeCard({ id: 'archived', archived: true })
      ],
      today
    );
    expect(scheduled.map(i => i.card.id)).toEqual(['range', 'start-only', 'due-only']);
    expect(unschedList.map(i => i.card.id)).toEqual(['none']);

    expect(
      summarizeBoardScheduleStats(
        [
          rangeCard.card,
          startOnly.card,
          dueOnlyOverdue.card,
          unscheduled.card,
          makeCard({ id: 'deleted', deletedAt: '' }),
          makeCard({ id: 'archived', archived: true })
        ],
        today
      )
    ).toEqual({
      scheduledCount: 3,
      unscheduledCount: 1,
      overdueCount: 1
    });
  });

  it('computes timeline windows, grouped headers across scales, and bar geometry', () => {
    const today = '2026-12-02';
    const items = [
      classifyCardGanttItem(
        makeCard({
          id: 'cross-month',
          startDate: '2026-11-29',
          dueDate: '2026-12-05'
        }),
        today
      )
    ];

    const dayWin = computeGanttTimelineWindow(items, 'day', today);
    expect(dayWin.dayWidthPx).toBe(GANTT_SCALE_CONFIG.day.dayWidthPx);
    expect(dayWin.totalDays).toBeGreaterThanOrEqual(GANTT_SCALE_CONFIG.day.minSpanDays);
    expect(dayWin.days.some(d => d.isoDate === today && d.isToday)).toBe(true);
    expect(dayWin.groups.map(g => g.key)).toEqual(['2026-11', '2026-12']);
    expect(dayWin.groups.reduce((sum, g) => sum + g.widthPx, 0)).toBe(dayWin.totalWidthPx);

    const bar = computeGanttBarGeometry(items[0], dayWin);
    expect(bar).not.toBeNull();
    // 7-day span (Nov 29 .. Dec 5 inclusive) -> 7 * dayWidthPx - 4
    expect(bar!.widthPx).toBe(7 * dayWin.dayWidthPx - 4);

    const weekWin = computeGanttTimelineWindow(items, 'week', today);
    expect(weekWin.groups.length).toBeGreaterThanOrEqual(7);
    expect(weekWin.groups[0].label).toMatch(/^\d+\/\d+-\d+\/\d+$/);

    const monthWin = computeGanttTimelineWindow(items, 'month', today);
    expect(monthWin.totalDays).toBeGreaterThanOrEqual(120);
    expect(monthWin.groups.some(g => g.label === '2027年1月')).toBe(true);
  });

  it('calculates drag move/resize updates cleanly and rejects inverted schedule windows', () => {
    const today = '2026-12-02';
    const rangeItem = classifyCardGanttItem(
      makeCard({
        id: 'drag-range',
        startDate: '2026-12-02',
        dueDate: '2026-12-05'
      }),
      today
    );

    expect(computeDraggedScheduleUpdate(rangeItem, 3, 'move')).toEqual({
      ok: true,
      startDate: '2026-12-05',
      dueDate: '2026-12-08'
    });
    expect(computeDraggedScheduleUpdate(rangeItem, 2, 'start')).toEqual({
      ok: true,
      startDate: '2026-12-04'
    });
    expect(computeDraggedScheduleUpdate(rangeItem, 4, 'start')).toEqual({
      ok: false,
      error: '截止日期不能早于开始日期'
    });
    expect(computeDraggedScheduleUpdate(rangeItem, -4, 'end')).toEqual({
      ok: false,
      error: '截止日期不能早于开始日期'
    });

    const startOnlyItem = classifyCardGanttItem(
      makeCard({
        id: 'drag-start',
        startDate: '2026-12-02',
        startTime: '18:00'
      }),
      today
    );
    expect(computeDraggedScheduleUpdate(startOnlyItem, 3, 'end')).toEqual({
      ok: true,
      dueDate: '2026-12-05'
    });
    expect(computeDraggedScheduleUpdate(startOnlyItem, -1, 'end')).toEqual({
      ok: false,
      error: '截止日期不能早于开始日期'
    });

    const dueOnlyItem = classifyCardGanttItem(
      makeCard({
        id: 'drag-due',
        dueDate: '2026-12-10'
      }),
      today
    );
    expect(computeDraggedScheduleUpdate(dueOnlyItem, -4, 'start')).toEqual({
      ok: true,
      startDate: '2026-12-06'
    });
    expect(computeDraggedScheduleUpdate(dueOnlyItem, 1, 'start')).toEqual({
      ok: false,
      error: '截止日期不能早于开始日期'
    });
  });
});
