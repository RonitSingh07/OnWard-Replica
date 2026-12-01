/**
 * The key in a student's copy of a ticket, with which VS Code may send files to that ticket and nothing else.
 * It is the ticket's id, encrypted: the id itself would open a guest's whole ticket.
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { config } from '../config/env.js';

const VALID_MS = 30 * 86_400_000;
const key = createHash('sha256').update(`send-key:${config.recordSecret}`).digest();

export function createSendKey(sessionId, endsAt = Date.now() + VALID_MS) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const text = Buffer.concat([cipher.update(`${endsAt}:${sessionId}`), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), text]).toString('base64url');
}

/** @returns {string | null} the ticket's id */
export function readSendKey(token) {
  try {
    const bytes = Buffer.from(token, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(bytes.subarray(12, 28));
    const [endsAt, sessionId] = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString().split(':');
    return Number(endsAt) > Date.now() ? sessionId : null;
  } catch {
    return null;
  }
}
