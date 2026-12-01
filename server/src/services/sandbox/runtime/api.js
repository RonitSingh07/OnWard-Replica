/** describe, it, expect and mocks, as Vitest, Jest, Mocha and node:test tests expect them. */
import * as chai from 'chai';
import { JestAsymmetricMatchers, JestChaiExpect, JestExtend, ASYMMETRIC_MATCHERS_OBJECT, GLOBAL_EXPECT, customMatchers, getState, setState } from '@vitest/expect';
import * as spy from '@vitest/spy';
import nodeAssert from 'assert/';
import { runNextTimer } from './globals.js';

globalThis.__vitest_worker__ ??= { config: {}, environment: {} };
chai.use(JestExtend);
chai.use(JestChaiExpect);
chai.use(JestAsymmetricMatchers);

export const expect = (value, message) => {
  const { assertionCalls } = getState(expect);
  setState({ assertionCalls: (assertionCalls ?? 0) + 1 }, expect);
  return chai.expect(value, message);
};
Object.assign(expect, chai.expect, globalThis[ASYMMETRIC_MATCHERS_OBJECT]);
expect.getState = () => getState(expect);
expect.setState = (state) => setState(state, expect);
globalThis[GLOBAL_EXPECT] = expect;
setState({ assertionCalls: 0, isExpectingAssertions: false, expectedAssertionsNumber: null, environment: 'node', testPath: '/project/test.js', currentTestName: '' }, expect);
expect.extend = (matchers) => chai.expect.extend(expect, matchers);
expect.extend(customMatchers);
expect.soft = expect;
expect.assertions = (count) => setState({ expectedAssertionsNumber: count }, expect);
expect.hasAssertions = () => setState({ isExpectingAssertions: true }, expect);
expect.unreachable = (message) => chai.assert.fail(message ?? 'expected not to be reached');
export const assert = chai.assert;
export const should = chai.should;

// Tests and results live in this module, out of reach of the project's code.
const root = { name: '', children: [], before: [], after: [], beforeEach: [], afterEach: [], mode: 'run', parent: null };
let current = root;
const results = [];
let finished = false;
let fatal = null;
let anyOnly = false;

function suite(mode) {
  return (name, optionsOrBody, maybeBody) => {
    const body = typeof optionsOrBody === 'function' ? optionsOrBody : maybeBody;
    const child = { name: nameOf(name), children: [], before: [], after: [], beforeEach: [], afterEach: [], mode, parent: current };
    if (mode === 'only') anyOnly = true;
    current.children.push(child);
    const outer = current;
    current = child;
    try {
      body?.call({ timeout() {}, slow() {}, retries() {} });
    } finally {
      current = outer;
    }
  };
}
function testCase(mode) {
  return (name, optionsOrBody, maybeBody) => {
    const body = typeof optionsOrBody === 'function' ? optionsOrBody : typeof maybeBody === 'function' ? maybeBody : null;
    if (typeof name === 'function') return testCase(mode)(name.name || 'test', name);
    const skipped = optionsOrBody?.skip || optionsOrBody?.todo;
    if (mode === 'only') anyOnly = true;
    current.children.push({ name: nameOf(name), body, mode: skipped || !body ? 'skip' : mode, fails: mode === 'fails', parent: current, test: true });
    return undefined;
  };
}
const nameOf = (name) => (typeof name === 'function' ? name.name : String(name));

