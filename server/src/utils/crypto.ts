import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;

function getKeyBuffer(): Buffer {
  return Buffer.from(env.TOKEN_ENCRYPTION_KEY, 'hex');
}

export function encryptToken(plaintext: string): string {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, getKeyBuffer(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptToken(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted token payload');
  }
  const [ivB64, authTagB64, ciphertextB64] = parts;
  const iv = Buffer.from(ivB64, 'base64');
  const authTag = Buffer.from(authTagB64, 'base64');
  const ciphertext = Buffer.from(ciphertextB64, 'base64');

  const decipher = crypto.createDecipheriv(ALGORITHM, getKeyBuffer(), iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateRandomToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('hex');
}

const PASSKEY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateFormattedPasskey(): { displayCode: string; normalizedCode: string } {
  const bytes = crypto.randomBytes(8);
  let chars = '';
  for (let i = 0; i < 8; i += 1) {
    chars += PASSKEY_ALPHABET[bytes[i] % PASSKEY_ALPHABET.length];
  }
  const part1 = chars.slice(0, 4);
  const part2 = chars.slice(4, 8);
  return {
    displayCode: `MNT-${part1}-${part2}`,
    normalizedCode: `MNT${part1}${part2}`,
  };
}

export function normalizePasskeyInput(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (cleaned.length === 8 && !cleaned.startsWith('MNT')) {
    return `MNT${cleaned}`;
  }
  return cleaned;
}

export function verifyAdminRecoveryPassword(candidate: string): boolean {
  const configured = env.ADMIN_RECOVERY_PASSWORD.trim();
  if (!configured) {
    return false;
  }
  const expectedHash = crypto.createHash('sha256').update(configured).digest();
  const candidateHash = crypto.createHash('sha256').update(candidate.trim()).digest();
  return crypto.timingSafeEqual(expectedHash, candidateHash);
}

const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 };

export async function hashSecret(secret: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(secret, salt, 64, SCRYPT_OPTIONS, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `scrypt:${salt}:${derived.toString('hex')}`;
}

export async function verifySecret(
  secret: string,
  storedHash: string,
): Promise<{ matches: boolean; needsRehash: boolean }> {
  if (storedHash.startsWith('scrypt:')) {
    const parts = storedHash.split(':');
    if (parts.length !== 3) return { matches: false, needsRehash: false };
    const [, salt, hexKey] = parts;
    const expected = Buffer.from(hexKey, 'hex');
    const actual = await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(secret, salt, expected.length, SCRYPT_OPTIONS, (err, key) => {
        if (err) reject(err);
        else resolve(key);
      });
    });
    const matches =
      actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
    return { matches, needsRehash: false };
  }

  // Transparent fallback for existing bcrypt hashes -> upgrade to fast native scrypt on login/verify
  const matches = await bcrypt.compare(secret, storedHash);
  return { matches, needsRehash: matches };
}
