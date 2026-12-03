import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import { oauth2 as createOAuth2Api } from '@googleapis/oauth2';
import { z } from 'zod';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import {
  REFRESH_COOKIE_NAME,
  clearAuthCookies,
  requireAuth,
  setAuthCookies,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../middleware/auth.js';
import { AppError, authRateLimiter } from '../middleware/security.js';
import {
  generateRandomToken,
  hashSecret,
  hashToken,
  normalizePasskeyInput,
  verifyAdminRecoveryPassword,
  verifySecret,
} from '../utils/crypto.js';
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

const recoverPasswordSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('passkey'),
    email: z.string().trim().email('Valid email is required'),
    passkey: z.string().trim().min(6, 'Passkey is required').max(32),
    newPassword: z.string().min(8, 'Password must be at least 8 characters').max(128),
  }),
  z.object({
    mode: z.literal('admin_recovery'),
    email: z.string().trim().email('Valid email is required'),
    adminPassword: z.string().min(1, 'Admin recovery password is required').max(128),
    newPassword: z.string().min(8, 'Password must be at least 8 characters').max(128),
  }),
]);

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

    const passwordHash = await hashSecret(data.password);
    const user = await User.create({
      displayName: data.displayName,
      email: normalizedEmail,
      passwordHash,
      authProviders: ['local'],
    });

    await issueSession(user, res);
    void recordAuditLog({ userId: String(user._id), action: 'USER_REGISTERED', req });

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

    const { matches, needsRehash } = await verifySecret(data.password, user.passwordHash);
    if (!matches) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    if (needsRehash) {
      user.passwordHash = await hashSecret(data.password);
    }

    await issueSession(user, res);
    void recordAuditLog({ userId: String(user._id), action: 'USER_LOGIN', req });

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

router.post('/recover-password', authRateLimiter, async (req, res, next) => {
  try {
    const data = recoverPasswordSchema.parse(req.body);
    const normalizedEmail = data.email.toLowerCase();

    if (data.mode === 'admin_recovery') {
      if (!env.ADMIN_RECOVERY_PASSWORD.trim()) {
        throw new AppError(
          503,
          'ADMIN_RECOVERY_NOT_CONFIGURED',
          'Admin recovery password is not configured on the server yet.',
        );
      }
      if (!verifyAdminRecoveryPassword(data.adminPassword)) {
        throw new AppError(403, 'INVALID_ADMIN_PASSWORD', 'Admin recovery password is incorrect');
      }
    }

    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      throw new AppError(
        data.mode === 'passkey' ? 403 : 404,
        data.mode === 'passkey' ? 'INVALID_PASSKEY' : 'NOT_FOUND',
        data.mode === 'passkey'
          ? 'Email or passkey is incorrect'
          : 'No Momento account found with that email',
      );
    }

    if (data.mode === 'passkey') {
      const hash = user.passkeyHash || user.appLock?.recoveryCodeHash;
      if (!hash) {
        throw new AppError(
          403,
          'NO_PASSKEY',
          'No passkey is set for this account. Ask admin for recovery.',
        );
      }
      const { matches } = await verifySecret(normalizePasskeyInput(data.passkey), hash);
      if (!matches) {
        throw new AppError(403, 'INVALID_PASSKEY', 'Email or passkey is incorrect');
      }
    }

    user.passwordHash = await hashSecret(data.newPassword);
    if (!user.authProviders.includes('local')) {
      user.authProviders.push('local');
    }
    user.refreshTokenHashes = [];
    await user.save();

    void recordAuditLog({
      userId: String(user._id),
      action:
        data.mode === 'passkey'
          ? 'PASSWORD_RECOVERED_BY_PASSKEY'
          : 'PASSWORD_RECOVERED_BY_ADMIN',
      req,
    });

    res.json({ message: 'Password updated successfully. You can now sign in.' });
  } catch (err) {
    next(err);
  }
});

router.get('/google', (_req, res) => {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    res.redirect(`${env.CLIENT_URL}/login?error=google_not_configured`);
    return;
  }

  const nonce = generateRandomToken(16);
  const stateToken = jwt.sign({ nonce, purpose: 'login' }, env.JWT_ACCESS_SECRET, {
    expiresIn: '10m',
  });

  res.cookie('drivelens_oauth_state', nonce, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 10 * 60 * 1000,
    path: '/api/auth',
  });

  const oauth2Client = new OAuth2Client(
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    env.GOOGLE_AUTH_REDIRECT_URI,
  );

  const url = oauth2Client.generateAuthUrl({
    access_type: 'online',
    scope: ['openid', 'email', 'profile'],
    state: stateToken,
    prompt: 'select_account',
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
    };
    if (decoded.purpose !== 'login' || decoded.nonce !== cookieNonce) {
      res.redirect(`${env.CLIENT_URL}/login?error=oauth_state_mismatch`);
      return;
    }

    const oauth2Client = new OAuth2Client(
      env.GOOGLE_CLIENT_ID,
      env.GOOGLE_CLIENT_SECRET,
      env.GOOGLE_AUTH_REDIRECT_URI,
    );

    const { tokens } = await oauth2Client.getToken(code);
    oauth2Client.setCredentials(tokens);

    const oauth2 = createOAuth2Api({ version: 'v2', auth: oauth2Client });
    const { data: profile } = await oauth2.userinfo.get();

    if (!profile.email || !profile.id) {
      res.redirect(`${env.CLIENT_URL}/login?error=google_profile_incomplete`);
      return;
    }

    const normalizedEmail = profile.email.toLowerCase();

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
