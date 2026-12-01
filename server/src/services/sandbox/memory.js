/** Memory in use by a process and everything it started, read from /proc. Null where there is no /proc, as on a Mac. */

import fs from 'node:fs';
import path from 'node:path';

export function treeMegabytes(pid, proc = '/proc') {
  const processes = new Map();
  try {
    for (const name of fs.readdirSync(proc)) {
      if (!/^\d+$/.test(name)) continue;
      const status = readStatus(path.join(proc, name, 'status'));
      if (status) processes.set(Number(name), status);
    }
  } catch {
    return null;
  }
  if (!processes.has(pid)) return null;
  const inTree = (id, depth = 0) => id === pid || (depth < 20 && processes.has(id) && inTree(processes.get(id).parent, depth + 1));
  let kilobytes = 0;
  for (const [id, { used }] of processes) if (inTree(id)) kilobytes += used;
  return kilobytes / 1024;
}

function readStatus(file) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    return { parent: Number(/^PPid:\s+(\d+)/m.exec(text)?.[1] ?? 0), used: Number(/^VmRSS:\s+(\d+)/m.exec(text)?.[1] ?? 0) };
  } catch {
    // It ended meanwhile.
    return null;
  }
}
