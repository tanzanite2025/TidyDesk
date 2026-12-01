import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  Check,
  CheckSquare,
  Edit3,
  Eye,
  FileText,
  Heading1,
  Italic,
  Link,
  List,
  Loader2,
  Table2,
  Trash2,
  X
} from 'lucide-react';
import { useTodos } from '../../context/TodoContext';
import type {
  TodoAttachmentFocalPoint,
  TodoAttachmentPreviewMode,
  TodoCard,
  TodoPriority,
  TodoSubtask
} from '../../types/todo';
import { MarkdownPreview } from './MarkdownPreview';
import { getTodoPriorityMeta, normalizeTodoPriority, TODO_PRIORITY_OPTIONS } from './priority';
import { isAttachmentFileOversized, isImageFile } from './mediaUtils';
import { TodoAttachmentsSection } from './TodoAttachmentsSection';
import { TodoCameraModal } from './TodoCameraModal';
import { clearCommentDraftCache, TodoCommentsSection } from './TodoCommentsSection';
import { TodoSubtasksSection } from './TodoSubtasksSection';

type EditorMode = 'write' | 'preview';

const MarkdownToolbar: React.FC<{
  mode: EditorMode;
  onModeChange: (mode: EditorMode) => void;
  onInsert: (before: string, after?: string, placeholder?: string) => void;
}> = ({ mode, onModeChange, onInsert }) => (
  <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-slate-50/90 px-3 py-1.5">
    <button
      type="button"
      title="标题"
      onClick={() => onInsert('# ', '', '标题')}
      className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
    >
      <Heading1 size={14} />
    </button>
    <button
      type="button"
      title="列表"
      onClick={() => onInsert('- ', '', '列表项')}
      className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
    >
      <List size={14} />
    </button>
    <button
      type="button"
      title="任务项"
      onClick={() => onInsert('- [ ] ', '', '任务')}
      className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
    >
      <CheckSquare size={14} />
    </button>
    <button
      type="button"
      title="加粗"
      onClick={() => onInsert('**', '**', '加粗')}
      className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
    >
      <Bold size={14} />
    </button>
    <button
      type="button"
      title="斜体"
      onClick={() => onInsert('*', '*', '斜体')}
      className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
    >
      <Italic size={14} />
    </button>
    <button
      type="button"
      title="链接"
      onClick={() => onInsert('[', '](https://)', '链接文字')}
      className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
    >
      <Link size={14} />
    </button>
    <button
      type="button"
      title="表格"
      onClick={() => onInsert('\n| 项目 | 说明 |\n| --- | --- |\n| ', ' |  |\n', '内容')}
      className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
    >
      <Table2 size={14} />
    </button>
    <div className="ml-auto flex rounded-md border border-slate-200 bg-slate-200/60 p-0.5">
      <button
        type="button"
        title="编辑"
        onClick={() => onModeChange('write')}
        className={`rounded px-2 py-1 ${
          mode === 'write'
            ? 'bg-white text-slate-900 shadow-xs'
            : 'text-slate-500 hover:text-slate-800'
        }`}
      >
        <Edit3 size={13} />
      </button>
      <button
        type="button"
        title="预览"
        onClick={() => onModeChange('preview')}
        className={`rounded px-2 py-1 ${
          mode === 'preview'
            ? 'bg-white text-slate-900 shadow-xs'
            : 'text-slate-500 hover:text-slate-800'
        }`}
      >
        <Eye size={13} />
      </button>
    </div>
  </div>
);

interface TodoCardModalProps {
  mode: 'create' | 'detail';
  defaultColumnId?: string;
  selectedCardSummary: TodoCard | null;
  onSwitchToDetail: (cardId: string) => void;
  onClose: () => void;
}

/**
 * Unified centered Create & Detail workbench modal: adapts between 2-column desktop workbench
 * (left description/subtasks, right layered media gallery) on >=1024px viewports and single-column scroll on narrow screens.
 */
