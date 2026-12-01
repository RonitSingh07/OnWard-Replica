/**
 * Per-session copies of a simulation project that the student edits.
 * All paths coming from the client go through `resolveInside`.
 *
 * The files on disk are only a working copy. What the student changed is also kept in storage, so the
 * copy can be rebuilt (original project + changes) after a restart or on another server.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createTwoFilesPatch } from 'diff';
import { config } from '../config/env.js';
import { AppError } from '../lib/AppError.js';
import { workspacesCollection } from '../store/index.js';
import { resolveInside } from '../utils/safePath.js';
import * as openSource from './opensource/tickets.service.js';

const IGNORED_NAMES = new Set(['node_modules', '.DS_Store', 'package-lock.json']);
const EDITABLE_EXTENSIONS = new Set(['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts', '.json', '.md', '.css', '.html']);
const MAX_FILE_BYTES = 200 * 1024;
const MAX_CHANGES_BYTES = 2 * 1024 * 1024;
const MAX_LOG = 50;
const MAX_IMPORTS = 3;
// Folders a student's own computer adds, and our own note. None of them is part of the work.
const NOT_IMPORTED = new Set(['node_modules', '.git', '.onward', '.vscode', '.idea', 'dist', 'build', 'coverage', 'ONWARD-TICKET.md']);

// The stored version each working copy on this server was built from or last saved as.
const versionOnDisk = new Map();
const baselineHashes = new Map();

export function getWorkspaceDirectory(sessionId) {
  return resolveInside(config.paths.workspaces, sessionId);
}

function getSimulationDirectory(simulationId) {
  if (openSource.isOpenSource(simulationId)) return openSource.originalDirectory(simulationId);
  return resolveInside(config.paths.simulations, simulationId);
}

export function createWorkspace(session) {
  copyOriginal(session.id, session.simulationId);
  store(session, { version: 1, files: [], log: [] }, { action: 'started' });
}

/** Makes sure the working copy exists and holds the latest saved changes. */
export function ensureWorkspace(session) {
  const saved = workspacesCollection.get(session.id);
  const exists = fs.existsSync(getWorkspaceDirectory(session.id));
  // Tickets started before changes were stored: keep a copy that is still there, or begin from the original.
  if (!saved && !exists) return createWorkspace(session);
  if (!saved || (exists && versionOnDisk.get(session.id) === saved.version)) return undefined;

  copyOriginal(session.id, session.simulationId);
  for (const file of saved.files) writeToDisk(resolveInside(getWorkspaceDirectory(session.id), file.path), file.content);
  versionOnDisk.set(session.id, saved.version);
  return undefined;
}

/** Back to the original project. The version still goes up, so an open copy elsewhere notices. */
export function resetWorkspace(session) {
  copyOriginal(session.id, session.simulationId);
  const saved = workspacesCollection.get(session.id);
  store(session, { version: (saved?.version ?? 0) + 1, files: [], log: saved?.log ?? [], imports: [] }, { action: 'reset' });
}

export function getWorkspaceSummary(session) {
  const saved = workspacesCollection.get(session.id);
  return saved && { version: saved.version, updatedAt: saved.updatedAt, changedFiles: saved.files.map((file) => file.path) };
}

function store(session, { version, files, log, imports = workspacesCollection.get(session.id)?.imports ?? [] }, entry) {
  const updatedAt = new Date().toISOString();
  workspacesCollection.save({
    id: session.id,
    ownerId: session.ownerId ?? null,
    simulationId: session.simulationId,
    baselineHash: baselineHash(session.simulationId),
    version,
    files,
    imports,
    log: [...log, { version, at: updatedAt, ...entry }].slice(-MAX_LOG),
    updatedAt,
  });
  versionOnDisk.set(session.id, version);
}

function copyOriginal(sessionId, simulationId) {
  const target = getWorkspaceDirectory(sessionId);
  fs.rmSync(target, { recursive: true, force: true });
  fs.cpSync(getSimulationDirectory(simulationId), target, {
    recursive: true,
    filter: (source) => !IGNORED_NAMES.has(path.basename(source)),
  });
}

export function listFiles(sessionId) {
  return walk(getWorkspaceDirectory(sessionId));
}

