import type { SnipOutputAction, SnipTargetKind } from '../../../types/tidydesk-api';
import {
  buildDrawingAnnotation,
  isDrawingLargeEnoughToCommit,
  type DrawingTool
} from '../annotations/annotationDrawing';
import {
  clearAnnotationHistory,
  commitAnnotationOp,
  createEmptyHistory,
  findTopmostAnnotationAtPoint,
  nextStepNumber,
  redoAnnotationHistory,
  replaceAnnotationOps,
  translateAnnotationOp,
  undoAnnotationHistory,
  type AnnotationHistoryState
} from '../annotations/history';
import {
  DEFAULT_ANNOTATION_STYLE,
  type AnnotationOp,
  type AnnotationStyle,
  type AnnotationTool
} from '../annotations/types';
import {
  centerPoint,
  clampRectToViewport,
  MIN_SNIP_SIZE,
  moveRectWithinViewport,
  pointInRect,
  rectFromPoints,
  resizeRectByHandle,
  viewportRect,
  type ResizeHandle,
  type SnipPoint,
  type SnipRect,
  type SnipViewportSize
} from '../snipGeometry';

type SnipGesture = { pointerId: number; start: SnipPoint; selection: SnipRect } & (
  | { kind: 'selecting'; previousSelection: SnipRect | null }
  | { kind: 'moving'; original: SnipRect }
  | { kind: 'resizing'; original: SnipRect; handle: ResizeHandle }
  | { kind: 'placing_text'; id: string }
  | { kind: 'annotating'; tool: DrawingTool; preview: AnnotationOp }
  | { kind: 'moving_annotation'; original: AnnotationOp; preview: AnnotationOp }
);

export type SnipInteraction =
  | { kind: 'idle'; selection: null }
  | { kind: 'ready'; selection: SnipRect }
  | SnipGesture
  | { kind: 'editing_text'; selection: SnipRect; id: string; position: SnipPoint; value: string }
  | { kind: 'committing'; selection: SnipRect; output: SnipOutputAction };

export interface SnipEditorState {
  interaction: SnipInteraction;
  viewport: SnipViewportSize;
  cursorPoint: SnipPoint;
  targetKind: SnipTargetKind;
  activeTool: AnnotationTool;
  style: AnnotationStyle;
  history: AnnotationHistoryState;
  selectedOpId: string | null;
}

export type SnipEditorAction =
  | { type: 'reset' }
  | { type: 'background_loaded'; targetKind: SnipTargetKind; initialRect?: SnipRect | null }
  | { type: 'resize_viewport'; viewport: SnipViewportSize }
  | { type: 'pointer_down'; pointerId: number; point: SnipPoint; annotationId: string; handle?: ResizeHandle }
  | { type: 'pointer_move' | 'pointer_up'; pointerId: number; point: SnipPoint; shiftKey: boolean }
  | { type: 'pointer_cancel'; pointerId: number }
  | { type: 'select_tool'; tool: AnnotationTool }
  | { type: 'update_style'; patch: Partial<AnnotationStyle> }
  | { type: 'change_text'; value: string }
  | { type: 'commit_text' | 'cancel_text' | 'clear' | 'undo' | 'redo' | 'delete_selected' }
  | { type: 'select_all' | 'escape' }
  | { type: 'move_selection'; delta: SnipPoint }
  | { type: 'export'; output: SnipOutputAction }
  | { type: 'export_failed' };

export function createSnipEditorState(viewport: SnipViewportSize): SnipEditorState {
  return {
    interaction: { kind: 'idle', selection: null },
    viewport,
    cursorPoint: centerPoint(viewport),
    targetKind: 'standard',
    activeTool: 'select',
    style: DEFAULT_ANNOTATION_STYLE,
    history: createEmptyHistory(),
    selectedOpId: null
  };
}

function hasUsableSelectionSize(rect: SnipRect): boolean {
  return rect.width >= MIN_SNIP_SIZE && rect.height >= MIN_SNIP_SIZE;
}

function finishTextEditing(state: SnipEditorState, disposition: 'commit' | 'discard'): SnipEditorState {
  const draft = state.interaction;
  if (draft.kind !== 'editing_text') return state;
  const interaction = { kind: 'ready' as const, selection: draft.selection };
  const text = draft.value.trimEnd();
  if (!text || disposition === 'discard') return { ...state, interaction };
  return {
    ...state,
    interaction,
    selectedOpId: draft.id,
    history: commitAnnotationOp(state.history, {
      type: 'text', id: draft.id, position: draft.position, text, style: state.style
    })
  };
}

