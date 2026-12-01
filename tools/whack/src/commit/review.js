/** Lets the developer accept, edit, retype or cancel a suggested message. */

import { bold, dim, green, say, yellow } from '../terminal.js';
import { formatSubject, parseMessage, PREFIXES, TYPES } from '../convention.js';
import { describe } from './describe.js';

/**
 * Asks the developer about one message. Nothing is committed without an answer here.
 * Returns { message } when approved, { split: true } or { cancel: true }.
 */
export function review(terminal, result, { original = null, allowSplit = true } = {}) {
  let message = result.message;
  // With no clear winner there is no default: the developer has to choose a type first.
  let mustChoose = result.ambiguous && !original;
  for (;;) {
    say('');
    if (original) say(`  ${dim('yours    ')} ${original}`);
    say(`  ${dim('suggested')} ${bold(green(message))}`);
    const keys = [
      mustChoose ? null : '[Enter] accept',
      '[e] edit', '[t] choose type',
      original ? '[k] keep my words' : null,
      result.mixed && allowSplit ? '[s] split' : null,
      '[q] cancel',
    ].filter(Boolean).join('  ');
    const answer = terminal.ask(`  ${mustChoose ? `Pick 1-${result.suggestions.length}: ${result.suggestions.map((s, i) => `[${i + 1}] ${s.type}`).join('  ')}  ` : ''}${keys} > `);
    if (answer === null) return { cancel: true };
    const key = answer.toLowerCase();
    const number = Number(key);
    if (key === '' && !mustChoose) return { message };
    if (key === 'q') return { cancel: true };
    if (key === 's' && result.mixed && allowSplit) return { split: true };
    if (key === 'k' && original) { message = formatSubject(result.type, original); continue; }
    if (mustChoose && number >= 1 && number <= result.suggestions.length) {
      const s = result.suggestions[number - 1];
      message = formatSubject(s.type, s.description);
      mustChoose = false;
      continue;
    }
    if (key === 't') {
      PREFIXES.forEach((p, i) => say(`   ${i + 1}. ${p.padEnd(11)} ${dim(TYPES[p])}`));
      const choice = terminal.ask('  type > ');
      const type = PREFIXES[Number(choice) - 1] ?? PREFIXES.find((p) => p === choice?.toLowerCase());
      if (!type) { say(yellow('  That is not one of the types.')); continue; }
      const known = result.suggestions.find((s) => s.type === type);
      message = formatSubject(type, original ?? known?.description ?? describe(type, result.files));
      mustChoose = false;
      continue;
    }
    if (key === 'e') {
      const typed = terminal.ask(`  new message ${dim('(empty keeps it)')} > `);
      if (!typed) continue;
      const parsed = parseMessage(typed);
      // Typing only a description keeps the current type.
      message = parsed.valid ? typed : formatSubject(parseMessage(message).type, typed);
      mustChoose = false;
      continue;
    }
    say(yellow('  Not one of the options.'));
  }
}
