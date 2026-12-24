import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Archive, Loader2, Plus, RefreshCw, X } from 'lucide-react';
import { TodoProvider, useTodos } from '../../context/TodoContext';
import { nativeClient } from '../../native/native-client';
import type { AccountSessionSnapshot } from '../../types/todo';
import { clearCommentDraftCache } from './TodoCommentsSection';
import { TodoArchiveDrawer } from './TodoArchiveDrawer';
import { TodoCardModal } from './TodoCardModal';
import { TodoFilterBar } from './TodoFilterBar';
import { TodoGanttView, type TodoGanttViewHandle } from './TodoGanttView';
import { TodoKanbanBoard } from './TodoKanbanBoard';
import { TodoViewSwitchBar } from './TodoViewSwitchBar';
import { TodoCommentNotificationBanner, TodoUnreadBell } from './TodoUnreadBell';
import { TodoWorkspaceSwitchPill } from './TodoWorkspaceSwitchPill';
import { TodoProjectSelectorSidebar } from './TodoProjectSelectorSidebar';
import { FloatingWindowFrame } from '../shared/FloatingWindowFrame';
import {
  DEFAULT_TODO_BOARD_VIEW_PREFERENCE,
  loadTodoBoardViewPreference,
  saveTodoBoardViewPreference,
  type TodoBoardViewPreference
} from './boardViewPreference';
import { localIsoDate } from './dueAndAssignee';
import { summarizeBoardScheduleStats } from './ganttLayout';
import {
  collectBoardTags,
  EMPTY_TODO_FILTER,
  filterTodoCards,
  hasActiveTodoFilter,
  type TodoFilterCriteria
} from './tagsAndFilter';
import {
  resolveTodoCardProjectId,
  createTodoProjectGroupId,
  DEFAULT_UNASSIGNED_TASK_GROUP_NAME,
  finishLegacyDefaultTodoProjectImport,
  readLegacyNamedDefaultTodoProject,
  loadTodoProjectGroups,
  normalizeTodoProjectGroupName,
  saveTodoProjectGroups,
  toTodoProjectRecord,
  WORKSPACE_DEFAULT_TODO_PROJECT_ID,
  TODO_UNGROUPED_PROJECT_SELECTION,
  type TodoProjectGroup,
  type TodoProjectSelection
} from './todoProjectGroupStorage';

