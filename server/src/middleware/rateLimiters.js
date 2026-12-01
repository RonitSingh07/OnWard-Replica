import { ipKeyGenerator, rateLimit } from 'express-rate-limit';

function limiter(limit, message) {
  return rateLimit({
    windowMs: 60_000,
    limit,
    // Per account when signed in, so students sharing one network do not share a limit.
    keyGenerator: (req) => req.user?.id ?? ipKeyGenerator(req.ip),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => res.status(429).json({ error: { code: 'RATE_LIMITED', message } }),
  });
}

/** Protects the Gemini quota. */
export const aiLimiter = limiter(20, 'Too many AI requests. Please wait a minute.');

/** Each test run starts a child process, so it is limited separately. */
export const testRunLimiter = limiter(10, 'Too many test runs. Please wait a minute.');

/** Each sign-in makes requests to the provider. */
export const authLimiter = limiter(30, 'Too many sign-in attempts. Please wait a minute.');

/** Restoring a lost record checks a signature and may write it back, so it is limited too. */
export const restoreLimiter = limiter(30, 'Too many record requests. Please wait a minute.');
