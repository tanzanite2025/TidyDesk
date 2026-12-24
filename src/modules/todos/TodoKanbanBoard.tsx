import React, { useEffect, useRef, useState } from 'react';
import { Archive, Plus } from 'lucide-react';
import type { TodoCard, TodoColumn } from '../../types/todo';
import {
  resolveDropBeforeId,
  resolveQuickAdvanceTarget,
  type DropPlacement
} from './ordering';
import { TodoCardProjectMoveContextMenu } from './TodoCardProjectMoveContextMenu';
import { resolveTodoCardProjectId, type TodoProjectGroup } from './todoProjectGroupStorage';
import { TodoCardTile } from './TodoCardTile';

interface TodoKanbanBoardProps {
  projects: TodoProjectGroup[];
  workspaceDefaultProjectId: string | null;
  changeTodoCardProject: (cardId: string, targetProjectId: string | null) => Promise<boolean>;
  columns: TodoColumn[];
  cards: TodoCard[];
  cardsByColumn: Record<string, TodoCard[]>;
  projectScopedCardsByColumn: Record<string, TodoCard[]>;
  filteredCardsByColumn: Record<string, TodoCard[]>;
  selectedCardId: string | null;
  isFiltered: boolean;
  isArchivingDone: boolean;
  onSelectCard: (cardId: string) => void;
  onCreateCardInColumn: (columnId: string) => void;
  onMoveCard: (input: { id: string; columnId: string; beforeId?: string }) => void;
  onArchiveDoneColumn: (rawColumnCount: number) => void;
}

interface KanbanDropTarget {
  columnId: string;
  cardId: string | null;
  placement: DropPlacement;
}

interface KanbanPointerGesture {
  cardId: string;
  pointerId: number;
  startX: number;
  startY: number;
  hasMovedBeyondThreshold: boolean;
}

function resolveKanbanDropTargetAtPointer(
  clientX: number,
  clientY: number,
  draggedCardId: string
): KanbanDropTarget | null {
  const elementUnderPointer = document.elementFromPoint(clientX, clientY);
  const columnElement = elementUnderPointer?.closest<HTMLElement>('[data-kanban-column-id]');
  if (!columnElement?.closest('[data-todo-kanban-board]')) return null;

  const columnId = columnElement.dataset.kanbanColumnId;
  if (!columnId) return null;

  const cardElement = elementUnderPointer?.closest<HTMLElement>('[data-kanban-card-id]');
  const cardId = cardElement?.dataset.kanbanCardId || null;
  if (cardId === draggedCardId) return null;

  if (!cardElement) {
    return { columnId, cardId: null, placement: 'after' };
  }

  const cardBounds = cardElement.getBoundingClientRect();
  return {
    columnId,
    cardId,
    placement: clientY < cardBounds.top + cardBounds.height / 2 ? 'before' : 'after'
  };
}

function columnAccent(columnId: string) {
  if (columnId === 'doing') {
    return {
      border: 'border-amber-200/80',
      dot: 'bg-amber-500',
      count: 'bg-amber-50 text-amber-700',
      drop: 'bg-amber-50/70 ring-amber-300/80'
    };
  }
  if (columnId === 'done') {
    return {
      border: 'border-emerald-200/80',
      dot: 'bg-emerald-500',
      count: 'bg-emerald-50 text-emerald-700',
      drop: 'bg-emerald-50/70 ring-emerald-300/80'
    };
  }
  return {
    border: 'border-sky-200/80',
    dot: 'bg-sky-500',
    count: 'bg-sky-50 text-sky-700',
    drop: 'bg-sky-50/70 ring-sky-300/80'
  };
}

/**
 * Three-column Kanban board view extracted from TodoPanel to cleanly decouple layout from Gantt view.
 */
