/** The engine has the language but no host features, so the common ones are written here. Time is simulated. */
import 'core-js/actual/url';
import 'core-js/actual/url-search-params';
import 'core-js/actual/structured-clone';
import 'core-js/actual/atob';
import 'core-js/actual/btoa';
import { Buffer } from 'buffer/';

const queue = [];
let now = 0;
let nextId = 1;

function add(callback, delay, args, every) {
  const id = nextId++;
  queue.push({ id, at: now + Math.max(every ? 1 : 0, Number(delay) || 0), callback, args, every });
  const handle = { id, ref: () => handle, unref: () => handle, hasRef: () => true, [Symbol.toPrimitive]: () => id };
  return handle;
}
function remove(handle) {
  const id = Number(handle?.id ?? handle);
  const index = queue.findIndex((entry) => entry.id === id);
  if (index >= 0) queue.splice(index, 1);
}
/** Runs the timer that is due next. False when none is left. */
export function runNextTimer() {
  if (queue.length === 0) return false;
  let first = 0;
  for (let index = 1; index < queue.length; index += 1) if (queue[index].at < queue[first].at) first = index;
  const [entry] = queue.splice(first, 1);
  now = Math.max(now, entry.at);
  if (entry.every !== null) queue.push({ ...entry, at: now + Math.max(1, entry.every) });
  entry.callback(...entry.args);
  return true;
}
export const virtualNow = () => now;

const set = (name, value) => {
  if (globalThis[name] === undefined) Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
};
set('setTimeout', (callback, delay, ...args) => add(callback, delay, args, null));
set('setInterval', (callback, delay, ...args) => add(callback, delay, args, Number(delay) || 0));
set('setImmediate', (callback, ...args) => add(callback, 0, args, null));
for (const name of ['clearTimeout', 'clearInterval', 'clearImmediate']) set(name, remove);
set('queueMicrotask', (callback) => void Promise.resolve().then(callback));
set('Buffer', Buffer);
set('self', globalThis);

const silent = () => {};
const quiet = {};
for (const name of ['log', 'info', 'warn', 'error', 'debug', 'trace', 'group', 'groupEnd', 'groupCollapsed', 'table', 'time', 'timeEnd', 'timeLog', 'dir', 'assert', 'count']) quiet[name] = silent;
globalThis.console = quiet;

