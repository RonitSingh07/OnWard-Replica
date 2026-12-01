/** The globals and test functions are the same in every run, so they are bundled once and kept on disk. */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const directory = path.join(path.dirname(fileURLToPath(import.meta.url)), 'runtime');
const lockFile = path.resolve(directory, '../../../../package-lock.json');
const ownRequire = createRequire(import.meta.url);

/** Files that exist once per run: timers and Buffer would not work with two copies. */
export const SHARED = {
  globals: path.join(directory, 'globals.js'),
  api: path.join(directory, 'api.js'),
  buffer: ownRequire.resolve('buffer/'),
  assert: ownRequire.resolve('assert/'),
};
const COMMON_JS = new Set(['buffer', 'assert']);

/** @returns {Promise<{ code: string, stubs: Map<string, string> }>} the script to run first, and what each shared file is replaced with */
export async function loadSharedRuntime(cacheDirectory) {
  const file = path.join(cacheDirectory, `runtime-${fingerprint()}.json`);
  let built;
  try {
    built = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    built = await build();
    const partial = `${file}.${process.pid}`;
    fs.writeFileSync(partial, JSON.stringify(built));
    fs.renameSync(partial, file);
  }
  return { code: built.code, stubs: new Map(Object.entries(SHARED).map(([name, source]) => [source, stub(name, built.exports[name])])) };
}

async function build() {
  const entry = [
    ...Object.entries(SHARED).map(([name, file]) => (COMMON_JS.has(name) ? `import ${name} from ${JSON.stringify(file)};` : `import * as ${name} from ${JSON.stringify(file)};`)),
    `globalThis.__onwardShared = { ${Object.keys(SHARED).join(', ')} };`,
  ].join('\n');
  const options = { bundle: true, write: false, platform: 'neutral', mainFields: ['module', 'main'], conditions: ['module', 'node'], target: 'es2022', define: { 'process.env.NODE_ENV': '"test"', global: 'globalThis' }, logLevel: 'silent', legalComments: 'none', alias: ALIASES };
  const stdin = { contents: entry, resolveDir: directory, loader: 'js' };
  const { outputFiles } = await esbuild.build({ ...options, stdin, format: 'iife', minifyWhitespace: true, minifySyntax: true, ignoreAnnotations: true });
  const exports = {};
  for (const name of Object.keys(SHARED)) {
    if (COMMON_JS.has(name)) continue;
    const { metafile } = await esbuild.build({ ...options, entryPoints: [SHARED[name]], format: 'esm', metafile: true, outdir: 'out', ignoreAnnotations: true });
    exports[name] = Object.values(metafile.outputs)[0].exports;
  }
  return { code: outputFiles[0].text, exports };
}

function stub(name, names) {
  const value = `globalThis.__onwardShared.${name}`;
  if (COMMON_JS.has(name)) return `module.exports = ${value};`;
  return names.map((key) => (key === 'default' ? `export default ${value}.default;` : `export const ${key} = ${value}.${key};`)).join('\n');
}

// What the packages above ask Node.js for.
const ALIASES = {
  assert: ownRequire.resolve('assert/'),
  buffer: ownRequire.resolve('buffer/'),
  events: ownRequire.resolve('events/'),
  url: path.join(directory, 'url.js'),
};

function fingerprint() {
  const hash = createHash('sha256').update(fs.readFileSync(fileURLToPath(import.meta.url)));
  for (const name of fs.readdirSync(directory).sort()) hash.update(fs.readFileSync(path.join(directory, name)));
  if (fs.existsSync(lockFile)) hash.update(fs.readFileSync(lockFile));
  return hash.digest('hex').slice(0, 16);
}
