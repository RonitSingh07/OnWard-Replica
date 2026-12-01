/**
 * Sends a ticket's changed files to OnWard, on every save and from the button.
 * OnWard puts this in the project it opens in VS Code; `.onward/send.json` says where to send to.
 *
 *   save ─▶ compare with OnWard ─▶ changed only here: sent      changed there too: ask first
 */

const fs = require('node:fs/promises');
const path = require('node:path');
const vscode = require('vscode');

const SETTINGS = path.join('.onward', 'send.json');
const SKIPPED = new Set(['node_modules', '.git', '.vscode']);
// Changed by installing packages, not by the student.
const NOT_SENT = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock)$/;
const AFTER_SAVE_MS = 400;
const TIMEOUT_MS = 90_000;

let status;
let output;
let comparing;
let line = Promise.resolve();
let timer = null;
/** Conflicts the student decided to leave, so they are not asked again for the same versions. */
const left = new Set();

async function activate(context) {
  const folder = await findFolder();
  if (!folder) return;
  await vscode.commands.executeCommand('setContext', 'onward.ready', true);
  output = vscode.window.createOutputChannel('OnWard');
  status = vscode.window.createStatusBarItem('onward.status', vscode.StatusBarAlignment.Left, 100);
  status.name = 'OnWard';
  status.command = 'onward.send';
  show('cloud-upload', 'Send to OnWard', 'Every save is sent to OnWard. Click to send now.');
  status.show();
  context.subscriptions.push(
    status,
    output,
    vscode.commands.registerCommand('onward.send', async () => {
      await vscode.workspace.saveAll(false);
      clearTimeout(timer);
      return send(folder, true);
    }),
    vscode.workspace.onDidSaveTextDocument((document) => {
      const relative = path.relative(folder, document.uri.fsPath);
      if (document.uri.scheme !== 'file' || relative.startsWith('..') || SKIPPED.has(relative.split(path.sep)[0])) return;
      clearTimeout(timer);
      timer = setTimeout(() => send(folder, false), AFTER_SAVE_MS);
    }),
  );
}

async function findFolder() {
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    if (folder.uri.scheme !== 'file') continue;
    if (await fs.stat(path.join(folder.uri.fsPath, SETTINGS)).catch(() => null)) return folder.uri.fsPath;
  }
  return null;
}

function show(icon, text, tooltip, isError = false) {
  status.text = `$(${icon}) ${text}`;
  status.tooltip = tooltip;
  status.backgroundColor = isError ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
}

/** One at a time, in order. `asked`: from the button, so the student gets an answer either way. */
function send(folder, asked) {
  line = line.then(() => sendNow(folder, asked)).catch((error) => {
    show('warning', 'Not sent to OnWard', `${error.message} Click to try again.`, true);
    output.appendLine(`${new Date().toISOString()} ${error.message}`);
    // While saving, the status bar says it; a window on every save would be in the way.
    if (asked) vscode.window.showErrorMessage(`OnWard: ${error.message}`);
  });
  return line;
}

async function sendNow(folder, asked, again = true) {
  show('sync~spin', 'Sending to OnWard', 'Comparing your files with OnWard.');
  const api = connect(JSON.parse(await fs.readFile(path.join(folder, SETTINGS), 'utf8')));
  comparing ??= import('./compare.mjs');
  const { compare } = await comparing;
  const found = await compare(await list(folder), (download) => api('GET', `?download=${encodeURIComponent(download)}`));
  const changes = found.changes.filter((change) => !NOT_SENT.test(change.path));
  const ready = changes.filter((change) => change.kind !== 'conflict');
  const conflicts = changes.filter((change) => change.kind === 'conflict');

  const chosen = [];
  for (const change of conflicts) {
    const version = `${change.path}\n${change.baseHash}`;
    if (left.has(version) && !asked) continue;
    const replace = 'Replace it on OnWard';
    const answer = await vscode.window.showWarningMessage(`${change.path} was changed on OnWard too. Send yours?`, { modal: asked }, replace, 'Not now');
    if (answer === replace) chosen.push(change);
    else left.add(version);
  }
  const files = [...ready, ...chosen].map(({ path: name, content, baseHash }) => ({ path: name, content, baseHash }));
  const waiting = conflicts.length - chosen.length;

  if (files.length > 0) {
    try {
      await api('POST', '', { download: found.download, files });
    } catch (error) {
      if (error.code === 'FILE_CHANGED_ELSEWHERE' && again) return sendNow(folder, asked, false);
      throw error;
    }
  }
  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const text = files.length > 0 ? `${files.length} ${files.length === 1 ? 'file' : 'files'} sent.` : 'Everything is on OnWard already.';
  if (waiting > 0) show('warning', 'Changed on OnWard too', `${waiting} ${waiting === 1 ? 'file was' : 'files were'} not sent. Click to choose.`, true);
  else show('check', `On OnWard ${time}`, `${text} Every save is sent. Click to send now.`);
  for (const { path: name } of files) output.appendLine(`${new Date().toISOString()} sent ${name}`);
  if (asked && waiting === 0) vscode.window.showInformationMessage(`OnWard: ${text} Run the tests there.`);
  return undefined;
}

function connect({ address, token }) {
  const url = new URL(address);
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('The address of OnWard is not safe. Open the ticket from OnWard again.');
  return async (method, query, body) => {
    let response;
    try {
      response = await fetch(`${address}${query}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) },
        body: body && JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new Error('OnWard cannot be reached.');
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(data.error?.message ?? 'OnWard could not take the files.'), { code: data.error?.code });
    return data;
  };
}

async function list(folder, inside = '') {
  const found = [];
  for (const entry of await fs.readdir(path.join(folder, inside), { withFileTypes: true })) {
    const name = inside ? `${inside}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!['node_modules', '.git'].includes(entry.name)) found.push(...(await list(folder, name)));
    } else if (entry.isFile()) {
      const full = path.join(folder, name);
      found.push({ path: name, size: (await fs.stat(full)).size, read: () => fs.readFile(full) });
    }
  }
  return found;
}

module.exports = { activate, deactivate() {} };
