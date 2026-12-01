/**
 * HTTP layer for sessions. Controllers translate requests into service calls
 * and shape responses; they contain no business rules.
 */

import { AppError } from '../lib/AppError.js';
import * as sessionService from '../services/session.service.js';
import * as submissionService from '../services/submission.service.js';
import { loadTickets } from '../services/auth/account.service.js';
import { buildLocalCopy, copyId, createLink } from '../services/localCopy.service.js';
import { speak, transcribe } from '../services/voice.service.js';
import * as workspace from '../services/workspace.service.js';

const { SESSION_STATUS } = sessionService;

export async function createSession(req, res) {
  if (req.user) await loadTickets(req.user.id);
  const session = await sessionService.createSession(req.valid.body, req.user);
  res.status(201).json({ session: sessionService.toPublicSession(session) });
}

export function getSession(req, res) {
  const session = sessionService.getSession(req.params.sessionId);
  res.json({ session: sessionService.toPublicSession(session) });
}

export async function sendManagerMessage(req, res) {
  const session = await sessionService.askManager(req.params.sessionId, req.valid.body.message);
  res.status(201).json({ messages: session.managerMessages });
}

export function startWork(req, res) {
  const session = sessionService.startWork(req.params.sessionId);
  res.status(201).json({ session: sessionService.toPublicSession(session) });
}

export function resetWork(req, res) {
  const session = sessionService.resetWork(req.params.sessionId);
  res.json({ session: sessionService.toPublicSession(session) });
}

export function listFiles(req, res) {
  const session = requireInProgress(req.params.sessionId);
  res.json({ files: workspace.listFiles(session.id) });
}

export function readFile(req, res) {
  const session = requireInProgress(req.params.sessionId);
  const { path } = req.valid.query;
  const content = workspace.readFile(session.id, path);
  res.json({ path, content, hash: workspace.hashContent(content) });
}

export function saveFile(req, res) {
  const session = requireInProgress(req.params.sessionId);
  const { path, content, baseHash } = req.valid.body;
  const saved = workspace.writeFile(session, path, content, baseHash);
  sessionService.touchSession(session.id);
  res.json({ ...saved, savedAt: new Date().toISOString() });
}

export function downloadCopy(req, res) {
  const { name, zip } = buildLocalCopy(requireInProgress(req.params.sessionId));
  res.set({ 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' });
  res.send(Buffer.from(zip));
}

export function createCopyLink(req, res) {
  res.status(201).json(createLink(requireInProgress(req.params.sessionId)));
}

export function readCopyState(req, res) {
  const session = requireInProgress(req.params.sessionId);
  res.set('Cache-Control', 'no-store').json({ copy: copyId(session.id), files: workspace.listHashes(session.id), taken: workspace.takenFrom(session.id, req.valid.query.download) });
}

export function importCopy(req, res) {
  const session = requireInProgress(req.params.sessionId);
  const result = workspace.importFiles(session, req.valid.body.download, req.valid.body.files);
  sessionService.touchSession(session.id);
  res.status(201).json({ ...result, files: workspace.listFiles(session.id), savedAt: new Date().toISOString() });
}

/** From VS Code, which needs nothing back but what was taken. */
export function receiveCopy(req, res) {
  const session = requireInProgress(req.params.sessionId);
  const result = workspace.importFiles(session, req.valid.body.download, req.valid.body.files);
  sessionService.touchSession(session.id);
  res.status(201).json(result);
}

export async function runTests(req, res) {
  const testResult = await submissionService.runTests(req.params.sessionId);
  res.status(201).json({ testResult });
}

export async function sendTeammateMessage(req, res) {
  const session = await sessionService.askTeammate(req.params.sessionId, req.valid.body);
  res.status(201).json({ messages: session.teammateMessages, hintLevel: session.hintLevel });
}

export async function speakMessage(req, res) {
  const { who, index } = req.valid.query;
  const audio = await speak(sessionService.getSession(req.params.sessionId), who, index);
  res.set({ 'Content-Type': 'audio/mpeg', 'Cache-Control': 'private, max-age=3600' }).send(audio);
}

/** The recording itself is the body. It is not kept. */
export async function writeDown(req, res) {
  sessionService.getSession(req.params.sessionId);
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw AppError.badRequest('Send a recording.', 'VALIDATION_ERROR');
  res.status(201).json({ text: await transcribe(req.body, req.get('Content-Type')) });
}

export function listChanges(req, res) {
  res.json({ changedFiles: submissionService.listChanges(req.params.sessionId) });
}

export async function requestReview(req, res) {
  const review = await submissionService.requestReview(req.params.sessionId);
  res.status(201).json({ review });
}

export async function submit(req, res) {
  const session = await submissionService.submit(req.params.sessionId);
  res.status(201).json({ session: sessionService.toPublicSession(session) });
}

function requireInProgress(sessionId) {
  const session = sessionService.getSession(sessionId);
  sessionService.assertStatus(session, SESSION_STATUS.IN_PROGRESS);
  return session;
}
