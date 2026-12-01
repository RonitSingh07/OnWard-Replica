/** Connects requests to storage: loads what they need first, and waits for their changes to be stored. */

import { AppError } from '../lib/AppError.js';
import { logger } from '../lib/logger.js';
import { flushWrites, recordsCollection, sessionsCollection, workspacesCollection } from '../store/index.js';

/** Runs an async load. A database that does not answer is a 503, which the client waits for and retries. */
export async function loading(load) {
  try {
    await load();
  } catch (error) {
    logger.error('The database could not be read', { reason: error.name });
    throw new AppError(503, 'STORAGE_UNAVAILABLE', 'Saved work cannot be reached right now. Please try again in a minute.');
  }
}

export const loadSession = (sessionId) =>
  loading(() => Promise.all([sessionsCollection.load(sessionId), workspacesCollection.load(sessionId)]));

export const loadRecord = (recordId) => loading(() => recordsCollection.load(recordId));

/**
 * Holds each reply until the changes behind it are stored, so a student never sees "saved" for work
 * that a restart would lose. The 500 (not 503) keeps the client from repeating a request that did happen.
 */
export function durable(req, res, next) {
  const end = res.end;
  res.end = function finish(...args) {
    res.end = end;
    flushWrites().then(
      () => end.apply(res, args),
      () => {
        if (req.method === 'GET') return end.apply(res, args);
        const body = JSON.stringify({
          error: { code: 'SAVE_FAILED', message: 'Your work is not stored yet. Keep this page open; we are still trying.' },
        });
        res.status(500).set({ 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
        res.removeHeader('ETag');
        return end.call(res, body);
      },
    );
    return res;
  };
  next();
}
