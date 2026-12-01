import { request } from './httpClient.js';

const sessionPath = (sessionId) => `/sessions/${encodeURIComponent(sessionId)}`;

export const sessionsApi = {
  create: ({ studentName, difficulty, roleId }) => request('POST', '/sessions', { studentName, difficulty, roleId }),
  get: (sessionId) => request('GET', sessionPath(sessionId)),
  askManager: (sessionId, message) => request('POST', `${sessionPath(sessionId)}/manager/messages`, { message }),
  startWork: (sessionId) => request('POST', `${sessionPath(sessionId)}/workspace`),

  listFiles: (sessionId) => request('GET', `${sessionPath(sessionId)}/files`),
  readFile: (sessionId, path) =>
    request('GET', `${sessionPath(sessionId)}/files/content?path=${encodeURIComponent(path)}`),
  /** With `baseHash`, the server refuses (409 FILE_CHANGED_ELSEWHERE) to overwrite a newer version of the file. */
  saveFile: (sessionId, path, content, baseHash) =>
    request('PUT', `${sessionPath(sessionId)}/files/content`, { path, content, baseHash }),
  /** Back to the original code. Chats, hints and test runs stay. */
  resetWork: (sessionId) => request('DELETE', `${sessionPath(sessionId)}/workspace`),

  runTests: (sessionId) => request('POST', `${sessionPath(sessionId)}/test-runs`),
  askTeammate: (sessionId, { teammate, message, filePath, requestHint }) =>
    request('POST', `${sessionPath(sessionId)}/teammate/messages`, { teammate, message, filePath, requestHint }),

  listChanges: (sessionId) => request('GET', `${sessionPath(sessionId)}/changes`),
  requestReview: (sessionId) => request('POST', `${sessionPath(sessionId)}/reviews`),
  getSolution: (sessionId) => request('GET', `${sessionPath(sessionId)}/solution`),
  submit: (sessionId) => request('POST', `${sessionPath(sessionId)}/submission`),
};
