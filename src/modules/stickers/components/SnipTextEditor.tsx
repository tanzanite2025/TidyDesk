import React from 'react';
import type { SnipPoint } from '../snipGeometry';

interface SnipTextEditorProps {
  draft: { position: SnipPoint; value: string };
  color: string;
  fontSize: number;
  onChange: (value: string) => void;
  onCommit: () => void;
  onCancel: () => void;
}

export const SnipTextEditor: React.FC<SnipTextEditorProps> = ({
  draft,
  color,
  fontSize,
  onChange,
  onCommit,
  onCancel
}) => {
  const { x, y } = draft.position;
  return (
    <textarea
      autoFocus
      data-testid="snip-text-editor"
      value={draft.value}
      placeholder="输入文字 (Ctrl+Enter 完成)"
      rows={draft.value.split('\n').length}
      onChange={event => onChange(event.currentTarget.value)}
      onKeyDown={event => {
        // Keep text editing shortcuts and IME candidate selection local to the textarea.
        event.stopPropagation();
        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          onCancel();
        } else if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
          event.preventDefault();
          onCommit();
        } else if (event.key === 'Tab') {
          onCommit();
        }
      }}
      className="fixed z-40 max-h-screen min-w-[140px] max-w-[420px] resize-none select-text rounded border border-dashed border-sky-400 bg-slate-950/65 px-1.5 py-0.5 font-bold leading-[1.28] outline-none shadow-lg backdrop-blur-[2px]"
      style={{
        left: x,
        top: y,
        // Keep the editor on screen without shifting the annotation's actual anchor.
        transform: `translate(min(0px, calc(100vw - ${x}px - 100%)), min(0px, calc(100vh - ${y}px - 100%)))`,
        color,
        fontSize,
        textShadow:
          color.toLowerCase() === '#0f172a'
            ? '0 1px 2px rgba(255,255,255,0.85)'
            : '0 1px 3px rgba(0,0,0,0.7)'
      }}
    />
  );
};
