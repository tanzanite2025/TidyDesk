import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TodoCard } from '../../../types/todo';
import {
  DEFAULT_UNASSIGNED_TASK_GROUP_NAME,
  loadUnassignedTaskGroupName,
  listOtherWorkspaceProjectsForTodoCardMove,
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

  const projects: TodoProjectGroup[] = [
    { id: 'current', name: '当前项目', createdAt: '1' },
    { id: 'empty', name: '名称来自记录', createdAt: '1' },
    { id: 'removed', name: '已删除', createdAt: '1', deletedAt: '2' }
  ];

  it('excludes the current project and tombstones but includes empty projects', () => {
    expect(listOtherWorkspaceProjectsForTodoCardMove(projects, 'current')).toEqual([projects[1]]);
  });

  it('offers all active projects for an unassigned card', () => {
    expect(listOtherWorkspaceProjectsForTodoCardMove(projects, null)).toEqual(projects.slice(0, 2));
  });

  it('never constructs an option from a stale card snapshot', () => {
    const staleCard = makeCard({ projectId: 'unknown', projectName: '旧快照' });
    expect(listOtherWorkspaceProjectsForTodoCardMove([], staleCard.projectId)).toEqual([]);
  });
});
