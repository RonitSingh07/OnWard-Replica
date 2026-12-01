/** "My tasks": every ticket of one account, so a student can pick up where they left off. */

import { sessionsCollection, workspacesCollection } from '../store/index.js';
import { loading } from '../middleware/storage.js';
import { loadTickets } from './auth/account.service.js';
import { SESSION_STATUS, minutesSpent } from './session.service.js';

/** The account's tickets, the most recently worked on first. */
export async function listTasks(userId) {
  await loadTickets(userId);
  await loading(() => workspacesCollection.loadWhere('ownerId', userId));

  return sessionsCollection
    .filter((session) => session.ownerId === userId)
    .map(toTask)
    .sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt));
}

function toTask(session) {
  const saved = workspacesCollection.get(session.id);
  const lastRun = session.testRuns.at(-1) ?? null;
  return {
    id: session.id,
    status: session.status,
    issueId: session.ticket.issueId,
    title: session.ticket.title,
    area: session.ticket.area,
    difficulty: session.ticket.difficulty,
    roleId: session.roleId,
    simulationName: session.simulationName,
    createdAt: session.createdAt,
    lastActiveAt: session.lastActiveAt ?? session.submittedAt ?? session.startedAt ?? session.createdAt,
    submittedAt: session.submittedAt,
    version: saved?.version ?? null,
    changedFiles: saved?.files.length ?? 0,
    hintsUsed: session.hintLevel,
    lastRun: lastRun && { passed: lastRun.passedCount, total: lastRun.totalCount },
    minutes: session.status === SESSION_STATUS.BRIEFING ? 0 : minutesSpent(session),
    score: session.result?.score.total ?? null,
    resolved: session.result?.testResult.allPassed ?? null,
    recordId: session.result?.recordId ?? null,
  };
}
