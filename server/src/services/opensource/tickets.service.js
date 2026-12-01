/** Open-source tickets: real past fixes that were proven in the sandbox and can be solved in the workspace. */

import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../../config/env.js';
import { AppError } from '../../lib/AppError.js';
import { logger } from '../../lib/logger.js';
import { loading } from '../../middleware/storage.js';
import { sessionsCollection, ticketsCollection } from '../../store/index.js';
import { primaryProvider } from '../ai/llm.js';
import * as github from '../discovery/githubClient.js';
import { PackageError } from '../sandbox/packages.js';
import { ensureSource } from '../sandbox/source.js';
import { checkChange, splitChange } from './check.js';
import { writeTicketText } from './ticketText.js';

const PREFIX = 'oss_';
const SHA = /^[0-9a-f]{40}$/;

export const isOpenSource = (simulationId) => String(simulationId).startsWith(PREFIX);

/** The number of the fix would lead straight to the answer, so the id has nothing to do with it. */
const newTicketId = () => PREFIX + randomBytes(8).toString('hex');

/**
 * Checks one merged change. @returns {Promise<{ ticket: object } | { reason: string }>}
 * Only GitHub limits are thrown; anything else is a reason not to use this change.
 */
export async function prepareTicket({ repository, key, pull, files, level }) {
  const split = splitChange(files);
  if (!split) return { reason: 'files_moved' };
  if (!SHA.test(pull.merge_commit_sha ?? '')) return { reason: 'no_commit' };
  const baseSha = await github.getParent(repository.fullName, pull.merge_commit_sha);
  if (!baseSha) return { reason: 'no_commit' };
  try {
    const [baseDirectory, fixDirectory] = [
      await ensureSource(config.paths.sources, repository.fullName, baseSha),
      await ensureSource(config.paths.sources, repository.fullName, pull.merge_commit_sha),
    ];
    const checked = await checkChange({ baseDirectory, fixDirectory, cacheDirectory: config.paths.packages, ...split });
    if (checked.reason) return checked;

    const relevantFiles = split.solutionPaths.filter((name) => fs.existsSync(path.join(baseDirectory, name)));
    const text = await writeTicketText({ fullName: repository.fullName, pull, files, ...split, acceptance: checked.acceptance });
    const id = newTicketId();
    return {
      ticket: ticketsCollection.save({
        id,
        key,
        roleId: key.split(':')[0],
        repositoryId: repository.id,
        fullName: repository.fullName,
        license: repository.license,
        level,
        relevantFiles,
        text,
        // Everything below stays on the server.
        pull: pull.number,
        baseSha,
        fixSha: pull.merge_commit_sha,
        ...split,
        ...checked,
        checkedAt: new Date().toISOString(),
      }),
    };
  } catch (error) {
    if (error instanceof github.GitHubError && ['RATE_LIMITED', 'TOKEN_REFUSED'].includes(error.code)) throw error;
    if (!(error instanceof PackageError) && !(error instanceof github.GitHubError)) logger.warn('A change could not be checked', { repository: repository.fullName, reason: error.name });
    return { reason: 'could_not_run' };
  }
}

/** A ticket written while no AI was available is written again once there is one. */
export async function improveText(ticket) {
  if (ticket.text.generatedBy !== 'template' || primaryProvider() === 'fallback') return ticket;
  try {
    const [pull, files] = await Promise.all([
      github.getPullRequest(ticket.fullName, ticket.pull),
      github.listPullRequestFiles(ticket.fullName, ticket.pull),
    ]);
    if (!pull || !files) return ticket;
    const text = await writeTicketText({ ...ticket, pull, files });
    return text.generatedBy === 'template' ? ticket : ticketsCollection.save({ ...ticket, text });
  } catch {
    return ticket;
  }
}

/** Whether this fix is a ticket already. */
export const isTicket = (fullName, number) =>
  ticketsCollection.filter((ticket) => ticket.fullName === fullName && ticket.pull === number).length > 0;

