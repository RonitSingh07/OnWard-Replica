/** Staged changes with the type a person would give them. "before" is committed, "after" is staged. */
const orders = `const db = require('./db');

function getOrder(id) {
  const order = db.orders.find((o) => o.id === id);
  return order.total * 1.18;
}

async function listOrders(userId) {
  const orders = await db.fetchAll(userId);
  const result = [];
  for (const order of orders) {
    const details = await db.details(order.id);
    result.push({ ...order, details });
  }
  return result;
}

module.exports = { getOrder, listOrders };
`;
const card = `export default function Card({ item }) {
  return (
    <div className="card">
      <h2 className="title">{item.name}</h2>
      <p className="price">{item.price}</p>
      <button className="buy">Buy</button>
    </div>
  );
}
`;
const py = `import json


def load_users(path):
    with open(path) as handle:
        return json.load(handle)


def average(values):
    return sum(values) / len(values)


def page(items, number, size):
    start = number * size
    return items[start:start + size + 1]
`;
const readme = '# Shop\n\nA shop.\n\n## Installation\n\nRun npm install.\n\n## License\n\nMIT\n';

export default [
  { name: 'new login component', want: 'whack', before: { 'src/App.jsx': card }, after: { 'src/auth/GoogleLogin.jsx': `import { useState } from 'react';\nimport { signIn } from './google';\n\nexport default function GoogleLogin() {\n  const [busy, setBusy] = useState(false);\n  async function handleClick() {\n    setBusy(true);\n    await signIn();\n    setBusy(false);\n  }\n  return <button disabled={busy} onClick={handleClick}>Sign in with Google</button>;\n}\n` } },
  { name: 'new express endpoint', want: 'whack', before: { 'src/routes.js': "const router = require('express').Router();\nrouter.get('/orders', list);\nmodule.exports = router;\n" }, after: { 'src/routes.js': "const router = require('express').Router();\nrouter.get('/orders', list);\nrouter.post('/orders', create);\nrouter.delete('/orders/:id', remove);\nmodule.exports = router;\n" } },
  { name: 'new python function', want: 'whack', before: { 'app.py': py }, after: { 'app.py': `${py}\n\ndef export_csv(items, path):\n    with open(path, "w") as handle:\n        for item in items:\n            handle.write(",".join(item) + "\\n")\n` } },
  { name: 'new Go handler', want: 'whack', before: { 'main.go': 'package main\n\nfunc main() {\n\trun()\n}\n' }, after: { 'main.go': 'package main\n\nfunc main() {\n\trun()\n}\n\nfunc ExportReport(id string) (string, error) {\n\trow := find(id)\n\tout := format(row)\n\treturn out, nil\n}\n' } },
  { name: 'feature with its tests and docs', want: 'whack', before: { 'README.md': readme, 'src/cart.js': 'export const total = (items) => items.length;\n' }, after: { 'src/coupons.js': 'export function applyCoupon(cart, code) {\n  const rate = { SAVE10: 0.1, SAVE20: 0.2 }[code];\n  return cart.total - cart.total * rate;\n}\n', 'tests/coupons.test.js': "import { applyCoupon } from '../src/coupons.js';\ntest('takes ten percent off', () => {\n  expect(applyCoupon({ total: 100 }, 'SAVE10')).toBe(90);\n});\n", 'README.md': readme.replace('A shop.', 'A shop with coupons.') } },
  { name: 'missing order guard', want: 'unbreak', before: { 'src/orders.js': orders }, after: { 'src/orders.js': orders.replace('  return order.total', '  if (!order) return null;\n  return order.total') } },
  { name: 'timeout on a request', want: 'unbreak', before: { 'src/api.js': "export async function load(url) {\n  const res = await fetch(url);\n  return res.json();\n}\n" }, after: { 'src/api.js': "export async function load(url) {\n  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });\n  if (!res.ok) throw new Error('request failed');\n  return res.json();\n}\n" } },
  { name: 'missing await', want: 'unbreak', before: { 'src/save.js': 'export async function save(user) {\n  const saved = db.insert(user);\n  return saved.id;\n}\n' }, after: { 'src/save.js': 'export async function save(user) {\n  const saved = await db.insert(user);\n  return saved.id;\n}\n' } },
  { name: 'off by one page', want: 'unbreak', before: { 'app.py': py }, after: { 'app.py': py.replace('start + size + 1', 'start + size') } },
  { name: 'divide by zero', want: 'unbreak', before: { 'app.py': py }, after: { 'app.py': py.replace('    return sum', '    if not values:\n        return 0\n    return sum') } },
  { name: 'wrong comparison', want: 'unbreak', before: { 'src/age.js': 'export function isAdult(age) {\n  return age > 18;\n}\n' }, after: { 'src/age.js': 'export function isAdult(age) {\n  return age >= 18;\n}\n' } },
  { name: 'java null check', want: 'unbreak', before: { 'src/Cart.java': 'public class Cart {\n  public int total(Order order) {\n    return order.getTotal();\n  }\n}\n' }, after: { 'src/Cart.java': 'public class Cart {\n  public int total(Order order) {\n    if (order == null) {\n      return 0;\n    }\n    return order.getTotal();\n  }\n}\n' } },
  { name: 'dashboard css', want: 'polish', before: { 'src/dashboard.css': '.grid { display: block; }\n' }, after: { 'src/dashboard.css': '.grid {\n  display: grid;\n  gap: 16px;\n  padding: 24px;\n}\n@media (max-width: 600px) {\n  .grid { grid-template-columns: 1fr; }\n}\n' } },
  { name: 'restyled markup', want: 'polish', before: { 'src/Card.jsx': card }, after: { 'src/Card.jsx': card.replace('"card"', '"card rounded-xl shadow p-4"').replace('"title"', '"title text-lg font-bold"').replace('"buy"', '"buy bg-blue-600 text-white"') } },
  { name: 'copy change on a page', want: 'polish', before: { 'src/Card.jsx': card }, after: { 'src/Card.jsx': card.replace('>Buy<', '>Add to basket<') } },
  { name: 'trained classifier', want: 'brainwave', before: { 'app.py': py }, after: { 'ml/train.py': 'import pandas as pd\nfrom sklearn.ensemble import RandomForestClassifier\nfrom sklearn.model_selection import train_test_split\n\n\ndef train(path):\n    data = pd.read_csv(path)\n    x, y = data.drop(columns="label"), data["label"]\n    a, b, c, d = train_test_split(x, y)\n    model = RandomForestClassifier()\n    model.fit(a, c)\n    return model\n' } },
  { name: 'gemini summary', want: 'brainwave', before: { 'src/notes.js': 'export const notes = [];\n' }, after: { 'src/summarize.js': "import { GoogleGenAI } from '@google/genai';\n\nconst ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });\n\nexport async function summarizeNote(note) {\n  const reply = await ai.models.generateContent({ model: 'gemini', contents: note });\n  return reply.text;\n}\n" } },
  { name: 'prompt edit', want: 'brainwave', before: { 'prompts/tutor.md': 'You are a tutor.\n' }, after: { 'prompts/tutor.md': 'You are a patient tutor.\nAsk one question at a time.\n' } },
  { name: 'prototype folder', want: 'experiment', before: { 'app.py': py }, after: { 'experiments/voice_search.py': 'import speech\n\n\ndef listen():\n    return speech.record()\n' } },
  { name: 'marked as a spike', want: 'experiment', before: { 'src/a.js': 'export const a = 1;\n' }, after: { 'src/poc-offline.js': '// Quick try: proof of concept for offline mode\nexport function cacheAll() {\n  return caches.open("v1");\n}\n' } },
  { name: 'rename a function', want: 'blueprint', before: { 'src/orders.js': orders }, after: { 'src/orders.js': orders.replaceAll('listOrders', 'ordersForUser') } },
  { name: 'move a file', want: 'blueprint', before: { 'src/orders.js': orders }, after: { 'src/orders.js': null, 'src/services/orders.js': orders } },
  { name: 'extract a module', want: 'blueprint', before: { 'src/cart.js': "function parsePrice(text) {\n  const digits = text.replace('$', '');\n  return Number(digits);\n}\n\nexport function total(items) {\n  return items.map((i) => parsePrice(i.price)).reduce((a, b) => a + b, 0);\n}\n" }, after: { 'src/cart.js': "import { parsePrice } from './price.js';\n\nexport function total(items) {\n  return items.map((i) => parsePrice(i.price)).reduce((a, b) => a + b, 0);\n}\n", 'src/price.js': "export function parsePrice(text) {\n  const digits = text.replace('$', '');\n  return Number(digits);\n}\n" } },
  { name: 'reformat only', want: 'blueprint', before: { 'src/a.js': 'export function a() {\n    return { x: 1,\n        y: 2 };\n}\n' }, after: { 'src/a.js': 'export function a() {\n  return { x: 1, y: 2 };\n}\n' } },
  { name: 'delete dead code', want: 'blueprint', before: { 'src/old.js': orders, 'src/a.js': 'export const a = 1;\n' }, after: { 'src/old.js': null } },
  { name: 'add a dependency', want: 'blueprint', before: { 'package.json': '{\n  "dependencies": {\n    "express": "^5.0.0"\n  }\n}\n' }, after: { 'package.json': '{\n  "dependencies": {\n    "cors": "^2.8.5",\n    "express": "^5.0.0"\n  }\n}\n' } },
  { name: 'readme install steps', want: 'scribble', before: { 'README.md': readme }, after: { 'README.md': readme.replace('Run npm install.', 'Run npm ci, then npm start.') } },
  { name: 'comments only', want: 'scribble', before: { 'src/orders.js': orders }, after: { 'src/orders.js': orders.replace('function getOrder', '/** Finds an order and adds tax. */\nfunction getOrder') } },
  { name: 'docs page', want: 'scribble', before: { 'app.py': py }, after: { 'docs/deployment.md': '# Deployment\n\nPush to main.\n' } },
  { name: 'parallel queries', want: 'tune', before: { 'src/orders.js': orders }, after: { 'src/orders.js': orders.replace(/ {2}const result = \[\];[\s\S]*? {2}return result;/, '  return Promise.all(orders.map(async (order) => ({ ...order, details: await db.details(order.id) })));') } },
  { name: 'python cache', want: 'tune', before: { 'app.py': py }, after: { 'app.py': py.replace('import json', 'import json\nfrom functools import lru_cache').replace('def load_users', '@lru_cache(maxsize=32)\ndef load_users') } },
  { name: 'database index', want: 'tune', before: { 'db/a.sql': 'CREATE TABLE users (id int);\n' }, after: { 'db/b.sql': 'CREATE INDEX idx_users_email ON users (email);\n' } },
  { name: 'memoized component', want: 'tune', before: { 'src/List.jsx': "import { useState } from 'react';\nexport function List({ items }) {\n  const [q] = useState('');\n  const shown = items.filter((i) => i.name.includes(q));\n  return <ul>{shown.length}</ul>;\n}\n" }, after: { 'src/List.jsx': "import { useMemo, useState } from 'react';\nexport function List({ items }) {\n  const [q] = useState('');\n  const shown = useMemo(() => items.filter((i) => i.name.includes(q)), [items, q]);\n  return <ul>{shown.length}</ul>;\n}\n" } },
  { name: 'new tests', want: 'checkpoint', before: { 'src/a.js': 'export const a = 1;\n' }, after: { 'tests/a.test.js': "import { a } from '../src/a.js';\ntest('a is one', () => {\n  expect(a).toBe(1);\n});\n" } },
  { name: 'python tests', want: 'checkpoint', before: { 'app.py': py }, after: { 'test_app.py': 'from app import average\n\n\ndef test_average():\n    assert average([1, 3]) == 2\n' } },
];
