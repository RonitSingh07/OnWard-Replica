/** Open-source discovery, with a stand-in for GitHub: what is kept, what is refused, and what stays private. */

import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'onward-discovery-test-'));
const TOKEN = 'github-discovery-test-token';
Object.assign(process.env, {
  NODE_ENV: 'test', DATA_DIRECTORY: dataDirectory, MONGODB_URI: '', OPENAI_API_KEY: '', GEMINI_API_KEY: '', GITHUB_DISCOVERY_TOKEN: TOKEN,
});

const { BASE_SHA, BROKEN, FIXED, FIX_SHA, archive } = await import('./support/sampleProject.js');
const { discoveryLimiter } = await import('../src/middleware/rateLimiters.js');
const { sessionsCollection, ticketsCollection, workspacesCollection } = await import('../src/store/index.js');
const { createApp } = await import('../src/app.js');
const { discoveryCollection, loginsCollection, repositoriesCollection, usersCollection } = await import('../src/store/index.js');
const { buildQueries, nextQueries } = await import('../src/services/discovery/queries.js');
const { POOL_LIMITS, isDue, refillPool } = await import('../src/services/discovery/pool.service.js');
const { POOL_SIZE } = await import('../src/services/discovery/discovery.service.js');
const screening = await import('../src/services/discovery/screening.js');
const classify = await import('../src/services/discovery/classify.js');

const COMMIT = 'a'.repeat(40);
const MIT = 'MIT License\n\nPermission is hereby granted, free of charge, to any person';
const recent = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
const realFetch = globalThis.fetch;
let server;
let baseUrl;
let calls;
let github;

const makeRepo = (id, changes = {}) => ({
  id, name: `service-${id}`, full_name: `acme/service-${id}`, description: 'A REST API server', topics: ['express'], language: 'JavaScript',
  stargazers_count: 120, license: { spdx_id: 'MIT' }, default_branch: 'main', pushed_at: recent(5), archived: false, fork: false, is_template: false, ...changes,
});
const makePull = (number, changes = {}) => ({
  number, title: `Fix order ${number}`, merged_at: recent(20), merge_commit_sha: 'b'.repeat(40), user: { type: 'User', login: 'dev' }, base: { sha: 'c'.repeat(40) }, ...changes,
});
const sourceFile = (name = 'src/routes/orders.js') => ({ filename: name, status: 'modified', additions: 4, deletions: 2, patch: '@@ -1,2 +1,4 @@\n+SECRET_FIX' });
const testFile = { filename: 'tests/orders.test.js', status: 'modified', additions: 9, deletions: 0, patch: '@@ -1 +1 @@' };
const tree = (extra = []) => ({
  truncated: false,
  tree: [...Array.from({ length: 10 }, (_, index) => `src/file${index}.js`), 'tests/orders.test.js', 'package-lock.json', 'package.json', 'LICENSE', ...extra].map((name) => ({ type: 'blob', path: name, size: 640 })),
});

before(async () => {
  server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  usersCollection.save({ id: 'usr_1', provider: 'github', name: 'Asha', login: 'asha' });
  loginsCollection.save({ id: createHash('sha256').update('token').digest('hex'), userId: 'usr_1', expiresAt: Date.now() + 1e7 });
  globalThis.fetch = async (url, options) => {
    const href = String(url);
    if (href.startsWith(baseUrl)) return realFetch(url, options);
    calls.push({ href, headers: options.headers });
    return github(new URL(href));
  };
});

beforeEach(() => {
  calls = [];
  discoveryLimiter.resetKey('user:usr_1');
  for (const entry of discoveryCollection.filter(() => true)) discoveryCollection.delete(entry.id);
  for (const entry of repositoriesCollection.filter(() => true)) repositoriesCollection.delete(entry.id);
  for (const collection of [ticketsCollection, sessionsCollection, workspacesCollection]) for (const entry of collection.filter(() => true)) collection.delete(entry.id);
});

