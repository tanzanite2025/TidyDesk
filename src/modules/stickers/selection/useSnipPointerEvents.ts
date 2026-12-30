import { useCallback, useEffect, useRef, type Dispatch, type PointerEvent } from 'react';
import { createAnnotationId } from '../annotations/types';
import type { ResizeHandle } from '../snipGeometry';
import type { SnipEditorAction, SnipInteraction } from './snipEditorReducer';

/** Only the drawing surface captures pointers. Toolbar buttons and textarea keep their native events. */
export function useSnipPointerEvents(interaction: SnipInteraction, dispatch: Dispatch<SnipEditorAction>) {
  const pendingMove = useRef<{ frame: number; action: SnipEditorAction } | null>(null);
  const cancelPendingMove = useCallback(() => {
    if (!pendingMove.current) return;
    window.cancelAnimationFrame(pendingMove.current.frame);
    pendingMove.current = null;
  }, []);
  useEffect(() => cancelPendingMove, [cancelPendingMove]);

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || interaction.kind === 'committing') return;
    cancelPendingMove();
    event.currentTarget.setPointerCapture(event.pointerId);
    const handle = (event.target as HTMLElement).dataset.resizeHandle as ResizeHandle | undefined;
    dispatch({
      type: 'pointer_down', handle, pointerId: event.pointerId,
      point: { x: event.clientX, y: event.clientY }, annotationId: createAnnotationId()
    });
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || (interaction.kind !== 'idle' && !('pointerId' in interaction))) return;
    const { pointerId, clientX, clientY, shiftKey } = event;
    const action: SnipEditorAction = { type: 'pointer_move', pointerId, point: { x: clientX, y: clientY }, shiftKey };
    if (pendingMove.current) {
      pendingMove.current.action = action;
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      const move = pendingMove.current;
      pendingMove.current = null;
      if (move) dispatch(move.action);
    });
    pendingMove.current = { frame, action };
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    // The final coordinates are authoritative even if the last animation frame never ran.
    cancelPendingMove();
    dispatch({
      type: 'pointer_up', pointerId: event.pointerId,
      point: { x: event.clientX, y: event.clientY }, shiftKey: event.shiftKey
    });
  }

  function cancelPointerGesture(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary) return;
    cancelPendingMove();
    dispatch({ type: 'pointer_cancel', pointerId: event.pointerId });
  }

  return {
    onPointerDown, onPointerMove, onPointerUp,
    onPointerCancel: cancelPointerGesture,
    onLostPointerCapture: cancelPointerGesture
  };
}
