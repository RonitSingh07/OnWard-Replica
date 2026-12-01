/** A module with the members given, and a clear failure for the rest. */
module.exports = (name, members) => {
  const missing = globalThis.__onwardMissing(name);
  const all = new Proxy(members, {
    get: (target, key) => {
      if (Object.hasOwn(target, key) || typeof key === 'symbol') return target[key];
      if (key === 'default') return all;
      return key === '__esModule' || key === 'then' ? undefined : missing[key];
    },
    // Bundled code copies a module onto an object with the same prototype, so names are looked up there.
    getPrototypeOf: () => all,
  });
  return all;
};
