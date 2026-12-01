/**
 * Sign-in with GitHub and Google, with stand-ins for both providers: no real account or key is used.
 */

import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'onward-auth-test-'));
Object.assign(process.env, {
  NODE_ENV: 'test',
  DATA_DIRECTORY: dataDirectory,
  CLIENT_ORIGIN: 'http://localhost:5173',
  OPENAI_API_KEY: '',
  GEMINI_API_KEY: '',
  GITHUB_CLIENT_ID: 'github-test-id',
  GITHUB_CLIENT_SECRET: 'github-test-secret',
  GOOGLE_CLIENT_ID: 'google-test-id',
  GOOGLE_CLIENT_SECRET: 'google-test-secret',
});

const { ipKeyGenerator } = await import('express-rate-limit');
const { authLimiter } = await import('../src/middleware/rateLimiters.js');
const { createApp } = await import('../src/app.js');
const { safeReturnPath } = await import('../src/services/auth/oauth.service.js');

const realFetch = globalThis.fetch;
let server;
let baseUrl;
let calls;
let replies;

before(async () => {
  server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  globalThis.fetch = async (url, options) => {
    const href = String(url);
    if (href.startsWith(baseUrl)) return realFetch(url, options);
    calls.push({ href, options });
    assert.ok(href in replies, `unexpected call to ${href}`);
    return Response.json(replies[href].body, { status: replies[href].status ?? 200 });
  };
});

beforeEach(() => {
  for (const ip of ['127.0.0.1', '::ffff:127.0.0.1']) authLimiter.resetKey(`address:${ipKeyGenerator(ip)}`);
  calls = [];
  replies = {
    'https://github.com/login/oauth/access_token': { body: { access_token: 'github-token' } },
    'https://api.github.com/user': {
      body: { id: 42, login: 'asha', name: 'Asha Rao', avatar_url: 'https://avatars.githubusercontent.com/u/42' },
    },
    'https://oauth2.googleapis.com/token': { body: { access_token: 'google-token' } },
    'https://openidconnect.googleapis.com/v1/userinfo': {
      body: { sub: '42', name: 'Asha Rao', picture: 'https://lh3.googleusercontent.com/a/42' },
    },
  };
});

after(() => {
  globalThis.fetch = realFetch;
  server.close();
  fs.rmSync(dataDirectory, { recursive: true, force: true });
});

const get = (route, cookie) => fetch(`${baseUrl}${route}`, { redirect: 'manual', headers: cookie ? { cookie } : {} });
const post = (route, body, cookie) =>
  fetch(`${baseUrl}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie && { cookie }) },
    body: JSON.stringify(body ?? {}),
  });
const setCookies = (response) => response.headers.getSetCookie();
const pair = (response, name) => setCookies(response).find((entry) => entry.startsWith(`${name}=`))?.split(';')[0];

async function begin(provider, returnTo = '/profile') {
  const response = await get(`/auth/${provider}/start?returnTo=${encodeURIComponent(returnTo)}`);
  return { response, url: new URL(response.headers.get('location')), flow: pair(response, 'onward_flow') };
}

async function signIn(provider) {
  const { url, flow } = await begin(provider);
  const response = await get(`/auth/${provider}/callback?code=one-time&state=${url.searchParams.get('state')}`, flow);
  return { response, cookie: pair(response, 'onward_login') };
}

for (const provider of ['github', 'google']) {
  test(`${provider}: signs in, remembers the account and signs out`, async () => {
    const { response: started, url, flow } = await begin(provider);
    assert.equal(url.searchParams.get('client_id'), `${provider}-test-id`);
    assert.equal(url.searchParams.get('redirect_uri'), `http://localhost:5173/api/auth/${provider}/callback`);
    assert.ok(!url.href.includes('secret'), 'the secret never reaches the browser');
    assert.match(setCookies(started)[0], /HttpOnly/);
    assert.match(setCookies(started)[0], /SameSite=Lax/);

    const done = await get(`/auth/${provider}/callback?code=one-time&state=${url.searchParams.get('state')}`, flow);
    assert.equal(done.headers.get('location'), 'http://localhost:5173/profile?signin=done');
    assert.match(setCookies(done).find((entry) => entry.startsWith('onward_login=')), /HttpOnly/);

    const sent = new URLSearchParams(calls[0].options.body);
    const challenge = createHash('sha256').update(sent.get('code_verifier')).digest('base64url');
    assert.equal(challenge, url.searchParams.get('code_challenge'), 'PKCE verifier matches its challenge');

    const cookie = pair(done, 'onward_login');
    const me = await (await get('/auth/me', cookie)).json();
    assert.equal(me.user.name, 'Asha Rao');
    assert.equal(me.user.provider, provider);
    assert.ok(!JSON.stringify(me).includes('token'), 'no token is returned');

    assert.equal((await post('/auth/logout', null, cookie)).status, 204);
    assert.equal((await (await get('/auth/me', cookie)).json()).user, null, 'the old cookie stops working');
  });
}

test('the same person at GitHub and Google stays two accounts', async () => {
  const [a, b] = [await signIn('github'), await signIn('google')];
  const ids = await Promise.all([a, b].map(async ({ cookie }) => (await (await get('/auth/me', cookie)).json()).user.id));
  assert.notEqual(ids[0], ids[1]);
  const again = await (await get('/auth/me', (await signIn('github')).cookie)).json();
  assert.equal(again.user.id, ids[0], 'signing in again reaches the same account');
});

