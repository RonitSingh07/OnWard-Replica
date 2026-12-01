/** Scores each staged file against the nine wHACKiest commit types and records the evidence. */

import path from 'node:path';

const CODE = /\.(m?[jt]sx?|c[jt]s|py|java|kt|kts|swift|dart|go|rs|rb|php|c|cc|cpp|h|hpp|cs|scala|ex|exs|lua|r|jl|sol|ino|sh|bash|sql|vue|svelte|html?|ipynb|gd|zig)$/i;
const GENERATED = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|poetry\.lock|Pipfile\.lock|uv\.lock|Cargo\.lock|go\.sum|Gemfile\.lock|composer\.lock|pubspec\.lock)$|^\.whack\/|(^|\/)(dist|build|node_modules|vendor|__pycache__|coverage|\.next)\/|\.min\.(js|css)$|\.map$/;
const LOCK = /(^|\/)(package-lock\.json|[^/]+\.lock|pnpm-lock\.yaml|go\.sum|bun\.lockb)$/;
const TEST = /(^|\/)(tests?|__tests__|spec|specs|e2e|cypress|fixtures|__mocks__)\/|[._-](test|spec|e2e)\.[a-z]+$|(^|\/)(test_[^/]+|[^/]+_test|conftest)\.(py|go|rb|dart)$|Tests?\.(java|kt|cs|swift)$/;
const MODEL_FILE = /\.(pkl|joblib|h5|keras|onnx|pt|pth|safetensors|tflite|gguf)$/i;
const DOC = /\.(md|mdx|rst|adoc|txt)$/i;
const CONFIG = /(^|\/)(package\.json|requirements[^/]*\.txt|pyproject\.toml|setup\.(py|cfg)|Pipfile|Cargo\.toml|go\.mod|pom\.xml|build\.gradle(\.kts)?|pubspec\.yaml|Gemfile|composer\.json|Dockerfile[^/]*|docker-compose[^/]*|Makefile|\.gitignore|\.dockerignore|\.editorconfig|\.gitattributes|\.env\.example|tsconfig[^/]*\.json|jsconfig\.json|[^/]+\.config\.(m?[jt]s|cjs)|\.(eslintrc|prettierrc|babelrc)[^/]*|render\.yaml|vercel\.json|netlify\.toml|fly\.toml|Procfile)$|^\.github\/(workflows|actions)\/|^\.circleci\/|^\.gitlab-ci|\.(tf|tfvars)$/;
const STYLE = /\.(css|scss|sass|less|styl)$/i;
const EXPERIMENT = /(^|\/)(experiments?|prototypes?|poc|spikes?|playground|scratch)(\/|[._-])|(^|\/)(poc|spike|prototype|experiment)[._-]/i;
const UI = /\.(jsx|tsx|vue|svelte|html?)$/i;
const ML_PATH = /(^|\/)(models?\/.*\.(py|ipynb)|ml|ai|llm|prompts|notebooks?|training|inference|rag|agents?)(\/|\.)/i;

export function kindOf(file) {
  const p = file.path;
  // Dependency lists such as requirements.txt look like text files, so this check comes before documentation.
  if (GENERATED.test(p)) return 'generated';
  if (TEST.test(p)) return 'test';
  if (MODEL_FILE.test(p)) return 'model';
  if (CONFIG.test(p)) return 'config';
  if (/(^|\/)(prompts?)\/.*\.(md|txt|ya?ml|json)$/i.test(p)) return 'prompt';
  if (DOC.test(p) || /(^|\/)(LICENSE|CONTRIBUTING|CHANGELOG|AUTHORS)$/i.test(p)) return 'docs';
  if (STYLE.test(p)) return 'style';
  if (/\.ipynb$/i.test(p)) return 'notebook';
  if (UI.test(p)) return 'ui';
  if (CODE.test(p)) return 'code';
  if (/\.(png|jpe?g|gif|svg|webp|ico|woff2?|ttf|otf|mp4|mp3)$/i.test(p)) return 'asset';
  if (/\.(csv|tsv|parquet|jsonl)$/i.test(p)) return 'data';
  if (/\.(json|ya?ml|toml|ini|xml)$/i.test(p)) return 'settings';
  return 'other';
}

