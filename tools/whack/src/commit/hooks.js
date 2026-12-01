/** Runs the three git hooks and splits mixed changes into separate commits. */

import fs from 'node:fs';
import { git, inSequence, repoRoot, tryGit } from '../git.js';
import { openTerminal, say, red, bold, dim, yellow, green } from '../terminal.js';
import { aliasedType, bareDescription, formatSubject, isExempt, parseMessage, PREFIXES, TYPES } from '../convention.js';
import { suggest } from './suggest.js';
import { showAnalysis } from './view.js';
import { review } from './review.js';
import { approve, isOurs } from '../editor.js';

const skip = () => process.env.WHACK_SKIP === '1';

const indexTree = (root) => tryGit(['write-tree'], { cwd: root });

/** pre-commit: inspect and classify what is staged. Anything unexpected is reported and never blocks a commit. */
export async function preCommit() {
  const root = repoRoot();
  if (skip() || inSequence(root)) return 0;
  const result = await suggest(root);
  if (!result) return 0;
  showAnalysis(result);
  return 0;
}

/** prepare-commit-msg: let the developer review, edit and approve the message. */
export async function prepareMessage([file, source = '']) {
  const root = repoRoot();
  if (skip() || inSequence(root) || ['merge', 'squash', 'commit'].includes(source)) return 0;
  const current = fs.readFileSync(file, 'utf8');
  const given = parseMessage(current);
  const typed = source === 'message' && given.subject ? given : null;
  if (typed && isExempt(typed.subject)) return 0;
  // git writes a template with comments when no -m was given, and sets GIT_EDITOR to ":" when no editor will open.
  const editorOpens = process.env.GIT_EDITOR !== ':';

  const result = await suggest(root);
  if (!result) return 0;

  if (typed?.valid) {
    const claimed = result.suggestions.find((s) => s.type === typed.type);
    if (!claimed && !result.ambiguous && result.confidence > 0.7) {
      say(yellow(`  Note: you wrote "${typed.type}", but the changes look like "${result.type}" (${TYPES[result.type]}). Your message is kept.`));
    }
    return 0;
  }

  if (typed) {
    const own = bareDescription(typed.subject);
    const type = aliasedType(typed.subject) ?? result.type;
    result.type = type;
    // Words like "fix" or "update stuff" say nothing, so the generated description is the better start.
    const vague = /^(wip|fix(es|ed)?|updates?|changes?|stuff|misc|done|final|test|minor|commit|asdf+|\.+)( (stuff|things|changes|code|bug|bugs|it|this|final))*[.! ]*$/i.test(own) || own.length < 4;
    const generated = result.suggestions.find((s) => s.type === type)?.description ?? result.description;
    result.message = formatSubject(type, vague ? generated : own);
    const terminal = openTerminal();
    if (!terminal) return 0; // commit-msg explains what to change.
    const answer = review(terminal, result, { original: own });
    terminal.close();
    return finish(answer, file, current, true);
  }

  const terminal = editorOpens ? openTerminal() : null;
  if (terminal) {
    const answer = review(terminal, result);
    terminal.close();
    const code = finish(answer, file, current, false);
    if (code === 0 && isOurs(root)) approve(root, answer.message);
    else if (code === 0) say(dim('  Your editor opens next for a last look. Save to commit, or clear the message to cancel.'));
    return code;
  }
  if (editorOpens || source === '') {
    fs.writeFileSync(file, withNotes(result, current));
  }
  return 0;
}

function withNotes(result, current) {
  const others = result.suggestions.slice(1).map((s) => `#   ${formatSubject(s.type, s.description)}`);
  return [
    result.message, '',
    ...(others.length ? ['# Other readings of this change:', ...others] : []),
    ...(result.mixed ? ['# This commit mixes several changes. Run "git whack split" to commit them separately.'] : []),
    current.replace(/^\n+/, ''),
  ].join('\n');
}

