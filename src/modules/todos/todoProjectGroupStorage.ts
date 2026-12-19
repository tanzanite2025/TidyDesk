import type { TodoCard } from '../../types/todo';

export const TODO_ALL_PROJECTS_SELECTION = '__all_projects__';
export const TODO_UNGROUPED_PROJECT_SELECTION = '__ungrouped_projects__';

export interface TodoProjectGroup {
  id: string;
  name: string;
  createdAt: string;
}

export type TodoProjectSelection =
  | typeof TODO_ALL_PROJECTS_SELECTION
  | typeof TODO_UNGROUPED_PROJECT_SELECTION
  | string;

const TODO_PROJECT_GROUP_STORAGE_KEY_PREFIX = 'tidydesk_todo_project_groups_v1:';

export function normalizeTodoProjectGroupName(rawName: string): string {
  return rawName.trim().replace(/\s+/g, ' ').slice(0, 80);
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

export function mergeTodoProjectGroupsWithCardProjects(
  existingGroups: TodoProjectGroup[],
  cards: TodoCard[]
): TodoProjectGroup[] {
  const groups = [...existingGroups];
  const knownIds = new Set(groups.map(group => group.id));
  for (const card of cards) {
    const projectId = card.projectId?.trim();
    if (!projectId || knownIds.has(projectId)) continue;
    const projectName = normalizeTodoProjectGroupName(card.projectName || '') || '未命名项目';
    groups.push({
      id: projectId,
      name: projectName,
      createdAt: card.createdAt || String(Date.now())
    });
    knownIds.add(projectId);
  }
  return groups;
}

export function cardBelongsToTodoProject(
  card: TodoCard,
  projectSelection: TodoProjectSelection
): boolean {
  if (projectSelection === TODO_ALL_PROJECTS_SELECTION) return true;
  if (projectSelection === TODO_UNGROUPED_PROJECT_SELECTION) {
    return !card.projectId || card.projectId.trim().length === 0;
  }
  return card.projectId === projectSelection;
}
