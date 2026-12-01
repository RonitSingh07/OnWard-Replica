/** The ticket as a project for a student's own editor, with a note that lets OnWard compare it when it comes back. */

import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { zipSync } from 'fflate';
import { config } from '../config/env.js';
import { AppError } from '../lib/AppError.js';
import { packFiles } from '../utils/gitPack.js';
import { createSendKey } from './sendKey.service.js';
import * as workspace from './workspace.service.js';

// The VS Code button and what it needs, see server/vscode. VS Code offers to install it when the folder is opened.
const EXTENSION = path.resolve(import.meta.dirname, '../../vscode');
const EXTENSION_FILES = ['package.json', 'extension.js', 'compare.mjs', 'icon.png', 'mark-light.svg', 'mark-dark.svg'].map((file) => [`.vscode/extensions/onward/${file}`, fs.readFileSync(path.join(EXTENSION, file))]);

/** Tells a copy of this ticket from a copy of another one. Not the id itself: that opens a guest's ticket. */
export const copyId = (sessionId) => createHash('sha256').update(`local-copy:${sessionId}`).digest('hex').slice(0, 24);

// Links for VS Code: random, for a short time, and never more than a small server can hold.
const LINK_MS = 15 * 60_000;
const MAX_LINKS = 20;
const MAX_LINK_BYTES = 25 * 1024 * 1024;
const links = new Map();

/** @returns {{ name: string, zip: Uint8Array }} */
export function buildLocalCopy(session) {
  const { name, files } = collect(session);
  const entries = {};
  for (const [file, content] of files) entries[`${name}/${file}`] = new Uint8Array(content);
  return { name: `${name}.zip`, zip: zipSync(entries, { level: 4 }) };
}

/**
 * The same project as a git repository that VS Code can open from a link.
 * Whoever has the link can read the project, so it is random and ends soon.
 * @returns {{ token: string, name: string }}
 */
export function createLink(session) {
  const { name, files } = collect(session);
  // Git would look for large files on the project's own server, which this copy does not have.
  if (files.get('.gitattributes')?.includes('filter=')) files.delete('.gitattributes');
  const { issueId, title } = session.ticket;
  const repository = packFiles(files, { message: `${issueId}: ${title}`, author: 'OnWard <onward@localhost>' });
  if (repository.pack.length > MAX_LINK_BYTES) throw AppError.conflict('This project is too large to open with one click. Download the .zip.', 'COPY_TOO_LARGE');
  for (const [token, link] of links) if (link.endsAt <= Date.now() || link.sessionId === session.id) links.delete(token);
  let held = [...links.values()].reduce((sum, link) => sum + link.pack.length, repository.pack.length);
  for (const [token, link] of links) {
    if (links.size < MAX_LINKS && held <= MAX_LINK_BYTES) break;
    links.delete(token);
    held -= link.pack.length;
  }
  const token = randomBytes(24).toString('base64url');
  links.set(token, { ...repository, sessionId: session.id, endsAt: Date.now() + LINK_MS });
  return { token, name };
}

/** @returns {{ commit: string, pack: Buffer } | null} */
export function openLink(token) {
  const link = links.get(token);
  return link && link.endsAt > Date.now() ? link : null;
}

/** Everything the student takes along. */
function collect(session) {
  const directory = workspace.getWorkspaceDirectory(session.id);
  const project = session.simulationName.split('/').pop();
  const name = `onward-${session.ticket.issueId}-${project}`.toLowerCase().replaceAll(/[^a-z0-9-]+/g, '-');
  const files = new Map();
  // Files with Windows line endings keep them; in all others an editor may add some without meaning to.
  const crlf = [];
  for (const file of workspace.listFiles(session.id)) {
    const content = fs.readFileSync(path.join(directory, file));
    if (content.includes('\r\n')) crlf.push(file);
    files.set(file, content);
  }
  files.set('ONWARD-TICKET.md', Buffer.from(describe(session)));
  const note = { copy: copyId(session.id), download: randomBytes(8).toString('hex'), issueId: session.ticket.issueId, madeAt: new Date().toISOString(), files: workspace.listHashes(session.id), crlf };
  files.set('.onward/copy.json', Buffer.from(JSON.stringify(note)));
  files.set('.onward/send.json', Buffer.from(JSON.stringify({ address: `${config.clientOrigin}/api/send`, token: createSendKey(session.id) })));
  for (const [file, content] of EXTENSION_FILES) files.set(file, content);
  return { name, files };
}

function describe({ ticket, source }) {
  const list = (items) => items.map((item) => `- ${item}`).join('\n');
  return `# ${ticket.issueId}: ${ticket.title}

${ticket.summary}

## Done when

${list(ticket.acceptanceCriteria)}

## Where to start

${list(ticket.relevantFiles.map((file) => `\`${file}\``))}

## Working on it here

1. Open this folder in VS Code (File, Open Folder).
2. ${source ? 'Install its packages with `npm install --ignore-scripts`, or with the package manager the project uses. This project comes from GitHub: that option keeps its packages from running anything while they are installed.' : 'Run the project tests with `npm test`. Node.js 24 or newer is needed.'}
3. Change the code.

The hidden checks are not in this folder. They run on OnWard.

## Sending it to OnWard

1. Trust the folder, then choose Install when VS Code offers the OnWard extension. Not there? Click the bell at the bottom right, or open Extensions and look under Recommended.
2. Save. Every save is sent to your ticket. There is also a Send to OnWard button at the bottom and at the top right of the editor.
3. Run the tests on OnWard and submit.

Without the extension: on OnWard, choose VS Code and then this folder, or a .zip of it. Nothing needs to be committed or pushed.

Keep the \`.onward\` folder, and keep this project private: the key in it can send files to your ticket.
Deleted and renamed files are not taken over, and neither are node_modules or this file.
${source ? `\nThe project is ${source.fullName} (${source.url}), ${source.license} licence. Your work is not sent to GitHub.\n` : ''}`;
}
