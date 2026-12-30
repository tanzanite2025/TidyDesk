import { useEffect, type Dispatch } from 'react';
import type { SnipOutputAction } from '../../../types/tidydesk-api';
import type { SnipEditorAction, SnipEditorState, SnipInteraction } from './snipEditorReducer';

interface SnipShortcutContext {
  phase: SnipInteraction['kind'];
  activeTool: SnipEditorState['activeTool'];
  hasSelectedAnnotation: boolean;
  hasAnnotations: boolean;
  defaultOutput: SnipOutputAction;
}

function getSnipShortcut(
  event: KeyboardEvent,
  context: SnipShortcutContext
): SnipEditorAction | 'cancel_snip' | null {
  const { phase, activeTool, hasSelectedAnnotation, hasAnnotations, defaultOutput } = context;
  const { key, shiftKey } = event;
  if (event.defaultPrevented || event.isComposing || phase === 'committing') return null;
  if (key === 'Escape') {
    const canDismiss = phase === 'idle' || (
      phase === 'ready' && !hasSelectedAnnotation && activeTool === 'select' && hasAnnotations
    );
    return canDismiss ? 'cancel_snip' : { type: 'escape' };
  }
  if (phase !== 'ready' && phase !== 'idle') return null;
  if (event.ctrlKey || event.metaKey) {
    switch (key.toLowerCase()) {
      case 'z': return { type: shiftKey ? 'redo' : 'undo' };
      case 'y': return { type: 'redo' };
      case 'a': return { type: 'select_all' };
      case 'c': return phase === 'ready' ? { type: 'export', output: 'copy' } : null;
    }
  }
  if (phase !== 'ready') return null;
  const step = shiftKey ? 10 : 1;
  switch (key) {
    case 'Backspace':
    case 'Delete': return hasSelectedAnnotation ? { type: 'delete_selected' } : null;
    case 'Enter': return { type: 'export', output: defaultOutput };
    case ' ': return activeTool === 'select' ? { type: 'export', output: defaultOutput } : null;
    case 'ArrowLeft': return { type: 'move_selection', delta: { x: -step, y: 0 } };
    case 'ArrowRight': return { type: 'move_selection', delta: { x: step, y: 0 } };
    case 'ArrowUp': return { type: 'move_selection', delta: { x: 0, y: -step } };
    case 'ArrowDown': return { type: 'move_selection', delta: { x: 0, y: step } };
    default: return null;
  }
}

export function useSnipKeyboardShortcuts(
  state: SnipEditorState,
  dispatch: Dispatch<SnipEditorAction>,
  defaultOutput: SnipOutputAction,
  cancelSnip: () => void
) {
  const phase = state.interaction.kind;
  const activeTool = state.activeTool;
  const hasSelectedAnnotation = state.selectedOpId !== null;
  const hasAnnotations = state.history.present.length > 0;
  useEffect(() => {
    const context = { phase, activeTool, hasSelectedAnnotation, hasAnnotations, defaultOutput };
    function handleSnipShortcut(event: KeyboardEvent) {
      const action = getSnipShortcut(event, context);
      if (!action) return;
      event.preventDefault();
      if (action === 'cancel_snip') cancelSnip();
      else dispatch(action);
    }
    window.addEventListener('keydown', handleSnipShortcut);
    return () => window.removeEventListener('keydown', handleSnipShortcut);
  }, [phase, activeTool, hasSelectedAnnotation, hasAnnotations, defaultOutput, dispatch, cancelSnip]);
}
