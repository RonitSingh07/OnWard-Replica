import { Router } from 'express';
import * as controller from '../controllers/auth.controller.js';
import { authLimiter } from '../middleware/rateLimiters.js';

export const authRouter = Router();

// Who is signed in must never come from a cache.
authRouter.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

authRouter.get('/me', controller.getMe);
authRouter.post('/logout', controller.logout);
authRouter.get('/:provider/start', authLimiter, controller.start);
authRouter.get('/:provider/callback', authLimiter, controller.callback);
