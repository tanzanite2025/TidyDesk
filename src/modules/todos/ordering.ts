import type { TodoCard } from '../../types/todo';

export type DropPlacement = 'before' | 'after';

export interface QuickAdvanceTarget {
  targetColumnId: 'todo' | 'doing' | 'done';
  label: string;
  title: string;
}

/**
 * Compute the exact `beforeId` needed by `moveCard` when dropping `draggedCardId`
 * into `targetColumnId` either relative to a card (`before` / `after`) or at column tail.
 */
export function resolveDropBeforeId(params: {
  columnCards: TodoCard[];
  draggedCardId: string;
  draggedFromColumnId: string | undefined;
  targetColumnId: string;
  targetCardId?: string | null;
  placement?: DropPlacement;
}): { shouldMove: boolean; beforeId?: string } {
  const {
    columnCards,
    draggedCardId,
    draggedFromColumnId,
    targetColumnId,
    targetCardId,
    placement = 'before'
  } = params;

  const isSameColumn = draggedFromColumnId === targetColumnId;
  const currentIdx = isSameColumn ? columnCards.findIndex(c => c.id === draggedCardId) : -1;
  const remaining = columnCards.filter(c => c.id !== draggedCardId);

  let insertIdx = remaining.length;
  if (targetCardId) {
    if (targetCardId === draggedCardId) {
      return { shouldMove: false };
    }
    const targetIdx = remaining.findIndex(c => c.id === targetCardId);
    if (targetIdx < 0) {
      return { shouldMove: false };
    }
    insertIdx = placement === 'before' ? targetIdx : targetIdx + 1;
  }

  if (isSameColumn && currentIdx === insertIdx) {
    return { shouldMove: false };
  }

  const beforeId = remaining[insertIdx]?.id;
  return { shouldMove: true, beforeId };
}

/**
 * Map a column ID to its single-tap next workflow stage.
 */
export function resolveQuickAdvanceTarget(columnId: string): QuickAdvanceTarget | null {
  if (columnId === 'todo') {
    return { targetColumnId: 'doing', label: '开始', title: '推进到进行中' };
  }
  if (columnId === 'doing') {
    return { targetColumnId: 'done', label: '完成', title: '标记为已完成' };
  }
  if (columnId === 'done') {
    return { targetColumnId: 'todo', label: '重开', title: '重新回到待处理' };
  }
  return null;
}

export type SameColumnMoveDirection = 'up' | 'down' | 'top';

export interface SameColumnStepResult {
  shouldMove: boolean;
  beforeId?: string;
}

/**
 * Compute the `beforeId` argument for `moveCard` when nudging a card within its current column.
 */
export function resolveSameColumnStepBeforeId(params: {
  columnCards: ReadonlyArray<{ id: string }>;
  cardId: string;
  direction: SameColumnMoveDirection;
}): SameColumnStepResult {
  const { columnCards, cardId, direction } = params;
  const idx = columnCards.findIndex(item => item.id === cardId);
  if (idx < 0 || columnCards.length <= 1) {
    return { shouldMove: false };
  }

  if (direction === 'up') {
    if (idx === 0) {
      return { shouldMove: false };
    }
    return { shouldMove: true, beforeId: columnCards[idx - 1].id };
  }

  if (direction === 'down') {
    if (idx >= columnCards.length - 1) {
      return { shouldMove: false };
    }
    return { shouldMove: true, beforeId: columnCards[idx + 2]?.id };
  }

  if (idx === 0) {
    return { shouldMove: false };
  }
  return { shouldMove: true, beforeId: columnCards[0].id };
}

