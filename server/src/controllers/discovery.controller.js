import { loadTickets } from '../services/auth/account.service.js';
import * as discovery from '../services/discovery/discovery.service.js';
import { countReady } from '../services/opensource/tickets.service.js';
import { openSourceSession, pickOpenSourceSession, toPublicSession } from '../services/session.service.js';

export async function getDiscovery(req, res) {
  res.set('Cache-Control', 'no-store').json(await discovery.getDiscovery(req.valid.query, req.user));
}

export async function startDiscovery(req, res) {
  await discovery.startDiscovery(req.valid.body);
  res.status(202).json(await discovery.getDiscovery(req.valid.body, req.user));
}

export async function getReady(req, res) {
  res.set('Cache-Control', 'no-store').json({ ready: await countReady() });
}

export async function startAnyTicket(req, res) {
  if (req.user) await loadTickets(req.user.id);
  const session = await pickOpenSourceSession(req.valid.body, req.user);
  res.status(201).json({ session: toPublicSession(session) });
}

export async function startTicket(req, res) {
  if (req.user) await loadTickets(req.user.id);
  const session = await openSourceSession(req.valid.params.ticketId, req.user);
  res.status(201).json({ session: toPublicSession(session) });
}
