import React, { useEffect, useMemo, useRef } from 'react';
import {
  AlertTriangle,
  CheckSquare,
  Clipboard,
  Copy,
  ExternalLink,
  Hash,
  Link2,
  ListChecks,
  ListTodo,
  Loader2,
  Pin,
  Plus,
  Save,
  Search,
  Square,
  Star,
  StickyNote,
  Trash2
} from 'lucide-react';
import { useQuickNotes } from './useQuickNotes';
import {
  appendChecklistLine,
  formatTimeLabel,
  notePreview,
  parseChecklistItems,
  QuickNoteTabFilter,
  SortMode,
  splitHighlightSegments,
  titleFromContent,
  toggleChecklistLine
} from './utils';

interface QuickNotesPanelProps {
  onRequestCloseWindow?: () => void;
}

const HighlightText: React.FC<{ text: string; query: string }> = ({ text, query }) => {
  const segments = useMemo(() => splitHighlightSegments(text, query), [text, query]);
  return (
    <>
      {segments.map((seg, idx) =>
        seg.highlighted ? (
          <mark
            key={idx}
            className="rounded bg-amber-200/80 px-0.5 text-slate-900"
          >
            {seg.text}
          </mark>
        ) : (
          <React.Fragment key={idx}>{seg.text}</React.Fragment>
        )
      )}
    </>
  );
};

