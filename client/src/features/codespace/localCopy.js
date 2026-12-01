/**
 * Compares a copy of the ticket from the student's computer with OnWard, three ways:
 *
 *   changed only there ─▶ update      changed only here ─▶ left alone      changed in both ─▶ the student chooses
 *
 * The copy's note (.onward/copy.json) says what every file was when it was downloaded.
 */

const NOTE = '.onward/copy.json';
const OURS = new Set(['ONWARD-TICKET.md', NOTE]);
const IGNORED = new Set(['node_modules', '.git', '.onward', '.vscode', '.idea', 'dist', 'build', 'coverage', '.DS_Store', '__MACOSX', 'package-lock.json']);
const EDITABLE = /\.([cm]?[jt]sx?|json|md|css|html)$/;
const MAX_FILE = 200 * 1024;
const MAX_ZIP = 150 * 1024 * 1024;
const MAX_ZIP_ENTRY = 5 * 1024 * 1024;

export class ImportError extends Error {}

/** @returns {Promise<{ path: string, size: number, read: () => Promise<Uint8Array> }[]>} */
export async function readZip(file) {
  if (file.size > MAX_ZIP) throw new ImportError('That .zip is larger than 150 MB. Leave out node_modules, or choose the folder instead.');
  const { unzip } = await import('fflate');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const entries = await new Promise((resolve, reject) => {
    unzip(bytes, { filter: (entry) => !entry.name.endsWith('/') && (entry.name.endsWith(NOTE) || (!isInstalled(entry.name) && entry.originalSize <= MAX_ZIP_ENTRY)) }, (error, found) =>
      error ? reject(new ImportError('That file could not be read as a .zip.')) : resolve(found),
    );
  });
  return Object.entries(entries).map(([path, content]) => ({ path: path.replaceAll('\\', '/'), size: content.length, read: async () => content }));
}

/** From a folder input. */
export function readFolder(fileList) {
  return [...fileList].map((file) => ({
    path: file.webkitRelativePath || file.name,
    size: file.size,
    read: async () => new Uint8Array(await file.arrayBuffer()),
  }));
}

/** From a folder the student gave access to (Chrome and Edge). */
export async function readDirectory(handle, prefix = '') {
  const found = [];
  for await (const [name, entry] of handle.entries()) {
    const path = `${prefix}${name}`;
    if (entry.kind === 'directory') {
      if (!isInstalled(`${path}/`)) found.push(...(await readDirectory(entry, `${path}/`)));
      continue;
    }
    const file = await entry.getFile();
    found.push({ path, size: file.size, read: async () => new Uint8Array(await file.arrayBuffer()) });
  }
  return found;
}

/** Never part of a project, and often huge. Other ignored files may be, so they are left to compare(). */
const isInstalled = (path) => /(^|[\\/])(node_modules|\.git)[\\/]/.test(path);

const isIgnored = (path) => path.split('/').some((part) => IGNORED.has(part));

/**
 * @param getState asks OnWard what it has now: { copy, files: { path: hash }, taken: [path, hash][] }
 * @returns {Promise<{ download: string, changes: Change[], skipped: { path: string, why: string }[], missing: string[], kept: number }>}
 *   a Change is { path, content, baseHash, kind: 'changed' | 'new' | 'conflict' }
 */
export async function compare(entries, getState) {
  const noteEntry = entries.filter((entry) => entry.path === NOTE || entry.path.endsWith(`/${NOTE}`)).sort((a, b) => a.path.length - b.path.length)[0];
  if (!noteEntry) {
    throw new ImportError('This is not a folder downloaded from OnWard: its .onward folder is missing. Choose the whole folder you downloaded.');
  }
  const note = await parseNote(noteEntry);
  const state = await getState(note.download);
  if (note.copy !== state.copy) throw new ImportError(`This folder belongs to another ticket${note.issueId ? ` (${note.issueId})` : ''}. Open that ticket to import it.`);

  // A file already taken from this copy is compared with that version, so importing again is not a conflict.
  const taken = new Map(state.taken);
  const crlf = new Set(note.crlf);
  const root = noteEntry.path.slice(0, -NOTE.length);
  const changes = [];
  const skipped = [];
  const seen = new Set();
  let kept = 0;
  for (const entry of entries) {
    if (!entry.path.startsWith(root)) continue;
    const path = entry.path.slice(root.length);
    const base = taken.get(path) ?? note.files[path];
    const now = state.files[path];
    seen.add(path);
    if (OURS.has(path) || (isIgnored(path) && base === undefined && now === undefined)) continue;
    if (!EDITABLE.test(path) || entry.size > MAX_FILE) {
      // Files that cannot be edited on OnWard only matter if they are different.
      if (base === undefined || (await hashOf(decode(await entry.read()))) !== base) {
        skipped.push({ path, why: entry.size > MAX_FILE ? 'larger than 200 KB' : 'this type of file cannot be imported' });
      }
      continue;
    }
    const { content, hash } = await readText(entry, base, crlf.has(path));
    if (hash === now) continue;
    if (hash === base) {
      // Not touched on the computer, but changed on OnWard since the download.
      if (now !== undefined) kept += 1;
      continue;
    }
    if (now === undefined) changes.push({ path, content, baseHash: '', kind: base === undefined ? 'new' : 'conflict' });
    else changes.push({ path, content, baseHash: now, kind: now === base ? 'changed' : 'conflict' });
  }
  const missing = Object.keys(note.files).filter((path) => !seen.has(path) && state.files[path] !== undefined);
  const order = { conflict: 0, changed: 1, new: 2 };
  changes.sort((a, b) => order[a.kind] - order[b.kind] || a.path.localeCompare(b.path));
  return { download: note.download, changes, skipped, missing, kept };
}

async function parseNote(entry) {
  try {
    const note = JSON.parse(decode(await entry.read()));
    if (typeof note.copy === 'string' && /^[0-9a-f]{16}$/.test(note.download) && note.files && typeof note.files === 'object') return { ...note, crlf: Array.isArray(note.crlf) ? note.crlf : [], issueId: String(note.issueId ?? '').slice(0, 20) };
  } catch {
    // Reported below.
  }
  throw new ImportError('The note in the .onward folder is damaged. Download the ticket again and copy your changes into it.');
}

/** Windows editors may add \r and a byte-order mark; on their own those are not a change. */
async function readText(entry, base, keepLineEndings) {
  const content = decode(await entry.read());
  const hash = await hashOf(content);
  if (hash === base || keepLineEndings || !/\r|^﻿/.test(content)) return { content, hash };
  const plain = content.replace(/^﻿/, '').replaceAll('\r\n', '\n');
  return { content: plain, hash: await hashOf(plain) };
}

const decode = (bytes) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);

/** The same hash as on the server. */
async function hashOf(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest).slice(0, 8)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