function beginSnipGesture(
  state: SnipEditorState,
  action: Extract<SnipEditorAction, { type: 'pointer_down' }>
): SnipEditorState {
  const { point: start, pointerId, handle, annotationId: id } = action;
  const { selection } = state.interaction;
  if (state.interaction.kind === 'editing_text' || handle) {
    const finished = finishTextEditing(state, 'commit');
    if (!handle || !selection) return finished;
    return {
      ...finished, selectedOpId: null, cursorPoint: start,
      interaction: { kind: 'resizing', selection, original: selection, start, pointerId, handle }
    };
  }

  const { activeTool: tool, history, style } = state;
  if (!selection || !pointInRect(start, selection)) {
    if (selection && (history.present.length || tool !== 'select')) return state;
    return {
      ...state, selectedOpId: null, cursorPoint: start,
      interaction: {
        kind: 'selecting', start, pointerId, previousSelection: selection,
        selection: rectFromPoints(start, start)
      }
    };
  }

  const gesture = { start, pointerId, selection };
  if (tool === 'select') {
    const hit = findTopmostAnnotationAtPoint(history.present, start);
    return {
      ...state,
      selectedOpId: hit?.id ?? null,
      interaction: hit
        ? { ...gesture, kind: 'moving_annotation', original: hit, preview: hit }
        : { ...gesture, kind: 'moving', original: selection }
    };
  }
  if (tool === 'text') {
    // Place on release. The browser completes its native focus change before the editor exists.
    return { ...state, selectedOpId: null, interaction: { ...gesture, kind: 'placing_text', id } };
  }
  if (tool === 'step') {
    const radius = Math.max(12, Math.round(style.strokeWidth * 1.9 + 7));
    return {
      ...state, selectedOpId: id,
      history: commitAnnotationOp(history, {
        type: 'step', id, position: start, number: nextStepNumber(history.present), radius, style
      })
    };
  }
  const preview = buildDrawingAnnotation(tool, id, style, start, start, false);
  return { ...state, selectedOpId: null, interaction: { ...gesture, kind: 'annotating', tool, preview } };
}

function updateGesturePreview(
  gesture: SnipGesture,
  point: SnipPoint,
  shiftKey: boolean,
  viewport: SnipViewportSize
): SnipGesture {
  const { start } = gesture;
  const delta = { x: point.x - start.x, y: point.y - start.y };
  switch (gesture.kind) {
    case 'selecting':
      return { ...gesture, selection: clampRectToViewport(rectFromPoints(start, point), viewport) };
    case 'moving':
      return { ...gesture, selection: moveRectWithinViewport(gesture.original, delta, viewport) };
    case 'resizing':
      return { ...gesture, selection: resizeRectByHandle(gesture.original, gesture.handle, delta, viewport) };
    case 'moving_annotation':
      return { ...gesture, preview: translateAnnotationOp(gesture.original, delta.x, delta.y) };
    case 'annotating': {
      const { tool, preview } = gesture;
      return {
        ...gesture,
        preview: buildDrawingAnnotation(tool, preview.id, preview.style, start, point, shiftKey, preview)
      };
    }
    case 'placing_text':
      return gesture;
  }
}

/** Drag previews never enter history. Release and rendering both use this projection. */
export function getVisibleSnipAnnotations(ops: AnnotationOp[], interaction: SnipInteraction): AnnotationOp[] {
  if (interaction.kind === 'annotating') return [...ops, interaction.preview];
  if (interaction.kind === 'moving_annotation') {
    return ops.map(op => op.id === interaction.original.id ? interaction.preview : op);
  }
  return ops;
}

function finishSnipGesture(state: SnipEditorState, gesture: SnipGesture, point: SnipPoint): SnipEditorState {
  const { selection, start } = gesture;
  const ready = { kind: 'ready' as const, selection };
  switch (gesture.kind) {
    case 'placing_text':
      return {
        ...state,
        interaction: pointInRect(point, selection)
          ? { kind: 'editing_text', selection, id: gesture.id, position: start, value: '' }
          : ready
      };
    case 'selecting':
      if (!hasUsableSelectionSize(selection)) {
        return { ...state, interaction: { kind: 'idle', selection: null } };
      }
      return {
        ...state,
        interaction: state.targetKind === 'auto_copy'
          ? { kind: 'committing', selection, output: 'copy' }
          : ready
      };
    case 'moving_annotation':
      if (Math.hypot(point.x - start.x, point.y - start.y) < 2) return { ...state, interaction: ready };
      return {
        ...state, interaction: ready,
        history: replaceAnnotationOps(state.history, getVisibleSnipAnnotations(state.history.present, gesture))
      };
    case 'annotating':
      return {
        ...state, interaction: ready,
        history: isDrawingLargeEnoughToCommit(gesture.preview)
          ? commitAnnotationOp(state.history, gesture.preview)
          : state.history
      };
    case 'moving':
    case 'resizing':
      return { ...state, interaction: ready };
  }
}