export const QuickNotesPanel: React.FC<QuickNotesPanelProps> = ({ onRequestCloseWindow }) => {
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const contentTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const hasAutoFocusedInitialRef = useRef(false);

  const {
    notes,
    stuckNoteIds,
    selectedNoteId,
    selectedNote,
    draftTitle,
    setDraftTitle,
    draftContent,
    setDraftContent,
    draftPinned,
    setDraftPinned,
    draftFavorite,
    setDraftFavorite,
    isLoading,
    isSaving,
    isDirty,
    isImportingClipboard,
    searchQuery,
    setSearchQuery,
    tabFilter,
    setTabFilter,
    selectedTag,
    setSelectedTag,
    allTags,
    sortMode,
    setSortMode,
    notice,
    error,
    conflictState,
    lastConvertedNoteId,
    clipboardSuggestion,
    editorFocusRequest,
    detectedUrls,
    filteredNotes,
    noteSections,
    preloadClipboardDraft,
    importClipboardSuggestion,
    dismissClipboardSuggestion,
    beginNewNote,
    selectNote,
    stepSelection,
    flushSaveWithStatus,
    saveNote,
    resolveConflictAcceptRemote,
    resolveConflictForceOverwrite,
    removeNote,
    copyNote,
    copyRawText,
    openExternalUrl,
    stickNoteToDesktop,
    unstickNoteFromDesktop,
    stickCurrentDraftToDesktop,
    convertCurrentDraftToTodo
  } = useQuickNotes();

  const isSelectedStuck = Boolean(selectedNote && stuckNoteIds.has(selectedNote.id));
  const checklistItems = useMemo(() => parseChecklistItems(draftContent), [draftContent]);

  // Auto-focus editor once initial load completes in blank new-note mode or on reopen
  useEffect(() => {
    if (!isLoading && !hasAutoFocusedInitialRef.current) {
      hasAutoFocusedInitialRef.current = true;
      if (!selectedNoteId) {
        window.setTimeout(() => contentTextareaRef.current?.focus(), 0);
      }
    }
  }, [isLoading, selectedNoteId]);

  useEffect(() => {
    if (editorFocusRequest > 0) {
      window.setTimeout(() => contentTextareaRef.current?.focus(), 0);
    }
  }, [editorFocusRequest]);

  const titlePlaceholder = useMemo(() => {
    const trimmedContent = draftContent.trim();
    if (!trimmedContent) {
      return '记录标题（留空时自动取内容首行）';
    }
    return `自动标题：${titleFromContent(trimmedContent)}`;
  }, [draftContent]);

  const handleStartNewNote = async () => {
    const ok = await beginNewNote();
    if (ok) {
      window.setTimeout(() => contentTextareaRef.current?.focus(), 0);
    }
  };

  return (
    <div
      className="grid flex-1 grid-cols-1 gap-4 md:min-h-0 md:grid-cols-[300px_minmax(0,1fr)]"
      onKeyDown={event => {
        const mod = event.ctrlKey || event.metaKey;
        const keyLower = event.key.toLowerCase();

        if (mod && keyLower === 's') {
          event.preventDefault();
          void saveNote();
          return;
        }
        if (mod && keyLower === 'n') {
          event.preventDefault();
          void handleStartNewNote();
          return;
        }
        if (mod && event.key === 'Enter') {
          event.preventDefault();
          void saveNote().then(saved => {
            if (saved !== null || (!draftTitle.trim() && !draftContent.trim())) {
              onRequestCloseWindow?.();
            }
          });
          return;
        }
        if (mod && keyLower === 'f') {
          event.preventDefault();
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
          return;
        }
        if (event.key === 'Escape') {
          event.stopPropagation();
          if (searchQuery.trim()) {
            setSearchQuery('');
            return;
          }
          void flushSaveWithStatus().then(res => {
            if (res.ok) {
              onRequestCloseWindow?.();
            }
          });
          return;
        }
        if (
          (event.key === 'ArrowUp' || event.key === 'ArrowDown') &&
          document.activeElement !== contentTextareaRef.current &&
          document.activeElement?.tagName !== 'INPUT' &&
          document.activeElement?.tagName !== 'SELECT'
        ) {
          event.preventDefault();
          void stepSelection(event.key === 'ArrowDown' ? 1 : -1);
        }
      }}
    >
      {/* 左侧：记录卡片列表 */}
      <aside className="order-2 flex min-h-0 min-w-0 flex-col rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-sm md:order-1">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="text-[13px] font-bold text-slate-800">记录卡片</div>
            <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
              {filteredNotes.length}/{notes.length}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleStartNewNote()}
            title="新建空白记录 (Ctrl+N)"
            className="inline-flex h-6 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-[10px] font-semibold text-slate-700 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800"
          >
            <Plus size={12} />
            新建
          </button>
        </div>

        <div className="mb-2 grid grid-cols-[minmax(0,1fr)_92px] gap-2">
          <div className="relative min-w-0">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 text-slate-400" size={14} />
            <input
              ref={searchInputRef}
              value={searchQuery}
              onChange={event => setSearchQuery(event.target.value)}
              className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-2.5 text-[12px] text-slate-800 outline-none placeholder:text-slate-400 focus:border-amber-400 focus:bg-white"
              placeholder="搜索记录 (Ctrl+F)..."
            />
          </div>
          <select
            value={sortMode}
            onChange={event => setSortMode(event.target.value as SortMode)}
            className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 text-[11px] font-semibold text-slate-700 outline-none focus:border-amber-400 focus:bg-white"
          >
            <option value="updated">最近更新</option>
            <option value="created">创建时间</option>
            <option value="title">标题排序</option>
          </select>
        </div>

        {/* 快速分类筛选 Tab */}
        <div className="mb-2 flex flex-wrap items-center gap-1">
          {(
            [
              { id: 'all', label: '全部' },
              { id: 'starred', label: '置顶/收藏' },
              { id: 'stuck', label: '已贴桌面' },
              { id: 'today', label: '今日' }
            ] as Array<{ id: QuickNoteTabFilter; label: string }>
          ).map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setTabFilter(tab.id)}
              className={`rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors ${
                tabFilter === tab.id
                  ? 'bg-slate-800 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* #标签筛选条 */}
        {allTags.length > 0 && (
          <div className="mb-2.5 flex max-h-14 flex-wrap gap-1 overflow-y-auto pr-0.5">
            {allTags.slice(0, 12).map(({ tag, count }) => {
              const active = selectedTag?.toLowerCase() === tag.toLowerCase();
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setSelectedTag(active ? null : tag)}
                  className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors ${
                    active
                      ? 'bg-amber-500 text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-600 hover:border-amber-300 hover:bg-amber-50'
                  }`}
                >
                  <Hash size={10} />
                  {tag}
                  <span className="opacity-70">{count}</span>
                </button>
              );
            })}
          </div>
        )}

        {isLoading ? (
          <div className="grid min-h-[140px] flex-1 place-items-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-5 text-center text-[12px] leading-5 text-slate-500">
            <div className="flex items-center gap-2">
              <Loader2 size={14} className="animate-spin text-amber-500" />
              正在读取快捷记录...
            </div>
          </div>
        ) : notes.length === 0 ? (
          <div className="grid min-h-[140px] flex-1 place-items-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-5 text-center text-[12px] leading-5 text-slate-500">
            还没有快捷记录。
            <br />
            在右侧直接书写即可自动生成卡片。
          </div>
        ) : filteredNotes.length === 0 ? (
          <div className="grid min-h-[140px] flex-1 place-items-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-5 text-center text-[12px] leading-5 text-slate-500">
            当前筛选条件下暂无匹配记录。
          </div>
        ) : (
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
            {noteSections.map(section => (
              <div key={section.key}>
                <div className="mb-1.5 flex items-center justify-between">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400">{section.label}</div>
                  <div className="font-mono text-[10px] text-slate-400">{section.notes.length}</div>
                </div>
                <div className="grid gap-2">
                  {section.notes.map(note => {
                    const isSelected = note.id === selectedNoteId;
                    const isStuck = stuckNoteIds.has(note.id);
                    const preview = notePreview(note.content);
                    return (
                      <button
                        key={note.id}
                        type="button"
                        onClick={() => void selectNote(note)}
                        className={`w-full min-w-0 rounded-xl border px-3 py-2.5 text-left transition-all ${
                          isSelected
                            ? 'border-amber-400 bg-amber-50/75 ring-1 ring-amber-200'
                            : 'border-slate-200/90 bg-slate-50/50 hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[13px] font-bold text-slate-800">
                              <HighlightText text={note.title} query={searchQuery} />
                            </div>
                            <div className="mt-0.5 text-[10px] uppercase tracking-[0.16em] text-slate-400">
                              {formatTimeLabel(note.updatedAt)}
                            </div>
                            {(note.pinned || note.favorite || isStuck) && (
                              <div className="mt-1.5 flex flex-wrap gap-1.5">
                                {isStuck && (
                                  <span
                                    role="button"
                                    tabIndex={0}
                                    onClick={event => {
                                      event.stopPropagation();
                                      void stickNoteToDesktop(note.id);
                                    }}
                                    onKeyDown={event => {
                                      if (event.key === 'Enter' || event.key === ' ') {
                                        event.preventDefault();
                                        event.stopPropagation();
                                        void stickNoteToDesktop(note.id);
                                      }
                                    }}
                                    title="点击置前聚焦桌面便签"
                                    className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100"
                                  >
                                    <StickyNote size={10} />
                                    已贴桌面
                                  </span>
                                )}
                                {note.pinned && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700 ring-1 ring-amber-200">
                                    <Pin size={10} />
                                    置顶
                                  </span>
                                )}
                                {note.favorite && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-fuchsia-50 px-2 py-0.5 text-[10px] font-medium text-fuchsia-700 ring-1 ring-fuchsia-200">
                                    <Star size={10} className="fill-current" />
                                    收藏
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-0.5">
                            <span
                              role="button"
                              tabIndex={0}
                              onClick={event => {
                                event.stopPropagation();
                                if (isStuck) {
                                  void unstickNoteFromDesktop(note.id);
                                } else {
                                  void stickNoteToDesktop(note.id);
                                }
                              }}
                              onKeyDown={event => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  if (isStuck) {
                                    void unstickNoteFromDesktop(note.id);
                                  } else {
                                    void stickNoteToDesktop(note.id);
                                  }
                                }
                              }}
                              className={`rounded-md p-1.5 transition-colors ${
                                isStuck
                                  ? 'bg-emerald-50 text-emerald-600 hover:bg-rose-50 hover:text-rose-600'
                                  : 'text-slate-400 hover:bg-amber-50 hover:text-amber-600'
                              }`}
                              title={isStuck ? '从桌面收起便签' : '贴到桌面（独立便签）'}
                            >
                              <StickyNote size={13} />
                            </span>
                            <span
                              role="button"
                              tabIndex={0}
                              onClick={event => {
                                event.stopPropagation();
                                void copyNote(note);
                              }}
                              onKeyDown={event => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  void copyNote(note);
                                }
                              }}
                              className="rounded-md p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                              title="复制"
                            >
                              <Copy size={13} />
                            </span>
                            <span
                              role="button"
                              tabIndex={0}
                              onClick={event => {
                                event.stopPropagation();
                                void removeNote(note.id);
                              }}
                              onKeyDown={event => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  void removeNote(note.id);
                                }
                              }}
                              className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              title="删除"
                            >
                              <Trash2 size={13} />
                            </span>
                          </div>
                        </div>
                        <div className="mt-1.5 line-clamp-2 text-[11px] leading-4 text-slate-500">
                          {preview ? <HighlightText text={preview} query={searchQuery} /> : '空白记录'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </aside>

      {/* 右侧：专注编辑区与紧凑分组工具条 */}
      <section className="order-1 flex min-h-0 min-w-0 flex-col rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm md:order-2">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-bold text-slate-900">{selectedNote ? '编辑记录' : '新建记录'}</h2>
              {selectedNote && (
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] text-slate-500">
                  {formatTimeLabel(selectedNote.updatedAt)}
                </span>
              )}
              {isSaving ? (
                <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-sky-700">
                  正在保存...
                </span>
              ) : isDirty ? (
                <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700">
                  草稿未落盘（即将自动保存）
                </span>
              ) : selectedNote ? (
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                  已自动保存
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-[11px] leading-4 text-slate-500">
              标题留空将实时取正文首行，支持 `#标签` 分类与剪贴板一键带入。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
              <button
                type="button"
                onClick={() => setDraftPinned(value => !value)}
                title={draftPinned ? '取消置顶' : '置顶记录'}
                className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[11px] font-semibold transition-colors ${
                  draftPinned
                    ? 'bg-amber-100 text-amber-800'
                    : 'text-slate-500 hover:bg-white hover:text-slate-800'
                }`}
              >
                <Pin size={13} />
                {draftPinned ? '已置顶' : '置顶'}
              </button>
              <button
                type="button"
                onClick={() => setDraftFavorite(value => !value)}
                title={draftFavorite ? '取消收藏' : '收藏记录'}
                className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[11px] font-semibold transition-colors ${
                  draftFavorite
                    ? 'bg-fuchsia-100 text-fuchsia-800'
                    : 'text-slate-500 hover:bg-white hover:text-slate-800'
                }`}
              >
                <Star size={13} className={draftFavorite ? 'fill-current' : ''} />
                {draftFavorite ? '已收藏' : '收藏'}
              </button>
            </div>

            <div className="hidden h-5 w-px bg-slate-200 sm:block" />

            <button
              type="button"
              onClick={() => void preloadClipboardDraft('manual')}
              className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-[11px] font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50"
            >
              {isImportingClipboard ? <Loader2 size={13} className="animate-spin" /> : <Clipboard size={13} className="text-slate-500" />}
              剪贴板
            </button>
            <button
              type="button"
              onClick={() => void handleStartNewNote()}
              title="新建空白记录 (Ctrl+N)"
              className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-[11px] font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50"
            >
              <Plus size={13} className="text-slate-500" />
              新建
            </button>
            <button
              type="button"
              onClick={() => void stickCurrentDraftToDesktop()}
              disabled={!selectedNoteId && !draftTitle.trim() && !draftContent.trim()}
              title={isSelectedStuck ? '点击从桌面收起该便签' : '将当前记录作为可编辑便签贴到桌面'}
              className={`inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                isSelectedStuck
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700'
                  : 'border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100'
              }`}
            >
              <StickyNote size={13} />
              {isSelectedStuck ? '已贴桌面' : '贴到桌面'}
            </button>
            <button
              type="button"
              onClick={() => void saveNote()}
              disabled={isSaving || (!draftTitle.trim() && !draftContent.trim())}
              title="保存 (Ctrl+S；Ctrl+Enter 保存并收起)"
              className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-sky-500 bg-sky-500 px-3.5 text-[11px] font-bold text-white shadow-sm transition-colors hover:bg-sky-600 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400"
            >
              {isSaving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
              保存
            </button>
          </div>
        </div>

        {/* 乐观并发冲突横幅 */}
        {conflictState && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
            <div className="flex items-center gap-2">
              <AlertTriangle size={14} className="shrink-0 text-amber-600" />
              <span>
                {conflictState.remoteNote
                  ? '该记录已在桌面便签或后台同步中被更新，避免静默覆盖。'
                  : '该记录已在其他窗口或同步中被删除。'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={resolveConflictAcceptRemote}
                className="rounded-md border border-amber-300 bg-white px-2.5 py-1 text-[10px] font-semibold text-amber-900 hover:bg-amber-100"
              >
                {conflictState.remoteNote ? '加载最新版本' : '放弃并返回新建'}
              </button>
              <button
                type="button"
                onClick={() => void resolveConflictForceOverwrite()}
                className="rounded-md bg-amber-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-amber-700"
              >
                {conflictState.remoteNote ? '覆盖保存我的修改' : '重新保存为新记录'}
              </button>
            </div>
          </div>
        )}

        {/* 非侵入式剪贴板导入建议条 */}
        {clipboardSuggestion && !conflictState && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/80 px-3 py-2 text-[11px] text-sky-900">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Clipboard size={13} className="shrink-0 text-sky-600" />
              <span className="truncate">
                剪贴板检测到文本：{clipboardSuggestion.replace(/\s+/g, ' ').slice(0, 60)}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => importClipboardSuggestion()}
                className="rounded-md bg-sky-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-sky-700"
              >
                导入为草稿
              </button>
              <button
                type="button"
                onClick={dismissClipboardSuggestion}
                className="rounded-md border border-sky-200 bg-white px-2 py-1 text-[10px] font-medium text-slate-600 hover:bg-slate-50"
              >
                忽略
              </button>
            </div>
          </div>
        )}

        <div className="mt-3.5 flex min-h-0 flex-1 flex-col gap-3">
          <label className="grid gap-1.5">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] font-semibold text-slate-600">标题</span>
              <span className="text-[10px] text-slate-400">留空时自动跟随正文首行</span>
            </div>
            <input
              value={draftTitle}
              onChange={event => setDraftTitle(event.target.value)}
              className="h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 text-[13px] font-semibold text-slate-900 outline-none placeholder:text-slate-400 focus:border-amber-400 focus:bg-white"
              placeholder={titlePlaceholder}
            />
          </label>

          <label className="flex min-h-0 flex-1 flex-col gap-1.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-slate-600">内容</span>
                <button
                  type="button"
                  onClick={() => {
                    setDraftContent(prev => appendChecklistLine(prev));
                    window.setTimeout(() => contentTextareaRef.current?.focus(), 0);
                  }}
                  title="在末尾插入可勾选清单项 (- [ ])"
                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-100"
                >
                  <ListChecks size={11} />
                  插入清单
                </button>
                <button
                  type="button"
                  onClick={() => void convertCurrentDraftToTodo()}
                  disabled={!draftTitle.trim() && !draftContent.trim()}
                  title="将当前记录复制为待办看板卡片"
                  className="inline-flex items-center gap-1 rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700 hover:bg-sky-100 disabled:opacity-40"
                >
                  <ListTodo size={11} />
                  转待办
                </button>
              </div>
              <span className="text-[10px] text-slate-400">
                {draftContent.trim()
                  ? `${draftContent.trim().length} 字 · Ctrl+Enter 保存收起`
                  : 'Ctrl+S 保存 · Ctrl+N 新建 · Ctrl+Enter 保存收起'}
              </span>
            </div>
            <textarea
              ref={contentTextareaRef}
              value={draftContent}
              onChange={event => setDraftContent(event.target.value)}
              className="min-h-[160px] w-full min-w-0 flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-[12px] leading-6 text-slate-800 outline-none placeholder:text-slate-400 focus:border-amber-400 focus:bg-white"
              placeholder="写下想法、待复制文本、命令、#标签，或用 - [ ] 创建清单..."
            />
          </label>

          {detectedUrls.length > 0 && (
            <div className="flex max-h-20 shrink-0 flex-wrap items-center gap-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-2">
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500">
                <Link2 size={11} />
                链接直达
              </span>
              {detectedUrls.slice(0, 6).map(url => (
                <div
                  key={url}
                  className="inline-flex max-w-full items-center overflow-hidden rounded-full border border-sky-200 bg-white text-[10px]"
                >
                  <button
                    type="button"
                    onClick={() => void openExternalUrl(url)}
                    title={`在默认浏览器打开 ${url}`}
                    className="inline-flex max-w-[220px] items-center gap-1 truncate px-2 py-0.5 font-medium text-sky-700 hover:bg-sky-50"
                  >
                    <ExternalLink size={10} className="shrink-0" />
                    <span className="truncate">{url}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyRawText(url, '链接')}
                    title="复制链接"
                    className="border-l border-sky-100 px-1.5 py-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <Copy size={10} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {checklistItems.length > 0 && (
            <div className="max-h-28 shrink-0 space-y-1 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/80 p-2.5">
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                清单项（点击直接切换）
              </div>
              {checklistItems.map(item => (
                <button
                  key={item.lineIndex}
                  type="button"
                  onClick={() => setDraftContent(prev => toggleChecklistLine(prev, item.lineIndex))}
                  className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-[11px] hover:bg-white"
                >
                  {item.checked ? (
                    <CheckSquare size={13} className="shrink-0 text-emerald-600" />
                  ) : (
                    <Square size={13} className="shrink-0 text-slate-400" />
                  )}
                  <span className={`truncate ${item.checked ? 'text-slate-400 line-through' : 'text-slate-700'}`}>
                    {item.text || '（空清单项）'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {notice && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-emerald-600">
            <span>{notice}</span>
            {lastConvertedNoteId && (
              <button
                type="button"
                onClick={() => void removeNote(lastConvertedNoteId, { skipConfirm: true })}
                className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700"
              >
                <Trash2 size={10} />
                从速记中移除
              </button>
            )}
          </div>
        )}
        {error && !conflictState && (
          <div className="mt-2.5 text-[11px] font-medium text-rose-600">{error}</div>
        )}
      </section>
    </div>
  );
};
