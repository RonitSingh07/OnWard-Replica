/** Runs the checks of an open-source ticket on a student's workspace, in the shape the rest of OnWard expects. */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from '../../config/env.js';
import { runInSandbox } from '../sandbox/index.js';
import { ensureSource } from '../sandbox/source.js';
import { copyFiles, keyOf, outcomes } from './check.js';

const RUN_MS = 100_000;

export async function runTicketTests(ticket, workspaceDirectory) {
  const startedAt = Date.now();
  const hidden = await ensureSource(config.paths.sources, ticket.fullName, ticket.fixSha);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'onward-run-'));
  try {
    await fs.promises.cp(workspaceDirectory, work, { recursive: true });
    copyFiles(hidden, work, ticket.hiddenPaths);
    const run = await runInSandbox(
      { projectDirectory: work, cacheDirectory: config.paths.packages, testPaths: ticket.testPaths, lock: Object.fromEntries(ticket.lock) },
      RUN_MS,
    );
    return toResult(ticket, run, startedAt);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/** Only the tests that were checked beforehand count; one that did not report counts as failed. */
export function toResult(ticket, run, startedAt = Date.now()) {
  const seen = outcomes(run);
  const list = (tests, kind) =>
    tests.map(({ file, name }) => ({ name, kind, passed: seen.get(keyOf(file, name))?.passed === true }));
  const loaded = run.files.filter((file) => file.status === 'completed');
  const syntaxErrors = run.files
    .flatMap((file) => file.errors ?? [])
    .filter((error) => error.file && !ticket.hiddenPaths.includes(error.file))
    .map((error) => ({ file: error.file, message: `${error.text} (${error.file}:${error.line ?? 1})` }));
  const unique = [...new Map(syntaxErrors.map((error) => [error.message, error])).values()];

  const timedOut = run.timedOut || run.files.some((file) => file.status === 'timed_out');
  const tests = loaded.length > 0 ? [...list(ticket.project, 'project'), ...list(ticket.acceptance, 'acceptance')] : [];
  const passedCount = tests.filter((test) => test.passed).length;
  const acceptance = tests.filter((test) => test.kind === 'acceptance');
  return {
    status: unique.length > 0 ? 'syntax_error' : timedOut ? 'timed_out' : tests.length > 0 ? 'completed' : 'load_error',
    allPassed: tests.length > 0 && !timedOut && unique.length === 0 && passedCount === tests.length,
    passedCount,
    totalCount: tests.length,
    acceptancePassed: acceptance.filter((test) => test.passed).length,
    acceptanceTotal: acceptance.length,
    tests,
    syntaxErrors: unique,
    durationMs: Date.now() - startedAt,
  };
}