/** Every file with the hash of its content, so a copy elsewhere can be compared. */
export function listHashes(sessionId) {
  return Object.fromEntries(listFiles(sessionId).map((name) => [name, hashContent(readFile(sessionId, name))]));
}

/** Identifies a file's content, so a save based on an older copy can be noticed. */
export function hashContent(content) {
  return createHash('sha256').update(content).digest('hex').slice(0, 16);
}

export function readFile(sessionId, relativePath) {
  const filePath = resolveInside(getWorkspaceDirectory(sessionId), relativePath);
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw AppError.notFound(`File "${relativePath}" does not exist.`, 'FILE_NOT_FOUND');
  }
  return fs.readFileSync(filePath, 'utf8');
}

/**
 * Saves one file. With `baseHash` (the content the edit started from), a file that was changed in the
 * meantime, for example on another device, is not overwritten.
 */
export function writeFile(session, relativePath, content, baseHash) {
  const directory = getWorkspaceDirectory(session.id);
  const filePath = resolveInside(directory, relativePath);
  const name = path.relative(directory, filePath).split(path.sep).join('/');

  assertEditable(filePath, content);

  const current = readIfExists(filePath);
  if (baseHash && baseHash !== hashContent(current) && current !== content) {
    throw AppError.conflict(
      `"${name}" was changed in another tab or device. Choose which version to keep.`,
      'FILE_CHANGED_ELSEWHERE',
    );
  }

  const saved = workspacesCollection.get(session.id) ?? { version: 1, files: changesOnDisk(session), log: [] };
  if (current !== content || !workspacesCollection.get(session.id)) {
    const files = withChanges(session, saved.files, [{ path: name, content }]);
    writeToDisk(filePath, content);
    store(session, { version: saved.version + 1, files, log: saved.log }, { action: 'saved', path: name });
  }
  return { path: name, hash: hashContent(content), version: workspacesCollection.get(session.id).version };
}

/**
 * Takes over work done elsewhere, all of it or none. `baseHash` is the version of each file that the student
 * saw when choosing to replace it ('' for a new file); if one was changed since, nothing is written.
 * `download` names the copy it comes from: what was taken from it is remembered, so the same copy can be imported again.
 */
export function importFiles(session, download, incoming) {
  const directory = getWorkspaceDirectory(session.id);
  const files = incoming.map(({ path: relativePath, content, baseHash }) => {
    const filePath = resolveInside(directory, relativePath);
    const name = path.relative(directory, filePath).split(path.sep).join('/');
    const exists = fs.existsSync(filePath);
    const parts = name.split('/');
    // Some projects have a folder of their own with such a name, so a file that is there already is fine.
    if (parts.some((part) => IGNORED_NAMES.has(part)) || (!exists && parts.some((part) => NOT_IMPORTED.has(part)))) {
      throw AppError.badRequest(`"${name}" is not part of the project.`, 'FILE_NOT_EDITABLE');
    }
    assertEditable(filePath, content);
    if (exists && !fs.statSync(filePath).isFile()) throw AppError.badRequest(`"${name}" is a folder in this project.`, 'INVALID_PATH');
    const current = exists ? hashContent(readIfExists(filePath)) : '';
    if (current !== baseHash) {
      throw AppError.conflict(`"${name}" was changed while you were importing. Choose the files again.`, 'FILE_CHANGED_ELSEWHERE');
    }
    return { path: name, content, filePath };
  });
  if (new Set(files.map((file) => file.path)).size !== files.length) throw AppError.badRequest('A file is listed twice.', 'INVALID_PATH');
  for (const { path: name } of files) {
    // A file cannot be inside another file, neither one of this import nor one that is there.
    for (let parent = path.posix.dirname(name); parent !== '.'; parent = path.posix.dirname(parent)) {
      const onDisk = path.join(directory, parent);
      if (files.some((file) => file.path === parent) || (fs.existsSync(onDisk) && !fs.statSync(onDisk).isDirectory())) {
        throw AppError.badRequest(`"${parent}" is a file in this project.`, 'INVALID_PATH');
      }
    }
  }

  const saved = workspacesCollection.get(session.id) ?? { version: 1, files: changesOnDisk(session), log: [] };
  const changed = withChanges(session, saved.files, files);
  for (const { filePath, content } of files) writeToDisk(filePath, content);
  const taken = new Map(takenFrom(session.id, download));
  for (const { path: name, content } of files) taken.set(name, hashContent(content));
  const imports = [...(saved.imports ?? []).filter((entry) => entry.download !== download), { download, files: [...taken] }].slice(-MAX_IMPORTS);
  store(session, { version: saved.version + 1, files: changed, log: saved.log, imports }, { action: 'imported', files: files.length });
  return { version: saved.version + 1, imported: files.map((file) => file.path) };
}

