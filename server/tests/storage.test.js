/** Saved work survives a restart, opens on another device, stays private, and is never silently overwritten. */

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'onward-storage-test-'));
const databaseFile = path.join(directory, 'database.json');
const downFile = path.join(directory, 'down');
const apiScript = fileURLToPath(new URL('./support/apiWithFakeMongo.js', import.meta.url));

let child;
let baseUrl;

async function start() {
  // A new data directory each time: the disk of a free host is empty after every restart.
  const dataDirectory = fs.mkdtempSync(path.join(directory, 'disk-'));
  child = fork(apiScript, {
    env: {
      ...process.env,
      NODE_ENV: 'test',
      MONGODB_URI: 'mongodb://stand-in',
      FAKE_DATABASE: databaseFile,
      DATA_DIRECTORY: dataDirectory,
      OPENAI_API_KEY: '',
      GEMINI_API_KEY: '',
    },
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
  const { port } = await new Promise((resolve, reject) => {
    child.once('message', resolve);
    child.once('exit', () => reject(new Error('the API did not start')));
  });
  baseUrl = `http://127.0.0.1:${port}/api`;
}

async function kill() {
  const ended = new Promise((resolve) => child.once('exit', resolve));
  child.kill('SIGKILL');
  await ended;
}

const restart = async () => {
  await kill();
  await start();
};

before(async () => {
  const accounts = ['asha', 'ravi'];
  const login = (name) => createHash('sha256').update(`token-${name}`).digest('hex');
  fs.writeFileSync(
    databaseFile,
    JSON.stringify({
      users: Object.fromEntries(accounts.map((name) => [`usr_${name}`, { _id: `usr_${name}`, id: `usr_${name}`, provider: 'github', name, login: name }])),
      logins: Object.fromEntries(
        accounts.map((name) => [login(name), { _id: login(name), id: login(name), userId: `usr_${name}`, expiresAt: Date.now() + 1e8 }]),
      ),
    }),
  );
  await start();
});

after(async () => {
  await kill();
  fs.rmSync(directory, { recursive: true, force: true });
});

async function call(who, method, route, body) {
  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(who && { cookie: `onward_login=token-${who}` }) },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

async function startTicket(who = 'asha', details = { difficulty: 'easy', roleId: 'backend-developer' }) {
  const created = await call(who, 'POST', '/sessions', { studentName: 'Guest', ...details });
  assert.equal(created.status, 201);
  const { session } = (await call(who, 'POST', `/sessions/${created.body.session.id}/workspace`)).body;
  const file = session.ticket.relevantFiles[0];
  return { id: session.id, file, title: session.ticket.title };
}

const read = async (who, ticket) =>
  (await call(who, 'GET', `/sessions/${ticket.id}/files/content?path=${ticket.file}`)).body;
const save = (who, ticket, content, baseHash) =>
  call(who, 'PUT', `/sessions/${ticket.id}/files/content`, { path: ticket.file, content, baseHash });
const listTasks = async (who) => (await call(who, 'GET', '/tasks')).body;

test('code, chat and tests come back after a restart with an empty disk', async () => {
  const ticket = await startTicket();
  const original = await read('asha', ticket);
  const edited = `${original.content}\n// my work\n`;
  assert.equal((await save('asha', ticket, edited, original.hash)).status, 200);
  await call('asha', 'POST', `/sessions/${ticket.id}/teammate/messages`, { teammate: 'alex', message: 'Where should I look?' });
  await call('asha', 'POST', `/sessions/${ticket.id}/teammate/messages`, { requestHint: true });
  await call('asha', 'POST', `/sessions/${ticket.id}/test-runs`);

  await restart();

  const { session } = (await call('asha', 'GET', `/sessions/${ticket.id}`)).body;
  assert.equal(session.status, 'in_progress');
  assert.equal(session.teammateMessages.length, 4);
  assert.equal(session.hintLevel, 1);
  assert.equal(session.testRuns.length, 1);
  assert.deepEqual(session.workspace.changedFiles, [ticket.file]);
  assert.equal((await read('asha', ticket)).content, edited);

  const tests = await call('asha', 'POST', `/sessions/${ticket.id}/test-runs`);
  assert.ok(tests.body.testResult.totalCount > 0, 'the rebuilt project can be tested');
});

test('a submitted ticket and its signed record survive a restart', async () => {
  const ticket = await startTicket();
  const submitted = await call('asha', 'POST', `/sessions/${ticket.id}/submission`);
  assert.equal(submitted.status, 201);
  const { recordId } = submitted.body.session.result;

  await restart();

  const record = await call(null, 'GET', `/records/${recordId}`);
  assert.equal(record.status, 200);
  assert.equal(record.body.verified, true);
  const task = (await listTasks('asha')).tasks.find((entry) => entry.id === ticket.id);
  assert.equal(task.status, 'submitted');
  assert.equal(task.recordId, recordId);
  assert.ok((await call('asha', 'GET', '/auth/me')).body.history.some((entry) => entry.recordId === recordId));
});

test('My tasks lists only the account’s own tickets, and signing in does not create one', async () => {
  assert.deepEqual((await listTasks('ravi')).tasks, []);
  await call('ravi', 'GET', '/auth/me');
  assert.deepEqual((await listTasks('ravi')).tasks, []);
  assert.equal((await call(null, 'GET', '/tasks')).status, 401);

  const ticket = await startTicket('ravi');
  const mine = await listTasks('ravi');
  assert.deepEqual(mine.tasks.map((entry) => entry.id), [ticket.id]);
  assert.equal(mine.permanent, true);
  assert.equal((await call('asha', 'GET', `/sessions/${ticket.id}`)).status, 403);
  assert.equal((await call('asha', 'DELETE', `/sessions/${ticket.id}/workspace`)).status, 403);
});

test('signing out keeps every ticket', async () => {
  const before = (await listTasks('ravi')).tasks.length;
  await fetch(`${baseUrl}/auth/logout`, { method: 'POST', headers: { cookie: 'onward_login=token-ravi' } });
  assert.equal((await call('ravi', 'GET', '/tasks')).status, 401);
  // The next sign-in (written straight to the stand-in database) finds the same tickets.
  const data = JSON.parse(fs.readFileSync(databaseFile, 'utf8'));
  const id = createHash('sha256').update('token-ravi').digest('hex');
  data.logins[id] = { _id: id, id, userId: 'usr_ravi', expiresAt: Date.now() + 1e8 };
  fs.writeFileSync(databaseFile, JSON.stringify(data));
  assert.equal((await listTasks('ravi')).tasks.length, before);
});

test('a second device cannot silently overwrite newer work', async () => {
  const ticket = await startTicket();
  const { content, hash } = await read('asha', ticket);
  assert.equal((await save('asha', ticket, `${content}\n// laptop\n`, hash)).status, 200);

  const stale = await save('asha', ticket, `${content}\n// phone\n`, hash);
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error.code, 'FILE_CHANGED_ELSEWHERE');
  const latest = await read('asha', ticket);
  assert.equal(latest.content, `${content}\n// laptop\n`);

  assert.equal((await save('asha', ticket, `${content}\n// laptop\n`, hash)).status, 200, 'repeating the same save is harmless');
  assert.equal((await save('asha', ticket, `${content}\n// phone\n`, latest.hash)).status, 200, 'keeping mine is a choice');
});

test('reset brings back the original code and keeps hints', async () => {
  const ticket = await startTicket();
  const original = await read('asha', ticket);
  await save('asha', ticket, 'broken', original.hash);
  await call('asha', 'POST', `/sessions/${ticket.id}/teammate/messages`, { requestHint: true });

  const reset = await call('asha', 'DELETE', `/sessions/${ticket.id}/workspace`);
  assert.equal(reset.status, 200);
  assert.equal(reset.body.session.hintLevel, 1);
  assert.deepEqual(reset.body.session.workspace.changedFiles, []);
  assert.equal((await read('asha', ticket)).content, original.content);
  assert.equal((await save('asha', ticket, 'stale', createHash('sha256').update('broken').digest('hex').slice(0, 16))).status, 409);

  await restart();
  assert.equal((await read('asha', ticket)).content, original.content);
});

test('guest tickets still work and survive a restart', async () => {
  const ticket = await startTicket(null);
  await restart();
  assert.equal((await call(null, 'GET', `/sessions/${ticket.id}`)).status, 200);
});

test('a student gets a ticket they have not had while there is one', async () => {
  const first = await startTicket('ravi', { difficulty: 'easy', roleId: 'frontend-developer' });
  const second = await startTicket('ravi', { difficulty: 'easy', roleId: 'frontend-developer' });
  assert.notEqual(first.title, second.title);
});

test('a save is reported as failed until the database has it, and is then stored', { timeout: 40_000 }, async () => {
  const ticket = await startTicket();
  const { content, hash } = await read('asha', ticket);

  fs.writeFileSync(downFile, '');
  try {
    const unread = await call('asha', 'GET', `/sessions/${ticket.id}`);
    assert.equal(unread.status, 503);
    assert.equal(unread.body.error.code, 'STORAGE_UNAVAILABLE');
  } finally {
    fs.rmSync(downFile);
  }

  // The save itself goes through a load first, so cut the database right after that load.
  const saving = save('asha', ticket, `${content}\n// kept\n`, hash);
  await new Promise((resolve) => setTimeout(resolve, 9));
  fs.writeFileSync(downFile, '');
  const result = await saving;
  fs.rmSync(downFile);
  assert.ok([200, 500, 503].includes(result.status));
  if (result.status === 503) assert.equal((await save('asha', ticket, `${content}\n// kept\n`, hash)).status, 200);

  // Waits for the queued write, then proves it reached the database.
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const stored = JSON.parse(fs.readFileSync(databaseFile, 'utf8')).workspaces[ticket.id];
    if (stored.files.length === 1) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  await restart();
  assert.equal((await read('asha', ticket)).content, `${content}\n// kept\n`);
});
