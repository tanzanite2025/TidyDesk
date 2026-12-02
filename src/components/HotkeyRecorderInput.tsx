import React from 'react';

interface HotkeyRecorderInputProps {
  value: string | null;
  displayValue?: string | null;
  disabled?: boolean;
  onChange: (value: string | null) => void;
  onRecordingChange?: (recording: boolean) => void;
}

function mainKeyFromEvent(event: React.KeyboardEvent<HTMLButtonElement>): string | null {
  const key = event.key;
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(key)) return null;
  if (key === ' ') return 'Space';
  if (key === 'Escape') return 'Esc';
  if (key.length === 1) return key.toUpperCase();
  return key;
}

function hotkeyFromEvent(event: React.KeyboardEvent<HTMLButtonElement>): string | null {
  const mainKey = mainKeyFromEvent(event);
  if (!mainKey) return null;
  const parts = [];
  if (event.ctrlKey) parts.push('Ctrl');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  if (event.metaKey) parts.push('Win');
  parts.push(mainKey);
  return parts.join('+');
}

export const HotkeyRecorderInput: React.FC<HotkeyRecorderInputProps> = ({
  value,
  displayValue,
  disabled = false,
  onChange,
  onRecordingChange
}) => {
  const [isRecording, setIsRecording] = React.useState(false);
  const onRecordingChangeRef = React.useRef(onRecordingChange);
  onRecordingChangeRef.current = onRecordingChange;
  const isRecordingRef = React.useRef(isRecording);
  isRecordingRef.current = isRecording;

  const updateRecordingState = React.useCallback((next: boolean) => {
    setIsRecording(next);
    if (isRecordingRef.current !== next) {
      isRecordingRef.current = next;
      onRecordingChangeRef.current?.(next);
    }
  }, []);

  React.useEffect(() => {
    return () => {
      if (isRecordingRef.current) {
        isRecordingRef.current = false;
        onRecordingChangeRef.current?.(false);
      }
    };
  }, []);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!isRecording || disabled) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') {
      updateRecordingState(false);
      return;
    }
    if (event.key === 'Backspace' || event.key === 'Delete') {
      onChange(null);
      updateRecordingState(false);
      return;
    }
    const nextValue = hotkeyFromEvent(event);
    if (nextValue) {
      onChange(nextValue);
      updateRecordingState(false);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        disabled={disabled}
        onClick={() => updateRecordingState(true)}
        onBlur={() => updateRecordingState(false)}
        onKeyDown={handleKeyDown}
        className={`min-w-40 rounded-lg border px-3 py-2 text-left text-[12px] transition-all disabled:cursor-not-allowed disabled:opacity-50 ${
          isRecording
            ? 'border-sky-500 bg-sky-50 text-sky-700 ring-2 ring-sky-200'
            : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300'
        }`}
      >
        {isRecording ? '请按快捷键 (如 F1 或 Ctrl+F1)' : displayValue || value || '未设置'}
      </button>
      <button
        type="button"
        disabled={disabled || !value}
        onClick={() => onChange(null)}
        className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40"
      >
        清空
      </button>
    </div>
  );
};
