import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { nativeClient } from '../../native/native-client';
import type { QuickNote, StickyNotesState } from '../../types/quick-note';
import {
  buildSections,
  collectAllHashtags,
  copyText,
  draftScopeFromSession,
  extractUrls,
  isQuickNoteConflictError,
  noteMatchesFilter,
  parseQuickNoteLocalDraft,
  QuickNoteTabFilter,
  quickNotesDraftStorageKey,
  SortMode,
  timestampNumber,
  titleFromContent
} from './utils';

const AUTOSAVE_DELAY_MS = 600;
const NOTICE_AUTO_DISMISS_MS = 3200;

interface FlushSaveResult {
  ok: boolean;
  note: QuickNote | null;
}

export interface QuickNoteConflictState {
  noteId: string;
  remoteNote: QuickNote | null;
}

export function useQuickNotes() {
  const [notes, setNotes] = useState<QuickNote[]>([]);
  const [stuckNoteIds, setStuckNoteIds] = useState<Set<string>>(() => new Set());
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [draftTitle, setDraftTitleState] = useState('');
  const [draftContent, setDraftContentState] = useState('');
  const [draftPinned, setDraftPinnedState] = useState(false);
  const [draftFavorite, setDraftFavoriteState] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [isImportingClipboard, setIsImportingClipboard] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [tabFilter, setTabFilter] = useState<QuickNoteTabFilter>('all');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<SortMode>('updated');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [conflictState, setConflictState] = useState<QuickNoteConflictState | null>(null);
  const [lastConvertedNoteId, setLastConvertedNoteId] = useState<string | null>(null);
  const [clipboardSuggestion, setClipboardSuggestion] = useState<string | null>(null);
  const [editorFocusRequest, setEditorFocusRequest] = useState(0);

  const notesRef = useRef<QuickNote[]>([]);
  const draftRef = useRef({ title: '', content: '', pinned: false, favorite: false });
  const draftScopeRef = useRef('local:default');
  const selectedNoteIdRef = useRef<string | null>(null);
  const baseUpdatedAtRef = useRef<string | null>(null);
  const isAutoTitleRef = useRef(true);
  const panelDirtyRef = useRef(false);
  const conflictRef = useRef<QuickNoteConflictState | null>(null);
  const dismissedClipboardRef = useRef<string | null>(null);
  const handledInitialClipboardRef = useRef(false);
  const editSequenceRef = useRef(0);
  const switchSequenceRef = useRef(0);
  const saveTimerRef = useRef<number | null>(null);
  const inFlightSaveRef = useRef<Promise<FlushSaveResult> | null>(null);

  const selectedNote = useMemo(
    () => notes.find(note => note.id === selectedNoteId) || null,
    [notes, selectedNoteId]
  );

  // Auto-dismiss transient feedback notices after 3.2s
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => {
      setNotice(null);
      setLastConvertedNoteId(null);
    }, NOTICE_AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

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

  const resetToBlankDraft = useCallback(
    (options?: { preserveLocalDraft?: boolean }) => {
      selectedNoteIdRef.current = null;
      baseUpdatedAtRef.current = null;
      isAutoTitleRef.current = true;
      panelDirtyRef.current = false;
      conflictRef.current = null;
      setIsDirty(false);
      setConflictState(null);
      draftRef.current = { title: '', content: '', pinned: false, favorite: false };
      if (!options?.preserveLocalDraft) {
        clearLocalDraft();
      }
      setSelectedNoteId(null);
      setDraftTitleState('');
      setDraftContentState('');
      setDraftPinnedState(false);
      setDraftFavoriteState(false);
    },
    [clearLocalDraft]
  );

  const loadNoteIntoDraft = useCallback(
    (note: QuickNote, options?: { preserveLocalDraft?: boolean }) => {
      selectedNoteIdRef.current = note.id;
      baseUpdatedAtRef.current = note.updatedAt;
      isAutoTitleRef.current = false;
      panelDirtyRef.current = false;
      conflictRef.current = null;
      setIsDirty(false);
      setConflictState(null);
      draftRef.current = {
        title: note.title,
        content: note.content,
        pinned: note.pinned,
        favorite: note.favorite
      };
      if (!options?.preserveLocalDraft) {
        clearLocalDraft();
      }
      setSelectedNoteId(note.id);
      setDraftTitleState(note.title);
      setDraftContentState(note.content);
      setDraftPinnedState(note.pinned);
      setDraftFavoriteState(note.favorite);
    },
    [clearLocalDraft]
  );

  const flushSaveWithStatus = useCallback(
    async (options?: { manual?: boolean; forceOverwrite?: boolean }): Promise<FlushSaveResult> => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }

      if (inFlightSaveRef.current) {
        await inFlightSaveRef.current;
      }

      if (conflictRef.current && !options?.forceOverwrite && !options?.manual) {
        return { ok: false, note: null };
      }

      if (!panelDirtyRef.current && !options?.manual && !options?.forceOverwrite) {
        return {
          ok: true,
          note: notesRef.current.find(n => n.id === selectedNoteIdRef.current) || null
        };
      }

      const rawTitle = draftRef.current.title.trim();
      const content = draftRef.current.content.trim();
      const currentSelectedId = selectedNoteIdRef.current;

      if (!rawTitle && !content) {
        panelDirtyRef.current = false;
        setIsDirty(false);
        clearLocalDraft();
        return { ok: true, note: null };
      }
      const title = rawTitle || titleFromContent(content);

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
                favorite,
                expectedUpdatedAt: options?.forceOverwrite
                  ? undefined
                  : (baseUpdatedAtRef.current ?? undefined)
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
          conflictRef.current = null;
          setConflictState(null);

          const createdNote = !currentSelectedId
            ? nextNotes.find(item => !beforeIds.has(item.id)) || nextNotes[0] || null
            : null;
          const resolvedId = currentSelectedId || createdNote?.id || null;
          if (resolvedId) {
            selectedNoteIdRef.current = resolvedId;
            setSelectedNoteId(resolvedId);
          }

          const savedItem = resolvedId ? nextNotes.find(item => item.id === resolvedId) || null : null;
          if (savedItem) {
            baseUpdatedAtRef.current = savedItem.updatedAt;
          }

          if (editSequenceRef.current === sequenceAtStart) {
            panelDirtyRef.current = false;
            setIsDirty(false);
            clearLocalDraft();
            if (savedItem) {
              // Keep title input unlocked when auto-derived so subsequent edits to line 1 stay synced
              const nextTitle = isAutoTitleRef.current ? '' : savedItem.title;
              draftRef.current = {
                title: nextTitle,
                content: savedItem.content,
                pinned: savedItem.pinned,
                favorite: savedItem.favorite
              };
              setDraftTitleState(nextTitle);
              setDraftContentState(savedItem.content);
              setDraftPinnedState(savedItem.pinned);
              setDraftFavoriteState(savedItem.favorite);
            }
            if (options?.manual || options?.forceOverwrite) {
              setNotice(currentSelectedId ? '记录已保存' : '记录已创建');
            }
            return { ok: true, note: savedItem || createdNote || null };
          }

          panelDirtyRef.current = true;
          setIsDirty(true);
          persistLocalDraft();
          return {
            ok: true,
            note: createdNote || savedItem
          };
        } catch (err) {
          if (currentSelectedId && isQuickNoteConflictError(err)) {
            let remoteNote: QuickNote | null = null;
            try {
              const latest = await nativeClient.quickNotes.readState();
              const latestNotes = [...(latest.notes || [])];
              notesRef.current = latestNotes;
              setNotes(latestNotes);
              remoteNote = latestNotes.find(item => item.id === currentSelectedId) || null;
            } catch {
              // Preserve conflict banner even if refresh read fails
            }
            const nextConflict = { noteId: currentSelectedId, remoteNote };
            conflictRef.current = nextConflict;
            setConflictState(nextConflict);
            setError('该记录在桌面便签或后台同步中已被修改，请选择加载最新版本或强制覆盖。');
            return { ok: false, note: null };
          }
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
    async (options?: { manual?: boolean; forceOverwrite?: boolean }): Promise<QuickNote | null> => {
      const res = await flushSaveWithStatus(options);
      return res.note;
    },
    [flushSaveWithStatus]
  );

  const scheduleAutoSave = useCallback(() => {
    panelDirtyRef.current = true;
    editSequenceRef.current += 1;
    setIsDirty(true);
    setLastConvertedNoteId(null);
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
      isAutoTitleRef.current = next.trim() === '';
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

  const offerClipboardSuggestion = useCallback((rawText: string) => {
    const text = rawText.trim();
    if (!text) {
      setClipboardSuggestion(null);
      return;
    }
    if (dismissedClipboardRef.current === text || draftRef.current.content.trim() === text) {
      return;
    }
    setClipboardSuggestion(text);
  }, []);

  const dismissClipboardSuggestion = () => {
    if (clipboardSuggestion) {
      dismissedClipboardRef.current = clipboardSuggestion;
    }
    setClipboardSuggestion(null);
  };

  const applyClipboardTextAsNewDraft = useCallback(
    (rawText: string, mode: 'auto' | 'manual'): boolean => {
      const text = rawText.trim();
      if (!text) {
        if (mode === 'manual') {
          setNotice('当前剪贴板没有可用文本');
          setError(null);
        }
        return false;
      }

      selectedNoteIdRef.current = null;
      baseUpdatedAtRef.current = null;
      isAutoTitleRef.current = true;
      conflictRef.current = null;
      setConflictState(null);
      setClipboardSuggestion(null);
      draftRef.current = { title: '', content: text, pinned: false, favorite: false };
      setSelectedNoteId(null);
      setDraftTitleState('');
      setDraftContentState(text);
      setDraftPinnedState(false);
      setDraftFavoriteState(false);
      scheduleAutoSave();
      setError(null);
      setNotice(mode === 'auto' ? '已导入剪贴板内容并自动保存' : '已带入当前剪贴板文本');
      setEditorFocusRequest(seq => seq + 1);
      return true;
    },
    [scheduleAutoSave]
  );

  async function preloadClipboardDraft(mode: 'auto' | 'manual' = 'manual') {
    setIsImportingClipboard(true);
    try {
      if (panelDirtyRef.current) {
        const flushed = await flushSaveWithStatus();
        if (!flushed.ok) return false;
      }
      const text = await nativeClient.clipboard.readText();
      return applyClipboardTextAsNewDraft(text, mode);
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
        const nextNotes = [...(notesState.notes || [])];
        notesRef.current = nextNotes;
        setNotes(nextNotes);
        applyStickiesState(stickiesState);

        // Default to a blank new-note scratchpad on open unless an unsaved local crash draft exists
        resetToBlankDraft({ preserveLocalDraft: true });

        let restoredDraft = false;
        try {
          const recoveredDraft = parseQuickNoteLocalDraft(
            localStorage.getItem(quickNotesDraftStorageKey(draftScopeRef.current))
          );
          if (recoveredDraft && (recoveredDraft.title.trim() || recoveredDraft.content.trim())) {
            const matchedExisting = recoveredDraft.selectedNoteId
              ? nextNotes.find(n => n.id === recoveredDraft.selectedNoteId) || null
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
              baseUpdatedAtRef.current = matchedExisting ? matchedExisting.updatedAt : null;
              isAutoTitleRef.current = recoveredDraft.title.trim() === '';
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
              restoredDraft = true;
            } else {
              clearLocalDraft();
            }
          }
        } catch (err) {
          console.warn('[TIDYDESK][QUICK_NOTES] Discarding invalid local draft backup:', err);
          clearLocalDraft();
        }

        // Cold-start fallback: surface clipboard suggestion without polluting DB or blocking blind typing
        if (!restoredDraft && !handledInitialClipboardRef.current) {
          handledInitialClipboardRef.current = true;
          try {
            const clip = await nativeClient.clipboard.readText();
            if (!disposed) {
              offerClipboardSuggestion(clip);
            }
          } catch {
            // Clipboard may be unavailable in non-desktop web mode
          }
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
      handledInitialClipboardRef.current = true;
      if (!panelDirtyRef.current) {
        resetToBlankDraft();
      }
      setEditorFocusRequest(seq => seq + 1);
      offerClipboardSuggestion(payload.clipboardText || '');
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
        if (panelDirtyRef.current) {
          const nextConflict = { noteId: currentId, remoteNote: null };
          conflictRef.current = nextConflict;
          setConflictState(nextConflict);
          setError('该记录已在其他窗口或同步中被删除，请决定是否重新保存为新记录或放弃。');
        } else {
          resetToBlankDraft();
        }
        return;
      }
      if (!panelDirtyRef.current) {
        baseUpdatedAtRef.current = updatedCurrent.updatedAt;
        const nextTitle = isAutoTitleRef.current ? '' : updatedCurrent.title;
        draftRef.current = {
          title: nextTitle,
          content: updatedCurrent.content,
          pinned: updatedCurrent.pinned,
          favorite: updatedCurrent.favorite
        };
        setDraftTitleState(nextTitle);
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
          if (saveTimerRef.current !== null) {
            window.clearTimeout(saveTimerRef.current);
            saveTimerRef.current = null;
          }
          switchSequenceRef.current += 1;
          editSequenceRef.current += 1;
          panelDirtyRef.current = false;
          handledInitialClipboardRef.current = false;
          setIsDirty(false);
          setConflictState(null);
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
  }, [
    applyStickiesState,
    clearLocalDraft,
    flushSaveWithStatus,
    offerClipboardSuggestion,
    resetToBlankDraft,
    scheduleAutoSave
  ]);

  const beginNewNote = async (): Promise<boolean> => {
    switchSequenceRef.current += 1;
    const seq = switchSequenceRef.current;
    const result = await flushSaveWithStatus();
    if (switchSequenceRef.current !== seq || !result.ok) {
      return false;
    }
    resetToBlankDraft();
    setError(null);
    setNotice(null);
    return true;
  };

  const selectNote = async (note: QuickNote): Promise<boolean> => {
    if (selectedNoteIdRef.current === note.id) return true;
    switchSequenceRef.current += 1;
    const seq = switchSequenceRef.current;
    const result = await flushSaveWithStatus();
    if (switchSequenceRef.current !== seq || !result.ok) {
      return false;
    }
    loadNoteIntoDraft(note);
    setNotice(null);
    setError(null);
    return true;
  };

  const saveNote = (): Promise<QuickNote | null> => flushSave({ manual: true });

  const resolveConflictAcceptRemote = () => {
    if (!conflictState) return;
    if (conflictState.remoteNote) {
      loadNoteIntoDraft(conflictState.remoteNote);
      setNotice('已加载最新版本内容');
    } else {
      resetToBlankDraft();
      setNotice('原记录已在其他端删除，已切换为新建空白草稿');
    }
    setError(null);
  };

  const resolveConflictForceOverwrite = async () => {
    conflictRef.current = null;
    setConflictState(null);
    if (conflictState && !conflictState.remoteNote) {
      // Remote deleted while local still had edits -> promote back to creating a new note
      selectedNoteIdRef.current = null;
      baseUpdatedAtRef.current = null;
      setSelectedNoteId(null);
    }
    await flushSave({ manual: true, forceOverwrite: true });
  };

  const removeNote = async (noteId: string, options?: { skipConfirm?: boolean }) => {
    const target = notesRef.current.find(n => n.id === noteId);
    const label = target?.title || '此记录';
    if (
      !options?.skipConfirm &&
      !confirm(`确认删除快捷记录「${label}」？\n若已贴到桌面，对应的桌面便签也会一并移除。`)
    ) {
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
      const nextNotes = [...(state.notes || [])];
      notesRef.current = nextNotes;
      setNotes(nextNotes);
      if (selectedNoteIdRef.current === noteId) {
        resetToBlankDraft();
      }
      setLastConvertedNoteId(prev => (prev === noteId ? null : prev));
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

  const copyRawText = async (text: string, label = '文本') => {
    if (!text) return;
    try {
      await copyText(text);
      setNotice(`已复制${label}`);
      setError(null);
    } catch (err) {
      setError(`复制失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const openExternalUrl = async (url: string) => {
    try {
      if (nativeClient.windows.openExternalUrl) {
        await nativeClient.windows.openExternalUrl(url);
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      setError(`打开链接失败: ${err instanceof Error ? err.message : String(err)}`);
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
      const convertedId = res.note?.id || selectedNoteIdRef.current;
      setLastConvertedNoteId(convertedId || null);
      setNotice(`已转入待办看板：${title}`);
      setError(null);
    } catch (err) {
      setError(`转入待办失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const allTags = useMemo(() => collectAllHashtags(notes), [notes]);

  useEffect(() => {
    if (selectedTag && !allTags.some(item => item.tag.toLowerCase() === selectedTag.toLowerCase())) {
      setSelectedTag(null);
    }
  }, [allTags, selectedTag]);

  const filteredNotes = useMemo(
    () =>
      notes.filter(note =>
        noteMatchesFilter(note, {
          query: searchQuery,
          tab: tabFilter,
          tag: selectedTag,
          stuckNoteIds
        })
      ),
    [notes, searchQuery, selectedTag, stuckNoteIds, tabFilter]
  );

  const noteSections = useMemo(
    () => buildSections(filteredNotes, sortMode),
    [filteredNotes, sortMode]
  );

  const orderedVisibleNotes = useMemo(
    () => noteSections.flatMap(section => section.notes),
    [noteSections]
  );

  const stepSelection = async (delta: -1 | 1) => {
    if (orderedVisibleNotes.length === 0) return;
    const currentIndex = selectedNoteIdRef.current
      ? orderedVisibleNotes.findIndex(item => item.id === selectedNoteIdRef.current)
      : -1;
    let nextIndex = 0;
    if (currentIndex === -1) {
      nextIndex = delta > 0 ? 0 : orderedVisibleNotes.length - 1;
    } else {
      nextIndex = Math.max(0, Math.min(orderedVisibleNotes.length - 1, currentIndex + delta));
    }
    await selectNote(orderedVisibleNotes[nextIndex]);
  };

  const detectedUrls = useMemo(() => extractUrls(draftContent), [draftContent]);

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
    tabFilter,
    setTabFilter,
    selectedTag,
    setSelectedTag,
    allTags,
    sortMode,
    setSortMode,
    notice,
    setNotice,
    error,
    setError,
    conflictState,
    lastConvertedNoteId,
    clipboardSuggestion,
    editorFocusRequest,
    detectedUrls,
    filteredNotes,
    noteSections,
    preloadClipboardDraft,
    importClipboardSuggestion: () =>
      clipboardSuggestion ? applyClipboardTextAsNewDraft(clipboardSuggestion, 'auto') : false,
    dismissClipboardSuggestion,
    beginNewNote,
    selectNote,
    stepSelection,
    flushSave,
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
  };
}
