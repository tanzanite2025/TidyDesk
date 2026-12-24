import type { TodoCard, TodoProjectRecord } from '../../types/todo';

export const TODO_UNGROUPED_PROJECT_SELECTION = '__ungrouped_projects__';
// Each workspace has its own project registry. This ID survives renames and sync.
export const WORKSPACE_DEFAULT_TODO_PROJECT_ID = 'workspace-default-todo-project';
export const DEFAULT_UNASSIGNED_TASK_GROUP_NAME = '未归属任务';

export interface TodoProjectGroup {
  id: string;
  name: string;
  createdAt: string;
  updatedAt?: string;
  deletedAt?: string | null;
}

export function toTodoProjectRecord(project: TodoProjectGroup): TodoProjectRecord {
  return {
    id: project.id,
    name: normalizeTodoProjectGroupName(project.name),
    createdAt: project.createdAt,
    updatedAt: project.updatedAt || project.createdAt
  };
}

export type TodoProjectSelection = string;

const TODO_PROJECT_GROUP_STORAGE_KEY_PREFIX = 'tidydesk_todo_project_groups_v1:';
const TODO_UNASSIGNED_TASK_GROUP_NAME_STORAGE_KEY_PREFIX = 'tidydesk_todo_unassigned_task_group_name_v1:';

export function normalizeTodoProjectGroupName(rawName: string): string {
  return rawName.trim().replace(/\s+/g, ' ').slice(0, 80);
}

export function readLegacyNamedDefaultTodoProject(storageScope: string): TodoProjectRecord | null {
  try {
    const name = normalizeTodoProjectGroupName(localStorage.getItem(`${TODO_UNASSIGNED_TASK_GROUP_NAME_STORAGE_KEY_PREFIX}${storageScope}`) || '');
    if (!name || name === DEFAULT_UNASSIGNED_TASK_GROUP_NAME) return null;
    // Legacy preferences have no timestamp. A newer synced rename must win.
    return { id: WORKSPACE_DEFAULT_TODO_PROJECT_ID, name, createdAt: '1', updatedAt: '1' };
  } catch {
    return null;
  }
}

export function finishLegacyDefaultTodoProjectImport(storageScope: string, selection: TodoProjectSelection): void {
  try {
    localStorage.setItem(`tidydesk_todo_project_selection_v1:${storageScope}`, selection);
    localStorage.removeItem(`${TODO_UNASSIGNED_TASK_GROUP_NAME_STORAGE_KEY_PREFIX}${storageScope}`);
  } catch {
    // Importing an existing project ID again preserves its synced record.
  }
}

export function createTodoProjectGroupId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `todo-project-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function loadTodoProjectGroups(storageScope: string): TodoProjectGroup[] {
  if (typeof localStorage === 'undefined') return [];
  const storageKey = `${TODO_PROJECT_GROUP_STORAGE_KEY_PREFIX}${storageScope}`;
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey) || '[]') as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is TodoProjectGroup =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as TodoProjectGroup).id === 'string' &&
        typeof (item as TodoProjectGroup).name === 'string' &&
        normalizeTodoProjectGroupName((item as TodoProjectGroup).name).length > 0
    );
  } catch {
    return [];
  }
}

export function saveTodoProjectGroups(storageScope: string, groups: TodoProjectGroup[]): void {
  if (typeof localStorage === 'undefined') return;
  const storageKey = `${TODO_PROJECT_GROUP_STORAGE_KEY_PREFIX}${storageScope}`;
  try {
    localStorage.setItem(storageKey, JSON.stringify(groups));
  } catch {
    // The project list remains usable in memory when local storage is unavailable.
  }
}

export function listOtherWorkspaceProjectsForTodoCardMove(
  workspaceProjects: TodoProjectGroup[],
  currentProjectId?: string | null
): TodoProjectGroup[] {
  return workspaceProjects.filter(project => !project.deletedAt && project.id !== currentProjectId);
}

export function resolveTodoCardProjectId(
  card: Pick<TodoCard, 'projectId' | 'projectAssignmentCleared'>,
  workspaceDefaultProjectId: string | null
): string | null {
  return card.projectId?.trim() || (card.projectAssignmentCleared ? null : workspaceDefaultProjectId);
}
