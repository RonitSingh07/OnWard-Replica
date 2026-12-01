/**
 * A session is one student working on one ticket, from briefing to submission.
 *
 *   briefing ──start work──▶ in_progress ──submit──▶ submitted
 */

import { AppError } from '../lib/AppError.js';
import { sessionsCollection } from '../store/index.js';
import { createId } from '../utils/ids.js';
import * as issueCatalog from './issueCatalog.service.js';
import * as manager from './ai/manager.service.js';
import { suggestedQuestions } from './ai/questionBank.js';
import * as teammate from './ai/teammate.service.js';
import * as workspace from './workspace.service.js';
import * as openSource from './opensource/tickets.service.js';

const BREAK_MS = 10 * 60 * 1000;

export const SESSION_STATUS = Object.freeze({
  BRIEFING: 'briefing',
  IN_PROGRESS: 'in_progress',
  SUBMITTED: 'submitted',
});

/** A signed-in student's ticket carries their account and its name; a guest's carries the name they typed. */
export async function createSession({ studentName, difficulty, roleId }, user = null) {
  const { simulationId, issue } = issueCatalog.pickTicket(roleId, difficulty, user ? ticketsSeenBy(user.id) : undefined);
  const simulationName = issueCatalog.getSimulationName(simulationId);
  const ticket = await manager.writeTicket({ simulationName, publicIssue: issueCatalog.toPublicIssue(issue) });
  return newSession({ roleId, simulationId, simulationName, issueId: issue.id, ticket }, user, studentName);
}

/** Work on an open-source ticket. A signed-in student continues work that was begun; a guest keeps the link, as before. */
export async function openSourceSession(ticketId, user, studentName = 'Guest') {
  let ticket = await openSource.loadTicket(ticketId);
  const begun = user && openSource.sessionOn(ticketId, user.id);
  if (begun && begun.status !== SESSION_STATUS.SUBMITTED) return begun;
  ticket = await openSource.improveText(ticket);
  return newSession(
    {
      roleId: ticket.roleId,
      simulationId: ticket.id,
      simulationName: ticket.fullName,
      issueId: openSource.issueId(ticket.id),
      ticket: openSource.toSessionTicket(ticket),
      // Credit and licence of the project the student works on.
      source: { fullName: ticket.fullName, url: `https://github.com/${ticket.fullName}`, license: ticket.license },
    },
    user,
    studentName,
  );
}

/** An open-source ticket for a role, language and difficulty. */
export async function pickOpenSourceSession({ studentName, ...wanted }, user) {
  const seen = user ? new Set(sessionsCollection.filter((session) => session.ownerId === user.id).map((session) => session.simulationId)) : undefined;
  const ticket = await openSource.pickReady(wanted, seen);
  if (!ticket) {
    throw AppError.notFound('No open-source ticket is ready for this choice yet. Try another difficulty or language.', 'NO_TICKET_READY');
  }
  return openSourceSession(ticket.id, user, studentName);
}

function newSession({ roleId, simulationId, simulationName, issueId, ticket, source }, user, studentName) {
  return sessionsCollection.save({
    id: createId('ses'),
    ownerId: user?.id ?? null,
    account: user ? { provider: user.provider, login: user.login } : null,
    studentName: user?.name ?? studentName,
    roleId,
    simulationId,
    simulationName,
    issueId,
    ...(source && { source }),
    status: SESSION_STATUS.BRIEFING,
    ticket,
    managerMessages: [],
    teammateMessages: [],
    hintLevel: 0,
    testRuns: [],
    result: null,
    createdAt: new Date().toISOString(),
    lastActiveAt: new Date().toISOString(),
    activeMs: 0,
    startedAt: null,
    submittedAt: null,
  });
}

export function getSession(sessionId) {
  const session = sessionsCollection.get(sessionId);
  if (!session) {
    throw AppError.notFound('This session does not exist.', 'SESSION_NOT_FOUND');
  }
  return session;
}

export function saveSession(session) {
  return sessionsCollection.save({ ...session, ...activity(session) });
}

/**
 * Applies a change to the newest copy. Used after waiting for a reply or a test run, when the student
 * may have saved, or submitted, in the meantime.
 */
export function updateSession(sessionId, change) {
  const session = getSession(sessionId);
  change(session);
  return saveSession(session);
}

/** Notes that the student is working on this ticket now. */
export function touchSession(sessionId) {
  return saveSession(getSession(sessionId));
}

/** Time spent is the time between actions, without the breaks, so a ticket picked up days later is not "days" long. */
function activity(session, now = Date.now()) {
  const gap = now - new Date(session.lastActiveAt ?? session.startedAt ?? session.createdAt).getTime();
  return {
    lastActiveAt: new Date(now).toISOString(),
    activeMs: (session.activeMs ?? 0) + (gap <= BREAK_MS ? Math.max(0, gap) : 0),
  };
}

