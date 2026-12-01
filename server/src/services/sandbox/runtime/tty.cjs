module.exports = require('./fill.cjs')('tty', { isatty: () => false, ReadStream: class ReadStream {}, WriteStream: class WriteStream {} });
