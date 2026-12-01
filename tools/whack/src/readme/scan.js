/** Reads a repository: manifests, routes, modules, settings and the problem statement. */

import fs from 'node:fs';
import path from 'node:path';
import { git, tryGit } from '../git.js';
import { definitionIn, routeIn } from '../commit/analyze.js';

const SKIP = /(^|\/)(node_modules|vendor|dist|build|\.next|coverage|__pycache__|\.whack|\.git|\.venv|venv|target|Pods)\//;
const TEXT = /\.(m?[jt]sx?|cjs|cts|mts|py|java|kt|kts|swift|dart|go|rs|rb|php|c|cc|cpp|h|hpp|cs|sol|ino|sh|sql|vue|svelte|html?|css|scss|md|mdx|txt|json|ya?ml|toml|ipynb|csv|tsv|gradle|xml|prisma|graphql|example|gd|r|jl)$|(^|\/)(Dockerfile|Makefile|Procfile|Pipfile|Gemfile|LICENSE|go\.mod|\.env\.example|\.env\.sample)$/i;
const SIDE = /(^|\/)(tests?|__tests__|spec|e2e|cypress|examples?|fixtures|docs?|simulations|samples?|demo)\//i;

const LANGUAGES = {
  js: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', jsx: 'JavaScript', ts: 'TypeScript', tsx: 'TypeScript', py: 'Python', ipynb: 'Python', java: 'Java', kt: 'Kotlin',
  swift: 'Swift', dart: 'Dart', go: 'Go', rs: 'Rust', rb: 'Ruby', php: 'PHP', c: 'C', cpp: 'C++', cc: 'C++', ino: 'Arduino C++', cs: 'C#', sol: 'Solidity', vue: 'Vue', svelte: 'Svelte', r: 'R', gd: 'GDScript',
};

