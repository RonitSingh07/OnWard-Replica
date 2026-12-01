import { createApp } from './app.js';
import { config } from './config/env.js';
import { logger } from './lib/logger.js';
import { closeDatabase, connectDatabase, isConnected, usesDatabase } from './store/database.js';
import { startPoolSchedule } from './services/discovery/pool.service.js';
import { flushWrites, storageStatus } from './store/index.js';

const CONNECT_RETRY_MS = 5_000;

const server = createApp().listen(config.port, () => {
  logger.info('OnWard API started', {
    url: `http://localhost:${config.port}/api`,
    ai: [
      config.openai.enabled && `openai (${config.openai.model})`,
      config.gemini.enabled && `gemini (${config.gemini.model})`,
    ]
      .filter(Boolean)
      .join(', then ') || 'prepared answers only (no AI key set)',
    storage: usesDatabase() ? 'mongodb' : 'files',
  });
});

// Until this succeeds the health check fails, so a deployment with a wrong address never replaces a working one.
async function connect() {
  while (usesDatabase() && !isConnected() && server.listening) {
    try {
      await connectDatabase();
      logger.info('Database connected', { storage: storageStatus() });
    } catch (error) {
      // Only the kind of error: its message can hold parts of the address.
      logger.error('Database connection failed, trying again', { reason: error.name, code: error.code ?? null });
      await new Promise((resolve) => setTimeout(resolve, CONNECT_RETRY_MS));
    }
  }
}
server.once('listening', connect);
startPoolSchedule();

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  setTimeout(() => process.exit(1), 15_000).unref();
  server.close();
  await flushWrites(10_000).catch(() => logger.error('Stopped before every change was stored'));
  await closeDatabase().catch(() => {});
  process.exit(0);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
