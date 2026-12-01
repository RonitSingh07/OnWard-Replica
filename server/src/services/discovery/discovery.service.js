/**
 * Finds public repositories for a role and language, in the background:
 *
 *   search GitHub ─▶ metadata and theme ─▶ package.json ─▶ files and licence ─▶ merged pull requests ─▶ sandbox ─▶ kept
 *
 * A repository is kept when at least one past fix was proven in the sandbox (see opensource/check.js); each of
 * those is a ticket. The pull request behind it is the answer, so it never leaves the server.
 */

import { config } from '../../config/env.js';
import { AppError } from '../../lib/AppError.js';
import { logger } from '../../lib/logger.js';
import { loading } from '../../middleware/storage.js';
import { loadTickets } from '../auth/account.service.js';
import { discoveryCollection, repositoriesCollection } from '../../store/index.js';
import { splitChange } from '../opensource/check.js';
import { isTicket, loadTicketsFor, prepareTicket, sessionOn, toPublicTicket } from '../opensource/tickets.service.js';
import { changeDifficulty, measureChange, repositoryDifficulty, repositoryFacts, shownLevel } from './classify.js';
import * as github from './githubClient.js';
import { buildQueries, nextQueries } from './queries.js';
import { licenseTextMatches, screenMetadata, screenPackage, screenPullRequests, screenTree } from './screening.js';

