import { AppError } from '../lib/AppError.js';
import { readCookie, loginCookieName } from '../lib/cookies.js';
import { findUserByToken } from '../services/auth/account.service.js';
import { readSendKey } from '../services/sendKey.service.js';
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
  await prepareWorkspace(session);
  next();
}

/** For VS Code: the key in a student's copy allows sending files to that one ticket. */
export async function requireSendKey(req, res, next) {
  const sessionId = readSendKey(/^Bearer ([\w-]{40,300})$/.exec(req.get('Authorization') ?? '')?.[1] ?? '');
  if (!sessionId) throw new AppError(401, 'SEND_KEY_ENDED', 'This copy can no longer send. Open the ticket in VS Code from OnWard again.');
  await loadSession(sessionId);
  await prepareWorkspace(getSession(sessionId));
  req.params.sessionId = sessionId;
  next();
}

async function prepareWorkspace(session) {
  // A project from GitHub is not part of this server: it is fetched before anything needs it.
  if (isOpenSource(session.simulationId) && session.status !== SESSION_STATUS.SUBMITTED) await ensureOriginal(session.simulationId);
  if (session.status === SESSION_STATUS.IN_PROGRESS) ensureWorkspace(session);
}

export function requireUser(req, res, next) {
  next(req.user ? undefined : new AppError(401, 'SIGN_IN_REQUIRED', 'Sign in to continue.'));
}
