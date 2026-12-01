/** The sandbox: what project code can do in it, and what it cannot reach. */

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { splitChange } from '../src/services/opensource/check.js';
import { toResult } from '../src/services/opensource/run.js';
import { leaksFix } from '../src/services/opensource/ticketText.js';
import { runInSandbox } from '../src/services/sandbox/index.js';
import { treeMegabytes } from '../src/services/sandbox/memory.js';
import { writeProject } from './support/sampleProject.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'onward-sandbox-test-'));
after(() => fs.rmSync(root, { recursive: true, force: true }));
let count = 0;

async function run(files, options = {}) {
  const projectDirectory = path.join(root, `p${(count += 1)}`);
  writeProject(projectDirectory, { 'package.json': '{"name":"p","type":"module","sideEffects":false}', ...files });
  const result = await runInSandbox({ projectDirectory, cacheDirectory: path.join(root, 'cache'), testPaths: ['a.test.ts'], ...options }, 30_000);
  return result.files[0] ?? result;
}
const passed = (file) => Object.fromEntries(file.tests.map((entry) => [entry.name, entry.passed]));

test('runs TypeScript tests written for Vitest, Jest and node:test, with time that does not wait', async () => {
  const file = await run({
    'src/add.ts': 'export const add = (a: number, b: number): number => a + b;',
    'a.test.ts': `
      import { describe, it, expect, vi, beforeEach } from 'vitest';
      import assert from 'node:assert/strict';
      import { test as nodeTest } from 'node:test';
      import { add } from './src/add';
      let ready = 0;
      describe('add', () => {
        beforeEach(() => { ready += 1; });
        it('adds', () => expect(add(1, 2)).toBe(3));
        it('is wrong', () => expect(add(1, 2)).toBe(4));
        it.each([[1, 2], [2, 4]])('doubles %d', (a, b) => expect(a * 2).toBe(b));
        it('waits an hour', async () => { const fn = vi.fn(); await new Promise((r) => setTimeout(r, 3_600_000)); fn(); expect(fn).toHaveBeenCalledOnce(); });
        it('ran its hooks', () => expect(ready).toBe(6));
        it.skip('is skipped', () => {});
      });
      nodeTest('node', (t) => { t.plan(1); t.assert.deepStrictEqual({ a: [1] }, { a: [1] }); assert.throws(() => { throw new TypeError('x'); }, TypeError); });
      test('with done', (done) => { setTimeout(done, 10); });
    `,
  });
  assert.equal(file.status, 'completed');
  assert.deepEqual(passed(file), {
    'add > adds': true, 'add > is wrong': false, 'add > doubles 1': true, 'add > doubles 2': true, 'add > waits an hour': true, 'add > ran its hooks': true, node: true, 'with done': true,
  });
});

test('code inside has no files, network, processes or environment', async () => {
  process.env.ONWARD_SECRET_FOR_TEST = 'do-not-leak';
  const file = await run({
    'a.test.ts': `
      import { test, expect } from 'vitest';
      import fs from 'node:fs';
      import { execSync } from 'node:child_process';
      import net from 'node:net';
      test('no files', () => expect(() => fs.readFileSync('/etc/passwd')).toThrow('not available'));
      test('no processes', () => expect(() => execSync('id')).toThrow('not available'));
      test('no sockets', () => expect(() => net.connect(80)).toThrow('not available'));
      test('no fetch', () => expect(typeof fetch).toBe('undefined'));
      test('no environment', () => expect(process.env.ONWARD_SECRET_FOR_TEST).toBeUndefined());
      test('no way out', () => expect(Function('return typeof this.require + typeof this.Deno + typeof this.WebAssembly')()).not.toContain('function'));
    `,
  });
  delete process.env.ONWARD_SECRET_FOR_TEST;
  assert.equal(file.status, 'completed');
  assert.ok(file.tests.length === 6 && file.tests.every((entry) => entry.passed), JSON.stringify(file));
});

test('imports cannot reach outside the project', async () => {
  fs.writeFileSync(path.join(root, 'outside.json'), '{"secret":1}');
  for (const target of ['../outside.json', path.join(root, 'outside.json'), 'https://example.com/x.js']) {
    const file = await run({ 'a.test.ts': `import x from ${JSON.stringify(target)}; test('x', () => { x; });` });
    assert.equal(file.status, 'bundle_error', target);
  }
  const directory = path.join(root, 'linked');
  writeProject(directory, { 'package.json': '{}', 'a.test.ts': "import x from './in.json'; test('x', () => { x; });" });
  fs.symlinkSync(path.join(root, 'outside.json'), path.join(directory, 'in.json'));
  const result = await runInSandbox({ projectDirectory: directory, cacheDirectory: path.join(root, 'cache'), testPaths: ['a.test.ts'] }, 30_000);
  assert.equal(result.files[0].status, 'bundle_error');
});

