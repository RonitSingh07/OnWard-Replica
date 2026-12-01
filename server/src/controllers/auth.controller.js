import { config } from '../config/env.js';
import { AppError } from '../lib/AppError.js';
import { clearCookie, flowCookieName, loginCookieName, readCookie, setCookie } from '../lib/cookies.js';
import { logger } from '../lib/logger.js';
import * as accounts from '../services/auth/account.service.js';
import * as oauth from '../services/auth/oauth.service.js';
import { isEnabled } from '../services/auth/providers.js';

const FLOW_MS = 10 * 60 * 1000;

export async function getMe(req, res) {
  if (req.user) await accounts.loadTickets(req.user.id);
  res.json({
    user: req.user ? accounts.toPublicUser(req.user) : null,
    history: req.user ? accounts.getHistory(req.user.id) : [],
    providers: oauth.availableProviders(),
  });
}

export function start(req, res) {
  const provider = oauth.getProvider(req.params.provider);
  if (!isEnabled(provider)) throw AppError.notFound('This sign-in option is not set up.', 'PROVIDER_NOT_SET_UP');

  // Locally the site opens as both localhost and 127.0.0.1, which do not share cookies. Use the one the provider returns to.
  const home = new URL(config.clientOrigin);
  if (config.nodeEnv === 'development' && req.headers.host !== home.host && !req.query.retried) {
    const query = new URLSearchParams({ returnTo: oauth.safeReturnPath(req.query.returnTo), retried: '1' });
    return res.redirect(`${config.clientOrigin}/api/auth/${provider.id}/start?${query}`);
  }

  const { url, flow } = oauth.startSignIn(provider, req.query.returnTo);
  setCookie(res, flowCookieName, flow, FLOW_MS);
  res.redirect(url);
}

export async function callback(req, res) {
  const provider = oauth.getProvider(req.params.provider);
  const flow = oauth.readFlow(readCookie(req, flowCookieName), provider, req.query.state);
  clearCookie(res, flowCookieName);

  if (!flow) return res.redirect(backTo('/', 'failed'));
  if (req.query.error) return res.redirect(backTo(flow.returnTo, 'cancelled'));
  if (typeof req.query.code !== 'string' || !isEnabled(provider)) return res.redirect(backTo(flow.returnTo, 'failed'));

  try {
    const profile = await oauth.fetchProfile(provider, req.query.code, flow.verifier);
    const user = await accounts.saveUser(provider.id, profile);
    accounts.endLogin(readCookie(req, loginCookieName));
    setCookie(res, loginCookieName, accounts.createLogin(user.id), accounts.LOGIN_DAYS * 24 * 60 * 60 * 1000);
    res.redirect(backTo(flow.returnTo, 'done'));
  } catch (error) {
    logger.error('Sign-in failed', { provider: provider.id, reason: error.name });
    res.redirect(backTo(flow.returnTo, 'failed'));
  }
}

export function logout(req, res) {
  accounts.endLogin(readCookie(req, loginCookieName));
  clearCookie(res, loginCookieName);
  res.status(204).end();
}

function backTo(path, outcome) {
  const url = new URL(path, config.clientOrigin);
  url.searchParams.set('signin', outcome);
  return url.href;
}
