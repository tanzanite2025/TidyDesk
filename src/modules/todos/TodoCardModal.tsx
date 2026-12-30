import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Bold,
  Calendar,
  Check,
  CheckSquare,
  Clock,
  Edit3,
  Eye,
  FileText,
  FileUp,
  FolderKanban,
  Heading1,
  Italic,
  Link,
  List,
  Loader2,
  Plus,
  Repeat,
  Table2,
  Tag,
  Trash2,
  User,
  X
} from 'lucide-react';
import { useTodos } from '../../context/TodoContext';
import type {
  TodoAttachment,
  TodoAttachmentFocalPoint,
  TodoAttachmentPreviewMode,
  TodoCard,
  TodoPriority,
  TodoRecurrence,
  TodoSubtask,
  WorkspaceMemberInfo
} from '../../types/todo';
import {
  evaluateDueDateBadge,
  localHmTime,
  localIsoDate,
  normalizeDueDateInput,
  normalizeDueTimeInput,
  normalizeTodoRecurrence,
  TODO_RECURRENCE_OPTIONS,
  validateScheduleWindow
} from './dueAndAssignee';
import { draftScopeFromSession, timestampNumber } from '../notes/utils';
import {
  hasMeaningfulCreateDraft,
  isSupportedImportTextFile,
  MAX_IMPORTABLE_TEXT_BYTES,
  mergeImportedDocumentIntoContent,
  TodoCardLocalDraft,
  todoCardDraftStorageKey
} from './cardDraft';
import { MarkdownPreview } from './MarkdownPreview';
import { normalizeTodoPriority, TODO_PRIORITY_OPTIONS } from './priority';
import { collectBoardTags, getTodoTagBadgeClass, normalizeTodoTags } from './tagsAndFilter';
import {
  isAllowedDocumentFile,
  isAttachmentFileOversized,
  isDocumentFileOversized,
  isImageFile
} from './mediaUtils';
import { TodoAttachmentsSection } from './TodoAttachmentsSection';
import { TodoDocumentPreviewModal } from './TodoDocumentPreviewModal';
import { TodoCameraModal } from './TodoCameraModal';
import { clearCommentDraftCache, TodoCommentsSection } from './TodoCommentsSection';
import { TodoDueDatePopover } from './TodoDueDatePopover';
import { TodoSubtasksSection } from './TodoSubtasksSection';
import { resolveTodoCardProjectId, WORKSPACE_DEFAULT_TODO_PROJECT_ID, type TodoProjectGroup } from './todoProjectGroupStorage';

type EditorMode = 'write' | 'preview';

function getNonSvgImageFileFromClipboardData(data: DataTransfer | null): File | null {
  const imageItem = Array.from(data?.items || []).find(
    item => item.type.startsWith('image/') && item.type !== 'image/svg+xml'
  );
  return imageItem?.getAsFile() ?? null;
}

