import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { repo, TOOL } from './helpers.js';

const python = spawnSync('python3', ['-c', 'import pty']).status === 0;
const PTY = path.join(TOOL, 'tests', 'type_answers.py');

function project(files = { 'a.js': 'export const a = 1;\n' }) {
  const r = repo(files);
  const done = r.whack(['init']);
  assert.equal(done.status, 0, done.stderr);
  r.git('add', '-A');
  r.git('commit', '-q', '--no-verify', '-m', 'blueprint: install hooks');
  r.type = (answers, args, extra = {}) => r.run('python3', [PTY, JSON.stringify(answers), ...args], { WHACK_NO_PROMPT: '', GIT_EDITOR: 'true', ...extra });
  r.subject = () => r.git('log', '-1', '--format=%s');
  return r;
}
const feature = { 'src/coupon.js': 'export function applyCoupon(cart) {\n  const rate = 0.1;\n  return cart.total * rate;\n}\n' };
const stage = (r, files) => { r.write(files); r.git('add', '-A'); };

test('a message in the convention goes through', () => {
  const r = project();
  stage(r, feature);
  assert.equal(r.run('git', ['commit', '-m', 'whack: add coupons']).status, 0);
  assert.equal(r.subject(), 'whack: add coupons');
});

test('without a terminal, a wrong message is refused with a suggestion', () => {
  const r = project();
  stage(r, feature);
  const done = r.run('git', ['commit', '-m', 'added coupons']);
  assert.equal(done.status, 1);
  assert.match(done.stderr, /whack: added coupons/);
  assert.equal(r.subject(), 'blueprint: install hooks');
});

test('git commit fills in the message for the editor', () => {
  const r = project();
  stage(r, feature);
  assert.equal(r.run('git', ['commit'], { GIT_EDITOR: 'true' }).status, 0);
  assert.equal(r.subject(), 'whack: add coupon');
});

test('clearing the message in the editor cancels', () => {
  const r = project();
  stage(r, feature);
  assert.notEqual(r.run('git', ['commit'], { GIT_EDITOR: 'sh -c \': > "$1"\' x' }).status, 0);
});

test('merge, revert, amend, fixup and rebase are left alone', () => {
  const r = project();
  r.git('checkout', '-q', '-b', 'side');
  stage(r, feature);
  r.git('commit', '-q', '-m', 'whack: add coupons');
  r.git('checkout', '-q', 'main');
  stage(r, { 'b.js': 'export const b = 2;\n' });
  r.git('commit', '-q', '-m', 'whack: add b');
  assert.equal(r.run('git', ['merge', '--no-edit', 'side']).status, 0);
  assert.equal(r.run('git', ['revert', '--no-edit', 'HEAD^1']).status, 0);
  assert.equal(r.run('git', ['commit', '--amend', '--no-edit']).status, 0);
  stage(r, { 'b.js': 'export const b = 3;\n' });
  assert.equal(r.run('git', ['commit', '--fixup', 'HEAD']).status, 0);
});

test('existing hooks keep running', () => {
  const r = repo({ 'a.js': '1\n' });
  r.write({ '.git/hooks/pre-commit': '#!/bin/sh\necho RAN-OLD >&2\n' });
  r.run('chmod', ['+x', '.git/hooks/pre-commit']);
  r.whack(['init']);
  stage(r, { 'a.js': '2\n' });
  assert.match(r.run('git', ['commit', '-m', 'unbreak: correct a']).stderr, /RAN-OLD/);
});

test('a crash in the tool never blocks a commit', () => {
  const r = project();
  stage(r, { ...feature, '.whackiest.json': '{ broken' });
  assert.equal(r.run('git', ['commit', '-m', 'whack: add coupons']).status, 0);
});

test('a copy inside the repository is used in place, and a teammate can turn the hooks on', () => {
  const r = repo({ 'package.json': '{"name":"club","dependencies":{"react":"19"}}', 'src/a.jsx': 'export const a = 1;\n' });
  fs.cpSync(TOOL, path.join(r.dir, 'tools/whack'), { recursive: true, filter: (f) => !/[\\/](\.git|\.whack|\.github)$/.test(f) });
  const done = r.run('node', ['tools/whack/bin/whack.js', 'init']);
  assert.equal(done.status, 0, done.stderr);
  assert.ok(!fs.existsSync(path.join(r.dir, '.whack/tool')));
  assert.match(r.read('.github/workflows/whackiest-readme.yml'), /uses: \.\/tools\/whack/);
  r.git('add', '-A');
  assert.equal(r.run('git', ['commit', '-m', 'bad']).status, 1);
  const readme = r.run('node', ['tools/whack/bin/whack.js', 'readme', '--dry-run', '--explain']);
  assert.match(readme.stderr, /Web application/);
  assert.doesNotMatch(readme.stdout, /wHACKiest README|whack init|payment/);
});

test('a teammate running the installed copy keeps it', () => {
  const r = project();
  assert.equal(r.run('node', ['.whack/tool/bin/whack.js', 'init']).status, 0);
  assert.ok(fs.existsSync(path.join(r.dir, '.whack/tool/bin/whack.js')));
});

test('a private install changes no project file and can be removed', () => {
  const r = repo({ 'a.js': 'export const a = 1;\n' });
  assert.equal(r.whack(['init', '--private']).status, 0);
  assert.equal(r.git('status', '--porcelain'), '');
  stage(r, feature);
  assert.equal(r.run('git', ['commit', '-m', 'bad']).status, 1);
  assert.equal(r.run('git', ['whack', 'init', '--private']).status, 0);
  assert.equal(r.run('git', ['commit', '-m', 'bad']).status, 1);
  assert.equal(r.whack(['uninstall']).status, 0);
  assert.equal(r.run('git', ['commit', '-m', 'bad']).status, 0);
});

