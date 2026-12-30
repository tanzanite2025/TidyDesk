import { describe, expect, it } from 'vitest';
import {
  createSnipEditorState,
  getVisibleSnipAnnotations,
  reduceSnipEditorState,
  type SnipEditorAction,
  type SnipEditorState
} from './snipEditorReducer';

const viewport = { width: 1280, height: 720 };
const start = { x: 120, y: 80 };
const end = { x: 700, y: 400 };
const pointerDown = { type: 'pointer_down', pointerId: 1, point: start, annotationId: 'text-1' } as const;
const pointerUp = { type: 'pointer_up', pointerId: 1, point: start, shiftKey: false } as const;

function applyEditorActions(state: SnipEditorState, ...actions: SnipEditorAction[]) {
  return actions.reduce(reduceSnipEditorState, state);
}

function selectTextTool() {
  return applyEditorActions(createSnipEditorState(viewport), { type: 'select_all' }, { type: 'select_tool', tool: 'text' });
}

function editText(value: string) {
  return applyEditorActions(selectTextTool(), pointerDown, pointerUp, { type: 'change_text', value });
}

describe('screenshot text editing lifecycle', () => {
  it('waits for the matching pointer release and ignores subsequent capture loss', () => {
    const placing = reduceSnipEditorState(selectTextTool(), pointerDown);
    expect(placing.interaction.kind).toBe('placing_text');
    expect(reduceSnipEditorState(placing, { ...pointerUp, pointerId: 2 })).toBe(placing);
    const editing = applyEditorActions(placing, pointerUp, { type: 'pointer_cancel', pointerId: 1 });
    expect(editing.interaction).toMatchObject({ kind: 'editing_text', position: start, value: '' });
    const cancelled = applyEditorActions(placing, { type: 'pointer_cancel', pointerId: 1 }, pointerUp);
    expect(cancelled.interaction.kind).toBe('ready');
  });

  it.each<SnipEditorAction>([
    { type: 'commit_text' },
    { ...pointerDown, point: end },
    { type: 'select_tool', tool: 'rect' },
    { ...pointerDown, handle: 'nw' },
    { type: 'export', output: 'attach_todo' }
  ])('commits the same styled text exactly once on $type', action => {
    const next = applyEditorActions(editText('  中文\nline 2  '),
      { type: 'update_style', patch: { fontSize: 26, color: '#38bdf8' } },
      action, { type: 'commit_text' }, { type: 'change_text', value: 'late update' }
    );
    expect(next.interaction.kind).not.toBe('editing_text');
    expect(next.history.past).toHaveLength(1);
    expect(next.history.present).toMatchObject([{
      type: 'text', position: start, text: '  中文\nline 2', style: { fontSize: 26, color: '#38bdf8' }
    }]);
  });

  it('does not add cancelled or whitespace-only drafts to history', () => {
    for (const action of ['cancel_text', 'escape', 'clear'] as const) {
      const next = reduceSnipEditorState(editText('discard'), { type: action });
      expect(next.interaction.kind).toBe('ready');
      expect(next.history.past).toHaveLength(0);
      expect(applyEditorActions(next, pointerDown, pointerUp).interaction.kind).toBe('editing_text');
    }
    expect(reduceSnipEditorState(editText('  \n '), { type: 'commit_text' }).history.present).toEqual([]);
  });

  it('clears an open draft without resurrecting it on undo or blocking a new editor', () => {
    const cleared = applyEditorActions(editText('first'), { type: 'commit_text' },
      { ...pointerDown, annotationId: 'second' }, pointerUp,
      { type: 'change_text', value: 'unfinished' }, { type: 'clear' }
    );
    expect(cleared.interaction.kind).toBe('ready');
    expect(cleared.history.present).toEqual([]);
    const restored = reduceSnipEditorState(cleared, { type: 'undo' });
    expect(restored.history.present).toMatchObject([{ text: 'first' }]);
    const next = applyEditorActions(restored, { ...pointerDown, annotationId: 'third' }, pointerUp);
    expect(next.interaction).toMatchObject({ kind: 'editing_text', value: '', id: 'third' });
  });

  it('locks the export snapshot and retries failures without adding a second copy', () => {
    const request = { type: 'export', output: 'copy' } as const;
    const exporting = reduceSnipEditorState(editText('payload'), request);
    expect(exporting.interaction).toMatchObject({ kind: 'committing', output: 'copy' });
    expect(applyEditorActions(exporting, pointerDown, { type: 'clear' }, request)).toBe(exporting);
    const failed = reduceSnipEditorState(exporting, { type: 'export_failed' });
    expect(failed.interaction.kind).toBe('ready');
    expect(reduceSnipEditorState(failed, request).history).toBe(exporting.history);
    expect(reduceSnipEditorState(failed, { type: 'undo' }).history.present).toEqual([]);
  });
});

