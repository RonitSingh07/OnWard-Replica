/** Turns the evidence into a short commit description, with no AI needed. */

import path from 'node:path';
import { stem } from './analyze.js';

const ACRONYMS = new Set(['api', 'url', 'id', 'ui', 'ai', 'ml', 'css', 'html', 'json', 'csv', 'pdf', 'http', 'sql', 'jwt', 'otp', 'upi', 'qr', 'ci', 'db', 'llm', 'rag', 'sms']);

/** googleLogin, google_login and GoogleLoginButton all become words. */
export function words(name) {
  return name
    .replace(/\.[^.]+$/, '')
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[_\-.]+/g, ' ')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (ACRONYMS.has(w) ? w.toUpperCase() : w))
    .join(' ');
}

const join = (list, max = 2) => {
  const shown = list.slice(0, max);
  return list.length > max ? `${shown.slice(0, -1).join(', ')}${shown.length > 1 ? ' and ' : ''}${shown.at(-1)}` : shown.join(' and ');
};
const flat = (files, key) => [...new Set(files.flatMap((f) => f.facts[key] ?? []))];
const GENERIC = /^(index|main|app|__init__|init|mod|lib|page|route|routes|styles?|readme|utils?|helpers?)$/i;

/** A readable name for where a file lives: its own name, or its folder when the name says nothing. */
export function area(file) {
  const name = stem(file.path);
  if (!GENERIC.test(name)) return words(name);
  const dir = path.basename(path.dirname(file.path));
  return dir && dir !== '.' && !/^(src|lib|app|client|server|api|components)$/.test(dir) ? words(dir) : words(name);
}

const biggest = (files) => [...files].sort((a, b) => b.size - a.size)[0];
const VERBISH = /^(get|set|fetch|load|create|make|build|handle|on|use|render|is|has|show|send|save|update|delete|remove|compute|calculate|validate|parse|generate|verify|check|format|draw|run|start|stop|predict|train|evaluate|classify|detect|extract|split|merge|filter|sort|search|find|recommend|upload|download|export|import|sync|convert|apply|connect|schedule|notify|tokenize|embed|summarize|score|rank|login|logout|register|authenticate)\b/;

/** The thing a new symbol is, as a noun phrase: fetchOrders -> order fetching would be clumsy, so keep the verb as an action. */
function feature(names, files) {
  const list = names.map(words);
  const nouns = list.filter((w) => !VERBISH.test(w) && w.length > 2);
  if (nouns.length) return `add ${join(nouns)}`;
  const actions = list.filter((w) => VERBISH.test(w)).map((w) => w.replace(/^(handle|on|use|render|show) /, '')).filter((w) => w.includes(' '));
  if (actions.length) {
    const a = actions[0].replace(/^(get|fetch|load|create|make|build|compute|calculate|generate|run|set) /, '');
    return actions[0] === a ? `add ${a}` : `add ${a}`;
  }
  return list.length ? `add ${join(list)} to ${area(biggest(files))}` : null;
}

const where = (files) => {
  const main = biggest(files);
  const ctx = main.facts.contexts.find((c) => !/^(test|describe)$/.test(c));
  return ctx ? words(ctx) : area(main);
};

