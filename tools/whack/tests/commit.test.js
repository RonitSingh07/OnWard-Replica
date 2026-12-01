import assert from 'node:assert/strict';
import { test } from 'node:test';
import { repo } from './helpers.js';
import cases from './eval/cases.js';
import { suggest } from '../src/commit/suggest.js';
import { bareDescription, formatSubject, isExempt, MAX_SUBJECT, parseMessage } from '../src/convention.js';
import { redact } from '../src/ai.js';

const staged = async (before, after, branch) => {
  const r = repo(before);
  if (branch) r.git('checkout', '-q', '-b', branch);
  r.write(after);
  r.git('add', '-A');
  return suggest(r.dir);
};

for (const c of cases) {
  test(`classifies: ${c.name}`, async () => {
    const s = await staged(c.before, c.after);
    assert.equal(s.type, c.want, s.message);
    assert.ok(parseMessage(s.message).valid, s.message);
    assert.ok(s.message.length <= MAX_SUBJECT);
  });
}

test('only staged content counts, not the working folder', async () => {
  const r = repo({ 'a.js': 'export const a = 1;\n', 'README.md': '# A\n' });
  r.write({ 'README.md': '# A\n\nMore words.\n' });
  r.git('add', 'README.md');
  r.write({ 'a.js': 'export function brandNew() {\n  return 1;\n}\n' });
  const s = await suggest(r.dir);
  assert.equal(s.type, 'scribble');
  assert.equal(s.files.length, 1);
});

test('unrelated changes are reported as mixed and grouped', async () => {
  const s = await staged(
    { 'src/api/orders.js': 'export function getOrder(o) {\n  return o.total;\n}\n', 'web/theme.css': 'body { color: red; }\n' },
    { 'src/api/orders.js': 'export function getOrder(o) {\n  if (!o) return null;\n  return o.total;\n}\n', 'web/theme.css': 'body {\n  color: navy;\n  background: white;\n}\n.hero { padding: 8px; }\n' },
  );
  assert.equal(s.mixed, true);
  assert.deepEqual(s.groups.map((g) => g.type).sort(), ['polish', 'unbreak']);
});

test('a component and its own stylesheet are one feature', async () => {
  const s = await staged({ 'a.js': '\n' }, { 'src/Banner.jsx': 'export default function Banner() {\n  return <div className="banner-box">Hi</div>;\n}\n', 'src/Banner.css': '.banner-box { color: red; }\n' });
  assert.equal(s.mixed, false);
  assert.equal(s.type, 'whack');
});

test('a branch name only nudges', async () => {
  const s = await staged({ 'README.md': '# A\n' }, { 'README.md': '# A\n\nWords.\n' }, 'feature/login');
  assert.equal(s.type, 'scribble');
});

test('odd files do not break it', async () => {
  const s = await staged({ 'a.txt': 'x' }, { 'naïve file "q".js': 'export const x = () => 1;\n', 'logo.png': Buffer.from([0, 1, 2, 0]), 'a.txt': null });
  assert.ok(s.message);
  assert.equal((await staged({ 'x': '' }, { 'package-lock.json': '{}\n' })).type, 'blueprint');
});

test('works before the first commit', async () => {
  const r = repo({ 'main.py': 'def hello():\n    return 1\n' }, { commit: false });
  assert.ok((await suggest(r.dir)).message);
});

test('message helpers', () => {
  assert.equal(parseMessage('whack: add x').valid, true);
  for (const bad of ['whack:add x', 'Whack: add', 'feat: add', 'whack: ', 'add x']) assert.equal(parseMessage(bad).valid, false, bad);
  assert.equal(bareDescription('feat(auth): add login'), 'add login');
  assert.equal(formatSubject('unbreak', 'Fix the thing.'), 'unbreak: fix the thing');
  assert.equal(formatSubject('scribble', 'API notes'), 'scribble: API notes');
  assert.ok(formatSubject('whack', 'word '.repeat(60)).length <= MAX_SUBJECT);
  assert.ok(isExempt('Merge branch x') && isExempt('fixup! whack: a') && !isExempt('Merged stuff'));
});

test('credentials are removed before a diff is sent to a model', () => {
  const out = redact('const k = "sk-abcdefghijklmnopqrstuvwxyz"; password: "hunter2hunter2"; mongodb+srv://u:p4ss@host/db');
  assert.doesNotMatch(out, /abcdefgh|hunter2|p4ss/);
});
