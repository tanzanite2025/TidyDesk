import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Flag } from 'lucide-react';
import { diffCalendarDays } from './dueAndAssignee';
import {
  computeDraggedScheduleUpdate,
  computeGanttBarGeometry,
  type GanttClassifiedItem,
  type GanttDragEdge,
  type GanttTimelineWindow
} from './ganttLayout';

export const GANTT_ROW_HEIGHT_PX = 40;

interface TodoGanttBarRowProps {
  item: GanttClassifiedItem;
  timeline: GanttTimelineWindow;
  isSelected: boolean;
  onSelectCard: (cardId: string) => void;
  onCommitSchedule: (
    cardId: string,
    patch: { startDate?: string; dueDate?: string }
  ) => void;
  onScheduleRejected: (errorMessage: string) => void;
}

interface ActiveDragState {
  pointerId: number;
  startX: number;
  edge: GanttDragEdge;
  deltaDays: number;
  hasMovedBeyondThreshold: boolean;
}

function resolveBarPalette(columnId: string, isOverdue: boolean) {
  if (columnId === 'done') {
    return {
      rangeClass:
        'border-emerald-300/90 bg-emerald-100/90 text-emerald-900 hover:bg-emerald-200/80',
      startDotClass: 'bg-emerald-500',
      tailClass:
        'border-emerald-300 bg-gradient-to-r from-emerald-100/95 via-emerald-50/80 to-transparent text-emerald-900'
    };
  }
  if (isOverdue) {
    return {
      rangeClass:
        'border-rose-400 bg-rose-100 text-rose-900 ring-1 ring-rose-300/70 hover:bg-rose-200/80',
      startDotClass: 'bg-rose-500',
      tailClass:
        'border-rose-300 bg-gradient-to-r from-rose-100 via-rose-50/80 to-transparent text-rose-900'
    };
  }
  if (columnId === 'doing') {
    return {
      rangeClass:
        'border-amber-300 bg-amber-100 text-amber-950 hover:bg-amber-200/80',
      startDotClass: 'bg-amber-500',
      tailClass:
        'border-amber-300 bg-gradient-to-r from-amber-100 via-amber-50/80 to-transparent text-amber-950'
    };
  }
  return {
    rangeClass: 'border-sky-300 bg-sky-100 text-sky-950 hover:bg-sky-200/80',
    startDotClass: 'bg-sky-500',
    tailClass:
      'border-sky-300 bg-gradient-to-r from-sky-100 via-sky-50/80 to-transparent text-sky-950'
  };
}

function formatScheduleTooltip(item: GanttClassifiedItem): string {
  const startPart = item.startDate
    ? `${item.startDate}${item.startTime ? ` ${item.startTime}` : ''}`
    : '未设开始';
  const duePart = item.dueDate
    ? `${item.dueDate}${item.dueTime ? ` ${item.dueTime}` : ''}`
    : '未设截止';
  const suffix = item.isOverdue ? ' [已逾期]' : '';
  return `${item.card.title}\n排期：${startPart} → ${duePart}（${item.spanDays}天）${suffix}\n提示：可左右拖动平移，或拖拉左右边缘调整起止日期`;
}

/**
 * Renders a horizontal Gantt bar supporting move/resize pointer gestures snapped to calendar days.
 */
