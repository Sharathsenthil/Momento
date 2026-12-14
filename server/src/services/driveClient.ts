import { drive as createDrive, type drive_v3 } from '@googleapis/drive';
import { GoogleAccount, type IGoogleAccount } from '../models/GoogleAccount.js';
import { AppError } from '../middleware/security.js';
import { decryptToken, encryptToken } from '../utils/crypto.js';
import { createDriveOAuthClient } from './googleOAuth.js';

export async function withRetry<T>(fn: () => Promise<T>, maxRetries = 4): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err: unknown) {
      const e = err as { code?: number | string; response?: { status?: number } };
      const status = e?.response?.status ?? e?.code;
      const isRetryable =
        status === 429 ||
        status === 500 ||
        status === 502 ||
        status === 503 ||
        status === 'ECONNRESET' ||
        status === 'ETIMEDOUT' ||
        status === 'EAI_AGAIN';
      if (!isRetryable || attempt >= maxRetries) {
        throw err;
      }
      const backoffMs = Math.min(16_000, 500 * 2 ** attempt) + Math.floor(Math.random() * 250);
      attempt++;
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }
  }
}

function isPermanentOAuthError(err: unknown): boolean {
  const e = err as {
    message?: string;
    response?: { status?: number; data?: { error?: string } };
  };
  const oauthErr = e?.response?.data?.error?.toLowerCase();
  if (
    oauthErr === 'invalid_grant' ||
    oauthErr === 'invalid_client' ||
    oauthErr === 'unauthorized_client'
  ) {
    return true;
  }
  const msg = (e?.message || '').toLowerCase();
  return msg.includes('invalid_grant') || msg.includes('token has been expired or revoked');
}

export async function getDriveClientForAccount(
  account: IGoogleAccount,
): Promise<{ drive: drive_v3.Drive; oauth2Client: ReturnType<typeof createDriveOAuthClient> }> {
  if (account.status === 'revoked') {
    throw new AppError(403, 'ACCOUNT_REVOKED', 'Google account connection was revoked. Reauthorize to continue.');
  }

  let refreshToken: string;
  let accessToken: string | undefined;
  try {
    refreshToken = decryptToken(account.encryptedRefreshToken);
    accessToken = account.encryptedAccessToken
      ? decryptToken(account.encryptedAccessToken)
      : undefined;
  } catch {
    account.status = 'expired';
    await account.save().catch(() => undefined);
    throw new AppError(
      401,
      'GOOGLE_REAUTH_REQUIRED',
      `Stored credentials for ${account.email} could not be decrypted. Please reauthorize this Google account.`,
    );
  }

  const oauth2Client = createDriveOAuthClient();
  oauth2Client.setCredentials({
    refresh_token: refreshToken,
    access_token: accessToken,
    expiry_date: account.tokenExpiry?.getTime(),
  });

  oauth2Client.on('tokens', async (tokens) => {
    try {
      const update: Partial<IGoogleAccount> = { status: 'active' };
      if (tokens.access_token) {
        update.encryptedAccessToken = encryptToken(tokens.access_token);
      }
      if (tokens.refresh_token) {
        update.encryptedRefreshToken = encryptToken(tokens.refresh_token);
      }
      if (tokens.expiry_date) {
        update.tokenExpiry = new Date(tokens.expiry_date);
      }
      await GoogleAccount.updateOne({ _id: account._id }, { $set: update });
    } catch (err) {
      console.error('[driveClient] Failed to persist refreshed tokens:', err);
    }
  });

  // Proactively verify/refresh if expired or missing access token
  const needsRefresh =
    !accessToken || !account.tokenExpiry || account.tokenExpiry.getTime() < Date.now() + 60_000;

  if (needsRefresh) {
    try {
      const res = await withRetry(() => oauth2Client.getAccessToken(), 3);
      if (res.token) {
        const expiryDate = oauth2Client.credentials.expiry_date;
        const update: Partial<IGoogleAccount> = {
          encryptedAccessToken: encryptToken(res.token),
          status: 'active',
          tokenExpiry: new Date(expiryDate || Date.now() + 55 * 60_000),
        };
        await GoogleAccount.updateOne({ _id: account._id }, { $set: update });
      }
    } catch (err) {
      if (isPermanentOAuthError(err)) {
        await GoogleAccount.updateOne({ _id: account._id }, { $set: { status: 'expired' } }).catch(
          () => undefined,
        );
        throw new AppError(
          401,
          'GOOGLE_TOKEN_EXPIRED',
          `Google authorization expired for ${account.email}. Please reauthorize.`,
        );
      }
      throw new AppError(
        503,
        'GOOGLE_REFRESH_UNAVAILABLE',
        `Temporary error refreshing Google access for ${account.email}. Please retry.`,
      );
    }
  }

  const drive = createDrive({ version: 'v3', auth: oauth2Client });
  return { drive, oauth2Client };
}

