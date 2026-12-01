import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { repoRoot } from '../git.js';
import { loadConfig } from '../config.js';
import { aiProvider } from '../ai.js';
import { bold, dim, green, say } from '../terminal.js';
import { scan } from './scan.js';
import { identify } from './identity.js';
import { plan } from './sections.js';
import { buildIntro, buildSections, writeWithAI } from './write.js';
import { factsMark, merge } from './merge.js';

export async function generate(root, { useAI = true, log = () => {} } = {}) {
  const config = loadConfig(root);
  const readmePath = config.readme.path;
  const file = path.join(root, readmePath);
  if (!path.resolve(file).startsWith(path.resolve(root) + path.sep)) throw new Error('readme.path must be inside the repository');
  const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const facts = scan(root, { readmePath, problemStatement: config.readme.problemStatement });
  // Only what people wrote counts as evidence; our own earlier output must not.
  const handwritten = existing.replace(/<!-- whack:begin [\s\S]*?<!-- whack:end \w+ -->/g, '');
  const id = identify(facts, { category: config.readme.category, existing: handwritten });
  const ids = plan(id, config.readme.sections.exclude);
  const plain = buildSections(facts, id, ids, {});
  const intro = buildIntro(facts, id, null);
  const provider = useAI ? aiProvider() : null;
  // A model words things differently each time. When nothing it would describe has changed, its text is left alone.
  let mark = null;
  if (provider) {
    mark = createHash('sha256').update(JSON.stringify([2, provider.name, intro, plain, facts.problem, facts.repoDescription])).digest('hex').slice(0, 16);
    if (factsMark(existing) === mark) return { file, existing, text: existing, changed: false, id, facts, used: [], kept: 0, owned: [], usedAI: false, unchangedFacts: true };
  }
  const ai = provider ? await writeWithAI(facts, id, handwritten, log) : null;
  const merged = merge(existing, {
    intro: ai ? buildIntro(facts, id, ai) : intro,
    sections: ai ? buildSections(facts, id, ids, { ai }) : plain,
    facts: ai ? mark : null,
  });
  return { file, existing, ...merged, changed: merged.text !== existing, id, facts, usedAI: Boolean(ai) };
}

export async function run(args) {
  const root = repoRoot();
  const result = await generate(root, { log: (m) => say(dim(m)) });
  const { id, facts } = result;
  say(`${bold(id.label)} ${dim(id.why.join(', '))}`);
  if (args.includes('--explain')) {
    say(`Problem statement: ${facts.problemSource ?? 'none found (add PROBLEM_STATEMENT.md)'}`);
    say(`Domain words: ${id.domainWords.join(', ') || 'none'}`);
    say(`Languages: ${facts.languages.join(', ') || 'none'}`);
    say(`Kinds considered: ${id.ranked.map(([k, n]) => `${k} ${n}`).join(', ')}`);
  }
  if (result.unchangedFacts) { say('Nothing the README describes has changed.'); return 0; }
  say(`Generated: ${result.used.join(', ') || 'nothing'}`);
  if (result.kept) say(`Kept ${result.kept} part${result.kept === 1 ? '' : 's'} written by people${result.owned.length ? `, which cover: ${result.owned.join(', ')}` : ''}`);
  if (result.starter) say('Replaced a starter-kit README.');
  if (args.includes('--dry-run')) { process.stdout.write(result.text); return 0; }
  if (args.includes('--check')) {
    say(result.changed ? 'The README is out of date. Run whack readme.' : green('The README is up to date.'));
    return result.changed ? 1 : 0;
  }
  if (result.changed) fs.writeFileSync(result.file, result.text);
  say(result.changed ? green(`Wrote ${path.relative(root, result.file)}`) : green('The README is up to date.'));
  return 0;
}
