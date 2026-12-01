import { AppError } from '../lib/AppError.js';
import { readCookie, loginCookieName } from '../lib/cookies.js';
import { findUserByToken } from '../services/auth/account.service.js';
import { getSession } from '../services/session.service.js';

/** Sets `req.user` to the signed-in student, or null for a guest. */
export function attachUser(req, res, next) {
  req.user = findUserByToken(readCookie(req, loginCookieName));
  next();
}

/** A ticket started while signed in opens only for that account. Guest tickets open by their link, as before. */
export function requireSessionAccess(req, res, next, sessionId) {
  const { ownerId } = getSession(sessionId);
  if (ownerId && ownerId !== req.user?.id) {
    throw AppError.forbidden(
      'This ticket belongs to an account. Sign in with that account to open it.',
      'NOT_YOUR_SESSION',
    );
  }
  next();
}