export const TodoGanttBarRow: React.FC<TodoGanttBarRowProps> = ({
  item,
  timeline,
  isSelected,
  onSelectCard,
  onCommitSchedule,
  onScheduleRejected
}) => {
  const [dragState, setDragState] = useState<ActiveDragState | null>(null);
  const dragStateRef = useRef<ActiveDragState | null>(null);
  dragStateRef.current = dragState;
  const latestPropsRef = useRef({
    item,
    onSelectCard,
    onCommitSchedule,
    onScheduleRejected
  });
  latestPropsRef.current = {
    item,
    onSelectCard,
    onCommitSchedule,
    onScheduleRejected
  };

  const baseGeometry = computeGanttBarGeometry(item, timeline);
  const hasActiveDrag = dragState !== null;

  useEffect(() => {
    if (!hasActiveDrag) return undefined;

    const handlePointerMove = (event: PointerEvent) => {
      const current = dragStateRef.current;
      if (!current || event.pointerId !== current.pointerId) return;
      const dx = event.clientX - current.startX;
      const moved = current.hasMovedBeyondThreshold || Math.abs(dx) >= 4;
      const nextDeltaDays = moved ? Math.round(dx / timeline.dayWidthPx) : 0;
      if (
        moved === current.hasMovedBeyondThreshold &&
        nextDeltaDays === current.deltaDays
      ) {
        return;
      }
      setDragState({
        ...current,
        hasMovedBeyondThreshold: moved,
        deltaDays: nextDeltaDays
      });
    };

    const finishDrag = (event: PointerEvent, cancelled: boolean) => {
      const current = dragStateRef.current;
      if (!current || event.pointerId !== current.pointerId) return;
      setDragState(null);

      if (cancelled) return;
      const {
        item: latestItem,
        onSelectCard: selectCard,
        onCommitSchedule: commitSchedule,
        onScheduleRejected: rejectSchedule
      } = latestPropsRef.current;
      if (!current.hasMovedBeyondThreshold) {
        selectCard(latestItem.card.id);
        return;
      }
      if (current.deltaDays === 0) return;

      const result = computeDraggedScheduleUpdate(
        latestItem,
        current.deltaDays,
        current.edge
      );
      if (!result.ok) {
        rejectSchedule(result.error);
        return;
      }
      commitSchedule(latestItem.card.id, {
        ...(result.startDate !== undefined ? { startDate: result.startDate } : {}),
        ...(result.dueDate !== undefined ? { dueDate: result.dueDate } : {})
      });
    };

    const handlePointerUp = (event: PointerEvent) => finishDrag(event, false);
    const handlePointerCancel = (event: PointerEvent) => finishDrag(event, true);

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
    };
  }, [hasActiveDrag, timeline.dayWidthPx]);

  if (!baseGeometry) return null;

  const isDragging = Boolean(dragState?.hasMovedBeyondThreshold);
  const deltaDays = dragState?.hasMovedBeyondThreshold ? dragState.deltaDays : 0;
  const edge = dragState?.edge ?? 'move';
  const dragResult =
    isDragging && deltaDays !== 0
      ? computeDraggedScheduleUpdate(item, deltaDays, edge)
      : null;

  const previewItem: GanttClassifiedItem =
    dragResult && dragResult.ok
      ? {
          ...item,
          kind:
            (dragResult.startDate ?? item.startDate) &&
            (dragResult.dueDate ?? item.dueDate)
              ? 'range'
              : item.kind,
          startDate: dragResult.startDate ?? item.startDate,
          dueDate: dragResult.dueDate ?? item.dueDate,
          anchorStartDate:
            dragResult.startDate ??
            item.anchorStartDate ??
            dragResult.dueDate ??
            item.anchorEndDate,
          anchorEndDate:
            dragResult.dueDate ??
            item.anchorEndDate ??
            dragResult.startDate ??
            item.anchorStartDate,
          spanDays: (() => {
            const s = dragResult.startDate ?? item.startDate;
            const d = dragResult.dueDate ?? item.dueDate;
            if (s && d) {
              return Math.max(1, diffCalendarDays(d, s) + 1);
            }
            return item.spanDays;
          })()
        }
      : item;

  const geometry = computeGanttBarGeometry(previewItem, timeline) ?? baseGeometry;
  const palette = resolveBarPalette(item.card.columnId, item.isOverdue);
  const tooltip = formatScheduleTooltip(item);
  const isConflictPreview = Boolean(dragResult && !dragResult.ok);

  const startBarGesture = (
    event: React.PointerEvent,
    gestureEdge: GanttDragEdge
  ) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    setDragState({
      pointerId: event.pointerId,
      startX: event.clientX,
      edge: gestureEdge,
      deltaDays: 0,
      hasMovedBeyondThreshold: false
    });
  };

  const stateRing = isConflictPreview
    ? 'ring-2 ring-rose-500 border-rose-500 bg-rose-100/95 text-rose-900 z-[15]'
    : isDragging
      ? 'ring-2 ring-sky-500 shadow-md z-[15] cursor-grabbing'
      : isSelected
        ? 'z-10 ring-2 ring-sky-500 ring-offset-1'
        : 'z-10';
  const showResizeHandles = geometry.widthPx >= 24;

  const previewLabel = (() => {
    if (!isDragging) return null;
    if (dragResult && !dragResult.ok) return dragResult.error;
    const s = previewItem.startDate?.slice(5);
    const d = previewItem.dueDate?.slice(5);
    if (s && d) return `${s} → ${d} (${previewItem.spanDays}天)`;
    if (s) return `开始 ${s}`;
    if (d) return `截止 ${d}`;
    return null;
  })();

  return (
    <div
      className="relative h-full w-full"
      style={{ height: `${GANTT_ROW_HEIGHT_PX}px` }}
    >
      <div
        role="button"
        tabIndex={0}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onSelectCard(item.card.id);
          }
        }}
        onPointerDown={event => startBarGesture(event, 'move')}
        title={tooltip}
        style={{
          left: `${geometry.leftPx}px`,
          width: `${geometry.widthPx}px`
        }}
        className={`group/bar absolute top-1/2 flex -translate-y-1/2 select-none items-center overflow-visible transition-colors ${
          geometry.kind === 'range'
            ? `h-7 rounded-md border px-2 text-[10px] font-semibold shadow-2xs ${palette.rangeClass}`
            : geometry.kind === 'start-only'
              ? `h-6 rounded-l-full border border-r-0 border-dashed pl-1.5 pr-2 text-[10px] font-semibold ${palette.tailClass}`
              : `h-6 rounded-md border border-dashed px-1.5 text-[10px] font-semibold ${palette.rangeClass}`
        } ${isDragging ? '' : 'cursor-grab'} ${stateRing}`}
      >
        {/* Left resize handle: adjust startDate */}
        {showResizeHandles && (
          <div
            onPointerDown={event => startBarGesture(event, 'start')}
            className="absolute top-0 bottom-0 left-0 z-20 w-2 cursor-ew-resize rounded-l hover:bg-sky-500/25"
            title="拖拽左边缘调整开始日期"
          />
        )}

        <div className="pointer-events-none flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
          {geometry.kind === 'range' && item.hasWindowConflict && (
            <AlertCircle size={11} className="shrink-0 text-rose-600" />
          )}
          {geometry.kind === 'start-only' && (
            <span className={`h-2 w-2 shrink-0 rounded-full ${palette.startDotClass}`} />
          )}
          {geometry.kind === 'due-only' && <Flag size={10} className="shrink-0" />}

          <span className="min-w-0 flex-1 truncate">
            {geometry.kind === 'range'
              ? item.card.title
              : geometry.kind === 'start-only'
                ? `起 ${previewItem.startDate?.slice(5)}${item.startTime ? ` ${item.startTime}` : ''}`
                : `止 ${previewItem.dueDate?.slice(5)}`}
          </span>

          {geometry.kind === 'range' && geometry.widthPx >= 96 && (
            <span className="shrink-0 font-mono text-[9px] opacity-75">
              {geometry.isSameDay && item.startTime && item.dueTime
                ? `${item.startTime}-${item.dueTime}`
                : `${previewItem.spanDays}天`}
            </span>
          )}
        </div>

        {/* Right resize handle: adjust or pull out dueDate */}
        {showResizeHandles && (
          <div
            onPointerDown={event => startBarGesture(event, 'end')}
            className="absolute top-0 right-0 bottom-0 z-20 w-2 cursor-ew-resize rounded-r hover:bg-sky-500/25"
            title={
              geometry.kind === 'start-only'
                ? '向右拖拽拉出截止日期'
                : '拖拽右边缘调整截止日期'
            }
          />
        )}

        {previewLabel && (
          <div
            className={`pointer-events-none absolute -top-7 left-0 z-20 whitespace-nowrap rounded-md px-2 py-0.5 text-[10px] font-bold shadow-md ${
              isConflictPreview
                ? 'bg-rose-600 text-white'
                : 'bg-slate-900 text-white'
            }`}
          >
            {previewLabel}
          </div>
        )}
      </div>
    </div>
  );
};
