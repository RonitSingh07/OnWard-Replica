import { request } from './httpClient.js';

export const tasksApi = {
  /** Every ticket of the signed-in student, the most recently worked on first. */
  list: () => request('GET', '/tasks'),
};