/* ---------- reading code ---------- */

const KEYWORDS = new Set('if for while switch catch return function else do try with new typeof await async constructor super require import export default render main init setup self this'.split(' '));

const DEFINITIONS = [
  /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s+([A-Za-z_$][\w$]*)/,
  /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(?:public\s+|final\s+|data\s+|sealed\s+)*(?:class|interface|struct|enum|trait|protocol|contract|object)\s+([A-Za-z_]\w*)/,
  /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/,
  /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:function|React\.memo|memo|forwardRef|styled|createContext|z\.object)\b/,
  /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)/,
  /^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)/,
  /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/,
  /^\s*(?:(?:public|private|protected|static|final|override|suspend|virtual|async|internal|inline|open)\s+)+[\w<>[\],.?\s]*?\b([A-Za-z_]\w*)\s*\([^;]*\)\s*(?:throws [\w, ]+)?[{:]?\s*$/,
  /^\s*fun\s+(?:<[^>]+>\s*)?([A-Za-z_]\w*)\s*\(/,
  /^\s{2,}(?:async\s+|static\s+)*([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{\s*$/,
  /^\s*function\s+([A-Za-z_]\w*)\s*\(/,
  /^\s*CREATE\s+(?:TABLE|VIEW|FUNCTION|PROCEDURE|TRIGGER)\s+(?:IF NOT EXISTS\s+)?["`]?([A-Za-z_]\w*)/i,
  /^\s*(?:void|int|float|double|bool|char|String|auto|std::\w+)\s+\*?([A-Za-z_]\w*)\s*\([^;]*\)\s*\{?\s*$/,
];

export function definitionIn(line) {
  for (const re of DEFINITIONS) {
    const name = re.exec(line)?.[1];
    if (name && !KEYWORDS.has(name)) return name;
  }
  return null;
}

const uniq = (list) => [...new Set(list)];
const definitions = (lines) => uniq(lines.map(definitionIn).filter(Boolean));

export function routeIn(line) {
  let m = /\b(?:app|router|server|api|fastify|routes?|\w+Router)\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)/i.exec(line);
  if (m && m[2].startsWith('/')) return `${m[1].toUpperCase()} ${m[2]}`;
  m = /^\s*@(?:app|router|api|bp|\w+_bp|blueprint|\w+_router)\.(get|post|put|patch|delete|route)\(\s*['"]([^'"]+)/i.exec(line);
  if (m) return `${m[1].toLowerCase() === 'route' ? (/methods=\[\s*['"](\w+)/.exec(line)?.[1] ?? 'GET') : m[1].toUpperCase()} ${m[2]}`;
  m = /^\s*@(Get|Post|Put|Patch|Delete)Mapping\(\s*(?:value\s*=\s*)?"([^"]+)/.exec(line);
  return m ? `${m[1].toUpperCase()} ${m[2]}` : null;
}

const isComment = (line, ext) => {
  const t = line.trim();
  if (/^(\/\/|\/\*|\*\/|\*(\s|$)|<!--|-->|\{\/\*)/.test(t)) return true;
  if (/\.(py|rb|sh|bash|r|jl|ya?ml|ex|exs)$/i.test(ext)) return /^#(?!!)/.test(t) || /^("""|''')[^"']*("""|''')?$/.test(t);
  return /\.sql$|\.lua$/i.test(ext) && t.startsWith('--');
};

const tokens = (lines) => lines.join('\n').match(/[A-Za-z_$][\w$]*|\d+(?:\.\d+)?|[^\s\w]/g) ?? [];

/** How much of two token bags overlaps, from 0 to 1. High overlap means code moved rather than changed. */
function overlap(a, b) {
  if (!a.length || !b.length) return 0;
  const count = new Map();
  for (const t of a) count.set(t, (count.get(t) ?? 0) + 1);
  let shared = 0;
  for (const t of b) {
    const left = count.get(t) ?? 0;
    if (left) { shared += 1; count.set(t, left - 1); }
  }
  return (2 * shared) / (a.length + b.length);
}

/* ---------- signals ---------- */

const ML_LIB = /(?:^|\s)(?:import|from)\s+.*?\b(sklearn|torch|tensorflow|keras|transformers|xgboost|lightgbm|catboost|openai|anthropic|langchain\w*|llama_index|sentence_transformers|spacy|nltk|ultralytics|mediapipe|diffusers|faiss|chromadb|google\.generativeai|google\.genai|cohere|groq|ollama)\b|(?:from\s+|require\(|import\()\s*['"](openai|@google\/genai|@google\/generative-ai|@anthropic-ai\/sdk|langchain|@langchain\/[\w-]+|@tensorflow\/[\w-]+|@huggingface\/[\w-]+|@xenova\/transformers|ai|@ai-sdk\/[\w-]+|brain\.js|ml5|onnxruntime-\w+|ollama|groq-sdk)['"]/;
const ML_CALL = /\.(fit|fit_transform|predict|predict_proba|fine_tune)\(|\b(train_test_split|RandomForest\w*|LogisticRegression|LinearRegression|KMeans|XGB\w+|SVC|nn\.Module|nn\.Linear|AutoModel\w*|AutoTokenizer|pipeline\(['"]|cross_val_score|accuracy_score|f1_score|confusion_matrix|generateContent|chat\.completions|embeddings?\.create|messages\.create|cosine_similarity|Sequential\(\[|loss\.backward|optimizer\.step)\b/;
const PERF = [
  [/\b(lru_cache|useMemo|useCallback|React\.memo|memoize\w*|functools\.cache)\b|\bmemo\(/, 'memoizes repeated work', 'memoize'],
  [/\b\w*cache\w*\s*(\.|=|\()|\bnew LRU|redis\.(get|set)|setex\(/i, 'adds caching', 'cache'],
  [/Promise\.all(Settled)?\(|asyncio\.gather|ThreadPoolExecutor|ProcessPoolExecutor|errgroup|sync\.WaitGroup|parallelStream|par_iter/, 'runs work in parallel', 'parallelize'],
  [/\b(debounce|throttle)\(/, 'limits how often work runs', 'debounce'],
  [/React\.lazy|\blazy\(\s*\(\)\s*=>\s*import|loading=["']lazy|IntersectionObserver/, 'loads on demand', 'lazy load'],
  [/CREATE (UNIQUE )?INDEX|createIndex\(|\.index\(\s*\{|db_index=True|add_index/i, 'adds a database index', 'index'],
  [/\b(bulk_create|insertMany|bulkWrite|executemany|bulkCreate|select_related|prefetch_related|\.lean\(\))/, 'reduces database round trips', 'batch queries in'],
  [/\b(compression|gzip|brotli)\(/, 'compresses responses', 'compress'],
];
const GUARD = [
  [/\b(retry|retries|timeout|AbortSignal|AbortController|backoff)\b/i, 'handles timeouts or retries', 'timeouts'],
  [/\bif\s*\(?\s*(!|not\s)\s*[\w.$[\]]+|(===?|!==?)\s*(null|undefined)\b|\bis (not )?None\b|\?\?|\w\?\.\w|== nil|\.isEmpty\(\)|hasOwnProperty|\.length\s*===?\s*0/, 'adds a missing-value check', 'missing'],
  [/\bcatch\s*[({]|^\s*except\b|\.catch\(|\brescue\b|if err != nil|raise_for_status|finally\b/, 'adds error handling', 'errors'],
  [/\b(clearTimeout|clearInterval|removeEventListener|\.close\(\)|\.unsubscribe\(\)|cleanup)\b/, 'releases a leaked resource', 'cleanup'],
  [/\b(sanitize\w*|escape\w*|encodeURIComponent|parameterized|Number\.isNaN|isNaN|parseInt\(|clamp\()/, 'validates input', 'input'],
];
const FIX_WORD = /\b(fix(es|ed)?|bug|hotfix|regression|crash(es)?|off.by.one|race condition|workaround|no longer)\b/i;
const FEATURE_USE = /\b(useState|useReducer|useEffect|useQuery|useMutation|fetch\(|axios|onClick|onSubmit|onChange|v-on|@click|addEventListener|createContext|<Route|router\.push|navigate\()/;
const VISUAL = /\b(className|class|style|:class|tw|sx)\s*=|^\s*<\/?[A-Za-z][\w.-]*(\s|>|\/)|^\s*[A-Z][\w ,.'!?-]{3,}\s*$|^\s*(<\/|\/?>|\)|\(|\};?)\s*;?$|<(svg|path|img|icon)/i;

const CSS_GROUPS = [
  ['layout', /^\s*(display|flex|grid|gap|align-|justify-|position|top|left|right|bottom|float|width|height|max-|min-|margin|padding|overflow|z-index|inset|place-)/],
  ['colors', /^\s*(color|background|border-color|fill|stroke|--[\w-]*(color|bg|accent|ink|text)[\w-]*)/],
  ['typography', /^\s*(font|line-height|letter-spacing|text-)/],
  ['animations', /^\s*(transition|animation|transform|@keyframes|opacity)/],
  ['borders and shadows', /^\s*(border|box-shadow|outline|filter|backdrop)/],
  ['responsive layout', /^\s*@(media|container)/],
];

function cssThemes(lines) {
  const tally = CSS_GROUPS.map(([name, re]) => [name, lines.filter((l) => re.test(l)).length]);
  return tally.filter(([, n]) => n).sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

/** Pairs removed and added lines within one hunk that are small edits of each other. */
function replacedPairs(file) {
  const pairs = [];
  for (const hunk of file.hunks) {
    let removed = [], added = [];
    const flush = () => {
      for (let i = 0; i < Math.min(removed.length, added.length); i++) {
        if (overlap(tokens([removed[i]]), tokens([added[i]])) >= 0.5) pairs.push([removed[i].trim(), added[i].trim(), hunk]);
      }
      removed = []; added = [];
    };
    for (const l of hunk.lines) {
      if (l.op === '-') { if (added.length) flush(); removed.push(l.text); }
      else if (l.op === '+') added.push(l.text);
      else flush();
    }
    flush();
  }
  return pairs;
}

const COMPARATORS = /(===?|!==?|<=?|>=?|&&|\|\||\band\b|\bor\b|[+-]\s*1\b)/g;

/** The named block a hunk sits in, read from the file itself, or from git's hunk header. */
export function enclosing(hunk, text, p) {
  const lines = text ? text.split('\n') : [];
  const firstChange = hunk.start + Math.max(0, hunk.lines.findIndex((l) => l.op !== ' '));
  for (let i = Math.min(firstChange, lines.length) - 1; i >= 0; i--) {
    if (DOC.test(p)) {
      const heading = /^#{1,6}\s+(.+?)\s*#*$/.exec(lines[i]);
      if (heading) return heading[1].replace(/[`*_]/g, '');
    } else {
      const name = definitionIn(lines[i]);
      if (name) return name;
    }
  }
  return DOC.test(p) ? null : definitionIn(hunk.context);
}

/** The function a matching added line belongs to. A decorator belongs to the function right after it. */
function placeOf(file, re, text) {
  for (const h of file.hunks) {
    const at = h.lines.findIndex((l) => l.op === '+' && re.test(l.text) && !/^\s*(import|from)\b|require\(/.test(l.text));
    if (at < 0) continue;
    if (/^\s*@/.test(h.lines[at].text)) return h.lines.slice(at).map((l) => definitionIn(l.text)).find(Boolean) ?? null;
    const before = h.lines.slice(0, at + 1).filter((l) => l.op !== '-').map((l) => definitionIn(l.text)).filter(Boolean).pop();
    return before ?? enclosing(h, text, file.path);
  }
  return null;
}

/** Scores one file against every commit type and records why. */
export function analyzeFile(file, text = '') {
  const kind = kindOf(file);
  const scores = {};
  const evidence = [];
  const add = (type, points, why) => {
    if (points <= 0) return;
    scores[type] = (scores[type] ?? 0) + points;
    if (why) evidence.push({ type, points, why });
  };
  const isCode = (l) => l.trim() && !isComment(l, file.path);
  const added = file.added.filter(isCode);
  const removed = file.removed.filter(isCode);
  const changed = added.length + removed.length;
  const oldDefs = definitions(removed);
  const newDefs = definitions(added).filter((d) => !oldDefs.includes(d));
  const goneDefs = oldDefs.filter((d) => !definitions(added).includes(d));
  const oldRoutes = removed.map(routeIn).filter(Boolean);
  const routes = uniq(added.map(routeIn).filter(Boolean)).filter((r) => !oldRoutes.includes(r));
  const facts = {
    kind, newDefs, goneDefs, routes, themes: [], perf: [], guards: [], libs: [], headings: [], pairs: [],
    contexts: uniq(file.hunks.map((h) => enclosing(h, text, file.path)).filter(Boolean)),
    commentsOnly: false, formatOnly: false, isNew: file.status === 'A', isGone: file.status === 'D',
  };
  const result = () => ({ ...file, kind, scores, evidence, facts, size: changed || file.added.length + file.removed.length });

  if (kind === 'generated') return result();
  if (file.status === 'D') { add('blueprint', 2, 'removes a file'); return result(); }
  if (file.status === 'R' && changed < 4) { add('blueprint', 3, 'moves or renames a file'); return result(); }

  if (kind === 'docs') {
    facts.headings = uniq(file.added.map((l) => /^#{1,6}\s+(.+?)\s*#*$/.exec(l)?.[1]?.replace(/[`*_]/g, '')).filter(Boolean));
    add('scribble', 4, 'changes documentation');
    return result();
  }
  if (kind === 'test') {
    facts.tests = uniq(file.added.map((l) => /\b(?:it|test|describe)(?:\.\w+)?\(\s*['"`]([^'"`]+)/.exec(l)?.[1] ?? /^\s*(?:async )?def (test_\w+)/.exec(l)?.[1] ?? /^\s*func (Test\w+)/.exec(l)?.[1]).filter(Boolean));
    add('checkpoint', 4, facts.tests.length ? `adds ${facts.tests.length} test${facts.tests.length > 1 ? 's' : ''}` : 'changes tests');
    return result();
  }
  if (kind === 'model' || kind === 'prompt') { add('brainwave', 4, kind === 'model' ? 'changes a trained model file' : 'changes an AI prompt'); return result(); }
  if (EXPERIMENT.test(file.path)) add('experiment', 12, 'sits in an experiment or prototype path');
  else if (file.added.some((l) => isComment(l, file.path) && /\b(prototype|experiment(al)?|proof of concept|spike|quick try|throwaway)\b/i.test(l))) add('experiment', 10, 'is marked as an experiment in a comment');

  if (kind === 'config') {
    facts.deps = dependencyChanges(file);
    const ml = facts.deps.added.filter((d) => /^(torch|tensorflow|scikit-learn|transformers|openai|langchain|keras|xgboost|@google\/genai|anthropic)/.test(d));
    if (ml.length) add('brainwave', 1, `adds the ${ml[0]} dependency`);
    add('blueprint', 2, 'changes project setup');
    return result();
  }
  if (kind === 'style') {
    facts.themes = cssThemes([...file.added, ...file.removed]);
    add('polish', 4, `changes ${facts.themes[0] ?? 'styles'}`);
    if (added.some((l) => /content-visibility|will-change|contain:/.test(l))) add('tune', 1, 'uses rendering hints');
    return result();
  }
  if (kind === 'asset') { add('polish', 1.5, 'changes a visual asset'); return result(); }
  if (kind === 'data') { add('brainwave', 0.6, 'changes a dataset'); add('whack', 0.6, 'changes data'); return result(); }
  if (kind === 'notebook') {
    add('brainwave', 3, 'changes a notebook');
    add('experiment', 1.5, 'notebooks are often exploratory');
  }

  if (!changed && file.added.length + file.removed.length > 0) {
    facts.commentsOnly = [...file.added, ...file.removed].some((l) => l.trim());
    if (facts.commentsOnly) facts.documented = file.hunks.flatMap((h) => h.lines.slice(h.lines.findIndex((l) => l.op === '+')).map((l) => definitionIn(l.text))).find(Boolean) ?? null;
    if (facts.commentsOnly) add('scribble', 4, 'changes only comments');
    else { facts.formatOnly = true; add('blueprint', 2, 'changes only blank lines'); }
    return result();
  }
  const similarity = overlap(tokens(removed), tokens(added));
  if (removed.length && tokens(removed).join(' ') === tokens(added).join(' ')) {
    facts.formatOnly = true;
    add('blueprint', 4, 'changes only formatting');
    return result();
  }

  // AI and ML code
  for (const l of added) {
    const m = ML_LIB.exec(l);
    if (m) facts.libs.push(m[1] ?? m[2]);
  }
  facts.libs = uniq(facts.libs);
  const mlCalls = added.filter((l) => ML_CALL.test(l)).length;
  if (facts.libs.length) add('brainwave', 8, `uses ${facts.libs.slice(0, 2).join(' and ')}`);
  if (mlCalls) add('brainwave', Math.min(6, 2 + mlCalls), 'calls model training or inference code');
  if (ML_PATH.test(file.path) && (newDefs.length || file.status === 'A')) add('brainwave', 2, 'adds code in an AI folder');

  const prunedBy = removed.length > added.length * 1.5;
  const rewrite = removed.length >= 4 && added.length >= 4;
  const isNew = file.status === 'A';

  // New capability
  if (routes.length) add('whack', 3 + Math.min(3, routes.length), `adds ${routes[0]}`);
  if (isNew) add('whack', 4, 'adds a new source file');
  const renamedDefs = goneDefs.length && newDefs.length && similarity > 0.6;
  if (newDefs.length && !renamedDefs && !prunedBy) {
    add('whack', Math.min(5, 1.5 + newDefs.length) * (goneDefs.length ? 0.5 : 1), `adds ${newDefs.slice(0, 2).join(', ')}`);
  }
  const grows = added.length >= 6 && added.length > removed.length * 2;
  if (grows && !isNew) add('whack', 1.5, 'mostly adds code');
  if (added.filter((l) => FEATURE_USE.test(l)).length > removed.filter((l) => FEATURE_USE.test(l)).length) add('whack', 1.2, 'adds behavior');

  // Refactoring
  if (renamedDefs) add('blueprint', 5, `renames ${goneDefs[0]} to ${newDefs[0]}`);
  else if (rewrite && similarity > 0.8) add('blueprint', 5, 'reshapes code that stays almost the same');
  else if (rewrite && similarity > 0.6) add('blueprint', 2, 'restructures existing code');
  if (prunedBy && removed.length >= 4) add('blueprint', 2.5, 'removes more code than it adds');
  if (goneDefs.length && !newDefs.length) add('blueprint', 2, `removes ${goneDefs[0]}`);

  // Performance. Caching inside new code is part of building it.
  for (const [re, why, verb] of PERF) {
    const gain = added.filter((l) => re.test(l)).length - removed.filter((l) => re.test(l)).length;
    if (gain > 0) { facts.perf.push(verb); facts.perfPlace ??= placeOf(file, re, text); add('tune', isNew ? (verb === 'index' ? 10 : 0.6) : newDefs.length || grows ? 2 : 5, why); }
  }
  if (!isNew && removed.some((l) => /\.(find|includes|indexOf|filter)\(/.test(l)) && added.some((l) => /new (Set|Map)\(|\.has\(|= set\(|= \{\}/.test(l))) {
    facts.perf.push('speed up lookups in'); add('tune', 5, 'replaces a scan with a lookup');
  }

  // Fixes. Guards inside brand new code are part of building it, not repairs.
  const repairing = isNew ? 0 : newDefs.length || routes.length ? 0.3 : 1;
  if (repairing) {
    for (const [re, why, name] of GUARD) {
      const gain = added.filter((l) => re.test(l)).length - removed.filter((l) => re.test(l)).length;
      if (gain > 0) { facts.guards.push(name); add('unbreak', (grows ? 2 : 3.5) * repairing, why); }
    }
    if (file.added.some((l) => isComment(l, file.path) && FIX_WORD.test(l))) add('unbreak', 3 * repairing, 'mentions a fix in a comment');
    facts.pairs = replacedPairs(file).filter(([a, b]) => isCode(a) && isCode(b));
    for (const [before, after] of facts.pairs.slice(0, 6)) {
      const ops = (s) => (s.match(COMPARATORS) ?? []).join(' ');
      if (!before.includes('await ') && after.includes('await ')) { facts.fix ??= 'await'; add('unbreak', 4, 'adds a missing await'); }
      else if (ops(before) !== ops(after) && kind !== 'ui') { facts.fix ??= 'comparison'; add('unbreak', 3.5, 'corrects a condition'); }
      else if (/\b(timeout|limit|max|min|delay|port|retries)\w*/i.test(after) && before.replace(/\d+/g, '') === after.replace(/\d+/g, '')) { facts.fix ??= 'value'; add('unbreak', 2, 'changes a limit'); }
    }
    if (changed <= 10 && removed.length && similarity > 0.4 && kind !== 'ui' && !renamedDefs) add('unbreak', 2, 'is a small targeted edit');
  }

  // Interface
  if (kind === 'ui') {
    const all = [...added, ...removed];
    const visual = all.filter((l) => VISUAL.test(l)).length / Math.max(1, all.length);
    if (!isNew && visual > 0.5) add('polish', 5 * visual, 'changes markup or styling');
    const styled = facts.pairs.filter(([a, b]) => /class(Name)?=|style=/.test(a) && /class(Name)?=|style=/.test(b)).length;
    if (styled) add('polish', 3, 'restyles existing elements');
    if (isNew) add('whack', 1, 'adds an interface file');
    facts.themes = cssThemes(all);
  }
  if (!Object.keys(scores).length && kind === 'ui') add('polish', 0.8, 'changes an interface file');
  if (!Object.keys(scores).length) add(changed <= 10 ? 'unbreak' : 'blueprint', 0.8, 'changes existing code');
  return result();
}

function dependencyChanges(file) {
  const read = (lines) => {
    const found = new Map();
    for (const l of lines) {
      const m = /^\s*"(@?[\w./-]+)":\s*"([~^]?\d[^"]*)"/.exec(l) ?? /^([A-Za-z][\w.-]*)(?:\[[^\]]*\])?\s*(?:[=~<>!]=?=?\s*([\w.]+))?\s*$/.exec(l);
      if (m && m[1] !== 'version') found.set(m[1], m[2] ?? '');
    }
    return found;
  };
  if (!/(package\.json|requirements[^/]*\.txt|Pipfile)$/.test(file.path)) return { added: [], removed: [], bumped: [] };
  const before = read(file.removed), after = read(file.added);
  return {
    added: [...after.keys()].filter((d) => !before.has(d)),
    removed: [...before.keys()].filter((d) => !after.has(d)),
    bumped: [...after.keys()].filter((d) => before.has(d) && before.get(d) !== after.get(d)),
  };
}

export const isLockfile = (p) => LOCK.test(p);
export const stem = (p) => path.basename(p).replace(/\.[^.]+$/, '').replace(/([._-](test|spec|e2e|module|styles?))+$/i, '').replace(/^test_|_test$/g, '');
