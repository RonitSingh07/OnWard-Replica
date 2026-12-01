/** Writes each README section, only where the repository holds evidence for it. */

import path from 'node:path';
import { words } from '../commit/describe.js';

/** Section builders. Each returns Markdown, or null when the repository holds no evidence for it. */

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n');
const link = (f) => `[${f}](${encodeURI(f)})`;
const code = (lines, lang = 'bash') => `\`\`\`${lang}\n${lines.join('\n')}\n\`\`\``;
const uniqBy = (list, key) => [...new Map(list.map((x) => [key(x), x])).values()];
const grep = (f, re, files = f.main) => files.filter((x) => re.test(f.read(x)));
const layerOf = (f, name) => [...(f.stack[name] ?? [])];

/** Turns a notebook into its source, so code inside cells is seen like any other code. */
const sourceOf = (f, file) => {
  const text = f.read(file);
  if (!file.endsWith('.ipynb')) return text;
  try {
    return JSON.parse(text).cells.filter((c) => c.cell_type === 'code').map((c) => [].concat(c.source).join('')).join('\n');
  } catch {
    return '';
  }
};

function overview(f, id, ctx) {
  const text = ctx.ai?.overview ?? problemSummary(f);
  return text || null;
}

/** The core of the problem statement: the part under a "problem" heading, or its first real paragraph. */
export function problemSummary(f) {
  if (!f.problem) return null;
  const body = f.problem.replace(/\r/g, '');
  const under = /(?:^|\n)#{0,6}\s*\**(?:the )?problem(?: statement)?\**:?\s*\n+([\s\S]+?)(?=\n#{1,6}\s|\n\*\*[^*\n]+\*\*\s*\n|$)/i.exec(body)?.[1] ?? body;
  const paragraph = under.split(/\n\s*\n/).map((p) => p.trim()).find((p) => p.length > 60 && !/^([#|>*-]|\d+\.)/.test(p));
  if (!paragraph) return null;
  const sentences = paragraph.replace(/\s+/g, ' ').match(/[^.!?]+[.!?]+(?=\s|$)|.+$/g) ?? [];
  return sentences.slice(0, 3).join('').trim();
}

const roleOf = (file) => {
  const p = `/${file}`;
  if (/\/(pages|screens|views)\//i.test(p) || /(Page|Screen)\.[jt]sx$/.test(p)) return 'page';
  if (/\/(services|core|lib|domain)\//i.test(p)) return 'service';
  return 'module';
};

function features(f, id, ctx) {
  if (ctx.ai?.features?.length) return ctx.ai.features.map((x) => `- **${x.title}**: ${x.detail}`).join('\n');
  const lines = [];
  // A module that explains itself in a comment is the best account of what the project does.
  const told = f.modules.filter((m) => !/(config|index|main|types|constants|util|helper|setup)\b/i.test(path.basename(m.file)) && !/^(import|todo|fixme)/i.test(m.doc));
  const byDir = new Map();
  for (const m of told.sort((a, b) => (roleOf(b.file) === 'service') - (roleOf(a.file) === 'service') || b.size - a.size)) {
    const dir = path.dirname(m.file);
    if ((byDir.get(dir) ?? 0) >= 4 || lines.length >= 8) continue;
    byDir.set(dir, (byDir.get(dir) ?? 0) + 1);
    lines.push(`- **${cap(words(path.basename(m.file)))}**: ${m.doc.replace(/\.$/, '')} (${link(m.file)})`);
  }
  if (lines.length < 3) {
    const groups = {};
    for (const r of f.routes) { const key = r.route.split(' ')[1].split('/').filter((s) => s && s !== 'api' && !/^(v\d|[:{<])/.test(s))[0]; if (key && !lines.some((l) => l.startsWith(`- **${cap(words(key))}**`))) (groups[key] ??= []).push(r.route.split(' ')[0]); }
    const verbs = { GET: 'read', POST: 'create', PUT: 'update', PATCH: 'update', DELETE: 'delete' };
    for (const [key, list] of Object.entries(groups).slice(0, 6)) lines.push(`- **${cap(words(key))}**: ${[...new Set(list.map((v) => verbs[v]).filter(Boolean))].join(', ')} over the API`);
  }
  const pages = pageList(f);
  if (lines.length < 3) for (const p of pages.slice(0, 6)) lines.push(`- **${p.name}** screen (${link(p.file)})`);
  return lines.length >= 2 ? lines.join('\n') : null;
}

const pageList = (f) => uniqBy(
  f.main.filter((x) => roleOf(x) === 'page' && /\.(jsx|tsx|vue|svelte|dart|kt|swift)$/.test(x) && !/(^|\/)(index|_app|_document|layout)\./.test(x)
    && (/(Page|Screen|View)\.\w+$/.test(x) || !/\/components\//.test(x)))
    .map((x) => ({ name: cap(words(path.basename(x)).replace(/ (page|screen)$/i, '')), file: x })),
  (p) => p.name,
).filter((p) => p.name);

function pages(f) {
  const list = pageList(f);
  return list.length >= 2 ? table(['Screen', 'Source'], list.slice(0, 14).map((p) => [p.name, link(p.file)])) : null;
}

function api(f) {
  const list = uniqBy(f.routes, (r) => r.route).slice(0, 30);
  // A written API reference is better than a table, and the documentation section links to it.
  if (list.length < 2 || f.has(/^docs\/(.*[-_])?api([-_].*)?\.md$/i)) return null;
  const note = f.routes.length > 30 ? `\n\nAnd ${f.routes.length - 30} more.` : '';
  return `${table(['Endpoint', 'Defined in'], list.map((r) => [`\`${r.route}\``, link(r.file)]))}${note}`;
}

function architecture(f, id) {
  const client = layerOf(f, 'Client'), server = layerOf(f, 'Server').filter((x) => !['Zod', 'JWT', 'Uvicorn'].includes(x)), mobile = layerOf(f, 'Mobile');
  const db = layerOf(f, 'Data').filter((x) => !['pandas', 'NumPy', 'Matplotlib', 'Prisma', 'Sequelize', 'SQLAlchemy'].includes(x));
  const ai = layerOf(f, 'AI/ML'), services = layerOf(f, 'Services');
  const nodes = [client.length || mobile.length, server.length, db.length, ai.length, services.length].filter(Boolean).length;
  if (nodes < 2) return null;
  const label = (head, list) => `"${head}<br/>${list.slice(0, 3).join(' · ')}"`;
  const lines = ['flowchart LR', '  user([User])'];
  const ui = client.length ? client : mobile;
  if (ui.length) lines.push(`  user --> ui[${label(client.length ? 'Interface' : 'App', ui)}]`);
  if (server.length) lines.push(`  ${ui.length ? 'ui' : 'user'} --> api[${label('Server', server)}]`);
  const hub = server.length ? 'api' : ui.length ? 'ui' : 'user';
  if (db.length) lines.push(`  ${hub} --> db[(${label('Storage', db)})]`);
  if (ai.length) lines.push(`  ${hub} --> ai[${label('AI/ML', ai)}]`);
  if (services.length) lines.push(`  ${hub} --> ext[${label('Services', services)}]`);
  return code(lines, 'mermaid');
}

function stack(f) {
  const rows = Object.entries(f.stack).map(([layer, set]) => [layer, [...set].join(', ')]);
  if (f.languages.length) rows.unshift(['Languages', f.languages.join(', ')]);
  return rows.length ? table(['Layer', 'Technologies'], rows) : null;
}

const runner = (p) => (p.lock === 'pnpm-lock.yaml' ? 'pnpm' : p.lock === 'yarn.lock' ? 'yarn' : 'npm');
const ACTION = (f) => f.files.find((x) => /^action\.ya?ml$/.test(x));

function installation(f, id) {
  const steps = [];
  const needs = [];
  const root = f.packages.find((p) => p.dir === '.');
  const engine = f.packages.map((p) => p.engines?.node).find(Boolean);
  if (f.packages.length) needs.push(engine ? `Node.js ${engine}` : 'Node.js');
  const hasPython = f.main.some((x) => /\.(py|ipynb)$/.test(x));
  if (hasPython) needs.push('Python 3');
  if (f.has(/^go\.mod$/)) needs.push('Go');
  if (f.has(/^Cargo\.toml$/)) needs.push('Rust');
  if (f.has(/^pubspec\.yaml$/)) needs.push('Flutter');
  const bin = Object.keys(root?.bin ?? {})[0];
  if (id.form === 'devtool' && bin && f.cloneUrl?.startsWith('https://github.com/')) {
    const slug = f.cloneUrl.replace('https://github.com/', '').replace(/\.git$/, '');
    steps.push(root.private ? `npx github:${slug}` : `npx github:${slug} help`);
  } else {
    if (f.cloneUrl) steps.push(`git clone ${f.cloneUrl}`, `cd ${f.name}`);
    const setup = root?.scripts?.setup;
    const tool = id.form === 'devtool' && bin && !root.private;
    if (tool) steps.push('npm install -g .');
    else if (setup) steps.push('npm run setup');
    else if (root?.workspaces) steps.push(`${runner(root)} install`);
    else for (const p of f.packages) {
      if (!f.deps.size && !Object.keys(p.scripts).length) continue;
      if (p.dir !== '.' && f.depth(p.file) > 1) continue;
      steps.push(p.dir === '.' ? `${runner(p)} install` : `npm install --prefix ${p.dir}`);
    }
    for (const req of f.files.filter((x) => /(^|\/)requirements\.txt$/.test(x) && f.depth(x) <= 1)) steps.push('python3 -m venv .venv && source .venv/bin/activate', `pip install -r ${req}`);
    if (f.has(/^pyproject\.toml$/)) steps.push('pip install -e .');
    if (f.has(/^go\.mod$/)) steps.push('go mod download');
    if (f.has(/^Cargo\.toml$/)) steps.push('cargo build');
    if (f.has(/^pubspec\.yaml$/)) steps.push('flutter pub get');
    if (f.has(/^platformio\.ini$/)) steps.push('pio run');
    for (const e of f.envFiles.filter((x) => f.depth(x) <= 1)) steps.push(`cp ${e} ${e.replace(/\.(example|sample|template)$/, '')}`);
  }
  const compose = f.files.find((x) => /^(docker-)?compose\.ya?ml$/.test(x));
  if (!steps.length && !compose) return null;
  return [needs.length ? `You need ${needs.join(', ')}.` : '', steps.length ? code(uniqBy(steps, (s) => s)) : '', compose ? `Or start everything with Docker:\n\n${code(['docker compose up'])}` : ''].filter(Boolean).join('\n\n');
}

function usage(f, id) {
  const lines = [];
  const root = f.packages.find((p) => p.dir === '.');
  const pick = (p) => ['dev', 'start', 'serve', 'preview'].find((s) => p.scripts[s]);
  if (root && pick(root)) lines.push(`npm run ${pick(root)}`.replace('npm run start', 'npm start'));
  else for (const p of f.packages.filter((x) => x.dir !== '.' && f.depth(x.file) <= 1)) if (pick(p)) lines.push(`npm run ${pick(p)} --prefix ${p.dir}`);
  for (const file of f.main.filter((x) => x.endsWith('.py') && f.depth(x) <= 2)) {
    const text = f.read(file);
    if (/streamlit/.test(text) && /st\.(title|write|set_page_config|header)\(/.test(text)) lines.push(`streamlit run ${file}`);
    else if (/=\s*FastAPI\(/.test(text)) lines.push(`uvicorn ${file.replace(/\.py$/, '').replace(/\//g, '.')}:${/(\w+)\s*=\s*FastAPI\(/.exec(text)[1]} --reload`);
    else if (/=\s*Flask\(/.test(text)) lines.push(/__main__/.test(text) ? `python ${file}` : `flask --app ${file} run`);
    else if (/manage\.py$/.test(file)) lines.push(`python ${file} runserver`);
  }
  if (f.has(/^pubspec\.yaml$/)) lines.push('flutter run');
  if (f.has(/^main\.go$/)) lines.push('go run .');
  if (f.has(/^src\/main\.rs$/)) lines.push('cargo run');
  if (f.files.includes('index.html') && !f.packages.length && !lines.length) return `Open ${link('index.html')} in a browser.`;
  return lines.length ? code(uniqBy(lines, (l) => l).slice(0, 5)) : null;
}

function environment(f) {
  const all = [...f.envVars];
  // Variables listed in an example file are the ones people are meant to set.
  const listed = f.envFiles.length ? all.filter(([, v]) => f.envFiles.includes(v.file)) : all;
  if (!listed.length) return null;
  return table(['Variable', 'Purpose', 'Found in'], listed.slice(0, 20).map(([k, v]) => [`\`${k}\``, v.note || ' ', link(v.file)]));
}

function testing(f) {
  const lines = [];
  for (const p of f.packages.filter((x) => f.depth(x.file) <= 1)) if (p.scripts.test && !/no test specified/.test(p.scripts.test)) lines.push(p.dir === '.' ? 'npm test' : `npm test --prefix ${p.dir}`);
  if (lines.includes('npm test')) lines.splice(0, lines.length, 'npm test');
  if (f.has(/(^|\/)(test_[^/]+|[^/]+_test)\.py$/)) lines.push(f.deps.has('pytest') ? 'pytest' : 'python -m unittest');
  if (f.has(/_test\.go$/)) lines.push('go test ./...');
  if (f.has(/^Cargo\.toml$/)) lines.push('cargo test');
  return lines.length ? code(lines) : null;
}

function structure(f) {
  const dirs = new Map();
  for (const x of f.files) {
    const top = x.split('/')[0];
    if (x.includes('/') && !top.startsWith('.')) dirs.set(top, (dirs.get(top) ?? 0) + 1);
  }
  if (dirs.size < 2) return null;
  const NOTES = { client: 'user interface', frontend: 'user interface', web: 'user interface', server: 'API and business logic', backend: 'API and business logic', api: 'API', src: 'source code', tests: 'tests', test: 'tests', docs: 'documentation', scripts: 'developer scripts', data: 'datasets', models: 'models', notebooks: 'notebooks', contracts: 'smart contracts', firmware: 'device code', public: 'static files', assets: 'static files', bin: 'command line entry points', lib: 'libraries', examples: 'examples', app: 'application code' };
  const list = [...dirs].slice(0, 14);
  const width = Math.max(...list.map(([d]) => d.length)) + 4;
  return code([`${f.name}/`, ...list.map(([d, n], i) => `${i === list.length - 1 ? '└──' : '├──'} ${`${d}/`.padEnd(width)}${NOTES[d] ?? `${n} file${n === 1 ? '' : 's'}`}`)], 'text');
}

function deployment(f) {
  const rows = [];
  for (const [re, name] of [[/(^|\/)vercel\.json$/, 'Vercel'], [/(^|\/)render\.ya?ml$/, 'Render'], [/(^|\/)netlify\.toml$/, 'Netlify'], [/(^|\/)fly\.toml$/, 'Fly.io'], [/(^|\/)Dockerfile$/, 'Docker'], [/(^|\/)Procfile$/, 'Heroku-style process file'], [/(^|\/)firebase\.json$/, 'Firebase']]) {
    const file = f.files.find((x) => re.test(x) && f.depth(x) <= 1);
    if (file) rows.push([name, link(file)]);
  }
  return rows.length ? `The repository is set up for:\n\n${table(['Target', 'Configuration'], rows)}` : null;
}

function docs(f) {
  const list = f.files.filter((x) => /^(docs\/.+|CONTRIBUTING|SECURITY|CHANGELOG)\.md$/i.test(x) && x !== f.readmePath).slice(0, 12);
  return list.length ? list.map((x) => `- [${/^#\s+(.+)$/m.exec(f.read(x))?.[1] ?? cap(words(path.basename(x)))}](${encodeURI(x)})`).join('\n') : null;
}

function license(f) {
  const file = f.files.find((x) => /^LICEN[CS]E(\.(md|txt))?$/i.test(x));
  if (!file) return null;
  const head = f.read(file) || '';
  const name = /MIT License/i.test(head) ? 'MIT' : /Apache License/i.test(head) ? 'Apache 2.0' : /GNU GENERAL PUBLIC/i.test(head) ? 'GPL' : 'License';
  return `[${name}](${encodeURI(file)})`;
}

/* ---------- AI and machine learning ---------- */

const ESTIMATOR = /\b((?:RandomForest|GradientBoosting|AdaBoost|ExtraTrees|DecisionTree|KNeighbors|MLP|XGB|LGBM|CatBoost)(?:Classifier|Regressor)|LogisticRegression|LinearRegression|Ridge|Lasso|SVC|SVR|KMeans|DBSCAN|GaussianNB|MultinomialNB|IsolationForest|PCA|LSTM|GRU|Conv2D|YOLO|ResNet\d*|MobileNet\w*|EfficientNet\w*)\s*\(/g;

function models(f) {
  const rows = [];
  const files = f.main.filter((x) => /\.(py|ipynb|m?[jt]sx?|r)$/i.test(x));
  for (const x of files) {
    const text = sourceOf(f, x);
    for (const m of text.matchAll(ESTIMATOR)) if (/\.(py|ipynb|r)$/i.test(x)) rows.push([m[1], 'trained here', link(x)]);
    for (const m of text.matchAll(/from_pretrained\(\s*['"]([^'"]+)/g)) rows.push([`\`${m[1]}\``, 'pretrained', link(x)]);
    for (const m of text.matchAll(/\bpipeline\(\s*['"]([\w-]+)['"](?:[^)]*model\s*=\s*['"]([^'"]+))?/g)) rows.push([m[2] ? `\`${m[2]}\`` : `${m[1]} pipeline`, 'pretrained', link(x)]);
    for (const m of text.matchAll(/class\s+(\w+)\(\s*(?:nn|torch\.nn)\.Module/g)) rows.push([m[1], 'custom PyTorch network', link(x)]);
    for (const m of text.matchAll(/\bmodel\s*[:=]\s*['"]((?:gpt|gemini|claude|llama|mistral|o\d|text-embedding)[\w.:-]*)['"]/gi)) rows.push([`\`${m[1]}\``, 'hosted model', link(x)]);
  }
  for (const x of f.files.filter((y) => /\.(pkl|joblib|h5|keras|onnx|pt|pth|tflite|safetensors)$/i.test(y))) rows.push([`\`${path.basename(x)}\``, 'saved model file', link(x)]);
  const list = uniqBy(rows, (r) => r.join());
  return list.length ? table(['Model', 'How it is used', 'Where'], list.slice(0, 14)) : null;
}

function datasets(f) {
  const rows = [];
  for (const x of f.files.filter((y) => /\.(csv|tsv)$/i.test(y)).slice(0, 8)) {
    const text = f.read(x);
    if (!text) { rows.push([link(x), 'large file']); continue; }
    const lines = text.trim().split('\n');
    const columns = lines[0].split(x.endsWith('.tsv') ? '\t' : ',').map((c) => c.trim().replace(/^"|"$/g, ''));
    rows.push([link(x), `${lines.length - 1} rows, ${columns.length} columns: ${columns.slice(0, 8).map((c) => `\`${c}\``).join(', ')}${columns.length > 8 ? ', …' : ''}`]);
  }
  for (const x of f.files.filter((y) => /\.(parquet|jsonl)$/i.test(y)).slice(0, 5)) rows.push([link(x), 'data file']);
  for (const x of f.main.filter((y) => /\.(py|ipynb)$/.test(y))) {
    const text = sourceOf(f, x);
    for (const m of text.matchAll(/load_dataset\(\s*['"]([^'"]+)/g)) rows.push([`\`${m[1]}\``, `loaded in ${link(x)}`]);
    for (const m of text.matchAll(/\b(load_(?:iris|digits|wine|breast_cancer|diabetes)|fetch_\w+|datasets\.(?:MNIST|CIFAR10|CIFAR100|FashionMNIST|ImageFolder))\b\s*\(/g)) rows.push([`\`${m[1]}\``, `built-in dataset, loaded in ${link(x)}`]);
    for (const m of text.matchAll(/read_(?:csv|json|parquet|excel)\(\s*['"]([^'"]+)/g)) if (!f.files.some((y) => y.endsWith(m[1].replace(/^\.?\.?\//, '')))) rows.push([`\`${m[1]}\``, `read by ${link(x)}; not in the repository`]);
  }
  const list = uniqBy(rows, (r) => r[0]);
  return list.length ? table(['Dataset', 'Contents'], list) : null;
}

function evaluation(f) {
  const METRICS = /\b(accuracy_score|f1_score|precision_score|recall_score|roc_auc_score|mean_squared_error|mean_absolute_error|r2_score|confusion_matrix|classification_report|silhouette_score|cross_val_score|bleu|rouge|log_loss)\b/g;
  const rows = [];
  for (const x of f.main.filter((y) => /\.(py|ipynb)$/.test(y))) for (const m of sourceOf(f, x).matchAll(METRICS)) rows.push([cap(words(m[1]).replace(/ score$/, '')), link(x)]);
  const used = uniqBy(rows, (r) => r[0]);
  const results = [];
  for (const x of f.files.filter((y) => /(metrics|results|evaluation|scores)[^/]*\.json$/i.test(y)).slice(0, 3)) {
    let data = null;
    try { data = JSON.parse(f.read(x)); } catch { /* not results we can read */ }
    for (const [k, v] of Object.entries(data ?? {})) if (typeof v === 'number') results.push([cap(words(k)), Number(v.toFixed(4)), link(x)]);
  }
  if (!used.length && !results.length) return null;
  return [
    results.length ? table(['Metric', 'Result', 'Source'], results.slice(0, 10)) : '',
    used.length ? `Measured with:\n\n${table(['Metric', 'Computed in'], used)}` : '',
    results.length ? '' : 'No results file is saved in the repository yet, so no scores are shown.',
  ].filter(Boolean).join('\n\n');
}

function training(f) {
  const lines = [];
  for (const x of f.main.filter((y) => y.endsWith('.py') && /(train|predict|infer|evaluat|preprocess)/i.test(path.basename(y)))) {
    const args = [...f.read(x).matchAll(/add_argument\(\s*['"](--?[\w-]+|[\w-]+)['"]([^\n]*)/g)].filter((m) => /required\s*=\s*True/.test(m[2]) || !m[1].startsWith('-')).map((m) => (m[1].startsWith('-') ? `${m[1]} <value>` : `<${m[1]}>`));
    lines.push(`python ${x}${args.length ? ` ${args.join(' ')}` : ''}`);
  }
  const rank = (l) => [/preprocess/, /train/, /evaluat/, /predict|infer/].findIndex((re) => re.test(l));
  return lines.length ? code(lines.sort((a, b) => rank(a) - rank(b)).slice(0, 6)) : null;
}

/* ---------- fintech ---------- */

const MONEY = /(pay(ment)?|transfer|transaction|charge|refund|settle|deposit|withdraw|debit|credit|ledger|invoice|loan|repay|split|expense|balance|wallet|payout|checkout|reconcil)/i;

function useCase(f, id) {
  if (!f.problem && !id.domainWords.length) return null;
  const summary = problemSummary(f);
  const handled = uniqBy(f.main.flatMap((x) => f.definitions(x).filter((d) => MONEY.test(d)).map((d) => ({ d: words(d), x }))), (o) => o.d).slice(0, 6);
  if (!summary && !handled.length) return null;
  return [handled.length ? `Operations on money in the code:\n\n${handled.map((o) => `- ${cap(o.d)} (${link(o.x)})`).join('\n')}` : ''].filter(Boolean).join('\n\n') || null;
}

function transactions(f) {
  const routes = uniqBy(f.routes.filter((r) => MONEY.test(r.route) && /^(POST|PUT|PATCH|DELETE)/.test(r.route)), (r) => r.route).slice(0, 4);
  const main = routes[0] ?? null;
  const states = new Set();
  for (const x of f.main) for (const m of f.read(x).matchAll(/['"](pending|processing|authorized|captured|completed|succeeded|settled|failed|refunded|cancelled|canceled|reversed|approved|rejected|paid|overdue)['"]/gi)) if (MONEY.test(f.read(x))) states.add(m[1].toLowerCase());
  if (!main && states.size < 2) return null;
  const out = [];
  if (main) {
    const text = f.read(main.file);
    const at = text.split('\n').findIndex((l) => l.includes(`${main.written}`) && new RegExp(main.route.split(' ')[0], 'i').test(l));
    // The calls made in the handler, in order, are the workflow.
    const handler = text.split('\n').slice(at, at + 40);
    const end = handler.findIndex((l, i) => i > 0 && /^(\}\)|router\.|app\.|@app|@router|def |async def )/.test(l) && !/^(async )?def /.test(handler[i - 1] ?? '') && i > 1);
    const body = handler.slice(0, end > 0 ? end + (/^\}/.test(handler[end]) ? 1 : 0) : 25).slice(1).join('\n');
    const calls = uniqBy([...body.matchAll(/\b([a-z_$][\w$]*)\s*\(/g)].map((m) => m[1]).filter((n) => !/^(if|for|while|switch|catch|return|function|async|json|status|send|jsonify|get|post|require|next|int|str|float|len|raise|print|def|await|then|parse|push|map|filter|find|round|includes|log|error|dict|abs|format)$/.test(n)), (n) => n).slice(0, 6);
    if (calls.length >= 2) out.push(`\`${main.route}\` runs these steps, in order (${link(main.file)}):\n\n${code(['flowchart LR', `  start(["${main.route}"]) --> s0["${words(calls[0])}"]`, ...calls.slice(1).map((c, i) => `  s${i} --> s${i + 1}["${words(c)}"]`)], 'mermaid')}`);
  }
  if (routes.length) out.push(table(['Operation', 'Defined in'], routes.map((r) => [`\`${r.route}\``, link(r.file)])));
  if (states.size >= 2) out.push(`A transaction can be: ${[...states].map((s) => `\`${s}\``).join(', ')}.`);
  return out.join('\n\n') || null;
}

const CONTROLS = [
  ['Passwords are hashed', /\b(bcrypt|argon2|scrypt|pbkdf2|generate_password_hash)\w*/i],
  ['Requests are authenticated', /\b(jsonwebtoken|jwt\.(verify|decode)|passport|requireAuth|login_required|OAuth2PasswordBearer|authenticate|get_current_user)\b/],
  ['Input is validated', /\b(zod|joi|yup|express-validator|pydantic|BaseModel|marshmallow|safeParse)\b/],
  ['Requests are rate limited', /\b(rate-?limit\w*|rateLimit\w*|slowapi|flask_limiter|Limiter)\b/],
  ['Repeated payments are caught with idempotency keys', /idempoten/i],
  ['Signatures are verified', /\b(createHmac|hmac\.new|timingSafeEqual|compare_digest|constructEvent)\b/],
  ['Changes are applied in a database transaction', /\b(startTransaction|session\.begin|BEGIN TRANSACTION|db\.transaction|\$transaction|atomic\(\)|withTransaction)\b/],
  ['Money is stored exactly (decimals or whole minor units)', /\b(Decimal\(|from decimal import|BigDecimal|big\.js|dinero|amount_?(cents|paise|minor)|amount(InCents|InPaise|Cents|Paise))\b/i],
  ['Security headers are set', /\bhelmet\b|Content-Security-Policy/],
  ['Actions are recorded in an audit log', /\baudit_?(log|trail|event)/i],
  ['Data is encrypted', /\b(createCipheriv|Fernet|AES|aes-256)\b/],
];

function security(f) {
  // A control counts only where code uses it; a mention in a comment or in documentation does not.
  const bare = (x) => f.read(x).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*(\/\/|#(?!include)).*$/gm, '');
  const found = [], missing = [];
  for (const [name, re] of CONTROLS) {
    const file = f.main.find((x) => re.test(bare(x)));
    if (file) found.push([name, link(file)]); else missing.push(name);
  }
  if (!found.length) return null;
  const key = missing.filter((m) => /hashed|authenticated|validated|rate limited|idempotency|exactly/.test(m));
  return `${table(['Control', 'Where'], found)}${key.length ? `\n\nNot found in the code, so check these before real use: ${key.map((k) => k.charAt(0).toLowerCase() + k.slice(1)).join('; ')}.` : ''}`;
}

/* ---------- developer tools ---------- */

function commands(f) {
  const rows = [];
  for (const p of f.packages.filter((x) => f.depth(x.file) <= 1)) {
    for (const [name, target] of Object.entries(p.bin)) {
      const file = path.posix.normalize(path.posix.join(p.dir, target));
      const text = f.read(file);
      const helps = [...text.matchAll(new RegExp(`^\\s{1,6}(${name} [^\\n]*?)\\s{2,}(\\S[^\\n]*)$`, 'gm'))];
      for (const m of helps) rows.push([`\`${m[1].trim()}\``, cap(m[2].trim().replace(/[`;]+$/, ''))]);
      for (const m of text.matchAll(/\.command\(\s*['"]([^'"]+)['"]\s*\)[\s\S]{0,200}?\.description\(\s*['"]([^'"]+)/g)) rows.push([`\`${name} ${m[1]}\``, m[2]]);
      if (!rows.length) rows.push([`\`${name}\``, p.description ?? ' ']);
    }
  }
  for (const x of f.main.filter((y) => y.endsWith('.py'))) {
    const text = f.read(x);
    for (const m of text.matchAll(/@(?:\w+)\.command\([^)]*\)\s*\n(?:@[^\n]*\n)*(?:async )?def (\w+)\([\s\S]*?\):\s*\n\s+(?:"""|''')([^\n"']+)/g)) rows.push([`\`${m[1].replace(/_/g, '-')}\``, m[2].trim()]);
    for (const m of text.matchAll(/add_parser\(\s*['"]([\w-]+)['"](?:[^)]*help\s*=\s*['"]([^'"]+))?/g)) rows.push([`\`${path.basename(x)} ${m[1]}\``, m[2] ?? ' ']);
    if (!rows.length) for (const m of text.matchAll(/add_argument\(\s*['"](--[\w-]+)['"](?:[^)]*help\s*=\s*['"]([^'"]+))?/g)) rows.push([`\`${m[1]}\``, m[2] ?? ' ']);
  }
  const list = uniqBy(rows, (r) => r[0]);
  return list.length ? table(['Command', 'What it does'], list.slice(0, 20)) : null;
}

function integrations(f) {
  const out = [];
  const action = ACTION(f);
  if (action) {
    const text = f.read(action);
    const block = /^inputs:\n((?:[ \t]+.*\n|\n)+)/m.exec(text)?.[1] ?? '';
    const rows = [...block.matchAll(/^ {2}([\w-]+):\n((?: {4,}.*\n?)+)/gm)].map((m) => [`\`${m[1]}\``, /description:\s*['"]?(.+?)['"]?\s*$/m.exec(m[2])?.[1] ?? ' ', /default:\s*['"]?([^'"\n]+)/.exec(m[2])?.[1] ?? ' ']);
    out.push(`**GitHub Actions** (${link(action)})${rows.length ? `\n\n${table(['Input', 'Meaning', 'Default'], rows)}` : ''}`);
  }
  const hooks = f.files.find((x) => x === '.pre-commit-hooks.yaml');
  if (hooks) out.push(`**pre-commit framework** (${link(hooks)}): ${[...f.read(hooks).matchAll(/^- id:\s*(\S+)/gm)].map((m) => `\`${m[1]}\``).join(', ')}`);
  if (f.deps.has('@types/vscode')) out.push('**VS Code** extension');
  if (grep(f, /@modelcontextprotocol\/sdk/).length) out.push('**Model Context Protocol** server');
  const docker = f.files.find((x) => x === 'Dockerfile');
  if (docker) out.push(`**Docker** (${link(docker)})`);
  return out.length ? out.join('\n\n') : null;
}

function configuration(f) {
  const sample = f.files.find((x) => /^(examples?\/)?\.?[\w.-]+(rc|config)(\.example)?\.json$|^examples?\/\.?[\w-]+\.json$/.test(x) && !/tsconfig|jsconfig|package|vercel|launch|eslint|prettier/.test(x));
  const text = sample && f.read(sample);
  return text && text.length < 1500 ? `Example (${link(sample)}):\n\n${code([text.trim()], 'json')}` : null;
}

/* ---------- other kinds of project ---------- */

function hardware(f) {
  const rows = [];
  for (const x of f.main.filter((y) => /\.(ino|cpp|c|h|py)$/.test(y))) {
    for (const m of f.read(x).matchAll(/^\s*(?:#define\s+(\w*(?:PIN|LED|SENSOR|SERVO|BUZZER|RELAY|TRIG|ECHO)\w*)\s+(\w+)|(?:const\s+)?(?:int|byte|uint8_t)\s+(\w*(?:[pP]in|PIN)\w*)\s*=\s*(\w+)\s*;|([A-Z_]*PIN[A-Z_]*)\s*=\s*(\d+))/gm)) rows.push([words(m[1] ?? m[3] ?? m[5]), m[2] ?? m[4] ?? m[6], link(x)]);
  }
  const libs = uniqBy(f.main.flatMap((x) => [...f.read(x).matchAll(/#include\s+<([\w./]+)\.h>/g)].map((m) => m[1])).filter((l) => !/^(Arduino|std|string|math|time)/.test(l)), (l) => l);
  if (!rows.length && !libs.length) return null;
  return [rows.length ? table(['Connection', 'Pin', 'Source'], rows.slice(0, 16)) : '', libs.length ? `Libraries: ${libs.map((l) => `\`${l}\``).join(', ')}` : ''].filter(Boolean).join('\n\n');
}

function contracts(f) {
  const rows = f.files.filter((x) => x.endsWith('.sol') && !/node_modules|test/i.test(x)).flatMap((x) => [...f.read(x).matchAll(/^\s*(?:abstract )?contract\s+(\w+)/gm)].map((m) => {
    const fns = [...f.read(x).matchAll(/function\s+(\w+)\s*\([^)]*\)[^{;]*\b(?:external|public)\b/g)].map((y) => `\`${y[1]}\``);
    return [m[1], fns.slice(0, 8).join(', ') || ' ', link(x)];
  }));
  return rows.length ? table(['Contract', 'Public functions', 'Source'], rows) : null;
}

function permissions(f) {
  const file = f.files.find((x) => /AndroidManifest\.xml$/.test(x));
  const list = file ? [...f.read(file).matchAll(/android\.permission\.(\w+)/g)].map((m) => `\`${m[1]}\``) : [];
  return list.length ? `Android permissions requested (${link(file)}): ${uniqBy(list, (x) => x).join(', ')}` : null;
}

function controls(f) {
  const keys = uniqBy(f.main.flatMap((x) => [...f.read(x).matchAll(/(?:pygame\.K_|KeyCodes\.|['"](?:Arrow))(\w+)/g)].map((m) => (/Arrow/.test(m[0]) ? `Arrow ${m[1]}` : m[1]).toLowerCase())), (x) => x);
  return keys.length >= 2 ? `The game reads these keys: ${keys.slice(0, 12).map((k) => `\`${k}\``).join(', ')}` : null;
}

/**
 * Every section the generator knows: its title, the headings that mean the same thing, and its place.
 * A human-written heading that matches "covers" owns the topic, and the generator stays away from it.
 */
export const SECTIONS = {
  overview: { title: 'The problem', covers: /problem|overview|about|introduction|motivation|what is|background|why/i, rank: 10, build: overview },
  usecase: { title: 'Financial use case', covers: /financial|use case/i, rank: 14, build: useCase },
  features: { title: 'What it does', covers: /feature|what (it|\w+) does|functionalit|capabilit|highlights/i, rank: 20, build: features },
  transactions: { title: 'Transaction workflow', covers: /transaction|payment flow|money flow/i, rank: 24, build: transactions },
  models: { title: 'Models', covers: /^(ai |ml )?models?\b|model (details|card)/i, rank: 26, build: models },
  datasets: { title: 'Datasets', covers: /data ?sets?|^data$|training data/i, rank: 28, build: datasets },
  evaluation: { title: 'Evaluation', covers: /evaluation|metrics|results|performance|accuracy|benchmark/i, rank: 30, build: evaluation },
  pages: { title: 'Screens', covers: /screens|pages|screenshots/i, rank: 32, build: pages },
  hardware: { title: 'Hardware and wiring', covers: /hardware|wiring|circuit|components|pin/i, rank: 33, build: hardware },
  contracts: { title: 'Smart contracts', covers: /contract/i, rank: 34, build: contracts },
  controls: { title: 'Controls', covers: /controls|how to play/i, rank: 35, build: controls },
  architecture: { title: 'Architecture', covers: /architecture|how it works|system design|design principles/i, rank: 40, build: architecture },
  stack: { title: 'Tech stack', covers: /tech|stack|built with|technologies/i, rank: 45, build: stack },
  installation: { title: 'Installation', covers: /install|getting started|set ?up|quick ?start|prerequisite|requirements/i, rank: 50, build: installation },
  training: { title: 'Training and inference', covers: /training|inference|train/i, rank: 54, build: training },
  usage: { title: 'Usage', covers: /usage|running|how to (use|run)|run (it|the|locally)|quick ?start|getting started/i, rank: 56, build: usage },
  commands: { title: 'Commands', covers: /command|cli/i, rank: 58, build: commands },
  integrations: { title: 'Integrations', covers: /integration|github action|editor/i, rank: 60, build: integrations },
  configuration: { title: 'Configuration', covers: /^configur/i, rank: 62, build: configuration },
  environment: { title: 'Environment variables', covers: /environment|env(ironment)? var|configuration|\.env/i, rank: 64, build: environment },
  api: { title: 'API', covers: /\bapi\b|endpoints|routes/i, rank: 66, build: api },
  security: { title: 'Security considerations', covers: /security|privacy/i, rank: 68, build: security },
  permissions: { title: 'Permissions', covers: /permission/i, rank: 69, build: permissions },
  testing: { title: 'Tests', covers: /test/i, rank: 72, build: testing },
  deployment: { title: 'Deployment', covers: /deploy|hosting/i, rank: 74, build: deployment },
  structure: { title: 'Project structure', covers: /structure|layout|folders|directory/i, rank: 76, build: structure },
  docs: { title: 'Documentation', covers: /^documentation|^docs|further reading/i, rank: 80, build: docs },
  license: { title: 'License', covers: /licen[cs]e/i, rank: 99, build: license },
};

const COMMON = ['overview', 'features', 'stack', 'installation', 'usage', 'environment', 'testing', 'docs', 'license'];
const BY_FORM = {
  ml: ['models', 'datasets', 'evaluation', 'training', 'architecture'],
  web: ['pages', 'architecture', 'api', 'deployment', 'structure'],
  api: ['architecture', 'api', 'deployment', 'structure'],
  devtool: ['commands', 'integrations', 'configuration'],
  mobile: ['pages', 'permissions', 'architecture', 'structure'],
  iot: ['hardware', 'architecture'],
  blockchain: ['contracts', 'architecture', 'deployment'],
  game: ['controls'],
};
const BY_TRAIT = { ml: ['models', 'datasets', 'evaluation', 'training'], api: ['api'], iot: ['hardware'], blockchain: ['contracts'], mobile: ['permissions'], devtool: ['commands'], web: ['pages'], game: ['controls'] };
const BY_DOMAIN = { Fintech: ['usecase', 'transactions', 'security'], Healthcare: ['security'] };

/** The sections this project needs, in order. Two projects of different kinds get different documents. */
export function plan(id, exclude = []) {
  const wanted = new Set([...COMMON, ...(BY_FORM[id.form] ?? []), ...id.traits.flatMap((t) => BY_TRAIT[t] ?? []), ...(BY_DOMAIN[id.domain] ?? [])]);
  return Object.keys(SECTIONS).filter((s) => wanted.has(s) && !exclude.includes(s)).sort((a, b) => SECTIONS[a].rank - SECTIONS[b].rank);
}
