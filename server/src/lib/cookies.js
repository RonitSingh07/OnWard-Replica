import { config } from '../config/env.js';

const secure = config.nodeEnv === 'production';

// Over HTTPS the __Host- prefix makes browsers refuse a cookie set by any other host.
export const loginCookieName = secure ? '__Host-onward_login' : 'onward_login';
export const flowCookieName = secure ? '__Host-onward_flow' : 'onward_flow';

/** Lax: sent when the provider redirects back, but never with another site's POST. */
const options = Object.freeze({ httpOnly: true, sameSite: 'lax', secure, path: '/' });

export function setCookie(res, name, value, maxAge) {
  res.cookie(name, value, { ...options, maxAge });
}

export function clearCookie(res, name) {
  res.clearCookie(name, options);
}

export function readCookie(req, name) {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}
