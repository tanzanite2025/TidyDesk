import { describe, expect, it } from 'vitest';
import type { TodoCard } from '../../../types/todo';
import { compareCardsByPosition, computePositionForColumn } from '../../../native/web-http-helpers';
import {
  resolveDropBeforeId,
  resolveQuickAdvanceTarget,
  resolveSameColumnStepBeforeId
} from '../ordering';

function makeCard(id: string, columnId = 'todo', position = '000G'): TodoCard {
  return {
    id,
    boardId: 'b1',
    columnId,
    title: id,
    priority: 'normal',
    position,
    tags: [],
    archived: false,
    createdAt: '100',
    updatedAt: '100'
  };
}

describe('todo ordering and quick-advance helpers', () => {
  it('resolves same-column drag drops accurately and avoids redundant moves', () => {
    const columnCards = [makeCard('A'), makeCard('B'), makeCard('C')];

    // Drag A before B -> already right before B -> no-op
    expect(
      resolveDropBeforeId({
        columnCards,
        draggedCardId: 'A',
        draggedFromColumnId: 'todo',
        targetColumnId: 'todo',
        targetCardId: 'B',
        placement: 'before'
      })
    ).toEqual({ shouldMove: false });

    // Drag A after B -> should insert before C
    expect(
      resolveDropBeforeId({
        columnCards,
        draggedCardId: 'A',
        draggedFromColumnId: 'todo',
        targetColumnId: 'todo',
        targetCardId: 'B',
        placement: 'after'
      })
    ).toEqual({ shouldMove: true, beforeId: 'C' });

    // Drag A to column tail -> beforeId undefined
    expect(
      resolveDropBeforeId({
        columnCards,
        draggedCardId: 'A',
        draggedFromColumnId: 'todo',
        targetColumnId: 'todo',
        targetCardId: null
      })
    ).toEqual({ shouldMove: true, beforeId: undefined });

    // Drag C before A -> beforeId 'A'
    expect(
      resolveDropBeforeId({
        columnCards,
        draggedCardId: 'C',
        draggedFromColumnId: 'todo',
        targetColumnId: 'todo',
        targetCardId: 'A',
        placement: 'before'
      })
    ).toEqual({ shouldMove: true, beforeId: 'A' });

    // Drag C to column tail -> already last -> no-op
    expect(
      resolveDropBeforeId({
        columnCards,
        draggedCardId: 'C',
        draggedFromColumnId: 'todo',
        targetColumnId: 'todo'
      })
    ).toEqual({ shouldMove: false });
  });

  it('resolves cross-column drops at top/middle/tail slots', () => {
    const targetColumn = [makeCard('X', 'doing'), makeCard('Y', 'doing')];
    expect(
      resolveDropBeforeId({
        columnCards: targetColumn,
        draggedCardId: 'A',
        draggedFromColumnId: 'todo',
        targetColumnId: 'doing',
        targetCardId: 'X',
        placement: 'before'
      })
    ).toEqual({ shouldMove: true, beforeId: 'X' });

    expect(
      resolveDropBeforeId({
        columnCards: targetColumn,
        draggedCardId: 'A',
        draggedFromColumnId: 'todo',
        targetColumnId: 'doing',
        targetCardId: 'Y',
        placement: 'after'
      })
    ).toEqual({ shouldMove: true, beforeId: undefined });
  });

  it('maps quick-advance transitions cleanly across columns', () => {
    expect(resolveQuickAdvanceTarget('todo')?.targetColumnId).toBe('doing');
    expect(resolveQuickAdvanceTarget('doing')?.targetColumnId).toBe('done');
    expect(resolveQuickAdvanceTarget('done')?.targetColumnId).toBe('todo');
    expect(resolveQuickAdvanceTarget('custom')).toBeNull();
  });

  it('computes mobile/web HTTP positions cleanly for midpoint and tail moves', () => {
    const cards = [
      makeCard('A', 'todo', '000G'),
      makeCard('B', 'todo', '000GV'),
      makeCard('C', 'todo', '000GV5')
    ];

    const mid = computePositionForColumn(cards, 'todo', 'C', {
      mode: 'append',
      excludeCardId: 'A'
    });
    expect(mid > '000GV').toBe(true);
    expect(mid < '000GV5').toBe(true);

    const appended = computePositionForColumn(cards, 'todo', undefined, {
      mode: 'append',
      excludeCardId: 'A'
    });
    const reordered = [
      { ...cards[0], position: appended },
      cards[1],
      cards[2]
    ].sort(compareCardsByPosition);
    expect(reordered.map(c => c.id)).toEqual(['B', 'C', 'A']);
  });

  it('resolves same-column step reordering (up / down / top) for touch buttons', () => {
    const columnCards = [makeCard('A'), makeCard('B'), makeCard('C')];

    // Up from middle -> insert before previous card
    expect(
      resolveSameColumnStepBeforeId({ columnCards, cardId: 'B', direction: 'up' })
    ).toEqual({ shouldMove: true, beforeId: 'A' });
    expect(
      resolveSameColumnStepBeforeId({ columnCards, cardId: 'C', direction: 'up' })
    ).toEqual({ shouldMove: true, beforeId: 'B' });
    // Up from head -> no-op
    expect(
      resolveSameColumnStepBeforeId({ columnCards, cardId: 'A', direction: 'up' })
    ).toEqual({ shouldMove: false });

    // Down from head -> insert before third card
    expect(
      resolveSameColumnStepBeforeId({ columnCards, cardId: 'A', direction: 'down' })
    ).toEqual({ shouldMove: true, beforeId: 'C' });
    // Down from second-to-last -> beforeId undefined (tail)
    expect(
      resolveSameColumnStepBeforeId({ columnCards, cardId: 'B', direction: 'down' })
    ).toEqual({ shouldMove: true, beforeId: undefined });
    // Down from tail -> no-op
    expect(
      resolveSameColumnStepBeforeId({ columnCards, cardId: 'C', direction: 'down' })
    ).toEqual({ shouldMove: false });

    // Top from non-head -> insert before head; from head -> no-op
    expect(
      resolveSameColumnStepBeforeId({ columnCards, cardId: 'C', direction: 'top' })
    ).toEqual({ shouldMove: true, beforeId: 'A' });
    expect(
      resolveSameColumnStepBeforeId({ columnCards, cardId: 'A', direction: 'top' })
    ).toEqual({ shouldMove: false });

    // Unknown or single-card -> no-op
    expect(
      resolveSameColumnStepBeforeId({ columnCards, cardId: 'missing', direction: 'up' })
    ).toEqual({ shouldMove: false });
    expect(
      resolveSameColumnStepBeforeId({ columnCards: [makeCard('A')], cardId: 'A', direction: 'down' })
    ).toEqual({ shouldMove: false });
  });
});
