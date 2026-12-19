import type { TodoPriority, TodoRecurrence, TodoSubtask } from '../../types/todo';
import { normalizeTodoPriority } from '../../types/todo';
import { normalizeDueTimeInput, normalizeTodoRecurrence } from './dueAndAssignee';

export const MAX_IMPORTABLE_TEXT_BYTES = 512 * 1024;

export interface TodoCardLocalDraft {
  cardId: string | null;
  title: string;
  content: string;
  columnId?: string;
  projectId?: string | null;
  projectName?: string | null;
  priority?: TodoPriority;
  startDate?: string;
  startTime?: string;
  dueDate?: string;
  dueTime?: string;
  recurrence?: TodoRecurrence;
  assigneeId?: string;
  assigneeName?: string;
  tags?: string[];
  subtasks?: TodoSubtask[];
  savedAt: number;
}

export function todoCardDraftStorageKey(scope = 'local:default', target = 'create'): string {
  return `tidydesk-todo-card-draft:${scope}:${target}`;
}

export function parseTodoCardDraftValue(
  raw: unknown,
  expectedCardId: string | null
): TodoCardLocalDraft | null {
  if (raw === null || raw === undefined) return null;
  if (!raw || typeof raw !== 'object') {
    throw new Error('[CRITICAL] Invalid Todo local draft object shape');
  }
  const candidate = raw as Partial<TodoCardLocalDraft>;
  if (
    candidate.cardId !== expectedCardId ||
    typeof candidate.title !== 'string' ||
    typeof candidate.content !== 'string' ||
    typeof candidate.savedAt !== 'number'
  ) {
    throw new Error('[CRITICAL] Todo local draft payload validation failed');
  }

  const parsed: TodoCardLocalDraft = {
    cardId: candidate.cardId,
    title: candidate.title,
    content: candidate.content,
    savedAt: candidate.savedAt
  };

  if (typeof candidate.columnId === 'string' && candidate.columnId.trim()) {
    parsed.columnId = candidate.columnId;
  }
  if (typeof candidate.projectId === 'string' || candidate.projectId === null) {
    parsed.projectId = candidate.projectId;
  }
  if (typeof candidate.projectName === 'string' || candidate.projectName === null) {
    parsed.projectName = candidate.projectName;
  }
  if (typeof candidate.priority === 'string') {
    parsed.priority = normalizeTodoPriority(candidate.priority);
  }
  if (typeof candidate.startDate === 'string') {
    parsed.startDate = candidate.startDate;
  }
  if (typeof candidate.startTime === 'string') {
    const cleanStartTime = normalizeDueTimeInput(candidate.startTime);
    if (cleanStartTime) parsed.startTime = cleanStartTime;
  }
  if (typeof candidate.dueDate === 'string') {
    parsed.dueDate = candidate.dueDate;
  }
  if (typeof candidate.dueTime === 'string') {
    const cleanTime = normalizeDueTimeInput(candidate.dueTime);
    if (cleanTime) parsed.dueTime = cleanTime;
  }
  if (typeof candidate.recurrence === 'string') {
    parsed.recurrence = normalizeTodoRecurrence(candidate.recurrence);
  }
  if (typeof candidate.assigneeId === 'string') {
    parsed.assigneeId = candidate.assigneeId;
  }
  if (typeof candidate.assigneeName === 'string') {
    parsed.assigneeName = candidate.assigneeName;
  }
  if (Array.isArray(candidate.tags)) {
    parsed.tags = candidate.tags.filter((tag): tag is string => typeof tag === 'string');
  }
  if (Array.isArray(candidate.subtasks)) {
    parsed.subtasks = candidate.subtasks.filter(
      (sub): sub is TodoSubtask =>
        Boolean(sub) &&
        typeof sub === 'object' &&
        typeof sub.id === 'string' &&
        typeof sub.title === 'string' &&
        typeof sub.completed === 'boolean'
    );
  }

  return parsed;
}

export function parseTodoCardLocalDraft(
  raw: string | null,
  expectedCardId: string | null
): TodoCardLocalDraft | null {
  if (!raw) return null;
  return parseTodoCardDraftValue(JSON.parse(raw), expectedCardId);
}

export function hasMeaningfulCreateDraft(draft: Pick<TodoCardLocalDraft, 'title' | 'content' | 'tags' | 'subtasks' | 'dueDate' | 'assigneeId'>): boolean {
  return Boolean(
    draft.title.trim() ||
      draft.content.trim() ||
      (draft.tags && draft.tags.length > 0) ||
      (draft.subtasks && draft.subtasks.length > 0) ||
      (draft.dueDate && draft.dueDate.trim()) ||
      (draft.assigneeId && draft.assigneeId.trim())
  );
}

export function isSupportedImportTextFile(file: { name: string; type?: string }): boolean {
  const mime = (file.type || '').toLowerCase();
  if (mime.startsWith('text/') || mime === 'application/json') {
    return true;
  }
  return /\.(md|markdown|txt|csv|json|log|ya?ml)$/i.test(file.name);
}

export function mergeImportedDocumentIntoContent(
  existingContent: string,
  fileName: string,
  importedText: string
): string {
  const cleanImported = importedText.replace(/^\uFEFF/, '').trimEnd();
  if (!cleanImported) return existingContent;
  if (!existingContent.trim()) {
    return cleanImported;
  }
  return `${existingContent.trimEnd()}\n\n---\n> 导入文档：${fileName}\n\n${cleanImported}`;
}
