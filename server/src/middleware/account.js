import { AppError } from '../lib/AppError.js';
import { readCookie, loginCookieName } from '../lib/cookies.js';
import { findUserByToken } from '../services/auth/account.service.js';
import { SESSION_STATUS, getSession } from '../services/session.service.js';
import { ensureWorkspace } from '../services/workspace.service.js';
import { ensureOriginal, isOpenSource } from '../services/opensource/tickets.service.js';
import { loadSession } from './storage.js';

/** Sets `req.user` to the signed-in student, or null for a guest. */
export async function attachUser(req, res, next) {
  req.user = await findUserByToken(readCookie(req, loginCookieName));
  next();
}

/** A ticket started while signed in opens only for that account. Guest tickets open by their link, as before. */
export async function requireSessionAccess(req, res, next, sessionId) {
  await loadSession(sessionId);
  const session = getSession(sessionId);
  const { ownerId } = session;
  if (ownerId && ownerId !== req.user?.id) {
    throw AppError.forbidden(
      'This ticket belongs to an account. Sign in with that account to open it.',
      'NOT_YOUR_SESSION',
    );
  }
  // A project from GitHub is not part of this server: it is fetched before anything needs it.
  if (isOpenSource(session.simulationId) && session.status !== SESSION_STATUS.SUBMITTED) await ensureOriginal(session.simulationId);
  if (session.status === SESSION_STATUS.IN_PROGRESS) ensureWorkspace(session);
  next();
}

export function requireUser(req, res, next) {
  next(req.user ? undefined : new AppError(401, 'SIGN_IN_REQUIRED', 'Sign in to continue.'));
}
