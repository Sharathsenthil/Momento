import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { google } from 'googleapis';
import { z } from 'zod';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  clearAuthCookies,
  requireAuth,
  setAuthCookies,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
} from '../middleware/auth.js';
import { AppError, authRateLimiter } from '../middleware/security.js';
import { generateRandomToken, hashToken } from '../utils/crypto.js';
import { recordAuditLog } from '../utils/audit.js';

const router = Router();

const registerSchema = z.object({
  displayName: z.string().trim().min(2, 'Display name must be at least 2 characters').max(80),
  email: z.string().trim().email('Valid email is required').max(254),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(1, 'Password is required'),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
});

const resetPasswordSchema = z.object({
  token: z.string().min(16, 'Invalid reset token'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

async function issueSession(
  user: InstanceType<typeof User>,
  res: Parameters<typeof setAuthCookies>[0],
): Promise<void> {
  const jti = generateRandomToken(16);
  const accessToken = signAccessToken({
    id: String(user._id),
    email: user.email,
    displayName: user.displayName,
  });
  const refreshToken = signRefreshToken(String(user._id), jti);
  const refreshHash = hashToken(refreshToken);

  user.refreshTokenHashes = [...user.refreshTokenHashes.slice(-9), refreshHash];
  await user.save();

  setAuthCookies(res, accessToken, refreshToken);
}

router.post('/register', authRateLimiter, async (req, res, next) => {
  try {
    const data = registerSchema.parse(req.body);
    const normalizedEmail = data.email.toLowerCase();

    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists');
    }

    const passwordHash = await bcrypt.hash(data.password, 12);
    const user = await User.create({
      displayName: data.displayName,
      email: normalizedEmail,
      passwordHash,
      authProviders: ['local'],
    });

    await issueSession(user, res);
    await recordAuditLog({ userId: String(user._id), action: 'USER_REGISTERED', req });

    res.status(201).json({ user: user.toSafeProfile() });
  } catch (err) {
    next(err);
  }
});

router.post('/login', authRateLimiter, async (req, res, next) => {
  try {
    const data = loginSchema.parse(req.body);
    const normalizedEmail = data.email.toLowerCase();

    const user = await User.findOne({ email: normalizedEmail });
    if (!user || !user.passwordHash) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    const matches = await bcrypt.compare(data.password, user.passwordHash);
    if (!matches) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    await issueSession(user, res);
    await recordAuditLog({ userId: String(user._id), action: 'USER_LOGIN', req });

    res.json({ user: user.toSafeProfile() });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', async (req, res, next) => {
  try {
    const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    if (refreshToken) {
      try {
        const payload = verifyRefreshToken(refreshToken);
        const tokenHash = hashToken(refreshToken);
        await User.updateOne(
          { _id: payload.sub },
          { $pull: { refreshTokenHashes: tokenHash } },
        );
        await recordAuditLog({ userId: payload.sub, action: 'USER_LOGOUT', req });
      } catch {
        // Ignore invalid refresh cookie on logout
      }
    }
    clearAuthCookies(res);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', async (req, res, next) => {
  try {
    const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    if (!refreshToken) {
      throw new AppError(401, 'NO_REFRESH_TOKEN', 'Refresh token missing');
    }

    let payload;
    try {
      payload = verifyRefreshToken(refreshToken);
    } catch {
      clearAuthCookies(res);
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token expired or invalid');
    }

    const user = await User.findById(payload.sub);
    if (!user) {
      clearAuthCookies(res);
      throw new AppError(401, 'UNAUTHORIZED', 'Account not found');
    }

    const incomingHash = hashToken(refreshToken);
    if (!user.refreshTokenHashes.includes(incomingHash)) {
      // Possible token reuse: revoke active sessions for safety
      user.refreshTokenHashes = [];
      await user.save();
      clearAuthCookies(res);
      throw new AppError(401, 'REFRESH_REUSED', 'Session revoked; please sign in again');
    }

    // Rotate refresh token
    user.refreshTokenHashes = user.refreshTokenHashes.filter((h) => h !== incomingHash);
    await issueSession(user, res);

    res.json({ user: user.toSafeProfile() });
  } catch (err) {
    next(err);
  }
});

router.post('/forgot-password', authRateLimiter, async (req, res, next) => {
  try {
    const data = forgotPasswordSchema.parse(req.body);
    const user = await User.findOne({ email: data.email.toLowerCase() });

    if (user) {
      const rawToken = generateRandomToken(32);
      user.resetPasswordTokenHash = hashToken(rawToken);
      user.resetPasswordExpiresAt = new Date(Date.now() + 60 * 60 * 1000);
      await user.save();

      await recordAuditLog({ userId: String(user._id), action: 'PASSWORD_RESET_REQUESTED', req });

      if (env.NODE_ENV === 'development') {
        console.log(
          `[auth] Dev password reset URL: ${env.CLIENT_URL}/reset-password?token=${rawToken}`,
        );
      }
    }

    res.json({
      message: 'If an account exists for that email, a password reset link has been issued.',
    });
  } catch (err) {
    next(err);
  }
});

router.post('/reset-password', authRateLimiter, async (req, res, next) => {
  try {
    const data = resetPasswordSchema.parse(req.body);
    const tokenHash = hashToken(data.token);

    const user = await User.findOne({
      resetPasswordTokenHash: tokenHash,
      resetPasswordExpiresAt: { $gt: new Date() },
    });

    if (!user) {
      throw new AppError(400, 'INVALID_RESET_TOKEN', 'Reset token is invalid or expired');
    }

    user.passwordHash = await bcrypt.hash(data.password, 12);
    if (!user.authProviders.includes('local')) {
      user.authProviders.push('local');
    }
    user.resetPasswordTokenHash = undefined;
    user.resetPasswordExpiresAt = undefined;
    user.refreshTokenHashes = [];
    await user.save();

    await recordAuditLog({ userId: String(user._id), action: 'PASSWORD_RESET_COMPLETED', req });
    res.json({ message: 'Password updated successfully. You can now sign in.' });
  } catch (err) {
    next(err);
  }
});

router.get('/google', async (req, res) => {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    res.redirect(`${env.CLIENT_URL}/login?error=google_not_configured`);
    return;
  }

  const purpose = req.query.purpose === 'reset_pin' ? 'reset_pin' : 'login';
  let resetUserId: string | undefined;
  let loginHint: string | undefined;

  if (purpose === 'reset_pin') {
    const accessToken = req.cookies?.[ACCESS_COOKIE_NAME] as string | undefined;
    const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    try {
      if (accessToken) {
        const decodedAccess = verifyAccessToken(accessToken);
        resetUserId = decodedAccess.sub;
        loginHint = decodedAccess.email;
      }
    } catch {
      // Fallback to refresh cookie below
    }
    if (!resetUserId && refreshToken) {
      try {
        const decodedRefresh = verifyRefreshToken(refreshToken);
        const targetUser = await User.findById(decodedRefresh.sub).select('email').lean();
        if (targetUser) {
          resetUserId = decodedRefresh.sub;
          loginHint = targetUser.email;
        }
      } catch {
        // Invalid refresh token
      }
    }
    if (!resetUserId) {
      res.redirect(`${env.CLIENT_URL}/login?error=session_expired`);
      return;
    }
  }

  const nonce = generateRandomToken(16);
  const stateToken = jwt.sign(
    { nonce, purpose, ...(resetUserId ? { userId: resetUserId } : {}) },
    env.JWT_ACCESS_SECRET,
    { expiresIn: '10m' },
  );

  res.cookie('drivelens_oauth_state', nonce, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 10 * 60 * 1000,
    path: '/api/auth',
  });

  const oauth2Client = new google.auth.OAuth2(
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    env.GOOGLE_AUTH_REDIRECT_URI,
  );

  const url = oauth2Client.generateAuthUrl({
    access_type: 'online',
    scope: ['openid', 'email', 'profile'],
    state: stateToken,
    prompt: purpose === 'reset_pin' ? 'login' : 'select_account',
    ...(loginHint ? { login_hint: loginHint } : {}),
  });

  res.redirect(url);
});

router.get('/google/callback', async (req, res) => {
  const code = req.query.code as string | undefined;
  const state = req.query.state as string | undefined;
  const cookieNonce = req.cookies?.drivelens_oauth_state as string | undefined;
  res.clearCookie('drivelens_oauth_state', { path: '/api/auth' });

  if (!code || !state || !cookieNonce || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    res.redirect(`${env.CLIENT_URL}/login?error=oauth_failed`);
    return;
  }

  try {
    const decoded = jwt.verify(state, env.JWT_ACCESS_SECRET) as {
      nonce: string;
      purpose: string;
      userId?: string;
    };
    if ((decoded.purpose !== 'login' && decoded.purpose !== 'reset_pin') || decoded.nonce !== cookieNonce) {
      res.redirect(`${env.CLIENT_URL}/login?error=oauth_state_mismatch`);
      return;
    }

    const oauth2Client = new google.auth.OAuth2(
      env.GOOGLE_CLIENT_ID,
      env.GOOGLE_CLIENT_SECRET,
      env.GOOGLE_AUTH_REDIRECT_URI,
    );

    const { tokens } = await oauth2Client.getToken(code);
    oauth2Client.setCredentials(tokens);

    const oauth2 = google.oauth2({ version: 'v2', auth: oauth2Client });
    const { data: profile } = await oauth2.userinfo.get();

    if (!profile.email || !profile.id) {
      res.redirect(`${env.CLIENT_URL}/login?error=google_profile_incomplete`);
      return;
    }

    const normalizedEmail = profile.email.toLowerCase();

    if (decoded.purpose === 'reset_pin') {
      const targetUser = decoded.userId ? await User.findById(decoded.userId) : null;
      const identityMatches = Boolean(
        targetUser &&
          ((targetUser.googleSubjectId && targetUser.googleSubjectId === profile.id) ||
            targetUser.email === normalizedEmail),
      );
      if (!targetUser || !identityMatches) {
        res.redirect(`${env.CLIENT_URL}/?pinResetError=account_mismatch`);
        return;
      }

      targetUser.appLock = {
        enabled: false,
        pinLength: targetUser.appLock?.pinLength === 6 ? 6 : 4,
        autoLockSeconds: targetUser.appLock?.autoLockSeconds ?? 60,
        failedAttempts: 0,
      };
      if (!targetUser.authProviders.includes('google')) {
        targetUser.authProviders.push('google');
      }
      if (!targetUser.googleSubjectId) {
        targetUser.googleSubjectId = profile.id;
      }
      await targetUser.save();
      await recordAuditLog({
        userId: String(targetUser._id),
        action: 'APP_LOCK_RECOVERED_BY_GOOGLE',
        req,
      });
      await issueSession(targetUser, res);
      res.redirect(`${env.CLIENT_URL}/settings?pinReset=1`);
      return;
    }

    let user = await User.findOne({
      $or: [{ googleSubjectId: profile.id }, { email: normalizedEmail }],
    });

    if (!user) {
      user = await User.create({
        displayName: profile.name || normalizedEmail.split('@')[0],
        email: normalizedEmail,
        avatarUrl: profile.picture || undefined,
        authProviders: ['google'],
        googleSubjectId: profile.id,
      });
      await recordAuditLog({ userId: String(user._id), action: 'USER_REGISTERED_GOOGLE', req });
    } else {
      if (!user.authProviders.includes('google')) {
        user.authProviders.push('google');
      }
      if (!user.googleSubjectId) {
        user.googleSubjectId = profile.id;
      }
      if (!user.avatarUrl && profile.picture) {
        user.avatarUrl = profile.picture;
      }
      await recordAuditLog({ userId: String(user._id), action: 'USER_LOGIN_GOOGLE', req });
    }

    await issueSession(user, res);
    res.redirect(`${env.CLIENT_URL}/`);
  } catch (err) {
    console.error('[auth] Google OAuth login error:', err);
    res.redirect(`${env.CLIENT_URL}/login?error=oauth_failed`);
  }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await User.findById(req.user!.id);
    if (!user) {
      throw new AppError(404, 'NOT_FOUND', 'User not found');
    }
    res.json({ user: user.toSafeProfile() });
  } catch (err) {
    next(err);
  }
});

export default router;
