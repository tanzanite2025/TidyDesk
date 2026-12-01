import { describe, expect, it } from 'vitest';
import type { TodoCard } from '../../../types/todo';
import { localIsoDate } from '../dueAndAssignee';
import {
  collectBoardTags,
  EMPTY_TODO_FILTER,
  filterTodoCards,
  getTodoTagBadgeClass,
  hasActiveTodoFilter,
  normalizeTodoTags
} from '../tagsAndFilter';

function makeCard(overrides: Partial<TodoCard>): TodoCard {
  return {
    id: 'c1',
    boardId: 'b1',
    columnId: 'todo',
    title: '默认卡片',
    priority: 'normal',
    summaryText: '',
    content: '',
    tags: [],
    archived: false,
    createdAt: '100',
    updatedAt: '100',
    ...overrides
  };
}

describe('todo tags and board filter engine', () => {
  it('normalizes tags case-insensitively and caps at 8 items', () => {
    expect(normalizeTodoTags([])).toEqual([]);
    expect(
      normalizeTodoTags(['  前端 ', '', 'UI', 'ui', 'bug', 'a', 'b', 'c', 'd', 'e', 'f'])
    ).toEqual(['前端', 'UI', 'bug', 'a', 'b', 'c', 'd', 'e']);
  });

  it('produces deterministic light-mode classes and collects distinct board tags', () => {
    expect(getTodoTagBadgeClass('Urgent')).toBe(getTodoTagBadgeClass('urgent'));
    const cards = [
      makeCard({ id: '1', tags: ['发布', '前端'] }),
      makeCard({ id: '2', tags: ['后端', '前端'] }),
      makeCard({ id: '3', tags: ['历史'], archived: true }),
      makeCard({ id: '4', tags: ['已删'], deletedAt: '200' })
    ];
    expect(collectBoardTags(cards)).toEqual(['发布', '后端', '前端']);
  });

  it('filters cards by query tokens, priority, tag, and unread alerts', () => {
    const cards = [
      makeCard({
        id: '1',
        title: '上线 v0.0.12',
        content: '检查 Rust 单测',
        priority: 'urgent',
        tags: ['发布', '后端'],
        unreadMentionCount: 1
      }),
      makeCard({
        id: '2',
        title: '调整移动端配色',
        summaryText: 'TODO 亮色优化',
        priority: 'high',
        tags: ['UI']
      }),
      makeCard({
        id: '3',
        title: '例行清理',
        priority: 'low',
        unreadCommentCount: 2
      })
    ];

    expect(hasActiveTodoFilter(EMPTY_TODO_FILTER)).toBe(false);
    expect(filterTodoCards(cards, EMPTY_TODO_FILTER).map(c => c.id)).toEqual(['1', '2', '3']);

    expect(
      filterTodoCards(cards, { ...EMPTY_TODO_FILTER, query: 'rust 后端' }).map(c => c.id)
    ).toEqual(['1']);
    expect(
      filterTodoCards(cards, { ...EMPTY_TODO_FILTER, priority: 'high' }).map(c => c.id)
    ).toEqual(['2']);
    expect(
      filterTodoCards(cards, { ...EMPTY_TODO_FILTER, tag: 'ui' }).map(c => c.id)
    ).toEqual(['2']);
    expect(
      filterTodoCards(cards, { ...EMPTY_TODO_FILTER, onlyUnread: true }).map(c => c.id)
    ).toEqual(['1', '3']);

    const datedCards = [
      makeCard({ id: 'd1', columnId: 'todo', dueDate: localIsoDate(-1), assigneeId: 'u1' }),
      makeCard({ id: 'd2', columnId: 'doing', dueDate: localIsoDate(0), assigneeId: 'u2' }),
      makeCard({ id: 'd3', columnId: 'done', dueDate: localIsoDate(-2), assigneeId: 'u1' }),
      makeCard({ id: 'd4', columnId: 'todo', dueDate: localIsoDate(2), assigneeId: 'u1' })
    ];
    expect(
      filterTodoCards(datedCards, { ...EMPTY_TODO_FILTER, dueTodayOrOverdue: true }).map(c => c.id)
    ).toEqual(['d1', 'd2']);
    expect(
      filterTodoCards(datedCards, { ...EMPTY_TODO_FILTER, onlyAssignedToMe: true }, 'u1').map(
        c => c.id
      )
    ).toEqual(['d1', 'd3', 'd4']);
  });
});