/** Pairs of path and hash: what was already taken over from this copy. */
export const takenFrom = (sessionId, download) =>
  workspacesCollection.get(sessionId)?.imports?.find((entry) => entry.download === download)?.files ?? [];

function assertEditable(filePath, content) {
  if (!EDITABLE_EXTENSIONS.has(path.extname(filePath))) {
    throw AppError.badRequest('This type of file cannot be edited.', 'FILE_NOT_EDITABLE');
  }
  if (Buffer.byteLength(content, 'utf8') > MAX_FILE_BYTES) {
    throw AppError.badRequest('The file is larger than 200 KB.', 'FILE_TOO_LARGE');
  }
}

/** The changed files after these edits. A file that is back to the original no longer counts as changed. */
function withChanges(session, before, edits) {
  const names = new Set(edits.map((edit) => edit.path));
  const files = before.filter((file) => !names.has(file.path));
  for (const { path: name, content } of edits) {
    const original = path.join(getSimulationDirectory(session.simulationId), name);
    if (!fs.existsSync(original) || content !== readIfExists(original)) files.push({ path: name, content });
  }
  if (files.reduce((total, file) => total + Buffer.byteLength(file.content, 'utf8'), 0) > MAX_CHANGES_BYTES) {
    throw AppError.badRequest('This ticket has more than 2 MB of changes.', 'CHANGES_TOO_LARGE');
  }
  return files;
}

/** The changed files of a working copy that was made before changes were stored. */
function changesOnDisk(session) {
  return diffAgainstOriginal(session.id, session.simulationId).changedFiles
    .filter((file) => fs.existsSync(path.join(getWorkspaceDirectory(session.id), file)))
    .map((file) => ({ path: file, content: readIfExists(path.join(getWorkspaceDirectory(session.id), file)) }));
}

function writeToDisk(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
}

/** Identifies the original project, so saved changes can be traced to the exact version they were made on. */
function baselineHash(simulationId) {
  if (!baselineHashes.has(simulationId)) {
    const directory = getSimulationDirectory(simulationId);
    const hash = createHash('sha256');
    for (const file of walk(directory)) hash.update(`${file}\0`).update(fs.readFileSync(path.join(directory, file))).update('\0');
    baselineHashes.set(simulationId, hash.digest('hex'));
  }
  return baselineHashes.get(simulationId);
}

/** Unified diff of the workspace against the original simulation project. */
export function diffAgainstOriginal(sessionId, simulationId) {
  const originalDirectory = getSimulationDirectory(simulationId);
  const workspaceDirectory = getWorkspaceDirectory(sessionId);
  const allPaths = new Set([...walk(originalDirectory), ...walk(workspaceDirectory)]);

  const changedFiles = [];
  const patches = [];

  for (const relativePath of [...allPaths].sort()) {
    const before = readIfExists(path.join(originalDirectory, relativePath));
    const after = readIfExists(path.join(workspaceDirectory, relativePath));
    if (before !== after) {
      changedFiles.push(relativePath);
      patches.push(createTwoFilesPatch(`a/${relativePath}`, `b/${relativePath}`, before, after, '', '', { context: 3 }));
    }
  }

  return { changedFiles, patch: patches.join('\n') };
}

function walk(directory, prefix = '') {
  if (!fs.existsSync(directory)) {
    return [];
  }
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .filter((entry) => !IGNORED_NAMES.has(entry.name))
    .flatMap((entry) => {
      const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
      return entry.isDirectory() ? walk(path.join(directory, entry.name), relativePath) : [relativePath];
    })
    .sort();
}

function readIfExists(filePath) {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : '';
}