/** Dependency -> [label, layer]. Only well-known names are listed; the rest are left to the manifest. */
const TECH = {
  react: ['React', 'Client'], vue: ['Vue', 'Client'], svelte: ['Svelte', 'Client'], next: ['Next.js', 'Client'], nuxt: ['Nuxt', 'Client'], '@angular/core': ['Angular', 'Client'], vite: ['Vite', 'Client'], tailwindcss: ['Tailwind CSS', 'Client'], '@mui/material': ['Material UI', 'Client'], redux: ['Redux', 'Client'], '@reduxjs/toolkit': ['Redux Toolkit', 'Client'], zustand: ['Zustand', 'Client'], three: ['Three.js', 'Client'], 'chart.js': ['Chart.js', 'Client'], recharts: ['Recharts', 'Client'], d3: ['D3', 'Client'], leaflet: ['Leaflet', 'Client'], 'framer-motion': ['Framer Motion', 'Client'], '@monaco-editor/react': ['Monaco Editor', 'Client'],
  express: ['Express', 'Server'], fastify: ['Fastify', 'Server'], koa: ['Koa', 'Server'], '@nestjs/core': ['NestJS', 'Server'], hono: ['Hono', 'Server'], 'socket.io': ['Socket.IO', 'Server'], flask: ['Flask', 'Server'], fastapi: ['FastAPI', 'Server'], django: ['Django', 'Server'], streamlit: ['Streamlit', 'Client'], gradio: ['Gradio', 'Client'], 'spring-boot': ['Spring Boot', 'Server'], gin: ['Gin', 'Server'], uvicorn: ['Uvicorn', 'Server'], zod: ['Zod', 'Server'], jsonwebtoken: ['JWT', 'Server'], pyjwt: ['JWT', 'Server'],
  mongoose: ['MongoDB', 'Data'], mongodb: ['MongoDB', 'Data'], pymongo: ['MongoDB', 'Data'], pg: ['PostgreSQL', 'Data'], psycopg2: ['PostgreSQL', 'Data'], 'psycopg2-binary': ['PostgreSQL', 'Data'], mysql2: ['MySQL', 'Data'], sqlite3: ['SQLite', 'Data'], 'better-sqlite3': ['SQLite', 'Data'], prisma: ['Prisma', 'Data'], '@prisma/client': ['Prisma', 'Data'], sequelize: ['Sequelize', 'Data'], sqlalchemy: ['SQLAlchemy', 'Data'], 'flask-sqlalchemy': ['SQLAlchemy', 'Data'], redis: ['Redis', 'Data'], ioredis: ['Redis', 'Data'], firebase: ['Firebase', 'Data'], 'firebase-admin': ['Firebase', 'Data'], '@supabase/supabase-js': ['Supabase', 'Data'],
  'scikit-learn': ['scikit-learn', 'AI/ML'], torch: ['PyTorch', 'AI/ML'], tensorflow: ['TensorFlow', 'AI/ML'], keras: ['Keras', 'AI/ML'], transformers: ['Transformers', 'AI/ML'], xgboost: ['XGBoost', 'AI/ML'], lightgbm: ['LightGBM', 'AI/ML'], openai: ['OpenAI', 'AI/ML'], '@google/genai': ['Google Gemini', 'AI/ML'], '@google/generative-ai': ['Google Gemini', 'AI/ML'], 'google-generativeai': ['Google Gemini', 'AI/ML'], 'google-genai': ['Google Gemini', 'AI/ML'], anthropic: ['Claude', 'AI/ML'], '@anthropic-ai/sdk': ['Claude', 'AI/ML'], langchain: ['LangChain', 'AI/ML'], 'sentence-transformers': ['Sentence Transformers', 'AI/ML'], spacy: ['spaCy', 'AI/ML'], nltk: ['NLTK', 'AI/ML'], 'opencv-python': ['OpenCV', 'AI/ML'], mediapipe: ['MediaPipe', 'AI/ML'], ultralytics: ['Ultralytics YOLO', 'AI/ML'], 'faiss-cpu': ['FAISS', 'AI/ML'], chromadb: ['Chroma', 'AI/ML'], pandas: ['pandas', 'Data'], numpy: ['NumPy', 'Data'], matplotlib: ['Matplotlib', 'Data'],
  stripe: ['Stripe', 'Services'], razorpay: ['Razorpay', 'Services'], plaid: ['Plaid', 'Services'], twilio: ['Twilio', 'Services'], nodemailer: ['Nodemailer', 'Services'], 'web3': ['web3.js', 'Blockchain'], ethers: ['ethers.js', 'Blockchain'], hardhat: ['Hardhat', 'Blockchain'],
  'react-native': ['React Native', 'Mobile'], expo: ['Expo', 'Mobile'], flutter: ['Flutter', 'Mobile'], phaser: ['Phaser', 'Game'], pygame: ['Pygame', 'Game'],
  commander: ['Commander', 'CLI'], yargs: ['yargs', 'CLI'], click: ['Click', 'CLI'], typer: ['Typer', 'CLI'], chalk: ['chalk', 'CLI'], electron: ['Electron', 'Desktop'],
  jest: ['Jest', 'Testing'], vitest: ['Vitest', 'Testing'], mocha: ['Mocha', 'Testing'], pytest: ['pytest', 'Testing'], '@playwright/test': ['Playwright', 'Testing'], cypress: ['Cypress', 'Testing'],
};

const firstSentence = (text) => {
  const clean = text.replace(/\s+/g, ' ').trim();
  return (/^.+?[.!?](?=\s|$)/.exec(clean)?.[0] ?? clean).trim();
};

function parseJSON(text) {
  try { return JSON.parse(text); } catch { return null; }
}

