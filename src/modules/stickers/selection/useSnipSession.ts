import { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import { nativeClient } from '../../../native/native-client';
import type { SnipMonitorMeta, SnipOutputAction } from '../../../types/tidydesk-api';
import {
  exportAnnotatedSelectionPng,
  loadBackdropImageElement,
  uint8ArrayToBase64
} from '../annotations/compositor';
import type { AnnotationStyle, AnnotationTool } from '../annotations/types';
import { viewportRect } from '../snipGeometry';
import { createSnipEditorState, getVisibleSnipAnnotations, reduceSnipEditorState } from './snipEditorReducer';
import { useSnipKeyboardShortcuts } from './useSnipKeyboardShortcuts';
import { useSnipPointerEvents } from './useSnipPointerEvents';

interface SnipBackground {
  imageUrl: string;
  image: Promise<HTMLImageElement>;
  sessionId?: number;
  monitor?: SnipMonitorMeta | null;
}

/** Bridge native capture I/O to the editor. Only the reducer owns ongoing edits and history. */
export function useSnipSession() {
  const [editor, dispatch] = useReducer(reduceSnipEditorState, undefined, () => createSnipEditorState(viewportRect()));
  const { interaction, activeTool, history, style, targetKind, cursorPoint, selectedOpId } = editor;
  const [background, setBackground] = useState<SnipBackground | null>(null);
  const [backdropElement, setBackdropElement] = useState<HTMLImageElement | null>(null);
  const [bgError, setBgError] = useState<string | null>(null);
  const defaultConfirmAction: SnipOutputAction = targetKind === 'todo_card' ? 'attach_todo' : 'copy';

  const cancelSnip = useCallback(() => {
    if (!nativeClient.isAvailable()) return;
    void nativeClient.capture.cancelSnip().catch(error => {
      setBgError(error instanceof Error ? error.message : String(error));
    });
  }, []);

  const pointerEvents = useSnipPointerEvents(interaction, dispatch);
  useSnipKeyboardShortcuts(editor, dispatch, defaultConfirmAction, cancelSnip);

  useEffect(() => {
    const syncViewportSize = () => dispatch({ type: 'resize_viewport', viewport: viewportRect() });
    window.addEventListener('resize', syncViewportSize);
    return () => window.removeEventListener('resize', syncViewportSize);
  }, []);

  useEffect(() => {
    if (!nativeClient.isAvailable()) return;
    let generation = 0;
    let disposed = false;
    let unlisten: (() => void) | undefined;

    async function loadSnipBackground() {
      if (disposed) return;
      const request = ++generation;
      dispatch({ type: 'reset' });
      setBackground(null);
      setBackdropElement(null);
      setBgError(null);
      try {
        const result = await nativeClient.capture.getBackgroundImage();
        if (request !== generation) return;
        if (!result.success || !result.imageUrl) {
          throw new Error(result.error || '无法获取当前桌面截图，请取消后重试');
        }
        const image = loadBackdropImageElement(result.imageUrl);
        setBackground({
          imageUrl: result.imageUrl, image, monitor: result.monitor, sessionId: result.sessionId ?? undefined
        });
        dispatch({
          type: 'background_loaded', targetKind: result.targetKind ?? 'standard', initialRect: result.initialRect
        });
        const decoded = await image;
        if (request === generation) setBackdropElement(decoded);
      } catch (error) {
        if (request === generation) setBgError(error instanceof Error ? error.message : String(error));
      }
    }

    import('@tauri-apps/api/event')
      .then(api => api.listen('snip-reset', loadSnipBackground))
      .then(stopListening => {
        if (disposed) stopListening();
        else unlisten = stopListening;
      })
      .catch(error => console.error('[TIDYDESK] Failed to bind snip reset listener:', error));
    void loadSnipBackground();
    return () => {
      disposed = true;
      generation++;
      unlisten?.();
    };
  }, []);

  // Export the committed snapshot, never a second interpretation of a draft or a drag preview.
  useEffect(() => {
    if (interaction.kind !== 'committing') return;
    const { selection, output } = interaction;
    let cancelled = false;
    async function exportCommittedSelection() {
      if (!background) throw new Error('没有可用的桌面截图，无法完成输出');
      const hasAnnotations = history.present.length > 0;
      const viewport = viewportRect();
      let compositedPngBase64: string | undefined;
      if (hasAnnotations) {
        const backdropImage = await background.image;
        if (cancelled) return;
        const bytes = await exportAnnotatedSelectionPng({
          backdropImage, selection, viewport, ops: history.present
        });
        if (cancelled) return;
        compositedPngBase64 = uint8ArrayToBase64(bytes);
      }
      await nativeClient.capture.completeSnipSelection({
        ...selection, action: output, hasAnnotations, compositedPngBase64, sessionId: background.sessionId
      });
    }
    setBgError(null);
    void exportCommittedSelection().catch(error => {
      if (cancelled) return;
      setBgError(error instanceof Error ? error.message : String(error));
      dispatch({ type: 'export_failed' });
    });
    return () => { cancelled = true; };
  }, [background, history.present, interaction]);

  const renderedOps = useMemo(
    () => getVisibleSnipAnnotations(history.present, interaction),
    [history.present, interaction]
  );
  return {
    phase: interaction.kind,
    selection: interaction.selection,
    textDraft: interaction.kind === 'editing_text' ? interaction : null,
    viewportSize: editor.viewport,
    cursorPoint,
    bgImage: background?.imageUrl,
    backdropElement,
    bgError,
    targetKind,
    monitorMeta: background?.monitor,
    activeTool,
    style,
    history,
    renderedOps,
    selectedOpId,
    defaultConfirmAction,
    isDraggingSelection: ['selecting', 'moving', 'resizing'].includes(interaction.kind),
    isCapturing: interaction.kind === 'committing',
    pointerEvents,
    changeTextDraft: (value: string) => dispatch({ type: 'change_text', value }),
    commitTextDraft: () => dispatch({ type: 'commit_text' }),
    cancelTextDraft: () => dispatch({ type: 'cancel_text' }),
    selectTool: (tool: AnnotationTool) => dispatch({ type: 'select_tool', tool }),
    updateStyle: (patch: Partial<AnnotationStyle>) => dispatch({ type: 'update_style', patch }),
    undo: () => dispatch({ type: 'undo' }),
    redo: () => dispatch({ type: 'redo' }),
    clearAnnotations: () => dispatch({ type: 'clear' }),
    completeSelection: (output: SnipOutputAction) => dispatch({ type: 'export', output }),
    cancelSnip
  };
}
