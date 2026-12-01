import { ArrowLeft, Check, CodeXml, Download, FileArchive, FolderOpen, FolderSync, Loader2, TriangleAlert, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { sessionsApi } from '../../../api/sessionsApi.js';
import { ImportError, compare, readDirectory, readFolder, readZip } from '../localCopy.js';
import { canRemember, forgetFolder, mayRead, rememberFolder, rememberedFolder } from '../localFolder.js';

const KIND_LABELS = { changed: 'Changed', new: 'New', conflict: 'Changed in both' };
const SECONDARY =
  'flex h-9 items-center justify-center gap-2 rounded-lg border border-line px-3 text-sm text-ink hover:border-ink-3 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-accent';
const PRIMARY =
  'flex h-9 items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-medium text-ink hover:bg-accent-strong disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink';

/**
 * Continue in VS Code: open or download the ticket, and take over the work done there.
 * Nothing is written before the student has seen the list of files and chosen.
 */
export default function LocalCopyDialog({ sessionId, blocked, saveAll, onImport, onImported, onRunTests, onClose }) {
  // start ─▶ reading ─▶ review ─▶ importing ─▶ done
  const [phase, setPhase] = useState('start');
  const [downloading, setDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState(null);
  const [opening, setOpening] = useState(false);
  const [link, setLink] = useState(null);
  const [folder, setFolder] = useState(null);
  const [found, setFound] = useState(null);
  const [chosen, setChosen] = useState(() => new Set());
  const [error, setError] = useState(null);
  const [imported, setImported] = useState(0);
  const dialogRef = useRef(null);
  const zipInput = useRef(null);
  const folderInput = useRef(null);
  const busy = phase === 'reading' || phase === 'importing';

  useEffect(() => {
    dialogRef.current?.querySelector('[data-autofocus]')?.focus();
  }, [phase]);

  useEffect(() => {
    const handleKey = (event) => event.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [busy, onClose]);

  useEffect(() => {
    if (!canRemember()) return undefined;
    let current = true;
    rememberedFolder(sessionId).then((handle) => current && setFolder(handle ?? null));
    return () => {
      current = false;
    };
  }, [sessionId]);

  async function openInCode() {
    setOpening(true);
    setError(null);
    try {
      await saveAll();
      const { address, name } = await sessionsApi.createCopyLink(sessionId);
      const href = `vscode://vscode.git/clone?url=${encodeURIComponent(address)}`;
      setLink({ href, name });
      window.location.assign(href);
    } catch (openError) {
      setError(openError.message);
    } finally {
      setOpening(false);
    }
  }

  async function chooseFolder() {
    if (!canRemember()) return folderInput.current.click();
    try {
      const handle = await window.showDirectoryPicker({ id: 'onward', mode: 'read' });
      await readFromFolder(handle);
    } catch (chooseError) {
      // Closing the folder window is not a problem.
      if (chooseError.name !== 'AbortError') folderInput.current?.click();
    }
  }

  async function readFromFolder(handle) {
    const worked = await read(() => readDirectory(handle));
    if (worked) {
      setFolder(handle);
      rememberFolder(sessionId, handle);
    }
  }

  async function importAgain() {
    setError(null);
    try {
      if (await mayRead(folder)) return await readFromFolder(folder);
      setError('The browser was not allowed to read that folder. Try again and allow it, or choose the folder.');
    } catch {
      setError('That folder could not be opened. Choose it again.');
      setFolder(null);
      forgetFolder(sessionId);
    }
  }

  async function download() {
    setDownloading(true);
    setError(null);
    try {
      await saveAll();
      const { name, blob } = await sessionsApi.downloadCopy(sessionId);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setDownloaded(name);
    } catch (downloadError) {
      setError(downloadError.message);
    } finally {
      setDownloading(false);
    }
  }

  async function read(load) {
    setPhase('reading');
    setError(null);
    try {
      // What is typed here must be saved first, or it would not be compared.
      await saveAll();
      const result = await compare(await load(), (id) => sessionsApi.copyState(sessionId, id));
      setFound(result);
      setChosen(new Set(result.changes.filter((change) => change.kind !== 'conflict').map((change) => change.path)));
      setPhase('review');
      return true;
    } catch (readError) {
      setError(readError instanceof ImportError || readError.status !== undefined ? readError.message : `Those files could not be read. ${readError.message ?? ''}`);
      setPhase('start');
      return false;
    }
  }

  function pick(event, toLoader) {
    const files = [...event.target.files];
    event.target.value = '';
    if (files.length > 0) read(toLoader(files));
  }

  async function runImport() {
    const files = found.changes.filter((change) => chosen.has(change.path));
    setPhase('importing');
    setError(null);
    try {
      const result = await onImport(found.download, files.map(({ path, content, baseHash }) => ({ path, content, baseHash })));
      setImported(result.imported.length);
      setPhase('done');
      onImported(result.imported);
    } catch (importError) {
      setError(importError.message);
      setPhase(importError.code === 'FILE_CHANGED_ELSEWHERE' ? 'start' : 'review');
    }
  }

  const toggle = (path) =>
    setChosen((current) => {
      const next = new Set(current);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4 animate-[fade-in_150ms_ease-out]">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="local-title"
        className="flex max-h-full w-full max-w-lg flex-col rounded-xl border border-line bg-paper-2 font-ui shadow-[0_24px_60px_-20px_oklch(18%_0.006_60/0.5)] animate-[rise-in_180ms_ease-out]"
      >
        <header className="flex shrink-0 items-center justify-between border-b border-line px-5 py-4">
          <h2 id="local-title" className="font-display text-base font-semibold text-ink">
            {phase === 'review' || phase === 'importing' ? 'Choose what to import' : phase === 'done' ? 'Imported' : 'Work in VS Code'}
          </h2>
          {!busy && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="grid size-7 place-items-center rounded-md text-muted hover:bg-paper-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
            >
              <X className="size-4" aria-hidden />
            </button>
          )}
        </header>

        <div className="min-h-0 overflow-y-auto px-5 py-4 text-sm text-ink-2">
          {error && (
            <p role="alert" className="mb-4 flex items-start gap-2 rounded-lg bg-bad-soft p-3">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden />
              {error}
            </p>
          )}

          {phase === 'start' && (
            <>
              <section aria-labelledby="local-download">
                <h3 id="local-download" className="font-medium text-ink">
                  1. Open the project
                </h3>
                <p className="mt-1">With the ticket and your changes so far. VS Code asks where to keep it; then choose Open.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" data-autofocus disabled={opening} onClick={openInCode} className={PRIMARY}>
                    {opening ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <CodeXml className="size-4" aria-hidden />}
                    {opening ? 'Preparing…' : 'Open in VS Code'}
                  </button>
                  <button type="button" disabled={downloading} onClick={download} className={SECONDARY}>
                    {downloading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Download className="size-4" aria-hidden />}
                    {downloading ? 'Preparing…' : 'Download .zip'}
                  </button>
                </div>
                {link && (
                  <p role="status" className="mt-2 text-xs text-muted">
                    Nothing happened?{' '}
                    <a href={link.href} className="text-ink underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-accent">
                      Try once more
                    </a>
                    , or download the .zip. VS Code and Git must be installed.
                  </p>
                )}
                {downloaded && (
                  <p role="status" className="mt-2 break-all text-xs text-muted">
                    Downloaded {downloaded}. Unzip it, then in VS Code choose File, Open Folder.
                  </p>
                )}
              </section>

              <section aria-labelledby="local-import" className="mt-5 border-t border-line pt-5">
                <h3 id="local-import" className="font-medium text-ink">
                  2. Send your work back
                </h3>
                <p className="mt-1">In VS Code, install OnWard when it is offered (or under the bell, bottom right). Then every save is sent here.</p>
                <p className="mt-4 text-xs text-muted">Or import it here. You see every changed file first.</p>
                {blocked && <p className="mt-2 text-bad">Choose which version to keep in the editor first.</p>}
                <div className="mt-3 flex flex-wrap gap-2">
                  {folder && (
                    <button type="button" disabled={blocked} onClick={importAgain} className={`max-w-full ${SECONDARY}`}>
                      <FolderSync className="size-4 shrink-0" aria-hidden />
                      <span className="truncate">Import from {folder.name}</span>
                    </button>
                  )}
                  <button type="button" disabled={blocked} onClick={chooseFolder} className={SECONDARY}>
                    <FolderOpen className="size-4" aria-hidden /> Choose folder
                  </button>
                  <button type="button" disabled={blocked} onClick={() => zipInput.current.click()} className={SECONDARY}>
                    <FileArchive className="size-4" aria-hidden /> Choose .zip
                  </button>
                </div>
                <input ref={folderInput} type="file" webkitdirectory="" multiple hidden aria-label="Project folder" onChange={(event) => pick(event, (files) => () => readFolder(files))} />
                <input ref={zipInput} type="file" accept=".zip,application/zip" hidden aria-label="Project .zip" onChange={(event) => pick(event, ([file]) => () => readZip(file))} />
              </section>
            </>
          )}

          {phase === 'reading' && (
            <p className="flex items-center gap-2 text-muted">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Comparing with your ticket on OnWard…
            </p>
          )}

          {(phase === 'review' || phase === 'importing') && <Review found={found} chosen={chosen} disabled={phase === 'importing'} onToggle={toggle} />}

          {phase === 'done' && (
            <p className="flex items-center gap-2" role="status">
              <Check className="size-4 text-ok" aria-hidden />
              {imported} {imported === 1 ? 'file' : 'files'} imported and saved.
            </p>
          )}
        </div>

        {phase !== 'start' && phase !== 'reading' && (
          <footer className="flex shrink-0 justify-end gap-2 border-t border-line px-5 py-3">
            {phase === 'done' ? (
              <>
                <button type="button" onClick={onClose} className={SECONDARY}>
                  Keep working
                </button>
                <button type="button" data-autofocus onClick={onRunTests} className={PRIMARY}>
                  Run tests
                </button>
              </>
            ) : (
              <>
                <button type="button" disabled={busy} onClick={() => setPhase('start')} className={SECONDARY}>
                  <ArrowLeft className="size-4" aria-hidden /> Back
                </button>
                <button type="button" data-autofocus disabled={busy || chosen.size === 0} onClick={runImport} className={PRIMARY}>
                  {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
                  {busy ? 'Importing…' : `Import ${chosen.size} ${chosen.size === 1 ? 'file' : 'files'}`}
                </button>
              </>
            )}
          </footer>
        )}
      </div>
    </div>
  );
}

function Review({ found, chosen, disabled, onToggle }) {
  const conflicts = found.changes.filter((change) => change.kind === 'conflict').length;
  if (found.changes.length === 0) {
    return (
      <>
        <p>Nothing to import: no file in that folder was changed since you downloaded it or last imported it.</p>
        <Notes found={found} />
      </>
    );
  }
  return (
    <>
      <p>The files you tick replace the ones on OnWard.</p>
      {conflicts > 0 && (
        <p className="mt-2 rounded-lg bg-warn-soft p-3">
          {conflicts} {conflicts === 1 ? 'file was' : 'files were'} changed here as well since the download. Tick one only to replace the version on OnWard with yours.
        </p>
      )}
      <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-paper">
        {found.changes.map((change) => (
          <li key={change.path}>
            <label className="flex cursor-pointer items-center gap-3 px-3 py-2">
              <input
                type="checkbox"
                className="size-4 shrink-0 accent-accent"
                checked={chosen.has(change.path)}
                disabled={disabled}
                onChange={() => onToggle(change.path)}
              />
              <span className="min-w-0 flex-1 break-all font-mono text-xs text-ink">{change.path}</span>
              <span className={`shrink-0 rounded px-1.5 text-[11px] leading-5 ${change.kind === 'conflict' ? 'bg-warn-soft text-ink' : 'bg-paper-3 text-ink-2'}`}>
                {KIND_LABELS[change.kind]}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <Notes found={found} />
    </>
  );
}

/** What is left out, so nobody thinks it came along. */
function Notes({ found }) {
  const { skipped, missing, kept } = found;
  if (skipped.length + missing.length + kept === 0) return null;
  const names = (paths) => `${paths.slice(0, 4).join(', ')}${paths.length > 4 ? ` and ${paths.length - 4} more` : ''}`;
  return (
    <ul className="mt-3 space-y-1.5 break-words text-xs text-muted">
      {kept > 0 && (
        <li>
          {kept} {kept === 1 ? 'file' : 'files'} changed only on OnWard {kept === 1 ? 'stays' : 'stay'} as {kept === 1 ? 'it is' : 'they are'}.
        </li>
      )}
      {missing.length > 0 && <li>Deleted files are not imported and stay on OnWard: {names(missing)}.</li>}
      {skipped.length > 0 && <li>Left out: {names(skipped.map((file) => `${file.path} (${file.why})`))}.</li>}
    </ul>
  );
}
