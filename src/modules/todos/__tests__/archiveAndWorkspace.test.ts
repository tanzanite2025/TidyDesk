import { describe, expect, it } from 'vitest';
import type { AccountSessionSnapshot, RemoteWorkspaceInfo, TodoCard } from '../../../types/todo';
import {
  formatWorkspaceLabel,
  queryArchivedCardsPage,
  sortArchivedCards
} from '../archiveAndWorkspace';

function makeCard(overrides: Partial<TodoCard>): TodoCard {
  return {
    id: 'c1',
    boardId: 'b1',
    columnId: 'done',
    title: '卡1',
    priority: 'normal',
    tags: [],
    archived: true,
    createdAt: '100',
    updatedAt: '100',
    ...overrides
  };
}

describe('todo archive and workspace helpers', () => {
  it('filters non-deleted archived cards and sorts newest first', () => {
    const cards = [
      makeCard({ id: 'a1', updatedAt: '100', archived: true }),
      makeCard({ id: 'a2', updatedAt: '300', archived: true }),
      makeCard({ id: 'a3', updatedAt: '500', archived: false }),
      makeCard({ id: 'a4', updatedAt: '700', archived: true, deletedAt: '701' })
    ];
    expect(sortArchivedCards(cards).map(c => c.id)).toEqual(['a2', 'a1']);
  });

  it('formats workspace labels clearly across local, private, default, and named workspaces', () => {
    const baseAccount: AccountSessionSnapshot = {
      authMode: 'account',
      activeUserId: 'u1',
      displayName: 'Alice',
      serverEndpoint: 'https://sync.example.com',
      workspaceId: 'default',
      hasToken: true,
      lastSyncCursor: null,
      lastSyncAt: null,
      syncEnabled: true
    };
    const workspaces: RemoteWorkspaceInfo[] = [
      { workspaceId: 'ws-team', title: '研发项目组', role: 'owner', isPrivate: false }
    ];

    expect(formatWorkspaceLabel(null)).toBe('纯本地空间');
    expect(formatWorkspaceLabel({ ...baseAccount, authMode: 'local' })).toBe('纯本地空间');
    expect(formatWorkspaceLabel(baseAccount)).toBe('共享看板');
    expect(formatWorkspaceLabel({ ...baseAccount, workspaceId: 'private:u1' })).toBe('私人空间');
    expect(formatWorkspaceLabel({ ...baseAccount, workspaceId: 'ws-team' }, workspaces)).toBe(
      '研发项目组'
    );
  });

  it('paginates and filters archived cards across keyword terms', () => {
    const cards = [
      makeCard({ id: 'a1', title: '一月总结', updatedAt: '100', tags: ['复盘'] }),
      makeCard({ id: 'a2', title: '二月采购', updatedAt: '300', content: '审批通过', tags: ['采购'] }),
      makeCard({ id: 'a3', title: '三月复盘', updatedAt: '500', summaryText: '关键结论', tags: ['复盘'] })
    ];

    const page1 = queryArchivedCardsPage(cards, { offset: 0, limit: 2 });
    expect(page1.total).toBe(3);
    expect(page1.hasMore).toBe(true);
    expect(page1.items.map(c => c.id)).toEqual(['a3', 'a2']);

    const page2 = queryArchivedCardsPage(cards, { offset: 2, limit: 2 });
    expect(page2.hasMore).toBe(false);
    expect(page2.items.map(c => c.id)).toEqual(['a1']);

    const searched = queryArchivedCardsPage(cards, { query: '复盘 关键结论', offset: 0, limit: 10 });
    expect(searched.total).toBe(1);
    expect(searched.items[0].id).toBe('a3');
  });
});