after(() => {
  globalThis.fetch = realFetch;
  server.close();
  fs.rmSync(dataDirectory, { recursive: true, force: true });
});

const answer = (overrides = {}) => (url) => {
  const route = url.pathname;
  if (overrides[route]) return overrides[route](url);
  if (url.hostname === 'raw.githubusercontent.com') {
    if (route.endsWith('/package.json')) return new Response(JSON.stringify({ scripts: { test: 'node --test' }, dependencies: { express: '^5.0.0' } }));
    if (route.endsWith('.test.js')) return new Response("import { test } from 'node:test';");
    if (route.endsWith('/LICENSE')) return new Response(MIT);
  }
  if (route === '/search/repositories') return Response.json({ total_count: 2, incomplete_results: false, items: [makeRepo(1), makeRepo(2, { name: 'express-boilerplate' })] });
  if (url.hostname === 'codeload.github.com') return new Response(archive(route.split('/').at(-1)));
  if (route.endsWith(`/commits/${FIX_SHA}`)) return Response.json({ sha: FIX_SHA, parents: [{ sha: BASE_SHA }] });
  if (/\/commits\//.test(route)) return Response.json({ sha: COMMIT });
  if (/\/git\/trees\//.test(route)) return Response.json(tree());
  if (/\/pulls$/.test(route)) return Response.json([1, 2, 3, 4, 5, 6].map((number) => makePull(number)));
  if (/\/files$/.test(route)) return Response.json([sourceFile(), testFile]);
  throw new Error(`unexpected call to ${url.href}`);
};

const ask = { roleId: 'backend-developer', language: 'javascript' };
const read = async () => (await fetch(`${baseUrl}/discovery?${new URLSearchParams(ask)}`)).json();
const start = (cookie = 'onward_login=token') =>
  fetch(`${baseUrl}/discovery`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie && { cookie }) }, body: JSON.stringify(ask) });
