import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { nativeClient } from '../../native/native-client';
import type { QuickNote, QuickNotesState, StickyNotesState } from '../../types/quick-note';
import {
  SortMode,
  titleFromContent,
  copyText,
  noteMatchesQuery,
  buildSections,
  draftScopeFromSession,
  parseQuickNoteLocalDraft,
  quickNotesDraftStorageKey,
  timestampNumber
} from './utils';

const AUTOSAVE_DELAY_MS = 600;

interface FlushSaveResult {
  ok: boolean;
  note: QuickNote | null;
}

export function useQuickNotes() {
  const [notes, setNotes] = useState<QuickNote[]>([]);
  const [stuckNoteIds, setStuckNoteIds] = useState<Set<string>>(() => new Set());
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [draftTitle, setDraftTitleState] = useState('');
  const [draftContent, setDraftContentState] = useState('');
  const [draftPinned, setDraftPinnedState] = useState(false);
  const [draftFavorite, setDraftFavoriteState] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [isImportingClipboard, setIsImportingClipboard] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('updated');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const notesRef = useRef<QuickNote[]>([]);
  const draftRef = useRef({ title: '', content: '', pinned: false, favorite: false });
  const draftScopeRef = useRef('local:default');
  const selectedNoteIdRef = useRef<string | null>(null);
  const panelDirtyRef = useRef(false);
  const editSequenceRef = useRef(0);
  const switchSequenceRef = useRef(0);
  const saveTimerRef = useRef<number | null>(null);
  const inFlightSaveRef = useRef<Promise<FlushSaveResult> | null>(null);

  const selectedNote = useMemo(
    () => notes.find(note => note.id === selectedNoteId) || null,
    [notes, selectedNoteId]
  );

  const persistLocalDraft = useCallback((nextDraft = draftRef.current) => {
    try {
      localStorage.setItem(
        quickNotesDraftStorageKey(draftScopeRef.current),
        JSON.stringify({
          selectedNoteId: selectedNoteIdRef.current,
          title: nextDraft.title,
          content: nextDraft.content,
          pinned: nextDraft.pinned,
          favorite: nextDraft.favorite,
          savedAt: Date.now()
        })
      );
    } catch (err) {
      console.warn('[TIDYDESK][QUICK_NOTES] Failed to write local draft backup:', err);
    }
  }, []);

  const clearLocalDraft = useCallback(() => {
    try {
      localStorage.removeItem(quickNotesDraftStorageKey(draftScopeRef.current));
    } catch (err) {
      console.warn('[TIDYDESK][QUICK_NOTES] Failed to clear local draft backup:', err);
    }
  }, []);

  const applyStickiesState = useCallback((state: StickyNotesState) => {
    setStuckNoteIds(new Set((state.stickies || []).map(item => item.noteId)));
  }, []);

  const applyState = useCallback(
    (state: QuickNotesState, preferredId?: string | null, options?: { preserveLocalDraft?: boolean }) => {
      const nextNotes = [...(state.notes || [])];
      const activeId = preferredId === undefined ? selectedNoteIdRef.current : preferredId;
      const activeNote =
        (activeId ? nextNotes.find(note => note.id === activeId) : null) || nextNotes[0] || null;
      const nextSelectedId = activeNote?.id || null;
      notesRef.current = nextNotes;
      selectedNoteIdRef.current = nextSelectedId;
      panelDirtyRef.current = false;
      setIsDirty(false);
      draftRef.current = {
        title: activeNote?.title || '',
        content: activeNote?.content || '',
        pinned: activeNote?.pinned || false,
        favorite: activeNote?.favorite || false
      };
      if (!options?.preserveLocalDraft) {
        clearLocalDraft();
      }
      setNotes(nextNotes);
      setSelectedNoteId(nextSelectedId);
      setDraftTitleState(activeNote?.title || '');
      setDraftContentState(activeNote?.content || '');
      setDraftPinnedState(activeNote?.pinned || false);
      setDraftFavoriteState(activeNote?.favorite || false);
    },
    [clearLocalDraft]
  );

  const flushSaveWithStatus = useCallback(
    async (options?: { manual?: boolean }): Promise<FlushSaveResult> => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }

      if (inFlightSaveRef.current) {
        await inFlightSaveRef.current;
      }

      if (!panelDirtyRef.current && !options?.manual) {
        return {
          ok: true,
          note: notesRef.current.find(n => n.id === selectedNoteIdRef.current) || null
        };
      }

      const rawTitle = draftRef.current.title.trim();
      const content = draftRef.current.content.trim();
      const title = rawTitle || titleFromContent(content);
      const currentSelectedId = selectedNoteIdRef.current;

      if (!title && !content) {
        panelDirtyRef.current = false;
        setIsDirty(false);
        clearLocalDraft();
        return { ok: true, note: null };
      }

      const runSave = async (): Promise<FlushSaveResult> => {
        const sequenceAtStart = editSequenceRef.current;
        const { pinned, favorite } = draftRef.current;
        const beforeIds = new Set(notesRef.current.map(item => item.id));
        setIsSaving(true);
        setError(null);
        try {
          const state = currentSelectedId
            ? await nativeClient.quickNotes.updateNote({
                id: currentSelectedId,
                title,
                content,
                pinned,
                favorite
              })
            : await nativeClient.quickNotes.createNote({
                title,
                content,
                pinned,
                favorite
              });

          const nextNotes = [...(state.notes || [])];
          notesRef.current = nextNotes;
          setNotes(nextNotes);

          const createdNote = !currentSelectedId
            ? nextNotes.find(item => !beforeIds.has(item.id)) || nextNotes[0] || null
            : null;
          const resolvedId = currentSelectedId || createdNote?.id || null;
          if (resolvedId) {
            selectedNoteIdRef.current = resolvedId;
            setSelectedNoteId(resolvedId);
          }

          if (editSequenceRef.current === sequenceAtStart) {
            panelDirtyRef.current = false;
            setIsDirty(false);
            clearLocalDraft();
            const savedItem = resolvedId ? nextNotes.find(item => item.id === resolvedId) : null;
            if (savedItem) {
              draftRef.current = {
                title: savedItem.title,
                content: savedItem.content,
                pinned: savedItem.pinned,
                favorite: savedItem.favorite
              };
              setDraftTitleState(savedItem.title);
              setDraftContentState(savedItem.content);
              setDraftPinnedState(savedItem.pinned);
              setDraftFavoriteState(savedItem.favorite);
            }
            if (options?.manual) {
              setNotice(currentSelectedId ? '记录已保存' : '记录已创建');
            }
            return { ok: true, note: savedItem || createdNote || null };
          }

          panelDirtyRef.current = true;
          setIsDirty(true);
          persistLocalDraft();
          return {
            ok: true,
            note: createdNote || (resolvedId ? nextNotes.find(item => item.id === resolvedId) || null : null)
          };
        } catch (err) {
          setError(`保存记录失败: ${err instanceof Error ? err.message : String(err)}`);
          return { ok: false, note: null };
        } finally {
          setIsSaving(false);
        }
      };

      const promise = runSave();
      inFlightSaveRef.current = promise;
      let result: FlushSaveResult;
      try {
        result = await promise;
      } finally {
        if (inFlightSaveRef.current === promise) {
          inFlightSaveRef.current = null;
        }
      }

      if (result.ok && panelDirtyRef.current) {
        return flushSaveWithStatus(options);
      }
      return result;
    },
    [clearLocalDraft, persistLocalDraft]
  );

  const flushSave = useCallback(
    async (options?: { manual?: boolean }): Promise<QuickNote | null> => {
      const res = await flushSaveWithStatus(options);
      return res.note;
    },
    [flushSaveWithStatus]
  );

  const scheduleAutoSave = useCallback(() => {
    panelDirtyRef.current = true;
    editSequenceRef.current += 1;
    setIsDirty(true);
    persistLocalDraft();
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      void flushSaveWithStatus();
    }, AUTOSAVE_DELAY_MS);
  }, [flushSaveWithStatus, persistLocalDraft]);

  const setDraftTitle = (value: string | ((prev: string) => string)) => {
    setDraftTitleState(prev => {
      const next = typeof value === 'function' ? value(prev) : value;
      draftRef.current.title = next;
      scheduleAutoSave();
      return next;
    });
  };

  const setDraftContent = (value: string | ((prev: string) => string)) => {
    setDraftContentState(prev => {
      const next = typeof value === 'function' ? value(prev) : value;
      draftRef.current.content = next;
      scheduleAutoSave();
      return next;
    });
  };

  const setDraftPinned = (value: boolean | ((prev: boolean) => boolean)) => {
    setDraftPinnedState(prev => {
      const next = typeof value === 'function' ? value(prev) : value;
      draftRef.current.pinned = next;
      scheduleAutoSave();
      return next;
    });
  };

  const setDraftFavorite = (value: boolean | ((prev: boolean) => boolean)) => {
    setDraftFavoriteState(prev => {
      const next = typeof value === 'function' ? value(prev) : value;
      draftRef.current.favorite = next;
      scheduleAutoSave();
      return next;
    });
  };

  async function preloadClipboardDraft(mode: 'auto' | 'manual' = 'manual') {
    setIsImportingClipboard(true);
    try {
      if (panelDirtyRef.current) {
        const flushed = await flushSaveWithStatus();
        if (!flushed.ok) return false;
      }
      const text = (await nativeClient.clipboard.readText()).trim();
      if (!text) {
        if (mode === 'manual') {
          setNotice('当前剪贴板没有可用文本');
          setError(null);
        }
        return false;
      }

      const nextTitle = titleFromContent(text);
      selectedNoteIdRef.current = null;
      draftRef.current = { title: nextTitle, content: text, pinned: false, favorite: false };
      setSelectedNoteId(null);
      setDraftTitleState(nextTitle);
      setDraftContentState(text);
      setDraftPinnedState(false);
      setDraftFavoriteState(false);
      scheduleAutoSave();
      setError(null);
      setNotice(mode === 'auto' ? '已自动带入剪贴板内容，可直接保存成记录' : '已带入当前剪贴板文本');
      return true;
    } catch (err) {
      if (mode === 'manual') {
        setError(`读取剪贴板失败: ${err instanceof Error ? err.message : String(err)}`);
      }
      return false;
    } finally {
      setIsImportingClipboard(false);
    }
  }

  useEffect(() => {
    let disposed = false;
    const load = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const [notesState, stickiesState, sessionSnap] = await Promise.all([
          nativeClient.quickNotes.readState(),
          nativeClient.stickyNotes.list(),
          nativeClient.accounts.getSession()
        ]);
        if (disposed) return;

        draftScopeRef.current = draftScopeFromSession(sessionSnap);
        applyState(notesState, null, { preserveLocalDraft: true });
        applyStickiesState(stickiesState);

        try {
          const recoveredDraft = parseQuickNoteLocalDraft(
            localStorage.getItem(quickNotesDraftStorageKey(draftScopeRef.current))
          );
          if (recoveredDraft && (recoveredDraft.title.trim() || recoveredDraft.content.trim())) {
            const matchedExisting = recoveredDraft.selectedNoteId
              ? notesState.notes.find(n => n.id === recoveredDraft.selectedNoteId) || null
              : null;
            const shouldRestore = matchedExisting
              ? recoveredDraft.savedAt > timestampNumber(matchedExisting.updatedAt) &&
                (recoveredDraft.title !== matchedExisting.title ||
                  recoveredDraft.content !== matchedExisting.content ||
                  recoveredDraft.pinned !== matchedExisting.pinned ||
                  recoveredDraft.favorite !== matchedExisting.favorite)
              : recoveredDraft.selectedNoteId === null;

            if (shouldRestore) {
              selectedNoteIdRef.current = matchedExisting ? matchedExisting.id : null;
              draftRef.current = {
                title: recoveredDraft.title,
                content: recoveredDraft.content,
                pinned: recoveredDraft.pinned,
                favorite: recoveredDraft.favorite
              };
              setSelectedNoteId(selectedNoteIdRef.current);
              setDraftTitleState(recoveredDraft.title);
              setDraftContentState(recoveredDraft.content);
              setDraftPinnedState(recoveredDraft.pinned);
              setDraftFavoriteState(recoveredDraft.favorite);
              setNotice('已自动恢复上次未保存的草稿');
              scheduleAutoSave();
            } else {
              clearLocalDraft();
            }
          }
        } catch (err) {
          console.warn('[TIDYDESK][QUICK_NOTES] Discarding invalid local draft backup:', err);
          clearLocalDraft();
        }
      } catch (err) {
        if (disposed) return;
        setError(`读取快捷记录失败: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        if (!disposed) setIsLoading(false);
      }
    };

    void load();

    const unsubscribeCaptureOpened = nativeClient.capture.onOpened(payload => {
      if (disposed) return;
      const text = (payload.clipboardText || '').trim();
      if (!text) return;
      if (draftRef.current.title.trim() || draftRef.current.content.trim()) {
        setNotice('检测到剪贴板文本，未自动覆盖当前草稿；点击“剪贴板”可导入。');
        return;
      }
      const nextTitle = titleFromContent(text);
      selectedNoteIdRef.current = null;
      draftRef.current = { title: nextTitle, content: text, pinned: false, favorite: false };
      setSelectedNoteId(null);
      setDraftTitleState(nextTitle);
      setDraftContentState(text);
      setDraftPinnedState(false);
      setDraftFavoriteState(false);
      scheduleAutoSave();
      setError(null);
      setNotice('已带入当前剪贴板文本');
    });

    const unsubscribeNotesUpdated = nativeClient.quickNotes.onUpdated(state => {
      if (disposed) return;
      const nextNotes = [...(state.notes || [])];
      notesRef.current = nextNotes;
      setNotes(nextNotes);
      const currentId = selectedNoteIdRef.current;
      if (!currentId) return;
      const updatedCurrent = nextNotes.find(note => note.id === currentId);
      if (!updatedCurrent) {
        applyState(state, null);
        return;
      }
      if (!panelDirtyRef.current) {
        draftRef.current = {
          title: updatedCurrent.title,
          content: updatedCurrent.content,
          pinned: updatedCurrent.pinned,
          favorite: updatedCurrent.favorite
        };
        setDraftTitleState(updatedCurrent.title);
        setDraftContentState(updatedCurrent.content);
        setDraftPinnedState(updatedCurrent.pinned);
        setDraftFavoriteState(updatedCurrent.favorite);
      }
    });

    const unsubscribeStickiesUpdated = nativeClient.stickyNotes.onUpdated(state => {
      if (disposed) return;
      applyStickiesState(state);
    });

    const unsubscribeAccountChanged = nativeClient.isAvailable()
      ? nativeClient.accounts.onSessionChanged(() => {
          if (disposed) return;
          // Session has already switched on backend: never flush old-scope edits into new workspace DB.
          // Previous workspace draft remains safely preserved under its scoped localStorage key.
          if (saveTimerRef.current !== null) {
            window.clearTimeout(saveTimerRef.current);
            saveTimerRef.current = null;
          }
          switchSequenceRef.current += 1;
          editSequenceRef.current += 1;
          panelDirtyRef.current = false;
          setIsDirty(false);
          setNotice(null);
          setError(null);
          void load();
        })
      : undefined;

    const handleBlurOrUnload = () => {
      void flushSaveWithStatus();
    };
    const handleVisibility = () => {
      if (document.hidden) {
        void flushSaveWithStatus();
      }
    };
    const unsubscribePrepareUpdate = nativeClient.updates.onPrepareForUpdate?.(payload => {
      void flushSaveWithStatus().finally(() => {
        if (payload?.requestId) {
          void nativeClient.updates.ackPrepareForUpdate?.(payload.requestId);
        }
      });
    });
    window.addEventListener('blur', handleBlurOrUnload);
    window.addEventListener('beforeunload', handleBlurOrUnload);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      disposed = true;
      window.removeEventListener('blur', handleBlurOrUnload);
      window.removeEventListener('beforeunload', handleBlurOrUnload);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      unsubscribeCaptureOpened?.();
      unsubscribeNotesUpdated?.();
      unsubscribeStickiesUpdated?.();
      unsubscribeAccountChanged?.();
      unsubscribePrepareUpdate?.();
    };
  }, [applyState, applyStickiesState, clearLocalDraft, flushSaveWithStatus, scheduleAutoSave]);

  const beginNewNote = () => {
    switchSequenceRef.current += 1;
    const seq = switchSequenceRef.current;
    void flushSaveWithStatus().then(result => {
      if (switchSequenceRef.current !== seq || !result.ok) {
        return;
      }
      selectedNoteIdRef.current = null;
      panelDirtyRef.current = false;
      setIsDirty(false);
      draftRef.current = { title: '', content: '', pinned: false, favorite: false };
      clearLocalDraft();
      setSelectedNoteId(null);
      setDraftTitleState('');
      setDraftContentState('');
      setDraftPinnedState(false);
      setDraftFavoriteState(false);
      setError(null);
      setNotice(null);
    });
  };

  const selectNote = (note: QuickNote) => {
    if (selectedNoteIdRef.current === note.id) return;
    switchSequenceRef.current += 1;
    const seq = switchSequenceRef.current;
    void flushSaveWithStatus().then(result => {
      if (switchSequenceRef.current !== seq || !result.ok) {
        return;
      }
      selectedNoteIdRef.current = note.id;
      panelDirtyRef.current = false;
      setIsDirty(false);
      draftRef.current = {
        title: note.title,
        content: note.content,
        pinned: note.pinned,
        favorite: note.favorite
      };
      clearLocalDraft();
      setSelectedNoteId(note.id);
      setDraftTitleState(note.title);
      setDraftContentState(note.content);
      setDraftPinnedState(note.pinned);
      setDraftFavoriteState(note.favorite);
      setNotice(null);
      setError(null);
    });
  };

  const saveNote = (): Promise<QuickNote | null> => flushSave({ manual: true });

  const removeNote = async (noteId: string) => {
    const target = notesRef.current.find(n => n.id === noteId);
    const label = target?.title || '此记录';
    if (!confirm(`确认删除快捷记录「${label}」？\n若已贴到桌面，对应的桌面便签也会一并移除。`)) {
      return;
    }
    if (selectedNoteIdRef.current === noteId) {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      editSequenceRef.current += 1;
      panelDirtyRef.current = false;
      setIsDirty(false);
    }
    try {
      const state = await nativeClient.quickNotes.deleteNote(noteId);
      applyState(state, selectedNoteIdRef.current === noteId ? null : selectedNoteIdRef.current);
      setNotice('记录已删除');
      setError(null);
    } catch (err) {
      setError(`删除记录失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const copyNote = async (note: QuickNote) => {
    const payload = note.content.trim() || note.title;
    if (!payload) return;

    try {
      await copyText(payload);
      setNotice(`已复制：${note.title}`);
      setError(null);
    } catch (err) {
      setError(`复制失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const stickNoteToDesktop = async (noteId: string) => {
    try {
      const nextState = await nativeClient.stickyNotes.open(noteId);
      applyStickiesState(nextState);
      setNotice('已贴到桌面（支持直接编辑，重启自动恢复）');
      setError(null);
    } catch (err) {
      setError(`贴到桌面失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const unstickNoteFromDesktop = async (noteId: string) => {
    try {
      const nextState = await nativeClient.stickyNotes.unpin(noteId);
      applyStickiesState(nextState);
      setNotice('已从桌面收起，记录保留在列表中');
      setError(null);
    } catch (err) {
      setError(`收起桌面便签失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const stickCurrentDraftToDesktop = async () => {
    const currentId = selectedNoteIdRef.current;
    if (currentId && !panelDirtyRef.current) {
      if (stuckNoteIds.has(currentId)) {
        await unstickNoteFromDesktop(currentId);
      } else {
        await stickNoteToDesktop(currentId);
      }
      return;
    }

    const saved = await saveNote();
    if (saved) {
      await stickNoteToDesktop(saved.id);
    }
  };

  const convertCurrentDraftToTodo = async () => {
    const res = await flushSaveWithStatus();
    if (!res.ok) return;
    const content = draftRef.current.content.trim();
    const title = draftRef.current.title.trim() || titleFromContent(content);
    if (!title && !content) return;
    try {
      await nativeClient.todos.createCard({ title, content, columnId: 'todo' });
      setNotice(`已转入待办看板：${title}`);
      setError(null);
    } catch (err) {
      setError(`转入待办失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const filteredNotes = useMemo(
    () => notes.filter(note => noteMatchesQuery(note, searchQuery)),
    [notes, searchQuery]
  );

  const noteSections = useMemo(
    () => buildSections(filteredNotes, sortMode),
    [filteredNotes, sortMode]
  );

  return {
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
    sortMode,
    setSortMode,
    notice,
    setNotice,
    error,
    setError,
    filteredNotes,
    noteSections,
    preloadClipboardDraft,
    beginNewNote,
    selectNote,
    saveNote,
    removeNote,
    copyNote,
    stickNoteToDesktop,
    unstickNoteFromDesktop,
    stickCurrentDraftToDesktop,
    convertCurrentDraftToTodo
  };
}
