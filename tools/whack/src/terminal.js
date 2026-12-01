import fs from 'node:fs';
import tty from 'node:tty';

const on = process.stderr.isTTY && !process.env.NO_COLOR;
const paint = (code) => (text) => (on ? `\x1b[${code}m${text}\x1b[0m` : String(text));
export const bold = paint(1), dim = paint(2), red = paint(31), green = paint(32), yellow = paint(33), magenta = paint(35), cyan = paint(36);
export const say = (text = '') => process.stderr.write(`${text}\n`);

/**
 * Opens the developer's terminal directly, because git gives hooks no usable standard input.
 * Returns null when nobody is there to answer: CI, editors with a commit button, scripts.
 */
export function openTerminal() {
  if (process.env.CI || process.env.WHACK_NO_PROMPT) return null;
  const windows = process.platform === 'win32';
  try {
    const input = fs.openSync(windows ? '\\\\.\\CONIN$' : '/dev/tty', 'r');
    if (!tty.isatty(input)) { fs.closeSync(input); return null; }
    const output = fs.openSync(windows ? '\\\\.\\CONOUT$' : '/dev/tty', 'w');
    return {
      ask(question) {
        fs.writeSync(output, question);
        const bytes = [];
        const buffer = Buffer.alloc(1);
        for (;;) {
          let n = 0;
          try {
            n = fs.readSync(input, buffer, 0, 1, null);
          } catch (error) {
            if (error.code === 'EAGAIN') continue;
            if (error.code !== 'EOF') return null;
          }
          if (n === 0) return bytes.length ? Buffer.from(bytes).toString('utf8').trim() : null;
          if (buffer[0] === 10) return Buffer.from(bytes).toString('utf8').replace(/\r$/, '').trim();
          bytes.push(buffer[0]);
        }
      },
      close() { fs.closeSync(input); fs.closeSync(output); },
    };
  } catch {
    return null;
  }
}
