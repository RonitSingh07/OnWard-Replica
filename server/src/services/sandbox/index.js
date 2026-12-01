/** Runs project tests in a separate, limited process. See runner.js for what happens inside. */

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RUNNER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'runner.js');
const MAX_OUTPUT = 4 * 1024 * 1024;

/** One run at a time: a free server has little memory. */
let line = Promise.resolve();

export function runInSandbox(job, timeoutMs) {
  const run = line.then(() => start({ perFileMs: 85_000, setupFiles: [], lock: {}, ...job }, timeoutMs));
  line = run.catch(() => {});
  return run;
}

function start(job, timeoutMs) {
  return new Promise((resolve) => {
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
      try {
        resolve({ ...JSON.parse(output), timedOut });
      } catch {
        resolve({ files: [], lock: job.lock, timedOut, problem });
      }
    });
    child.stdin.end(JSON.stringify(job));
  });
}
