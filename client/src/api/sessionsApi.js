import { BASE_URL, download, request, upload } from './httpClient.js';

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

  /** The ticket as a .zip for VS Code. */
  downloadCopy: (sessionId) => download(`${sessionPath(sessionId)}/local-copy`),
  /** A short-lived address from which VS Code can open the ticket: { address, name }. */
  async createCopyLink(sessionId) {
    const { token, name } = await request('POST', `${sessionPath(sessionId)}/local-copy/link`);
    return { name, address: new URL(`${BASE_URL}/git/${token}/${name}`, window.location.origin).href };
  },
  /** Which copy belongs to this ticket, and the hash of every file now. */
  copyState: (sessionId, download) => request('GET', `${sessionPath(sessionId)}/local-copy/state?download=${encodeURIComponent(download)}`),
  /** All files or none: `baseHash` is the version each one replaces ('' for a new file). */
  importCopy: (sessionId, download, files) => request('POST', `${sessionPath(sessionId)}/local-copy`, { download, files }),

  runTests: (sessionId) => request('POST', `${sessionPath(sessionId)}/test-runs`),
  askTeammate: (sessionId, { teammate, message, filePath, requestHint }) =>
    request('POST', `${sessionPath(sessionId)}/teammate/messages`, { teammate, message, filePath, requestHint }),

  /** A colleague's message as sound. `index` counts in that colleague's thread. */
  speech: (sessionId, who, index) => download(`${sessionPath(sessionId)}/speech?who=${who}&index=${index}`).then(({ blob }) => blob.arrayBuffer()),

  /** What a student said, as text. */
  writeDown: (sessionId, recording) => upload(`${sessionPath(sessionId)}/speech`, recording),

  listChanges: (sessionId) => request('GET', `${sessionPath(sessionId)}/changes`),
  requestReview: (sessionId) => request('POST', `${sessionPath(sessionId)}/reviews`),
  submit: (sessionId) => request('POST', `${sessionPath(sessionId)}/submission`),
};