function cancelSnipGesture(state: SnipEditorState, gesture: SnipGesture): SnipEditorState {
  const selection = gesture.kind === 'selecting' ? gesture.previousSelection
    : gesture.kind === 'resizing' || gesture.kind === 'moving' ? gesture.original
    : gesture.selection;
  return {
    ...state,
    interaction: selection ? { kind: 'ready', selection } : { kind: 'idle', selection: null }
  };
}

export function reduceSnipEditorState(state: SnipEditorState, action: SnipEditorAction): SnipEditorState {
  const { interaction, viewport, history, selectedOpId } = state;
  const { selection } = interaction;
  if (action.type === 'reset') return createSnipEditorState(viewport);
  if (action.type === 'resize_viewport') return { ...state, viewport: action.viewport };
  if (action.type === 'background_loaded') {
    const initial = action.targetKind === 'custom_repeat' && action.initialRect
      ? clampRectToViewport(action.initialRect, viewport) : null;
    return {
      ...state, targetKind: action.targetKind,
      interaction: interaction.kind === 'idle' && initial && hasUsableSelectionSize(initial)
        ? { kind: 'ready', selection: initial } : interaction
    };
  }

  if (interaction.kind === 'committing') {
    return action.type === 'export_failed'
      ? { ...state, interaction: { kind: 'ready', selection: interaction.selection } }
      : state;
  }

  if ('pointerId' in interaction) {
    if (action.type === 'escape') return cancelSnipGesture(state, interaction);
    if (!('pointerId' in action) || action.pointerId !== interaction.pointerId) return state;
    if (action.type === 'pointer_cancel') return cancelSnipGesture(state, interaction);
    if (action.type === 'pointer_down') return state;
    const preview = updateGesturePreview(interaction, action.point, action.shiftKey, viewport);
    return action.type === 'pointer_up'
      ? finishSnipGesture(state, preview, action.point)
      : { ...state, cursorPoint: action.point, interaction: preview };
  }

  switch (action.type) {
    case 'pointer_down':
      return beginSnipGesture(state, action);
    case 'pointer_move':
      return interaction.kind === 'idle' ? { ...state, cursorPoint: action.point } : state;
    case 'change_text':
      return interaction.kind === 'editing_text'
        ? { ...state, interaction: { ...interaction, value: action.value } } : state;
    case 'commit_text':
      return finishTextEditing(state, 'commit');
    case 'cancel_text':
      return finishTextEditing(state, 'discard');
    case 'select_tool':
      return { ...finishTextEditing(state, 'commit'), activeTool: action.tool, selectedOpId: null };
    case 'update_style':
      return { ...state, style: { ...state.style, ...action.patch } };
    case 'clear':
      return {
        ...finishTextEditing(state, 'discard'), selectedOpId: null,
        history: clearAnnotationHistory(history)
      };
    case 'undo':
      return { ...state, selectedOpId: null, history: undoAnnotationHistory(history) };
    case 'redo':
      return { ...state, selectedOpId: null, history: redoAnnotationHistory(history) };
    case 'delete_selected':
      if (!selectedOpId) return state;
      return {
        ...state, selectedOpId: null,
        history: replaceAnnotationOps(history, history.present.filter(op => op.id !== selectedOpId))
      };
    case 'select_all':
      if (interaction.kind === 'editing_text') return state;
      return { ...state, interaction: { kind: 'ready', selection: viewportRect(viewport) } };
    case 'move_selection':
      if (interaction.kind !== 'ready') return state;
      return {
        ...state,
        interaction: { kind: 'ready', selection: moveRectWithinViewport(interaction.selection, action.delta, viewport) }
      };
    case 'escape':
      if (interaction.kind === 'editing_text') return finishTextEditing(state, 'discard');
      if (selectedOpId) return { ...state, selectedOpId: null };
      if (state.activeTool !== 'select') return { ...state, activeTool: 'select' };
      if (selection && !history.present.length) return { ...state, interaction: { kind: 'idle', selection: null } };
      return state;
    case 'export':
      if (!selection) return state;
      return {
        ...finishTextEditing(state, 'commit'),
        interaction: { kind: 'committing', selection, output: action.output }
      };
    default:
      // A release, lost capture or export failure can arrive after a reset.
      return state;
  }
}
