/** Writes a set of files as a git repository with one commit, in the form `git clone` receives it. */

import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';

const TYPES = { commit: 1, tree: 2, blob: 3 };

/**
 * @param {Map<string, Buffer>} files content by path
 * @returns {{ commit: string, pack: Buffer }}
 */
export function packFiles(files, { message, author, at = new Date() }) {
  const objects = new Map();
  const add = (type, content) => {
    const id = createHash('sha1').update(`${type} ${content.length}\0`).update(content).digest('hex');
    objects.set(id, { type, content });
    return id;
  };

  const root = new Map();
  for (const [name, content] of files) {
    const parts = name.split('/');
    const file = parts.pop();
    let directory = root;
    for (const part of parts) {
      if (!directory.has(part)) directory.set(part, new Map());
      directory = directory.get(part);
    }
    directory.set(file, add('blob', content));
  }
  const writeTree = (directory) => {
    // Git sorts by bytes, with directories as if their name ended in a slash.
    const entries = [...directory].map(([name, entry]) => {
      const isDirectory = entry instanceof Map;
      return { name, sortBy: Buffer.from(isDirectory ? `${name}/` : name), mode: isDirectory ? '40000' : '100644', id: isDirectory ? writeTree(entry) : entry };
    });
    entries.sort((a, b) => Buffer.compare(a.sortBy, b.sortBy));
    return add('tree', Buffer.concat(entries.flatMap(({ mode, name, id }) => [Buffer.from(`${mode} ${name}\0`), Buffer.from(id, 'hex')])));
  };

  const tree = writeTree(root);
  const signature = `${author} ${Math.floor(at.getTime() / 1000)} +0000`;
  const commit = add('commit', Buffer.from(`tree ${tree}\nauthor ${signature}\ncommitter ${signature}\n\n${message}\n`));

  const header = Buffer.alloc(12);
  header.write('PACK');
  header.writeUInt32BE(2, 4);
  header.writeUInt32BE(objects.size, 8);
  const parts = [header];
  for (const { type, content } of objects.values()) parts.push(objectHeader(TYPES[type], content.length), deflateSync(content, { level: 4 }));
  const body = Buffer.concat(parts);
  return { commit, pack: Buffer.concat([body, createHash('sha1').update(body).digest()]) };
}

/** Type and size: four bits of the size with the type, then seven at a time. */
function objectHeader(type, size) {
  const bytes = [];
  let byte = (type << 4) | (size & 15);
  for (let rest = Math.floor(size / 16); ; rest = Math.floor(rest / 128)) {
    if (rest === 0) return Buffer.from([...bytes, byte]);
    bytes.push(byte | 128);
    byte = rest & 127;
  }
}

/** One line of git's protocol: its length in hex, then the text. */
export const pktLine = (text) => `${(Buffer.byteLength(text) + 4).toString(16).padStart(4, '0')}${text}`;
