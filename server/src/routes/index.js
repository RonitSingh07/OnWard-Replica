import { Router } from 'express';
import { getHealth } from '../controllers/health.controller.js';
import * as git from '../controllers/git.controller.js';
import * as sessions from '../controllers/sessions.controller.js';
import { listSimulations } from '../controllers/simulations.controller.js';
import * as discovery from '../controllers/discovery.controller.js';
import { listTasks } from '../controllers/tasks.controller.js';
import { attachUser, requireSendKey, requireUser } from '../middleware/account.js';
import { discoveryLimiter, sendLimiter, sessionLimiter } from '../middleware/rateLimiters.js';
import { validate } from '../middleware/validate.js';
import { copyQuery, discoveryRequest, importBody, openSourceSessionBody, ticketParams } from '../schemas/request.schemas.js';
import { durable } from '../middleware/storage.js';
import { authRouter } from './auth.routes.js';
import { recordsRouter } from './records.routes.js';
import { sessionsRouter } from './sessions.routes.js';

export const apiRouter = Router();

apiRouter.get('/health', getHealth);
apiRouter.get('/simulations', listSimulations);
// Opened by git, which has no account: the link itself is the permission.
apiRouter.get('/git/:token/:name/info/refs', git.advertise);
apiRouter.post('/git/:token/:name/git-upload-pack', git.sendPack);
apiRouter.use(durable);
// Everything below may act for a signed-in student.
apiRouter.use(attachUser);
apiRouter.use('/auth', authRouter);
apiRouter.use('/sessions', sessionsRouter);
apiRouter.get('/send', requireSendKey, sendLimiter, validate('query', copyQuery), sessions.readCopyState);
apiRouter.post('/send', requireSendKey, sendLimiter, validate('body', importBody), sessions.receiveCopy);
apiRouter.get('/tasks', requireUser, listTasks);
apiRouter.get('/discovery', validate('query', discoveryRequest), discovery.getDiscovery);
apiRouter.post('/discovery', requireUser, discoveryLimiter, validate('body', discoveryRequest), discovery.startDiscovery);
apiRouter.get('/discovery/ready', discovery.getReady);
apiRouter.post('/discovery/sessions', sessionLimiter, validate('body', openSourceSessionBody), discovery.startAnyTicket);
apiRouter.post('/discovery/tickets/:ticketId/sessions', sessionLimiter, validate('params', ticketParams), discovery.startTicket);
apiRouter.use('/records', recordsRouter);
