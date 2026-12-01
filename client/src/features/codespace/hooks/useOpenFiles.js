import { useCallback, useEffect, useRef, useState } from 'react';
import { sessionsApi } from '../../../api/sessionsApi.js';

const AUTOSAVE_DELAY_MS = 1200;
const RETRY_DELAY_MS = 5000;
const CHANGED_ELSEWHERE = 'FILE_CHANGED_ELSEWHERE';

/**
 * The project's file list and the files open in editor tabs.
 * Each tab keeps its current text and the text last saved on the server;
 * edits are saved automatically shortly after typing stops, and on demand.
 *
 * Every save says which version of the file it started from. If the file was changed in another tab or
 * device meanwhile, nothing is overwritten: `conflict` holds both versions until the student picks one.
 */
export function useOpenFiles(sessionId, { initialPath, onSaved } = {}) {
  const [files, setFiles] = useState([]);
  const [tabs, setTabs] = useState([]);
  const [activePath, setActivePath] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  // Bumps when a whole file is replaced from outside the editor.
  const [revision, setRevision] = useState(0);

  const [conflict, setConflict] = useState(null);
  const conflictRef = useRef(null);
  // The version of each file that the server last gave or accepted.
  const hashes = useRef(new Map());
  // Saves run one after another: two at once would look like two devices editing the same file.
  const queue = useRef(Promise.resolve());

  // Saves read the newest tabs from a ref, so editor shortcuts and timers never use stale text.
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;

  const showConflict = useCallback((value) => {
    conflictRef.current = value;
    setConflict(value);
  }, []);

  const enqueue = useCallback((work) => {
    const result = queue.current.then(work);
    queue.current = result.catch(() => {});
    return result;
  }, []);

  /** Sends one file. `hash` is the version the edit started from. */
  const send = useCallback(
    async (path, content, hash) => {
      try {
        const saved = await sessionsApi.saveFile(sessionId, path, content, hash);
        hashes.current.set(path, saved.hash);
        setTabs((current) => current.map((entry) => (entry.path === path ? { ...entry, saved: content } : entry)));
      } catch (saveError) {
        if (saveError.code === CHANGED_ELSEWHERE) {
          const latest = await sessionsApi.readFile(sessionId, path);
          showConflict({ path, content: latest.content, hash: latest.hash });
        }
        throw saveError;
      }
    },
    [sessionId, showConflict],
  );

  const saveAll = useCallback(
    () =>
      enqueue(async () => {
        const dirty = tabsRef.current.filter((tab) => tab.content !== tab.saved);
        if (dirty.length === 0) return;
        if (conflictRef.current) throw new Error(`Choose which version of ${conflictRef.current.path} to keep first.`);

        setSaving(true);
        try {
          for (const tab of dirty) await send(tab.path, tab.content, hashes.current.get(tab.path));
          setError(null);
          onSavedRef.current?.();
        } catch (saveError) {
          // A conflict has its own message with the choices.
          setError(saveError.code === CHANGED_ELSEWHERE ? null : saveError);
          throw saveError;
        } finally {
          setSaving(false);
        }
      }),
    [enqueue, send],
  );

  /**
   * Shows the server's version of these files in their tabs. Files that are gone lose their tab.
   * With `keepEdits`, a tab the student started typing in meanwhile is left alone.
   */
  const reloadTabs = useCallback(
    async (paths, { keepEdits = false } = {}) => {
      for (const path of paths) {
        const latest = await sessionsApi.readFile(sessionId, path).catch((readError) => {
          if (readError.status !== 404) throw readError;
          return null;
        });
        const tab = tabsRef.current.find((entry) => entry.path === path);
        if (keepEdits && tab && tab.content !== tab.saved) continue;
        if (latest) hashes.current.set(path, latest.hash);
        setTabs((current) =>
          latest
            ? current.map((entry) => (entry.path === path ? { ...entry, content: latest.content, saved: latest.content } : entry))
            : current.filter((entry) => entry.path !== path),
        );
      }
      setRevision((value) => value + 1);
    },
    [sessionId],
  );

  /** Ends a conflict: keep the text in this editor, or take the newer saved version. */
  const resolveConflict = useCallback(
    (keep) =>
      enqueue(async () => {
        const current = conflictRef.current;
        if (!current) return;
        setSaving(true);
        try {
          if (keep === 'mine') {
            const mine = tabsRef.current.find((tab) => tab.path === current.path);
            showConflict(null);
            if (mine) await send(current.path, mine.content, current.hash);
          } else {
            await reloadTabs([current.path]);
            showConflict(null);
          }
          setError(null);
          onSavedRef.current?.();
        } catch (resolveError) {
          if (resolveError.code !== CHANGED_ELSEWHERE) {
            showConflict(current);
            setError(resolveError);
          }
        } finally {
          setSaving(false);
        }
      }),
    [enqueue, send, reloadTabs, showConflict],
  );

  /** Puts every file back to the original code. */
  const resetFiles = useCallback(
    () =>
      enqueue(async () => {
        const result = await sessionsApi.resetWork(sessionId);
        showConflict(null);
        await reloadTabs(tabsRef.current.map((tab) => tab.path));
        setError(null);
        onSavedRef.current?.();
        return result.session;
      }),
    [sessionId, enqueue, reloadTabs, showConflict],
  );

  /** Takes over files that were changed on the student's computer. */
  const importFiles = useCallback(
    (download, incoming) =>
      enqueue(async () => {
        const result = await sessionsApi.importCopy(sessionId, download, incoming);
        setFiles(result.files);
        await reloadTabs(tabsRef.current.map((tab) => tab.path));
        setError(null);
        onSavedRef.current?.();
        return result;
      }),
    [sessionId, enqueue, reloadTabs],
  );

  const openFile = useCallback(
    async (path) => {
      if (tabsRef.current.some((tab) => tab.path === path)) {
        setActivePath(path);
        return;
      }
      try {
        const { content, hash } = await sessionsApi.readFile(sessionId, path);
        if (!tabsRef.current.some((tab) => tab.path === path)) hashes.current.set(path, hash);
        setTabs((current) =>
          current.some((tab) => tab.path === path) ? current : [...current, { path, content, saved: content }],
        );
        setActivePath(path);
        setError(null);
      } catch (openError) {
        setError(openError);
      }
    },
    [sessionId],
  );

  const closeTab = useCallback(
    async (path) => {
      const tab = tabsRef.current.find((entry) => entry.path === path);
      if (tab && tab.content !== tab.saved) {
        // A tab whose text could not be saved stays open, so nothing typed is lost.
        try {
          await saveAll();
        } catch {
          setActivePath(path);
          return;
        }
      }
      const current = tabsRef.current;
      const index = current.findIndex((entry) => entry.path === path);
      const remaining = current.filter((entry) => entry.path !== path);
      const neighbour = remaining[Math.min(index, remaining.length - 1)]?.path ?? null;
      setTabs((latest) => latest.filter((entry) => entry.path !== path));
      setActivePath((active) => (active === path ? neighbour : active));
    },
    [saveAll],
  );

  const setContent = useCallback((path, content) => {
    setError((current) => (current?.status >= 400 && current.status < 500 ? null : current));
    setTabs((current) => current.map((tab) => (tab.path === path ? { ...tab, content } : tab)));
  }, []);

  useEffect(() => {
    sessionsApi
      .listFiles(sessionId)
      .then(({ files: list }) => {
        setFiles(list);
        const first = list.includes(initialPath) ? initialPath : list[0];
        if (first) openFile(first);
      })
      .catch(setError);
    // Loads once per session; openFile is stable for a session.
  }, [sessionId]);

  const dirtyCount = tabs.filter((tab) => tab.content !== tab.saved).length;

  // Autosave: once typing pauses, save every changed tab. A save that failed on the server's side is repeated.
  const canRetry = !error || !error.status || error.status >= 500;
  useEffect(() => {
    if (dirtyCount === 0 || conflict) return undefined;
    const delay = error && canRetry ? RETRY_DELAY_MS : AUTOSAVE_DELAY_MS;
    if (error && !canRetry) return undefined;
    const timer = setTimeout(() => saveAll().catch(() => {}), delay);
    return () => clearTimeout(timer);
  }, [tabs, dirtyCount, saveAll, error, canRetry, conflict]);

  // Leaving the tab saves at once; coming back picks up work done in VS Code or on another device.
  useEffect(() => {
    function onVisibility() {
      if (document.visibilityState === 'hidden') {
        saveAll().catch(() => {});
        return;
      }
      refresh();
    }
    function refresh() {
      enqueue(async () => {
        if (conflictRef.current) return;
        const { files: list } = await sessionsApi.listFiles(sessionId);
        setFiles((current) => (current.join('\n') === list.join('\n') ? current : list));
        const stale = [];
        for (const tab of tabsRef.current.filter((entry) => entry.content === entry.saved)) {
          const { hash } = await sessionsApi.readFile(sessionId, tab.path);
          const now = tabsRef.current.find((entry) => entry.path === tab.path);
          if (hash !== hashes.current.get(tab.path) && now && now.content === now.saved) stale.push(tab.path);
        }
        if (stale.length === 0) return;
        await reloadTabs(stale, { keepEdits: true });
        onSavedRef.current?.();
      }).catch(() => {});
    }
    function onLeave(event) {
      if (tabsRef.current.some((tab) => tab.content !== tab.saved)) event.preventDefault();
    }
    document.addEventListener('visibilitychange', onVisibility);
    // A window next to VS Code is never hidden, so clicking into it counts too.
    window.addEventListener('focus', refresh);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('beforeunload', onLeave);
    };
  }, [sessionId, saveAll, enqueue, reloadTabs]);

  return {
    files,
    tabs,
    activeTab: tabs.find((tab) => tab.path === activePath) ?? null,
    activePath,
    setActivePath,
    openFile,
    closeTab,
    setContent,
    revision,
    saveAll,
    conflict,
    resolveConflict,
    resetFiles,
    importFiles,
    saving,
    dirtyCount,
    error,
  };
}