async function finished() {
  for (let attempt = 0; attempt < 3000; attempt += 1) {
    const result = await read();
    if (!['queued', 'running'].includes(result.run.status)) return result;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('the search did not finish');
}

test('keeps a repository with fixes proven in the sandbox, and never shows where the fix is', async () => {
  github = answer();
  assert.equal((await start()).status, 202);
  const result = await finished();

  assert.equal(result.run.status, 'done');
  assert.deepEqual(result.run.counts, { matching: 6, read: 2, suitable: 1, inspected: 1, checked: 2, kept: 1 });
  assert.deepEqual(result.run.rejections, { tutorial_or_template: 1 });
  const [repo] = result.repositories;
  assert.equal(repo.state, 'ready');
  assert.equal(repo.commit, COMMIT);
  assert.equal(repo.license, 'MIT');
  assert.equal(repo.tickets.length, 2);
  assert.match(repo.tickets[0].id, /^oss_[0-9a-f]{16}$/);
  assert.deepEqual({ ...repo.tickets[0], id: 0, issueId: 0, title: 0 }, { id: 0, issueId: 0, title: 0, area: 'routes', level: 'easy', files: 1, checks: 1, projectTests: 1, session: null });
  const text = JSON.stringify(result);
  for (const hidden of ['SECRET_FIX', 'HIDDEN_TEST', 'baseSha', 'fixSha', 'mergedAt', FIX_SHA, BASE_SHA, TOKEN]) assert.ok(!text.includes(hidden), hidden);
});

test('a fix whose tests do not fail before it is not a ticket', async () => {
  github = answer({});
  const same = github;
  github = (url) => (url.hostname === 'codeload.github.com' ? new Response(archive(FIX_SHA)) : same(url));
  fs.rmSync(path.join(dataDirectory, 'sources'), { recursive: true, force: true });
  await start();
  const result = await finished();
  fs.rmSync(path.join(dataDirectory, 'sources'), { recursive: true, force: true });
  assert.equal(result.run.rejections.no_fix_proven, 1);
  assert.deepEqual(result.repositories, []);
});

test('a ticket is solved in the workspace, saved, and survives losing the disk', async () => {
  github = answer();
  await start();
  const [{ id: ticketId }] = (await finished()).repositories[0].tickets;
  const call = async (method, route, body, cookie = 'onward_login=token') => {
    const response = await fetch(`${baseUrl}${route}`, { method, headers: { ...(body && { 'Content-Type': 'application/json' }), ...(cookie && { cookie }) }, body: body && JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };

  assert.deepEqual((await call('GET', '/discovery/ready')).body.ready, { 'backend-developer': { javascript: { easy: 2, medium: 0, hard: 0 } } });
  const wanted = { roleId: 'backend-developer', language: 'javascript', difficulty: 'easy' };
  const guest = await call('POST', '/discovery/sessions', { ...wanted, studentName: 'Ravi' }, null);
  assert.deepEqual([guest.status, guest.body.session.studentName, guest.body.session.owned], [201, 'Ravi', false]);
  assert.equal((await call('POST', '/discovery/sessions', { ...wanted, difficulty: 'hard' }, null)).body.error.code, 'NO_TICKET_READY');
  assert.equal((await call('POST', '/discovery/sessions', { ...wanted, language: 'ruby' }, null)).status, 400);
  const chosen = [];
  for (let turn = 0; turn < 2; turn += 1) chosen.push((await call('POST', '/discovery/sessions', wanted)).body.session);
  assert.notEqual(chosen[0].simulationId, chosen[1].simulationId, 'a new one while there is one');
  assert.equal((await call('POST', '/discovery/tickets/oss_0000000000000000/sessions')).status, 404);
  assert.equal((await call('POST', '/discovery/tickets/nonsense/sessions')).status, 400);
  const { body: { session } } = await call('POST', `/discovery/tickets/${ticketId}/sessions`);
  assert.equal(session.source.license, 'MIT');
  assert.equal((await call('POST', `/discovery/tickets/${ticketId}/sessions`)).body.session.id, session.id, 'continues the same work');
  const at = `/sessions/${session.id}`;
  assert.equal((await call('GET', at, null, null)).status, 403);

  assert.equal((await call('POST', `${at}/workspace`)).status, 201);
  const { body: { files } } = await call('GET', `${at}/files`);
  assert.ok(files.includes('src/routes/orders.js') && files.includes('LICENSE'));
  assert.ok(!files.includes('.env') && !files.some((name) => name.startsWith('link')));
  assert.ok(!(await call('GET', `${at}/files/content?path=tests/orders.test.js`)).body.content.includes('HIDDEN_TEST'));

  const first = (await call('POST', `${at}/test-runs`)).body.testResult;
  assert.deepEqual([first.status, first.passedCount, first.totalCount, first.acceptancePassed], ['completed', 1, 2, 0]);
  await call('PUT', `${at}/files/content`, { path: 'src/routes/orders.js', content: `${BROKEN}}` });
  assert.equal((await call('POST', `${at}/test-runs`)).body.testResult.status, 'syntax_error');
  await call('PUT', `${at}/files/content`, { path: 'src/routes/orders.js', content: FIXED.replace(' // SECRET_FIX', '') });

  // A restart on a free host loses every file; the project is fetched again and the changes are put back.
  for (const name of ['sources', 'workspaces']) fs.rmSync(path.join(dataDirectory, name), { recursive: true, force: true });
  assert.ok((await call('GET', `${at}/files/content?path=src/routes/orders.js`)).body.content.includes('reduce'));
  assert.deepEqual((await call('GET', `${at}/changes`)).body.changedFiles, ['src/routes/orders.js']);
  assert.equal((await call('POST', `${at}/test-runs`)).body.testResult.allPassed, true);
  assert.equal((await call('POST', `${at}/teammate/messages`, { message: 'Where do I start?' })).status, 201);
  assert.equal((await call('GET', `${at}/solution`)).status, 404, 'there is no way to fetch the answer');

  const submitted = (await call('POST', `${at}/submission`)).body.session;
  assert.equal(submitted.result.testResult.allPassed, true);
  const task = (await call('GET', '/tasks')).body.tasks.find((entry) => entry.id === session.id);
  assert.deepEqual([task.simulationName, task.resolved], ['acme/service-1', true]);
});

test('the token goes to the GitHub API only, and nothing else is contacted', async () => {
  github = answer();
  await start();
  await finished();
  for (const call of calls) {
    const { hostname } = new URL(call.href);
    assert.ok(['api.github.com', 'raw.githubusercontent.com', 'codeload.github.com'].includes(hostname), hostname);
    assert.equal(call.headers.Authorization, hostname === 'api.github.com' ? `Bearer ${TOKEN}` : undefined);
  }
});

test('guests can look but not search, and a search cannot be repeated at once', async () => {
  github = answer();
  assert.equal((await start(null)).status, 401);
  assert.equal(calls.length, 0);
  await start();
  await finished();
  const again = await start();
  assert.equal(again.status, 409);
  assert.equal((await again.json()).error.code, 'SEARCHED_RECENTLY');
});

test('a rate limit ends the search with a time to try again, keeping what was found', async () => {
  const limited = () => new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.ceil(Date.now() / 1000) + 900) } });
  github = answer({ '/repos/acme/service-1/pulls': limited });
  await start();
  const result = await finished();
  assert.equal(result.run.status, 'failed');
  assert.equal(result.run.error.code, 'RATE_LIMITED');
  assert.ok(new Date(result.run.error.retryAt) > new Date());
  github = answer();
  await start();
  assert.equal((await finished()).run.counts.kept, 1, 'a failed search may run again straight away');
});