const MarkdownToolbar: React.FC<{
  mode: EditorMode;
  onModeChange: (mode: EditorMode) => void;
  onInsert: (before: string, after?: string, placeholder?: string) => void;
  onPickImportText: () => void;
}> = ({ mode, onModeChange, onInsert, onPickImportText }) => (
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
    <button
      type="button"
      title="导入本地 .md / .txt / .csv 文本到正文"
      onClick={onPickImportText}
      className="ml-1 inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
    >
      <FileUp size={12} />
      导入文本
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
  defaultProjectId?: string | null;
  defaultProjectName?: string | null;
  projectGroups: TodoProjectGroup[];
  selectedCardSummary: TodoCard | null;
  onRegisterPrepareFlush?: (fn: (() => Promise<void>) | null) => void;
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
  defaultProjectId = null,
  defaultProjectName = null,
  projectGroups,
  selectedCardSummary,
  onRegisterPrepareFlush,
  onSwitchToDetail,
  onClose
}) => {
  const {
    board,
    cards,
    isUploadingAttachment,
    error: contextError,
    createCard,
    updateCard,
    changeTodoCardProject,
    deleteCard,
    setCardArchived,
    moveCard,
    getCardDetail,
    addAttachmentBytes,
    pickAndAddAttachment,
    pickAndAddFileAttachment,
    openOrDownloadAttachment,
    deleteAttachment,
    setCardCover,
    updateAttachmentMeta,
    startSnipForCard,
    markCardCommentsRead,
    listWorkspaceMembers,
    getAccountSession,
    loadCardDraft,
    saveCardDraft,
    removeCardDraft,
    clearError
  } = useTodos();

  // Detail state hydrated on demand from Rust (driven by summary revision changes)
  const [detailCard, setDetailCard] = useState<TodoCard | null>(null);
  const [isChangingProject, setIsChangingProject] = useState(false);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);

  // Shared draft state
  const [title, setTitle] = useState('');
  const [columnId, setColumnId] = useState(defaultColumnId);
  const [projectId, setProjectId] = useState<string | null>(defaultProjectId);
  const [projectName, setProjectName] = useState<string | null>(defaultProjectName);
  const [priority, setPriority] = useState<TodoPriority>('normal');
  const [startDate, setStartDate] = useState<string>(() =>
    mode === 'create' ? localIsoDate(0) : ''
  );
  const [startTime, setStartTime] = useState<string>(() =>
    mode === 'create' ? localHmTime() : ''
  );
  const [dueDate, setDueDate] = useState<string>('');
  const [dueTime, setDueTime] = useState<string>('');
  const [recurrence, setRecurrence] = useState<TodoRecurrence>('none');
  const [assigneeId, setAssigneeId] = useState<string>('');
  const [assigneeName, setAssigneeName] = useState<string>('');
  const [workspaceMembers, setWorkspaceMembers] = useState<WorkspaceMemberInfo[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [content, setContent] = useState('');
  const [subtasks, setSubtasks] = useState<TodoSubtask[]>([]);
  const [editorMode, setEditorMode] = useState<EditorMode>('write');
  const [isDirty, setIsDirty] = useState(false);
  const [hasUnsavedCommentDraft, setHasUnsavedCommentDraft] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [modalNotice, setModalNotice] = useState<string | null>(null);
  const [cameraTarget, setCameraTarget] = useState<{ subtaskId: string | null } | null>(null);
  const [activeMediaSubtaskId, setActiveMediaSubtaskId] = useState<string | null>(null);
  const [documentPreviewAttachment, setDocumentPreviewAttachment] =
    useState<TodoAttachment | null>(null);

  const taskFormRef = useRef<HTMLFormElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const importTextInputRef = useRef<HTMLInputElement | null>(null);
  const draftScopeRef = useRef('local:default');
  const draftRef = useRef({ cardId: null as string | null, title: '', content: '' });
  const formSnapshotRef = useRef({
    columnId: defaultColumnId,
    projectId: defaultProjectId,
    projectName: defaultProjectName,
    priority: 'normal' as TodoPriority,
    startDate: '',
    startTime: '',
    dueDate: '',
    dueTime: '',
    recurrence: 'none' as TodoRecurrence,
    assigneeId: '',
    assigneeName: '',
    tags: [] as string[],
    subtasks: [] as TodoSubtask[]
  });
  formSnapshotRef.current = {
    columnId,
    projectId,
    projectName,
    priority,
    startDate,
    startTime,
    dueDate,
    dueTime,
    recurrence,
    assigneeId,
    assigneeName,
    tags,
    subtasks
  };
  const createDraftHydratedRef = useRef(false);
  const draftSyncTimerRef = useRef<number | null>(null);
  const isDirtyRef = useRef(false);
  isDirtyRef.current = isDirty;
  const subtaskSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pendingSubtaskSavesRef = useRef(0);

  const buildDraftPayload = useCallback(
    (cardId: string | null, nextTitle: string, nextContent: string): TodoCardLocalDraft => {
      const snap = formSnapshotRef.current;
      if (cardId === null) {
        return {
          cardId: null,
          title: nextTitle,
          content: nextContent,
          columnId: snap.columnId,
          projectId: snap.projectId,
          projectName: snap.projectName,
          priority: snap.priority,
          startDate: snap.startDate,
          startTime: snap.startTime,
          dueDate: snap.dueDate,
          dueTime: snap.dueTime,
          recurrence: snap.recurrence,
          assigneeId: snap.assigneeId,
          assigneeName: snap.assigneeName,
          tags: snap.tags,
          subtasks: snap.subtasks,
          savedAt: Date.now()
        };
      }
      return {
        cardId,
        title: nextTitle,
        content: nextContent,
        savedAt: Date.now()
      };
    },
    []
  );

  const persistLocalCardDraft = useCallback(
    (cardId: string | null, nextTitle: string, nextContent: string, immediate = false) => {
      if (draftSyncTimerRef.current !== null) {
        window.clearTimeout(draftSyncTimerRef.current);
        draftSyncTimerRef.current = null;
      }
      const target = cardId ?? 'create';
      const key = todoCardDraftStorageKey(draftScopeRef.current, target);
      const payload = buildDraftPayload(cardId, nextTitle, nextContent);
      try {
        if (!cardId && !hasMeaningfulCreateDraft(payload)) {
          localStorage.removeItem(key);
          void removeCardDraft(draftScopeRef.current, null);
          return;
        }
        localStorage.setItem(key, JSON.stringify(payload));
      } catch (err) {
        console.warn('[TIDYDESK][TODO_MODAL] Failed writing local card draft:', err);
      }
      if (immediate) {
        void saveCardDraft(draftScopeRef.current, cardId, payload);
      } else {
        draftSyncTimerRef.current = window.setTimeout(() => {
          draftSyncTimerRef.current = null;
          void saveCardDraft(draftScopeRef.current, cardId, payload);
        }, 250);
      }
    },
    [buildDraftPayload, removeCardDraft, saveCardDraft]
  );

  const clearLocalCardDraft = useCallback(
    (cardId: string | null) => {
      if (draftSyncTimerRef.current !== null) {
        window.clearTimeout(draftSyncTimerRef.current);
        draftSyncTimerRef.current = null;
      }
      void removeCardDraft(draftScopeRef.current, cardId);
    },
    [removeCardDraft]
  );

  const suggestedTags = useMemo(() => {
    const existingSet = new Set(tags.map(t => t.toLowerCase()));
    return collectBoardTags(cards)
      .filter(tag => !existingSet.has(tag.toLowerCase()))
      .slice(0, 5);
  }, [cards, tags]);

  useEffect(() => {
    let disposed = false;
    void getAccountSession()
      .then(async snap => {
        if (disposed || !snap) return;
        draftScopeRef.current = draftScopeFromSession(snap);
        if (mode === 'create') {
          try {
            const recoveredCreate = await loadCardDraft(draftScopeRef.current, null);
            const currentInFlight = hasMeaningfulCreateDraft({
              title: draftRef.current.title,
              content: draftRef.current.content,
              tags: formSnapshotRef.current.tags,
              subtasks: formSnapshotRef.current.subtasks,
              dueDate: formSnapshotRef.current.dueDate,
              assigneeId: formSnapshotRef.current.assigneeId
            });
            if (
              !disposed &&
              recoveredCreate &&
              hasMeaningfulCreateDraft(recoveredCreate) &&
              !currentInFlight
            ) {
              setTitle(recoveredCreate.title);
              setContent(recoveredCreate.content);
              if (recoveredCreate.columnId) setColumnId(recoveredCreate.columnId);
              if (recoveredCreate.projectId !== undefined) setProjectId(recoveredCreate.projectId);
              if (recoveredCreate.projectName !== undefined) setProjectName(recoveredCreate.projectName);
              if (recoveredCreate.priority) setPriority(recoveredCreate.priority);
              if (recoveredCreate.startDate !== undefined) {
                setStartDate(recoveredCreate.startDate);
                if (!recoveredCreate.startDate) setStartTime('');
              }
              if (recoveredCreate.startTime !== undefined && recoveredCreate.startDate !== '') {
                setStartTime(recoveredCreate.startTime);
              }
              if (recoveredCreate.dueDate !== undefined) setDueDate(recoveredCreate.dueDate);
              if (recoveredCreate.dueTime !== undefined) setDueTime(recoveredCreate.dueTime);
              if (recoveredCreate.recurrence) setRecurrence(recoveredCreate.recurrence);
              if (recoveredCreate.assigneeId !== undefined) {
                setAssigneeId(recoveredCreate.assigneeId);
              }
              if (recoveredCreate.assigneeName !== undefined) {
                setAssigneeName(recoveredCreate.assigneeName);
              }
              if (recoveredCreate.tags) setTags(normalizeTodoTags(recoveredCreate.tags));
              if (recoveredCreate.subtasks) setSubtasks(recoveredCreate.subtasks);
              setModalNotice('已自动恢复上次未保存的新建草稿（含完整表单元数据）');
            }
          } catch (err) {
            console.warn('[TIDYDESK][TODO_MODAL] Discarding invalid create draft:', err);
            clearLocalCardDraft(null);
          } finally {
            if (!disposed) {
              createDraftHydratedRef.current = true;
            }
          }
        }
        if (snap.authMode !== 'account') {
          if (!disposed) setWorkspaceMembers([]);
          return;
        }
        const members = await listWorkspaceMembers(snap.workspaceId).catch(() => []);
        if (!disposed) {
          setWorkspaceMembers(members);
        }
      })
      .catch(() => {
        if (!disposed) {
          if (mode === 'create') createDraftHydratedRef.current = true;
          setWorkspaceMembers([]);
        }
      });
    return () => {
      disposed = true;
    };
  }, [clearLocalCardDraft, getAccountSession, listWorkspaceMembers, loadCardDraft, mode]);

  // Reset form when entering Create mode
  useEffect(() => {
    if (mode !== 'create') return;
    createDraftHydratedRef.current = false;
    setDetailCard(null);
    setTitle('');
    setColumnId(defaultColumnId);
    setProjectId(defaultProjectId);
    setProjectName(defaultProjectName);
    setPriority('normal');
    setDueDate('');
    setDueTime('');
    setRecurrence('none');
    setAssigneeId('');
    setAssigneeName('');
    setTags([]);
    setTagInput('');
    setContent('');
    setSubtasks([]);
    setEditorMode('write');
    setIsDirty(false);
    setModalNotice(null);
    setCameraTarget(null);
    setActiveMediaSubtaskId(null);
  }, [defaultColumnId, defaultProjectId, defaultProjectName, mode]);

  // Persist full-form create draft automatically once hydration check completes
  useEffect(() => {
    if (mode !== 'create' || !createDraftHydratedRef.current) return;
    persistLocalCardDraft(null, title, content);
  }, [
    assigneeId,
    assigneeName,
    columnId,
    content,
    dueDate,
    dueTime,
    mode,
    persistLocalCardDraft,
    priority,
    projectId,
    projectName,
    recurrence,
    startDate,
    startTime,
    subtasks,
    tags,
    title
  ]);

  const saveDetailDraft = useCallback(
    async (cardId: string, nextTitle: string, nextContent: string) => {
      const saved = await updateCard({ id: cardId, title: nextTitle, content: nextContent });
      const latest = draftRef.current;
      if (saved && latest.cardId === cardId && latest.title === nextTitle && latest.content === nextContent) {
        setIsDirty(false);
        clearLocalCardDraft(cardId);
      }
      return saved;
    },
    [clearLocalCardDraft, updateCard]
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
      setProjectId(selectedCardSummary.projectId ?? null);
      setProjectName(selectedCardSummary.projectName ?? null);
      setPriority(normalizeTodoPriority(selectedCardSummary.priority));
      setStartDate(normalizeDueDateInput(selectedCardSummary.startDate) ?? '');
      setStartTime(normalizeDueTimeInput(selectedCardSummary.startTime) ?? '');
      setDueDate(normalizeDueDateInput(selectedCardSummary.dueDate) ?? '');
      setDueTime(normalizeDueTimeInput(selectedCardSummary.dueTime) ?? '');
      setRecurrence(normalizeTodoRecurrence(selectedCardSummary.recurrence));
      setAssigneeId(selectedCardSummary.assigneeId ?? '');
      setAssigneeName(selectedCardSummary.assigneeName ?? '');
      setTags(normalizeTodoTags(selectedCardSummary.tags));
      setTagInput('');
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
      .then(async detail => {
        if (disposed || !detail) return;
        const isInitialHydrate = detailCard?.id !== detail.id;
        setDetailCard(detail);
        if (isInitialHydrate) {
          let nextTitle = detail.title;
          let nextContent = detail.content ?? '';
          let recovered = false;
          try {
            const localDraft = await loadCardDraft(draftScopeRef.current, detail.id);
            if (
              !disposed &&
              localDraft &&
              localDraft.savedAt > timestampNumber(detail.updatedAt) &&
              (localDraft.title !== detail.title || localDraft.content !== (detail.content ?? ''))
            ) {
              nextTitle = localDraft.title;
              nextContent = localDraft.content;
              recovered = true;
            } else if (localDraft) {
              clearLocalCardDraft(detail.id);
            }
          } catch (err) {
            console.warn('[TIDYDESK][TODO_MODAL] Discarding corrupt detail draft:', err);
            clearLocalCardDraft(detail.id);
          }
          if (disposed) return;
          setTitle(nextTitle);
          setContent(nextContent);
          setEditorMode('write');
          setIsDirty(recovered);
          setModalNotice(recovered ? '已自动恢复上次未落盘的编辑草稿' : null);
        } else if (!isDirtyRef.current) {
          setTitle(detail.title);
          setContent(detail.content ?? '');
        }
        setColumnId(detail.columnId);
        setProjectId(detail.projectId ?? null);
        setProjectName(detail.projectName ?? null);
        setPriority(normalizeTodoPriority(detail.priority));
        setStartDate(normalizeDueDateInput(detail.startDate) ?? '');
        setStartTime(normalizeDueTimeInput(detail.startTime) ?? '');
        setDueDate(normalizeDueDateInput(detail.dueDate) ?? '');
        setDueTime(normalizeDueTimeInput(detail.dueTime) ?? '');
        setRecurrence(normalizeTodoRecurrence(detail.recurrence));
        setAssigneeId(detail.assigneeId ?? '');
        setAssigneeName(detail.assigneeName ?? '');
        setTags(normalizeTodoTags(detail.tags));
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
    clearLocalCardDraft,
    detailCard?.id,
    getCardDetail,
    loadCardDraft,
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

  const canSaveTaskDetails = !!activeCard && detailCard?.id === activeCard.id && !isLoadingDetail;
  const selectedProjectId = mode === 'detail' && selectedCardSummary
    ? resolveTodoCardProjectId(selectedCardSummary, projectGroups.find(project => project.id === WORKSPACE_DEFAULT_TODO_PROJECT_ID)?.id ?? null)
    : projectId;

  useEffect(() => {
    if (mode !== 'detail' || cameraTarget || documentPreviewAttachment) return;
    const handleTaskDetailSaveShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey) return;
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      if (canSaveTaskDetails && !event.repeat) taskFormRef.current?.requestSubmit();
    };
    window.addEventListener('keydown', handleTaskDetailSaveShortcut);
    return () => window.removeEventListener('keydown', handleTaskDetailSaveShortcut);
  }, [mode, cameraTarget, documentPreviewAttachment, canSaveTaskDetails]);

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

  // Flush unsaved draft when window hides, unloads, or app prepares for update
  useEffect(() => {
    const flushPendingBeforeExit = async () => {
      if (mode === 'detail' && activeCard && isDirtyRef.current) {
        await saveDetailDraft(activeCard.id, draftRef.current.title, draftRef.current.content);
      } else if (mode === 'create') {
        persistLocalCardDraft(null, draftRef.current.title, draftRef.current.content, true);
      }
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        void flushPendingBeforeExit();
      }
    };
    const onBeforeUnload = () => {
      void flushPendingBeforeExit();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('beforeunload', onBeforeUnload);
    onRegisterPrepareFlush?.(flushPendingBeforeExit);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('beforeunload', onBeforeUnload);
      onRegisterPrepareFlush?.(null);
    };
  }, [activeCard, mode, onRegisterPrepareFlush, persistLocalCardDraft, saveDetailDraft]);

  const handleRequestClose = async () => {
    if (isSubmitting) return;
    if (mode === 'create') {
      const hasDraft = hasMeaningfulCreateDraft({
        title,
        content,
        tags,
        subtasks,
        dueDate,
        assigneeId
      });
      if (hasDraft && !confirm('当前新建任务尚未保存，确定放弃并关闭吗？')) {
        return;
      }
      clearLocalCardDraft(null);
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

  const commitTags = (nextRaw: string[]) => {
    const normalized = normalizeTodoTags(nextRaw);
    setTags(normalized);
    if (mode === 'detail' && activeCard) {
      void updateCard({ id: activeCard.id, tags: normalized });
    }
  };

  const commitProjectSelection = async (nextProjectId: string) => {
    if (mode === 'detail' && activeCard) {
      setIsChangingProject(true);
      setModalNotice(null);
      try {
        await changeTodoCardProject(activeCard.id, nextProjectId || null);
      } finally {
        setIsChangingProject(false);
      }
      return;
    }
    const project = projectGroups.find(item => item.id === nextProjectId);
    setProjectId(project?.id || null);
    setProjectName(project?.name || null);
  };

  const handleAddTagsFromInput = (rawText = tagInput) => {
    const candidates = rawText
      .split(/[,，\n]/)
      .map(item => item.trim())
      .filter(Boolean);
    if (candidates.length === 0) return;
    commitTags([...tags, ...candidates]);
    setTagInput('');
  };

  const handleRemoveTag = (targetTag: string) => {
    commitTags(tags.filter(item => item !== targetTag));
  };

  const commitScheduleField = (
    patch: Partial<{ startDate: string; startTime: string; dueDate: string; dueTime: string }>,
    successNotice?: string
  ): boolean => {
    const nextStartDate = patch.startDate !== undefined ? patch.startDate : startDate;
    const nextStartTime =
      patch.startTime !== undefined ? patch.startTime : nextStartDate ? startTime : '';
    const nextDueDate = patch.dueDate !== undefined ? patch.dueDate : dueDate;
    const nextDueTime =
      patch.dueTime !== undefined ? patch.dueTime : nextDueDate ? dueTime : '';

    const scheduleErr = validateScheduleWindow({
      startDate: nextStartDate,
      startTime: nextStartTime,
      dueDate: nextDueDate,
      dueTime: nextDueTime
    });
    if (scheduleErr) {
      setModalNotice(scheduleErr);
      return false;
    }
    setModalNotice(prev =>
      prev && (prev.includes('开始') || prev.includes('截止')) ? null : prev
    );

    if (patch.startDate !== undefined) {
      setStartDate(nextStartDate);
      if (!nextStartDate) setStartTime('');
    }
    if (patch.startTime !== undefined) setStartTime(nextStartTime);
    if (patch.dueDate !== undefined) {
      setDueDate(nextDueDate);
      if (!nextDueDate) setDueTime('');
    }
    if (patch.dueTime !== undefined) setDueTime(nextDueTime);

    if (mode === 'detail' && activeCard) {
      void updateCard({
        id: activeCard.id,
        ...(patch.startDate !== undefined
          ? { startDate: nextStartDate, ...(nextStartDate ? {} : { startTime: '' }) }
          : {}),
        ...(patch.startTime !== undefined ? { startTime: nextStartTime } : {}),
        ...(patch.dueDate !== undefined
          ? { dueDate: nextDueDate, ...(nextDueDate ? {} : { dueTime: '' }) }
          : {}),
        ...(patch.dueTime !== undefined ? { dueTime: nextDueTime } : {})
      })
        .then(saved => {
          if (saved && successNotice) setModalNotice(successNotice);
        });
    }
    return true;
  };

  const startTaskNow = () => {
    const now = new Date();
    const nowDate = localIsoDate(0, now);
    const nowTime = localHmTime(now);
    const scheduleIsHydrated =
      mode !== 'detail' ||
      (!isLoadingDetail && detailCard?.id === selectedCardSummary?.id);
    const currentDueDate = scheduleIsHydrated
      ? dueDate
      : normalizeDueDateInput(activeCard?.dueDate) ?? '';
    const currentDueTime = scheduleIsHydrated
      ? dueTime
      : normalizeDueTimeInput(activeCard?.dueTime) ?? '';
    const dueDateHasPassed = Boolean(currentDueDate && currentDueDate < nowDate);
    const dueTimeHasPassed = Boolean(
      currentDueDate === nowDate && currentDueTime && currentDueTime < nowTime
    );
    const scheduleWasAdjusted = dueDateHasPassed || dueTimeHasPassed;
    const patch = {
      startDate: nowDate,
      startTime: nowTime,
      ...(!scheduleIsHydrated
        ? { dueDate: currentDueDate, dueTime: currentDueTime }
        : {}),
      ...(dueDateHasPassed ? { dueDate: nowDate, dueTime: nowTime } : {}),
      ...(dueTimeHasPassed ? { dueTime: nowTime } : {})
    };

    commitScheduleField(
      patch,
      scheduleWasAdjusted
        ? '已将开始时间设为此刻，并把已过期的截止时间调整到此刻。'
        : '开始时间已设为此刻。'
    );
  };

  const commitStartDate = (rawNext: string) => {
    const clean = rawNext.trim() ? normalizeDueDateInput(rawNext) : null;
    if (rawNext.trim() && !clean) return;
    commitScheduleField({ startDate: clean ?? '' });
  };

  const commitStartTime = (rawTime: string) => {
    const clean = rawTime.trim() ? normalizeDueTimeInput(rawTime) : null;
    if (rawTime.trim() && !clean) return;
    commitScheduleField({ startTime: clean ?? '' });
  };

  const commitDueDate = (rawNext: string) => {
    const clean = rawNext.trim() ? normalizeDueDateInput(rawNext) : null;
    if (rawNext.trim() && !clean) return;
    commitScheduleField({ dueDate: clean ?? '' });
  };

  const commitDueTime = (rawTime: string) => {
    const clean = rawTime.trim() ? normalizeDueTimeInput(rawTime) : null;
    if (rawTime.trim() && !clean) return;
    commitScheduleField({ dueTime: clean ?? '' });
  };

  const commitRecurrence = (rawNext: string) => {
    const nextRec = normalizeTodoRecurrence(rawNext);
    setRecurrence(nextRec);
    if (mode === 'detail' && activeCard) {
      void updateCard({ id: activeCard.id, recurrence: nextRec });
    }
  };

  const commitAssignee = (nextUserId: string) => {
    const member = workspaceMembers.find(m => m.userId === nextUserId);
    const nextName = member ? member.displayName || member.userId : '';
    setAssigneeId(nextUserId);
    setAssigneeName(nextName);
    if (mode === 'detail' && activeCard) {
      void updateCard({
        id: activeCard.id,
        assigneeId: nextUserId,
        assigneeName: nextName
      });
    }
  };

  const materializeCreateCard = async (): Promise<TodoCard | null> => {
    if (isSubmitting) return null;
    const finalStartDate = normalizeDueDateInput(startDate);
    const finalStartTime = finalStartDate ? normalizeDueTimeInput(startTime) : null;
    const finalDueDate = normalizeDueDateInput(dueDate);
    const finalDueTime = finalDueDate ? normalizeDueTimeInput(dueTime) : null;
    const scheduleErr = validateScheduleWindow({
      startDate: finalStartDate,
      startTime: finalStartTime,
      dueDate: finalDueDate,
      dueTime: finalDueTime
    });
    if (scheduleErr) {
      setModalNotice(scheduleErr);
      return null;
    }
    setIsSubmitting(true);
    setModalNotice(null);
    clearError();
    try {
      const pendingInlineTags = tagInput
        .split(/[,，\n]/)
        .map(item => item.trim())
        .filter(Boolean);
      const finalTags = normalizeTodoTags([...tags, ...pendingInlineTags]);
      const created = await createCard({
        title: title.trim() || '新待办',
        content,
        columnId,
        projectId,
        projectName,
        priority,
        startDate: finalStartDate ?? '',
        startTime: finalStartTime ?? '',
        dueDate: finalDueDate,
        dueTime: finalDueTime,
        recurrence,
        assigneeId: assigneeId.trim() || null,
        assigneeName: assigneeId.trim() ? assigneeName.trim() || null : null,
        tags: finalTags,
        subtasks: subtasks.map(item => ({
          id: item.id,
          title: item.title,
          completed: item.completed,
          position: item.position || undefined
        }))
      });
      if (created) {
        clearLocalCardDraft(null);
      }
      return created;
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleImportTextFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    if (!isSupportedImportTextFile(file)) {
      setModalNotice(`仅支持 .md / .txt / .csv / .json / .yaml 纯文本文件，已跳过：${file.name}`);
      return;
    }
    if (file.size > MAX_IMPORTABLE_TEXT_BYTES) {
      setModalNotice(`文本文件不可超过 512 KB：${file.name}`);
      return;
    }
    try {
      const rawText = await file.text();
      const merged = mergeImportedDocumentIntoContent(draftRef.current.content, file.name, rawText);
      setContent(merged);
      const targetId = mode === 'detail' ? activeCard?.id ?? null : null;
      if (mode === 'detail') setIsDirty(true);
      persistLocalCardDraft(targetId, draftRef.current.title, merged);
      setEditorMode('write');
      setModalNotice(`已导入文本内容到正文：${file.name}`);
    } catch (err) {
      setModalNotice(`读取文本文件失败: ${err instanceof Error ? err.message : String(err)}`);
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
        const isImg = isImageFile(file);
        const isDoc = !isImg && isAllowedDocumentFile(file);
        if (!isImg && !isDoc) {
          unsupported.push(file.name);
          continue;
        }
        if (isImg ? isAttachmentFileOversized(file) : isDocumentFileOversized(file)) {
          oversized.push(`${file.name}（上限 ${isImg ? 20 : 25} MB）`);
          continue;
        }
        const buffer = await file.arrayBuffer();
        await addAttachmentBytes({
          cardId,
          subtaskId,
          kind: isDoc ? 'file' : 'image',
          fileName:
            file.name || (isDoc ? `document-${Date.now()}.txt` : `image-${Date.now()}.png`),
          bytes: Array.from(new Uint8Array(buffer))
        });
      }

      const notices: string[] = [];
      if (unsupported.length > 0) {
        notices.push(
          `仅支持常见位图及办公文档/PDF/文本/ZIP 附件，已跳过：${unsupported.join('、')}`
        );
      }
      if (oversized.length > 0) {
        notices.push(`文件体积超限，已跳过：${oversized.join('、')}`);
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
  const descriptionPasteActionRef = useRef<(blob: File) => Promise<void>>(async () => {});
  descriptionPasteActionRef.current = async (blob: File) => {
    await runMediaAction(cardId => uploadImageFiles(cardId, [blob], null));
  };

  // Global modal paste listener so Ctrl+V works even when focus is outside input fields
  useEffect(() => {
    if (cameraTarget) return undefined;
    const onPaste = (event: ClipboardEvent) => {
      if (event.defaultPrevented || event.target === textareaRef.current) return;
      const blob = getNonSvgImageFileFromClipboardData(event.clipboardData);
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
      const nextContent = `${draftRef.current.content}${before}${placeholder}${after}`;
      setContent(nextContent);
      if (mode === 'detail') setIsDirty(true);
      persistLocalCardDraft(mode === 'detail' ? activeCard?.id ?? null : null, draftRef.current.title, nextContent);
      return;
    }
    const start = target.selectionStart;
    const end = target.selectionEnd;
    const selected = content.slice(start, end) || placeholder;
    const next = `${content.slice(0, start)}${before}${selected}${after}${content.slice(end)}`;
    setContent(next);
    if (mode === 'detail') setIsDirty(true);
    persistLocalCardDraft(mode === 'detail' ? activeCard?.id ?? null : null, draftRef.current.title, next);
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
      onClick={event => {
        if (event.target === event.currentTarget) void handleRequestClose();
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && !cameraTarget) {
          void handleRequestClose();
        }
      }}
    >
      <form
        ref={taskFormRef}
        onSubmit={event => {
          if (mode === 'create') {
            void handleSubmitCreate(event);
          } else {
            event.preventDefault();
            if (!canSaveTaskDetails) return;
            event.currentTarget.querySelector<HTMLInputElement>('[data-commit-on-task-save]:focus')?.blur();
            if (isDirty) void saveDetailDraft(activeCard.id, title, content);
          }
        }}
        onDragOver={preventExternalFileDrop}
        onDrop={preventExternalFileDrop}
        onClick={event => event.stopPropagation()}
        className="flex h-[96dvh] max-h-[980px] w-[98vw] max-w-[1600px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:h-[94vh] sm:w-[96vw]"
      >
        {/* Top Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/75 px-5 py-2.5">
          <div className="flex items-center gap-2">
            <span className="shrink-0 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-[10px] font-bold text-sky-700">
              {mode === 'create' ? '新建任务' : `任务详情 · Rev ${activeCard?.revision ?? 1}`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <label className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-semibold text-slate-500">
              <FolderKanban size={11} className="text-sky-600" />
              <select
                value={selectedProjectId || ''}
                disabled={isChangingProject || (mode === 'detail' && !activeCard)}
                onChange={event => void commitProjectSelection(event.target.value)}
                className="max-w-36 bg-transparent text-[10px] font-semibold text-slate-700 outline-none"
                aria-label="所属项目"
              >
                <option value="">未归属</option>
                {mode === 'detail' && selectedCardSummary?.projectId && !projectGroups.some(project => project.id === selectedCardSummary.projectId) && (
                  <option value={selectedCardSummary.projectId} disabled>{selectedCardSummary.projectName || '原项目'}（不可选）</option>
                )}
                {projectGroups.map(project => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>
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
                  type="submit"
                  disabled={!canSaveTaskDetails}
                  title="立即保存 (Ctrl+S)"
                  className="rounded-md p-1.5 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700"
                >
                  <Check size={15} />
                </button>
                <button
                  type="button"
                  title={activeCard.archived ? '从归档恢复' : '归档任务'}
                  onClick={() => {
                    const nextArchived = !activeCard.archived;
                    void setCardArchived(activeCard.id, nextArchived).then(ok => {
                      if (ok && nextArchived) {
                        clearError();
                        onClose();
                      }
                    });
                  }}
                  className="rounded-md p-1.5 text-slate-500 hover:bg-sky-50 hover:text-sky-700"
                >
                  <Archive size={15} />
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

        {/* Title, Urgency & Tags Bar */}
        <div className="space-y-2 border-b border-slate-200 bg-white px-5 py-3">
          <div className="flex items-center gap-2">
            <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <Edit3 size={10} />
              标题
            </span>
            <input
              autoFocus={mode === 'create'}
              value={title}
              onChange={event => {
                const nextTitle = event.target.value;
                setTitle(nextTitle);
                if (mode === 'detail') setIsDirty(true);
                persistLocalCardDraft(mode === 'detail' ? activeCard?.id ?? null : null, nextTitle, draftRef.current.content);
              }}
              placeholder="输入任务标题..."
              className="min-w-0 flex-1 rounded-xl border border-slate-200/90 bg-slate-50/80 px-3 py-1.5 text-[14px] font-bold text-slate-900 outline-none transition-all placeholder:font-normal placeholder:text-slate-400 hover:border-slate-300 focus:border-sky-400 focus:bg-white focus:ring-2 focus:ring-sky-100"
            />
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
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
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
              <span className="mr-1 inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <Tag size={10} />
                标签
              </span>
              {tags.map(tag => (
                <span
                  key={tag}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${getTodoTagBadgeClass(tag)}`}
                >
                  <span>#{tag}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveTag(tag)}
                    className="rounded-full p-0.5 opacity-70 hover:bg-black/5 hover:opacity-100"
                    title={`移除标签 ${tag}`}
                  >
                    <X size={10} />
                  </button>
                </span>
              ))}
              {tags.length < 8 && (
                <div className="inline-flex items-center gap-1">
                  <input
                    value={tagInput}
                    onChange={event => setTagInput(event.target.value)}
                    onKeyDown={event => {
                      if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
                        event.preventDefault();
                        handleAddTagsFromInput();
                      }
                    }}
                    placeholder="输入标签回车添加..."
                    className="h-6 w-32 rounded-full border border-slate-200 bg-slate-50 px-2.5 text-[10px] font-medium text-slate-700 outline-none placeholder:text-slate-400 transition-all focus:w-40 focus:border-sky-400 focus:bg-white"
                  />
                  {tagInput.trim() && (
                    <button
                      type="button"
                      onClick={() => handleAddTagsFromInput()}
                      className="inline-flex h-6 items-center gap-0.5 rounded-full border border-sky-200 bg-sky-50 px-2 text-[10px] font-semibold text-sky-700 hover:bg-sky-100"
                    >
                      <Plus size={10} />
                      添加
                    </button>
                  )}
                </div>
              )}
              {suggestedTags.length > 0 && tags.length < 8 && (
                <div className="flex flex-wrap items-center gap-1 pl-1">
                  <span className="text-[9px] text-slate-400">常用:</span>
                  {suggestedTags.map(suggestion => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => commitTags([...tags, suggestion])}
                      className="rounded-full border border-dashed border-slate-300 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-500 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
                      title={`添加常用标签 #${suggestion}`}
                    >
                      +{suggestion}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-0.5 inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <Calendar size={10} />
                开始
              </span>
              <TodoDueDatePopover
                value={startDate}
                onChange={commitStartDate}
                maxDate={dueDate || undefined}
                rangeStart={startDate}
                rangeEnd={dueDate}
                placeholder="开始日期"
                testId="start-date-trigger"
              />
              {startDate ? (
                <>
                  <label className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] text-slate-600 focus-within:border-sky-400 focus-within:bg-white">
                    <Clock size={10} className="text-slate-400" />
                    <input
                      type="time"
                      value={startTime}
                      onChange={event => commitStartTime(event.target.value)}
                      className="bg-transparent text-[10px] font-medium text-slate-700 outline-none"
                      title="开始时间（精确到分钟）"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => commitStartDate('')}
                    className="rounded-full p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    title="清除开始日期与时间"
                  >
                    <X size={11} />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={startTaskNow}
                  className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-600 transition-colors hover:bg-sky-50 hover:text-sky-700"
                  title="将开始时间设为此刻；若截止时间已过，也会调整到此刻"
                >
                  此刻开始
                </button>
              )}

              <span className="mx-0.5 text-[11px] font-bold text-slate-300">→</span>

              <span className="mr-0.5 inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <Calendar size={10} />
                截止
              </span>
              <TodoDueDatePopover
                value={dueDate}
                onChange={commitDueDate}
                minDate={startDate || undefined}
                rangeStart={startDate}
                rangeEnd={dueDate}
                placeholder="截止日期"
                testId="due-date-trigger"
              />
              {(() => {
                const todayIso = localIsoDate(0);
                const tomorrowIso = localIsoDate(1);
                const todayDisabled = Boolean(startDate && todayIso < startDate);
                const tomorrowDisabled = Boolean(startDate && tomorrowIso < startDate);
                return (
                  <>
                    <button
                      type="button"
                      disabled={todayDisabled}
                      onClick={() => commitDueDate(todayIso)}
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                        dueDate === todayIso
                          ? 'border-sky-400 bg-sky-50 text-sky-700'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-sky-50 hover:text-sky-700'
                      }`}
                    >
                      今天
                    </button>
                    <button
                      type="button"
                      disabled={tomorrowDisabled}
                      onClick={() => commitDueDate(tomorrowIso)}
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                        dueDate === tomorrowIso
                          ? 'border-sky-400 bg-sky-50 text-sky-700'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-sky-50 hover:text-sky-700'
                      }`}
                    >
                      明天
                    </button>
                  </>
                );
              })()}
              {dueDate && (
                <>
                  <label className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] text-slate-600 focus-within:border-sky-400 focus-within:bg-white">
                    <Clock size={10} className="text-slate-400" />
                    <input
                      type="time"
                      value={dueTime}
                      onChange={event => commitDueTime(event.target.value)}
                      className="bg-transparent text-[10px] font-medium text-slate-700 outline-none"
                      title="精确到点提醒时间（可选）"
                    />
                  </label>
                  {(() => {
                    const dueInfo = evaluateDueDateBadge(dueDate, columnId, undefined, dueTime);
                    return dueInfo ? (
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${dueInfo.badgeClass}`}
                      >
                        {dueInfo.label}
                      </span>
                    ) : null;
                  })()}
                  <button
                    type="button"
                    onClick={() => commitDueDate('')}
                    className="rounded-full p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    title="清除截止日期与时间"
                  >
                    <X size={11} />
                  </button>
                </>
              )}
              <span className="ml-1 inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-600 focus-within:border-violet-400 focus-within:bg-white">
                <Repeat size={10} className={recurrence !== 'none' ? 'text-violet-600' : 'text-slate-400'} />
                <select
                  value={recurrence}
                  onChange={event => commitRecurrence(event.target.value)}
                  className="bg-transparent text-[10px] font-semibold text-slate-700 outline-none"
                  title="完成该任务后自动生成下一周期实例"
                >
                  {TODO_RECURRENCE_OPTIONS.map(opt => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </span>
            </div>

            {(workspaceMembers.length > 0 || Boolean(assigneeId)) && (
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <User size={10} />
                  负责人
                </span>
                <select
                  value={assigneeId}
                  onChange={event => commitAssignee(event.target.value)}
                  className="h-6 rounded-full border border-slate-200 bg-slate-50 px-2.5 text-[10px] font-semibold text-slate-700 outline-none focus:border-indigo-400 focus:bg-white"
                >
                  <option value="">未指派</option>
                  {assigneeId && !workspaceMembers.some(m => m.userId === assigneeId) && (
                    <option value={assigneeId}>{assigneeName || assigneeId}</option>
                  )}
                  {workspaceMembers.map(member => (
                    <option key={member.userId} value={member.userId}>
                      {member.displayName || member.userId}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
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
          {/* Left Column: Description, Attachments & Card Comments */}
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
                onPickImportText={() => importTextInputRef.current?.click()}
              />
              <input
                ref={importTextInputRef}
                type="file"
                accept=".md,.markdown,.txt,.csv,.json,.log,.yaml,.yml,text/plain,text/markdown"
                className="hidden"
                onChange={event => {
                  void handleImportTextFiles(event.target.files);
                  event.target.value = '';
                }}
              />
              {editorMode === 'write' ? (
                <textarea
                  ref={textareaRef}
                  value={content}
                  onChange={event => {
                    const nextContent = event.target.value;
                    setContent(nextContent);
                    if (mode === 'detail') setIsDirty(true);
                    persistLocalCardDraft(mode === 'detail' ? activeCard?.id ?? null : null, draftRef.current.title, nextContent);
                  }}
                  onPaste={event => {
                    const blob = getNonSvgImageFileFromClipboardData(event.clipboardData);
                    if (!blob) return;
                    event.preventDefault();
                    void descriptionPasteActionRef.current(blob);
                  }}
                  placeholder="填写任务说明、验收标准或链接；在此处 Ctrl+V 图片会自动放入下方图片区..."
                  className="min-h-[140px] max-h-[260px] w-full resize-y bg-white p-3.5 text-[12px] leading-5 text-slate-800 outline-none placeholder:text-slate-400"
                />
              ) : (
                <div className="min-h-[140px] max-h-[260px] overflow-y-auto bg-slate-50/70 p-3.5">
                  <MarkdownPreview content={content || '暂无描述'} />
                </div>
              )}
            </section>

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
              onPickFile={() =>
                void runMediaAction(async cardId => {
                  await pickAndAddFileAttachment(cardId, null);
                })
              }
              onPreviewFile={att => setDocumentPreviewAttachment(att)}
              onOpenOrDownloadFile={async att => {
                if (activeCard) {
                  await openOrDownloadAttachment(activeCard.id, att.id, null);
                }
              }}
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
                cardTitle={title}
                onDraftDirtyChange={setHasUnsavedCommentDraft}
              />
            )}
          </div>

          {/* Right Column: Structured Subtasks */}
          <div className="mt-4 lg:mt-0 lg:min-h-0 lg:overflow-y-auto lg:pl-1">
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
                onPickFile: subtaskId =>
                  void runMediaAction(async cardId => {
                    await pickAndAddFileAttachment(cardId, subtaskId);
                  }),
                onPreviewFile: (_subtaskId, att) => setDocumentPreviewAttachment(att),
                onOpenOrDownloadFile: async (subtaskId, att) => {
                  if (activeCard) {
                    await openOrDownloadAttachment(activeCard.id, att.id, subtaskId);
                  }
                },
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
              <span role="status">{isLoadingDetail ? '正在加载…' : isDirty ? '等待自动保存…' : '已保存'}</span>
              <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                <span>Ctrl+S 保存 · Esc 关闭弹窗</span>
                <button
                  type="submit"
                  disabled={!canSaveTaskDetails}
                  aria-keyshortcuts="Control+S Meta+S"
                  className="rounded-lg bg-sky-600 px-4 py-1.5 text-[12px] font-bold text-white shadow-xs hover:bg-sky-500 disabled:opacity-50"
                >
                  保存
                </button>
              </div>
            </>
          )}
        </div>
      </form>

      {cameraTarget && activeCard && (
        <TodoCameraModal
          isUploading={isUploadingAttachment}
          uploadError={contextError}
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

      {documentPreviewAttachment && (
        <TodoDocumentPreviewModal
          attachment={documentPreviewAttachment}
          onClose={() => setDocumentPreviewAttachment(null)}
        />
      )}
    </div>
  );
};
