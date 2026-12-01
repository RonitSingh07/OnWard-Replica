/** The ticket as a project for a student's own editor, with a note that lets OnWard compare it when it comes back. */

import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';
import * as workspace from './workspace.service.js';

/** Tells a copy of this ticket from a copy of another one. Not the id itself: that opens a guest's ticket. */
export const copyId = (sessionId) => createHash('sha256').update(`local-copy:${sessionId}`).digest('hex').slice(0, 24);

/** @returns {{ name: string, zip: Uint8Array }} */
export function buildLocalCopy(session) {
  const directory = workspace.getWorkspaceDirectory(session.id);
  const project = session.simulationName.split('/').pop();
  const name = `onward-${session.ticket.issueId}-${project}`.toLowerCase().replaceAll(/[^a-z0-9-]+/g, '-');
  const entries = {};
  // Files with Windows line endings keep them; in all others an editor may add some without meaning to.
  const crlf = [];
  for (const file of workspace.listFiles(session.id)) {
    const content = fs.readFileSync(path.join(directory, file));
    if (content.includes('\r\n')) crlf.push(file);
    entries[`${name}/${file}`] = new Uint8Array(content);
  }
  entries[`${name}/ONWARD-TICKET.md`] = strToU8(describe(session));
  entries[`${name}/.onward/copy.json`] = strToU8(
    JSON.stringify({ copy: copyId(session.id), download: randomBytes(8).toString('hex'), issueId: session.ticket.issueId, madeAt: new Date().toISOString(), files: workspace.listHashes(session.id), crlf }),
  );
  return { name: `${name}.zip`, zip: zipSync(entries, { level: 4 }) };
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

## Bringing it back

1. On OnWard, open the ticket and choose VS Code, then Import.
2. Choose this folder, or a .zip of it. Keep the \`.onward\` folder: OnWard uses it to see what you changed.
3. Run the tests there and submit.

Deleted and renamed files are not taken over, and neither are node_modules or this file.
${source ? `\nThe project is ${source.fullName} (${source.url}), ${source.license} licence. Your work is not sent to GitHub.\n` : ''}`;
}
