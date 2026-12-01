const channel = (name) => ({ name, hasSubscribers: false, publish() {}, subscribe() {}, unsubscribe() {}, bindStore() {}, unbindStore() {}, runStores: (_data, run, self, ...args) => run.apply(self, args) });
const tracingChannel = (name) => ({
  start: channel(`${name}:start`), end: channel(`${name}:end`), asyncStart: channel(`${name}:asyncStart`), asyncEnd: channel(`${name}:asyncEnd`), error: channel(`${name}:error`),
  hasSubscribers: false, subscribe() {}, unsubscribe() {},
  traceSync: (run, _context, self, ...args) => run.apply(self, args), tracePromise: (run, _context, self, ...args) => run.apply(self, args), traceCallback: (run, _at, _context, self, ...args) => run.apply(self, args),
});
module.exports = { channel, tracingChannel, hasSubscribers: () => false, subscribe() {}, unsubscribe() {}, Channel: class Channel {} };
