/**
 * Keeps open-source tickets ready, so nobody waits for a search:
 *
 *   every few hours ─▶ tidy up ─▶ room in the database? ─▶ search where the fewest are ready
 *
 * Nothing here grows without end: there is a most for tickets per role and language, for what one refill may add,
 * for remembered repositories, and for the database as a whole.
 */

import { config } from '../../config/env.js';
import { logger } from '../../lib/logger.js';
import { databaseMegabytes, isConnected, usesDatabase } from '../../store/database.js';
import { discoveryCollection, flushWrites, repositoriesCollection, sessionsCollection, ticketsCollection } from '../../store/index.js';
import { sinceLastStudentRun } from '../sandbox/index.js';
import { POOL_SIZE, SEARCH_LIMITS, isConfigured, searchForPool } from './discovery.service.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const STATE_ID = 'pool';
const REQUESTS = ['backend-developer', 'frontend-developer'].flatMap((roleId) => ['javascript', 'typescript'].map((language) => ({ roleId, language })));
const keyOf = ({ roleId, language }) => `${roleId}:${language}`;

export const POOL_LIMITS = Object.freeze({
  // Of the 512 MB of a free cluster. The rest is for the work of students.
  databaseMegabytes: 300,
  repositories: 1500,
  forgetRejectedAfter: 30 * DAY,
  // A full pool still changes: its oldest tickets make room.
  replaceAfter: 14 * DAY,
  replaceAtOnce: 2,
});
/** A search that found nothing lately waits behind the others. */
const RETRY_PENALTY = 5;
const CHECK_EVERY = 10 * 60_000;
const LEASE = HOUR;
const QUIET = 10 * 60_000;

/**
 * @param searches how many searches this refill may run
 * @returns {Promise<{ added: number, searched: string[], stopped: string | null }>}
 */
export async function refillPool({ searches = 1, limits = SEARCH_LIMITS, usedMegabytes = databaseUse } = {}) {
  const startedAt = new Date().toISOString();
  const tried = { ...readState().tried };
  discoveryCollection.save({ ...readState(), id: STATE_ID, startedAt, running: true });
  const searched = [];
  let added = 0;
  let stopped = null;
  try {
    await Promise.all([ticketsCollection.loadAll(), repositoriesCollection.loadAll()]);
    await tidy();
    while (searched.length < searches) {
      if ((await usedMegabytes()) > POOL_LIMITS.databaseMegabytes) {
        stopped = 'database_full';
        break;
      }
      const next = pickNext(tried, searched);
      if (!next) {
        stopped = 'pool_full';
        break;
      }
      const key = keyOf(next);
      const before = countReady(key);
      const run = await searchForPool(next, limits);
      searched.push(key);
      tried[key] = new Date().toISOString();
      added += Math.max(0, countReady(key) - before);
      if (run.status === 'failed') {
        stopped = run.error?.code ?? 'failed';
        break;
      }
    }
    if (stopped === 'pool_full') await replaceOldest();
  } finally {
    discoveryCollection.save({ id: STATE_ID, startedAt, running: false, finishedAt: new Date().toISOString(), tried, searched, added, stopped });
    await flushWrites(20_000);
  }
  logger.info('Open-source pool refilled', { added, searched, stopped });
  return { added, searched, stopped };
}

const readState = () => discoveryCollection.get(STATE_ID) ?? {};
const ready = () => ticketsCollection.filter((ticket) => !ticket.retired);
const countReady = (key) => ready().filter((ticket) => ticket.key === key).length;

/** The search with the fewest tickets that still has room. Null when every pool is full. */
function pickNext(tried, searched) {
  const rank = (request) => {
    const key = keyOf(request);
    const lately = tried[key] && Date.now() - new Date(tried[key]) < DAY;
    return countReady(key) + (lately ? RETRY_PENALTY : 0);
  };
  return REQUESTS.filter((request) => !searched.includes(keyOf(request)) && countReady(keyOf(request)) < POOL_SIZE).sort(
    (a, b) => rank(a) - rank(b) || (tried[keyOf(a)] ?? '').localeCompare(tried[keyOf(b)] ?? ''),
  )[0] ?? null;
}

/** A retired ticket is no longer offered, but a student who started it can finish it. */
async function replaceOldest() {
  const old = ready()
    .filter((ticket) => Date.now() - new Date(ticket.checkedAt) > POOL_LIMITS.replaceAfter)
    .sort((a, b) => a.checkedAt.localeCompare(b.checkedAt))
    .slice(0, POOL_LIMITS.replaceAtOnce);
  for (const ticket of old) ticketsCollection.save({ ...ticket, retired: new Date().toISOString() });
}

/** Removes what is no longer needed: retired tickets nobody started, old rejections, and projects without tickets. */
async function tidy() {
  for (const ticket of ticketsCollection.filter((entry) => entry.retired && Date.now() - new Date(entry.retired) > HOUR)) {
    await sessionsCollection.loadWhere('simulationId', ticket.id);
    if (sessionsCollection.filter((session) => session.simulationId === ticket.id).length === 0) ticketsCollection.delete(ticket.id);
  }

  const used = new Set(ticketsCollection.filter(() => true).map((ticket) => ticket.repositoryId));
  const known = repositoriesCollection.filter(() => true);
  const isOld = (repo) => Date.now() - new Date(repo.checkedAt) > POOL_LIMITS.forgetRejectedAfter;
  const unneeded = known.filter((repo) => !used.has(repo.id) && isOld(repo));
  const rest = known.filter((repo) => !used.has(repo.id) && !isOld(repo)).sort((a, b) => a.checkedAt.localeCompare(b.checkedAt));
  const over = rest.slice(0, Math.max(0, known.length - unneeded.length - POOL_LIMITS.repositories));
  for (const repo of [...unneeded, ...over]) repositoriesCollection.delete(repo.id);
}

const databaseUse = async () => (usesDatabase() ? databaseMegabytes() : 0);

/** Whether it is time for a refill. The time of the last one is in the database, so restarts and sleep do not matter. */
export async function isDue(hours = config.discovery.poolHours, quietFor = sinceLastStudentRun()) {
  if (hours <= 0 || !isConfigured() || (usesDatabase() && !isConnected())) return false;
  if (quietFor < QUIET) return false;
  await discoveryCollection.load(STATE_ID);
  const state = readState();
  if (state.running && Date.now() - new Date(state.startedAt) < LEASE) return false;
  return !state.startedAt || Date.now() - new Date(state.startedAt) >= hours * HOUR;
}

export function startPoolSchedule() {
  // Only on a deployed server: while developing, a refill would use up the GitHub limit at every restart.
  if (config.nodeEnv !== 'production') return;
  const check = async () => {
    try {
      if (await isDue()) await refillPool();
    } catch (error) {
      logger.error('The open-source pool could not be refilled', { reason: error.name });
    }
  };
  setTimeout(check, 2 * 60_000).unref();
  setInterval(check, CHECK_EVERY).unref();
}