export const TodoCardModal: React.FC<TodoCardModalProps> = ({
  mode,
  defaultColumnId = 'todo',
  selectedCardSummary,
  onSwitchToDetail,
  onClose
}) => {
  const {
    board,
    isUploadingAttachment,
    error: contextError,
    createCard,
    updateCard,
    deleteCard,
    moveCard,
    getCardDetail,
    addAttachmentBytes,
    pickAndAddAttachment,
    deleteAttachment,
    setCardCover,
    updateAttachmentMeta,
    startSnipForCard,
    markCardCommentsRead,
    clearError
  } = useTodos();

  // Detail state hydrated on demand from Rust (driven by summary revision changes)
  const [detailCard, setDetailCard] = useState<TodoCard | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);

  // Shared draft state
  const [title, setTitle] = useState('');
  const [columnId, setColumnId] = useState(defaultColumnId);
  const [priority, setPriority] = useState<TodoPriority>('normal');
  const [content, setContent] = useState('');
  const [subtasks, setSubtasks] = useState<TodoSubtask[]>([]);
  const [editorMode, setEditorMode] = useState<EditorMode>('write');
  const [isDirty, setIsDirty] = useState(false);
  const [hasUnsavedCommentDraft, setHasUnsavedCommentDraft] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [modalNotice, setModalNotice] = useState<string | null>(null);
  const [cameraTarget, setCameraTarget] = useState<{ subtaskId: string | null } | null>(null);
  const [activeMediaSubtaskId, setActiveMediaSubtaskId] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const draftRef = useRef({ cardId: null as string | null, title: '', content: '' });
  const isDirtyRef = useRef(false);
  isDirtyRef.current = isDirty;
  const subtaskSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pendingSubtaskSavesRef = useRef(0);

  // Reset form when entering Create mode
  useEffect(() => {
    if (mode !== 'create') return;
    setDetailCard(null);
    setTitle('');
    setColumnId(defaultColumnId);
    setPriority('normal');
    setContent('');
    setSubtasks([]);
    setEditorMode('write');
    setIsDirty(false);
    setModalNotice(null);
    setCameraTarget(null);
    setActiveMediaSubtaskId(null);
  }, [defaultColumnId, mode]);

  const saveDetailDraft = useCallback(
    async (cardId: string, nextTitle: string, nextContent: string) => {
      const saved = await updateCard({ id: cardId, title: nextTitle, content: nextContent });
      const latest = draftRef.current;
      if (saved && latest.cardId === cardId && latest.title === nextTitle && latest.content === nextContent) {
        setIsDirty(false);
      }
      return saved;
    },
    [updateCard]
  );

  // Hydrate Detail mode whenever cardId or card revision changes (Single Source of Truth)
  useEffect(() => {
    if (mode !== 'detail' || !selectedCardSummary) {
      return;
    }

    const isImmediateCardSwitch = detailCard !== null && detailCard.id !== selectedCardSummary.id;
    if (isImmediateCardSwitch) {
      if (isDirtyRef.current && draftRef.current.cardId === detailCard.id) {
        void saveDetailDraft(detailCard.id, draftRef.current.title, draftRef.current.content);
      }
      setDetailCard(null);
      setTitle(selectedCardSummary.title);
      setColumnId(selectedCardSummary.columnId);
      setPriority(normalizeTodoPriority(selectedCardSummary.priority));
      setContent(selectedCardSummary.content ?? '');
      setSubtasks([]);
      setEditorMode('write');
      setIsDirty(false);
      setModalNotice(null);
      setCameraTarget(null);
      setActiveMediaSubtaskId(null);
    }

    let disposed = false;
    setIsLoadingDetail(prev => prev || detailCard?.id !== selectedCardSummary.id);
    void getCardDetail(selectedCardSummary.id)
      .then(detail => {
        if (disposed || !detail) return;
        const isInitialHydrate = detailCard?.id !== detail.id;
        setDetailCard(detail);
        if (isInitialHydrate) {
          setTitle(detail.title);
          setContent(detail.content ?? '');
          setEditorMode('write');
          setIsDirty(false);
          setModalNotice(null);
        } else if (!isDirtyRef.current) {
          setTitle(detail.title);
          setContent(detail.content ?? '');
        }
        setColumnId(detail.columnId);
        setPriority(normalizeTodoPriority(detail.priority));
        if (isInitialHydrate || pendingSubtaskSavesRef.current === 0) {
          setSubtasks(detail.subtasks || []);
        }
      })
      .finally(() => {
        if (!disposed) setIsLoadingDetail(false);
      });

    return () => {
      disposed = true;
    };
  }, [
    detailCard?.id,
    getCardDetail,
    mode,
    saveDetailDraft,
    selectedCardSummary?.id,
    selectedCardSummary?.revision
  ]);

  useEffect(() => {
    draftRef.current = {
      cardId: mode === 'detail' ? selectedCardSummary?.id ?? null : null,
      title,
      content
    };
  }, [content, mode, selectedCardSummary?.id, title]);

  // Clear unread badge on open (and when new unread comments sync while modal stays open)
  useEffect(() => {
    if (mode !== 'detail' || !selectedCardSummary?.id) return;
    if ((selectedCardSummary.unreadCommentCount ?? 0) > 0) {
      void markCardCommentsRead(selectedCardSummary.id);
    }
  }, [
    markCardCommentsRead,
    mode,
    selectedCardSummary?.id,
    selectedCardSummary?.unreadCommentCount
  ]);

  const activeCard = useMemo(() => {
    if (mode !== 'detail') return null;
    if (detailCard && selectedCardSummary && detailCard.id === selectedCardSummary.id) {
      return {
        ...detailCard,
        ...selectedCardSummary,
        content: detailCard.content ?? selectedCardSummary.content ?? '',
        subtasks: detailCard.subtasks ?? selectedCardSummary.subtasks ?? [],
        attachments: detailCard.attachments ?? selectedCardSummary.attachments ?? []
      };
    }
    return selectedCardSummary;
  }, [detailCard, mode, selectedCardSummary]);

  useEffect(() => {
    if (mode !== 'detail' || !activeCard || !isDirty) return undefined;
    const cardId = activeCard.id;
    const nextTitle = title;
    const nextContent = content;
    const timer = window.setTimeout(() => {
      void saveDetailDraft(cardId, nextTitle, nextContent);
    }, 700);
    return () => window.clearTimeout(timer);
  }, [activeCard, content, isDirty, mode, saveDetailDraft, title]);

  // Flush unsaved draft when window hides (e.g., user clicks window close button or minimizes)
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden && mode === 'detail' && activeCard && isDirty) {
        void saveDetailDraft(activeCard.id, title, content);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [activeCard, content, isDirty, mode, saveDetailDraft, title]);

  const handleRequestClose = async () => {
    if (isSubmitting) return;
    if (mode === 'create') {
      const hasDraft = Boolean(title.trim() || content.trim() || subtasks.length > 0);
      if (hasDraft && !confirm('当前新建任务尚未保存，确定放弃并关闭吗？')) {
        return;
      }
      onClose();
      return;
    }
    if (mode === 'detail' && activeCard && isDirty) {
      const saved = await saveDetailDraft(activeCard.id, title, content);
      if (!saved) {
        setModalNotice('保存任务修改失败，已保留当前编辑内容，请稍后重试。');
        return;
      }
    }
    if (mode === 'detail' && hasUnsavedCommentDraft) {
      if (!confirm('评论输入框中还有未发送的草稿，确定放弃并关闭吗？')) {
        return;
      }
      if (activeCard) {
        clearCommentDraftCache(activeCard.id);
      }
    }
    clearError();
    onClose();
  };

  const materializeCreateCard = async (): Promise<TodoCard | null> => {
    if (isSubmitting) return null;
    setIsSubmitting(true);
    setModalNotice(null);
    clearError();
    try {
      const created = await createCard({
        title: title.trim() || '新待办',
        content,
        columnId,
        priority,
        subtasks: subtasks.map(item => ({
          id: item.id,
          title: item.title,
          completed: item.completed,
          position: item.position || undefined
        }))
      });
      return created;
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmitCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    const created = await materializeCreateCard();
    if (created) {
      clearError();
      onClose();
    }
  };

  const uploadImageFiles = useCallback(
    async (cardId: string, files: FileList | File[], subtaskId: string | null = null) => {
      const fileList = Array.from(files);
      const unsupported: string[] = [];
      const oversized: string[] = [];

      for (const file of fileList) {
        if (!isImageFile(file)) {
          unsupported.push(file.name);
          continue;
        }
        if (isAttachmentFileOversized(file)) {
          oversized.push(file.name);
          continue;
        }
        const buffer = await file.arrayBuffer();
        await addAttachmentBytes({
          cardId,
          subtaskId,
          fileName: file.name || `image-${Date.now()}.png`,
          bytes: Array.from(new Uint8Array(buffer))
        });
      }

      const notices: string[] = [];
      if (unsupported.length > 0) {
        notices.push(`仅支持 PNG / JPG / WebP / GIF / BMP 位图格式，已跳过：${unsupported.join('、')}`);
      }
      if (oversized.length > 0) {
        notices.push(`单张图片不可超过 20 MB，已跳过：${oversized.join('、')}`);
      }
      setModalNotice(notices.length > 0 ? notices.join('；') : null);
    },
    [addAttachmentBytes]
  );

  const runMediaAction = async (fn: (cardId: string) => Promise<void>) => {
    if (mode === 'detail' && activeCard) {
      await subtaskSaveQueueRef.current;
      if (isDirty) {
        await saveDetailDraft(activeCard.id, title, content);
      }
      await fn(activeCard.id);
      return;
    }
    const created = await materializeCreateCard();
    if (!created) return;
    onSwitchToDetail(created.id);
    await fn(created.id);
  };

  const pasteActionRef = useRef<(blob: File) => Promise<void>>(async () => {});
  pasteActionRef.current = async (blob: File) => {
    const targetSubtaskId = activeMediaSubtaskId;
    await runMediaAction(cardId => uploadImageFiles(cardId, [blob], targetSubtaskId));
  };

  // Global modal paste listener so Ctrl+V works even when focus is outside input fields
  useEffect(() => {
    if (cameraTarget) return undefined;
    const onPaste = (event: ClipboardEvent) => {
      const items = Array.from(event.clipboardData?.items || []);
      const imageItem = items.find(
        item => item.type.startsWith('image/') && item.type !== 'image/svg+xml'
      );
      const blob = imageItem?.getAsFile();
      if (!blob) return;
      event.preventDefault();
      void pasteActionRef.current(blob);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [cameraTarget]);

  const handleSubtasksChange = async (nextSubtasks: TodoSubtask[]) => {
    setSubtasks(nextSubtasks);
    if (mode !== 'detail' || !activeCard) return;

    const cardId = activeCard.id;
    const serialized = nextSubtasks.map(item => ({
      id: item.id,
      title: item.title,
      completed: item.completed,
      position: item.position || undefined,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt
    }));

    pendingSubtaskSavesRef.current += 1;
    const task = subtaskSaveQueueRef.current.then(async () => {
      try {
        const ok = await updateCard({ id: cardId, subtasks: serialized });
        if (!ok) {
          const fresh = await getCardDetail(cardId);
          if (fresh && draftRef.current.cardId === cardId) {
            setDetailCard(fresh);
            setSubtasks(fresh.subtasks || []);
          }
        }
      } finally {
        pendingSubtaskSavesRef.current = Math.max(0, pendingSubtaskSavesRef.current - 1);
      }
    });
    subtaskSaveQueueRef.current = task.catch(() => undefined);
    await task;
  };

  const handleUpdateAttachmentMeta = async (
    attachmentId: string,
    patch: { focalPoint?: TodoAttachmentFocalPoint; previewMode?: TodoAttachmentPreviewMode },
    subtaskId: string | null = null
  ) => {
    if (mode !== 'detail' || !activeCard) return;
    await updateAttachmentMeta({
      cardId: activeCard.id,
      subtaskId,
      attachmentId,
      focalPoint: patch.focalPoint,
      previewMode: patch.previewMode
    });
  };

  const insertMarkdown = (before: string, after = '', placeholder = '文本') => {
    const target = textareaRef.current;
    if (!target) {
      setContent(prev => `${prev}${before}${placeholder}${after}`);
      if (mode === 'detail') setIsDirty(true);
      return;
    }
    const start = target.selectionStart;
    const end = target.selectionEnd;
    const selected = content.slice(start, end) || placeholder;
    const next = `${content.slice(0, start)}${before}${selected}${after}${content.slice(end)}`;
    setContent(next);
    if (mode === 'detail') setIsDirty(true);
    window.requestAnimationFrame(() => {
      target.focus();
      target.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  };

  const handleDeleteCard = async () => {
    if (!activeCard) return;
    if (!confirm(`删除待办 "${activeCard.title}"？`)) return;
    const deleted = await deleteCard(activeCard.id);
    if (deleted) {
      clearError();
      onClose();
    }
  };

  const attachments = activeCard?.attachments || [];
  const coverAttachmentId = activeCard?.coverAttachmentId ?? null;
  const visibleNotice = modalNotice || contextError;

  const preventExternalFileDrop = (event: React.DragEvent) => {
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
    }
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-sm"
      onDragOver={preventExternalFileDrop}
      onDrop={preventExternalFileDrop}
      onClick={() => void handleRequestClose()}
      onKeyDown={event => {
        if (event.key === 'Escape' && !cameraTarget) {
          void handleRequestClose();
        }
      }}
    >
      <form
        onSubmit={event => {
          if (mode === 'create') {
            void handleSubmitCreate(event);
          } else {
            event.preventDefault();
            if (activeCard) void saveDetailDraft(activeCard.id, title, content);
          }
        }}
        onDragOver={preventExternalFileDrop}
        onDrop={preventExternalFileDrop}
        onClick={event => event.stopPropagation()}
        className="flex h-[94dvh] max-h-[920px] w-[96vw] max-w-[1280px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:h-[88vh] sm:w-[90vw]"
      >
        {/* Top Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/75 px-5 py-3.5">
          <div className="flex min-w-[200px] flex-1 items-center gap-2.5">
            <span className="shrink-0 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-[10px] font-bold text-sky-700">
              {mode === 'create' ? '新建任务' : `Rev ${activeCard?.revision ?? 1}`}
            </span>
            <input
              autoFocus
              value={title}
              onChange={event => {
                setTitle(event.target.value);
                if (mode === 'detail') setIsDirty(true);
              }}
              placeholder="输入任务标题..."
              className="min-w-0 flex-1 bg-transparent text-[15px] font-black text-slate-900 outline-none placeholder:text-slate-400"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {board?.columns.map(col => (
              <button
                key={col.id}
                type="button"
                onClick={() => {
                  setColumnId(col.id);
                  if (mode === 'detail' && activeCard && activeCard.columnId !== col.id) {
                    void moveCard({ id: activeCard.id, columnId: col.id });
                  }
                }}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  columnId === col.id
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {col.title}
              </button>
            ))}

            {mode === 'detail' && activeCard && (
              <>
                <div className="mx-1 h-4 w-px bg-slate-200" />
                <button
                  type="button"
                  title="立即保存 (Ctrl+Enter)"
                  onClick={() => void saveDetailDraft(activeCard.id, title, content)}
                  className="rounded-md p-1.5 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700"
                >
                  <Check size={15} />
                </button>
                <button
                  type="button"
                  title="删除任务"
                  onClick={() => void handleDeleteCard()}
                  className="rounded-md p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 size={15} />
                </button>
              </>
            )}

            <button
              type="button"
              title="关闭"
              onClick={() => void handleRequestClose()}
              className="ml-1 rounded-md p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Urgency / Card Color Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-5 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              紧急度
            </span>
            {TODO_PRIORITY_OPTIONS.map(option => {
              const isActive = priority === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => {
                    setPriority(option.value);
                    if (
                      mode === 'detail' &&
                      activeCard &&
                      normalizeTodoPriority(activeCard.priority) !== option.value
                    ) {
                      void updateCard({ id: activeCard.id, priority: option.value });
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    isActive
                      ? option.chipActiveClass
                      : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span className={`h-2 w-2 rounded-full ${option.dotClass}`} />
                  {option.label}
                </button>
              );
            })}
          </div>
          {getTodoPriorityMeta(priority).value !== 'normal' && (
            <span className="text-[10px] text-slate-500">
              卡片将在看板中以{getTodoPriorityMeta(priority).label}级颜色高亮显示
            </span>
          )}
        </div>

        {visibleNotice && (
          <div className="mx-5 mt-3 flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
            <span className="flex-1">{visibleNotice}</span>
            <button
              type="button"
              onClick={() => {
                setModalNotice(null);
                clearError();
              }}
              className="rounded p-0.5 text-amber-600 hover:bg-amber-100 hover:text-amber-900"
              title="关闭提示"
            >
              <X size={13} />
            </button>
          </div>
        )}

        {/* Adaptive Workbench Body: Single column <1024px, Balanced Two-Column >=1024px */}
        <div className="min-h-0 flex-1 overflow-y-auto bg-[#f4f6fb] p-5 lg:grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.95fr)] lg:gap-5 lg:overflow-hidden">
          {/* Left Column: Description & Structured Subtasks */}
          <div className="space-y-4 lg:min-h-0 lg:overflow-y-auto lg:pr-1">
            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2">
                <div className="flex items-center gap-2">
                  <FileText size={14} className="text-sky-600" />
                  <span className="text-[12px] font-bold text-slate-800">任务描述</span>
                </div>
                {isLoadingDetail && <Loader2 size={12} className="animate-spin text-slate-400" />}
              </div>
              <MarkdownToolbar
                mode={editorMode}
                onModeChange={setEditorMode}
                onInsert={insertMarkdown}
              />
              {editorMode === 'write' ? (
                <textarea
                  ref={textareaRef}
                  value={content}
                  onChange={event => {
                    setContent(event.target.value);
                    if (mode === 'detail') setIsDirty(true);
                  }}
                  onKeyDown={event => {
                    if (mode === 'detail' && activeCard && event.ctrlKey && event.key === 'Enter') {
                      event.preventDefault();
                      void saveDetailDraft(activeCard.id, title, content);
                    }
                  }}
                  placeholder="填写任务说明、验收标准或链接（支持弹窗内 Ctrl+V 贴图）..."
                  className="min-h-[140px] max-h-[260px] w-full resize-y bg-white p-3.5 text-[12px] leading-5 text-slate-800 outline-none placeholder:text-slate-400"
                />
              ) : (
                <div className="min-h-[140px] max-h-[260px] overflow-y-auto bg-slate-50/70 p-3.5">
                  <MarkdownPreview content={content || '暂无描述'} />
                </div>
              )}
            </section>

            <TodoSubtasksSection
              subtasks={subtasks}
              onChange={handleSubtasksChange}
              disabled={isSubmitting}
              mediaHandlers={{
                coverAttachmentId,
                isUploading: isSubmitting || isUploadingAttachment,
                activeMediaSubtaskId,
                onActivateTarget: subtaskId => setActiveMediaSubtaskId(subtaskId),
                onOpenCamera: subtaskId =>
                  void runMediaAction(async () => {
                    setCameraTarget({ subtaskId });
                  }),
                onStartSnip: subtaskId =>
                  void runMediaAction(async cardId => {
                    await startSnipForCard(cardId, subtaskId);
                  }),
                onPickImage: subtaskId =>
                  void runMediaAction(async cardId => {
                    await pickAndAddAttachment(cardId, subtaskId);
                  }),
                onUploadFiles: (subtaskId, files) =>
                  runMediaAction(cardId => uploadImageFiles(cardId, files, subtaskId)),
                onSetCover: attachmentId =>
                  activeCard && void setCardCover(activeCard.id, attachmentId),
                onUpdateMeta: (subtaskId, attachmentId, patch) =>
                  void handleUpdateAttachmentMeta(attachmentId, patch, subtaskId),
                onDeleteAttachment: (subtaskId, attachmentId) =>
                  activeCard && void deleteAttachment(activeCard.id, attachmentId, subtaskId)
              }}
            />
          </div>

          {/* Right Column: Layered Media Attachments & Card Comments */}
          <div className="mt-4 space-y-4 lg:mt-0 lg:min-h-0 lg:overflow-y-auto lg:pl-1">
            <TodoAttachmentsSection
              attachments={attachments}
              coverAttachmentId={coverAttachmentId}
              isUploading={isSubmitting || isUploadingAttachment}
              onActivateTarget={() => setActiveMediaSubtaskId(null)}
              onOpenCamera={() =>
                void runMediaAction(async () => {
                  setCameraTarget({ subtaskId: null });
                })
              }
              onStartSnip={() =>
                void runMediaAction(async cardId => {
                  await startSnipForCard(cardId, null);
                })
              }
              onPickImage={() =>
                void runMediaAction(async cardId => {
                  await pickAndAddAttachment(cardId, null);
                })
              }
              onUploadFiles={files =>
                runMediaAction(cardId => uploadImageFiles(cardId, files, null))
              }
              onSetCover={attachmentId =>
                activeCard && void setCardCover(activeCard.id, attachmentId)
              }
              onUpdateMeta={(attachmentId, patch) =>
                void handleUpdateAttachmentMeta(attachmentId, patch, null)
              }
              onDeleteAttachment={attachmentId =>
                activeCard && void deleteAttachment(activeCard.id, attachmentId, null)
              }
            />
            {mode === 'detail' && activeCard && (
              <TodoCommentsSection
                cardId={activeCard.id}
                onDraftDirtyChange={setHasUnsavedCommentDraft}
              />
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-white px-5 py-2.5 text-[11px] text-slate-500">
          {mode === 'create' ? (
            <>
              <span>直接拍照/拖图将自动创建任务并切入编辑视角</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void handleRequestClose()}
                  className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-[12px] font-semibold text-slate-600 hover:bg-slate-100"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-1.5 text-[12px] font-bold text-white shadow-xs hover:bg-sky-500 disabled:opacity-50"
                >
                  {isSubmitting ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                  创建任务
                </button>
              </div>
            </>
          ) : (
            <>
              <span>{isDirty ? '正在等待自动保存...' : '所有修改已实时持久化'}</span>
              <span>Ctrl+Enter 保存 · Esc 关闭弹窗</span>
            </>
          )}
        </div>
      </form>

      {cameraTarget && activeCard && (
        <TodoCameraModal
          isUploading={isUploadingAttachment}
          onCapture={(fileName, bytes) =>
            addAttachmentBytes({
              cardId: activeCard.id,
              subtaskId: cameraTarget.subtaskId,
              fileName,
              bytes
            })
          }
          onClose={() => setCameraTarget(null)}
        />
      )}
    </div>
  );
};
