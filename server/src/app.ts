import fs from 'fs';
import path from 'path';
import express from 'express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import { apiRateLimiter, csrfProtection, errorHandler } from './middleware/security.js';
import authRoutes from './routes/auth.js';
import profileRoutes from './routes/profile.js';
import googleAccountsRoutes from './routes/googleAccounts.js';
import foldersRoutes from './routes/folders.js';
import mediaRoutes from './routes/media.js';
import mediaProxyRoutes from './routes/mediaProxy.js';
import favoritesRoutes from './routes/favorites.js';
import albumsRoutes from './routes/albums.js';
import syncRoutes from './routes/sync.js';
import spacesRoutes from './routes/spaces.js';
import securityRoutes from './routes/security.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  // Compress JSON & text responses (skip already-compressed image/video proxy streams)
  app.use(
    compression({
      threshold: 1024,
      filter: (req, res) => {
        if (
          req.path.startsWith('/api/media/') &&
          (req.path.endsWith('/thumbnail') || req.path.endsWith('/content'))
        ) {
          return false;
        }
        return compression.filter(req, res);
      },
    }),
  );

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      contentSecurityPolicy:
        env.NODE_ENV === 'production'
          ? {
              directives: {
                defaultSrc: ["'self'"],
                imgSrc: [
                  "'self'",
                  'data:',
                  'blob:',
                  'https://tile.openstreetmap.org',
                  'https://*.tile.openstreetmap.org',
                  'https://*.googleusercontent.com',
                ],
                scriptSrc: ["'self'"],
                styleSrc: ["'self'", "'unsafe-inline'"],
                connectSrc: ["'self'"],
                mediaSrc: ["'self'", 'blob:'],
                workerSrc: ["'self'", 'blob:'],
              },
            }
          : false,
    }),
  );

  app.use(
    cors({
      origin: env.CLIENT_URL,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
    }),
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser(env.COOKIE_SECRET));
  app.use('/api', apiRateLimiter);
  app.use('/api', csrfProtection);

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'momento-server',
      googleOAuthConfigured: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/profile', profileRoutes);
  app.use('/api/google-accounts', googleAccountsRoutes);
  app.use('/api/folders', foldersRoutes);
  app.use('/api/media', mediaRoutes);
  app.use('/api/media', mediaProxyRoutes);
  app.use('/api/favorites', favoritesRoutes);
  app.use('/api/albums', albumsRoutes);
  app.use('/api/sync', syncRoutes);
  app.use('/api/spaces', spacesRoutes);
  app.use('/api/security', securityRoutes);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'API endpoint not found' } });
  });

  if (env.NODE_ENV === 'production') {
    const candidates = [
      path.resolve(process.cwd(), '../client/dist'),
      path.resolve(process.cwd(), 'client/dist'),
    ];
    const clientDistDir = candidates.find((dir) => fs.existsSync(path.join(dir, 'index.html')));
    if (clientDistDir) {
      app.use(
        express.static(clientDistDir, {
          setHeaders: (res, filePath) => {
            if (filePath.includes(`${path.sep}assets${path.sep}`)) {
              res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
            } else if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) {
              res.setHeader('Cache-Control', 'no-cache');
            }
          },
        }),
      );
      app.get('*', (_req, res) => {
        res.sendFile(path.join(clientDistDir, 'index.html'));
      });
    }
  }

  app.use(errorHandler);

  return app;
}
