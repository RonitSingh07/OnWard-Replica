#!/usr/bin/env node
import { say, red, bold } from '../src/terminal.js';

const [command, ...args] = process.argv.slice(2);

const HELP = `${bold('whack')}: wHACKiest commits and READMEs

  whack init              turn on the commit hooks in this repository
  whack init --private    the same, kept inside .git so no project file changes
  whack uninstall         turn them off
  whack suggest [--json]  show what the staged changes look like
  whack split             commit mixed changes separately
  whack readme [--check] [--dry-run] [--explain]
                          write or update the README
`;

async function main() {
  if (command === 'hook') {
    const hooks = await import('../src/commit/hooks.js');
    const run = { 'pre-commit': hooks.preCommit, 'prepare-commit-msg': hooks.prepareMessage, 'commit-msg': hooks.commitMessage }[args[0]];
    if (!run) throw new Error(`unknown hook ${args[0]}`);
    try {
      return await run(args.slice(1));
    } catch (error) {
      // A bug in this tool must never stop someone from committing.
      say(red(`whack: ${error.message}`));
      return 0;
    }
  }
  if (command === 'editor') return (await import('../src/editor.js')).edit(args);
  if (command === 'init') return (await import('../src/install.js')).init(args);
  if (command === 'uninstall') return (await import('../src/install.js')).uninstall();
  if (command === 'split') return (await import('../src/commit/hooks.js')).split();
  if (command === 'suggest') {
    const { suggest } = await import('../src/commit/suggest.js');
    const { repoRoot } = await import('../src/git.js');
    const result = await suggest(repoRoot());
    if (!result) { say('Nothing is staged.'); return 1; }
    if (args.includes('--json')) {
      const { type, description, message, confidence, ambiguous, mixed, suggestions, groups, evidence } = result;
      console.log(JSON.stringify({ type, description, message, confidence, ambiguous, mixed, suggestions, evidence, groups: groups.map(({ type, description, paths }) => ({ type, description, paths })) }, null, 2));
    } else {
      (await import('../src/commit/view.js')).showAnalysis(result);
      console.log(result.message);
    }
    return 0;
  }
  if (command === 'readme') return (await import('../src/readme/index.js')).run(args);
  console.log(HELP);
  return command && !['help', '--help', '-h'].includes(command) ? 1 : 0;
}

main().then((code) => { process.exitCode = code ?? 0; }, (error) => { say(red(`whack: ${error.message}`)); process.exitCode = 1; });
