/** Just enough of git's HTTP protocol for `git clone` of a ticket. Nothing can be pushed. */

import { openLink } from '../services/localCopy.service.js';
import { pktLine } from '../utils/gitPack.js';

const ENDED = 'This link has ended. Choose Open in VS Code on OnWard again.\n';

export function advertise(req, res) {
  const link = openLink(req.params.token);
  res.set('Cache-Control', 'no-store');
  if (!link) return res.status(404).type('text/plain').send(ENDED);
  if (req.query.service !== 'git-upload-pack') return res.status(403).type('text/plain').send('Import your work on OnWard instead of pushing it.\n');
  res.set('Content-Type', 'application/x-git-upload-pack-advertisement');
  res.end(
    `${pktLine('# service=git-upload-pack\n')}0000${pktLine(`${link.commit} HEAD\0symref=HEAD:refs/heads/main\n`)}${pktLine(`${link.commit} refs/heads/main\n`)}0000`,
  );
}

/** There is one commit, so whatever is asked for, the answer is all of it. */
export function sendPack(req, res) {
  const link = openLink(req.params.token);
  res.set('Cache-Control', 'no-store');
  req.resume();
  if (!link) return res.status(404).type('text/plain').send(ENDED);
  res.set('Content-Type', 'application/x-git-upload-pack-result');
  res.end(Buffer.concat([Buffer.from(pktLine('NAK\n')), link.pack]));
}
