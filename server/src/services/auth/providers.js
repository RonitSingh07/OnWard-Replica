/**
 * The sign-in providers. Each one knows its addresses, how to ask for a sign-in, and how to
 * turn the provider's reply into the few public details OnWard keeps.
 * Neither asks for more than the basic public profile. Provider tokens are used once and never stored.
 */

import { z } from 'zod';
import { config } from '../../config/env.js';

const githubUser = z.object({
  id: z.number().int().positive(),
  login: z.string().min(1),
  name: z.string().nullish(),
  avatar_url: z.string().nullish(),
});

const googleUser = z.object({
  sub: z.string().min(1),
  name: z.string().nullish(),
  picture: z.string().nullish(),
});

export const providers = {
  github: {
    id: 'github',
    credentials: config.auth.github,
    authorizeUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    userUrl: 'https://api.github.com/user',
    // No scope: GitHub then shares public profile details only.
    authorizeParams: {},
    toProfile(data) {
      const user = githubUser.parse(data);
      return {
        providerId: String(user.id),
        name: cleanName(user.name || user.login),
        login: user.login,
        avatarUrl: allowedAvatar(user.avatar_url),
      };
    },
  },
  google: {
    id: 'google',
    credentials: config.auth.google,
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    userUrl: 'https://openidconnect.googleapis.com/v1/userinfo',
    authorizeParams: { scope: 'openid profile', prompt: 'select_account' },
    toProfile(data) {
      const user = googleUser.parse(data);
      return {
        providerId: user.sub,
        name: cleanName(user.name || 'OnWard student'),
        login: null,
        avatarUrl: allowedAvatar(user.picture),
      };
    },
  },
};

export function isEnabled(provider) {
  return Boolean(provider.credentials.clientId && provider.credentials.clientSecret);
}

function cleanName(name) {
  return name.trim().slice(0, 60);
}

/** Only pictures from the providers' own image hosts are kept; the site's content policy allows the same ones. */
function allowedAvatar(value) {
  try {
    const url = new URL(value);
    const allowed = url.hostname === 'avatars.githubusercontent.com' || url.hostname.endsWith('.googleusercontent.com');
    return url.protocol === 'https:' && allowed ? url.href : null;
  } catch {
    return null;
  }
}
