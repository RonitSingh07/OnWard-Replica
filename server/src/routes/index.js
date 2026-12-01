import { Router } from 'express';
import { getHealth } from '../controllers/health.controller.js';
import { listSimulations } from '../controllers/simulations.controller.js';
import { attachUser } from '../middleware/account.js';
import { authRouter } from './auth.routes.js';
import { recordsRouter } from './records.routes.js';
import { sessionsRouter } from './sessions.routes.js';

export const apiRouter = Router();

apiRouter.get('/health', getHealth);
apiRouter.get('/simulations', listSimulations);
// Everything below may act for a signed-in student.
apiRouter.use(attachUser);
apiRouter.use('/auth', authRouter);
apiRouter.use('/sessions', sessionsRouter);
apiRouter.use('/records', recordsRouter);
