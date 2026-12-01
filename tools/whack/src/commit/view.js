import { bold, cyan, dim, green, magenta, yellow, say } from '../terminal.js';
import { formatSubject, TYPES } from '../convention.js';

const bar = (share) => '█'.repeat(Math.round(share * 10)).padEnd(10, '░');

export function showAnalysis(result) {
  const files = result.files;
  const plus = files.reduce((n, f) => n + f.added.length, 0);
  const minus = files.reduce((n, f) => n + f.removed.length, 0);
  say(`\n${bold(magenta('whack'))} ${dim(`read ${files.length} staged file${files.length === 1 ? '' : 's'}, +${plus} -${minus}`)}`);
  for (const s of result.suggestions) {
    say(`  ${s.type === result.type ? green(s.type.padEnd(11)) : s.type.padEnd(11)} ${cyan(bar(s.share))} ${String(Math.round(s.share * 100)).padStart(3)}%  ${dim(TYPES[s.type])}`);
  }
  const seen = new Set();
  const why = result.evidence.filter((e) => e.type === result.type && !seen.has(e.why) && seen.add(e.why)).slice(0, 3);
  if (why.length) say(dim('  why:'));
  for (const e of why) say(dim(`   - ${e.file ? `${e.file} ` : ''}${e.why}`));
  if (result.mixed) {
    say(yellow('\n  This commit holds more than one kind of change:'));
    result.groups.forEach((g, i) => {
      const paths = g.files.map((f) => f.path);
      say(`   ${i + 1}. ${bold(formatSubject(g.type, g.description))}  ${dim(paths.slice(0, 3).join(', ') + (paths.length > 3 ? ` and ${paths.length - 3} more` : ''))}`);
    });
  } else if (result.ambiguous) {
    say(yellow('\n  The changes fit more than one type, so please choose.'));
  }
}
