/** The wHACKiest commit convention. The order is the tie-break order used by the classifier. */
export const TYPES = {
  brainwave: 'AI/ML implementations',
  whack: 'New features',
  unbreak: 'Bug fixes',
  tune: 'Performance improvements',
  polish: 'UI/UX improvements',
  blueprint: 'Architecture and refactoring',
  experiment: 'Experiments and prototypes',
  checkpoint: 'Testing and validation',
  scribble: 'Documentation',
};
export const PREFIXES = Object.keys(TYPES);
export const MAX_SUBJECT = 72;

const FORMAT = new RegExp(`^(${PREFIXES.join('|')}): (\\S.*)$`);

/** Words people already use for a commit type, mapped to the wHACKiest prefix. */
export const ALIASES = {
  feat: 'whack', feature: 'whack', fix: 'unbreak', bugfix: 'unbreak', hotfix: 'unbreak', style: 'polish', ui: 'polish',
  ml: 'brainwave', ai: 'brainwave', poc: 'experiment', spike: 'experiment', refactor: 'blueprint', chore: 'blueprint',
  build: 'blueprint', ci: 'blueprint', docs: 'scribble', doc: 'scribble', perf: 'tune', test: 'checkpoint', tests: 'checkpoint',
};

export function parseMessage(message) {
  const subject = message.split('\n').find((line) => line.trim() && !line.startsWith('#'))?.trim() ?? '';
  const match = FORMAT.exec(subject);
  return { subject, valid: Boolean(match), type: match?.[1] ?? null, description: match?.[2] ?? null };
}

/** Commits git writes itself, or that will be squashed away, are not held to the convention. */
export const isExempt = (subject) => /^(Merge |Revert "|Reapply "|fixup! |squash! |amend! )/.test(subject);

/** Removes an existing prefix in any style, leaving only what the developer said. */
export function bareDescription(subject) {
  const match = /^([a-z]+)(\([^)]*\))?!?:\s*(.+)$/i.exec(subject);
  if (match && (PREFIXES.includes(match[1].toLowerCase()) || ALIASES[match[1].toLowerCase()])) return match[3].trim();
  return subject.trim();
}

/** The type a developer named in another convention, e.g. "feat(auth): x" gives "whack". */
export function aliasedType(subject) {
  const word = /^([a-z]+)(\([^)]*\))?!?:/i.exec(subject)?.[1]?.toLowerCase();
  return word ? (ALIASES[word] ?? (PREFIXES.includes(word) ? word : null)) : null;
}

export function formatSubject(type, description) {
  let text = description.replace(/\s+/g, ' ').trim().replace(/\.$/, '');
  if (/^[A-Z][a-z]/.test(text)) text = text[0].toLowerCase() + text.slice(1);
  const room = MAX_SUBJECT - type.length - 2;
  if (text.length > room) text = `${text.slice(0, room + 1).replace(/\s+\S*$/, '')}`.replace(/[,;:]$| (and|to|in|for|with|of|the)$/, '');
  return `${type}: ${text}`;
}