export async function loadTicketsFor(key) {
  await loading(() => ticketsCollection.loadWhere('key', key));
  return ticketsCollection.filter((ticket) => ticket.key === key && !ticket.retired);
}

/** Call before anything that reads the ticket or its project. */
export async function loadTicket(id) {
  await loading(() => ticketsCollection.loadOnce(id));
  return getTicket(id);
}

export function getTicket(id) {
  const ticket = ticketsCollection.get(id);
  if (!ticket) throw AppError.notFound('This open-source ticket is no longer available.', 'TICKET_NOT_FOUND');
  return ticket;
}

/** Makes sure the original project is on this server. It is fetched again after a restart. */
export async function ensureOriginal(id) {
  const ticket = await loadTicket(id);
  try {
    return await ensureSource(config.paths.sources, ticket.fullName, ticket.baseSha);
  } catch {
    throw new AppError(502, 'PROJECT_UNAVAILABLE', 'The project could not be fetched from GitHub. Try again in a minute.');
  }
}

export const originalDirectory = (id) => path.join(config.paths.sources, getTicket(id).baseSha);

/** The ticket in the shape of a catalogue issue. */
export function getIssue(id) {
  const { text, level, relevantFiles } = getTicket(id);
  return {
    id: issueId(id),
    difficulty: level,
    area: text.area,
    title: text.title,
    symptoms: text.summary,
    relevantFiles,
    acceptanceCriteria: text.acceptanceCriteria,
    hints: text.hints,
    context: {
      affected: text.businessImpact,
      priority: text.businessImpact,
      outOfScope: text.outOfScope,
      reproduce: text.reproduce,
    },
  };
}

export const issueId = (id) => `OSS-${id.slice(PREFIX.length, PREFIX.length + 4).toUpperCase()}`;

/** What a student is assigned. */
export function toSessionTicket(ticket) {
  const { text } = ticket;
  return {
    title: text.title,
    summary: text.summary,
    businessImpact: text.businessImpact,
    issueId: issueId(ticket.id),
    area: text.area,
    difficulty: ticket.level,
    acceptanceCriteria: text.acceptanceCriteria,
    relevantFiles: ticket.relevantFiles,
    generatedBy: text.generatedBy,
  };
}

/** As listed on the Open source page. */
export const toPublicTicket = (ticket, unfinished) => ({
  id: ticket.id,
  issueId: issueId(ticket.id),
  title: ticket.text.title,
  area: ticket.text.area,
  level: ticket.level,
  files: ticket.relevantFiles.length,
  checks: ticket.acceptance.length,
  projectTests: ticket.project.length,
  // The student's own work on it, if they have begun.
  session: unfinished ? { id: unfinished.id, status: unfinished.status } : null,
});

/** How many tickets are ready, per role, language and level. */
export async function countReady() {
  await loading(() => ticketsCollection.loadAll());
  const counts = {};
  for (const ticket of ticketsCollection.filter((entry) => !entry.retired)) {
    const [roleId, language] = ticket.key.split(':');
    const languages = (counts[roleId] ??= {});
    const levels = (languages[language] ??= { easy: 0, medium: 0, hard: 0 });
    levels[ticket.level] += 1;
  }
  return counts;
}

/** A ready ticket at this level, preferably one the student has not had. Null when there is none. */
export async function pickReady({ roleId, language, difficulty }, seen = new Set()) {
  const ready = (await loadTicketsFor(`${roleId}:${language}`)).filter((ticket) => ticket.level === difficulty);
  const fresh = ready.filter((ticket) => !seen.has(ticket.id));
  const pool = fresh.length > 0 ? fresh : ready;
  return pool[Math.floor(Math.random() * pool.length)] ?? null;
}

/** The student's newest session on a ticket. */
export const sessionOn = (id, userId) =>
  sessionsCollection
    .filter((session) => session.ownerId === userId && session.simulationId === id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
