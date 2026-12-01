/** Stands in for the commit editor: a message approved in the terminal is not asked about twice. */

import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { gitPath, tryGit } from './git.js';
import { parseMessage } from './convention.js';

const approvedFile = (root) => gitPath('WHACK_APPROVED', root);

/** Remembers a message the developer approved. */
export const approve = (root, message) => fs.writeFileSync(approvedFile(root), message);

/** True when git will open this editor and not another one. */
export const isOurs = (root) => !process.env.GIT_EDITOR && /whack\.js"? editor$/.test(tryGit(['config', '--local', 'core.editor'], { cwd: root }));

/** Skips the editor for an approved message, once. Anything else opens the developer's own editor. */
export function edit(args) {
  const root = tryGit(['rev-parse', '--show-toplevel']) || process.cwd();
  const file = args.at(-1);
  try {
    const approved = fs.readFileSync(approvedFile(root), 'utf8');
    fs.rmSync(approvedFile(root));
    if (/COMMIT_EDITMSG$/.test(file) && parseMessage(fs.readFileSync(file, 'utf8')).subject === approved) return 0;
  } catch { /* nothing was approved */ }
  const editor = tryGit(['config', '--global', 'core.editor']) || tryGit(['config', '--system', 'core.editor']) || process.env.VISUAL || process.env.EDITOR || 'vi';
  return spawnSync('sh', ['-c', `${editor} "$@"`, 'whack-editor', ...args], { stdio: 'inherit' }).status ?? 1;
}