test('refuses a licence text that does not match its label, and changes without tests', async () => {
  github = answer({ [`/acme/service-1/${COMMIT}/LICENSE`]: () => new Response('All rights reserved') });
  await start();
  assert.equal((await finished()).run.rejections.licence_text_differs, 1);

  for (const entry of [...discoveryCollection.filter(() => true)]) discoveryCollection.delete(entry.id);
  for (const entry of [...repositoriesCollection.filter(() => true)]) repositoriesCollection.delete(entry.id);
  github = answer(Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`/repos/acme/service-1/pulls/${n}/files`, () => Response.json([sourceFile()])])));
  await start();
  const result = await finished();
  assert.equal(result.run.rejections.no_change_with_tests, 1);
  assert.deepEqual(result.repositories, []);
});

test('one repository that cannot be read does not end the search', async () => {
  github = answer({
    '/search/repositories': () => Response.json({ total_count: 2, incomplete_results: false, items: [makeRepo(1), makeRepo(3)] }),
    '/repos/acme/service-1/pulls': () => new Response(new ReadableStream({ start: (stream) => stream.error(new Error('cut off')) })),
  });
  await start();
  const result = await finished();
  assert.equal(result.run.status, 'done');
  assert.equal(result.run.rejections.could_not_read, 1);
  assert.equal(result.repositories.length, 1);
});

test('metadata rules', () => {
  const check = (changes) => screening.screenMetadata(makeRepo(1, changes), ask);
  assert.equal(check({}), null);
  assert.equal(check({ archived: true }), 'archived');
  assert.equal(check({ fork: true }), 'fork');
  assert.equal(check({ license: { spdx_id: 'NOASSERTION' } }), 'licence_not_allowed');
  assert.equal(check({ license: null }), 'licence_not_allowed');
  assert.equal(check({ topics: ['web-scraper'] }), 'unsuitable_theme');
  assert.equal(check({ description: 'An unofficial chat API' }), 'unsuitable_theme');
  assert.equal(check({ name: 'node-api-starter' }), 'tutorial_or_template');
  assert.equal(check({ pushed_at: recent(400) }), 'inactive');
});

