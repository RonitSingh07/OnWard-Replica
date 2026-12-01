import { git, tryGit } from '../git.js';

/** Reads the staged changes: one entry per file, with hunks, added and removed lines. */
export function stagedChanges(cwd = process.cwd()) {
  const base = ['-c', 'core.quotePath=false', 'diff', '--cached', '-M', '--no-color', '--no-ext-diff'];
  const names = git([...base, '--name-status', '-z'], { cwd, trim: false }).split('\0').filter(Boolean);
  const files = [];
  for (let i = 0; i < names.length;) {
    const status = names[i++][0];
    const first = names[i++];
    const renamed = status === 'R' || status === 'C';
    files.push({ status, path: renamed ? names[i++] : first, oldPath: renamed ? first : null });
  }
  const patches = git([...base, '-U3', '--src-prefix=a/', '--dst-prefix=b/'], { cwd, trim: false })
    .split(/^(?=diff --git )/m)
    .filter((part) => part.startsWith('diff --git '));
  // git lists files in the same order in both outputs.
  return files.map((file, i) => ({ ...file, ...parsePatch(patches[i] ?? '') }));
}

export function parsePatch(patch) {
  const hunks = [];
  let hunk = null;
  for (const line of patch.split('\n')) {
    const head = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/.exec(line);
    if (head) {
      hunk = { start: Number(head[1]), context: head[2].trim(), lines: [] };
      hunks.push(hunk);
    } else if (hunk && /^[ +-]/.test(line)) {
      hunk.lines.push({ op: line[0], text: line.slice(1) });
    }
  }
  const pick = (op) => hunks.flatMap((h) => h.lines.filter((l) => l.op === op).map((l) => l.text));
  return { binary: /^(Binary files|GIT binary patch)/m.test(patch), hunks, added: pick('+'), removed: pick('-'), patch };
}

/** The staged version of a file, which may differ from the one in the working folder. */
export const stagedText = (path, cwd) => tryGit(['show', `:${path}`], { cwd, trim: false });
