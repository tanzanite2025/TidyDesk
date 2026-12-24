import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { listOtherWorkspaceProjectsForTodoCardMove, type TodoProjectGroup } from './todoProjectGroupStorage';

interface TodoCardProjectMoveContextMenuProps {
  currentProjectId?: string | null;
  projects: TodoProjectGroup[];
  anchor: { x: number; y: number };
  onMove: (targetProjectId: string | null) => void;
  onClose: () => void;
}

export function TodoCardProjectMoveContextMenu({ currentProjectId, projects, anchor, onMove, onClose }: TodoCardProjectMoveContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const targets = listOtherWorkspaceProjectsForTodoCardMove(projects, currentProjectId);
  useEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const bounds = menu.getBoundingClientRect();
    menu.style.left = Math.max(4, Math.min(anchor.x, window.innerWidth - bounds.width - 4)) + 'px';
    menu.style.top = Math.max(4, Math.min(anchor.y, window.innerHeight - bounds.height - 4)) + 'px';
    (menu.querySelector<HTMLButtonElement>('button') || menu).focus();
    const dismissOutsideProjectMenu = (event: PointerEvent) => {
      if (!menu.contains(event.target as Node)) onClose();
    };
    document.addEventListener('pointerdown', dismissOutsideProjectMenu);
    window.addEventListener('blur', onClose);
    return () => {
      document.removeEventListener('pointerdown', dismissOutsideProjectMenu);
      window.removeEventListener('blur', onClose);
    };
  }, [anchor, onClose]);
  const itemClass = 'block w-full rounded px-2 py-1.5 text-left hover:bg-sky-50 focus:bg-sky-50';
  return createPortal(
    <div ref={menuRef} role="menu" aria-label="移动到…" tabIndex={-1}
      className="fixed z-50 w-56 overflow-y-auto rounded-lg border bg-white p-1.5 text-sm shadow-lg"
      style={{ left: anchor.x, top: anchor.y, maxHeight: 'min(18rem, calc(100vh - 8px))' }}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) onClose(); }}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); onClose(); }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const buttons = Array.from(event.currentTarget.querySelectorAll('button'));
          const step = event.key === 'ArrowDown' ? 1 : -1;
          buttons[(buttons.indexOf(document.activeElement as HTMLButtonElement) + step + buttons.length) % buttons.length]?.focus();
        }
      }}>
      <div className="px-2 py-1 font-semibold text-slate-500">移动到…</div>
      {targets.map(project => (
        <button key={project.id} type="button" role="menuitem" className={itemClass} onClick={() => onMove(project.id)}>{project.name}</button>
      ))}
      {currentProjectId && <button type="button" role="menuitem" className={itemClass} onClick={() => onMove(null)}>移回未归属</button>}
      {!currentProjectId && !targets.length && <div className="px-2 py-1 text-slate-500">没有其他可选项目</div>}
    </div>, document.body
  );
}
