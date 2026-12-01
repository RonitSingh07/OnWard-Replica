/**
 * Proves that a past fix works as a ticket, in the sandbox:
 *
 *   before the fix ──▶ its tests load, and some fail     (the acceptance checks)
 *   after the fix  ──▶ those pass, twice in a row        (so they are not flaky)
 *
 * Tests that pass both before and after are the project tests. The rest are left out.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isSourceFile, isTestFile } from '../discovery/screening.js';
import { runInSandbox } from '../sandbox/index.js';
import { resolveInside } from '../../utils/safePath.js';

const RUN_MS = 150_000;
// Processor time, so a busy or small server comes to the same answer. The free server has a tenth of a processor.
const MAX_CPU_MS = 2_500;
const MAX_TEST_FILES = 6;
const MAX_TESTS = 400;
const RUNNABLE_TEST = /\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)(tests?|__tests__|specs?)\/.+\.[cm]?[jt]sx?$/;
const HELPER = /(^|\/)(helpers?|utils?|fixtures?|setup|mocks?|__mocks__|__fixtures__|types?)(\/|\.)/i;

/** Splits the files of a merged change into what a student changes and what stays hidden. Null if it cannot be split. */
export function splitChange(files) {
  if (files.some((file) => ['removed', 'renamed'].includes(file.status))) return null;
  const solutionPaths = files.filter((file) => isSourceFile(file.filename)).map((file) => file.filename);
  const hiddenPaths = files.filter((file) => isTestFile(file.filename) || /(^|\/)(tests?|__tests__|specs?|fixtures?)\//.test(file.filename)).map((file) => file.filename);
  const testPaths = hiddenPaths.filter((name) => RUNNABLE_TEST.test(name) && isTestFile(name) && !HELPER.test(path.basename(name)) && !/(^|\/)(fixtures?|__fixtures__|__mocks__)\//.test(name));
  if (solutionPaths.length === 0 || testPaths.length === 0 || testPaths.length > MAX_TEST_FILES) return null;
  return { solutionPaths, hiddenPaths, testPaths };
}

/** @returns {Promise<{ reason: string } | { acceptance: object[], project: object[], lock: object }>} */
export async function checkChange({ baseDirectory, fixDirectory, cacheDirectory, solutionPaths, hiddenPaths, testPaths }) {
  // What the student gets must hold the files the ticket is about.
  if (!solutionPaths.some((name) => fs.existsSync(path.join(baseDirectory, name)))) return { reason: 'only_new_files' };
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'onward-check-'));
  try {
    await fs.promises.cp(baseDirectory, work, { recursive: true });
    copyFiles(fixDirectory, work, hiddenPaths);
    const job = { projectDirectory: work, cacheDirectory, testPaths, background: true };

    const before = await runInSandbox(job, RUN_MS);
    if (before.interrupted) return { reason: 'interrupted' };
    if (before.tooHeavy) return { reason: 'too_heavy' };
    if (before.files.length !== testPaths.length) return { reason: before.timedOut ? 'too_slow' : 'could_not_run' };
    if (before.files.some((file) => file.status !== 'completed')) return { reason: 'does_not_load' };

    copyFiles(fixDirectory, work, solutionPaths);
    const after = await runInSandbox({ ...job, lock: before.lock }, RUN_MS);
    if (after.interrupted) return { reason: 'interrupted' };
    if (after.tooHeavy) return { reason: 'too_heavy' };
    if (after.files.some((file) => file.status !== 'completed')) return { reason: 'does_not_load' };
    const again = await runInSandbox({ ...job, lock: after.lock }, RUN_MS);

    if (again.interrupted) return { reason: 'interrupted' };
    if (again.tooHeavy) return { reason: 'too_heavy' };
    if ([before, after, again].some((run) => run.cpuMs > MAX_CPU_MS)) return { reason: 'too_slow' };

    const was = outcomes(before);
    const is = outcomes(after);
    const still = outcomes(again);
    const steady = [...is.values()].filter((test) => test.passed && still.get(test.key)?.passed);
    const acceptance = steady.filter((test) => was.get(test.key)?.passed !== true);
    const project = steady.filter((test) => was.get(test.key)?.passed === true);
    if (acceptance.length === 0) return { reason: 'fix_not_seen' };
    // Mostly failing even with the fix: this project needs more than the sandbox offers.
    if (steady.length < is.size / 2 || steady.length > MAX_TESTS) return { reason: 'mostly_not_supported' };
    const plain = ({ file, name }) => ({ file, name });
    return { acceptance: acceptance.map(plain), project: project.map(plain), lock: Object.entries(again.lock) };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/** Every test of a run by file and name. A name used twice passes only if each one does. */
export function outcomes(run) {
  const found = new Map();
  for (const file of run.files) {
    for (const test of file.tests) {
      const key = keyOf(file.testPath, test.name);
      found.set(key, { key, file: file.testPath, name: test.name, passed: test.passed && (found.get(key)?.passed ?? true) });
    }
  }
  return found;
}

export const keyOf = (file, name) => `${file}\n${name}`;

export function copyFiles(from, to, names) {
  for (const name of names) {
    const source = resolveInside(from, name);
    const target = resolveInside(to, name);
    if (!fs.existsSync(source)) continue;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(source, target);
  }
}
