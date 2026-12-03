import path from 'path';
import dotenv from 'dotenv';
import { z } from 'zod';

// Load from server/.env first, then fallback to workspace root .env
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  CLIENT_URL: z.string().url().default('http://localhost:5173'),
  SERVER_URL: z.string().url().default('http://localhost:5000'),
  MONGODB_URI: z.string().optional(),
  USE_MEMORY_DB: z.enum(['true', 'false']).optional(),
  JWT_ACCESS_SECRET: z.string().min(16).default('dev_access_secret_change_in_production_32chars'),
  JWT_REFRESH_SECRET: z.string().min(16).default('dev_refresh_secret_change_in_production_32chars'),
  COOKIE_SECRET: z.string().min(16).default('dev_cookie_secret_change_in_production_32chars'),
  TOKEN_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'TOKEN_ENCRYPTION_KEY must be 64 hex characters (32 bytes)')
    .default('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'),
  ADMIN_RECOVERY_PASSWORD: z.string().default(''),
  GOOGLE_CLIENT_ID: z.string().default(''),
  GOOGLE_CLIENT_SECRET: z.string().default(''),
  GOOGLE_AUTH_REDIRECT_URI: z
    .string()
    .url()
    .default('http://localhost:5000/api/auth/google/callback'),
  GOOGLE_DRIVE_REDIRECT_URI: z
    .string()
    .url()
    .default('http://localhost:5000/api/google-accounts/callback'),
  THUMBNAIL_CACHE_DIR: z.string().default('./cache/thumbnails'),
  TEMP_MEDIA_DIR: z.string().default('./tmp/media'),
  SYNC_CONCURRENCY: z.coerce
    .number()
    .int()
    .min(1)
    .max(10)
    .default(process.env.NODE_ENV === 'production' ? 1 : 2),
  SYNC_BATCH_SIZE: z.coerce.number().int().min(5).max(100).default(25),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  throw new Error('Invalid environment variables');
}

export const env = parsed.data;

export function assertProductionSecrets(): void {
  if (env.NODE_ENV !== 'production') return;
  if (!env.MONGODB_URI) {
    throw new Error('MONGODB_URI is required in production');
  }
  if (
    env.JWT_ACCESS_SECRET.startsWith('dev_') ||
    env.JWT_REFRESH_SECRET.startsWith('dev_') ||
    env.TOKEN_ENCRYPTION_KEY === '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
  ) {
    throw new Error('Production secrets must not use default development values');
  }
}
