export * from 'util/';
import util from 'util/';
const extra = {
  isDeepStrictEqual: (a, b) => {
    try {
      expect(a).toStrictEqual(b);
      return true;
    } catch {
      return false;
    }
  },
  stripVTControlCharacters: (text) => String(text).replace(/\u001b\[[0-9;]*[A-Za-z]/g, ''),
  parseArgs: () => {
    throw new Error('parseArgs is not available in the sandbox');
  },
  styleText: (_style, text) => text,
  TextEncoder: globalThis.TextEncoder,
  TextDecoder: globalThis.TextDecoder,
};
export const { isDeepStrictEqual, stripVTControlCharacters, parseArgs, styleText, TextEncoder, TextDecoder } = extra;
export default Object.assign({}, util, extra);
