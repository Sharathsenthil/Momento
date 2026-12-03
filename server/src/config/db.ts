import mongoose from 'mongoose';
import { env } from './env.js';

let memoryServer: { stop: () => Promise<boolean | void> } | null = null;

export async function connectDatabase(): Promise<void> {
  if (mongoose.connection.readyState === 1) {
    return;
  }

  let uri = env.MONGODB_URI;

  if ((!uri || env.USE_MEMORY_DB === 'true') && env.NODE_ENV !== 'production') {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    const mongod = await MongoMemoryServer.create({
      instance: { launchTimeout: 30_000 },
    });
    memoryServer = mongod;
    uri = mongod.getUri();
    console.log(`[db] Started in-memory MongoDB at ${uri}`);
  }

  if (!uri) {
    throw new Error('MONGODB_URI is not configured');
  }

  await mongoose.connect(uri, {
    autoIndex: env.NODE_ENV !== 'production',
    maxPoolSize: 10,
    minPoolSize: 2,
    serverSelectionTimeoutMS: 10_000,
    socketTimeoutMS: 45_000,
    maxIdleTimeMS: 60_000,
  });
  console.log('[db] Connected to MongoDB');

  // Queries filter on `isTrashedInDrive: false` (an equality match keeps the compound sort indexes
  // usable; `$ne: true` forces a blocking in-memory sort over every index key). Backfill legacy
  // documents that predate the field so they are not hidden by the equality match.
  void mongoose.connection
    .collection('mediafiles')
    .updateMany({ isTrashedInDrive: { $exists: false } }, { $set: { isTrashedInDrive: false } })
    .catch((err: Error) => console.warn('[db] isTrashedInDrive backfill warning:', err.message));

  // Ensure compound indexes exist in production without dropping custom indexes
  if (env.NODE_ENV === 'production') {
    void Promise.all(
      Object.values(mongoose.connection.models).map((model) =>
        model.createIndexes().catch((err: Error) => {
          console.warn(`[db] Index ensure warning for ${model.modelName}:`, err.message);
        }),
      ),
    );
  }
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}
