/**
 * Turns one test file, the project code it uses and the packages behind it into a single script.
 * Bundling only reads and rewrites text: no project or package code runs here.
 */

import fs from 'node:fs';
import { builtinModules, createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import semver from 'semver';
import { SHARED, loadSharedRuntime } from './sharedRuntime.js';
import { MAX_PACKAGES, PackageError, ensurePackage, findVersion } from './packages.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const runtime = path.join(here, 'runtime');
const serverRoot = path.resolve(here, '../../..');
const ownRequire = createRequire(import.meta.url);

const TEST_API = new Set(['vitest', '@jest/globals', 'node:test', 'bun:test', 'mocha']);
const POLYFILLS = {
  assert: 'assert/',
  'assert/strict': path.join(runtime, 'assertStrict.js'),
  buffer: 'buffer/',
  events: 'events/',
  path: 'path-browserify',
  'path/posix': 'path-browserify',
  util: path.join(runtime, 'util.js'),
  url: path.join(runtime, 'url.js'),
  stream: 'stream-browserify',
  string_decoder: 'string_decoder/',
  querystring: 'querystring-es3',
  timers: path.join(runtime, 'timers.js'),
  'timers/promises': path.join(runtime, 'timersPromises.js'),
  process: path.join(runtime, 'process.js'),
  perf_hooks: path.join(runtime, 'perfHooks.js'),
  async_hooks: path.join(runtime, 'asyncHooks.js'),
  crypto: path.join(runtime, 'crypto.cjs'),
  os: path.join(runtime, 'os.cjs'),
  tty: path.join(runtime, 'tty.cjs'),
  diagnostics_channel: path.join(runtime, 'diagnostics.cjs'),
  http: path.join(runtime, 'http.cjs'),
  module: path.join(runtime, 'empty.cjs'),
  worker_threads: path.join(runtime, 'empty.cjs'),
};
const BUILTINS = new Set([...builtinModules, 'sqlite', 'sea']);
const EXTENSIONS = ['.tsx', '.ts', '.mts', '.cts', '.jsx', '.js', '.mjs', '.cjs', '.json'];
const SKIP = Symbol('skip');

/**
 * @param lock maps "name@range" to a version; versions already there are reused, so a ticket always
 *   runs on the packages it was checked with. New ones are added to it.
 * @returns {{ code: string, runtime: string } | { errors: { file: string | null, line: number | null, text: string }[] }}
 */
export async function bundleTest({ projectDirectory, testPath, cacheDirectory, lock, setupFiles = [] }) {
  const project = fs.realpathSync(projectDirectory);
  fs.mkdirSync(cacheDirectory, { recursive: true });
  const cache = fs.realpathSync(cacheDirectory);
  const shared = await loadSharedRuntime(cache);
  const context = { project, cache, lock, workspaces: findWorkspaces(project), shared };

  try {
    const result = await esbuild.build({
      stdin: {
        contents: [...setupFiles, testPath].map((file) => `./${file}`).map((name) => `import ${JSON.stringify(name)};`).join('\n'),
        resolveDir: project,
        sourcefile: 'onward-entry.js',
        loader: 'js',
      },
      absWorkingDir: project,
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'neutral',
      mainFields: ['module', 'main'],
      conditions: ['module', 'node'],
      target: 'es2022',
      resolveExtensions: EXTENSIONS,
      loader: { '.js': 'jsx', '.css': 'empty', '.scss': 'empty', '.svg': 'text', '.txt': 'text', '.md': 'text', '.graphql': 'text' },
      define: {
        'process.env.NODE_ENV': '"test"',
        'import.meta.url': '"file:///project/test.js"',
        'import.meta.env': '{"MODE":"test","DEV":true,"PROD":false}',
        'import.meta.vitest': 'undefined',
        __dirname: '"/project"',
        __filename: '"/project/file.js"',
        global: 'globalThis',
      },
      logLevel: 'silent',
      legalComments: 'none',
      // Projects marked free of side effects would otherwise lose their test file.
      ignoreAnnotations: true,
      plugins: [resolver(context)],
    });
    return { code: result.outputFiles[0].text, runtime: shared.code };
  } catch (error) {
    if (!error.errors) throw error;
    return {
      errors: error.errors.slice(0, 5).map((entry) => ({
        file: entry.location && !entry.location.file.startsWith('..') ? entry.location.file : null,
        line: entry.location?.line ?? null,
        text: entry.text.slice(0, 200),
      })),
    };
  }
}

function resolver({ project, cache, lock, workspaces, shared }) {
  const inside = (file, directory) => file === directory || file.startsWith(directory + path.sep);
  // Real paths, so a path with ".." cannot reach the server's own files.
  const allowed = (file) => inside(file, project) || inside(file, cache);
  const isOwn = (file) => inside(file, runtime) || inside(file, path.join(serverRoot, 'node_modules'));

  return {
    name: 'onward',
    setup(build) {
      build.onResolve({ filter: /.*/ }, async (args) => {
        if (args.pluginData === SKIP || args.kind === 'entry-point') return undefined;
        if (/^(https?:)?\/\//.test(args.path) || args.path.startsWith('data:')) return { errors: [{ text: 'Imports from the web are not available.' }] };
        const fromOwn = isOwn(args.importer);
        if (TEST_API.has(args.path)) return sharedModule(SHARED.api);

        const builtin = args.path.replace(/^node:/, '').replace(/\/$/, '');
        if (BUILTINS.has(builtin) && !(fromOwn && args.path.endsWith('/'))) {
          const polyfill = POLYFILLS[builtin];
          if (!polyfill) return { path: builtin, namespace: 'onward-missing' };
          return sharedModule(path.isAbsolute(polyfill) ? polyfill : ownRequire.resolve(polyfill));
        }
        const resolve = (name, resolveDir) => build.resolve(name, { resolveDir, kind: args.kind, importer: args.importer, pluginData: SKIP });

        if (fromOwn) {
          const own = await resolve(args.path, args.resolveDir);
          return own.errors.length === 0 ? (sharedModule(own.path, own) ?? own) : own;
        }
        if (args.path.startsWith('.') || path.isAbsolute(args.path) || args.path.startsWith('#')) return check(await resolve(args.path, args.resolveDir));

        const { name, subpath } = splitName(args.path);
        const fromProject = inside(args.importer, project) || args.importer === '' || args.importer.endsWith('onward-entry.js');
        if (fromProject) {
          const aliased = await resolve(args.path, args.resolveDir);
          // tsconfig paths, baseUrl and a package importing itself by name.
          if (aliased.errors.length === 0 && inside(fs.realpathSync(aliased.path), project)) return aliased;
          const workspace = workspaces.get(name);
          if (workspace) {
            for (const guess of workspaceGuesses(workspace, subpath)) {
              const found = await resolve(guess, project);
              if (found.errors.length === 0) return check(found);
            }
          }
        }
        try {
          return check(await resolvePackage({ name, args, resolve }));
        } catch (error) {
          if (!(error instanceof PackageError)) throw error;
          // An optional package that is missing only matters if it is really used.
          if (args.kind === 'require-call') return { path: name, namespace: 'onward-missing' };
          return { errors: [{ text: `The package "${name}" cannot be used here (${error.message}).` }] };
        }
      });

      build.onLoad({ filter: /.*/, namespace: 'onward-missing' }, ({ path: name }) => ({
        contents: `module.exports = globalThis.__onwardMissing(${JSON.stringify(name)});`,
        loader: 'js',
      }));

      // These are already loaded when the bundle starts, so it only refers to them.
      build.onLoad({ filter: /.*/, namespace: 'onward-shared' }, ({ path: file }) => ({ contents: shared.stubs.get(file), loader: 'js' }));

      function sharedModule(file, otherwise = { path: file }) {
        return shared.stubs.has(file) ? { path: file, namespace: 'onward-shared' } : otherwise;
      }

      function check(result) {
        if (result.errors.length > 0 || result.namespace !== 'file') return result;
        let real;
        try {
          real = fs.realpathSync(result.path);
        } catch {
          return result;
        }
        return allowed(real) ? result : { errors: [{ text: 'That import is outside the project.' }] };
      }

      async function resolvePackage({ name, args, resolve }) {
        const range = rangeFor(name, args.importer || path.join(args.resolveDir, 'x.js'), project, cache);
        if (!range) throw new PackageError('not_in_package_json');
        const key = `${name}@${range}`;
        if (!lock[key]) {
          const reusable = !range.startsWith('npm:') && Object.entries(lock).find(([known, version]) => known.startsWith(`${name}@`) && semver.satisfies(version, range));
          const alias = aliasOf(range);
          const version = reusable?.[1] ?? (await findVersion(alias?.name ?? name, alias?.range ?? range));
          if (!version) throw new PackageError('no_version');
          if (Object.keys(lock).length >= MAX_PACKAGES) throw new PackageError('too_many_packages');
          lock[key] = version;
        }
        const real = aliasOf(range)?.name ?? name;
        const wanted = real === name ? args.path : args.path.replace(name, real);
        return resolve(wanted, await ensurePackage(cache, real, lock[key]));
      }
    },
  };
}

/** The range the importing code asks for, looking at the nearest package.json files. */
function rangeFor(name, importer, project, cache) {
  const top = importer.startsWith(cache + path.sep) ? cache : project;
  const rootPackage = readJson(path.join(project, 'package.json'));
  const rootRange = rootPackage && declared(rootPackage, name);
  for (let directory = path.dirname(importer); directory.startsWith(top); directory = path.dirname(directory)) {
    const manifest = readJson(path.join(directory, 'package.json'));
    const range = manifest?.dependencies?.[name] ?? manifest?.optionalDependencies?.[name];
    if (range) return range;
    // Peers come from the project, so there is one copy of React and the like.
    if (manifest?.peerDependencies?.[name]) return (top === cache ? rootRange : manifest.devDependencies?.[name]) ?? manifest.peerDependencies[name];
    if (top === project && manifest?.devDependencies?.[name]) return manifest.devDependencies[name];
    if (directory === top) break;
  }
  return rootRange ?? null;
}

const declared = (manifest, name) =>
  manifest.dependencies?.[name] ?? manifest.devDependencies?.[name] ?? manifest.peerDependencies?.[name] ?? manifest.optionalDependencies?.[name];

function aliasOf(range) {
  const match = /^npm:((?:@[^/]+\/)?[^@]+)(?:@(.+))?$/.exec(range);
  return match && { name: match[1], range: match[2] ?? 'latest' };
}

function splitName(specifier) {
  const parts = specifier.split('/');
  const length = specifier.startsWith('@') ? 2 : 1;
  return { name: parts.slice(0, length).join('/'), subpath: parts.slice(length).join('/') };
}

/** Packages of a monorepo that import each other by name. */
function findWorkspaces(project) {
  const found = new Map();
  const visit = (directory, depth) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      const child = path.join(directory, entry.name);
      const name = readJson(path.join(child, 'package.json'))?.name;
      if (typeof name === 'string') found.set(name, `./${path.relative(project, child).split(path.sep).join('/')}`);
      if (depth < 2) visit(child, depth + 1);
    }
  };
  visit(project, 0);
  const rootName = readJson(path.join(project, 'package.json'))?.name;
  if (typeof rootName === 'string') found.set(rootName, '.');
  return found;
}

// The built output is not in the repository, so the source stands in for it.
const workspaceGuesses = (directory, subpath) =>
  subpath
    ? [`${directory}/src/${subpath}`, `${directory}/${subpath}`, `${directory}/src/${subpath}/index`]
    : [`${directory}/src/index`, `${directory}/src/main`, `${directory}/index`, `${directory}/lib/index`, directory];

const jsonCache = new Map();
function readJson(file) {
  try {
    const stamp = fs.statSync(file).mtimeMs;
    const known = jsonCache.get(file);
    if (known?.stamp === stamp) return known.value;
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    jsonCache.set(file, { stamp, value });
    return value;
  } catch {
    return null;
  }
}
