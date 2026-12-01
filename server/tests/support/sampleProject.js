/** A tiny public project, before and after a fix, as the archives GitHub would send. */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as tar from 'tar';

export const BASE_SHA = 'c'.repeat(40);
export const FIX_SHA = 'b'.repeat(40);
export const BROKEN = 'export function total(items) {\n  return items.length;\n}\n';
export const FIXED = 'export function total(items) {\n  return items.reduce((sum, item) => sum + item.price, 0); // SECRET_FIX\n}\n';

const common = {
  'package.json': JSON.stringify({ name: 'service-1', type: 'module', scripts: { test: 'node --test' } }),
  LICENSE: 'MIT License\n\nPermission is hereby granted, free of charge, to any person',
  'README.md': '# Orders',
  '.env': 'SECRET=1',
};
const before = {
  ...common,
  'src/routes/orders.js': BROKEN,
  'tests/orders.test.js': "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { total } from '../src/routes/orders.js';\ntest('an empty order is free', () => assert.equal(total([]), 0));\n",
};
const after = {
  ...before,
  'src/routes/orders.js': FIXED,
  'tests/orders.test.js': `${before['tests/orders.test.js']}test('adds up the prices', () => assert.equal(total([{ price: 2 }, { price: 3 }]), 5)); // HIDDEN_TEST\n`,
};

export function writeProject(directory, files) {
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(directory, name)), { recursive: true });
    fs.writeFileSync(path.join(directory, name), content);
  }
}

export function archive(sha) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'onward-archive-'));
  writeProject(path.join(directory, 'service-1'), sha === FIX_SHA ? after : before);
  fs.symlinkSync('/etc', path.join(directory, 'service-1', 'link'));
  const file = path.join(directory, 'project.tgz');
  tar.c({ sync: true, gzip: true, cwd: directory, file }, ['service-1']);
  const bytes = fs.readFileSync(file);
  fs.rmSync(directory, { recursive: true, force: true });
  return bytes;
}
