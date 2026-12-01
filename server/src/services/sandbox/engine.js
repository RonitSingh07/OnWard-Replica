/**
 * Runs a bundle in QuickJS compiled to WebAssembly. The code inside sees a language and nothing else:
 * no files, no network, no environment, no Node.js. Memory and time are limited.
 */

import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core';
import variant from '@jitl/quickjs-ng-wasmfile-release-sync';

const MEMORY = 128 * 1024 * 1024;
const STACK = 1024 * 1024;
const MAX_STEPS = 20_000;
let loading;

/** @returns {{ status: 'completed' | 'timed_out' | 'load_error', tests: { name: string, passed: boolean }[], message: string | null }} */
export async function runBundle({ code, runtime: prelude }, timeoutMs) {
  loading ??= newQuickJSWASMModuleFromVariant(variant);
  const engine = await loading;
  const runtime = engine.newRuntime({ memoryLimitBytes: MEMORY, maxStackSizeBytes: STACK });
  const deadline = Date.now() + timeoutMs;
  runtime.setInterruptHandler(() => Date.now() > deadline);
  const vm = runtime.newContext();
  // Never freed on purpose: one process serves one run, and leftover objects would stop the engine from closing.
  const failure = (message, status = 'load_error') => ({ status: Date.now() > deadline ? 'timed_out' : status, tests: [], message: String(message).slice(0, 300) });
  const evaluate = (text, type) => vm.evalCode(text, 'tests.js', { type });
  const read = (text) => {
    const result = evaluate(text, 'global');
    if (result.error) return undefined;
    const value = vm.dump(result.value);
    result.value.dispose();
    return value;
  };

  const ready = evaluate(prelude, 'global');
  if (ready.error) return failure(describe(vm.dump(ready.error)));
  const loaded = evaluate(code, 'module');
  if (loaded.error) return failure(describe(vm.dump(loaded.error)));
  runtime.executePendingJobs();
  const state = vm.getPromiseState(loaded.value);
  if (state.type === 'rejected') return failure(describe(vm.dump(state.error)));
  for (let step = 0; step < MAX_STEPS && vm.getPromiseState(loaded.value).type === 'pending'; step += 1) {
    if (read('__onward.step()') !== true) break;
    runtime.executePendingJobs();
  }
  if (vm.getPromiseState(loaded.value).type !== 'fulfilled' && !state.notAPromise) return failure('The test file did not finish loading.');

  evaluate('__onward.start()', 'global');
  for (let step = 0; step < MAX_STEPS; step += 1) {
    const jobs = runtime.executePendingJobs();
    if (Date.now() > deadline) break;
    if (read('__onward.finished()') === true) break;
    // Only once nothing else is left to do does time move on to the next timer.
    if (!jobs.error && read('__onward.step()') !== true) break;
  }
  const report = read('__onward.state()');
  if (typeof report !== 'string') return failure('The tests did not report a result.');
  const { finished, fatal, results, lastError } = JSON.parse(report);
  return { status: finished && !fatal ? 'completed' : Date.now() > deadline ? 'timed_out' : 'completed', tests: results, message: fatal ?? lastError };
}

const describe = (error) => (error && typeof error === 'object' ? `${error.name ?? 'Error'}: ${error.message ?? ''}` : String(error));
