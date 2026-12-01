import path from 'node:path';
import { config } from '../config/env.js';
import { createJsonCollection } from './createJsonCollection.js';
import { createMongoCollection } from './createMongoCollection.js';
import { getDatabase, isConnected, usesDatabase } from './database.js';

function collection(name, file, options) {
  return usesDatabase()
    ? createMongoCollection(() => getDatabase().collection(name), { name, ...options })
    : createJsonCollection(path.join(config.paths.storage, file));
}

export const sessionsCollection = collection('sessions', 'sessions.json');
export const recordsCollection = collection('work_records', 'records.json');
export const usersCollection = collection('users', 'users.json');
export const loginsCollection = collection('logins', 'logins.json', { expiresAt: (login) => login.expiresAt });
/** The files a student changed, one record per ticket. The original projects are never copied here. */
export const workspacesCollection = collection('workspaces', 'workspaces.json');

/** Public repositories that passed the checks (with `key`, e.g. "backend-developer:javascript"), and rejections. */
export const repositoriesCollection = collection('repositories', 'repositories.json');
/** The latest search per role and language, and when each search query last ran. */
export const discoveryCollection = collection('discovery', 'discovery.json');

/** Past fixes of those repositories that were proven in the sandbox (with `key`, as above). */
export const ticketsCollection = collection('oss_tickets', 'oss_tickets.json');

const all = [ticketsCollection, repositoriesCollection, discoveryCollection, sessionsCollection, recordsCollection, usersCollection, loginsCollection, workspacesCollection];

/** Resolves once everything saved so far is safely stored. */
export function flushWrites(timeoutMs = 8_000) {
  return Promise.all(all.map((entry) => entry.flush(timeoutMs)));
}

/** @returns {'files' | 'mongodb' | 'unavailable'} */
export function storageStatus() {
  if (!usesDatabase()) return 'files';
  return isConnected() ? 'mongodb' : 'unavailable';
}
