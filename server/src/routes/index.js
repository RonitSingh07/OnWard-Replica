import { Router } from 'express';
import { getHealth } from '../controllers/health.controller.js';
import { listSimulations } from '../controllers/simulations.controller.js';
import * as discovery from '../controllers/discovery.controller.js';
import { listTasks } from '../controllers/tasks.controller.js';
import { attachUser, requireUser } from '../middleware/account.js';
import { discoveryLimiter } from '../middleware/rateLimiters.js';
import { validate } from '../middleware/validate.js';
import { discoveryRequest } from '../schemas/request.schemas.js';
import { durable } from '../middleware/storage.js';
import { authRouter } from './auth.routes.js';
import { recordsRouter } from './records.routes.js';
import { sessionsRouter } from './sessions.routes.js';

export const apiRouter = Router();

apiRouter.get('/health', getHealth);
apiRouter.get('/simulations', listSimulations);
apiRouter.use(durable);
// Everything below may act for a signed-in student.
apiRouter.use(attachUser);
apiRouter.use('/auth', authRouter);
apiRouter.use('/sessions', sessionsRouter);
apiRouter.get('/tasks', requireUser, listTasks);
apiRouter.get('/discovery', validate('query', discoveryRequest), discovery.getDiscovery);
apiRouter.post('/discovery', requireUser, discoveryLimiter, validate('body', discoveryRequest), discovery.startDiscovery);
apiRouter.use('/records', recordsRouter);
