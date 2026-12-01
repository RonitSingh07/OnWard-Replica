/** Working outside the browser: the download, and what may come back. */

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { strFromU8, unzipSync } from 'fflate';

const execFileAsync = promisify(execFile);
const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'onward-copy-test-'));
Object.assign(process.env, { NODE_ENV: 'test', DATA_DIRECTORY: dataDirectory, MONGODB_URI: '', OPENAI_API_KEY: '', GEMINI_API_KEY: '' });
const { createApp } = await import('../src/app.js');
const { workspacesCollection } = await import('../src/store/index.js');
const { createSendKey } = await import('../src/services/sendKey.service.js');
const { compare } = await import('../../client/src/features/codespace/localCopy.js');

let server;
let baseUrl;
before(async () => {
  server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => {
  server.close();
  fs.rmSync(dataDirectory, { recursive: true, force: true });
});

const call = async (method, route, body) => {
  const response = await fetch(`${baseUrl}${route}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: response.status, body: await response.json().catch(() => null) };
};
async function begin() {
  const { session } = (await call('POST', '/sessions', { studentName: 'Test Student', difficulty: 'easy' })).body;
  await call('POST', `/sessions/${session.id}/workspace`);
  return { id: session.id, at: `/sessions/${session.id}`, file: session.ticket.relevantFiles[0], ticket: session.ticket };
}
/** The downloaded project as { path: text }, and the same as the browser reads it back. */
async function download(at) {
  const response = await fetch(`${baseUrl}${at}/local-copy`);
  assert.equal(response.status, 200);
  const files = Object.fromEntries(Object.entries(unzipSync(new Uint8Array(await response.arrayBuffer()))).map(([name, bytes]) => [name, strFromU8(bytes)]));
  return { files, root: Object.keys(files)[0].split('/')[0], type: response.headers.get('content-type'), disposition: response.headers.get('content-disposition') };
}
const entriesOf = (files) => Object.entries(files).map(([name, text]) => ({ path: name, size: Buffer.byteLength(text), read: async () => new TextEncoder().encode(text) }));
const compareWith = (at, files) => compare(entriesOf(files), async (id) => (await call('GET', `${at}/local-copy/state?download=${id}`)).body);
const send = (at, found, changes = found.changes) =>
  call('POST', `${at}/local-copy`, { download: found.download, files: changes.map(({ path: name, content, baseHash }) => ({ path: name, content, baseHash })) });
const readFile = async (at, name) => (await call('GET', `${at}/files/content?path=${encodeURIComponent(name)}`)).body;

test('the download holds the project, the ticket and the latest edits, and nothing secret', async () => {
  const { id, at, file, ticket } = await begin();
  const { content, hash } = await readFile(at, file);
  await call('PUT', `${at}/files/content`, { path: file, content: `${content}\n// edited here`, baseHash: hash });
  const copy = await download(at);
  assert.equal(copy.type, 'application/zip');
  assert.match(copy.disposition, /^attachment; filename="onward-[a-z0-9-]+\.zip"$/);
  assert.match(copy.files[`${copy.root}/${file}`], /edited here$/);
  assert.match(copy.files[`${copy.root}/ONWARD-TICKET.md`], new RegExp(ticket.issueId));
  const all = JSON.stringify(copy.files);
  assert.ok(!Object.keys(copy.files).some((name) => /hidden|solution|manifest/i.test(name)));
  assert.ok(!all.includes(id), 'a shared copy must not open a guest ticket');
});

test('work done elsewhere comes back, and the same folder can be imported again', async () => {
  const { at, file } = await begin();
  const copy = await download(at);
  const name = `${copy.root}/${file}`;
  assert.deepEqual((await compareWith(at, copy.files)).changes, []);

  copy.files[name] += '\n// from VS Code';
  copy.files[`${copy.root}/src/extra.js`] = 'export const extra = 1;\n';
  copy.files[`${copy.root}/node_modules/x/index.js`] = 'module.exports = 1;';
  const found = await compareWith(at, copy.files);
  assert.deepEqual(found.changes.map((change) => [change.path, change.kind]), [[file, 'changed'], ['src/extra.js', 'new']]);
  const sent = await send(at, found);
  assert.equal(sent.status, 201);
  assert.ok(sent.body.files.includes('src/extra.js'));
  assert.match((await readFile(at, file)).content, /from VS Code$/);
  assert.deepEqual((await call('GET', `${at}/changes`)).body.changedFiles.sort(), [file, 'src/extra.js'].sort());

  assert.deepEqual((await compareWith(at, copy.files)).changes, []);
  copy.files[name] += '\n// again';
  const again = await compareWith(at, copy.files);
  assert.deepEqual(again.changes.map((change) => change.kind), ['changed']);
  assert.equal((await send(at, again)).status, 201);
});

test('work done here meanwhile is never replaced without asking', async () => {
  const { at, file } = await begin();
  const copy = await download(at);
  const { content, hash } = await readFile(at, file);
  await call('PUT', `${at}/files/content`, { path: file, content: `${content}\n// typed here`, baseHash: hash });

  const untouched = await compareWith(at, copy.files);
  assert.deepEqual([untouched.changes.length, untouched.kept], [0, 1]);

  copy.files[`${copy.root}/${file}`] += '\n// typed there';
  const found = await compareWith(at, copy.files);
  assert.deepEqual(found.changes.map((change) => change.kind), ['conflict']);

  const latest = await readFile(at, file);
  await call('PUT', `${at}/files/content`, { path: file, content: `${latest.content}\n// and more`, baseHash: latest.hash });
  const late = await send(at, found);
  assert.equal(late.status, 409);
  assert.match((await readFile(at, file)).content, /and more$/);
});

test('a copy of another ticket, a folder without its note and a damaged note are refused', async () => {
  const [first, second] = [await begin(), await begin()];
  const copy = await download(first.at);
  await assert.rejects(compareWith(second.at, copy.files), /another ticket/);
  const note = `${copy.root}/.onward/copy.json`;
  await assert.rejects(compareWith(first.at, { ...copy.files, [note]: '{"copy":1}' }), /damaged/);
  delete copy.files[note];
  await assert.rejects(compareWith(first.at, copy.files), /\.onward folder is missing/);
});

test('Windows line endings alone are not a change; deleted and foreign files are only reported', async () => {
  const { at, file } = await begin();
  const copy = await download(at);
  for (const name of Object.keys(copy.files)) if (!name.includes('.onward')) copy.files[name] = `﻿${copy.files[name].replaceAll('\n', '\r\n')}`;
  assert.deepEqual((await compareWith(at, copy.files)).changes, []);

  copy.files[`${copy.root}/notes.docx`] = 'binary';
  delete copy.files[`${copy.root}/${file}`];
  const found = await compareWith(at, copy.files);
  assert.deepEqual([found.changes, found.missing, found.skipped.map((entry) => entry.path)], [[], [file], ['notes.docx']]);
});

test('an import is all or nothing and stays inside the project', async () => {
  const { at, file } = await begin();
  const download = '0123456789abcdef';
  const post = (files) => call('POST', `${at}/local-copy`, { download, files });
  const { hash, content } = await readFile(at, file);
  const good = { path: file, content: `${content}\n// good`, baseHash: hash };
  const bad = [
    { path: '../../escape.js', content: 'x', baseHash: '' },
    { path: 'node_modules/a.js', content: 'x', baseHash: '' },
    { path: '.git/hooks/a.js', content: 'x', baseHash: '' },
    { path: 'run.sh', content: 'x', baseHash: '' },
    { path: 'big.js', content: 'x'.repeat(201 * 1024), baseHash: '' },
    { path: `${file}/inner.js`, content: 'x', baseHash: '' },
    { path: 'src', content: 'x', baseHash: '' },
  ];
  for (const file_ of bad) {
    const reply = await post([good, file_]);
    assert.equal(reply.status, 400, file_.path);
  }
  assert.equal((await post([good, good])).status, 400);
  assert.equal((await post(Array.from({ length: 11 }, (_, index) => ({ path: `big${index}.js`, content: 'x'.repeat(195 * 1024), baseHash: '' })))).status, 400);
  assert.equal((await readFile(at, file)).hash, hash, 'nothing was written');
  assert.equal((await post([good])).status, 201);
});

test('resetting the code also forgets what was imported', async () => {
  const { id, at, file } = await begin();
  const copy = await download(at);
  copy.files[`${copy.root}/${file}`] += '\n// there';
  await send(at, await compareWith(at, copy.files));
  assert.equal(workspacesCollection.get(id).imports.length, 1);
  await call('DELETE', `${at}/workspace`);
  assert.equal(workspacesCollection.get(id).imports.length, 0);
  assert.deepEqual((await compareWith(at, copy.files)).changes.map((change) => change.kind), ['changed']);
});

test('VS Code can clone the project from a link, and the clone can be imported', async () => {
  const { at, file } = await begin();
  const link = (await call('POST', `${at}/local-copy/link`)).body;
  const address = `${baseUrl}/git/${link.token}/${link.name}`;
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'onward-clone-'));
  const git = (...args) => execFileAsync('git', ['-c', 'core.autocrlf=false', ...args], { env: { PATH: process.env.PATH, HOME: target, GIT_CONFIG_NOSYSTEM: '1' } });
  await git('clone', '-q', address, `${target}/copy`);
  await git('-C', `${target}/copy`, 'fsck', '--strict');
  assert.equal((await git('-C', `${target}/copy`, 'status', '--porcelain')).stdout, '');

  const zip = await download(at);
  const files = Object.fromEntries(
    fs.readdirSync(`${target}/copy`, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath, entry.name)).map((name) => [path.relative(`${target}/copy`, name), name]).filter(([name]) => !name.startsWith('.git/')).map(([name, full]) => [name, fs.readFileSync(full, 'utf8')]),
  );
  assert.deepEqual(Object.keys(files).sort(), Object.keys(zip.files).map((name) => name.slice(zip.root.length + 1)).sort());

  files[file] += '\n// from the clone';
  const found = await compareWith(at, files);
  assert.deepEqual(found.changes.map((change) => [change.path, change.kind]), [[file, 'changed']]);
  assert.equal((await send(at, found)).status, 201);

  await assert.rejects(git('-C', `${target}/copy`, 'push', 'origin', 'HEAD:other'));
  await assert.rejects(git('clone', '-q', address.replace(link.token, 'x'.repeat(32)), `${target}/other`));
  // A newer link ends the older one.
  await call('POST', `${at}/local-copy/link`);
  await assert.rejects(git('clone', '-q', address, `${target}/third`));
  fs.rmSync(target, { recursive: true });
});

