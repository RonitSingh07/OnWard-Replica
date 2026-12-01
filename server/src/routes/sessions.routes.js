import express, { Router } from 'express';
import * as controller from '../controllers/sessions.controller.js';
import { requireSessionAccess } from '../middleware/account.js';
import { aiLimiter, copyLimiter, sessionLimiter, testRunLimiter, voiceLimiter } from '../middleware/rateLimiters.js';
import { validate } from '../middleware/validate.js';
import {
  chatMessageBody,
  copyQuery,
  createSessionBody,
  filePathQuery,
  importBody,
  saveFileBody,
  speechQuery,
  teammateMessageBody,
} from '../schemas/request.schemas.js';

export const sessionsRouter = Router();

// Runs before every route that names a session, so none can skip the ownership check.
sessionsRouter.param('sessionId', requireSessionAccess);

sessionsRouter.post('/', sessionLimiter, validate('body', createSessionBody), controller.createSession);
sessionsRouter.get('/:sessionId', controller.getSession);

sessionsRouter.post('/:sessionId/manager/messages', aiLimiter, validate('body', chatMessageBody), controller.sendManagerMessage);
sessionsRouter.post('/:sessionId/workspace', controller.startWork);

sessionsRouter.delete('/:sessionId/workspace', controller.resetWork);

sessionsRouter.get('/:sessionId/files', controller.listFiles);
sessionsRouter.get('/:sessionId/files/content', validate('query', filePathQuery), controller.readFile);
sessionsRouter.get('/:sessionId/local-copy', controller.downloadCopy);
sessionsRouter.post('/:sessionId/local-copy/link', copyLimiter, controller.createCopyLink);
sessionsRouter.get('/:sessionId/local-copy/state', validate('query', copyQuery), controller.readCopyState);
sessionsRouter.post('/:sessionId/local-copy', validate('body', importBody), controller.importCopy);
sessionsRouter.put('/:sessionId/files/content', validate('body', saveFileBody), controller.saveFile);

sessionsRouter.post('/:sessionId/test-runs', testRunLimiter, controller.runTests);
sessionsRouter.post('/:sessionId/teammate/messages', aiLimiter, validate('body', teammateMessageBody), controller.sendTeammateMessage);
sessionsRouter.get('/:sessionId/speech', voiceLimiter, validate('query', speechQuery), controller.speakMessage);
sessionsRouter.post('/:sessionId/speech', voiceLimiter, express.raw({ type: ['audio/webm', 'audio/mp4', 'audio/ogg'], limit: '1mb' }), controller.writeDown);
sessionsRouter.get('/:sessionId/changes', controller.listChanges);
sessionsRouter.post('/:sessionId/reviews', aiLimiter, controller.requestReview);
sessionsRouter.post('/:sessionId/submission', aiLimiter, controller.submit);
