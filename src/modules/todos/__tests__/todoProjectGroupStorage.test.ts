import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TodoCard } from '../../../types/todo';
import {
  finishLegacyDefaultTodoProjectImport,
  listOtherWorkspaceProjectsForTodoCardMove,
  readLegacyNamedDefaultTodoProject,
  resolveTodoCardProjectId,
  WORKSPACE_DEFAULT_TODO_PROJECT_ID,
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
  it('imports the old sidebar name as a workspace project with a stable selectable ID', () => {
    const storedNames = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storedNames.get(key) || null,
      setItem: (key: string, value: string) => storedNames.set(key, value),
      removeItem: (key: string) => storedNames.delete(key)
    });

    localStorage.setItem('tidydesk_todo_unassigned_task_group_name_v1:account:user-a:workspace-a', '  First project  ');
    const imported = readLegacyNamedDefaultTodoProject('account:user-a:workspace-a')!;
    expect(imported).toMatchObject({ name: 'First project', id: WORKSPACE_DEFAULT_TODO_PROJECT_ID });
    expect(readLegacyNamedDefaultTodoProject('account:user-a:workspace-b')).toBeNull();
    const renamed = { ...imported, name: 'Second name' };
    const otherProject = { ...imported, id: 'another-id' };
    for (const project of [imported, renamed]) {
      for (const card of [makeCard({}), makeCard({ projectId: null }), makeCard({ projectId: '' })]) {
        expect(resolveTodoCardProjectId(card, project.id)).toBe(project.id);
      }
      expect(resolveTodoCardProjectId(makeCard({ projectId: otherProject.id }), project.id)).toBe(otherProject.id);
      expect(resolveTodoCardProjectId(makeCard({ projectAssignmentCleared: true }), project.id)).toBeNull();
      expect(listOtherWorkspaceProjectsForTodoCardMove([project, otherProject], otherProject.id)).toEqual([project]);
    }
    expect(resolveTodoCardProjectId(makeCard({ projectName: 'First project' }), null)).toBeNull();
    finishLegacyDefaultTodoProjectImport('account:user-a:workspace-a', renamed.id);
    expect(readLegacyNamedDefaultTodoProject('account:user-a:workspace-a')).toBeNull();
    expect(localStorage.getItem('tidydesk_todo_project_selection_v1:account:user-a:workspace-a')).toBe(renamed.id);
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
