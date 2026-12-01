import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { git, repoRoot, tryGit } from './git.js';
import { bold, dim, green, say, yellow } from './terminal.js';

const MARK = '# installed by whack';
const HOOKS = ['pre-commit', 'prepare-commit-msg', 'commit-msg'];
const PACKAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The tool is copied into .whack so the hooks keep working for everyone who clones the repository. */
function vendor(root) {
  const target = path.join(root, '.whack', 'tool');
  // Already inside this repository: use it where it is.
  const inside = path.relative(fs.realpathSync(root), fs.realpathSync(PACKAGE));
  if (!inside.startsWith('..') && !path.isAbsolute(inside) && !inside.startsWith('.whack')) return inside.split(path.sep).join('/') || '.';
  // Run from the installed copy itself, as a teammate does after cloning.
  if (inside.split(path.sep).join('/') === '.whack/tool') return '.whack/tool';
  fs.rmSync(target, { recursive: true, force: true });
  for (const part of ['bin', 'src', 'examples', 'action.yml', 'package.json', 'LICENSE']) fs.cpSync(path.join(PACKAGE, part), path.join(target, part), { recursive: true });
  return '.whack/tool';
}

const script = (hook, tool) => `#!/bin/sh
${MARK}
root=$(git rev-parse --show-toplevel) || exit 0
# A hook in .git/hooks still runs first. It is found at run time, so this file works on every machine.
old="$(git rev-parse --git-common-dir)/hooks/${hook}"
if [ -x "$old" ]; then "$old" "$@" || exit $?; fi
if ! command -v node >/dev/null 2>&1; then
  echo "whack: Node.js was not found, so this commit is not checked." >&2
  exit 0
fi
exec node "$root/${tool}/bin/whack.js" hook ${hook} "$@"
`;

export function init() {
  const root = repoRoot();
  const tool = vendor(root);
  const previousPath = tryGit(['config', '--local', 'core.hooksPath'], { cwd: root });
  if (previousPath && previousPath !== '.whack/hooks') {
    say(yellow(`core.hooksPath is already "${previousPath}" (Husky or similar), so it is left alone. Add these lines to the hooks there:`));
    for (const hook of HOOKS) say(`  ${hook}: node ${tool}/bin/whack.js hook ${hook} "$@"`);
    return 1;
  }
  const dir = path.join(root, '.whack', 'hooks');
  fs.mkdirSync(dir, { recursive: true });
  const gitHooks = path.resolve(root, git(['rev-parse', '--git-common-dir'], { cwd: root }), 'hooks');
  for (const hook of HOOKS) {
    const old = path.join(gitHooks, hook);
    fs.writeFileSync(path.join(dir, hook), script(hook, tool), { mode: 0o755 });
    fs.chmodSync(path.join(dir, hook), 0o755);
    if (fs.existsSync(old)) say(dim(`Keeping your existing ${hook} hook; it runs first.`));
  }
  // Other hooks (pre-push and so on) would be hidden by core.hooksPath, so they are passed through.
  if (fs.existsSync(gitHooks)) {
    for (const name of fs.readdirSync(gitHooks).filter((n) => !n.endsWith('.sample') && !HOOKS.includes(n))) {
      fs.writeFileSync(path.join(dir, name), `#!/bin/sh\n${MARK}\nold="$(git rev-parse --git-common-dir)/hooks/${name}"\n[ -x "$old" ] || exit 0\nexec "$old" "$@"\n`, { mode: 0o755 });
    }
  }
  git(['config', '--local', 'core.hooksPath', '.whack/hooks'], { cwd: root });
  // A shortcut, so people can type "git whack split" without installing anything.
  git(['config', '--local', 'alias.whack', `!node "$(git rev-parse --show-toplevel)/${tool}/bin/whack.js"`], { cwd: root });
  const shim = path.join(root, '.whack', 'README.md');
  fs.writeFileSync(shim, `# whack\n\nHooks for the wHACKiest commit convention. After cloning, turn them on once:\n\n\`\`\`bash\nnode ${tool}/bin/whack.js init\n\`\`\`\n`);
  const workflow = path.join(root, '.github', 'workflows', 'whackiest-readme.yml');
  if (tool !== '.' && !fs.existsSync(workflow)) {
    fs.mkdirSync(path.dirname(workflow), { recursive: true });
    fs.writeFileSync(workflow, fs.readFileSync(path.join(PACKAGE, 'examples', 'whackiest-readme.yml'), 'utf8').replace(/uses: SyedSyedain\/.*$/m, `uses: ./${tool}`).replace("      - '.whack/**'\n", `      - '.whack/**'\n${tool.startsWith('.whack') ? '' : `      - '${tool}/**'\n`}`));
    say(`Added ${bold('.github/workflows/whackiest-readme.yml')}`);
  }
  say(green('Hooks are on. Stage something and run git commit.'));
  say(dim('Commit the .whack folder so your team gets the same hooks.'));
  return 0;
}

export function uninstall() {
  const root = repoRoot();
  if (tryGit(['config', '--local', 'core.hooksPath'], { cwd: root }) === '.whack/hooks') git(['config', '--local', '--unset', 'core.hooksPath'], { cwd: root });
  tryGit(['config', '--local', '--unset', 'alias.whack'], { cwd: root });
  say(green('Hooks are off. Delete the .whack folder if you no longer need it.'));
  return 0;
}
