/** Reading replies aloud, with a stand-in for ElevenLabs. */

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const KEY = 'test-voice-key-that-must-not-leak';
const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'onward-voice-test-'));
const asked = [];
let answer = () => ({ status: 200, body: Buffer.from('ID3-sound') });
const elevenLabs = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  asked.push({ url: req.url, key: req.headers['xi-api-key'], type: req.headers['content-type'], body: req.url.endsWith('speech-to-text') ? Buffer.concat(chunks).toString('latin1') : JSON.parse(Buffer.concat(chunks)) });
  const { status, body } = answer();
  res.writeHead(status).end(body);
});
await new Promise((resolve) => elevenLabs.listen(0, resolve));
Object.assign(process.env, {
  NODE_ENV: 'test', DATA_DIRECTORY: dataDirectory, MONGODB_URI: '', OPENAI_API_KEY: '', GEMINI_API_KEY: '',
  ELEVENLABS_API_KEY: KEY, ELEVENLABS_ADDRESS: `http://127.0.0.1:${elevenLabs.address().port}`, VOICE_DAILY_CHARACTERS: '1500',
});
const { createApp } = await import('../src/app.js');
const { toSpeech } = await import('../src/services/voice.service.js');

let server;
let baseUrl;
before(async () => {
  server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => {
  server.close();
  elevenLabs.close();
  fs.rmSync(dataDirectory, { recursive: true, force: true });
});
const post = async (route, body) => (await fetch(`${baseUrl}${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) })).json();
const listen = (id, who, index) => fetch(`${baseUrl}/sessions/${id}/speech?who=${who}&index=${index}`);

test('a reply is spoken in its colleague\'s voice, once, and nothing else is', async () => {
  const health = await (await fetch(`${baseUrl}/health`)).json();
  assert.equal(health.voice, true);
  const { session } = await post('/sessions', { studentName: 'Test Student', difficulty: 'easy' });
  await post(`/sessions/${session.id}/workspace`);
  await post(`/sessions/${session.id}/manager/messages`, { message: 'Who uses this?' });
  await post(`/sessions/${session.id}/teammate/messages`, { teammate: 'sarah', message: 'What should I test?' });

  const first = await listen(session.id, 'manager', 1);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('content-type'), 'audio/mpeg');
  assert.equal(await first.text(), 'ID3-sound');
  assert.equal(asked[0].key, KEY);
  await listen(session.id, 'manager', 1);
  assert.equal(asked.length, 1);

  assert.equal((await listen(session.id, 'sarah', 1)).status, 200);
  assert.notEqual(asked[1].url, asked[0].url);
  assert.equal((await listen(session.id, 'manager', 0)).status, 404);
  assert.equal((await listen(session.id, 'alex', 1)).status, 404);
  assert.equal((await listen(session.id, 'nobody', 1)).status, 400);
  assert.equal((await listen('ses_missing', 'manager', 1)).status, 404);
  assert.equal(asked.length, 2);

  // A refusal says nothing about the key, is not remembered, and can be tried again.
  await post(`/sessions/${session.id}/teammate/messages`, { teammate: 'daniel', message: 'Where do I start?' });
  answer = () => ({ status: 401, body: JSON.stringify({ detail: { status: 'invalid_api_key', message: KEY } }) });
  const refused = await listen(session.id, 'daniel', 1);
  assert.equal(refused.status, 409);
  assert.ok(!(await refused.text()).includes(KEY));
  answer = () => ({ status: 200, body: Buffer.from('ID3-again') });
  assert.equal((await listen(session.id, 'daniel', 1)).status, 200);

  // The daily limit.
  let last;
  for (let index = 0; index < 12 && last?.status !== 409; index += 1) {
    await post(`/sessions/${session.id}/teammate/messages`, { teammate: 'alex', message: `Question ${index} about the code?`, requestHint: index < 3 });
    last = await listen(session.id, 'alex', index * 2 + 1);
  }
  const limited = asked.reduce((sum, call) => sum + (call.body.text?.length ?? 0), 0);
  assert.ok(limited <= 1500 + 700, `${limited} characters`);
});

test('text is made speakable', () => {
  assert.equal(toSpeech('Look at `src/a.js`.\n```js\nconst a = 1;\n```\n- **First** see [docs](https://x.y)'), 'Look at src/a.js. First see docs');
  const long = toSpeech('This is one sentence. '.repeat(60));
  assert.ok(long.length <= 700 && long.endsWith('sentence.'));
});

test('a recording is written down, and only for a ticket', async () => {
  const { session } = await post('/sessions', { studentName: 'Test Student', difficulty: 'easy' });
  const say = (id, body, type = 'audio/webm') => fetch(`${baseUrl}/sessions/${id}/speech`, { method: 'POST', headers: { 'Content-Type': type }, body });
  answer = () => ({ status: 200, body: JSON.stringify({ text: '  Who uses\nthis? ' }) });
  const before = asked.length;
  const heard = await say(session.id, Buffer.from('opus-sound'));
  assert.equal(heard.status, 201);
  assert.deepEqual(await heard.json(), { text: 'Who uses this?' });
  assert.match(asked[before].type, /^multipart\/form-data/);
  assert.match(asked[before].body, /name="model_id"\r\n\r\nscribe_v3/);
  assert.match(asked[before].body, /opus-sound/);
  assert.equal((await say('ses_missing', Buffer.from('x'))).status, 404);
  assert.equal((await say(session.id, Buffer.alloc(0))).status, 400);
  assert.equal((await say(session.id, '{}', 'application/json')).status, 400);
  assert.equal((await say(session.id, Buffer.alloc(1_200_000))).status, 413);
  answer = () => ({ status: 200, body: JSON.stringify({ text: ' ' }) });
  assert.equal((await say(session.id, Buffer.from('silence'))).status, 400);
  answer = () => ({ status: 401, body: JSON.stringify({ detail: { status: 'missing_permissions', message: KEY } }) });
  const refused = await say(session.id, Buffer.from('x'));
  assert.equal(refused.status, 409);
  assert.ok(!(await refused.text()).includes(KEY));
});
