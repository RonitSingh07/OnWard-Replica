/** Merges generated sections into a README without changing what people wrote. */

import { createHash } from 'node:crypto';
import { SECTIONS } from './sections.js';

/**
 * Merges generated sections with whatever people wrote.
 * Generated text lives between markers that carry a hash of it. If someone edits that text the hash no longer
 * matches, the markers are removed, and the section is theirs from then on.
 */
const BEGIN = /^<!-- whack:begin (\w+) ([0-9a-f]{8}) -->$/;
const END = /^<!-- whack:end (\w+) -->$/;
const FACTS = /\n*<!-- whack:facts ([0-9a-f]+) -->\n*$/;
export const hash = (text) => createHash('sha256').update(text.trim().replace(/[ \t]+$/gm, '')).digest('hex').slice(0, 8);
export const factsMark = (text) => FACTS.exec(text)?.[1] ?? null;

export const block = (id, body) => `<!-- whack:begin ${id} ${hash(body)} -->\n${body.trim()}\n<!-- whack:end ${id} -->`;

/** Cuts a README into the part before the first "##" heading and its sections. */
export function parse(text) {
  const parts = [{ kind: 'human', id: null, heading: null, lines: [] }];
  let fence = null, managed = null;
  for (const line of text.replace(/\r\n/g, '\n').replace(FACTS, '\n').split('\n')) {
    const mark = /^\s*(```+|~~~+)/.exec(line)?.[1];
    if (mark) { if (!fence) fence = mark; else if (mark[0] === fence[0] && mark.length >= fence.length) fence = null; }
    const begin = !fence && !managed && BEGIN.exec(line);
    const end = managed && END.exec(line);
    if (begin) {
      managed = { kind: 'managed', id: begin[1], hash: begin[2], lines: [] };
      parts.push(managed);
    } else if (end && end[1] === managed.id) {
      managed = null;
      parts.push({ kind: 'human', id: null, heading: null, lines: [] });
    } else if (managed) managed.lines.push(line);
    else {
      const heading = !fence && /^##\s+(.+?)\s*#*$/.exec(line);
      if (heading) parts.push({ kind: 'human', id: null, heading: heading[1], lines: [line] });
      else parts.at(-1).lines.push(line);
    }
  }
  if (managed) managed.kind = 'human'; // a begin marker without its end: keep the text, drop the claim on it
  const out = [];
  for (const p of parts) {
    const body = p.lines.join('\n').trim();
    if (p.kind === 'managed' && hash(body) !== p.hash) out.push({ kind: 'human', heading: /^##\s+(.+)$/m.exec(body)?.[1] ?? null, body, adopted: p.id });
    else if (body || out.length === 0) out.push({ ...p, body });
  }
  return out;
}

const BOILERPLATE = [/Getting Started with Create React App/i, /This template provides a minimal setup to get React working in Vite/i, /This is a \[Next\.js\]\(https:\/\/nextjs\.org/i, /A new Flutter project\./i, /This template should help get you started developing with (Vue|Svelte)/i, /Everything you need to build a Svelte project/i, /This project was generated (with|using) \[Angular CLI\]/i];
/** A starter kit's README says nothing about this project, so it is replaced instead of preserved. */
export const isBoilerplate = (text) => BOILERPLATE.some((re) => re.test(text)) && !/whack:begin/.test(text);

/** Topics a person already covers, from headings of any level. */
export function ownedTopics(parts) {
  const owned = new Set();
  for (const p of parts.filter((x) => x.kind === 'human')) {
    if (p.adopted) owned.add(p.adopted);
    const prose = p.body.replace(/^(```+|~~~+)[\s\S]*?^\1\s*$/gm, '');
    for (const m of prose.matchAll(/^#{2,4}\s+(.+?)\s*#*$/gm)) for (const [id, s] of Object.entries(SECTIONS)) if (s.covers.test(m[1])) owned.add(id);
  }
  return owned;
}

const rankOf = (part, previous) => {
  if (part.kind === 'managed') return SECTIONS[part.id]?.rank ?? previous;
  if (part.adopted && SECTIONS[part.adopted]) return SECTIONS[part.adopted].rank;
  const hit = part.heading && Object.values(SECTIONS).find((s) => s.covers.test(part.heading));
  if (hit) return hit.rank;
  return part.heading && /contribut|acknowledg|credits|team|authors|roadmap|contact/i.test(part.heading) ? Math.max(previous, 90) : previous;
};

/** Returns the new README. Human text keeps its order and its exact wording. */
export function merge(existing, { intro, sections, facts = null }) {
  const starter = isBoilerplate(existing);
  const parts = starter ? [{ kind: 'human', heading: null, body: '' }] : parse(existing);
  const human = parts.filter((p) => p.kind === 'human' && p.body);
  const owned = ownedTopics(human);
  const first = human[0]?.heading === null ? human[0] : null;
  const hasTitle = human.some((p) => /^#\s+\S/m.test(p.body) || /<h1[\s>]/i.test(p.body));
  const bareTitle = first && /^#\s+[^\n]+$/.test(first.body);
  const out = [];
  let rest = human;
  if (first) {
    out.push({ rank: 0, text: first.body });
    rest = human.slice(1);
    // A title alone still needs its introduction, under the person's own title.
    if (bareTitle && intro.body && !owned.has('intro')) out.push({ rank: 1, text: block('intro', intro.body) });
  } else if (!owned.has('intro')) out.push({ rank: 0, text: block('intro', `${hasTitle ? '' : `# ${intro.title}\n\n`}${intro.body}`) });
  let previous = 5;
  for (const p of rest) {
    previous = rankOf(p, previous);
    out.push({ rank: previous, text: p.body });
  }
  const used = [];
  for (const s of sections) {
    if (owned.has(s.id)) continue;
    used.push(s.id);
    const rank = SECTIONS[s.id].rank;
    let at = out.length;
    while (at > 1 && out[at - 1].rank > rank) at -= 1;
    out.splice(at, 0, { rank, text: block(s.id, `## ${s.title}\n\n${s.body}`) });
  }
  return { text: `${out.map((o) => o.text).join('\n\n')}\n${facts ? `\n<!-- whack:facts ${facts} -->\n` : ''}`, used, kept: rest.length + (first ? 1 : 0), owned: [...owned], starter };
}
