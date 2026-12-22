import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TodoCard } from '../../../types/todo';
import {
  DEFAULT_UNASSIGNED_TASK_GROUP_NAME,
  loadUnassignedTaskGroupName,
  mergeTodoProjectGroupsWithCardProjects,
  saveUnassignedTaskGroupName,
  type TodoProjectGroup
} from '../todoProjectGroupStorage';

afterEach(() => {
  vi.unstubAllGlobals();
});

function makeCard(overrides: Partial<TodoCard>): TodoCard {
  return {
    id: 'card-1',
    boardId: 'board-1',
    columnId: 'todo',
    title: '项目任务',
    tags: [],
    archived: false,
    createdAt: '100',
    updatedAt: '100',
    ...overrides
  };
}

describe('todo project group storage', () => {
  it('saves custom names for unassigned tasks separately by workspace', () => {
    const storedNames = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storedNames.get(key) || null,
      setItem: (key: string, value: string) => storedNames.set(key, value)
    });

    expect(saveUnassignedTaskGroupName('account:user-a:workspace-a', '  临时 任务  ')).toBe(
      '临时 任务'
    );
    expect(loadUnassignedTaskGroupName('account:user-a:workspace-a')).toBe('临时 任务');
    expect(loadUnassignedTaskGroupName('account:user-a:workspace-b')).toBe(
      DEFAULT_UNASSIGNED_TASK_GROUP_NAME
    );
  });

  it('keeps the saved project name authoritative when task snapshots have older metadata', () => {
    const savedProjects: TodoProjectGroup[] = [
      { id: 'project-1', name: '旧项目名', createdAt: '100' }
    ];
    const cards = [
      makeCard({
        id: 'newest-card',
        projectId: 'project-1',
        projectName: '新项目名',
        updatedAt: '300'
      }),
      makeCard({
        id: 'older-card',
        projectId: 'project-1',
        projectName: '旧项目名',
        updatedAt: '200'
      }),
      makeCard({
        id: 'deleted-card',
        projectId: 'project-1',
        projectName: '删除前的名称',
        updatedAt: '500',
        deletedAt: '600'
      })
    ];

    expect(mergeTodoProjectGroupsWithCardProjects(savedProjects, cards)[0].name).toBe('旧项目名');
  });

  it('keeps a recent local rename visible while task name updates are pending', () => {
    const savedProjects: TodoProjectGroup[] = [
      { id: 'project-1', name: '新项目名', createdAt: '100', updatedAt: '400' }
    ];
    const cards = [
      makeCard({
        id: 'pending-card',
        projectId: 'project-1',
        projectName: '旧项目名',
        updatedAt: '300'
      })
    ];

    expect(mergeTodoProjectGroupsWithCardProjects(savedProjects, cards)[0].name).toBe('新项目名');
  });

  it('keeps empty saved projects and discovers project names from synced cards', () => {
    const savedProjects: TodoProjectGroup[] = [
      { id: 'empty-project', name: '空项目', createdAt: '100' }
    ];
    const cards = [
      makeCard({
        id: 'synced-card',
        projectId: 'synced-project',
        projectName: '同步项目',
        updatedAt: '200'
      })
    ];

    expect(mergeTodoProjectGroupsWithCardProjects(savedProjects, cards)).toEqual([
      savedProjects[0],
      { id: 'synced-project', name: '同步项目', createdAt: '100' }
    ]);
  });
});
