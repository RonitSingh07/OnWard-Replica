/**
 * The process a run happens in. It gets one job on stdin and prints one JSON answer. Its parent gives it
 * no keys and stops it after a time limit; inside, the code runs in a WebAssembly engine.
 */

import { bundleTest } from './bundle.js';
import { runBundle } from './engine.js';

const parts = [];
for await (const part of process.stdin) parts.push(part);
const { projectDirectory, cacheDirectory, testPaths, lock, setupFiles, perFileMs } = JSON.parse(Buffer.concat(parts).toString('utf8'));

const files = [];
for (const testPath of testPaths) {
  const bundle = await bundleTest({ projectDirectory, cacheDirectory, testPath, lock, setupFiles });
  if (bundle.errors) files.push({ testPath, status: 'bundle_error', tests: [], errors: bundle.errors });
  else files.push({ testPath, ...(await runBundle(bundle, perFileMs)) });
}
process.stdout.write(JSON.stringify({ files, lock, cpuMs: Math.round(Object.values(process.cpuUsage()).reduce((sum, part) => sum + part) / 1000) }), () => process.exit(0));