export const TodoKanbanBoard: React.FC<TodoKanbanBoardProps> = ({
  projects,
  workspaceDefaultProjectId,
  changeTodoCardProject,
  columns,
  cards,
  cardsByColumn,
  projectScopedCardsByColumn,
  filteredCardsByColumn,
  selectedCardId,
  isFiltered,
  isArchivingDone,
  onSelectCard,
  onCreateCardInColumn,
  onMoveCard,
  onArchiveDoneColumn
}) => {
  const [projectMenu, setProjectMenu] = useState<{ cardId: string; x: number; y: number } | null>(null);
  const closeProjectMenu = React.useCallback(() => setProjectMenu(null), []);
  const projectMenuCard = projectMenu && cards.find(card => card.id === projectMenu.cardId);
  const [pointerGesture, setPointerGesture] = useState<KanbanPointerGesture | null>(null);
  const [dropTarget, setDropTarget] = useState<KanbanDropTarget | null>(null);
  const pointerGestureRef = useRef<KanbanPointerGesture | null>(null);
  const suppressNextCardClickRef = useRef(false);
  const latestBoardStateRef = useRef({ cards, cardsByColumn, onMoveCard });
  pointerGestureRef.current = pointerGesture;
  latestBoardStateRef.current = { cards, cardsByColumn, onMoveCard };

  const clearDragState = () => {
    pointerGestureRef.current = null;
    setPointerGesture(null);
    setDropTarget(null);
  };

  const isPointerGestureActive = pointerGesture !== null;

  useEffect(() => {
    if (!isPointerGestureActive) return undefined;

    const updateDropTarget = (clientX: number, clientY: number, cardId: string) => {
      const nextTarget = resolveKanbanDropTargetAtPointer(clientX, clientY, cardId);
      setDropTarget(previousTarget => {
        if (
          previousTarget?.columnId === nextTarget?.columnId &&
          previousTarget?.cardId === nextTarget?.cardId &&
          previousTarget?.placement === nextTarget?.placement
        ) {
          return previousTarget;
        }
        return nextTarget;
      });
    };

    const handlePointerMove = (event: PointerEvent) => {
      const currentGesture = pointerGestureRef.current;
      if (!currentGesture || event.pointerId !== currentGesture.pointerId) return;

      const distanceX = event.clientX - currentGesture.startX;
      const distanceY = event.clientY - currentGesture.startY;
      const hasMovedBeyondThreshold =
        currentGesture.hasMovedBeyondThreshold || Math.hypot(distanceX, distanceY) >= 6;

      if (hasMovedBeyondThreshold !== currentGesture.hasMovedBeyondThreshold) {
        const nextGesture = { ...currentGesture, hasMovedBeyondThreshold };
        pointerGestureRef.current = nextGesture;
        setPointerGesture(nextGesture);
      }

      if (!hasMovedBeyondThreshold) return;
      event.preventDefault();
      updateDropTarget(event.clientX, event.clientY, currentGesture.cardId);
    };

    const finishPointerGesture = (event: PointerEvent, wasCancelled: boolean) => {
      const currentGesture = pointerGestureRef.current;
      if (!currentGesture || event.pointerId !== currentGesture.pointerId) return;

      clearDragState();
      if (wasCancelled || !currentGesture.hasMovedBeyondThreshold) return;

      suppressNextCardClickRef.current = true;
      window.setTimeout(() => {
        suppressNextCardClickRef.current = false;
      }, 0);

      const target = resolveKanbanDropTargetAtPointer(
        event.clientX,
        event.clientY,
        currentGesture.cardId
      );
      if (!target) return;

      const latestBoardState = latestBoardStateRef.current;
      const sourceCard = latestBoardState.cards.find(card => card.id === currentGesture.cardId);
      const columnCards = latestBoardState.cardsByColumn[target.columnId] || [];
      const resolution = resolveDropBeforeId({
        columnCards,
        draggedCardId: currentGesture.cardId,
        draggedFromColumnId: sourceCard?.columnId,
        targetColumnId: target.columnId,
        targetCardId: target.cardId,
        placement: target.placement
      });
      if (!resolution.shouldMove) return;

      latestBoardState.onMoveCard({
        id: currentGesture.cardId,
        columnId: target.columnId,
        beforeId: resolution.beforeId
      });
    };

    const handlePointerUp = (event: PointerEvent) => finishPointerGesture(event, false);
    const handlePointerCancel = (event: PointerEvent) => finishPointerGesture(event, true);
    const handleWindowBlur = () => clearDragState();

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [isPointerGestureActive]);

  const handleCardPointerDown = (event: React.PointerEvent<HTMLDivElement>, cardId: string) => {
    if (event.button !== 0 || event.isPrimary === false) return;
    if (event.target instanceof Element && event.target.closest('button, a, input, textarea, select')) {
      return;
    }

    const nextGesture: KanbanPointerGesture = {
      cardId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      hasMovedBeyondThreshold: false
    };
    pointerGestureRef.current = nextGesture;
    setPointerGesture(nextGesture);
  };

  const handleQuickAdvance = (cardId: string, currentColumnId: string) => {
    const advance = resolveQuickAdvanceTarget(currentColumnId);
    if (!advance) return;
    const targetHeadId = (cardsByColumn[advance.targetColumnId] || [])[0]?.id;
    onMoveCard({
      id: cardId,
      columnId: advance.targetColumnId,
      beforeId: targetHeadId
    });
  };

  return (
    <div
      data-todo-kanban-board
      className="mx-auto grid min-h-full w-full max-w-[1680px] grid-cols-3 gap-3.5"
    >
      {projectMenu && projectMenuCard && (
        <TodoCardProjectMoveContextMenu
          currentProjectId={resolveTodoCardProjectId(projectMenuCard, workspaceDefaultProjectId)} projects={projects} anchor={projectMenu}
          onClose={closeProjectMenu} onMove={targetProjectId => {
            closeProjectMenu();
            void changeTodoCardProject(projectMenuCard.id, targetProjectId);
          }}
        />
      )}
      {columns.map(column => {
        const columnCards = filteredCardsByColumn[column.id] || [];
        const rawColumnCount = (projectScopedCardsByColumn[column.id] || []).length;
        const accent = columnAccent(column.id);
        const isColumnTailDrop =
          dropTarget?.columnId === column.id && dropTarget.cardId === null;
        return (
          <section
            key={column.id}
            data-kanban-column-id={column.id}
            className={`flex min-w-0 flex-col rounded-xl border transition-colors ${accent.border} ${
              isColumnTailDrop ? `ring-2 ${accent.drop}` : 'bg-white/80'
            } shadow-sm`}
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-3.5 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <span className={`h-2 w-2 shrink-0 rounded-full ${accent.dot}`} />
                <div className="truncate text-[12px] font-bold text-slate-800">{column.title}</div>
              </div>
              <div className="flex items-center gap-1.5">
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold ${accent.count}`}
                >
                  {isFiltered && columnCards.length !== rawColumnCount
                    ? `${columnCards.length}/${rawColumnCount}`
                    : columnCards.length}
                </span>
                {column.id === 'done' && rawColumnCount > 0 && (
                  <button
                    type="button"
                    disabled={isArchivingDone}
                    onClick={() => onArchiveDoneColumn(rawColumnCount)}
                    className="rounded p-0.5 text-emerald-600 hover:bg-emerald-50 hover:text-emerald-700 disabled:opacity-45"
                    title={`归档全部已完成待办 (${rawColumnCount})`}
                  >
                    <Archive size={13} />
                  </button>
                )}
              </div>
            </div>
            <div className="flex-1 space-y-2.5 p-2.5">
              {columnCards.length === 0 && isFiltered && rawColumnCount > 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-3 py-6 text-center text-[11px] text-slate-400">
                  无匹配卡片
                </div>
              ) : (
                columnCards.map(card => {
                  const cardDropIndicator =
                    dropTarget?.columnId === column.id && dropTarget.cardId === card.id
                      ? dropTarget.placement
                      : null;
                  return (
                    <TodoCardTile
                      key={card.id}
                      card={card}
                      isSelected={card.id === selectedCardId}
                      isDragging={
                        card.id === pointerGesture?.cardId &&
                        pointerGesture.hasMovedBeyondThreshold
                      }
                      onContextMenu={event => {
                        event.preventDefault();
                        setProjectMenu({ cardId: card.id, x: event.clientX, y: event.clientY });
                      }}
                      pointerDragEnabled
                      onPointerDown={event => handleCardPointerDown(event, card.id)}
                      dropIndicator={cardDropIndicator}
                      onSelect={() => {
                        if (suppressNextCardClickRef.current) {
                          suppressNextCardClickRef.current = false;
                          return;
                        }
                        onSelectCard(card.id);
                      }}
                      onQuickAdvance={() => handleQuickAdvance(card.id, card.columnId)}
                    />
                  );
                })
              )}
              <button
                type="button"
                onClick={() => onCreateCardInColumn(column.id)}
                aria-label={`在「${column.title}」中新建任务`}
                title={`在「${column.title}」中新建任务`}
                className="mt-1 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-sky-200 bg-sky-50/45 text-[11px] font-semibold text-sky-600 transition-colors hover:border-sky-400 hover:bg-sky-100 hover:text-sky-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                <Plus size={16} strokeWidth={2.25} />
                <span>新建任务</span>
              </button>
            </div>
          </section>
        );
      })}
    </div>
  );
};
