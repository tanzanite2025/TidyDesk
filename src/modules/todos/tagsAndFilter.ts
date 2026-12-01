import type { TodoCard, TodoPriority } from '../../types/todo';
import { normalizeTodoPriority } from '../../types/todo';
import { evaluateDueDateBadge } from './dueAndAssignee';

export const MAX_TODO_TAGS = 8;

const TAG_BADGE_PALETTES = [
  'border-sky-200 bg-sky-50 text-sky-700',
  'border-emerald-200 bg-emerald-50 text-emerald-700',
  'border-amber-200 bg-amber-50 text-amber-800',
  'border-violet-200 bg-violet-50 text-violet-700',
  'border-rose-200 bg-rose-50 text-rose-700',
  'border-indigo-200 bg-indigo-50 text-indigo-700'
] as const;

export interface TodoFilterCriteria {
  query: string;
  priority: 'all' | TodoPriority;
  tag: string;
  onlyUnread: boolean;
  dueTodayOrOverdue?: boolean;
  onlyAssignedToMe?: boolean;
}

export const EMPTY_TODO_FILTER: TodoFilterCriteria = {
  query: '',
  priority: 'all',
  tag: 'all',
  onlyUnread: false,
  dueTodayOrOverdue: false,
  onlyAssignedToMe: false
};

/**
 * Clean, deduplicate (case-insensitively), and cap Todo card tags consistently with Rust storage.
 */
export function normalizeTodoTags(raw?: string[]): string[] {
  if (!raw || raw.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const cleaned = item.trim().replace(/\s+/g, ' ').slice(0, 32);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= MAX_TODO_TAGS) break;
  }
  return out;
}

/**
 * Map a tag label to a deterministic soft pastel light-mode badge class.
 */
export function getTodoTagBadgeClass(tag: string): string {
  const key = tag.trim().toLowerCase();
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return TAG_BADGE_PALETTES[hash % TAG_BADGE_PALETTES.length];
}

/**
 * Gather all distinct tags currently present on active (non-deleted, non-archived) cards.
 */
export function collectBoardTags(cards: TodoCard[]): string[] {
  const seen = new Map<string, string>();
  for (const card of cards) {
    if (card.deletedAt || card.archived) continue;
    for (const rawTag of card.tags || []) {
      const cleaned = rawTag.trim();
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, cleaned);
      }
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b, 'zh-CN'));
}

export function hasActiveTodoFilter(criteria: TodoFilterCriteria): boolean {
  return (
    criteria.query.trim().length > 0 ||
    criteria.priority !== 'all' ||
    criteria.tag !== 'all' ||
    criteria.onlyUnread ||
    Boolean(criteria.dueTodayOrOverdue) ||
    Boolean(criteria.onlyAssignedToMe)
  );
}

/**
 * Filter active Todo cards by multi-word query, priority, tag, unread state, due date, and assignee.
 */
export function filterTodoCards(
  cards: TodoCard[],
  criteria: TodoFilterCriteria,
  currentUserId?: string | null
): TodoCard[] {
  const tokens = criteria.query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const tagFilter = criteria.tag !== 'all' ? criteria.tag.trim().toLowerCase() : null;

  return cards.filter(card => {
    if (criteria.priority !== 'all' && normalizeTodoPriority(card.priority) !== criteria.priority) {
      return false;
    }
    if (tagFilter) {
      const matchesTag = (card.tags || []).some(tag => tag.trim().toLowerCase() === tagFilter);
      if (!matchesTag) return false;
    }
    if (
      criteria.onlyUnread &&
      (card.unreadCommentCount ?? 0) <= 0 &&
      (card.unreadMentionCount ?? 0) <= 0
    ) {
      return false;
    }
    if (criteria.dueTodayOrOverdue) {
      const badge = evaluateDueDateBadge(card.dueDate, card.columnId);
      if (!badge || (badge.urgency !== 'overdue' && badge.urgency !== 'today')) {
        return false;
      }
    }
    if (criteria.onlyAssignedToMe) {
      if (!currentUserId || card.assigneeId !== currentUserId) {
        return false;
      }
    }
    if (tokens.length > 0) {
      const haystack = `${card.title}\n${card.summaryText || ''}\n${card.content || ''}\n${(card.tags || []).join(' ')}\n${card.assigneeName || ''}`.toLowerCase();
      if (!tokens.every(token => haystack.includes(token))) {
        return false;
      }
    }
    return true;
  });
}