test('VS Code can send files to its own ticket with the key in the copy, and to nothing else', async () => {
  const { at, file, id } = await begin();
  const copy = await download(at);
  const inside = (name) => copy.files[`${copy.root}/${name}`];
  const { address, token } = JSON.parse(inside('.onward/send.json'));
  assert.match(address, /\/api\/send$/);
  assert.ok(!token.includes(id) && !Buffer.from(token, 'base64url').toString('latin1').includes(id));
  const key = (value) => ({ Authorization: `Bearer ${value}`, 'Content-Type': 'application/json' });
  const note = JSON.parse(inside('.onward/copy.json'));
  const state = await fetch(`${baseUrl}/send?download=${note.download}`, { headers: key(token) });
  assert.equal(state.status, 200);
  const found = await compareWith(at, { ...copy.files, [`${copy.root}/${file}`]: `${inside(file)}\n// saved in VS Code` });
  assert.deepEqual(found.changes.map((change) => change.path), [file]);
  const body = JSON.stringify({ download: found.download, files: found.changes.map(({ path: name, content, baseHash }) => ({ path: name, content, baseHash })) });
  const post = (headers) => fetch(`${baseUrl}/send`, { method: 'POST', headers, body });

  for (const wrong of ['', 'x'.repeat(80), `${token.slice(0, -4)}AAAA`, createSendKey(id, Date.now() - 1)]) assert.equal((await post(key(wrong))).status, 401);
  assert.equal((await post({ 'Content-Type': 'application/json' })).status, 401);
  assert.equal((await post(key(token))).status, 201);
  assert.match((await readFile(at, file)).content, /saved in VS Code$/);
  // The same version again: it was changed since, so nothing is overwritten.
  assert.equal((await post(key(token))).status, 409);
  // The ticket itself does not open with the key.
  assert.equal((await fetch(`${baseUrl}/sessions/${token}`)).status, 404);
});

test('VS Code compares exactly as the website does', () => {
  const read = (name) => fs.readFileSync(new URL(name, import.meta.url), 'utf8');
  assert.equal(read('../vscode/compare.mjs'), read('../../client/src/features/codespace/localCopy.js'));
});
