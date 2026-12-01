import type {
  AccountSessionSnapshot,
  ArchivedTodoCardsPage,
  RemoteWorkspaceInfo,
  TodoCard
} from '../../types/todo';

function parseTimestamp(raw?: string | null): number {
  if (!raw) return 0;
  const num = Number(raw);
  if (Number.isFinite(num)) return num;
  const iso = Date.parse(raw);
  return Number.isFinite(iso) ? iso : 0;
}

/**
 * Extract active archived cards sorted from most recently updated to oldest.
 */
export function sortArchivedCards(cards: TodoCard[]): TodoCard[] {
  return cards
    .filter(card => !card.deletedAt && Boolean(card.archived))
    .sort((a, b) => parseTimestamp(b.updatedAt) - parseTimestamp(a.updatedAt));
}

/**
 * Search and paginate archived Todo cards consistently across desktop fallback and mobile.
 */
export function queryArchivedCardsPage(
  cards: TodoCard[],
  options: { query?: string; offset?: number; limit?: number } = {}
): ArchivedTodoCardsPage {
  const safeLimit = Math.min(200, Math.max(1, Math.floor(options.limit ?? 30)));
  const safeOffset = Math.max(0, Math.floor(options.offset ?? 0));
  const terms = (options.query || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  const sorted = sortArchivedCards(cards);
  const filtered =
    terms.length === 0
      ? sorted
      : sorted.filter(card => {
          const haystack = `${card.title}\n${card.summaryText || ''}\n${card.content || ''}\n${(card.tags || []).join(' ')}\n${card.assigneeName || ''}`.toLowerCase();
          return terms.every(term => haystack.includes(term));
        });

  const total = filtered.length;
  const start = Math.min(safeOffset, total);
  const end = Math.min(start + safeLimit, total);
  return {
    items: filtered.slice(start, end),
    total,
    hasMore: end < total,
    offset: start,
    limit: safeLimit
  };
}

/**
 * Format a compact human-readable label for the current local or synced workspace.
 */
export function formatWorkspaceLabel(
  session: AccountSessionSnapshot | null,
  workspaces: RemoteWorkspaceInfo[] = []
): string {
  if (!session || session.authMode !== 'account') {
    return '纯本地空间';
  }
  const matched = workspaces.find(ws => ws.workspaceId === session.workspaceId);
  if (matched?.title?.trim()) {
    return matched.title.trim();
  }
  if (session.workspaceId === 'default') {
    return '共享看板';
  }
  if (session.workspaceId.startsWith('private:')) {
    return '私人空间';
  }
  return session.workspaceId;
}
