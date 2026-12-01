/** Runs project tests in a separate, limited process. See runner.js for what happens inside. */

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RUNNER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'runner.js');
const MAX_OUTPUT = 4 * 1024 * 1024;

/** One run at a time: a free server has little memory. */
let line = Promise.resolve();
/** Stops the background run that is going on, if there is one. */
let giveWay = null;
let studentsWaiting = 0;
let lastStudentRun = 0;

export const sinceLastStudentRun = () => Date.now() - lastStudentRun;

/** `background`: checking future tickets. Such a run is stopped (`interrupted`) as soon as a student needs the sandbox. */
export function runInSandbox({ background = false, ...job }, timeoutMs) {
  const filled = { perFileMs: 85_000, setupFiles: [], lock: {}, ...job };
  if (!background) {
    studentsWaiting += 1;
    lastStudentRun = Date.now();
    giveWay?.();
  }
  const run = line.then(() => {
    if (!background) return start(filled, timeoutMs);
    if (studentsWaiting > 0) return { files: [], lock: filled.lock, timedOut: false, interrupted: true };
    return start(filled, timeoutMs, true);
  });
  line = run.catch(() => {});
  if (!background) {
    const done = () => {
      studentsWaiting -= 1;
      lastStudentRun = Date.now();
    };
    run.then(done, done);
  }
  return run;
}

function start(job, timeoutMs, background = false) {
  return new Promise((resolve) => {
    let interrupted = false;
    const child = spawn(process.execPath, ['--max-old-space-size=160', RUNNER], {
      // One bundler thread: on a small server several only compete, and cost three times the processor time.
      env: { PATH: process.env.PATH, NODE_ENV: 'test', GOMEMLIMIT: '120MiB', GOGC: '100', GOMAXPROCS: '1' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let output = '';
    let problem = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    if (background) {
      giveWay = () => {
        interrupted = true;
        child.kill('SIGKILL');
      };
    }
    child.stdout.on('data', (chunk) => {
      if (output.length < MAX_OUTPUT) output += chunk;
    });
    child.stderr.on('data', (chunk) => {
      if (problem.length < 2000) problem += chunk;
    });
    child.stdin.on('error', () => {});
    child.on('error', () => {});
    child.on('close', () => {
      clearTimeout(timer);
      if (background) giveWay = null;
      if (interrupted) return resolve({ files: [], lock: job.lock, timedOut: false, interrupted });
      try {
        resolve({ ...JSON.parse(output), timedOut });
      } catch {
        resolve({ files: [], lock: job.lock, timedOut, problem });
      }
    });
    child.stdin.end(JSON.stringify(job));
  });
}
