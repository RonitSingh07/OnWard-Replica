import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { repo } from './helpers.js';
import { suggest } from '../src/commit/suggest.js';
import { generate } from '../src/readme/index.js';

/** A stand-in for a model provider, so no key or network is needed. */
async function withModel(reply, run) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.push(body);
      if (reply === null) { res.statusCode = 503; res.end(); return; }
      res.end(JSON.stringify({ choices: [{ message: { content: typeof reply === 'string' ? reply : JSON.stringify(reply) } }] }));
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  process.env.WHACK_AI_URL = `http://127.0.0.1:${server.address().port}`;
  process.env.WHACK_AI_MODEL = 'fake';
  try { return await run(seen); } finally {
    delete process.env.WHACK_AI_URL; delete process.env.WHACK_AI_MODEL;
    server.close();
  }
}
const files = { 'src/pay.js': 'const key = "sk-abcdefghijklmnopqrstuvwx";\nexport function pay(a) {\n  return a;\n}\n' };
const staged = (config) => {
  const r = repo(config ? { '.whackiest.json': config } : { x: '' });
  r.write(files); r.git('add', '-A');
  return r;
};

test('nothing is sent to a model unless it is turned on', () => withModel({ type: 'whack', description: 'x' }, async (seen) => {
  await suggest(staged().dir);
  assert.equal(seen.length, 0);
}));

test('a model improves the words, not a clear type, and never sees keys', () => withModel({ type: 'scribble', description: 'add payment helper' }, async (seen) => {
  const s = await suggest(staged('{"commit":{"useAI":true}}').dir);
  assert.equal(s.message, 'whack: add payment helper');
  assert.doesNotMatch(seen[0], /abcdefgh/);
}));

for (const bad of [null, 'not json', { description: 42 }, { description: 'x'.repeat(300) }]) {
  test(`a useless model answer is ignored: ${JSON.stringify(bad)?.slice(0, 30)}`, () => withModel(bad, async () => {
    assert.equal((await suggest(staged('{"commit":{"useAI":true}}').dir)).message, 'whack: add pay');
  }));
}

test('model text is kept until the project changes, so the README does not churn', () => withModel({ tagline: 'Pays people', overview: 'It pays.', features: [] }, async (seen) => {
  const r = repo(files);
  const first = await generate(r.dir);
  assert.match(first.text, /Pays people/);
  r.write({ 'README.md': first.text }); r.git('add', '-A');
  const second = await generate(r.dir);
  assert.equal(second.changed, false);
  assert.equal(seen.length, 1);
}));
