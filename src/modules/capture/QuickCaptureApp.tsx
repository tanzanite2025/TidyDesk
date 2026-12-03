import React from 'react';
import { NotebookPen, X } from 'lucide-react';
import { nativeClient } from '../../native/native-client';
import { QuickNotesPanel } from '../notes/QuickNotesPanel';
import { FloatingWindowFrame } from '../shared/FloatingWindowFrame';

/**
 * Standalone floating tool window hosting the Quick Notes editor and card list.
 */
export const QuickCaptureApp: React.FC = () => {
  const close = React.useCallback(() => {
    if (nativeClient.isAvailable()) {
      nativeClient.windows.control('close-capture');
    }
  }, []);

  return (
    <FloatingWindowFrame
      contentClassName="select-none"
      onKeyDown={event => {
        if (event.key === 'Escape') {
          close();
        }
      }}
    >
      <div
        className="flex items-center justify-between border-b border-slate-200/90 bg-white px-5 py-3.5"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      >
        <div
          className="flex min-w-0 items-center gap-2.5"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-amber-200 bg-amber-50 text-amber-600">
            <NotebookPen size={16} />
          </div>
          <div className="min-w-0">
            <div className="truncate text-[13px] font-black tracking-tight text-slate-900">快捷记录</div>
            <div className="text-[9px] font-semibold uppercase tracking-[0.2em] text-slate-400">
              Quick notes & scratchpad
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={close}
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          title="关闭快捷记录 (Esc)"
        >
          <X size={16} />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 p-4">
        <QuickNotesPanel onRequestCloseWindow={close} />
      </div>
    </FloatingWindowFrame>
  );
};
