import { OAuth2Client } from 'google-auth-library';
import { env } from '../config/env.js';

export const DRIVE_CONNECT_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/drive.readonly',
];

export function createDriveOAuthClient() {
  return new OAuth2Client(
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    env.GOOGLE_DRIVE_REDIRECT_URI,
  );
}

export async function revokeGoogleToken(token: string): Promise<void> {
  try {
    const client = createDriveOAuthClient();
    await client.revokeToken(token);
  } catch (err) {
    // Non-fatal: token may already be expired or revoked in Google Account settings
    console.warn('[oauth] Token revocation warning:', (err as Error).message);
  }
}
