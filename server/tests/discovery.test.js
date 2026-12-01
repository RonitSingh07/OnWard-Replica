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

const { discoveryLimiter } = await import('../src/middleware/rateLimiters.js');
const { createApp } = await import('../src/app.js');
const { discoveryCollection, loginsCollection, repositoriesCollection, usersCollection } = await import('../src/store/index.js');
const { buildQueries, nextQueries } = await import('../src/services/discovery/queries.js');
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
    if (route.endsWith('/LICENSE')) return new Response(MIT);
  }
  if (route === '/search/repositories') return Response.json({ total_count: 2, incomplete_results: false, items: [makeRepo(1), makeRepo(2, { name: 'express-boilerplate' })] });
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
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const result = await read();
    if (!['queued', 'running'].includes(result.run.status)) return result;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('the search did not finish');
}

test('keeps a suitable repository as "awaiting sandbox", and never shows where the fix is', async () => {
  github = answer();
  assert.equal((await start()).status, 202);
  const result = await finished();

  assert.equal(result.run.status, 'done');
  assert.deepEqual(result.run.counts, { matching: 6, read: 2, suitable: 1, inspected: 1, kept: 1 });
  assert.deepEqual(result.run.rejections, { tutorial_or_template: 1 });
  const [repo] = result.repositories;
  assert.equal(repo.state, 'awaiting_sandbox');
  assert.equal(repo.commit, COMMIT);
  assert.equal(repo.license, 'MIT');
  assert.deepEqual(repo.changes[0], { level: 'easy', files: 1, lines: 6, testFiles: 1 });
  const text = JSON.stringify(result);
  for (const hidden of ['SECRET_FIX', 'Fix order', 'baseSha', 'mergedAt', 'b'.repeat(40), TOKEN]) assert.ok(!text.includes(hidden), hidden);
});

test('the token goes to the GitHub API only, and nothing else is contacted', async () => {
  github = answer();
  await start();
  await finished();
  for (const call of calls) {
    const { hostname } = new URL(call.href);
    assert.ok(['api.github.com', 'raw.githubusercontent.com'].includes(hostname), hostname);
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
