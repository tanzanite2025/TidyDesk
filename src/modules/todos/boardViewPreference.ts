export type TodoBoardViewMode = 'kanban' | 'gantt';
export type TodoGanttScale = 'day' | 'week' | 'month';

export interface TodoBoardViewPreference {
  viewMode: TodoBoardViewMode;
  ganttScale: TodoGanttScale;
  showUnscheduledInGantt: boolean;
}

export const DEFAULT_TODO_BOARD_VIEW_PREFERENCE: TodoBoardViewPreference = {
  viewMode: 'kanban',
  ganttScale: 'day',
  showUnscheduledInGantt: true
};

export function todoBoardViewPreferenceKey(scope: string): string {
  const cleanScope = scope.trim() || 'local:default';
  return `tidydesk.todos.view-pref.${cleanScope}`;
}

export function normalizeTodoBoardViewPreference(
  raw: unknown
): TodoBoardViewPreference {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_TODO_BOARD_VIEW_PREFERENCE };
  }
  const obj = raw as Record<string, unknown>;
  const viewMode: TodoBoardViewMode = obj.viewMode === 'gantt' ? 'gantt' : 'kanban';
  const ganttScale: TodoGanttScale =
    obj.ganttScale === 'week' || obj.ganttScale === 'month' ? obj.ganttScale : 'day';
  const showUnscheduledInGantt =
    typeof obj.showUnscheduledInGantt === 'boolean'
      ? obj.showUnscheduledInGantt
      : DEFAULT_TODO_BOARD_VIEW_PREFERENCE.showUnscheduledInGantt;
  return { viewMode, ganttScale, showUnscheduledInGantt };
}

export function loadTodoBoardViewPreference(scope: string): TodoBoardViewPreference {
  try {
    if (typeof localStorage === 'undefined') {
      return { ...DEFAULT_TODO_BOARD_VIEW_PREFERENCE };
    }
    const raw = localStorage.getItem(todoBoardViewPreferenceKey(scope));
    if (!raw) {
      return { ...DEFAULT_TODO_BOARD_VIEW_PREFERENCE };
    }
    return normalizeTodoBoardViewPreference(JSON.parse(raw));
  } catch (err) {
    console.warn('[TIDYDESK][TODO_VIEW_PREF] Failed loading board view preference:', err);
    return { ...DEFAULT_TODO_BOARD_VIEW_PREFERENCE };
  }
}

export function saveTodoBoardViewPreference(
  scope: string,
  pref: TodoBoardViewPreference
): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      todoBoardViewPreferenceKey(scope),
      JSON.stringify(normalizeTodoBoardViewPreference(pref))
    );
  } catch (err) {
    console.warn('[TIDYDESK][TODO_VIEW_PREF] Failed saving board view preference:', err);
  }
}
