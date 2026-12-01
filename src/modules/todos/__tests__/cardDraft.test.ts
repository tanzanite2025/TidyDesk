import { describe, expect, it } from 'vitest';
import {
  hasMeaningfulCreateDraft,
  isSupportedImportTextFile,
  mergeImportedDocumentIntoContent,
  parseTodoCardDraftValue,
  parseTodoCardLocalDraft,
  todoCardDraftStorageKey
} from '../cardDraft';

describe('todo card draft recovery and text import helpers', () => {
  it('validates and scopes full-form and legacy card drafts strictly', () => {
    expect(parseTodoCardLocalDraft(null, 'c1')).toBeNull();

    const validCreate = JSON.stringify({
      cardId: null,
      title: '长任务标题',
      content: '正文',
      savedAt: 1700000000000
    });
    expect(parseTodoCardLocalDraft(validCreate, null)?.title).toBe('长任务标题');

    const fullForm = parseTodoCardDraftValue(
      {
        cardId: null,
        title: '',
        content: '',
        columnId: 'doing',
        priority: 'URGENT',
        dueDate: '2026-12-31',
        assigneeId: 'alice',
        assigneeName: 'Alice',
        tags: ['架构', '收口'],
        subtasks: [
          {
            id: 's1',
            title: '子步骤',
            completed: false,
            position: 'a0',
            createdAt: '100',
            updatedAt: '100'
          }
        ],
        savedAt: 1700000000500
      },
      null
    );
    expect(fullForm?.priority).toBe('urgent');
    expect(fullForm?.tags).toEqual(['架构', '收口']);
    expect(fullForm?.subtasks).toHaveLength(1);
    expect(fullForm && hasMeaningfulCreateDraft(fullForm)).toBe(true);
    expect(
      hasMeaningfulCreateDraft({
        title: '',
        content: '',
        tags: [],
        subtasks: [],
        dueDate: '',
        assigneeId: ''
      })
    ).toBe(false);

    expect(() => parseTodoCardLocalDraft(validCreate, 'c1')).toThrow(/\[CRITICAL\]/);
    expect(() => parseTodoCardLocalDraft('[]', null)).toThrow(/\[CRITICAL\]/);
    expect(() => parseTodoCardLocalDraft('{broken', null)).toThrow();

    expect(todoCardDraftStorageKey('u1:ws1', 'create')).toBe(
      'tidydesk-todo-card-draft:u1:ws1:create'
    );
    expect(todoCardDraftStorageKey('u1:ws1', 'c1')).not.toBe(
      todoCardDraftStorageKey('u1:ws2', 'c1')
    );
  });

  it('recognizes importable text/markdown files and merges content cleanly', () => {
    expect(isSupportedImportTextFile({ name: 'notes.md' })).toBe(true);
    expect(isSupportedImportTextFile({ name: 'report.csv' })).toBe(true);
    expect(isSupportedImportTextFile({ name: 'archive.exe', type: 'application/octet-stream' })).toBe(
      false
    );

    expect(mergeImportedDocumentIntoContent('', 'spec.md', '\uFEFF# 标题\n内容')).toBe(
      '# 标题\n内容'
    );
    expect(mergeImportedDocumentIntoContent('已有正文', 'spec.md', '追加内容')).toContain(
      '已有正文\n\n---\n> 导入文档：spec.md\n\n追加内容'
    );
  });
});
