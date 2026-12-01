/** Combines the file scores into one commit type and spots changes that belong in separate commits. */

import path from 'node:path';
import { PREFIXES } from '../convention.js';
import { analyzeFile, isLockfile, stem } from './analyze.js';
import { stagedText } from './diff.js';
import { describe } from './describe.js';

const SUPPORT = new Set(['test', 'docs', 'config', 'asset', 'settings', 'generated', 'other', 'data']);
const BRANCH_HINTS = [
  [/(^|[/-])(feat|feature)([/-]|$)/, 'whack'], [/(^|[/-])(fix|bugfix|hotfix|bug)([/-]|$)/, 'unbreak'], [/(^|[/-])(docs?)([/-]|$)/, 'scribble'],
  [/(^|[/-])(refactor|chore)([/-]|$)/, 'blueprint'], [/(^|[/-])(perf|tune)([/-]|$)/, 'tune'], [/(^|[/-])(ui|style|design|polish)([/-]|$)/, 'polish'],
  [/(^|[/-])(experiment|spike|poc)([/-]|$)/, 'experiment'], [/(^|[/-])(ai|ml|brainwave)([/-]|$)/, 'brainwave'], [/(^|[/-])tests?([/-]|$)/, 'checkpoint'],
];

const weigh = (file) => Math.log2(2 + Math.min(file.size, 400));
const topType = (scores) => PREFIXES.reduce((best, t) => ((scores[t] ?? 0) > (scores[best] ?? 0) ? t : best), PREFIXES[0]);

/**
 * Adds up what each file says. A file's scores are shares of its own total, so one long file cannot drown out
 * the rest. Tests, docs and setup files step back when real code changed with them: a feature with tests is a feature.
 */
export function combine(files, branch = '') {
  const hasPrimary = files.some((f) => !SUPPORT.has(f.kind) && Object.keys(f.scores).length);
  // A change that rewrites a lot of tests or docs around a tiny code edit keeps more of its own identity.
  const totals = {};
  const evidence = [];
  let mass = 0;
  for (const file of files) {
    const sum = Object.values(file.scores).reduce((a, b) => a + b, 0);
    if (!sum) continue;
    const factor = hasPrimary && SUPPORT.has(file.kind) ? 0.12 : 1;
    const weight = weigh(file) * factor;
    mass += weight;
    for (const [type, points] of Object.entries(file.scores)) totals[type] = (totals[type] ?? 0) + weight * (points / sum);
    for (const e of file.evidence) evidence.push({ ...e, file: file.path, points: e.points * weight });
  }
  const hint = BRANCH_HINTS.find(([re]) => re.test(branch));
  if (hint && mass) {
    totals[hint[1]] = (totals[hint[1]] ?? 0) + mass * 0.12;
    evidence.push({ type: hint[1], points: mass * 0.12, why: `branch is named ${branch}` });
    mass *= 1.12;
  }
  const ranked = PREFIXES.map((type) => ({ type, share: mass ? (totals[type] ?? 0) / mass : 0 }))
    .filter((r) => r.share > 0.02)
    .sort((a, b) => b.share - a.share);
  return { ranked, evidence: evidence.sort((a, b) => b.points - a.points) };
}

/* ---------- separate concerns ---------- */

const mentions = (file, words) => {
  const body = file.added.join('\n');
  return words.some((w) => w.length > 3 && new RegExp(`(^|[^\\w])${w.replace(/[^\w]/g, '\\$&')}([^\\w]|$)`).test(body));
};
const cssClasses = (file) => file.added.flatMap((l) => [...l.matchAll(/\.([a-zA-Z][\w-]+)/g)].map((m) => m[1]));
const GENERIC_STEM = /^(index|main|app|init|__init__|utils?|helpers?|types?|constants?|config|styles?|global|mod|lib|package|readme)$/i;

function related(a, b) {
  const names = (f) => [...f.facts.newDefs, ...f.facts.goneDefs, ...(f.kind === 'style' ? cssClasses(f) : []), ...(GENERIC_STEM.test(stem(f.path)) ? [] : [stem(f.path)])];
  if (stem(a.path) === stem(b.path) && !GENERIC_STEM.test(stem(a.path))) return true;
  if (mentions(b, names(a)) || mentions(a, names(b))) return true;
  // Two files in the same feature folder, at least two levels deep, belong together.
  const dir = path.dirname(a.path);
  return dir === path.dirname(b.path) && dir.split('/').length >= 3 && topType(a.scores) === topType(b.scores);
}

