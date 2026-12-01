/**
 * Accounts and logins. The browser holds a random token in a cookie scripts cannot read;
 * the server stores only its hash, so a leaked store cannot be used to sign in.
 * GitHub and Google accounts stay separate: they are never merged by name or email.
 */

import { createHash, randomBytes } from 'node:crypto';
import { minutesSpent } from '../session.service.js';
import { loading } from '../../middleware/storage.js';
import { loginsCollection, sessionsCollection, usersCollection } from '../../store/index.js';

export const LOGIN_DAYS = 14;
const LOGIN_MS = LOGIN_DAYS * 24 * 60 * 60 * 1000;

export async function saveUser(providerId, profile) {
  const id = `usr_${hash(`${providerId}:${profile.providerId}`).slice(0, 24)}`;
  await loading(() => usersCollection.load(id));
  const existing = usersCollection.get(id);
  const now = new Date().toISOString();
  return usersCollection.save({
    id,
    provider: providerId,
    ...profile,
    createdAt: existing?.createdAt ?? now,
    lastSignInAt: now,
  });
}

/** @returns {string} the token for the cookie */
export function createLogin(userId) {
  const now = Date.now();
  for (const login of loginsCollection.filter((entry) => entry.expiresAt <= now)) loginsCollection.delete(login.id);

  const token = randomBytes(32).toString('base64url');
  loginsCollection.save({ id: hash(token), userId, expiresAt: now + LOGIN_MS });
  return token;
}

export async function findUserByToken(token) {
  if (!token) return null;
  const id = hash(token);
  await loading(() => loginsCollection.loadOnce(id));
  const login = loginsCollection.get(id);
  if (login) await loading(() => usersCollection.loadOnce(login.userId));
  return login && login.expiresAt > Date.now() ? usersCollection.get(login.userId) : null;
}

export function endLogin(token) {
  if (token) loginsCollection.delete(hash(token));
}

export function toPublicUser(user) {
  return {
    id: user.id,
    provider: user.provider,
    name: user.name,
    login: user.login,
    avatarUrl: user.avatarUrl,
    createdAt: user.createdAt,
  };
}

/** Brings the account's tickets up to date, before they are listed. */
export const loadTickets = (userId) => loading(() => sessionsCollection.loadWhere('ownerId', userId));

/** One summary per ticket this account submitted, newest first. */
export function getHistory(userId) {
  return sessionsCollection
    .filter((session) => session.ownerId === userId && session.status === 'submitted' && session.result)
    .map((session) => ({
      sessionId: session.id,
      recordId: session.result.recordId,
      studentName: session.studentName,
      issueId: session.ticket.issueId,
      title: session.ticket.title,
      simulationName: session.simulationName,
      roleId: session.roleId,
      difficulty: session.ticket.difficulty,
      score: session.result.score,
      resolved: session.result.testResult.allPassed,
      hintsUsed: session.hintLevel,
      testRuns: session.testRuns.length,
      minutes: minutesSpent(session),
      submittedAt: session.submittedAt,
    }))
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
}

function hash(value) {
  return createHash('sha256').update(value).digest('hex');
}
