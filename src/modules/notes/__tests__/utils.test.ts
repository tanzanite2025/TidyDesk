import { describe, expect, it } from 'vitest';
import type { QuickNote } from '../../../types/quick-note';
import {
  appendChecklistLine,
  collectAllHashtags,
  draftScopeFromSession,
  extractHashtags,
  extractUrls,
  formatTimeLabel,
  isQuickNoteConflictError,
  noteMatchesFilter,
  noteMatchesQuery,
  parseChecklistItems,
  parseQuickNoteLocalDraft,
  parseStickyLocalDraft,
  parseTimestampMs,
  quickNotesDraftStorageKey,
  sortNotes,
  splitHighlightSegments,
  stickyDraftStorageKey,
  titleFromContent,
  toggleChecklistLine
} from '../utils';

describe('notes utils', () => {
  it('parses both numeric millisecond strings and ISO timestamps', () => {
    const ms = 1795507699123;
    expect(parseTimestampMs(String(ms))).toBe(ms);
    expect(parseTimestampMs('2026-11-24T08:00:00Z')).toBe(Date.parse('2026-11-24T08:00:00Z'));
    expect(Number.isNaN(parseTimestampMs(''))).toBe(true);
    expect(formatTimeLabel(String(ms))).not.toBe('刚刚');
  });

  it('sorts notes cleanly with numeric epoch timestamps', () => {
    const notes: QuickNote[] = [
      {
        id: 'n1',
        title: 'Old Note',
        content: '',
        pinned: false,
        favorite: false,
        createdAt: '1700000000000',
        updatedAt: '1700000000000'
      },
      {
        id: 'n2',
        title: 'New Note',
        content: '',
        pinned: false,
        favorite: false,
        createdAt: '1700000005000',
        updatedAt: '1700000005000'
      }
    ];
    expect(sortNotes(notes, 'updated').map(n => n.id)).toEqual(['n2', 'n1']);
    expect(sortNotes(notes, 'title').map(n => n.id)).toEqual(['n2', 'n1']);
  });

  it('parses, appends, and toggles markdown checklist lines', () => {
    const initial = appendChecklistLine('买牛奶', '鸡蛋');
    expect(initial).toBe('买牛奶\n- [ ] 鸡蛋');

    const withSecond = appendChecklistLine(initial, '面包');
    const items = parseChecklistItems(withSecond);
    expect(items).toEqual([
      { lineIndex: 1, checked: false, text: '鸡蛋' },
      { lineIndex: 2, checked: false, text: '面包' }
    ]);

    const toggled = toggleChecklistLine(withSecond, 1);
    expect(parseChecklistItems(toggled)[0].checked).toBe(true);
    expect(toggleChecklistLine(toggled, 1)).toBe(withSecond);
  });

  it('validates local sticky draft recovery payloads loudly', () => {
    const validRaw = JSON.stringify({
      noteId: 'note-1',
      title: '草稿标题',
      content: '正文',
      savedAt: 1795507699999
    });
    expect(parseStickyLocalDraft(validRaw, 'note-1')).toEqual({
      noteId: 'note-1',
      title: '草稿标题',
      content: '正文',
      savedAt: 1795507699999
    });

    expect(() => parseStickyLocalDraft(validRaw, 'note-2')).toThrow(/\[CRITICAL\]/);
    expect(() => parseStickyLocalDraft('{corrupt', 'note-1')).toThrow();
    expect(stickyDraftStorageKey('note-1', 'alice:private:alice')).not.toBe(
      stickyDraftStorageKey('note-1', 'alice:default')
    );
  });

  it('filters multi-keyword queries and extracts fallback titles', () => {
    const note: QuickNote = {
      id: 'n1',
      title: 'TidyDesk 发布计划',
      content: '检查 Cargo test 与 Vitest',
      pinned: false,
      favorite: false,
      createdAt: '1',
      updatedAt: '1'
    };
    expect(noteMatchesQuery(note, 'tidydesk vitest')).toBe(true);
    expect(noteMatchesQuery(note, 'tidydesk missing')).toBe(false);
    expect(titleFromContent('\n  第一行标题  \n第二行')).toBe('第一行标题');
  });

  it('validates QuickNote local draft recovery payloads cleanly and isolates workspace keys', () => {
    expect(parseQuickNoteLocalDraft(null)).toBeNull();

    const newDraftRaw = JSON.stringify({
      selectedNoteId: null,
      title: '草稿标题',
      content: '正在编辑的内容',
      pinned: true,
      favorite: false,
      savedAt: 1700000000000
    });
    expect(parseQuickNoteLocalDraft(newDraftRaw)).toEqual({
      selectedNoteId: null,
      title: '草稿标题',
      content: '正在编辑的内容',
      pinned: true,
      favorite: false,
      savedAt: 1700000000000
    });

    const editDraftRaw = JSON.stringify({
      selectedNoteId: 'note-1',
      title: '更新标题',
      content: '更新内容',
      pinned: false,
      favorite: true,
      savedAt: 1700000001000
    });
    expect(parseQuickNoteLocalDraft(editDraftRaw)?.selectedNoteId).toBe('note-1');

    expect(() => parseQuickNoteLocalDraft('123')).toThrow(/\[CRITICAL\]/);
    expect(() =>
      parseQuickNoteLocalDraft(
        JSON.stringify({
          selectedNoteId: 42,
          title: 'x',
          content: 'y',
          pinned: false,
          favorite: false,
          savedAt: 1
        })
      )
    ).toThrow(/\[CRITICAL\]/);
    expect(() => parseQuickNoteLocalDraft('{invalid-json')).toThrow();

    expect(quickNotesDraftStorageKey('cloud:user-a')).toBe('tidydesk-quick-notes-draft:cloud:user-a');
    expect(quickNotesDraftStorageKey('local:default')).not.toBe(
      quickNotesDraftStorageKey('cloud:user-a')
    );

    expect(draftScopeFromSession({ activeUserId: 'u1', workspaceId: 'ws1' })).toBe('u1:ws1');
    expect(draftScopeFromSession({ detachedUserId: 'u2', workspaceId: null })).toBe('u2:default');
    expect(draftScopeFromSession({})).toBe('local:default');
  });

  it('extracts hashtags, safe URLs, highlight segments, and multi-facet filters cleanly', () => {
    const content =
      '检查 #发布 与 #TidyDesk-v1，忽略 #123 和 https://example.com/docs#anchor-1，另附 (https://en.wikipedia.org/wiki/Rust_(programming_language))。';
    expect(extractHashtags('主标题 #工作', content)).toEqual(['工作', '发布', 'TidyDesk-v1']);
    expect(extractUrls(content)).toEqual([
      'https://example.com/docs#anchor-1',
      'https://en.wikipedia.org/wiki/Rust_(programming_language)'
    ]);

    expect(splitHighlightSegments('TidyDesk 快捷记录升级', '快捷 升级')).toEqual([
      { text: 'TidyDesk ', highlighted: false },
      { text: '快捷', highlighted: true },
      { text: '记录', highlighted: false },
      { text: '升级', highlighted: true }
    ]);

    const nowMs = String(Date.now());
    const notes: QuickNote[] = [
      {
        id: 'n1',
        title: '线上排障 #运维',
        content: '重启服务',
        pinned: true,
        favorite: false,
        createdAt: nowMs,
        updatedAt: nowMs
      },
      {
        id: 'n2',
        title: '灵感记录 #产品',
        content: '做个标签筛选 #运维',
        pinned: false,
        favorite: false,
        createdAt: '100',
        updatedAt: '100'
      }
    ];
    expect(collectAllHashtags(notes)).toEqual([
      { tag: '运维', count: 2 },
      { tag: '产品', count: 1 }
    ]);

    const stuckSet = new Set(['n2']);
    expect(
      noteMatchesFilter(notes[0], {
        query: '排障',
        tab: 'starred',
        tag: '运维',
        stuckNoteIds: stuckSet
      })
    ).toBe(true);
    expect(
      noteMatchesFilter(notes[1], {
        query: '',
        tab: 'stuck',
        tag: '产品',
        stuckNoteIds: stuckSet
      })
    ).toBe(true);
    expect(
      noteMatchesFilter(notes[1], {
        query: '',
        tab: 'today',
        tag: null,
        stuckNoteIds: stuckSet
      })
    ).toBe(false);
    expect(isQuickNoteConflictError(new Error('[CONFLICT] mismatch'))).toBe(true);
    expect(isQuickNoteConflictError(new Error('network error'))).toBe(false);
  });
});
