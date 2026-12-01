/**
 * Reads public data from GitHub, one request at a time. Repositories are only ever read as text:
 * nothing is cloned, installed or run. The token is never logged or returned.
 */

import { config } from '../../config/env.js';

const API = 'https://api.github.com';
const RAW = 'https://raw.githubusercontent.com';
const TIMEOUT_MS = 15_000;
const MAX_TEXT = 300_000;
const MAX_WAIT_SECONDS = 20;
const FULL_NAME = /^[A-Za-z0-9-]{1,40}\/[A-Za-z0-9._-]{1,100}$/;
const SHA = /^[0-9a-f]{40}$/;

export class GitHubError extends Error {
  constructor(code, retryAfterSeconds = null) {
    super(code);
    this.name = 'GitHubError';
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

async function api(path, params = {}, retried = false) {
  const url = new URL(API + path);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await send(url, {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    ...(config.discovery.githubToken && { Authorization: `Bearer ${config.discovery.githubToken}` }),
  });

  if (response.status === 401) throw new GitHubError('TOKEN_REFUSED');
  const limited = response.status === 429 || response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after');
  if (response.status === 429 || (response.status === 403 && limited)) {
    const reset = Number(response.headers.get('x-ratelimit-reset')) - Date.now() / 1000;
    const seconds = Math.ceil(Number(response.headers.get('retry-after')) || Math.max(1, reset || 60));
    if (retried || seconds > MAX_WAIT_SECONDS) throw new GitHubError('RATE_LIMITED', seconds);
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    return api(path, params, true);
  }
  if (response.status === 404 || response.status === 409 || response.status === 451) return null;
  if (!response.ok) throw new GitHubError(`HTTP_${response.status}`);
  return readBody(() => response.json());
}

/** A reply can also stop half way, after its headers arrived. */
async function readBody(read) {
  try {
    return await read();
  } catch {
    throw new GitHubError('UNREACHABLE');
  }
}

async function send(url, headers) {
  try {
    return await fetch(url, { headers: { 'User-Agent': 'onward-discovery', ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new GitHubError('UNREACHABLE');
  }
}

const repoPath = (fullName) => {
  if (!FULL_NAME.test(fullName)) throw new GitHubError('BAD_NAME');
  return `/repos/${fullName}`;
};

export const searchRepositories = (q, page) => api('/search/repositories', { q, per_page: 100, page });
export const getRepository = (id) => api(`/repositories/${Number(id)}`);
export const getTree = (fullName, sha) => api(`${repoPath(fullName)}/git/trees/${sha}`, { recursive: 1 });
export const listClosedPullRequests = (fullName) =>
  api(`${repoPath(fullName)}/pulls`, { state: 'closed', sort: 'updated', direction: 'desc', per_page: 100 });
export const getPullRequest = (fullName, number) => api(`${repoPath(fullName)}/pulls/${Number(number)}`);
export const listPullRequestFiles = (fullName, number) =>
  api(`${repoPath(fullName)}/pulls/${Number(number)}/files`, { per_page: 100 });

export async function getHeadCommit(fullName, branch) {
  const commit = await api(`${repoPath(fullName)}/commits/${encodeURIComponent(branch)}`);
  return SHA.test(commit?.sha ?? '') ? commit.sha : null;
}

/** A text file at an exact commit. Null when it is missing or too large. */
export async function readText(fullName, sha, path) {
  repoPath(fullName);
  const response = await send(`${RAW}/${fullName}/${sha}/${path.split('/').map(encodeURIComponent).join('/')}`, {});
  if (!response.ok || Number(response.headers.get('content-length')) > MAX_TEXT) {
    await response.body?.cancel();
    return null;
  }
  const text = await readBody(() => response.text());
  return text.length > MAX_TEXT ? null : text;
}

/** The whole project at an exact commit, as a compressed archive. */
export async function getParent(fullName, sha) {
  const commit = await api(`${repoPath(fullName)}/commits/${sha}`);
  const parent = commit?.parents?.[0]?.sha;
  return SHA.test(parent ?? '') ? parent : null;
}

export function archiveUrl(fullName, sha) {
  repoPath(fullName);
  if (!SHA.test(sha)) throw new GitHubError('BAD_NAME');
  return `https://codeload.github.com/${fullName}/tar.gz/${sha}`;
}