/** Tickets from before time was counted fall back to start-to-finish. */
export function minutesSpent(session) {
  const ms = session.activeMs ?? new Date(session.submittedAt ?? Date.now()) - new Date(session.startedAt);
  return Math.max(1, Math.round(ms / 60_000));
}

function ticketsSeenBy(userId) {
  return new Set(
    sessionsCollection
      .filter((session) => session.ownerId === userId)
      .map((session) => `${session.simulationId}:${session.issueId}`),
  );
}

export function assertStatus(session, expectedStatus) {
  if (session.status !== expectedStatus) {
    throw AppError.conflict(`This action is not available while the session is "${session.status}".`, 'INVALID_SESSION_STATE');
  }
}

export async function askManager(sessionId, message) {
  const session = getSession(sessionId);
  if (session.status === SESSION_STATUS.SUBMITTED) {
    throw AppError.conflict('This ticket is already submitted.', 'INVALID_SESSION_STATE');
  }

  const issue = issueCatalog.getIssue(session.simulationId, session.issueId);
  const reply = await manager.answerQuestion({
    ticket: session.ticket,
    context: issueCatalog.getContext(issue),
    roleId: session.roleId,
    history: session.managerMessages,
    message,
  });
  return updateSession(sessionId, (latest) => {
    latest.managerMessages.push(chatMessage('student', message), {
      ...chatMessage('manager', reply.text),
      generatedBy: reply.generatedBy,
    });
  });
}

export function startWork(sessionId) {
  const session = getSession(sessionId);
  assertStatus(session, SESSION_STATUS.BRIEFING);

  workspace.createWorkspace(session);
  session.status = SESSION_STATUS.IN_PROGRESS;
  session.startedAt = new Date().toISOString();
  return saveSession(session);
}

/** Back to the original code. Hints, chats and earlier test runs stay, so a reset cannot raise the score. */
export function resetWork(sessionId) {
  const session = getSession(sessionId);
  assertStatus(session, SESSION_STATUS.IN_PROGRESS);
  workspace.resetWorkspace(session);
  return saveSession(session);
}

export async function askTeammate(sessionId, { teammate: teammateId, message, filePath, requestHint }) {
  const session = getSession(sessionId);
  assertStatus(session, SESSION_STATUS.IN_PROGRESS);

  // Read first: a file that does not exist must not cost a hint.
  const fileContent = filePath ? workspace.readFile(session.id, filePath) : null;

  // Counted before the reply, so submitting while it is being written does not make the hint free.
  if (requestHint) {
    session.hintLevel = Math.min(session.hintLevel + 1, issueCatalog.MAX_HINT_LEVEL);
    saveSession(session);
  }

  const issue = issueCatalog.getIssue(session.simulationId, session.issueId);
  const studentMessage = message || 'Can I get a hint?';

  // Each teammate keeps their own thread. Messages from before teammates had names belong to Alex.
  const history = session.teammateMessages.filter((entry) => (entry.teammate ?? 'alex') === teammateId);

  const reply = await teammate.reply({
    teammateId,
    roleId: session.roleId,
    ticket: session.ticket,
    context: issueCatalog.getContext(issue),
    guide: issueCatalog.getGuide(issue, teammateId),
    history,
    message: studentMessage,
    hintLevel: session.hintLevel,
    hint: issueCatalog.getHint(issue, session.hintLevel),
    filePath,
    fileContent,
  });

  return updateSession(sessionId, (latest) => {
    latest.teammateMessages.push(
      { ...chatMessage('student', studentMessage), teammate: teammateId },
      {
        ...chatMessage('teammate', reply.text),
        teammate: teammateId,
        hintLevel: session.hintLevel,
        generatedBy: reply.generatedBy,
      },
    );
  });
}

/** The session as the client may see it. */
export function toPublicSession(session) {
  const { issueId, ownerId = null, reviews = [], ...visible } = session;
  return {
    ...visible,
    owned: ownerId !== null,
    workspace: workspace.getWorkspaceSummary(session),
    reviews: reviews.map(toPublicReview),
    maxHintLevel: issueCatalog.MAX_HINT_LEVEL,
    suggestions: suggestedQuestions(),
  };
}

/** A review attempt as the client may see it (the diff fingerprint stays on the server). */
export function toPublicReview(attempt) {
  const { diffHash, ...visible } = attempt;
  return visible;
}

function chatMessage(author, text) {
  return { author, text, sentAt: new Date().toISOString() };
}