const WRITERS = {
  whack(files) {
    const routes = flat(files, 'routes');
    const source = files.filter((f) => ['code', 'ui', 'notebook'].includes(f.kind));
    const fresh = source.filter((f) => f.facts.isNew);
    const exported = (f) => f.facts.newDefs;
    // A new file named after what it holds says it best: GoogleLogin.jsx -> add google login.
    const named = fresh.filter((f) => !GENERIC.test(stem(f.path)));
    if (named.length) {
      const list = [...new Set(named.sort((a, b) => b.size - a.size).map((f) => words(stem(f.path))))];
      if (list.length > 3) {
        const dirs = new Set(named.map((f) => path.dirname(f.path)));
        const dir = path.basename([...dirs][0]);
        if (dirs.size === 1 && !/^(src|\.|lib)$/.test(dir)) return `add ${words(dir)} with ${join(list)}`;
      }
      return `add ${join(list, 2)}`;
    }
    if (routes.length) return `add ${join(routes)} endpoint${routes.length > 1 ? 's' : ''}`;
    const defs = [...new Set(source.sort((a, b) => b.size - a.size).flatMap(exported))];
    const idea = feature(defs, source.length ? source : files);
    if (idea) return idea;
    const pool = source.length ? source : files;
    return pool.some((f) => f.facts.isNew) ? `add ${area(biggest(pool))}` : `extend ${where(pool)}`;
  },
  unbreak(files) {
    const main = biggest(files.filter((f) => !['test', 'docs', 'config', 'generated'].includes(f.kind)).concat()) ?? biggest(files);
    const place = where([main]);
    const guard = main.facts.guards[0];
    if (main.facts.fix === 'await') return `wait for the result in ${place}`;
    if (guard === 'timeouts') return `handle timeouts in ${place}`;
    if (guard === 'errors') return `handle errors in ${place}`;
    if (guard === 'missing') {
      const line = main.added.find((l) => /if\s*\(?\s*(!|not\s)\s*[\w.]+(?![\w.(])|(\w+)\s*(===?|is)\s*(null|undefined|None)|\w+\s*\?\./.test(l)) ?? '';
      const subject = /(?:!|not\s+)([\w.]+)(?![\w.(])|(\w+)\s*(?:===?|is)\s*(?:null|undefined|None)|([\w.]+)\s*\?\./.exec(line);
      const raw = (subject?.[1] ?? subject?.[2] ?? subject?.[3] ?? '').split('.').pop();
      return raw && !/^(has|get|includes|length|is|test)$/.test(raw) && raw.length > 2 ? `handle missing ${words(raw)} in ${place}` : `handle missing values in ${place}`;
    }
    if (guard === 'cleanup') return `clean up after ${place}`;
    if (guard === 'input') return `validate input in ${place}`;
    if (main.facts.fix === 'comparison') return `correct condition in ${place}`;
    if (main.facts.fix === 'value') {
      const name = /\b(\w*(?:timeout|limit|max|min|delay|port|retries)\w*)/i.exec(main.facts.pairs.map((p) => p[1]).join(' '))?.[1];
      return `correct ${name ? words(name) : 'limit'} in ${area(main)}`;
    }
    return `correct ${place}`;
  },
  polish(files) {
    const looks = files.filter((f) => ['style', 'ui', 'asset'].includes(f.kind));
    const main = biggest(looks.length ? looks : files);
    if (main.kind === 'asset') return `${main.facts.isNew ? 'add' : 'update'} ${area(main)} image`;
    const restyled = main.kind === 'style' || main.added.some((l) => /class(Name)?=|style=/.test(l));
    const theme = flat(looks, 'themes')[0] ?? (restyled ? 'layout' : 'content');
    return `${main.facts.isNew && main.kind === 'style' ? 'style' : 'improve'} ${area(main)}${main.facts.isNew && main.kind === 'style' ? '' : ` ${theme}`}`;
  },
  brainwave(files) {
    const main = biggest(files.filter((f) => f.facts.libs.length || ['notebook', 'model', 'prompt'].includes(f.kind))) ?? biggest(files);
    if (main.kind === 'model') return `${main.facts.isNew ? 'add' : 'update'} ${area(main)} model`;
    if (main.kind === 'prompt') return `${main.facts.isNew ? 'add' : 'refine'} ${area(main)} prompt`;
    const name = area(main);
    const what = /model|pipeline|classifier|predict|train|agent|rag|embedding|recommend|detect|assistant|chat/i.test(name) ? name : main.facts.newDefs.length ? words(main.facts.newDefs.find((d) => !/^(main|load|read)/.test(d)) ?? main.facts.newDefs[0]) : name;
    const lib = main.facts.libs[0]?.replace(/^@/, '');
    const body = main.added.join('\n');
    const model = /\b(RandomForest\w*|LogisticRegression|LinearRegression|KMeans|XGB\w+|SVC|LSTM|ResNet\w*|BERT|YOLO)\b/.exec(body)?.[1];
    const verb = main.facts.isNew || main.facts.newDefs.length ? 'implement' : 'improve';
    if (model) return `${verb} ${what} with ${model.replace(/(Classifier|Regressor)$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()}`;
    const brand = lib && /openai|anthropic|genai|generative-ai|langchain|groq|ollama|huggingface|transformers/.exec(lib)?.[0];
    const label = { genai: 'Gemini', 'generative-ai': 'Gemini', openai: 'OpenAI', anthropic: 'Claude', langchain: 'LangChain', groq: 'Groq', ollama: 'Ollama', huggingface: 'Hugging Face', transformers: 'transformers' }[brand];
    return `${verb} ${what}${label ? ` using ${label}` : ''}`;
  },
  experiment(files) {
    const main = biggest(files);
    const name = area(main).replace(/\b(prototype|experiment|poc|spike)s?\b/g, '').trim();
    return `${main.facts.isNew ? 'prototype' : 'iterate on'} ${name || where(files)}`;
  },
  scribble(files) {
    const docs = files.filter((f) => f.kind === 'docs');
    if (!docs.length) return `document ${words(files.map((f) => f.facts.documented).find(Boolean) ?? '') || where(files)}`;
    const main = biggest(docs);
    const name = stem(main.path);
    if (main.facts.isGone) return `remove ${words(name)}`;
    const section = main.facts.headings[0] ?? main.facts.contexts.find((c) => c.length < 40);
    const label = /^readme$/i.test(name) ? 'readme' : words(name);
    if (main.facts.isNew) return /^readme$/i.test(name) ? 'add readme' : `add ${label} ${/guide|docs?|notes|license|changelog|contributing/i.test(name) ? '' : 'documentation'}`;
    if (section && /install|set ?up|getting started/i.test(section)) return 'update installation guide';
    if (section && words(section) !== label && /^[\w ,/&'-]+$/.test(section)) return `update ${section.toLowerCase()} section in ${label}`;
    return `update ${label}`;
  },
  tune(files) {
    const main = biggest(files.filter((f) => f.facts.perf.length)) ?? biggest(files);
    const verb = main.facts.perf[0];
    const place = main.facts.perfPlace ? words(main.facts.perfPlace) : where([main]);
    if (verb === 'index') {
      const target = /\bON\s+["`]?(\w+)/i.exec(main.added.join('\n'))?.[1];
      return `add database index for ${target ? words(target) : area(main)}`;
    }
    return verb ? `${verb} ${place}` : `speed up ${place}`;
  },
  checkpoint(files) {
    const tests = files.filter((f) => f.kind === 'test');
    if (!tests.length) return `validate ${where(files)}`;
    const names = [...new Set(tests.sort((a, b) => b.size - a.size).map(area))];
    const fresh = tests.some((f) => f.facts.isNew || f.facts.tests?.length);
    return `${fresh ? 'add' : 'update'} ${join(names)} tests`;
  },
  blueprint(files) {
    const renames = files.filter((f) => f.status === 'R');
    if (renames.length && renames.length >= files.length / 2) {
      const r = renames[0];
      const sameName = path.basename(r.path) === path.basename(r.oldPath);
      const to = path.basename(path.dirname(r.path));
      if (renames.length > 1) return `reorganize ${words(to) || 'project'} files`;
      return sameName ? `move ${words(stem(r.path))} into ${words(to) || 'root'}` : `rename ${words(stem(r.oldPath))} to ${words(stem(r.path))}`;
    }
    const gone = files.filter((f) => f.facts.isGone);
    if (gone.length && gone.length >= files.length / 2) return gone.length > 2 ? `remove unused ${words(path.basename(path.dirname(gone[0].path))) || 'project'} files` : `remove ${join(gone.map((f) => words(stem(f.path))))}`;
    if (files.every((f) => f.facts.formatOnly)) return `reformat ${join(files.map(area))}`;
    const config = files.filter((f) => f.kind === 'config');
    const code = files.filter((f) => ['code', 'ui'].includes(f.kind));
    if (config.length && !code.length) {
      const added = config.flatMap((f) => f.facts.deps?.added ?? []);
      const removed = config.flatMap((f) => f.facts.deps?.removed ?? []);
      const bumped = config.flatMap((f) => f.facts.deps?.bumped ?? []);
      if (config.some((f) => f.facts.isNew && /^(package\.json|pyproject\.toml|Cargo\.toml|go\.mod)$/.test(path.basename(f.path)))) return 'set up project';
      if (added.length) return `add ${join(added, 3)} ${added.length > 1 ? 'dependencies' : 'dependency'}`;
      if (removed.length) return `remove ${join(removed, 3)} ${removed.length > 1 ? 'dependencies' : 'dependency'}`;
      if (bumped.length) return `upgrade ${join(bumped, 3)}`;
      const main = biggest(config);
      if (/\.github\/workflows\//.test(main.path)) return `${main.facts.isNew ? 'add' : 'update'} ${words(stem(main.path))} workflow`;
      const base = path.basename(main.path);
      return `${main.facts.isNew ? 'add' : 'update'} ${base.startsWith('.') ? base.slice(1) : words(base)} configuration`;
    }
    const pool = code.length ? code : files;
    const renamed = pool.find((f) => f.facts.goneDefs.length && f.facts.newDefs.length);
    if (renamed && renamed.facts.goneDefs.length === renamed.facts.newDefs.length) return `rename ${words(renamed.facts.goneDefs[0])} to ${words(renamed.facts.newDefs[0])}`;
    const target = pool.find((f) => f.facts.isNew && f.facts.newDefs.length);
    const moved = target && pool.find((f) => f !== target && f.facts.goneDefs.some((d) => target.facts.newDefs.includes(d)));
    if (moved) return `extract ${words(moved.facts.goneDefs.find((d) => target.facts.newDefs.includes(d)))} from ${area(moved)}`;
    const removedOnly = pool.find((f) => f.facts.goneDefs.length && !f.facts.newDefs.length);
    if (removedOnly) return `remove ${join(removedOnly.facts.goneDefs.map(words))}`;
    return `restructure ${where(pool)}`;
  },
};

/** Writes a short, imperative description of what changed. Same input, same words. */
export function describe(type, files) {
  const usable = files.filter((f) => f.kind !== 'generated');
  const text = WRITERS[type](usable.length ? usable : files);
  return text.replace(/\b(\w+) \1\b/g, '$1').replace(/\s+/g, ' ').trim().replace(/( (to|of|for|from|with|in|on|and|by))+$/, '');
}
