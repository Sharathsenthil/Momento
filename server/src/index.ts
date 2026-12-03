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

function formatMemMb(bytes: number): number {
  return Math.round((bytes / (1024 * 1024)) * 10) / 10;
}

function logMemoryUsage(prefix: string): void {
  const m = process.memoryUsage();
  console.log(
    `${prefix} rss=${formatMemMb(m.rss)}MB heapUsed=${formatMemMb(m.heapUsed)}MB heapTotal=${formatMemMb(m.heapTotal)}MB ext=${formatMemMb(m.external)}MB`,
  );
}

async function start() {
  await connectDatabase();
  // Clean up any leftover temp media from an interrupted run/OOM restart
  await fsp.rm(env.TEMP_MEDIA_DIR, { recursive: true, force: true }).catch(() => undefined);
  await recoverInterruptedSyncJobs();
  startBackgroundSyncScheduler();

  const memMonitor = setInterval(() => {
    const rssMb = process.memoryUsage().rss / (1024 * 1024);
    if (rssMb >= 340) {
      logMemoryUsage('[mem:high]');
    }
  }, 30_000);
  memMonitor.unref();

  const server = app.listen(env.PORT, () => {
    console.log(`Momento server listening on ${env.SERVER_URL} (port ${env.PORT})`);
    logMemoryUsage('[mem:boot]');
  });

  const shutdown = async (signal: string) => {
    console.log(`[server] Received ${signal}, shutting down cleanly`);
    clearInterval(memMonitor);
    stopBackgroundSyncScheduler();
    const forceExitTimer = setTimeout(() => {
      console.warn('[server] Forced exit after shutdown timeout');
      process.exit(0);
    }, 5_000);
    forceExitTimer.unref();

    server.close(async () => {
      await shutdownExifTool().catch(() => undefined);
      await disconnectDatabase().catch(() => undefined);
      process.exit(0);
    });
    server.closeIdleConnections?.();
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

process.on('unhandledRejection', (reason) => {
  console.error('[server] Unhandled promise rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[server] Uncaught exception:', err);
  process.exit(1);
});

if (env.NODE_ENV !== 'test') {
  start().catch((err) => {
    console.error('[server] Fatal startup error:', err);
    process.exit(1);
  });
}

export default app;