function finish(answer, file, current, replace) {
  if (answer.cancel) { say(red('  Commit cancelled. Your staged changes are untouched.')); return 1; }
  if (answer.split) { say(`  Commit stopped so you can split it. Run ${bold('git whack split')}.`); return 1; }
  const rest = replace ? current.slice(current.indexOf('\n') + 1 || current.length) : current.replace(/^\n+/, '');
  fs.writeFileSync(file, `${answer.message}\n${rest ? `\n${rest.replace(/^\n+/, '')}` : ''}`);
  return 0;
}

/** commit-msg: the last gate. Every commit that reaches history follows the convention. */
export async function commitMessage([file]) {
  if (skip()) return 0;
  const root = repoRoot();
  const raw = fs.readFileSync(file, 'utf8');
  const comment = tryGit(['config', 'core.commentChar'], { cwd: root });
  const parsed = parseMessage(comment && comment.length === 1 ? raw.split('\n').filter((l) => !l.startsWith(comment)).join('\n') : raw);
  if (!parsed.subject || parsed.valid || isExempt(parsed.subject) || inSequence(root)) return 0;
  say(`\n${red('This message does not follow the wHACKiest convention:')} ${parsed.subject}`);
  const result = await suggest(root).catch(() => null);
  const type = aliasedType(parsed.subject) ?? result?.type ?? 'whack';
  say(`Try: ${green(bold(formatSubject(type, bareDescription(parsed.subject))))}`);
  if (result && result.message !== formatSubject(type, bareDescription(parsed.subject))) say(`or:  ${green(result.message)}`);
  say(dim(`Types: ${PREFIXES.join(', ')}`));
  return 1;
}

/** Commits each group of changes on its own, without touching the working folder. */
export async function split() {
  const root = repoRoot();
  const result = await suggest(root);
  if (!result) { say('Nothing is staged.'); return 1; }
  if (!result.mixed) { say('The staged changes belong together, so there is nothing to split. Run git commit.'); return 0; }
  showAnalysis(result);
  const terminal = openTerminal();
  if (!terminal) { say(red('whack split needs a terminal, so that you can approve each commit.')); return 1; }
  const full = indexTree(root);
  const start = tryGit(['rev-parse', '--verify', '-q', 'HEAD'], { cwd: root });
  const resetTo = (tree) => git(['read-tree', tree], { cwd: root });
  let done = 0;
  try {
    for (const group of result.groups) {
      // Groups are chosen from the full index, so each commit holds exactly the staged content of its files.
      if (tryGit(['rev-parse', '--verify', '-q', 'HEAD'], { cwd: root })) resetTo('HEAD');
      else git(['read-tree', '--empty'], { cwd: root });
      const rows = group.paths.map((p) => {
        const entry = git(['--literal-pathspecs', 'ls-tree', '-z', '--full-tree', full, '--', p], { cwd: root, trim: false }).replace(/\0$/, '');
        return entry ? `${entry.split(' ')[0]} ${entry.split(/\s/)[2]} 0\t${p}` : `0 ${'0'.repeat(40)} 0\t${p}`;
      });
      git(['update-index', '-z', '--index-info'], { cwd: root, input: `${rows.join('\0')}\0` });
      const part = { ...result, ...group, mixed: false, ambiguous: false, suggestions: [group], message: formatSubject(group.type, group.description) };
      say(`\n${bold(`Commit ${done + 1} of ${result.groups.length}`)} ${dim(group.files.map((f) => f.path).join(', '))}`);
      const answer = review(terminal, part, { allowSplit: false });
      if (!answer.message) break;
      git(['commit', '-q', '-m', answer.message], { cwd: root, env: { WHACK_NO_PROMPT: '1' } });
      done += 1;
    }
  } catch (error) {
    say(red(`  ${String(error.stderr || error.message).trim()}`));
  } finally {
    terminal.close();
    // Whatever was not committed is staged again exactly as it was.
    resetTo(full);
  }
  say(done === result.groups.length ? green(`\nMade ${done} commits.`) : yellow(`\nMade ${done} of ${result.groups.length} commits. The rest is still staged.`));
  return done === result.groups.length || (done === 0 && !start) ? 0 : 1;
}
