import { request } from './httpClient.js';

export const discoveryApi = {
  /** The latest search for a role and language, and the repositories that passed its checks. */
  get: ({ roleId, language }) => request('GET', `/discovery?${new URLSearchParams({ roleId, language })}`),
  /** Starts a ticket, or returns the student's unfinished work on it. */
  startTicket: (ticketId) => request('POST', `/discovery/tickets/${encodeURIComponent(ticketId)}/sessions`),
  /** How many open-source tickets are ready: { [roleId]: { [language]: { easy, medium, hard } } }. */
  ready: () => request('GET', '/discovery/ready'),
  /** Starts a ready ticket that fits the choice. */
  startAny: ({ studentName, roleId, language, difficulty }) =>
    request('POST', '/discovery/sessions', { studentName, roleId, language, difficulty }),
  start: ({ roleId, language }) => request('POST', '/discovery', { roleId, language }),
};