describe('selection and annotation gestures', () => {
  it('commits text before resizing and applies the release position even with no move frame', () => {
    const resized = applyEditorActions(editText('anchor'),
      { ...pointerDown, handle: 'se', point: { x: 1280, y: 720 } },
      { ...pointerUp, point: end }
    );
    expect(resized.interaction).toEqual({ kind: 'ready', selection: { x: 0, y: 0, width: 700, height: 400 } });
    expect(resized.history.present).toMatchObject([{ text: 'anchor', position: start }]);
  });

  it('keeps a move preview out of history until release and can roll it back', () => {
    const original = reduceSnipEditorState(editText('move'), { type: 'select_tool', tool: 'select' });
    const moving = applyEditorActions(original, pointerDown, { ...pointerUp, type: 'pointer_move', point: end });
    expect(moving.history).toBe(original.history);
    expect(getVisibleSnipAnnotations(moving.history.present, moving.interaction)).toMatchObject([{ position: end }]);
    const cancelled = applyEditorActions(moving, { type: 'escape' }, { ...pointerUp, point: end });
    expect(cancelled.history).toBe(original.history);
    const moved = reduceSnipEditorState(moving, { ...pointerUp, point: end });
    expect(moved.history.present).toMatchObject([{ position: end }]);
    expect(reduceSnipEditorState(moved, { type: 'undo' }).history.present).toEqual(original.history.present);
  });

  it('preserves the last stroke point and does not mutate a prior preview', () => {
    const drawing = applyEditorActions(selectTextTool(), { type: 'select_tool', tool: 'brush' }, pointerDown);
    const before = getVisibleSnipAnnotations(drawing.history.present, drawing.interaction);
    const finished = reduceSnipEditorState(drawing, { ...pointerUp, point: end });
    expect(before).toMatchObject([{ points: [start] }]);
    expect(finished.history.present).toMatchObject([{ points: [start, end] }]);
  });

  it('uses only a valid finished selection for automatic copy', () => {
    const initial = reduceSnipEditorState(createSnipEditorState(viewport), {
      type: 'background_loaded', targetKind: 'auto_copy'
    });
    expect(applyEditorActions(initial, pointerDown, pointerUp).interaction.kind).toBe('idle');
    const copied = applyEditorActions(initial, pointerDown, { ...pointerUp, point: end });
    expect(copied.interaction).toEqual({
      kind: 'committing', output: 'copy', selection: { ...start, width: 580, height: 320 }
    });
  });

  it('drops pending input on reset and restores a repeated selection inside the viewport', () => {
    const reset = applyEditorActions(editText('old'), { type: 'reset' }, pointerUp, { type: 'commit_text' });
    expect(reset).toEqual(createSnipEditorState(viewport));
    const restored = reduceSnipEditorState(reset, {
      type: 'background_loaded', targetKind: 'custom_repeat',
      initialRect: { x: 1260, y: 600, width: 100, height: 80 }
    });
    expect(restored.interaction).toEqual({ kind: 'ready', selection: { x: 1180, y: 600, width: 100, height: 80 } });
  });
});
