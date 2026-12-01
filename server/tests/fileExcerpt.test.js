import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileExcerpt } from '../src/services/ai/fileExcerpt.js';

const filler = (count) => Array.from({ length: count }, (_, index) => `const filler${index} = ${index};`).join('\n');
const long = `import first from 'first';\n${filler(1500)}\nfunction parseArcRadius(text) {\n  return Number(text);\n}\n${filler(1500)}`;

test('a short file is shown whole', () => {
  assert.equal(fileExcerpt('const a = 1;', [['anything', 1]]), 'const a = 1;');
});

test('a long file shows its start and the part that was asked about', () => {
  const shown = fileExcerpt(long, [['What does parseArcRadius do?', 3]]);
  assert.match(shown, /import first/);
  assert.match(shown, /function parseArcRadius/);
  assert.match(shown, /not shown/);
  assert.ok(shown.length < 20_000);
});

test('the ticket finds the part when the question does not', () => {
  assert.match(fileExcerpt(long, [['Where do I start?', 3], ['Arc radius is read wrong', 1]]), /function parseArcRadius/);
});

test('one very long line does not fill the excerpt', () => {
  assert.ok(fileExcerpt(`${'x'.repeat(50_000)}\n${long}`, [['parseArcRadius', 3]]).includes('function parseArcRadius'));
});
