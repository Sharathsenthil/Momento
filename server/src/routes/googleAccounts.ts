import fs from 'fs/promises';
import path from 'path';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { oauth2 as createOAuth2Api } from '@googleapis/oauth2';
import { Router } from 'express';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/security.js';
import { invalidateDriveClient } from '../services/driveClient.js';
import { Album } from '../models/Album.js';
import { AlbumItem } from '../models/AlbumItem.js';
import { Favorite } from '../models/Favorite.js';
import { GoogleAccount } from '../models/GoogleAccount.js';
import { LinkedFolder } from '../models/LinkedFolder.js';
import {
  DRIVE_CONNECT_SCOPES,
  createDriveOAuthClient,
  revokeGoogleToken,
} from '../services/googleOAuth.js';
import { deleteAutoSyncedAlbumsForFolders } from '../services/autoAlbums.js';
import { recordAuditLog } from '../utils/audit.js';
import { decryptToken, encryptToken, generateRandomToken } from '../utils/crypto.js';
import { cancelSyncForAccount } from '../workers/syncWorker.js';

const router = Router();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const accounts = await GoogleAccount.find({ userId: req.user!.id })
      .sort({ createdAt: 1 });
    res.json({
      accounts: accounts.map((a) => a.toSafeSummary()),
      googleOAuthConfigured: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/connect', requireAuth, (req, res) => {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    res.redirect(`${env.CLIENT_URL}/accounts?error=google_not_configured`);
    return;
  }

  const nonce = generateRandomToken(16);
  const stateToken = jwt.sign(
    {
      nonce,
      userId: req.user!.id,
      purpose: 'drive_connect',
    },
    env.JWT_ACCESS_SECRET,
    { expiresIn: '10m' },
  );

  res.cookie('drivelens_drive_state', nonce, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 10 * 60 * 1000,
    path: '/api/google-accounts',
  });

  const oauth2Client = createDriveOAuthClient();
  const loginHint = typeof req.query.email === 'string' ? req.query.email : undefined;

  const url = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: DRIVE_CONNECT_SCOPES,
    state: stateToken,
    include_granted_scopes: true,
    ...(loginHint ? { login_hint: loginHint } : {}),
  });

  res.redirect(url);
});

router.get('/callback', async (req, res) => {
  const code = req.query.code as string | undefined;
  const state = req.query.state as string | undefined;
  const cookieNonce = req.cookies?.drivelens_drive_state as string | undefined;
  res.clearCookie('drivelens_drive_state', { path: '/api/google-accounts' });

  if (!code || !state || !cookieNonce || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    res.redirect(`${env.CLIENT_URL}/accounts?error=oauth_failed`);
    return;
  }

  try {
    const decoded = jwt.verify(state, env.JWT_ACCESS_SECRET) as {
      nonce: string;
      userId: string;
      purpose: string;
    };

    if (decoded.purpose !== 'drive_connect' || decoded.nonce !== cookieNonce) {
      res.redirect(`${env.CLIENT_URL}/accounts?error=state_mismatch`);
      return;
    }

    const oauth2Client = createDriveOAuthClient();
    const { tokens } = await oauth2Client.getToken(code);
    oauth2Client.setCredentials(tokens);

    const oauth2 = createOAuth2Api({ version: 'v2', auth: oauth2Client });
    const { data: profile } = await oauth2.userinfo.get();

    if (!profile.id || !profile.email) {
      res.redirect(`${env.CLIENT_URL}/accounts?error=profile_incomplete`);
      return;
    }

    const existing = await GoogleAccount.findOne({
      userId: decoded.userId,
      googleUserId: profile.id,
    });

    const refreshTokenToStore = tokens.refresh_token
      ? encryptToken(tokens.refresh_token)
      : existing?.encryptedRefreshToken;

    if (!refreshTokenToStore) {
      res.redirect(`${env.CLIENT_URL}/accounts?error=missing_refresh_token`);
      return;
    }

    const grantedScopes = tokens.scope ? tokens.scope.split(' ') : DRIVE_CONNECT_SCOPES;

    const relinkedAccount = await GoogleAccount.findOneAndUpdate(
      { userId: decoded.userId, googleUserId: profile.id },
      {
        $set: {
          email: profile.email.toLowerCase(),
          displayName: profile.name || profile.email,
          avatarUrl: profile.picture || undefined,
          encryptedRefreshToken: refreshTokenToStore,
          ...(tokens.access_token
            ? { encryptedAccessToken: encryptToken(tokens.access_token) }
            : {}),
          ...(tokens.expiry_date ? { tokenExpiry: new Date(tokens.expiry_date) } : {}),
          scopes: grantedScopes,
          status: 'active',
        },
      },
      { upsert: true, new: true },
    );
    // Drop any memoized Drive client so re-authorized credentials take effect immediately
    if (relinkedAccount) invalidateDriveClient(relinkedAccount._id, decoded.userId);

    await recordAuditLog({
      userId: decoded.userId,
      action: 'GOOGLE_ACCOUNT_CONNECTED',
      metadata: { googleEmail: profile.email },
      req,
    });

    res.redirect(`${env.CLIENT_URL}/accounts?connected=1`);
  } catch (err) {
    console.error('[googleAccounts] OAuth callback error:', err);
    res.redirect(`${env.CLIENT_URL}/accounts?error=oauth_failed`);
  }
});