test('package and tree rules', () => {
  const pkg = (value) => screening.screenPackage(JSON.stringify(value), 'backend-developer').reason;
  assert.equal(pkg({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }), 'no_test_script');
  assert.equal(pkg({ scripts: { test: 'jest' }, dependencies: { x: 'git+https://example.com/x.git' } }), 'dependency_outside_registry');
  assert.equal(pkg({ scripts: { test: 'jest' }, dependencies: { x: 'someone/x' } }), 'dependency_outside_registry');
  assert.equal(pkg({ scripts: { test: 'jest' }, dependencies: { react: '^19' } }), 'role_mismatch');
  assert.equal(pkg({ scripts: { test: 'jest' }, dependencies: { express: '^5', x: 'workspace:*' } }), undefined);
  const site = { name: 'x', topics: ['ssr', 'server'] };
  assert.equal(screening.screenPackage(JSON.stringify({ scripts: { test: 'mocha' } }), 'backend-developer', site).reason, 'role_mismatch');
  assert.equal(screening.screenPackage('not json', 'backend-developer').reason, 'no_package_json');
  assert.equal(screening.screenPackage('null', 'backend-developer').reason, 'no_package_json');

  const none = { dataServices: [] };
  assert.equal(screening.screenTree({ ...tree(), truncated: true }, none).reason, 'tree_incomplete');
  assert.equal(screening.screenTree({ tree: [...tree().tree, { type: 'commit', path: 'lib' }] }, none).reason, 'submodules');
  assert.equal(screening.screenTree({ tree: tree().tree.filter((entry) => entry.path !== 'package-lock.json') }, none).reason, 'no_lockfile');
  assert.equal(screening.screenTree(tree(['docker-compose.yml']), { dataServices: ['pg'] }).reason, 'needs_running_service');
});

test('difficulty follows the size of the change', () => {
  const measure = (files) => classify.measureChange(files, 'backend-developer');
  assert.equal(classify.changeDifficulty(measure([sourceFile(), testFile])), 'easy');
  const big = { ...sourceFile('src/services/pay.js'), additions: 90, patch: '@@ \n@@ \n@@ '.replaceAll('@@ ', '@@ -1 +1 @@') };
  assert.equal(classify.changeDifficulty(measure([big, sourceFile('src/routes/a.js'), testFile])), 'medium');
  assert.equal(
    classify.changeDifficulty({ files: 5, hunks: 9, lines: 120, layers: 3 }),
    'hard',
  );
  assert.equal(measure([sourceFile()]), null, 'needs tests');
  assert.equal(measure([testFile]), null, 'needs source');
  assert.equal(measure([{ ...sourceFile(), additions: 500 }, testFile]), null, 'too large');
  assert.equal(measure([sourceFile(), testFile, { filename: 'package.json' }]), null, 'changes dependencies');
  assert.equal(measure([sourceFile('src/components/Button.jsx'), testFile]), null, 'not backend work');
});

test('searches rotate over topics and name no repository', () => {
  const queries = buildQueries(ask);
  assert.ok(queries.every(({ q }) => q.includes('fork:false') && q.includes('license:mit') && !q.includes('repo:')));
  const first = nextQueries(queries, {}, 3);
  assert.equal(new Set(first.map((query) => query.topic)).size, 3);
  const lastRun = Object.fromEntries(first.map((query) => [query.key, new Date().toISOString()]));
  assert.ok(nextQueries(queries, lastRun, 3).every((query) => !lastRun[query.key]));
});

const pooled = (id, changes = {}) => ({
  id: `oss_${String(id).padStart(16, '0')}`, key: 'backend-developer:javascript', roleId: 'backend-developer', repositoryId: 'r1', fullName: 'acme/pooled', level: 'easy',
  text: { title: 'A ticket', area: 'Core' }, relevantFiles: ['src/a.js'], acceptance: [{}], project: [], pull: id, checkedAt: recent(1), ...changes,
});
const fill = (except = []) => {
  let id = 0;
  for (const key of ['backend-developer:javascript', 'backend-developer:typescript', 'frontend-developer:javascript', 'frontend-developer:typescript'].filter((name) => !except.includes(name))) {
    for (let count = 0; count < POOL_SIZE; count += 1) ticketsCollection.save(pooled((id += 1), { key }));
  }
};