const DAY = 86_400_000;
const RECHECK_MS = 7 * DAY;
const COOLDOWN_MS = 10 * 60_000;
const STALLED_MS = 9 * 60_000;
// Checking runs code, so a search stops taking on more work after this long.
const ENOUGH_TICKETS = 2;
/** What one search on the server may do. A search on a larger machine is given more, see pool.service.js. */
export const SEARCH_LIMITS = Object.freeze({ budgetMs: 5 * 60_000, queries: 3, inspected: 30, deep: 10, kept: 3, tickets: 5 });
/** Tickets kept ready per role and language. */
export const POOL_SIZE = 15;
const NEEDS_MORE =
  /\b(vi|jest)\.(mock|doMock|unstable_mockModule|useFakeTimers)\(|@testing-library|@vue\/test-utils|enzyme|react-dom|jsdom|happy-dom|supertest|playwright|puppeteer|cypress|child_process|\b(createServer|listen)\(|\bfs(\/promises)?['"]|fastify|toMatch(Inline)?Snapshot|proxyquire|sinon|\bnock\b|\bt\.(same|match)\(|from ['"](ava|tap|tape|uvu)/;
// Reading one file is cheap; reading the tree and the history is not.
const MAX_DEEP_WITHOUT_TOKEN = 2;
const READ_TOGETHER = 6;
const MAX_CHANGES_READ = 10;
const ENOUGH_CHANGES = 4;

const keyOf = ({ roleId, language }) => `${roleId}:${language}`;
const runId = (key) => `run:${key}`;
const QUERIES_ID = 'queries';

/** Without a token GitHub allows 60 requests an hour: enough to try it locally, not for a class. */
export const isConfigured = () => config.discovery.githubToken.length > 0 || config.nodeEnv !== 'production';

// One search at a time on this server; the others wait in line.
let line = Promise.resolve();

export async function getDiscovery(request, user = null) {
  const key = keyOf(request);
  await loading(() => Promise.all([discoveryCollection.load(runId(key)), repositoriesCollection.loadWhere('key', key)]));
  const tickets = await loadTicketsFor(key);
  if (user) await loadTickets(user.id);
  const ticketsOf = (repo) =>
    tickets.filter((ticket) => ticket.repositoryId === repo.id).map((ticket) => toPublicTicket(ticket, user && sessionOn(ticket.id, user.id)));
  const run = discoveryCollection.get(runId(key));
  return {
    configured: isConfigured(),
    run: run && toPublicRun(run),
    repositories: repositoriesCollection
      .filter((repo) => repo.key === key && repo.state === 'ready')
      .sort((a, b) => b.checkedAt.localeCompare(a.checkedAt))
      .map((repo) => toPublicRepository(repo, ticketsOf(repo)))
      .filter((repo) => repo.tickets.length > 0),
  };
}

/** Starts a search, unless one is running or has just finished for the same role and language. */
export async function startDiscovery(request) {
  if (!isConfigured()) {
    throw AppError.conflict('Open-source search is not set up on this server yet.', 'DISCOVERY_NOT_CONFIGURED');
  }
  const key = keyOf(request);
  await loading(() => Promise.all([discoveryCollection.load(runId(key)), discoveryCollection.load(QUERIES_ID), repositoriesCollection.loadWhere('key', key)]));
  const previous = discoveryCollection.get(runId(key));
  if (previous && isActive(previous)) return;
  const sinceLast = previous?.finishedAt ? Date.now() - new Date(previous.finishedAt) : Infinity;
  if (previous?.status === 'done' && sinceLast < COOLDOWN_MS) {
    const minutes = Math.ceil((COOLDOWN_MS - sinceLast) / 60_000);
    throw AppError.conflict(`This search just ran. It can run again in ${minutes} min.`, 'SEARCHED_RECENTLY');
  }
  if ((await loadTicketsFor(key)).length >= POOL_SIZE) {
    throw AppError.conflict(`${POOL_SIZE} tickets are ready for this role and language, which is the most OnWard keeps.`, 'POOL_FULL');
  }
  enqueue(request, SEARCH_LIMITS);
}

/** Searches now, or once the search that is going on ends. @returns the finished run */
export async function searchForPool(request, limits) {
  const key = keyOf(request);
  await loading(() => Promise.all([discoveryCollection.load(runId(key)), discoveryCollection.load(QUERIES_ID), repositoriesCollection.loadWhere('key', key)]));
  const { run, done } = enqueue(request, limits);
  await done;
  return run;
}

function enqueue(request, limits) {
  const key = keyOf(request);
  const now = new Date().toISOString();
  const run = discoveryCollection.save({
    id: runId(key),
    status: 'queued',
    stage: 'search',
    startedAt: now,
    updatedAt: now,
    finishedAt: null,
    error: null,
    counts: { matching: 0, read: 0, suitable: 0, inspected: 0, checked: 0, kept: 0 },
    rejections: {},
  });
  line = line.then(() => search(request, key, run, limits)).catch(() => {});
  return { run, done: line };
}

async function search(request, key, run, limits) {
  const update = (changes) => {
    Object.assign(run, changes, { updatedAt: new Date().toISOString() });
    discoveryCollection.save(run);
  };
  const reject = (reason) => {
    run.rejections[reason] = (run.rejections[reason] ?? 0) + 1;
  };

  try {
    update({ status: 'running', stage: 'search' });
    const ready = (await loadTicketsFor(key)).length;
    run.room = Math.min(limits.tickets, POOL_SIZE - ready);
    await recheck(key);
    const found = await findCandidates(request, run, limits.queries);
    const suitable = [];
    for (const repo of found) {
      const reason = screenMetadata(repo, request);
      if (reason) reject(reason);
      else suitable.push(repo);
    }
    run.counts.read = found.length;
    run.counts.suitable = suitable.length;
    update({ stage: 'inspect' });

    const maxDeep = config.discovery.githubToken ? limits.deep : MAX_DEEP_WITHOUT_TOKEN;
    // Repositories found before there was a sandbox are checked first.
    const waiting = [...(await findUnchecked(key)), ...shuffle(suitable)];
    const stopAt = Date.now() + limits.budgetMs;
    let deep = 0;
    const enough = () =>
      Date.now() > stopAt || run.counts.inspected >= limits.inspected || deep >= maxDeep || run.counts.kept >= limits.kept || run.room <= 0;
    const refuse = (repo, reason) => {
      reject(reason);
      repositoriesCollection.save({ id: String(repo.id), fullName: repo.full_name, checkedAt: new Date().toISOString(), state: 'rejected', reason });
    };

    while (waiting.length > 0 && !enough()) {
      const batch = [];
      for (const repo of waiting.splice(0, READ_TOGETHER)) if (!(await checkedLately(repo))) batch.push(repo);
      const early = await Promise.all(batch.map((repo) => readable(() => screenEarly(repo, request))));

      for (const [index, repo] of batch.entries()) {
        if (enough()) break;
        run.counts.inspected += 1;
        if (early[index].reason) {
          refuse(repo, early[index].reason);
          continue;
        }
        deep += 1;
        update({});
        let result = await readable(() => inspect(repo, request));
        if (!result.reason) result = await readable(() => proveChanges(repo, key, result, update, run));
        // A student needed the sandbox: stop, and look at this repository again next time.
        if (result.reason === 'interrupted') {
          run.room = 0;
          break;
        }
        if (result.reason) {
          refuse(repo, result.reason);
        } else {
          run.counts.kept += 1;
          repositoriesCollection.save({
            id: String(repo.id),
            fullName: repo.full_name,
            checkedAt: new Date().toISOString(),
            key,
            state: 'ready',
            ...result.repository,
          });
        }
      }
      update({ stage: 'inspect' });
    }
    update({ status: 'done', stage: 'done', finishedAt: new Date().toISOString() });
  } catch (error) {
    const code = error instanceof github.GitHubError ? error.code : 'FAILED';
    logger.error('Open-source search stopped', { key, code, reason: error.name });
    const retryAt = error.retryAfterSeconds ? new Date(Date.now() + error.retryAfterSeconds * 1000).toISOString() : null;
    update({ status: 'failed', finishedAt: new Date().toISOString(), error: { code, retryAt } });
  }
}

/** Runs the queries that have waited longest and merges what they return, without repeats. */
async function findCandidates(request, run, count) {
  const lastRun = discoveryCollection.get(QUERIES_ID)?.lastRun ?? {};
  const found = new Map();
  for (const query of nextQueries(buildQueries(request), lastRun, count)) {
    let page = await github.searchRepositories(query.q, 1);
    run.counts.matching += page?.total_count ?? 0;
    const pages = Math.min(5, Math.floor((page?.total_count ?? 0) / 100));
    // GitHub has no random order, so a random page keeps later searches from returning the same ones.
    const pick = 1 + Math.floor(Math.random() * Math.max(1, pages));
    if (pick > 1) page = (await github.searchRepositories(query.q, pick)) ?? page;
    for (const repo of page?.items ?? []) found.set(repo.id, repo);
    // An incomplete answer is not counted as done, so the query soon gets another turn.
    if (page && !page.incomplete_results) {
      const latest = discoveryCollection.get(QUERIES_ID)?.lastRun ?? {};
      discoveryCollection.save({ id: QUERIES_ID, lastRun: { ...latest, [query.key]: new Date().toISOString() } });
    }
  }
  return [...found.values()];
}

async function checkedLately(repo) {
  const id = String(repo.id);
  await repositoriesCollection.load(id);
  const known = repositoriesCollection.get(id);
  return Boolean(known) && known.state !== 'awaiting_sandbox' && Date.now() - new Date(known.checkedAt) < RECHECK_MS;
}

/** One repository that cannot be read is left out; only a limit or a refused token ends the search. */
async function readable(read) {
  try {
    return await read();
  } catch (error) {
    if (error instanceof github.GitHubError && !['RATE_LIMITED', 'TOKEN_REFUSED'].includes(error.code)) return { reason: 'could_not_read' };
    throw error;
  }
}

/** Reading plain files does not count against GitHub's request limit, so the commonest reasons come first. */
const screenEarly = async (repo, request) =>
  screenPackage(await github.readText(repo.full_name, 'HEAD', 'package.json'), request.roleId, repo);

/** Steps 3 to 6 for one repository, all of it at one pinned commit. */
async function inspect(repo, request) {
  const commit = await github.getHeadCommit(repo.full_name, repo.default_branch);
  if (!commit) return { reason: 'tree_incomplete' };

  const pkg = screenPackage(await github.readText(repo.full_name, commit, 'package.json'), request.roleId, repo);
  if (pkg.reason) return pkg;
  const tree = screenTree(await github.getTree(repo.full_name, commit), pkg.package);
  if (tree.reason) return tree;
  const licenseId = repo.license.spdx_id;
  if (!licenseTextMatches(licenseId, await github.readText(repo.full_name, commit, tree.licensePath))) return { reason: 'licence_text_differs' };

  const merged = screenPullRequests(await github.listClosedPullRequests(repo.full_name));
  if (merged.reason) return merged;

  const facts = repositoryFacts(tree.files, pkg.package);
  const level = repositoryDifficulty(facts);
  const candidates = [];
  for (const pull of merged.pulls.slice(0, MAX_CHANGES_READ)) {
    if (candidates.length >= ENOUGH_CHANGES) break;
    const files = await github.listPullRequestFiles(repo.full_name, pull.number);
    const size = measureChange(files, request.roleId);
    if (!size) continue;
    candidates.push({ pull, files, size, level: shownLevel(changeDifficulty(size), level) });
  }
  if (candidates.length === 0) return { reason: 'no_change_with_tests' };

  return {
    candidates,
    repository: {
      description: plainText(repo.description, 220),
      language: repo.language,
      stars: repo.stargazers_count,
      license: licenseId,
      pushedAt: repo.pushed_at,
      commit,
      facts,
      level,
    },
  };
}

/** Runs the candidate changes in the sandbox until there are enough tickets. */
async function proveChanges(repo, key, { candidates, repository }, update, run) {
  let ready = 0;
  for (const { pull, files, level } of candidates) {
    if (ready >= ENOUGH_TICKETS || run.room <= 0) break;
    if (isTicket(repo.full_name, pull.number)) continue;
    if (!(await suitsSandbox(repo.full_name, pull, files))) continue;
    run.counts.checked += 1;
    update({ stage: 'sandbox' });
    const { ticket, reason } = await prepareTicket({
      repository: { id: String(repo.id), fullName: repo.full_name, license: repository.license },
      key,
      pull,
      files,
      level,
    });
    if (ticket) {
      ready += 1;
      run.room -= 1;
    }
    if (reason === 'interrupted' && ready === 0) return { reason };
    if (reason === 'interrupted') {
      run.room = 0;
      break;
    }
  }
  return ready > 0 ? { repository } : { reason: 'no_fix_proven' };
}

/** Reads the tests first: ones that need a browser, a server or replaced modules cannot run, so they are not downloaded. */
async function suitsSandbox(fullName, pull, files) {
  for (const path of splitChange(files)?.testPaths ?? []) {
    const text = await github.readText(fullName, pull.merge_commit_sha, path);
    if (text === null || NEEDS_MORE.test(text)) return false;
  }
  return splitChange(files) !== null;
}

async function findUnchecked(key) {
  const old = repositoriesCollection.filter((repo) => repo.key === key && repo.state === 'awaiting_sandbox').slice(0, 6);
  const found = [];
  for (const repo of old) {
    const latest = await github.getRepository(repo.id);
    if (latest && !latest.archived && latest.license?.spdx_id === repo.license) found.push(latest);
  }
  return found;
}

/** A repository that was archived, removed or relicensed is retired from the list. */
async function recheck(key) {
  const old = repositoriesCollection
    .filter((repo) => repo.key === key && repo.state === 'ready' && Date.now() - new Date(repo.checkedAt) > RECHECK_MS)
    .slice(0, 5);
  for (const repo of old) {
    const latest = await github.getRepository(repo.id);
    const retired = !latest || latest.private || latest.archived || latest.license?.spdx_id !== repo.license;
    repositoriesCollection.save({ ...repo, checkedAt: new Date().toISOString(), ...(retired && { state: 'retired' }) });
  }
}

const isActive = (run) =>
  ['queued', 'running'].includes(run.status) && Date.now() - new Date(run.updatedAt) < (run.status === 'queued' ? 10 * 60_000 : STALLED_MS);

function toPublicRun(run) {
  const { id, updatedAt, room, ...visible } = run;
  // A restart cuts a search off; show that rather than an endless spinner.
  const cutOff = ['queued', 'running'].includes(run.status) && !isActive(run);
  return { ...visible, ...(cutOff && { status: 'failed', error: { code: 'INTERRUPTED', retryAt: null } }) };
}

function toPublicRepository(repo, tickets) {
  return {
    id: repo.id,
    fullName: repo.fullName,
    url: `https://github.com/${repo.fullName}`,
    description: repo.description,
    language: repo.language,
    stars: repo.stars,
    license: repo.license,
    commit: repo.commit,
    pushedAt: repo.pushedAt,
    checkedAt: repo.checkedAt,
    facts: repo.facts,
    level: repo.level,
    state: repo.state,
    tickets,
  };
}

/** Text written by strangers: control and direction characters are removed. */
function plainText(value, length) {
  return (value ?? '').replaceAll(/[\p{Cc}\p{Cf}]/gu, ' ').replaceAll(/\s+/g, ' ').trim().slice(0, length);
}

function shuffle(items) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}
