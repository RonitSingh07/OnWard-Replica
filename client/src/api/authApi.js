import { BASE_URL, request } from './httpClient.js';

export const authApi = {
  /** The signed-in student (or null), their tickets, and which sign-in options this server has. */
  me: () => request('GET', '/auth/me'),
  logout: () => request('POST', '/auth/logout'),
  /** Opened as a page, not fetched: the provider's own sign-in page follows. */
  startUrl: (provider, returnTo) => `${BASE_URL}/auth/${provider}/start?returnTo=${encodeURIComponent(returnTo)}`,
};
