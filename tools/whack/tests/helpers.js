import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TOOL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BIN = path.join(TOOL, 'bin', 'whack.js');
// Tests must not see the machine's own git settings, keys or hook variables.
const env = { PATH: process.env.PATH, HOME: os.tmpdir(), GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com', WHACK_NO_PROMPT: '1' };
for (const k of Object.keys(process.env)) if (/^GIT_/.test(k)) delete process.env[k];

export function repo(files = {}, { commit = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whack-'));
  const run = (cmd, args, extra = {}) => spawnSync(cmd, args, { cwd: dir, encoding: 'utf8', env: { ...env, ...extra } });
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', env, stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  const write = (map) => {
    for (const [f, text] of Object.entries(map)) {
      const full = path.join(dir, f);
      if (text === null) { fs.rmSync(full); continue; }
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, text);
    }
  };
  const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
  git('init', '-q', '-b', 'main');
  write(files);
  git('add', '-A');
  if (commit) git('commit', '-q', '--allow-empty', '-m', 'whack: start');
  return { dir, run, git, write, read, whack: (args, extra) => run('node', [BIN, ...args], extra), env };
}