type DriveClientBundle = Awaited<ReturnType<typeof getDriveClientForAccount>>;

const DRIVE_CLIENT_TTL_MS = 10 * 60_000;
const DRIVE_CLIENT_MAX = 25;
const driveClientCache = new Map<string, { expires: number; bundle: Promise<DriveClientBundle> }>();

/**
 * Returns a memoized Drive client for a linked account (null when the account does not exist).
 * Thumbnail cache misses used to run a GoogleAccount lookup, token decryption and OAuth client
 * construction per image; with thousands of cold thumbnails that dominated latency. The cached
 * OAuth client refreshes its own access token and persists it through the `tokens` handler.
 */
export async function getCachedDriveClient(
  accountId: unknown,
  userId: unknown,
): Promise<DriveClientBundle | null> {
  const key = `${String(userId)}:${String(accountId)}`;
  const hit = driveClientCache.get(key);
  if (hit && hit.expires > Date.now()) return hit.bundle;

  const account = await GoogleAccount.findOne({ _id: accountId, userId });
  if (!account) return null;

  const again = driveClientCache.get(key);
  if (again && again.expires > Date.now()) return again.bundle;

  const bundle = getDriveClientForAccount(account);
  if (driveClientCache.size >= DRIVE_CLIENT_MAX) driveClientCache.clear();
  driveClientCache.set(key, { expires: Date.now() + DRIVE_CLIENT_TTL_MS, bundle });
  bundle.catch(() => driveClientCache.delete(key));
  return bundle;
}

export function invalidateDriveClient(accountId: unknown, userId: unknown): void {
  driveClientCache.delete(`${String(userId)}:${String(accountId)}`);
}

export interface DriveFolderEntry {
  id: string;
  name: string;
  parentIds: string[];
  modifiedTime?: string;
}

export async function listDriveFolders(params: {
  account: IGoogleAccount;
  parentId?: string;
  pageToken?: string;
  search?: string;
}): Promise<{
  folders: DriveFolderEntry[];
  nextPageToken?: string;
  currentFolder?: { id: string; name: string; parents: string[] };
}> {
  const { drive } = await getDriveClientForAccount(params.account);
  const parentId = params.parentId || 'root';

  let currentFolder: { id: string; name: string; parents: string[] } | undefined;
  if (parentId !== 'root') {
    const meta = await withRetry(() =>
      drive.files.get({
        fileId: parentId,
        fields: 'id,name,parents',
        supportsAllDrives: true,
      }),
    );
    currentFolder = {
      id: meta.data.id || parentId,
      name: meta.data.name || 'Folder',
      parents: meta.data.parents || ['root'],
    };
  } else {
    currentFolder = { id: 'root', name: 'My Drive', parents: [] };
  }

  const queryParts = [
    "mimeType = 'application/vnd.google-apps.folder'",
    'trashed = false',
  ];

  if (params.search && params.search.trim()) {
    const escaped = params.search.trim().replace(/'/g, "\\'");
    queryParts.push(`name contains '${escaped}'`);
  } else {
    queryParts.push(`'${parentId.replace(/'/g, "\\'")}' in parents`);
  }

  const listRes = await withRetry(() =>
    drive.files.list({
      q: queryParts.join(' and '),
      pageSize: 100,
      pageToken: params.pageToken,
      orderBy: 'folder,name',
      fields: 'nextPageToken,files(id,name,parents,modifiedTime)',
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    }),
  );

  const folders: DriveFolderEntry[] = (listRes.data.files || []).map((f) => ({
    id: f.id || '',
    name: f.name || 'Untitled folder',
    parentIds: f.parents || [],
    modifiedTime: f.modifiedTime || undefined,
  }));

  return {
    folders,
    nextPageToken: listRes.data.nextPageToken || undefined,
    currentFolder,
  };
}
