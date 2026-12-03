import type { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { ZodError } from 'zod';
import { env } from '../config/env.js';
import { ACCESS_COOKIE_NAME, CSRF_COOKIE_NAME } from './auth.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const CSRF_EXEMPT_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/recover-password',
  '/api/auth/refresh',
]);

export function csrfProtection(req: Request, res: Response, next: NextFunction): void {
  if (!MUTATING_METHODS.has(req.method) || CSRF_EXEMPT_PATHS.has(req.originalUrl.split('?')[0])) {
    next();
    return;
  }

  // Enforce CSRF check whenever cookie-based auth is active
  const hasSessionCookie = Boolean(req.cookies?.[ACCESS_COOKIE_NAME]);
  if (!hasSessionCookie) {
    next();
    return;
  }

  const origin = req.get('origin');
  if (origin && origin !== env.CLIENT_URL && origin !== env.SERVER_URL) {
    const requestHost = req.get('x-forwarded-host') || req.get('host');
    let sameHost = false;
    if (requestHost) {
      try {
        sameHost = new URL(origin).host === requestHost;
      } catch {
        sameHost = false;
      }
    }
    if (!sameHost) {
      res.status(403).json({ error: { code: 'CSRF_ORIGIN_MISMATCH', message: 'Forbidden origin' } });
      return;
    }
  }

  const cookieToken = req.cookies?.[CSRF_COOKIE_NAME] as string | undefined;
  const headerToken = req.get('x-csrf-token');

  if (!cookieToken || !headerToken || cookieToken !== headerToken) {
    res.status(403).json({ error: { code: 'CSRF_INVALID', message: 'Invalid CSRF token' } });
    return;
  }

  next();
}

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === 'test' ? 1000 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many authentication attempts. Please try again later.',
    },
  },
});

// Grid thumbnails are cheap authenticated cache hits and a single screen/scroll legitimately fires
// dozens of them; counting them against the 600/min budget made tiles fail with 429 and stay blank.
const THUMBNAIL_PATH = /^\/media\/[^/]+\/thumbnail$/;

export const apiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.NODE_ENV === 'test' ? 5000 : 600,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.method === 'GET' && THUMBNAIL_PATH.test(req.path),
  message: {
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many requests. Please slow down.',
    },
  },
});

export class AppError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request data',
        details: err.flatten().fieldErrors,
      },
    });
    return;
  }

  console.error('[error]', err);
  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: env.NODE_ENV === 'production' ? 'Internal server error' : (err as Error)?.message || 'Internal error',
    },
  });
}