class SimpleEvent {
  constructor(type, init = {}) {
    Object.assign(this, { type, bubbles: !!init.bubbles, cancelable: !!init.cancelable, detail: init.detail, defaultPrevented: false, target: null, currentTarget: null });
  }
  preventDefault() {
    if (this.cancelable) this.defaultPrevented = true;
  }
  stopPropagation() {}
  stopImmediatePropagation() {
    this.stopped = true;
  }
}
class SimpleEventTarget {
  #listeners = new Map();
  addEventListener(type, listener, options) {
    const list = this.#listeners.get(type) ?? [];
    if (!list.some((entry) => entry.listener === listener)) list.push({ listener, once: typeof options === 'object' && !!options?.once });
    this.#listeners.set(type, list);
  }
  removeEventListener(type, listener) {
    this.#listeners.set(type, (this.#listeners.get(type) ?? []).filter((entry) => entry.listener !== listener));
  }
  dispatchEvent(event) {
    event.target = event.currentTarget = this;
    for (const entry of [...(this.#listeners.get(event.type) ?? [])]) {
      if (entry.once) this.removeEventListener(event.type, entry.listener);
      if (typeof entry.listener === 'function') entry.listener.call(this, event);
      else entry.listener?.handleEvent?.(event);
      if (event.stopped) break;
    }
    return !event.defaultPrevented;
  }
}
set('Event', SimpleEvent);
set('CustomEvent', SimpleEvent);
set('EventTarget', SimpleEventTarget);
class SimpleDOMException extends Error {
  constructor(message, name = 'Error') {
    super(message);
    this.name = name;
  }
}
set('DOMException', SimpleDOMException);
class Signal extends SimpleEventTarget {
  aborted = false;
  reason = undefined;
  onabort = null;
  throwIfAborted() {
    if (this.aborted) throw this.reason;
  }
  static abort(reason) {
    const controller = new Controller();
    controller.abort(reason);
    return controller.signal;
  }
  static timeout(ms) {
    const controller = new Controller();
    setTimeout(() => controller.abort(new SimpleDOMException('The operation timed out.', 'TimeoutError')), ms);
    return controller.signal;
  }
}
class Controller {
  signal = new Signal();
  abort(reason = new SimpleDOMException('This operation was aborted', 'AbortError')) {
    if (this.signal.aborted) return;
    this.signal.aborted = true;
    this.signal.reason = reason;
    const event = new SimpleEvent('abort');
    this.signal.dispatchEvent(event);
    this.signal.onabort?.(event);
  }
}
set('AbortSignal', Signal);
set('AbortController', Controller);

set('TextEncoder', class {
  encoding = 'utf-8';
  encode(text = '') {
    return new Uint8Array(Buffer.from(String(text), 'utf8'));
  }
});
set('TextDecoder', class {
  encoding = 'utf-8';
  decode(bytes) {
    if (!bytes) return '';
    return Buffer.from(bytes.buffer ?? bytes, bytes.byteOffset ?? 0, bytes.byteLength).toString('utf8');
  }
});
set('performance', { now: () => Date.now() + now, timeOrigin: 0, mark: silent, measure: silent });

const randomBytes = (bytes) => {
  for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  return bytes;
};
set('crypto', {
  getRandomValues: (view) => {
    randomBytes(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
    return view;
  },
  randomUUID: () => {
    const hex = [...randomBytes(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20)}`;
  },
});

const listeners = () => proc;
const proc = {
  env: { NODE_ENV: 'test' },
  argv: ['node', 'test'],
  execArgv: [],
  platform: 'linux',
  arch: 'x64',
  pid: 1,
  version: 'v22.0.0',
  versions: { node: '22.0.0' },
  release: { name: 'node' },
  cwd: () => '/project',
  nextTick: (callback, ...args) => void Promise.resolve().then(() => callback(...args)),
  hrtime: Object.assign(() => [Math.floor(now / 1000), (now % 1000) * 1e6], { bigint: () => BigInt(Math.floor(now * 1e6)) }),
  uptime: () => now / 1000,
  memoryUsage: () => ({ heapUsed: 0, heapTotal: 0, rss: 0, external: 0 }),
  stdout: { write: () => true, isTTY: false, columns: 80 },
  stderr: { write: () => true, isTTY: false, columns: 80 },
  emitWarning: silent,
  exit: () => {
    throw new Error('process.exit was called');
  },
};
for (const name of ['on', 'once', 'off', 'addListener', 'removeListener', 'removeAllListeners', 'prependListener']) proc[name] = listeners;
proc.listeners = () => [];
proc.listenerCount = () => 0;
proc.emit = () => false;
set('process', proc);

// Files, network and the like do not exist here. Importing is fine; using one fails with a clear message.
globalThis.__onwardMissing = (name) => {
  const fail = (property) => {
    throw new Error(`"${name}${property ? `.${property}` : ''}" is not available in the sandbox`);
  };
  const make = (property) =>
    new Proxy(function missing() {}, {
      get: (target, key) => {
        if (key === 'prototype') return target.prototype;
        if (typeof key === 'symbol' || key === 'then' || key === '__esModule') return undefined;
        if (key === 'default') return make('');
        return make(property ? `${property}.${key}` : key);
      },
      // Bundled code copies a module onto an object with the same prototype, so names are looked up there.
      getPrototypeOf: () => make(property),
      apply: () => fail(property),
      construct: () => fail(property),
    });
  return make('');
};
