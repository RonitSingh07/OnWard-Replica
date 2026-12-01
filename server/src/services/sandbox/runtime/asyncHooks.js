export class AsyncLocalStorage {
  #store;
  run(store, callback, ...args) {
    const before = this.#store;
    this.#store = store;
    const restore = (value) => ((this.#store = before), value);
    const result = callback(...args);
    if (typeof result?.then === 'function') return result.then(restore, (error) => { restore(); throw error; });
    return restore(result);
  }
  getStore() {
    return this.#store;
  }
  enterWith(store) {
    this.#store = store;
  }
  exit(callback, ...args) {
    return this.run(undefined, callback, ...args);
  }
}
export class AsyncResource {
  runInAsyncScope(callback, self, ...args) {
    return callback.apply(self, args);
  }
  static bind = (callback) => callback;
}
export default { AsyncLocalStorage, AsyncResource };