test('terminal: an approved message skips the editor, and anything else opens it', { skip: !python }, () => {
  for (const mode of [['init'], ['init', '--private']]) {
    const r = repo({ 'a.js': 'export const a = 1;\n' });
    r.whack(mode);
    r.git('add', '-A');
    r.git('commit', '-q', '--allow-empty', '--no-verify', '-m', 'blueprint: start');
    r.write({ '.git/ed.sh': 'echo OPENED >> .git/opened\n' });
    const env = { EDITOR: 'sh .git/ed.sh' };
    stage(r, feature);
    const done = r.run('python3', [PTY, '[""]', 'git', 'commit'], { WHACK_NO_PROMPT: '', ...env });
    assert.equal(done.status, 0, done.stdout);
    assert.equal(r.git('log', '-1', '--format=%s'), 'whack: add coupon');
    assert.ok(!fs.existsSync(path.join(r.dir, '.git/opened')), 'editor should stay closed');
    assert.equal(r.run('git', ['commit', '--amend'], env).status, 0);
    assert.ok(fs.existsSync(path.join(r.dir, '.git/opened')), 'amend should open the editor');
  }
});

test('uninstall restores plain git', () => {
  const r = project();
  r.whack(['uninstall']);
  stage(r, feature);
  assert.equal(r.run('git', ['commit', '-m', 'anything']).status, 0);
});

test('terminal: Enter accepts', { skip: !python }, () => {
  const r = project();
  stage(r, feature);
  const done = r.type([''], ['git', 'commit']);
  assert.equal(done.status, 0, done.stdout);
  assert.equal(r.subject(), 'whack: add coupon');
});

test('terminal: edit, choose type, then accept', { skip: !python }, () => {
  const r = project();
  stage(r, feature);
  const done = r.type(['t', 'experiment', 'e', 'try percentage coupons', ''], ['git', 'commit']);
  assert.equal(done.status, 0, done.stdout);
  assert.equal(r.subject(), 'experiment: try percentage coupons');
});

test('terminal: q cancels and keeps the staged files', { skip: !python }, () => {
  const r = project();
  stage(r, feature);
  assert.notEqual(r.type(['q'], ['git', 'commit']).status, 0);
  assert.equal(r.git('diff', '--cached', '--name-only'), 'src/coupon.js');
});

test('terminal: -m with plain words offers to keep them', { skip: !python }, () => {
  const r = project();
  stage(r, feature);
  assert.equal(r.type([''], ['git', 'commit', '-m', 'Added coupons for students']).status, 0);
  assert.equal(r.subject(), 'whack: added coupons for students');
  stage(r, { 'src/coupon.js': feature['src/coupon.js'].replace('  return', '  if (!cart) return 0;\n  return') });
  assert.equal(r.type([''], ['git', 'commit', '-m', 'fix']).status, 0);
  assert.equal(r.subject(), 'unbreak: handle missing cart in apply coupon');
});

test('terminal: unclear changes have no default, a type must be picked', { skip: !python }, () => {
  const r = project({ 'a.js': 'export const a = 1;\n', '.whackiest.json': '{ "commit": { "confidence": 1 } }' });
  stage(r, feature);
  const done = r.type(['', '1', ''], ['git', 'commit']);
  assert.equal(done.status, 0, done.stdout);
  assert.match(done.stdout, /please choose/);
});

test('terminal: split makes one commit per concern and keeps unstaged work', { skip: !python }, () => {
  const r = project({ 'src/api/orders.js': 'export function getOrder(o) {\n  return o.total;\n}\n', 'web/theme.css': 'body { color: red; }\n', 'notes.js': 'export const n = 1;\n' });
  stage(r, {
    'src/api/orders.js': 'export function getOrder(o) {\n  if (!o) return null;\n  return o.total;\n}\n',
    'web/theme.css': 'body {\n  color: navy;\n  background: white;\n}\n.hero { padding: 8px; }\n',
  });
  r.write({ 'notes.js': 'export const n = 2;\n' });
  const before = r.read('src/api/orders.js');
  const stop = r.type(['s'], ['git', 'commit']);
  assert.notEqual(stop.status, 0);
  const done = r.type(['', ''], ['node', path.join(TOOL, 'bin/whack.js'), 'split']);
  assert.equal(done.status, 0, done.stdout);
  assert.deepEqual(r.git('log', '-2', '--format=%s').split('\n').map((s) => s.split(':')[0]).sort(), ['polish', 'unbreak']);
  assert.equal(r.git('status', '--short').trim(), 'M notes.js');
  assert.equal(r.read('src/api/orders.js'), before);
});

test('terminal: stopping a split keeps the rest staged', { skip: !python }, () => {
  const r = project({ 'src/api/orders.js': 'export function getOrder(o) {\n  return o.total;\n}\n', 'web/theme.css': 'body { color: red; }\n' });
  stage(r, {
    'src/api/orders.js': 'export function getOrder(o) {\n  if (!o) return null;\n  return o.total;\n}\n',
    'web/theme.css': 'body {\n  color: navy;\n  background: white;\n}\n.hero { padding: 8px; }\n',
  });
  r.type(['', 'q'], ['node', path.join(TOOL, 'bin/whack.js'), 'split']);
  assert.equal(r.git('diff', '--cached', '--name-only').split('\n').length, 1);
  assert.equal(r.git('rev-list', '--count', 'HEAD'), '3');
});
