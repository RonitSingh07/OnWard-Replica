import { request } from './httpClient.js';

export const discoveryApi = {
  /** The latest search for a role and language, and the repositories that passed its checks. */
  get: ({ roleId, language }) => request('GET', `/discovery?${new URLSearchParams({ roleId, language })}`),
  start: ({ roleId, language }) => request('POST', '/discovery', { roleId, language }),
};
