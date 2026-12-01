const fill = require('./fill.cjs');
module.exports = fill('crypto', {
  randomUUID: () => globalThis.crypto.randomUUID(),
  randomBytes: (size) => globalThis.Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(size))),
  randomInt: (a, b) => (b === undefined ? Math.floor(Math.random() * a) : a + Math.floor(Math.random() * (b - a))),
  webcrypto: globalThis.crypto,
  getRandomValues: globalThis.crypto.getRandomValues,
  timingSafeEqual: (a, b) => a.length === b.length && a.every((byte, index) => byte === b[index]),
});
