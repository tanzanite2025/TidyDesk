import React, { useState } from 'react';
import { Archive, Plus } from 'lucide-react';
import type { TodoCard, TodoColumn } from '../../types/todo';
import {
  resolveDropBeforeId,
  resolveQuickAdvanceTarget,
  type DropPlacement
} from './ordering';
import { TodoCardTile } from './TodoCardTile';

interface TodoKanbanBoardProps {
  columns: TodoColumn[];
  cards: TodoCard[];
  cardsByColumn: Record<string, TodoCard[]>;
  filteredCardsByColumn: Record<string, TodoCard[]>;
  selectedCardId: string | null;
  isFiltered: boolean;
  isArchivingDone: boolean;
  onSelectCard: (cardId: string) => void;
  onCreateCardInColumn: (columnId: string) => void;
  onMoveCard: (input: { id: string; columnId: string; beforeId?: string }) => void;
  onArchiveDoneColumn: (rawColumnCount: number) => void;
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
  columns,
  cards,
  cardsByColumn,
  filteredCardsByColumn,
  selectedCardId,
  isFiltered,
  isArchivingDone,
  onSelectCard,
  onCreateCardInColumn,
  onMoveCard,
  onArchiveDoneColumn
}) => {
  const [draggingCardId, setDraggingCardId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    columnId: string;
    cardId: string | null;
    placement: DropPlacement;
  } | null>(null);

  const clearDragState = () => {
    setDraggingCardId(null);
    setDropTarget(null);
  };

  const commitReorderOrMove = (
    event: React.DragEvent,
    column: TodoColumn,
    targetCardId: string | null = null,
    placement: DropPlacement = 'before'
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const cardId = event.dataTransfer.getData('text/plain') || draggingCardId;
    clearDragState();
    if (!cardId) return;
    const sourceCard = cards.find(card => card.id === cardId);
    const columnCards = cardsByColumn[column.id] || [];
    const resolution = resolveDropBeforeId({
      columnCards,
      draggedCardId: cardId,
      draggedFromColumnId: sourceCard?.columnId,
      targetColumnId: column.id,
      targetCardId,
      placement
    });
    if (!resolution.shouldMove) return;
    onMoveCard({ id: cardId, columnId: column.id, beforeId: resolution.beforeId });
  };

  const handleCardDragOver = (
    event: React.DragEvent<HTMLDivElement>,
    columnId: string,
    targetCardId: string
  ) => {
    if (event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
    if (draggingCardId === targetCardId) {
      if (dropTarget?.cardId === targetCardId) setDropTarget(null);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const placement: DropPlacement =
      event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    if (
      dropTarget?.columnId !== columnId ||
      dropTarget?.cardId !== targetCardId ||
      dropTarget?.placement !== placement
    ) {
      setDropTarget({ columnId, cardId: targetCardId, placement });
    }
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
    <div className="mx-auto grid min-h-full w-full max-w-[1680px] grid-cols-3 gap-3.5">
      {columns.map(column => {
        const columnCards = filteredCardsByColumn[column.id] || [];
        const rawColumnCount = (cardsByColumn[column.id] || []).length;
        const accent = columnAccent(column.id);
        const isColumnTailDrop =
          dropTarget?.columnId === column.id && dropTarget.cardId === null;
        return (
          <section
            key={column.id}
            onDragOver={event => {
              if (event.dataTransfer?.types.includes('Files')) return;
              event.preventDefault();
              if (!isColumnTailDrop) {
                setDropTarget({ columnId: column.id, cardId: null, placement: 'after' });
              }
            }}
            onDrop={event => commitReorderOrMove(event, column, null, 'after')}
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
                <button
                  type="button"
                  onClick={() => onCreateCardInColumn(column.id)}
                  className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  title={`在「${column.title}」中新建任务`}
                >
                  <Plus size={13} />
                </button>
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
                      isDragging={card.id === draggingCardId}
                      dropIndicator={cardDropIndicator}
                      onSelect={() => onSelectCard(card.id)}
                      onDragStart={event => {
                        event.dataTransfer.setData('text/plain', card.id);
                        event.dataTransfer.effectAllowed = 'move';
                        setDraggingCardId(card.id);
                      }}
                      onDragOverCard={event => handleCardDragOver(event, column.id, card.id)}
                      onDropOnCard={event =>
                        commitReorderOrMove(
                          event,
                          column,
                          card.id,
                          dropTarget?.columnId === column.id && dropTarget.cardId === card.id
                            ? dropTarget.placement
                            : 'before'
                        )
                      }
                      onDragEnd={clearDragState}
                      onQuickAdvance={() => handleQuickAdvance(card.id, card.columnId)}
                    />
                  );
                })
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
};
