import React from 'react';

interface FloatingWindowFrameProps {
  children: React.ReactNode;
  /** Optional classes overriding border / surface colors (defaults to light cool slate frame). */
  frameClassName?: string;
  /** Optional extra classes on the inner clipped content container (e.g. `relative`). */
  contentClassName?: string;
  onDragOver?: React.DragEventHandler<HTMLDivElement>;
  onDrop?: React.DragEventHandler<HTMLDivElement>;
  onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
}

/**
 * Shared transparent outer shadow canvas (`10px` safe inset) and high-contrast contour shell for
 * borderless floating desktop tool windows so CSS drop shadows never clip against WebView bounds.
 */
export const FloatingWindowFrame: React.FC<FloatingWindowFrameProps> = ({
  children,
  frameClassName = 'border-slate-400/80 bg-[#f4f6fb] text-slate-800',
  contentClassName = '',
  onDragOver,
  onDrop,
  onKeyDown
}) => {
  return (
    <div
      className="h-screen w-full bg-transparent p-2.5"
      onDragOver={onDragOver}
      onDrop={onDrop}
      onKeyDown={onKeyDown}
    >
      <div
        className={`h-full w-full rounded-xl border shadow-[0_10px_24px_-4px_rgba(15,23,42,0.22),0_3px_8px_-1px_rgba(15,23,42,0.14),0_0_0_1px_rgba(15,23,42,0.12)] ${frameClassName}`}
      >
        <div
          className={`relative flex h-full w-full flex-col overflow-hidden rounded-[11px] [transform:translateZ(0)] ${contentClassName}`}
          style={{ WebkitMaskImage: '-webkit-radial-gradient(white, white)' } as React.CSSProperties}
        >
          {children}
        </div>
      </div>
    </div>
  );
};
