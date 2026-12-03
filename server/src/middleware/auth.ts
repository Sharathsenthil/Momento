import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { generateRandomToken } from '../utils/crypto.js';

export const ACCESS_COOKIE_NAME = 'drivelens_access';
export const REFRESH_COOKIE_NAME = 'drivelens_refresh';
export const CSRF_COOKIE_NAME = 'drivelens_csrf';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  displayName: string;
  type: 'access';
}

export interface RefreshTokenPayload {
  sub: string;
  jti: string;
  type: 'refresh';
}

export function signAccessToken(user: { id: string; email: string; displayName: string }): string {
  const payload: AccessTokenPayload = {
    sub: user.id,
    email: user.email,
    displayName: user.displayName,
    type: 'access',
  };
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, { expiresIn: '15m' });
}

export function signRefreshToken(userId: string, jti: string): string {
  const payload: RefreshTokenPayload = {
    sub: userId,
    jti,
    type: 'refresh',
  };
  return jwt.sign(payload, env.JWT_REFRESH_SECRET, { expiresIn: '7d' });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessTokenPayload;
  if (decoded.type !== 'access') {
    throw new Error('Invalid token type');
  }
  return decoded;
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  const decoded = jwt.verify(token, env.JWT_REFRESH_SECRET) as RefreshTokenPayload;
  if (decoded.type !== 'refresh') {
    throw new Error('Invalid token type');
  }
  return decoded;
}

export function setAuthCookies(res: Response, accessToken: string, refreshToken: string): string {
  const isProd = env.NODE_ENV === 'production';
  const csrfToken = generateRandomToken(24);

  res.cookie(ACCESS_COOKIE_NAME, accessToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: 15 * 60 * 1000,
  });

  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/api/auth',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  // Double-submit CSRF cookie readable by same-origin JS to send in X-CSRF-Token header
  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  return csrfToken;
}

export function clearAuthCookies(res: Response): void {
  const isProd = env.NODE_ENV === 'production';
  res.clearCookie(ACCESS_COOKIE_NAME, { path: '/', httpOnly: true, secure: isProd, sameSite: 'lax' });
  res.clearCookie(REFRESH_COOKIE_NAME, {
    path: '/api/auth',
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
  });
  res.clearCookie(CSRF_COOKIE_NAME, { path: '/', httpOnly: false, secure: isProd, sameSite: 'lax' });
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = req.cookies?.[ACCESS_COOKIE_NAME] as string | undefined;
  if (!token) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } });
    return;
  }

  try {
    const payload = verifyAccessToken(token);
    const user = await User.findById(payload.sub).select('_id email displayName').lean();
    if (!user) {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Account not found' } });
      return;
    }

    req.user = {
      id: String(user._id),
      email: user.email,
      displayName: user.displayName,
    };
    next();
  } catch {
    res.status(401).json({ error: { code: 'TOKEN_INVALID', message: 'Session expired or invalid' } });
  }
}
