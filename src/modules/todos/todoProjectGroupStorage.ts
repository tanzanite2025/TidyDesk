import type { TodoCard, TodoProjectRecord } from '../../types/todo';

export const TODO_UNGROUPED_PROJECT_SELECTION = '__ungrouped_projects__';
export const DEFAULT_UNASSIGNED_TASK_GROUP_NAME = '未归属任务';

export interface TodoProjectGroup {
  id: string;
  name: string;
  createdAt: string;
  updatedAt?: string;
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

export function loadUnassignedTaskGroupName(storageScope: string): string {
  if (typeof localStorage === 'undefined') return DEFAULT_UNASSIGNED_TASK_GROUP_NAME;

  try {
    const storageKey = `${TODO_UNASSIGNED_TASK_GROUP_NAME_STORAGE_KEY_PREFIX}${storageScope}`;
    const savedName = normalizeTodoProjectGroupName(localStorage.getItem(storageKey) || '');
    return savedName || DEFAULT_UNASSIGNED_TASK_GROUP_NAME;
  } catch {
    return DEFAULT_UNASSIGNED_TASK_GROUP_NAME;
  }
}

export function saveUnassignedTaskGroupName(storageScope: string, rawName: string): string {
  const savedName = normalizeTodoProjectGroupName(rawName) || DEFAULT_UNASSIGNED_TASK_GROUP_NAME;
  if (typeof localStorage === 'undefined') return savedName;

  try {
    const storageKey = `${TODO_UNASSIGNED_TASK_GROUP_NAME_STORAGE_KEY_PREFIX}${storageScope}`;
    localStorage.setItem(storageKey, savedName);
  } catch {
    // Keep the renamed label active in memory when local storage is unavailable.
  }

  return savedName;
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
  const cardProjectNames = new Map<string, { name: string; updatedAt: number }>();
  for (const card of cards) {
    if (card.deletedAt) continue;
    const projectId = card.projectId?.trim();
    const projectName = normalizeTodoProjectGroupName(card.projectName || '');
    if (!projectId || !projectName) continue;

    const updatedAt = Number(card.updatedAt) || 0;
    const current = cardProjectNames.get(projectId);
    if (!current || updatedAt >= current.updatedAt) {
      cardProjectNames.set(projectId, { name: projectName, updatedAt });
    }
  }

  const groups = [...existingGroups];
  const knownIds = new Set(groups.map(group => group.id));
  for (const card of cards) {
    if (card.deletedAt) continue;
    const projectId = card.projectId?.trim();
    if (!projectId || knownIds.has(projectId)) continue;
    const projectName = cardProjectNames.get(projectId)?.name || '未命名项目';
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
  if (projectSelection === TODO_UNGROUPED_PROJECT_SELECTION) {
    return !card.projectId || card.projectId.trim().length === 0;
  }
  return card.projectId === projectSelection;
}
