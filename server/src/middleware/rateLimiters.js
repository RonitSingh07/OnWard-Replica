/**
 * Visitors reach the API through the site's own proxy (Vercel), so many of them arrive with the same
 * address, and any address the proxy passes on could be forged by calling the API directly. So:
 *
 * - AI requests and test runs are counted per account, or per ticket for a guest (a ticket's id is secret).
 * - Guests are also counted per address, with room for a class, so that one caller cannot get past
 *   the first limit by opening many tickets.
 */

import { ipKeyGenerator, rateLimit } from 'express-rate-limit';

const addressKey = (req) => `address:${ipKeyGenerator(req.ip)}`;
const accountKey = (req) => (req.user ? `user:${req.user.id}` : null);
const ticketKey = (req) => (req.params.sessionId ? `ticket:${req.params.sessionId}` : null);

function limiter(limit, message, options = {}) {
  return rateLimit({
    windowMs: 60_000,
    limit,
    keyGenerator: (req) => accountKey(req) ?? addressKey(req),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => res.status(429).json({ error: { code: 'RATE_LIMITED', message } }),
    ...options,
  });
}

/** A limit for each student, then a wider one for all the guests behind one address. */
function studentLimiter({ perStudent, perAddress, message }) {
  return [
    // First, so that a student who is over their own limit does not use up the shared one.
    limiter(perStudent, message, { keyGenerator: (req) => accountKey(req) ?? ticketKey(req) ?? addressKey(req) }),
    limiter(perAddress, message, { keyGenerator: addressKey, skip: (req) => Boolean(req.user) }),
  ];
}

/** Protects the AI quota. */
export const aiLimiter = studentLimiter({
  perStudent: 20,
  perAddress: 120,
  message: 'Too many AI requests. Please wait a minute.',
});

/** Protects the voice credits. */
export const voiceLimiter = studentLimiter({
  perStudent: 15,
  perAddress: 60,
  message: 'Too many messages read aloud. Please wait a minute.',
});

/** Each test run starts a child process, so it is limited separately. */
export const testRunLimiter = studentLimiter({
  perStudent: 10,
  perAddress: 60,
  message: 'Too many test runs. Please wait a minute.',
});

/** Each link keeps a whole project in memory for a while. */
export const copyLimiter = studentLimiter({
  perStudent: 6,
  perAddress: 60,
  message: 'Too many downloads. Please wait a minute.',
});

/** From VS Code: two requests for each save. */
export const sendLimiter = studentLimiter({
  perStudent: 90,
  perAddress: 900,
  message: 'Too many saves. Please wait a minute.',
});

/** Starting a ticket has no ticket to count by yet. Guests share this by address; an account has its own. */
export const sessionLimiter = [
  limiter(20, 'Too many tickets started. Please wait a minute.', { skip: (req) => !req.user }),
  limiter(60, 'Too many tickets started. Please wait a minute.', { skip: (req) => Boolean(req.user) }),
];

/** Each sign-in makes requests to the provider, and is two requests to us. */
export const authLimiter = limiter(120, 'Too many sign-in attempts. Please wait a minute.', { keyGenerator: addressKey });

/** Each search uses the GitHub allowance that every student shares. */
export const discoveryLimiter = limiter(6, 'Too many searches. Please wait a minute.');

/** Restoring a lost record checks a signature and may write it back, so it is limited too. */
export const restoreLimiter = limiter(120, 'Too many record requests. Please wait a minute.');