test('a callback that this browser did not start is refused', async () => {
  const { url, flow } = await begin('github');
  const state = url.searchParams.get('state');
  for (const [route, cookie] of [
    ['/auth/github/callback?code=x&state=forged', flow],
    [`/auth/github/callback?code=x&state=${state}`, undefined],
    [`/auth/google/callback?code=x&state=${state}`, flow],
    ['/auth/github/callback?code=x', 'onward_flow=garbage'],
  ]) {
    const response = await get(route, cookie);
    assert.match(response.headers.get('location'), /signin=failed$/);
    assert.equal(pair(response, 'onward_login'), undefined);
  }
  assert.equal(calls.length, 0, 'no code is sent to a provider');
});

test('cancelled, rejected and malformed sign-ins leave the visitor a guest', async () => {
  const cancelled = await begin('github');
  const back = await get(`/auth/github/callback?error=access_denied&state=${cancelled.url.searchParams.get('state')}`, cancelled.flow);
  assert.match(back.headers.get('location'), /signin=cancelled$/);

  replies['https://github.com/login/oauth/access_token'] = { body: { error: 'bad_verification_code' } };
  const rejected = await signIn('github');
  assert.match(rejected.response.headers.get('location'), /signin=failed$/);
  assert.equal(rejected.cookie, undefined);

  replies['https://openidconnect.googleapis.com/v1/userinfo'] = { body: { name: 'No id' } };
  assert.equal((await signIn('google')).cookie, undefined);
});

test('redirects stay inside OnWard', () => {
  assert.equal(safeReturnPath('/sessions/ses_1/workspace?x=1'), '/sessions/ses_1/workspace?x=1');
  for (const bad of ['https://evil.test', '//evil.test', '/\\evil.test', '/\t/evil.test', '/..//evil.test', 'javascript:alert(1)', '/api/auth/logout', undefined, ['/a']]) {
    assert.equal(safeReturnPath(bad), '/', String(bad));
  }
});

test('pictures from any other host are dropped', async () => {
  replies['https://api.github.com/user'].body.avatar_url = 'https://evilgoogleusercontent.com/x.png';
  const { cookie } = await signIn('github');
  assert.equal((await (await get('/auth/me', cookie)).json()).user.avatarUrl, null);
});

test('a forged or expired login is a guest', async () => {
  assert.equal((await (await get('/auth/me', 'onward_login=forged')).json()).user, null);
  const { cookie } = await signIn('github');
  const { loginsCollection } = await import('../src/store/index.js');
  const token = cookie.split('=')[1];
  const id = createHash('sha256').update(token).digest('hex');
  assert.ok(!fs.readFileSync(path.join(dataDirectory, 'store', 'logins.json'), 'utf8').includes(token), 'only a hash is stored');
  loginsCollection.save({ ...loginsCollection.get(id), expiresAt: Date.now() - 1 });
  assert.equal((await (await get('/auth/me', cookie)).json()).user, null);
});

test('only its account can use a ticket, on every session route', async () => {
  const owner = (await signIn('github')).cookie;
  const other = (await signIn('google')).cookie;
  const body = { studentName: 'Someone Else', difficulty: 'easy' };
  const { session } = await (await post('/sessions', body, owner)).json();
  assert.equal(session.studentName, 'Asha Rao', 'the name comes from the account');
  assert.equal(session.owned, true);
  assert.equal(session.ownerId, undefined);

  const routes = [
    ['GET', ''], ['POST', '/manager/messages'], ['POST', '/workspace'], ['GET', '/files'], ['GET', '/files/content?path=a.js'],
    ['PUT', '/files/content'], ['GET', '/solution'], ['POST', '/test-runs'], ['POST', '/teammate/messages'],
    ['GET', '/changes'], ['POST', '/reviews'], ['POST', '/submission'],
  ];
  for (const cookie of [other, undefined]) {
    for (const [method, route] of routes) {
      const response = await fetch(`${baseUrl}/sessions/${session.id}${route}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(cookie && { cookie }) },
        body: method === 'GET' ? undefined : '{}',
      });
      assert.equal(response.status, 403, `${method} ${route}`);
    }
  }
  assert.equal((await get(`/sessions/${session.id}`, owner)).status, 200);
});

test('a submitted ticket appears in the account history and its signed record names the account', async () => {
  const { cookie } = await signIn('github');
  const { session } = await (await post('/sessions', { studentName: 'Ignored', difficulty: 'easy' }, cookie)).json();
  await post(`/sessions/${session.id}/workspace`, null, cookie);
  const submitted = await (await post(`/sessions/${session.id}/submission`, null, cookie)).json();
  const { recordId } = submitted.session.result;

  const me = await (await get('/auth/me', cookie)).json();
  assert.equal(me.history[0].recordId, recordId);
  const { record, verified } = await (await get(`/records/${recordId}`)).json();
  assert.equal(verified, true);
  assert.deepEqual(record.account, { provider: 'github', login: 'asha' });
});

test('guests still work without signing in', async () => {
  const { session } = await (await post('/sessions', { studentName: 'Guest One', difficulty: 'easy' })).json();
  assert.equal(session.owned, false);
  assert.equal(session.studentName, 'Guest One');
  assert.equal((await get(`/sessions/${session.id}`)).status, 200);
});

test('an unknown provider is refused', async () => {
  assert.equal((await get('/auth/constructor/start')).status, 404);
});

test('sign-in attempts are limited', async () => {
  const statuses = [];
  for (let attempt = 0; attempt < 121; attempt += 1) statuses.push((await get('/auth/github/start')).status);
  assert.equal(statuses[0], 302);
  assert.equal(statuses.at(-1), 429);
});
