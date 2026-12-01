/**
 * OAuth sign-in with the authorization code flow:
 *   start ──▶ provider's own page ──▶ callback with a one-time code ──▶ server swaps it for the profile
 * `state` ties the callback to the browser that started it, and PKCE ties the code to this server's request.
 */

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { config } from '../../config/env.js';
import { AppError } from '../../lib/AppError.js';
import { isEnabled, providers } from './providers.js';

const REQUEST_TIMEOUT_MS = 10_000;
const token = z.object({ access_token: z.string().min(1) });
const flowSchema = z.object({
  provider: z.enum(['github', 'google']),
  state: z.string().min(20),
  verifier: z.string().min(43),
  returnTo: z.string().max(300),
});

export function availableProviders() {
  return Object.fromEntries(Object.values(providers).map((provider) => [provider.id, isEnabled(provider)]));
}

export function getProvider(providerId) {
  const provider = Object.hasOwn(providers, providerId) ? providers[providerId] : null;
  if (!provider) throw AppError.notFound('This sign-in option does not exist.', 'UNKNOWN_PROVIDER');
  return provider;
}

/** @returns {{ url: string, flow: string }} where to send the browser, and what its flow cookie must hold */
export function startSignIn(provider, returnTo) {
  const state = randomBytes(24).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const url = new URL(provider.authorizeUrl);
  url.search = new URLSearchParams({
    ...provider.authorizeParams,
    client_id: provider.credentials.clientId,
    redirect_uri: callbackUrl(provider),
    response_type: 'code',
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  }).toString();

  const flow = { provider: provider.id, state, verifier, returnTo: safeReturnPath(returnTo) };
  return { url: url.href, flow: Buffer.from(JSON.stringify(flow)).toString('base64url') };
}

/** Reads the flow cookie. Null when it is missing, malformed, or does not match this callback. */
export function readFlow(cookie, provider, state) {
  try {
    const flow = flowSchema.parse(JSON.parse(Buffer.from(cookie, 'base64url').toString('utf8')));
    const left = Buffer.from(flow.state);
    const right = Buffer.from(String(state));
    const matches = left.length === right.length && timingSafeEqual(left, right);
    return matches && flow.provider === provider.id ? { ...flow, returnTo: safeReturnPath(flow.returnTo) } : null;
  } catch {
    return null;
  }
}

/** Swaps the one-time code for the student's profile. */
export async function fetchProfile(provider, code, verifier) {
  const tokenReply = await callProvider(provider.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: provider.credentials.clientId,
      client_secret: provider.credentials.clientSecret,
      code,
      code_verifier: verifier,
      grant_type: 'authorization_code',
      redirect_uri: callbackUrl(provider),
    }),
  });
  const { access_token: accessToken } = token.parse(tokenReply);
  const user = await callProvider(provider.userUrl, { headers: { Authorization: `Bearer ${accessToken}` } });
  return provider.toProfile(user);
}

/** Keeps redirects inside OnWard: anything that is not one of our own paths becomes the home page. */
export function safeReturnPath(value) {
  if (typeof value !== 'string' || value.length > 300 || !value.startsWith('/')) return '/';
  try {
    const url = new URL(value, config.clientOrigin);
    if (url.origin !== new URL(config.clientOrigin).origin || url.pathname.startsWith('//')) return '/';
    return url.pathname.startsWith('/api') ? '/' : `${url.pathname}${url.search}`;
  } catch {
    return '/';
  }
}

function callbackUrl(provider) {
  return `${config.clientOrigin}/api/auth/${provider.id}/callback`;
}

async function callProvider(url, options) {
  const response = await fetch(url, {
    ...options,
    headers: { Accept: 'application/json', 'User-Agent': 'OnWard', ...options.headers },
    redirect: 'error',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  // The reply is never included in the error: it can hold tokens.
  if (!response.ok) throw new Error(`Sign-in provider answered ${response.status}`);
  return response.json();
}