router.delete('/:id', requireAuth, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Connected Google account not found');
    }
    const account = await GoogleAccount.findOne({
      _id: req.params.id,
      userId: req.user!.id,
    });

    if (!account) {
      throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Connected Google account not found');
    }

    await cancelSyncForAccount(String(account._id));

    // Revoke refresh token with Google where supported
    try {
      const refreshToken = decryptToken(account.encryptedRefreshToken);
      await revokeGoogleToken(refreshToken);
    } catch {
      // Proceed with local credential removal even if decryption/revoke fails
    }

    // Cascade remove linked folders, auto-synced albums, indexed metadata, favorites, album items, & cached previews
    const accountFolders = await LinkedFolder.find({
      userId: req.user!.id,
      googleAccountId: account._id,
    })
      .select('_id')
      .lean();
    await deleteAutoSyncedAlbumsForFolders(
      req.user!.id,
      accountFolders.map((f) => f._id),
    );
    await LinkedFolder.deleteMany({ userId: req.user!.id, googleAccountId: account._id });
    if (mongoose.connection.models.MediaFile) {
      const MediaFile = mongoose.connection.models.MediaFile;
      const orphans = await MediaFile.find({
        userId: req.user!.id,
        googleAccountId: account._id,
      })
        .select('_id')
        .lean();

      if (orphans.length > 0) {
        const orphanIds = orphans.map((m) => m._id);
        await Promise.all([
          MediaFile.deleteMany({ _id: { $in: orphanIds } }),
          Favorite.deleteMany({ mediaId: { $in: orphanIds } }),
          AlbumItem.deleteMany({ mediaId: { $in: orphanIds } }),
          Album.updateMany(
            { coverMediaId: { $in: orphanIds } },
            { $unset: { coverMediaId: 1 } },
          ),
        ]);
        await Promise.all(
          orphanIds.flatMap((mid) => [
            fs.rm(path.resolve(env.THUMBNAIL_CACHE_DIR, req.user!.id, `${String(mid)}.webp`), {
              force: true,
            }).catch(() => undefined),
            fs.rm(
              path.resolve(env.THUMBNAIL_CACHE_DIR, req.user!.id, 'previews', `${String(mid)}.webp`),
              { force: true },
            ).catch(() => undefined),
            fs.rm(
              path.resolve(env.THUMBNAIL_CACHE_DIR, req.user!.id, 'videos', `${String(mid)}.mp4`),
              { force: true },
            ).catch(() => undefined),
          ]),
        );
      }
    }
    if (mongoose.connection.models.SyncJob) {
      await mongoose.connection.models.SyncJob.deleteMany({
        userId: req.user!.id,
        googleAccountId: account._id,
      });
    }

    await GoogleAccount.deleteOne({ _id: account._id, userId: req.user!.id });
    invalidateDriveClient(account._id, req.user!.id);

    await recordAuditLog({
      userId: req.user!.id,
      action: 'GOOGLE_ACCOUNT_DISCONNECTED',
      metadata: { googleEmail: account.email },
      req,
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