test('endless loops and runaway memory are stopped', async () => {
  const loop = await run({ 'a.test.ts': "test('x', () => { for (;;) {} });" }, { perFileMs: 1500 });
  assert.equal(loop.tests.some((entry) => entry.passed), false);
  const memory = await run({ 'a.test.ts': "test('x', () => { const all = []; for (;;) all.push(new Array(100000).fill(1)); });" }, { perFileMs: 8000 });
  assert.equal((memory.tests ?? []).some((entry) => entry.passed), false);
});

test('a change is split into what is edited and what stays hidden', () => {
  const file = (filename, status = 'modified') => ({ filename, status });
  assert.deepEqual(splitChange([file('src/a.ts'), file('tests/a.test.ts'), file('tests/fixtures/x.json'), file('README.md')]), {
    solutionPaths: ['src/a.ts'], hiddenPaths: ['tests/a.test.ts', 'tests/fixtures/x.json'], testPaths: ['tests/a.test.ts'],
  });
  assert.equal(splitChange([file('src/a.ts', 'renamed'), file('tests/a.test.ts')]), null);
  assert.equal(splitChange([file('src/a.ts')]), null);
});

test('only checked tests count, and one that does not report has failed', () => {
  const ticket = { project: [{ file: 't', name: 'old' }], acceptance: [{ file: 't', name: 'new' }, { file: 't', name: 'gone' }], hiddenPaths: ['t'] };
  const result = toResult(ticket, { files: [{ testPath: 't', status: 'completed', tests: [{ name: 'old', passed: true }, { name: 'new', passed: true }, { name: 'made up', passed: true }] }] });
  assert.equal(result.totalCount, 3);
  assert.equal(result.passedCount, 2);
  assert.equal(result.allPassed, false);
  const syntax = toResult(ticket, { files: [{ testPath: 't', status: 'bundle_error', tests: [], errors: [{ file: 'src/a.js', line: 4, text: 'Unexpected "}"' }] }] });
  assert.equal(syntax.status, 'syntax_error');
  assert.deepEqual(syntax.syntaxErrors, [{ file: 'src/a.js', message: 'Unexpected "}" (src/a.js:4)' }]);
});

test('text that quotes the fix is refused', () => {
  const fix = 'src/a.js\n@@ -1 +1 @@\n context line that stays here\n+  return items.reduce((a, b) => a + b.price, 0);';
  assert.equal(leaksFix({ summary: 'Use return items.reduce((a, b) => a + b.price, 0);', hints: [] }, fix), true);
  assert.equal(leaksFix({ summary: 'fine', hints: ['try return items.reduce((a, b) => a + b.price, 0);'] }, fix), true);
  assert.equal(leaksFix({ summary: 'Totals are wrong. context line that stays here', hints: ['look at it'] }, fix), false);
});

test('a student never waits for a check of a future ticket', async () => {
  const slow = path.join(root, 'slow');
  writeProject(slow, { 'package.json': '{}', 'a.test.js': "import { test } from 'node:test'; test('slow', () => { const end = Date.now() + 20_000; while (Date.now() < end); });" });
  const quick = path.join(root, 'quick');
  writeProject(quick, { 'package.json': '{}', 'a.test.js': "import { test } from 'node:test'; test('quick', () => {});" });
  const job = (projectDirectory) => ({ projectDirectory, cacheDirectory: path.join(root, 'cache'), testPaths: ['a.test.js'] });

  const background = runInSandbox({ ...job(slow), background: true }, 30_000);
  const queued = runInSandbox({ ...job(slow), background: true }, 30_000);
  await new Promise((resolve) => setTimeout(resolve, 800));
  const startedAt = Date.now();
  const student = await runInSandbox(job(quick), 30_000);
  assert.deepEqual(passed(student.files[0]), { quick: true });
  assert.ok(Date.now() - startedAt < 10_000);
  assert.equal((await background).interrupted, true);
  assert.equal((await queued).interrupted, true);
});

test('memory is counted for a process and everything it started, and nothing else', () => {
  const proc = fs.mkdtempSync(path.join(os.tmpdir(), 'proc-'));
  const add = (pid, parent, kilobytes) => {
    fs.mkdirSync(path.join(proc, String(pid)));
    fs.writeFileSync(path.join(proc, String(pid), 'status'), `Name:\tnode\nPPid:\t${parent}\nVmRSS:\t  ${kilobytes} kB\n`);
  };
  add(1, 0, 102_400);
  add(20, 1, 10_240);
  add(21, 20, 20_480);
  add(22, 21, 1_024);
  fs.mkdirSync(path.join(proc, 'net'));
  assert.equal(treeMegabytes(20, proc), 31);
  assert.equal(treeMegabytes(99, proc), null);
  assert.equal(treeMegabytes(20, path.join(proc, 'missing')), null);
  fs.rmSync(proc, { recursive: true });
});