/** The comment or docstring that introduces a file's main definition. */
function docLine(text, ext) {
  if (ext === 'py') {
    const module = /^(?:#.*\n|\s*\n)*(?:"""|''')([\s\S]*?)(?:"""|''')/.exec(text);
    const inner = module ?? /^(?:async )?(?:def|class) [^\n]*:\n\s+(?:"""|''')([\s\S]*?)(?:"""|''')/m.exec(text);
    return inner ? firstSentence(inner[1]) : null;
  }
  // Only a comment at the top of the file, or on something exported, speaks for the whole file.
  const top = /^(?:#!.*\n)?\s*\/\*\*((?:(?!\*\/)[\s\S])*)\*\//.exec(text);
  const exported = /\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*\n(?:export\b|public\b|module\.exports|func [A-Z]|pub )/.exec(text);
  const many = (text.match(/\*\/\s*\n(?:export|public|module\.exports|func [A-Z]|pub )/g) ?? []).length > 1;
  for (const found of [top, many ? null : exported]) {
    const line = found && firstSentence(found[1].replace(/^\s*\* ?/gm, '').split(/\n\s*@/)[0]);
    if (line && !line.startsWith('@')) return line;
  }
  const line = /^(?:#!.*\n)?((?:\/\/ ?.+\n)+)/.exec(text);
  return line ? firstSentence(line[1].replace(/^\/\/ ?/gm, '')) : null;
}

/** Adds the prefix each router is mounted under, following imports between files. */
function mountRoutes(routes, files, read) {
  const known = new Set(files);
  const mounts = new Map();
  const locate = (from, spec) => {
    const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
    return [base, `${base}.js`, `${base}.ts`, `${base}/index.js`, `${base}/index.ts`].find((x) => known.has(x));
  };
  for (const f of files) {
    const text = read(f);
    const names = new Map();
    for (const m of text.matchAll(/import\s+(?:(\w+)|\{([^}]+)\})\s+from\s+['"](\.[^'"]+)['"]|(?:const|let|var)\s+(?:(\w+)|\{([^}]+)\})\s*=\s*require\(\s*['"](\.[^'"]+)['"]/g)) {
      const target = locate(f, m[3] ?? m[6]);
      if (!target) continue;
      const list = m[1] ?? m[4] ?? '';
      for (const n of (list || (m[2] ?? m[5])).split(',')) names.set(n.trim().split(/\s+as\s+/).pop(), target);
    }
    for (const m of text.matchAll(/\.use\(\s*['"`](\/[^'"`]*)['"`]\s*,([^;\n]*)/g)) {
      for (const [name, target] of names) if (new RegExp(`\\b${name}\\b`).test(m[2])) mounts.set(target, { prefix: m[1], parent: f });
    }
  }
  const prefixOf = (f, seen = new Set()) => {
    const own = /(?:APIRouter|Blueprint)\([^)]*(?:url_)?prefix\s*=\s*['"]([^'"]+)/.exec(read(f))?.[1] ?? '';
    const m = mounts.get(f);
    if (!m || seen.has(f)) return own;
    seen.add(f);
    return prefixOf(m.parent, seen) + m.prefix + own;
  };
  for (const r of routes) {
    const [verb, url] = r.route.split(' ');
    r.written = url;
    r.route = `${verb} ${(prefixOf(r.file) + url).replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1')}`;
  }
}

export function scan(root, { readmePath = 'README.md', problemStatement = null, env = process.env } = {}) {
  const all = git(['-c', 'core.quotePath=false', 'ls-files', '-z', '--cached'], { cwd: root, trim: false }).split('\0').filter(Boolean)
    .filter((f) => !SKIP.test(`/${f}`) && fs.existsSync(path.join(root, f)) && !fs.lstatSync(path.join(root, f)).isSymbolicLink());
  // This tool may live inside the project. It is not what the project is about.
  for (const own of all.filter((f) => /(^|\/)package\.json$/.test(f) && f.includes('/'))) {
    if (parseJSON(fs.readFileSync(path.join(root, own), 'utf8'))?.name !== 'whackiest-git') continue;
    const dir = `${path.posix.dirname(own)}/`;
    for (let i = all.length - 1; i >= 0; i--) if (all[i].startsWith(dir)) all.splice(i, 1);
  }
  const has = (re) => all.some((f) => re.test(f));
  const contents = new Map();
  const read = (f) => {
    if (!contents.has(f)) {
      const full = path.join(root, f);
      contents.set(f, TEXT.test(f) && fs.statSync(full).size < 400_000 ? fs.readFileSync(full, 'utf8').replace(/\r\n/g, '\n') : '');
    }
    return contents.get(f);
  };
  const source = all.filter((f) => f !== readmePath && TEXT.test(f) && !/(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/.test(f));
  const code = source.filter((f) => /\.(m?[jt]sx?|cjs|py|java|kt|swift|dart|go|rs|rb|php|c|cc|cpp|h|cs|sol|ino|vue|svelte|ipynb|gd|r)$/i.test(f)).slice(0, 2500);
  // Sample apps often have answers or data kept elsewhere, in a folder of the same name. Those describe the sample too.
  const samples = new Set();
  for (const f of all) { const m = /(?:^|\/)(?:examples?|simulations|samples?|demo)\/([^/]+)\/(?:.+\/)?package\.json$/i.exec(f); if (m) samples.add(m[1]); }
  const ofSample = (f) => f.split('/').slice(1, -1).some((part) => samples.has(part) && !/^(src|lib|app|server|client|api|core|common|shared|components|pages|services|packages)$/i.test(part));
  const main = code.filter((f) => !SIDE.test(`/${f}`) && !/[._-](test|spec)\.|(^|\/)test_/.test(f) && !ofSample(f));

  /* manifests: the root and its direct folders describe this project; deeper ones are usually samples */
  const depth = (f) => f.split('/').length - 1;
  const deps = new Map();
  const packages = [];
  const note = (name, where) => { const k = name.toLowerCase(); if (!deps.has(k)) deps.set(k, where); };
  for (const f of all.filter((x) => depth(x) <= 2 && !SIDE.test(`/${x}`))) {
    const base = path.basename(f);
    if (base === 'package.json') {
      const pkg = parseJSON(read(f));
      if (!pkg) continue;
      packages.push({ dir: path.dirname(f), file: f, name: pkg.name, description: pkg.description, scripts: pkg.scripts ?? {}, bin: typeof pkg.bin === 'string' ? { [String(pkg.name).split('/').pop()]: pkg.bin } : pkg.bin ?? {}, engines: pkg.engines, main: pkg.main, exports: pkg.exports, private: pkg.private, keywords: pkg.keywords ?? [], workspaces: pkg.workspaces, lock: ['pnpm-lock.yaml', 'yarn.lock'].find((l) => all.includes(path.posix.join(path.dirname(f), l))) });
      for (const d of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) note(d, f);
    } else if (/^requirements[^/]*\.txt$/.test(base)) {
      for (const l of read(f).split('\n')) { const m = /^([A-Za-z][\w.-]*)/.exec(l.trim()); if (m) note(m[1], f); }
    } else if (base === 'pyproject.toml') {
      for (const m of read(f).matchAll(/["']([A-Za-z][\w.-]*)(?:\[[^\]]*\])?\s*(?:[<>=~!][^"']*)?["']/g)) if (TECH[m[1].toLowerCase()]) note(m[1], f);
    } else if (base === 'pubspec.yaml') note('flutter', f);
    else if (/^(pom\.xml|build\.gradle(\.kts)?)$/.test(base) && /spring-boot/.test(read(f))) note('spring-boot', f);
    else if (base === 'go.mod' && /gin-gonic/.test(read(f))) note('gin', f);
  }
  const imported = new Set();
  for (const f of main) for (const m of read(f).matchAll(/^\s*(?:from|import)\s+([a-z_][\w]*)/gm)) imported.add(m[1]);
  for (const [mod, name] of [['sklearn', 'scikit-learn'], ['cv2', 'opencv-python'], ['flask', 'flask'], ['fastapi', 'fastapi'], ['torch', 'torch'], ['tensorflow', 'tensorflow'], ['pandas', 'pandas'], ['streamlit', 'streamlit'], ['xgboost', 'xgboost'], ['transformers', 'transformers'], ['pygame', 'pygame']]) {
    if (imported.has(mod) && main.some((f) => /\.(py|ipynb)$/.test(f))) note(name, 'imports');
  }
  const stack = {};
  for (const name of deps.keys()) if (TECH[name]) (stack[TECH[name][1]] ??= new Set()).add(TECH[name][0]);
  const tally = {};
  for (const f of main) { const l = LANGUAGES[f.split('.').pop().toLowerCase()]; if (l) tally[l] = (tally[l] ?? 0) + read(f).length; }
  const total = Object.values(tally).reduce((a, b) => a + b, 0);
  const languages = Object.entries(tally).sort((a, b) => b[1] - a[1]).filter(([, n]) => n > total * 0.05).map(([l]) => l);

  /* what the code holds */
  const routes = [], modules = [], envVars = new Map(), classes = [];
  for (const f of main) {
    const text = read(f);
    const ext = f.split('.').pop();
    for (const line of text.split('\n')) {
      const r = routeIn(line);
      if (r) routes.push({ route: r, file: f });
    }
    for (const m of text.matchAll(/process\.env\.([A-Z][A-Z0-9_]+)|import\.meta\.env\.(VITE_[A-Z0-9_]+)|os\.(?:environ(?:\.get)?[[(]|getenv\()\s*['"]([A-Z][A-Z0-9_]+)/g)) {
      const name = m[1] ?? m[2] ?? m[3];
      if (!/^(NODE_ENV|CI|HOME|PATH|USER|DEV|PROD|MODE)$/.test(name) && !envVars.has(name)) envVars.set(name, { file: f, note: '' });
    }
    const doc = docLine(text, ext);
    if (doc && doc.length > 15 && doc.length < 220 && !/eslint|copyright|license|@ts-|generated/i.test(doc)) modules.push({ file: f, doc, size: text.length });
    for (const m of text.matchAll(/^\s*(?:export\s+)?(?:default\s+)?class\s+([A-Z]\w+)/gm)) classes.push({ name: m[1], file: f });
  }
  mountRoutes(routes, main, read);
  const envFiles = all.filter((x) => /(^|\/)\.env\.(example|sample|template)$/.test(x));
  for (const f of envFiles) {
    let note = '';
    for (const line of read(f).split('\n')) {
      const comment = /^#\s*(.+)/.exec(line);
      const v = /^#?\s*([A-Z][A-Z0-9_]+)=/.exec(line);
      if (v) { envVars.set(v[1], { file: f, note: line.startsWith('#') ? '' : firstSentence(note) }); note = ''; }
      else if (comment) note = note ? `${note} ${comment[1]}` : comment[1];
      else note = '';
    }
  }

  /* what the team was asked to build */
  const repoDescription = env.WHACK_REPO_DESCRIPTION || '';
  const problemFile = problemStatement
    ?? all.find((f) => /(^|\/)(problem[-_ ]?statement|problem|challenge|brief|idea)\.(md|txt)$/i.test(f) && depth(f) <= 2);
  let problem = env.WHACK_PROBLEM_STATEMENT?.trim() || '';
  let problemSource = problem ? 'the workflow input' : null;
  if (!problem && problemFile && all.includes(problemFile)) { problem = read(problemFile).trim(); problemSource = problemFile; }
  const remote = tryGit(['config', '--get', 'remote.origin.url'], { cwd: root });
  // Credentials can hide in a remote address, so only the host and path are kept.
  const m = /^(?:https?:\/\/(?:[^@/]+@)?|git@|ssh:\/\/git@)([^/:]+)[/:](.+?)(?:\.git)?\/?$/.exec(remote);
  const cloneUrl = m ? `https://${m[1]}/${m[2]}.git` : null;

  return {
    root, files: all, main, source, read, has, depth, deps, packages, stack, languages, routes, modules, envVars, envFiles, classes, problem, problemSource, repoDescription, cloneUrl,
    name: m?.[2].split('/').pop() ?? packages.find((p) => p.dir === '.')?.name?.split('/').pop() ?? path.basename(root), readmePath,
    corpus: () => source.map(read).join('\n'),
    definitions: (f) => read(f).split('\n').map(definitionIn).filter(Boolean),
  };
}