const TodoPanelInner: React.FC = () => {
  const {
    board,
    cards,
    archivedCards,
    cardsByColumn,
    unreadSummary,
    latestCommentNotification,
    isLoading,
    error,
    refreshTodos,
    createCard,
    deleteCard,
    setCardArchived,
    listArchivedCards,
    moveCard,
    updateCard,
    changeTodoCardProject,
    markCardCommentsRead,
    markAllCommentsRead,
    consumePendingFocusCard,
    onFocusCardRequested,
    dismissCommentNotification,
    clearError
  } = useTodos();

  const [quickTitle, setQuickTitle] = useState('');
  const [isCreatingQuick, setIsCreatingQuick] = useState(false);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [createModalColumnId, setCreateModalColumnId] = useState<string | null>(null);
  const [boardNotice, setBoardNotice] = useState<string | null>(null);
  const [pendingFocusCardId, setPendingFocusCardId] = useState<string | null>(null);
  const [filterCriteria, setFilterCriteria] = useState<TodoFilterCriteria>(EMPTY_TODO_FILTER);
  const [isProjectScopeReady, setIsProjectScopeReady] = useState(!nativeClient.isAvailable());
  const [activeUserId, setActiveUserId] = useState<string | null>(null);
  const [projectGroupScope, setProjectGroupScope] = useState('local:default');
  const [todoProjectGroups, setTodoProjectGroups] = useState<TodoProjectGroup[]>([]);
  const [loadedProjectScope, setLoadedProjectScope] = useState<string | null>(null);
  const [selectedProjectSelection, setSelectedProjectSelection] = useState<TodoProjectSelection>('');
  const [showArchiveDrawer, setShowArchiveDrawer] = useState(false);
  const [isArchivingDone, setIsArchivingDone] = useState(false);
  const [viewPreference, setViewPreference] = useState<TodoBoardViewPreference>(() => ({
    ...DEFAULT_TODO_BOARD_VIEW_PREFERENCE
  }));
  const ganttViewRef = useRef<TodoGanttViewHandle | null>(null);
  const prepareUpdateFlushRef = useRef<(() => Promise<void>) | null>(null);

  const preferenceScope = activeUserId ? `account:${activeUserId}` : 'local:default';

  useEffect(() => {
    setViewPreference(loadTodoBoardViewPreference(preferenceScope));
  }, [preferenceScope]);

  useEffect(() => {
    if (!isProjectScopeReady) return;
    let disposed = false;
    setTodoProjectGroups([]);
    const savedProjects = loadTodoProjectGroups(projectGroupScope);
    const legacyDefaultProject = readLegacyNamedDefaultTodoProject(projectGroupScope);
    const savedSelection = (() => {
      try {
        const selection = localStorage.getItem(
          `tidydesk_todo_project_selection_v1:${projectGroupScope}`
        );
        return selection && selection !== '__all_projects__' ? selection : '';
      } catch {
        return '';
      }
    })();

    const loadProjects = async () => {
      if (!nativeClient.todos.listProjects) {
        if (disposed) return;
        setTodoProjectGroups(savedProjects);
        setSelectedProjectSelection(savedSelection || savedProjects[0]?.id || TODO_UNGROUPED_PROJECT_SELECTION);
        setLoadedProjectScope(projectGroupScope);
        return;
      }

      try {
        let projects = await nativeClient.todos.listProjects();
        if (disposed) return;
        const knownIds = new Set(projects.map(project => project.id));
        const legacyProjects = [...savedProjects, ...(legacyDefaultProject ? [legacyDefaultProject] : [])]
          .filter(project => !knownIds.has(project.id))
          .map(toTodoProjectRecord);
        if (legacyProjects.length > 0 && nativeClient.todos.importProjects) {
          await nativeClient.todos.importProjects(legacyProjects, projectGroupScope);
          projects = await nativeClient.todos.listProjects();
        }
        if (disposed) return;
        const nextProjects = projects.map(project => ({
          id: project.id,
          name: project.name,
          createdAt: project.createdAt,
          updatedAt: project.updatedAt
        }));
        setTodoProjectGroups(nextProjects);
        const selection =
          savedSelection &&
          (savedSelection === TODO_UNGROUPED_PROJECT_SELECTION ||
            nextProjects.some(project => project.id === savedSelection))
            ? savedSelection
            : nextProjects[0]?.id || TODO_UNGROUPED_PROJECT_SELECTION;
        const restoreNamedDefault = legacyDefaultProject &&
          (!savedSelection || savedSelection === TODO_UNGROUPED_PROJECT_SELECTION) &&
          nextProjects.some(project => project.id === WORKSPACE_DEFAULT_TODO_PROJECT_ID);
        const restoredSelection = restoreNamedDefault
          ? WORKSPACE_DEFAULT_TODO_PROJECT_ID : selection;
        setSelectedProjectSelection(restoredSelection);
        if (legacyDefaultProject) {
          finishLegacyDefaultTodoProjectImport(projectGroupScope, restoredSelection);
        }
        setLoadedProjectScope(projectGroupScope);
      } catch (error) {
        if (disposed) return;
        setTodoProjectGroups([]);
        setSelectedProjectSelection(TODO_UNGROUPED_PROJECT_SELECTION);
        setBoardNotice(error instanceof Error ? error.message : '项目记录读取失败');
      }
    };
    void loadProjects();
    return () => {
      disposed = true;
    };
  }, [isProjectScopeReady, projectGroupScope]);

  useEffect(() => {
    let disposed = false;
    const refreshProjects = () => {
      if (!nativeClient.todos.listProjects) return;
      void nativeClient.todos
        .listProjects()
        .then(projects => {
          if (disposed) return;
          setTodoProjectGroups(
            projects.map(project => ({
              id: project.id,
              name: project.name,
              createdAt: project.createdAt,
              updatedAt: project.updatedAt
            }))
          );
        })
        .catch(error => {
          setBoardNotice(error instanceof Error ? error.message : '项目记录读取失败');
        });
    };
    const unsubscribe = nativeClient.todos.onProjectsUpdated?.(refreshProjects);
    return () => { disposed = true; unsubscribe?.(); };
  }, [projectGroupScope]);

  const visibleTodoProjectGroups = todoProjectGroups;
  const workspaceDefaultProjectId = todoProjectGroups.find(project => project.id === WORKSPACE_DEFAULT_TODO_PROJECT_ID)?.id ?? null;
  const getCardProjectSelection = useCallback(
    (card: (typeof cards)[number]) => resolveTodoCardProjectId(card, workspaceDefaultProjectId) ?? TODO_UNGROUPED_PROJECT_SELECTION,
    [workspaceDefaultProjectId]
  );

  useEffect(() => {
    if (!nativeClient.todos.ensureProjectDirectory) return;
    for (const project of visibleTodoProjectGroups) {
      void nativeClient.todos.ensureProjectDirectory(project.id).catch(error => {
        setBoardNotice(error instanceof Error ? error.message : '项目物理目录创建失败');
      });
    }
  }, [visibleTodoProjectGroups]);

  const selectedProject = visibleTodoProjectGroups.find(
    project => project.id === selectedProjectSelection
  );
  const boardTitle = board?.title || '待办';
  const selectedBoardTitle = selectedProject
    ? `${boardTitle} · ${selectedProject.name}`
    : `${boardTitle} · ${DEFAULT_UNASSIGNED_TASK_GROUP_NAME}`;

  const projectCardCounts = useMemo(() => {
    const activeCards = cards.filter(card => !card.archived && !card.deletedAt);
    const counts: Record<string, number> = { [TODO_UNGROUPED_PROJECT_SELECTION]: 0 };
    for (const card of activeCards) {
      const project = getCardProjectSelection(card);
      counts[project] = (counts[project] || 0) + 1;
    }
    return counts;
  }, [cards, getCardProjectSelection]);

  const selectTodoProject = (projectSelection: TodoProjectSelection) => {
    setSelectedProjectSelection(projectSelection);
    try {
      localStorage.setItem(
        `tidydesk_todo_project_selection_v1:${projectGroupScope}`,
        projectSelection
      );
    } catch {
      // Keep the selection active for the current window when local storage is unavailable.
    }
  };

  useEffect(() => {
    if (isLoading || !board || loadedProjectScope !== projectGroupScope) return;

    const selectionIsAvailable =
      selectedProjectSelection === TODO_UNGROUPED_PROJECT_SELECTION ||
      visibleTodoProjectGroups.some(project => project.id === selectedProjectSelection);
    if (selectionIsAvailable) return;

    const initialSelection = visibleTodoProjectGroups[0]?.id || TODO_UNGROUPED_PROJECT_SELECTION;
    setSelectedProjectSelection(initialSelection);
    try {
      localStorage.setItem(
        `tidydesk_todo_project_selection_v1:${projectGroupScope}`,
        initialSelection
      );
    } catch {
      // Keep the first project selected in the current window when local storage is unavailable.
    }
  }, [board, isLoading, loadedProjectScope, projectGroupScope, selectedProjectSelection, visibleTodoProjectGroups]);

  const createTodoProjectGroup = async (rawProjectName: string) => {
    const projectName = normalizeTodoProjectGroupName(rawProjectName);
    if (!projectName) return;
    const createdAt = String(Date.now());
    const draftProject = {
      id: createTodoProjectGroupId(),
      name: projectName,
      createdAt,
      updatedAt: createdAt
    };
    try {
      const nextProject = nativeClient.todos.upsertProject
        ? await nativeClient.todos.upsertProject(toTodoProjectRecord(draftProject), projectGroupScope)
        : draftProject;
      const nextGroups = [...todoProjectGroups, nextProject];
      setTodoProjectGroups(nextGroups);
      if (!nativeClient.todos.upsertProject) {
        saveTodoProjectGroups(projectGroupScope, nextGroups);
      }
      selectTodoProject(nextProject.id);
      await nativeClient.todos.ensureProjectDirectory?.(nextProject.id);
      setBoardNotice(null);
    } catch (error) {
      setBoardNotice(error instanceof Error ? error.message : '项目创建失败');
    }
  };

  const renameTodoProjectGroup = async (
    projectId: string,
    rawProjectName: string
  ): Promise<boolean> => {
    const projectName = normalizeTodoProjectGroupName(rawProjectName);
    if (!projectName) return false;

    const namingDefaultProject = projectId === TODO_UNGROUPED_PROJECT_SELECTION;
    if (namingDefaultProject && (workspaceDefaultProjectId || projectName === DEFAULT_UNASSIGNED_TASK_GROUP_NAME)) return true;
    const project = namingDefaultProject
      ? { id: WORKSPACE_DEFAULT_TODO_PROJECT_ID, name: projectName, createdAt: String(Date.now()) }
      : visibleTodoProjectGroups.find(item => item.id === projectId);
    if (!project) return false;

    clearError();
    setBoardNotice(null);

    const updatedAt = String(
      Math.max(Date.now(), (Number(project.updatedAt || project.createdAt) || 0) + 1)
    );
    const updatedProject = { ...project, name: projectName, updatedAt };
    try {
      const savedProject = nativeClient.todos.upsertProject
        ? await nativeClient.todos.upsertProject(toTodoProjectRecord(updatedProject), projectGroupScope)
        : updatedProject;
      const nextGroups = todoProjectGroups.some(item => item.id === savedProject.id)
        ? todoProjectGroups.map(item => item.id === savedProject.id ? savedProject : item)
        : [...todoProjectGroups, savedProject];
      setTodoProjectGroups(nextGroups);
      if (!nativeClient.todos.upsertProject) {
        saveTodoProjectGroups(projectGroupScope, nextGroups);
      }
      if (selectedProjectSelection === TODO_UNGROUPED_PROJECT_SELECTION && namingDefaultProject) {
        selectTodoProject(savedProject.id);
      }
      setBoardNotice(null);
      return true;
    } catch (error) {
      setBoardNotice(error instanceof Error ? error.message : '项目改名失败');
      return false;
    }
  };

  const updateViewPreference = useCallback(
    (patch: Partial<TodoBoardViewPreference>) => {
      setViewPreference(prev => {
        const next = { ...prev, ...patch };
        saveTodoBoardViewPreference(preferenceScope, next);
        return next;
      });
    },
    [preferenceScope]
  );

  const availableTags = useMemo(
    () =>
      collectBoardTags(
        cards.filter(card => getCardProjectSelection(card) === selectedProjectSelection)
      ),
    [cards, getCardProjectSelection, selectedProjectSelection]
  );

  const projectScopedCardsByColumn = useMemo(() => {
    if (!board) return {} as Record<string, typeof cards>;
    const projectCards: Record<string, typeof cards> = {};
    for (const column of board.columns) {
      projectCards[column.id] = (cardsByColumn[column.id] || []).filter(card =>
        getCardProjectSelection(card) === selectedProjectSelection
      );
    }
    return projectCards;
  }, [board, cardsByColumn, getCardProjectSelection, selectedProjectSelection]);

  const selectedProjectCounts = useMemo(() => {
    const done = (projectScopedCardsByColumn.done || []).length;
    const total = Object.values(projectScopedCardsByColumn).reduce(
      (sum, columnCards) => sum + columnCards.length,
      0
    );
    return { open: total - done, done };
  }, [projectScopedCardsByColumn]);

  const filteredCardsByColumn = useMemo(() => {
    if (!board) return {} as Record<string, typeof cards>;
    const filterActive = hasActiveTodoFilter(filterCriteria);
    const next: Record<string, typeof cards> = {};
    for (const column of board.columns) {
      const columnCards = projectScopedCardsByColumn[column.id] || [];
      next[column.id] = filterActive
        ? filterTodoCards(columnCards, filterCriteria, activeUserId)
        : columnCards;
    }
    return next;
  }, [activeUserId, board, filterCriteria, projectScopedCardsByColumn]);

  const filteredAllCards = useMemo(
    () =>
      board
        ? board.columns.flatMap(col => filteredCardsByColumn[col.id] || [])
        : [],
    [board, filteredCardsByColumn]
  );

  const scheduleStats = useMemo(
    () => summarizeBoardScheduleStats(filteredAllCards, localIsoDate(0)),
    [filteredAllCards]
  );

  const totalBoardCardsCount = useMemo(
    () =>
      board
        ? board.columns.reduce(
            (sum, col) => sum + (projectScopedCardsByColumn[col.id] || []).length,
            0
          )
        : 0,
    [board, projectScopedCardsByColumn]
  );

  const matchedBoardCardsCount = useMemo(
    () =>
      board
        ? board.columns.reduce((sum, col) => sum + (filteredCardsByColumn[col.id] || []).length, 0)
        : 0,
    [board, filteredCardsByColumn]
  );

  const openCardSafely = useCallback(
    (cardId: string) => {
      const target = cards.find(card => card.id === cardId && !card.deletedAt && !card.archived);
      if (!target) {
        setBoardNotice('该待办卡片已被删除或归档，已自动清理失效提醒。');
        void markCardCommentsRead(cardId);
        return;
      }
      setBoardNotice(null);
      setCreateModalColumnId(null);
      setSelectedCardId(cardId);
    },
    [cards, markCardCommentsRead]
  );

  const selectedCardSummary = useMemo(() => {
    if (!selectedCardId || !board) return null;
    return (
      board.columns
        .flatMap(column => cardsByColumn[column.id] || [])
        .find(card => card.id === selectedCardId) || null
    );
  }, [board, cardsByColumn, selectedCardId]);

  useEffect(() => {
    if (!nativeClient.isAvailable()) return undefined;
    let acceptInitialSession = true;
    const applyTodoProjectSession = (snap: AccountSessionSnapshot) => {
      const user = snap.activeUserId || snap.detachedUserId;
      const workspace = snap.activeUserId ? snap.workspaceId : snap.detachedWorkspaceId;
      setProjectGroupScope(user ? `account:${user}:${workspace || 'default'}` : 'local:default');
      setActiveUserId(snap.activeUserId);
      setIsProjectScopeReady(true);
    };
    void nativeClient.accounts
      .getSession()
      .then(snap => {
        if (acceptInitialSession) applyTodoProjectSession(snap);
      })
      .catch(() => undefined);
    const unsubSession = nativeClient.accounts.onSessionChanged(snap => {
      acceptInitialSession = false;
      applyTodoProjectSession(snap);
      clearCommentDraftCache();
      setSelectedCardId(null);
      setCreateModalColumnId(null);
      setPendingFocusCardId(null);
    });
    const unsubFocus = onFocusCardRequested(cardId => {
      void consumePendingFocusCard();
      setPendingFocusCardId(cardId);
    });
    const unsubPrepareUpdate = nativeClient.updates.onPrepareForUpdate?.(payload => {
      const flushTask = prepareUpdateFlushRef.current ? prepareUpdateFlushRef.current() : Promise.resolve();
      void flushTask.finally(() => {
        if (payload?.requestId) {
          void nativeClient.updates.ackPrepareForUpdate?.(payload.requestId);
        }
      });
    });
    void consumePendingFocusCard().then(pendingCardId => {
      if (pendingCardId) {
        setPendingFocusCardId(pendingCardId);
      }
    });
    return () => {
      acceptInitialSession = false;
      unsubSession?.();
      unsubFocus();
      unsubPrepareUpdate?.();
    };
  }, [consumePendingFocusCard, onFocusCardRequested]);

  useEffect(() => {
    if (!pendingFocusCardId || isLoading || !board) return;
    const targetId = pendingFocusCardId;
    setPendingFocusCardId(null);
    openCardSafely(targetId);
  }, [board, isLoading, openCardSafely, pendingFocusCardId]);

  const submitQuickCard = async (event: React.FormEvent) => {
    event.preventDefault();
    const title = quickTitle.trim();
    if (!title || isCreatingQuick) return;

    setIsCreatingQuick(true);
    try {
      const created = await createCard({
        title,
        content: '',
        columnId: 'todo',
        projectId: selectedProject?.id || null,
        projectName: selectedProject?.name || null
      });
      if (created) {
        setQuickTitle('');
      }
    } finally {
      setIsCreatingQuick(false);
    }
  };

  const handleArchiveDoneColumn = (rawColumnCount: number) => {
    const projectDoneCards = (cardsByColumn.done || []).filter(card =>
      getCardProjectSelection(card) === selectedProjectSelection
    );
    const projectLabel = selectedProject?.name || DEFAULT_UNASSIGNED_TASK_GROUP_NAME;
    if (
      !confirm(
        `确认将「${projectLabel}」的「已完成」列中的 ${rawColumnCount} 项任务全部归档？\n归档后可在顶部归档图标随时查看或恢复。`
      )
    ) {
      return;
    }
    setIsArchivingDone(true);
    void (async () => {
      let archivedCount = 0;
      for (const card of projectDoneCards) {
        const saved = await updateCard({ id: card.id, archived: true });
        if (!saved) break;
        archivedCount += 1;
      }
      if (archivedCount > 0) {
        setBoardNotice(`已归档 ${archivedCount} 项「${projectLabel}」的已完成待办。`);
      }
      if (archivedCount < projectDoneCards.length) {
        setBoardNotice(`归档已完成 ${archivedCount}/${projectDoneCards.length} 项，请检查错误提示后重试。`);
      }
    })()
      .finally(() => setIsArchivingDone(false));
  };

  const preventExternalFileNavigation = (event: React.DragEvent) => {
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
    }
  };

  return (
    <FloatingWindowFrame
      onDragOver={preventExternalFileNavigation}
      onDrop={preventExternalFileNavigation}
    >
      {/* Top Window Header */}
      <div
        className="flex items-center justify-between border-b border-slate-200/90 bg-white px-5 py-3.5"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="min-w-0">
            <div className="truncate text-[14px] font-black tracking-tight text-slate-900">{selectedBoardTitle}</div>
            <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400">
              {selectedProjectCounts.open} open / {selectedProjectCounts.done} done
            </div>
          </div>
          <TodoWorkspaceSwitchPill />
        </div>
        <div
          className="flex items-center gap-1"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          <TodoUnreadBell
            unreadSummary={unreadSummary}
            onOpenCard={openCardSafely}
            onMarkAllRead={() => void markAllCommentsRead()}
          />
          <button
            type="button"
            onClick={() => setShowArchiveDrawer(true)}
            title={`查看已归档待办 (${archivedCards.length})`}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <Archive size={13} />
            {archivedCards.length > 0 && (
              <span className="rounded-full bg-slate-200/80 px-1.5 py-0.5 font-mono text-[9px] font-bold text-slate-700">
                {archivedCards.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={refreshTodos}
            title="刷新"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
          </button>
          <button
            type="button"
            onClick={() => nativeClient.isAvailable() && void nativeClient.toolWindows.closeTodo()}
            data-testid="todo-close"
            title="关闭"
            className="rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Quick Create Bar + Detailed Modal Create Button (bounded max width for 2K/4K) */}
      <div className="border-b border-slate-200/90 bg-white/80">
        <form
          onSubmit={submitQuickCard}
          className="mx-auto flex w-full max-w-[1680px] flex-wrap items-center gap-2 px-5 py-3"
        >
          <input
            value={quickTitle}
            onChange={event => setQuickTitle(event.target.value)}
            className="h-10 min-w-[200px] flex-1 rounded-lg border border-slate-200 bg-slate-50/70 px-3 text-[12px] font-medium text-slate-800 outline-none placeholder:text-slate-400 focus:border-sky-400 focus:bg-white"
            placeholder="快速添加一条待办（回车立即建立）..."
          />
          <button
            type="submit"
            disabled={isCreatingQuick || !quickTitle.trim()}
            className="grid h-10 w-10 place-items-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-sm hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 disabled:cursor-not-allowed disabled:opacity-40"
            title="快速添加"
          >
            {isCreatingQuick ? <Loader2 size={15} className="animate-spin" /> : <Plus size={16} />}
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedCardId(null);
              setCreateModalColumnId('todo');
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-500 px-3.5 text-[12px] font-bold text-white shadow-sm hover:bg-sky-600"
          >
            <Plus size={15} />
            新建任务
          </button>
        </form>
      </div>

      <TodoFilterBar
        criteria={filterCriteria}
        availableTags={availableTags}
        totalCount={totalBoardCardsCount}
        matchedCount={matchedBoardCardsCount}
        unreadTotal={unreadSummary.unreadTotal}
        currentUserId={activeUserId}
        onChange={setFilterCriteria}
      />

      <TodoViewSwitchBar
        viewMode={viewPreference.viewMode}
        ganttScale={viewPreference.ganttScale}
        showUnscheduledInGantt={viewPreference.showUnscheduledInGantt}
        scheduledCount={scheduleStats.scheduledCount}
        unscheduledCount={scheduleStats.unscheduledCount}
        overdueCount={scheduleStats.overdueCount}
        onChangeViewMode={viewMode => updateViewPreference({ viewMode })}
        onChangeGanttScale={ganttScale => updateViewPreference({ ganttScale })}
        onToggleUnscheduledInGantt={() =>
          updateViewPreference({ showUnscheduledInGantt: !viewPreference.showUnscheduledInGantt })
        }
        onJumpToToday={() => ganttViewRef.current?.jumpToToday()}
      />

      <TodoCommentNotificationBanner
        notification={latestCommentNotification}
        onOpenCard={openCardSafely}
        onDismiss={dismissCommentNotification}
      />

      {(boardNotice || error) && (
        <div className="mx-auto mt-3 flex w-full max-w-[1680px] items-center gap-2 px-5">
          <div className="flex flex-1 items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-[11px] text-rose-700">
            <span className="flex-1">{boardNotice || error}</span>
            <button
              type="button"
              onClick={() => {
                setBoardNotice(null);
                clearError();
              }}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* Responsive Workspace Container: Kanban or Gantt */}
      <div
        className={`min-h-0 flex-1 p-4 sm:p-5 ${
          viewPreference.viewMode === 'gantt' ? 'overflow-hidden' : 'overflow-y-auto'
        }`}
      >
        {!board ? (
          <div className="grid h-full place-items-center text-[12px] text-slate-400">
            {isLoading ? <Loader2 className="animate-spin text-sky-500" size={24} /> : '待办数据不可用'}
          </div>
        ) : (
          <div className="mx-auto grid min-h-full w-full max-w-[1680px] grid-cols-[220px_minmax(0,1fr)] gap-3.5">
            <TodoProjectSelectorSidebar
              projects={visibleTodoProjectGroups}
              selectedProjectSelection={selectedProjectSelection}
              projectCardCounts={projectCardCounts}
              canNameDefaultProject={!workspaceDefaultProjectId}
              onSelectProject={selectTodoProject}
              onCreateProject={createTodoProjectGroup}
              onRenameProject={renameTodoProjectGroup}
            />
            {viewPreference.viewMode === 'gantt' ? (
              <TodoGanttView
                ref={ganttViewRef}
                columns={board.columns}
                filteredCardsByColumn={filteredCardsByColumn}
                ganttScale={viewPreference.ganttScale}
                showUnscheduledInGantt={viewPreference.showUnscheduledInGantt}
                selectedCardId={selectedCardId}
                onSelectCard={cardId => {
                  setCreateModalColumnId(null);
                  setSelectedCardId(cardId);
                }}
                onCreateCardInColumn={columnId => {
                  setSelectedCardId(null);
                  setCreateModalColumnId(columnId);
                }}
                onCommitSchedule={(cardId, patch) => {
                  void updateCard({ id: cardId, ...patch }).then(saved => {
                    if (!saved) {
                      setBoardNotice('更新任务排期失败，请检查日期边界或网络后重试。');
                    }
                  });
                }}
                onScheduleRejected={message => setBoardNotice(message)}
              />
            ) : (
              <TodoKanbanBoard
                key={projectGroupScope}
                projects={visibleTodoProjectGroups}
                workspaceDefaultProjectId={workspaceDefaultProjectId}
                changeTodoCardProject={changeTodoCardProject}
                columns={board.columns}
                cards={cards}
                cardsByColumn={cardsByColumn}
                projectScopedCardsByColumn={projectScopedCardsByColumn}
                filteredCardsByColumn={filteredCardsByColumn}
                selectedCardId={selectedCardId}
                isFiltered={
                  hasActiveTodoFilter(filterCriteria) ||
                  Boolean(selectedProjectSelection)
                }
                isArchivingDone={isArchivingDone}
                onSelectCard={cardId => {
                  setCreateModalColumnId(null);
                  setSelectedCardId(cardId);
                }}
                onCreateCardInColumn={columnId => {
                  setSelectedCardId(null);
                  setCreateModalColumnId(columnId);
                }}
                onMoveCard={input => {
                  void moveCard(input);
                }}
                onArchiveDoneColumn={handleArchiveDoneColumn}
              />
            )}
          </div>
        )}
      </div>

      {/* Unified Create / Detail Centered Modal */}
      {(createModalColumnId !== null || selectedCardSummary !== null) && (
        <TodoCardModal
          mode={selectedCardSummary ? 'detail' : 'create'}
          defaultColumnId={createModalColumnId || 'todo'}
          defaultProjectId={selectedProject?.id || null}
          defaultProjectName={selectedProject?.name || null}
          projectGroups={visibleTodoProjectGroups}
          selectedCardSummary={selectedCardSummary}
          onRegisterPrepareFlush={fn => {
            prepareUpdateFlushRef.current = fn;
          }}
          onSwitchToDetail={cardId => {
            setCreateModalColumnId(null);
            setSelectedCardId(cardId);
          }}
          onClose={() => {
            setCreateModalColumnId(null);
            setSelectedCardId(null);
          }}
        />
      )}

      {showArchiveDrawer && (
        <TodoArchiveDrawer
          archivedCards={archivedCards}
          columns={board?.columns || []}
          onQueryPage={listArchivedCards}
          onRestore={async cardId => {
            const ok = await setCardArchived(cardId, false);
            if (ok) {
              setBoardNotice('已恢复待办到原看板列。');
            }
          }}
          onDelete={async cardId => {
            await deleteCard(cardId);
          }}
          onClose={() => setShowArchiveDrawer(false)}
        />
      )}
    </FloatingWindowFrame>
  );
};

export const TodoPanelApp: React.FC = () => (
  <TodoProvider client={nativeClient}>
    <TodoPanelInner />
  </TodoProvider>
);