/** Splits files into groups that could each be their own commit. */
export function concerns(files) {
  const real = files.filter((f) => Object.keys(f.scores).length);
  const primary = real.filter((f) => !SUPPORT.has(f.kind));
  const support = real.filter((f) => SUPPORT.has(f.kind));
  const groups = [];
  const seed = primary.length ? primary : support;
  for (const file of [...seed].sort((a, b) => weigh(b) - weigh(a))) {
    const matches = groups.filter((g) => g.files.some((f) => related(f, file)));
    const sameType = groups.filter((g) => !matches.includes(g) && g.type === topType(file.scores));
    const home = matches[0] ?? sameType[0];
    if (!home) { groups.push({ type: topType(file.scores), files: [file] }); continue; }
    home.files.push(file);
    for (const g of matches.slice(1)) { home.files.push(...g.files); groups.splice(groups.indexOf(g), 1); }
    home.type = combine(home.files).ranked[0].type;
  }
  if (primary.length) {
    for (const file of support) {
      const score = (g) => g.files.filter((f) => related(f, file)).length;
      const owner = groups.reduce((best, g) => (score(g) > score(best) ? g : best), groups[0]);
      const linked = score(owner) > 0;
      // Docs, tests or setup unrelated to the code, and at least as large, are a concern of their own.
      const codeSize = groups.reduce((n, g) => n + g.files.reduce((m, f) => m + (SUPPORT.has(f.kind) ? 0 : f.size), 0), 0);
      if (!linked && ['docs', 'test'].includes(file.kind) && file.size >= 8 && file.size > codeSize) {
        const own = groups.find((g) => g.type === topType(file.scores) && g.files.every((f) => SUPPORT.has(f.kind)));
        if (own) own.files.push(file); else groups.push({ type: topType(file.scores), files: [file] });
      } else owner.files.push(file);
    }
  }
  return groups;
}

/** Code that left one file and arrived in another was extracted, not invented. */
function markMoves(files) {
  for (const to of files) {
    if (!to.facts.newDefs.length) continue;
    const from = files.find((f) => f !== to && f.facts.goneDefs.length && to.facts.newDefs.filter((d) => f.facts.goneDefs.includes(d)).length >= to.facts.newDefs.length / 2);
    if (!from) continue;
    for (const f of [to, from]) {
      f.scores = { blueprint: 8, ...(f.scores.brainwave ? { brainwave: 1 } : {}) };
      f.evidence = [{ type: 'blueprint', points: 8, why: `moves ${to.facts.newDefs[0]} out of ${from.path}` }];
    }
  }
}

/* ---------- the whole commit ---------- */

export function classify(changes, { cwd = process.cwd(), branch = '', threshold = 0.5, read = (p) => stagedText(p, cwd) } = {}) {
  const files = changes.map((c) => analyzeFile(c, c.binary || c.status === 'D' ? '' : read(c.path)));
  markMoves(files);
  const { ranked, evidence } = combine(files, branch);
  if (!ranked.length) {
    const lockOnly = files.length > 0 && files.every((f) => isLockfile(f.path));
    const description = lockOnly ? 'update locked dependencies' : describe('blueprint', files);
    return {
      type: 'blueprint', confidence: lockOnly ? 0.8 : 0.2, ambiguous: !lockOnly, mixed: false, groups: [], evidence: [], files, description,
      suggestions: [{ type: 'blueprint', share: 1, description }],
    };
  }
  let groups = concerns(files);
  const generated = files.filter((f) => !Object.keys(f.scores).length);
  if (groups.length && generated.length) (groups.find((g) => g.files.some((f) => f.kind === 'config')) ?? groups[0]).files.push(...generated);
  groups = groups
    .map((g) => {
      const c = combine(g.files);
      return { type: c.ranked[0].type, files: g.files, weight: g.files.reduce((n, f) => n + weigh(f), 0) };
    })
    .sort((a, b) => b.weight - a.weight)
    .map((g) => ({ ...g, paths: g.files.flatMap((f) => [f.path, f.oldPath].filter(Boolean)), description: describe(g.type, g.files) }));
  // Small side edits travel with the main change. Only sizeable groups of a different type are worth splitting.
  const all = groups.reduce((n, g) => n + g.weight, 0);
  for (const g of groups.slice(1).filter((x) => x.weight < all * 0.2)) {
    groups.splice(groups.indexOf(g), 1);
    const home = groups.find((x) => x.type === g.type) ?? groups[0];
    home.files.push(...g.files);
    home.weight += g.weight;
    home.paths.push(...g.paths);
  }
  for (const g of groups) {
    g.type = combine(g.files).ranked[0].type;
    g.description = describe(g.type, g.files);
  }
  const mixed = new Set(groups.map((g) => g.type)).size > 1;
  const [first, second] = ranked;
  // Confidence needs both a large share and a clear lead.
  const confidence = Math.min(0.99, 0.5 * first.share + 0.5 * (first.share / (first.share + (second?.share ?? 0))));
  const suggestions = ranked.slice(0, 3).map((r) => ({ ...r, description: describe(r.type, files) }));
  return {
    type: first.type, description: suggestions[0].description, confidence, mixed, groups, evidence, files, suggestions,
    ambiguous: confidence < threshold || (second && first.share - second.share < 0.12),
  };
}