test('a refill searches where the fewest tickets are, and does not add the same fix again', async () => {
  github = answer();
  fill(['backend-developer:javascript']);
  const first = await refillPool();
  assert.deepEqual(first, { added: 2, searched: ['backend-developer:javascript'], stopped: null });
  const fixes = () => ticketsCollection.filter((ticket) => ticket.fullName === 'acme/service-1').map((ticket) => ticket.pull).sort();
  const before = fixes();
  for (const repo of repositoriesCollection.filter(() => true)) repositoriesCollection.delete(repo.id);
  await refillPool();
  assert.equal(new Set(fixes()).size, fixes().length);
  assert.ok(before.every((pull) => fixes().includes(pull)));
});

test('the pool never holds more than its limit', async () => {
  github = answer();
  fill(['backend-developer:javascript']);
  for (let id = 900; id < 900 + POOL_SIZE - 1; id += 1) ticketsCollection.save(pooled(id));
  assert.equal((await refillPool()).added, 1);
  calls = [];
  assert.equal((await refillPool()).stopped, 'pool_full');
  assert.equal(calls.length, 0);
  assert.equal((await start()).status, 409);
});

test('a refill stops when the database is nearly full', async () => {
  github = answer();
  const result = await refillPool({ usedMegabytes: async () => POOL_LIMITS.databaseMegabytes + 1 });
  assert.deepEqual(result, { added: 0, searched: [], stopped: 'database_full' });
  assert.equal(calls.length, 0);
});

test('a full pool lets its oldest tickets go, but keeps one that a student has started', async () => {
  github = answer();
  fill();
  const [first, second] = ticketsCollection.filter(() => true);
  for (const ticket of [first, second]) ticketsCollection.save({ ...ticket, checkedAt: recent(20) });
  sessionsCollection.save({ id: 'ses_1', simulationId: first.id, createdAt: recent(1) });
  await refillPool();
  assert.ok(ticketsCollection.get(first.id).retired && ticketsCollection.get(second.id).retired);
  assert.ok(!(await read()).repositories.flatMap((repo) => repo.tickets).some((ticket) => ticket.id === first.id));
  for (const { id } of [first, second]) ticketsCollection.save({ ...ticketsCollection.get(id), retired: recent(1) });
  await refillPool({ usedMegabytes: async () => Infinity });
  assert.ok(ticketsCollection.get(first.id), 'the started one stays');
  assert.equal(ticketsCollection.get(second.id), null);
});

test('old and surplus repository records are forgotten, those with tickets are not', async () => {
  ticketsCollection.save(pooled(1));
  repositoriesCollection.save({ id: 'r1', checkedAt: recent(90), state: 'ready', key: 'backend-developer:javascript' });
  repositoriesCollection.save({ id: 'old', checkedAt: recent(40), state: 'rejected' });
  repositoriesCollection.save({ id: 'new', checkedAt: recent(2), state: 'rejected' });
  await refillPool({ usedMegabytes: async () => Infinity });
  assert.deepEqual(repositoriesCollection.filter(() => true).map((repo) => repo.id).sort(), ['new', 'r1']);
});

test('a refill is due every few hours, also after a restart', async () => {
  assert.equal(await isDue(3, Infinity), true);
  discoveryCollection.save({ id: 'pool', startedAt: recent(0.05) });
  assert.equal(await isDue(3, Infinity), false);
  discoveryCollection.save({ id: 'pool', startedAt: recent(0.2) });
  assert.equal(await isDue(3, Infinity), true);
  assert.equal(await isDue(0, Infinity), false);
  assert.equal(await isDue(3, 60_000), false, 'not while students are running tests');
});
