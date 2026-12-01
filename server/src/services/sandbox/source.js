/** A project's files at one commit, kept in a folder that can always be fetched again. */

import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { archiveUrl } from '../discovery/githubClient.js';
import { download, unpack } from './packages.js';

const MAX_ARCHIVE = 20 * 1024 * 1024;
const MAX_UNPACKED = 25 * 1024 * 1024;
const MAX_FILES = 4000;
const MAX_FILE = 300 * 1024;
const TEXT = /\.([cm]?[jt]sx?|json|jsonc|json5|md|mdx|txt|css|scss|less|html|svg|vue|svelte|ya?ml|toml|graphql|gql|snap|xml|csv|sql|hbs|ejs|pug|env\.example)$|(^|\/)(LICEN[CS]E|COPYING|NOTICE|\.nvmrc|\.editorconfig|\.babelrc|\.npmrc\.example)$/i;
const LEFT_OUT = /(^|\/)(node_modules|\.git|\.yarn|dist|coverage|\.next)\/|(^|\/)\.env$/;

const fetching = new Map();

export function ensureSource(sourcesDirectory, fullName, sha) {
  const target = path.join(sourcesDirectory, sha);
  if (fs.existsSync(target)) return Promise.resolve(target);
  if (!fetching.has(target)) {
    fetching.set(target, fetchSource(target, fullName, sha).finally(() => fetching.delete(target)));
  }
  return fetching.get(target);
}

async function fetchSource(target, fullName, sha) {
  const archive = await download(archiveUrl(fullName, sha), MAX_ARCHIVE);
  const temporary = `${target}.${randomUUID()}`;
  fs.mkdirSync(temporary, { recursive: true });
  try {
    await unpack(archive, temporary, MAX_UNPACKED, MAX_FILES, (name, size) => size <= MAX_FILE && TEXT.test(name) && !LEFT_OUT.test(name));
    fs.renameSync(temporary, target);
  } catch (error) {
    fs.rmSync(temporary, { recursive: true, force: true });
    if (!fs.existsSync(target)) throw error;
  }
  return target;
}