function each(run) {
  return (first, ...values) => {
    const rows = Array.isArray(first?.raw ? null : first) ? first : tableRows(first, values);
    return (name, optionsOrBody, maybeBody) => {
      const body = typeof optionsOrBody === 'function' ? optionsOrBody : maybeBody;
      rows.forEach((row, index) => {
        const args = Array.isArray(row) ? row : [row];
        run(format(nameOf(name), args, index), body && (() => body(...args)));
      });
    };
  };
}
function tableRows(strings, values) {
  const keys = strings[0].split('|').map((key) => key.trim()).filter(Boolean);
  const rows = [];
  for (let index = 0; index < values.length; index += keys.length) rows.push(Object.fromEntries(keys.map((key, at) => [key, values[index + at]])));
  return rows;
}
function format(name, args, index) {
  let at = 0;
  return name
    .replace(/%[sdifjop#%]/g, (token) => (token === '%%' ? '%' : token === '%#' ? String(index) : at < args.length ? show(args[at++]) : token))
    .replace(/\$(\w+(?:\.\w+)*)/g, (token, key) => {
      const value = key.split('.').reduce((object, part) => object?.[part], args[0]);
      return value === undefined ? token : show(value);
    });
}
function show(value) {
  if (typeof value === 'string') return value;
  try {
    return (typeof value === 'object' && JSON.stringify(value)) || String(value);
  } catch {
    return '[value]';
  }
}

function build(make) {
  const run = make('run');
  run.only = make('only');
  run.skip = make('skip');
  run.todo = make('skip');
  run.fails = make('fails');
  run.concurrent = run;
  run.sequential = run;
  run.shuffle = run;
  run.skipIf = (condition) => (condition ? run.skip : run);
  run.runIf = (condition) => (condition ? run : run.skip);
  run.each = each(run);
  run.for = (rows) => (name, body) => rows.forEach((row, index) => run(format(nameOf(name), Array.isArray(row) ? row : [row], index), () => body(row, { expect })));
  run.only.each = each(run.only);
  run.skip.each = each(run.skip);
  run.extend = () => run;
  run.retry = run;
  return run;
}
export const describe = build(suite);
export const it = build(testCase);
export const test = Object.assign(build(testCase), { describe, test: undefined });
export const suiteApi = describe;
export { describe as suite, describe as context, it as specify };
export const xit = it.skip;
export const xdescribe = describe.skip;
export const fit = it.only;
export const fdescribe = describe.only;

const hook = (list) => (first, second) => current[list].push(typeof first === 'function' ? first : second);
export const beforeAll = hook('before');
export const afterAll = hook('after');
export const beforeEach = hook('beforeEach');
export const afterEach = hook('afterEach');
export { beforeAll as before, afterAll as after };
Object.assign(test, { before: beforeAll, after: afterAll, beforeEach, afterEach, it });

const stubbed = [];
let fakeTime = null;
function useFakeTimers() {
  throw new Error('Fake timers are not available in the sandbox');
}
export const vi = {
  fn: spy.fn,
  spyOn: spy.spyOn,
  isMockFunction: spy.isMockFunction,
  mocked: (value) => value,
  clearAllMocks: () => (spy.clearAllMocks(), vi),
  resetAllMocks: () => (spy.resetAllMocks(), vi),
  restoreAllMocks: () => (spy.restoreAllMocks(), vi),
  useFakeTimers,
  useRealTimers: () => ((fakeTime = null), vi),
  isFakeTimers: () => fakeTime !== null,
  hoisted: (factory) => factory(),
  setConfig() {},
  resetModules: () => vi,
  stubGlobal(name, value) {
    stubbed.push([name, globalThis[name]]);
    globalThis[name] = value;
    return vi;
  },
  unstubAllGlobals() {
    for (const [name, value] of stubbed.splice(0).reverse()) globalThis[name] = value;
    return vi;
  },
  stubEnv(name, value) {
    process.env[name] = value;
    return vi;
  },
  unstubAllEnvs() {
    process.env = { NODE_ENV: 'test' };
    return vi;
  },
  async waitFor(check, options = {}) {
    const until = Date.now() + 1000;
    for (let tries = 0; ; tries += 1) {
      try {
        return await check();
      } catch (error) {
        if (tries > 50 || Date.now() > until) throw error;
        await new Promise((resolve) => setTimeout(resolve, options.interval ?? 20));
      }
    }
  },
};
for (const name of ['mock', 'doMock', 'unmock', 'importActual', 'importMock']) {
  vi[name] = () => {
    throw new Error('Replacing modules is not available in the sandbox');
  };
}
export const jest = Object.assign(Object.create(vi), { setTimeout() {}, retryTimes() {} });
export const mock = { fn: spy.fn, method: spy.spyOn, restoreAll: () => vi.restoreAllMocks(), reset: () => vi.resetAllMocks() };
Object.assign(test, { mock });
export const expectTypeOf = () => new Proxy(() => {}, { get: () => expectTypeOf(), apply: () => expectTypeOf() });
export const assertType = () => {};
export default Object.assign(test, { mock });

Object.assign(globalThis, {
  expect, describe, it, test, suite: describe, context: describe, specify: it, xit, xdescribe, fit, fdescribe, beforeAll, afterAll, beforeEach, afterEach, before: beforeAll, after: afterAll, vi, jest, expectTypeOf, assertType,
});

async function call(body, args = []) {
  const state = { timeout() {}, slow() {}, retries() {}, skip: () => undefined };
  if (body.length > args.length && body.length === 1 && !/^(async\s*)?(\(\s*\{|\{)/.test(Function.prototype.toString.call(body))) {
    // A single plain argument: "done" in Jest and Mocha, the context in Vitest and node:test.
    return new Promise((resolve, reject) => {
      const done = Object.assign((error) => (error ? reject(error) : resolve()), contextFor(), { fail: reject });
      let value;
      try {
        value = body.call(state, done);
      } catch (error) {
        reject(error);
        return;
      }
      const usesDone = /^(async\s*)?(function\s*\w*\s*)?\(?\s*(done|cb|callback|next|end)\b/.test(Function.prototype.toString.call(body));
      if (!usesDone || typeof value?.then === 'function') Promise.resolve(value).then(() => resolve(), reject);
    });
  }
  return body.call(state, ...(args.length ? args : [contextFor()]));
}
const contextFor = () => ({
  expect,
  assert: nodeAssert,
  plan() {},
  timeout() {},
  after() {},
  before() {},
  beforeEach() {},
  afterEach() {},
  task: { name: '' },
  signal: new AbortController().signal,
  mock,
  skip() {},
  diagnostic() {},
  onTestFinished() {},
  onTestFailed() {},
  test: async (name, body) => call(body),
});

async function runSuite(node, path, skip, only) {
  const here = node.name ? [...path, node.name] : path;
  const off = skip || node.mode === 'skip';
  const within = only || node.mode === 'only';
  let failure = null;
  if (!off) {
    try {
      for (const body of node.before) await call(body);
    } catch (error) {
      failure = error ?? new Error('hook failed');
    }
  }
  for (const child of node.children) {
    if (!child.test) {
      await runSuite(child, here, off || failure !== null, within);
      continue;
    }
    const name = [...here, child.name].join(' > ');
    if (off || child.mode === 'skip' || (anyOnly && !within && child.mode !== 'only')) continue;
    if (failure) {
      results.push({ name, passed: false });
      continue;
    }
    results.push({ name, passed: await runTest(child, name) });
  }
  if (!off) for (const body of node.after) await call(body).catch(() => {});
}
async function runTest(child, name) {
  const chain = [];
  for (let node = child.parent; node; node = node.parent) chain.unshift(node);
  setState({ assertionCalls: 0, isExpectingAssertions: false, expectedAssertionsNumber: null, currentTestName: name }, expect);
  let passed = true;
  try {
    for (const node of chain) for (const body of node.beforeEach) await call(body);
    await call(child.body);
    const state = getState(expect);
    if (state.expectedAssertionsNumber !== null && state.expectedAssertionsNumber !== undefined) {
      const wanted = typeof state.expectedAssertionsNumber === 'function' ? state.expectedAssertionsNumber() : state.expectedAssertionsNumber;
      if (wanted !== state.assertionCalls) passed = false;
    }
    if (state.isExpectingAssertions && state.assertionCalls === 0) passed = false;
  } catch (error) {
    passed = false;
    globalThis.__onwardLastError = String(error?.message ?? error).slice(0, 300);
  }
  for (const node of chain.reverse()) {
    for (const body of node.afterEach) {
      try {
        await call(body);
      } catch {
        passed = false;
      }
    }
  }
  return child.fails ? !passed : passed;
}

let started = false;
const report = JSON.stringify;
Object.defineProperty(globalThis, '__onward', {
  value: Object.freeze({
    start() {
      if (started) return;
      started = true;
      runSuite(root, [], false, false).then(
        () => (finished = true),
        (error) => {
          fatal = String(error?.message ?? error).slice(0, 200);
          finished = true;
        },
      );
    },
    step: () => {
      try {
        return runNextTimer();
      } catch {
        return true;
      }
    },
    state: () => report({ finished, fatal, results, lastError: globalThis.__onwardLastError ?? null }),
    finished: () => finished,
  }),
});
