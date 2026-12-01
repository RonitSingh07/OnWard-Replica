import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { repo, TOOL } from './helpers.js';
import { generate } from '../src/readme/index.js';
import { merge, parse } from '../src/readme/merge.js';
import { ground } from '../src/readme/write.js';

const make = async (files) => { const r = repo(files); return { r, out: await generate(r.dir, { useAI: false }) }; };
const headings = (t) => [...t.matchAll(/^## (.+)$/gm)].map((m) => m[1]);

export const PROJECTS = {
  ml: {
    'PROBLEM_STATEMENT.md': '# Crop disease\n\n## Problem\n\nFarmers lose a large part of every harvest because leaf disease in crops is found too late. Build a model that predicts disease from soil readings.\n',
    'requirements.txt': 'scikit-learn\npandas\n',
    'data/soil.csv': 'ph,moisture,disease\n6.1,20,0\n5.5,40,1\n',
    'src/train.py': '"""Trains the disease classifier on soil readings."""\nimport argparse\nimport pandas as pd\nfrom sklearn.ensemble import RandomForestClassifier\nfrom sklearn.metrics import f1_score\n\n\ndef train(path):\n    data = pd.read_csv("data/soil.csv")\n    model = RandomForestClassifier()\n    model.fit(data[["ph"]], data["disease"])\n    print(f1_score([1], [1]))\n\n\nif __name__ == "__main__":\n    p = argparse.ArgumentParser()\n    p.add_argument("--data", required=True)\n    train(p.parse_args().data)\n',
    'results/metrics.json': '{"f1_score": 0.91}',
  },
  fintech: {
    'PROBLEM_STATEMENT.md': 'Students who share a flat argue about money because payments between them are never recorded. Build a wallet that records each payment and settles the ledger.\n',
    'package.json': '{"name":"flatpay","scripts":{"start":"node src/index.js","test":"node --test"},"dependencies":{"express":"5","zod":"3","jsonwebtoken":"9"}}',
    'src/index.js': "import express from 'express';\nimport transfers from './transfers.js';\nconst app = express();\napp.use('/api/transfers', transfers);\napp.listen(3000);\n",
    'src/transfers.js': "/** Moves money between two wallets and records it in the ledger. */\nimport { Router } from 'express';\nimport { z } from 'zod';\nimport jwt from 'jsonwebtoken';\nconst router = Router();\nrouter.post('/', async (req, res) => {\n  const user = jwt.verify(req.headers.token, process.env.JWT_SECRET);\n  const body = validateTransfer(req.body);\n  await debitWallet(user, body);\n  await creditWallet(body);\n  const entry = await recordLedger(body, 'pending');\n  res.json({ entry, status: 'completed' });\n});\nrouter.get('/:id', (req, res) => res.json({}));\nexport function debitWallet() {}\nexport default router;\n",
  },
  web: {
    'package.json': '{"name":"club-hub","description":"Events for college clubs.","scripts":{"dev":"vite"},"dependencies":{"react":"19","vite":"7","express":"5","mongodb":"7"}}',
    'src/pages/EventsPage.jsx': 'export default function EventsPage() { return <main />; }\n',
    'src/pages/ProfilePage.jsx': 'export default function ProfilePage() { return <main />; }\n',
    'server/index.js': "import express from 'express';\nconst app = express();\napp.get('/api/events', list);\napp.post('/api/events', create);\n",
    '.env.example': '# Where events are stored.\nMONGODB_URI=\n',
    'vercel.json': '{}',
  },
  tool: {
    'package.json': '{"name":"tidy-logs","description":"Groups noisy logs.","bin":{"tidy":"bin/tidy.js"}}',
    'bin/tidy.js': "#!/usr/bin/env node\nconst HELP = `\n  tidy run <file>    group a log file\n  tidy watch         follow a log\n`;\nconsole.log(HELP);\n",
    'action.yml': 'name: Tidy\ninputs:\n  file:\n    description: Log to read.\n    default: app.log\nruns:\n  using: composite\n  steps: []\n',
  },
};

test('an ML project documents models, data and metrics', async () => {
  const { out } = await make(PROJECTS.ml);
  assert.equal(out.id.form, 'ml');
  assert.equal(out.id.domain, 'Agriculture');
  for (const h of ['Models', 'Datasets', 'Evaluation', 'Training and inference']) assert.ok(headings(out.text).includes(h), h);
  assert.match(out.text, /RandomForestClassifier/);
  assert.match(out.text, /2 rows, 3 columns/);
  assert.match(out.text, /0\.91/);
  assert.match(out.text, /python src\/train\.py --data <value>/);
});

test('a fintech project documents its use case, workflow and security', async () => {
  const { out } = await make(PROJECTS.fintech);
  assert.equal(out.id.domain, 'Fintech');
  for (const h of ['Financial use case', 'Transaction workflow', 'Security considerations']) assert.ok(headings(out.text).includes(h), h);
  assert.match(out.text, /POST \/api\/transfers/);
  assert.match(out.text, /debit wallet[\s\S]*credit wallet[\s\S]*record ledger/);
  assert.match(out.text, /Not found in the code[^\n]*rate limited/);
});

test('a web app documents screens, architecture, API and setup', async () => {
  const { out } = await make(PROJECTS.web);
  assert.equal(out.id.form, 'web');
  for (const h of ['Screens', 'Architecture', 'API', 'Installation', 'Usage', 'Environment variables', 'Deployment']) assert.ok(headings(out.text).includes(h), h);
  assert.ok(!headings(out.text).includes('Models'));
});

test('a developer tool documents commands and integrations', async () => {
  const { out } = await make(PROJECTS.tool);
  assert.equal(out.id.form, 'devtool');
  for (const h of ['Commands', 'Integrations']) assert.ok(headings(out.text).includes(h), h);
  assert.match(out.text, /`tidy run <file>` \| Group a log file/);
  assert.ok(!headings(out.text).includes('Screens'));
});

test('different projects get different documents', async () => {
  const sets = [];
  for (const p of Object.values(PROJECTS)) sets.push(headings((await make(p)).out.text).join());
  assert.equal(new Set(sets).size, sets.length);
});

test('every link points at a real file, and a second run changes nothing', async () => {
  for (const p of Object.values(PROJECTS)) {
    const { r, out } = await make(p);
    for (const m of out.text.matchAll(/\]\((?!https?:)([^)#]+)\)/g)) assert.ok(fs.existsSync(path.join(r.dir, decodeURI(m[1]))), m[1]);
    r.write({ 'README.md': out.text });
    r.git('add', '-A');
    const again = await generate(r.dir, { useAI: false });
    assert.equal(again.text, out.text);
    assert.equal(again.changed, false);
  }
});

const mine = '# Club Hub\n\nMade by us.\n\n## Why we built it\n\nBecause *posters* fail.\n\n```bash\n## not a heading\n```\n\n## Getting started\n\nAsk Riya.\n\n## Team\n\nRiya\n';

test('human writing is kept word for word and its topics are not repeated', async () => {
  const { out } = await make({ ...PROJECTS.web, 'README.md': mine });
  for (const part of ['Made by us.', 'Because *posters* fail.\n\n```bash\n## not a heading\n```', '## Getting started\n\nAsk Riya.', '## Team\n\nRiya']) assert.ok(out.text.includes(part), part);
  assert.ok(!headings(out.text).includes('Installation'));
  assert.ok(headings(out.text).includes('API'));
  assert.ok(out.text.indexOf('## API') < out.text.indexOf('## Team'));
});

test('editing a generated section makes it yours', async () => {
  const { r, out } = await make(PROJECTS.web);
  r.write({ 'README.md': out.text.replace('## Screens\n', '## Screens\n\nMy own words.\n') });
  r.git('add', '-A');
  const next = await generate(r.dir, { useAI: false });
  assert.match(next.text, /## Screens\n\nMy own words\./);
  assert.ok(!next.text.includes('whack:begin pages'));
  assert.equal(next.text.match(/^## Screens/gm).length, 1);
});

test('new code updates only generated sections', async () => {
  const { r, out } = await make({ ...PROJECTS.web, 'README.md': mine });
  r.write({ 'README.md': out.text, 'src/pages/TeamsPage.jsx': 'export default function TeamsPage() { return <main />; }\n' });
  r.git('add', '-A');
  const next = await generate(r.dir, { useAI: false });
  assert.ok(next.changed);
  assert.match(next.text, /TeamsPage\.jsx/);
  assert.match(next.text, /Because \*posters\* fail/);
});

test('a starter-kit README is replaced', async () => {
  const { out } = await make({ ...PROJECTS.web, 'README.md': '# React + Vite\n\nThis template provides a minimal setup to get React working in Vite with HMR.\n' });
  assert.ok(out.starter);
  assert.doesNotMatch(out.text, /minimal setup/);
});

test('a broken marker never loses text', () => {
  const parts = parse('# A\n\n<!-- whack:begin api 00000000 -->\n## API\n\nkeep me\n');
  assert.ok(parts.some((p) => p.kind === 'human' && p.body.includes('keep me')));
  assert.ok(merge('# A\n\n<!-- whack:begin api 00000000 -->\n## API\n\nkeep me\n', { intro: { title: 'A', body: 'x' }, sections: [] }).text.includes('keep me'));
});

test('claims from a model are dropped unless the repository supports them', () => {
  const facts = { files: ['src/a.js'], corpus: () => 'export function pay() {} 42', problem: '' };
  const out = ground({
    tagline: 'Pays <script>x</script> fast', overview: 'It is 99% accurate.',
    features: [{ title: 'Pay', detail: 'Uses `pay`', files: ['src/a.js'] }, { title: 'Ghost', detail: 'x', files: ['src/none.js'] }, { title: 'Bad', detail: 'Uses `unknownFn`', files: ['src/a.js'] }, { title: 'Two', detail: 'See [x](http://evil.test)', files: ['src/a.js'] }],
  }, facts);
  assert.equal(out.overview, null);
  assert.deepEqual(out.features.map((f) => f.title), ['Pay', 'Two']);
  assert.doesNotMatch(JSON.stringify(out), /evil|script>/);
});

test('a token inside the remote address never reaches the README', async () => {
  const r = repo(PROJECTS.web);
  r.git('remote', 'add', 'origin', 'https://user:s3cr3t@github.com/team/club-hub.git');
  const out = await generate(r.dir, { useAI: false });
  assert.match(out.text, /git clone https:\/\/github\.com\/team\/club-hub\.git/);
  assert.doesNotMatch(out.text, /s3cr3t/);
});

test('an empty repository still gets an honest README', async () => {
  const { out } = await make({ 'notes.txt': 'hello\n' });
  assert.match(out.text, /^<!-- whack:begin intro/);
});

test('the action commits and pushes once, then stops', () => {
  const r = repo(PROJECTS.fintech);
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'whack-bare-'));
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]);
  r.git('remote', 'add', 'origin', bare);
  r.git('push', '-q', 'origin', 'main');
  const go = (mode = 'commit') => r.run('bash', [path.join(TOOL, 'src/readme/publish.sh')], { GITHUB_ACTION_PATH: TOOL, GITHUB_REF_NAME: 'main', WHACK_MODE: mode });
  assert.equal(go('check').status, 1);
  // Someone else pushes in the meantime.
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'whack-other-'));
  execFileSync('git', ['clone', '-q', bare, other]);
  fs.writeFileSync(path.join(other, 'new.txt'), 'x\n');
  execFileSync('git', ['add', '-A'], { cwd: other });
  execFileSync('git', ['-c', 'user.name=o', '-c', 'user.email=o@e.x', 'commit', '-q', '--no-verify', '-m', 'whack: add x'], { cwd: other });
  execFileSync('git', ['push', '-q'], { cwd: other, stdio: 'pipe' });
  const first = go();
  assert.equal(first.status, 0, first.stdout + first.stderr);
  const log = () => execFileSync('git', ['--git-dir', bare, 'log', '--format=%s', 'main'], { encoding: 'utf8' }).trim().split('\n');
  assert.equal(log()[0], 'scribble: refresh readme for recent changes');
  const count = log().length;
  assert.equal(go().status, 0);
  assert.equal(log().length, count);
  assert.equal(go('check').status, 0);
  assert.equal(go('nonsense').status, 1);
});

test('answers kept for a sample app do not decide what the project is for', async () => {
  const shop = 'export function cart() {}\nexport function checkout() {}\nexport function order() {}\nexport function product() {}\nexport function products() {}\nexport function shop() {}\n';
  const own = { 'package.json': '{"name":"practice","dependencies":{"react":"19"}}', 'src/App.jsx': 'export default function App() { return null; }\n' };
  const { out } = await make({ ...own, 'simulations/nestly/package.json': '{"name":"nestly"}', 'server/private/nestly/solutions/A-1/cart.js': shop });
  assert.equal(out.id.domain, null);
  // Without a sample of that name, the same code is the project's own.
  const { out: real } = await make({ ...own, 'server/private/nestly/solutions/A-1/cart.js': shop });
  assert.equal(real.id.domain, 'Commerce');
});

test('a sample named like an ordinary source folder hides nothing', async () => {
  const { out } = await make({ ...PROJECTS.web, 'examples/server/package.json': '{"name":"x"}', 'app/server/orders.js': "import express from 'express';\nconst app = express();\napp.get('/api/orders', list);\n" });
  assert.match(out.text, /orders/);
});
