/** Chooses what a teammate sees of a long file: its start, then the parts that match the question and the ticket. */

const MAX_CHARACTERS = 16_000;
const BLOCK_LINES = 20;
const MAX_LINE = 400;
const COMMON = new Set(
  'about after again also because before being check code could does each file files from function have here into line look make more must need only other project same should some start test tests that their them then there these this ticket value what when where which while will with work would your const return import export default null true false undefined string number'.split(' '),
);

/** Words of a text that can be found in code: "parsePathData" also counts as "parse", "path" and "data". */
function termsOf(text) {
  const found = new Set();
  for (const word of text.match(/[A-Za-z_$][\w$]*/g) ?? []) {
    const parts = word.replaceAll(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[\s_$]+/);
    for (const part of [word, ...parts]) {
      const term = part.toLowerCase();
      if (term.length >= 4 && !COMMON.has(term)) found.add(term);
    }
  }
  return found;
}

/**
 * @param weightedTexts pairs of [text, weight]: what to look for, and how much it matters
 * @returns the whole file when it is short; otherwise parts of it with their line numbers
 */
export function fileExcerpt(content, weightedTexts, maxCharacters = MAX_CHARACTERS) {
  if (content.length <= maxCharacters) return content;
  const lines = content.split('\n').map((line) => (line.length > MAX_LINE ? `${line.slice(0, MAX_LINE)}…` : line));
  const weights = new Map();
  for (const [text, weight] of weightedTexts) {
    for (const term of termsOf(text ?? '')) weights.set(term, Math.max(weight, weights.get(term) ?? 0));
  }

  const blocks = [];
  for (let start = 0; start < lines.length; start += BLOCK_LINES) {
    const text = lines.slice(start, start + BLOCK_LINES).join('\n');
    blocks.push({ index: blocks.length, start, text, terms: termsOf(text) });
  }
  // A word that is everywhere in the file says little about where to look.
  const spread = new Map();
  for (const { terms } of blocks) for (const term of terms) if (weights.has(term)) spread.set(term, (spread.get(term) ?? 0) + 1);
  const own = blocks.map(({ terms }) => [...terms].reduce((sum, term) => sum + (weights.has(term) ? weights.get(term) / spread.get(term) : 0), 0));
  // The code around a match belongs to it.
  const score = (index) => own[index] + 0.5 * ((own[index - 1] ?? 0) + (own[index + 1] ?? 0));

  const chosen = new Set();
  let used = 0;
  const first = blocks[0];
  for (const block of [first, ...blocks.slice(1).sort((a, b) => score(b.index) - score(a.index) || a.index - b.index)]) {
    if (used + block.text.length > maxCharacters) continue;
    chosen.add(block.index);
    used += block.text.length;
  }

  const parts = [];
  let previous = null;
  for (const block of blocks) {
    if (!chosen.has(block.index)) continue;
    if (previous !== block.index - 1) parts.push(`--- lines ${block.start + 1} onwards ---`);
    parts.push(block.text);
    previous = block.index;
  }
  return `(Parts of a file of ${lines.length} lines. The rest is not shown.)\n${parts.join('\n')}`;
}
