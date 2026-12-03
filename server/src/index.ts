import fsp from 'fs/promises';
import { assertProductionSecrets, env } from './config/env.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { createApp } from './app.js';
import { shutdownExifTool } from './services/metadataExtractor.js';
import {
  recoverInterruptedSyncJobs,
  startBackgroundSyncScheduler,
  stopBackgroundSyncScheduler,
} from './workers/syncWorker.js';

assertProductionSecrets();

const app = createApp();

async function start() {
  await connectDatabase();
  // Clean up any leftover temp media from an interrupted run/OOM restart
  await fsp.rm(env.TEMP_MEDIA_DIR, { recursive: true, force: true }).catch(() => undefined);
  await recoverInterruptedSyncJobs();
  startBackgroundSyncScheduler();
  const server = app.listen(env.PORT, () => {
    console.log(`Momento server listening on ${env.SERVER_URL} (port ${env.PORT})`);
  });

  const shutdown = async () => {
    stopBackgroundSyncScheduler();
    server.close(async () => {
      await shutdownExifTool().catch(() => undefined);
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (env.NODE_ENV !== 'test') {
  start().catch((err) => {
    console.error('[server] Fatal startup error:', err);
    process.exit(1);
  });
}

export default app;
