import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** Runs git and returns its output. Arguments are passed as an array, so no shell ever sees them. */
export function git(args, { cwd = process.cwd(), env, input, trim = true } = {}) {
  const out = execFileSync('git', args, {
    cwd,
    input,
    env: env ? { ...process.env, ...env } : process.env,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  return trim ? out.trim() : out;
}

export function tryGit(args, options) {
  try {
    return git(args, options);
  } catch {
    return '';
  }
}

export const repoRoot = (cwd) => git(['rev-parse', '--show-toplevel'], { cwd });
export const gitPath = (name, cwd = process.cwd()) =>
  path.resolve(cwd, git(['rev-parse', '--git-path', name], { cwd }));
export const hasHead = (cwd) => tryGit(['rev-parse', '--verify', '-q', 'HEAD'], { cwd }) !== '';
export const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

/** True while git itself is replaying or joining commits, when a suggestion would only get in the way. */
export function inSequence(cwd = process.cwd()) {
  return ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD'].some(
    (ref) => tryGit(['rev-parse', '--verify', '-q', ref], { cwd }) !== '',
  ) || ['rebase-merge', 'rebase-apply'].some((dir) => fs.existsSync(gitPath(dir, cwd)));
}
