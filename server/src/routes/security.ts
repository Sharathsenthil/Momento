import { Router, type Request } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { AppError, authRateLimiter } from '../middleware/security.js';
import { User, type IUser } from '../models/User.js';
import { recordAuditLog } from '../utils/audit.js';
import {
  generateFormattedPasskey,
  hashSecret,
  normalizePasskeyInput,
  verifyAdminRecoveryPassword,
  verifySecret,
} from '../utils/crypto.js';

const router = Router();

const ALLOWED_LOCK_SECONDS = [0, 30, 60, 300, 900] as const;
const MAX_FAILED_PIN_ATTEMPTS = 5;
const PIN_LOCKOUT_MS = 30 * 1000;

const pinSchema = z.string().regex(/^(?:\d{4}|\d{6})$/, 'PIN must be 4 or 6 digits');

const setupPinSchema = z.object({
  pin: pinSchema,
  currentPin: pinSchema.optional(),
  autoLockSeconds: z
    .number()
    .int()
    .refine((v) => (ALLOWED_LOCK_SECONDS as readonly number[]).includes(v), 'Invalid auto-lock timing')
    .optional(),
});

const updateSettingsSchema = z.object({
  autoLockSeconds: z
    .number()
    .int()
    .refine((v) => (ALLOWED_LOCK_SECONDS as readonly number[]).includes(v), 'Invalid auto-lock timing'),
});

const verifyPinSchema = z.object({
  pin: pinSchema,
});

const disablePinSchema = z.object({
  currentPin: pinSchema,
});

const passkeyGenerateSchema = z.object({
  currentPin: pinSchema.optional(),
});

const recoverPinSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('passkey'),
    passkey: z.string().trim().min(6, 'Passkey is required').max(32),
    newPin: pinSchema.optional(),
  }),
  z.object({
    mode: z.literal('admin_recovery'),
    adminPassword: z.string().min(1, 'Admin recovery password is required').max(128),
    newPin: pinSchema.optional(),
  }),
]);

async function verifyUserPinOrThrow(user: IUser, pin: string, req: Request): Promise<void> {
  if (!user.appLock?.enabled || !user.appLock.pinHash) {
    throw new AppError(400, 'PIN_NOT_ENABLED', 'App lock is not enabled for this account');
  }

  const now = new Date();
  if (user.appLock.lockedUntil && user.appLock.lockedUntil > now) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((user.appLock.lockedUntil.getTime() - now.getTime()) / 1000),
    );
    throw new AppError(
      429,
      'PIN_LOCKED_OUT',
      `Too many incorrect PIN attempts. Try again in ${retryAfterSeconds}s.`,
      { retryAfterSeconds },
    );
  }

  const { matches, needsRehash } = await verifySecret(pin, user.appLock.pinHash);
  if (!matches) {
    const nextAttempts = (user.appLock.failedAttempts || 0) + 1;
    if (nextAttempts >= MAX_FAILED_PIN_ATTEMPTS) {
      user.appLock.failedAttempts = 0;
      user.appLock.lockedUntil = new Date(Date.now() + PIN_LOCKOUT_MS);
      await user.save();
      void recordAuditLog({ userId: String(user._id), action: 'APP_LOCK_LOCKOUT', req });
      throw new AppError(
        429,
        'PIN_LOCKED_OUT',
        'Too many incorrect PIN attempts. Try again in 30s.',
        { retryAfterSeconds: Math.ceil(PIN_LOCKOUT_MS / 1000) },
      );
    }

    user.appLock.failedAttempts = nextAttempts;
    await user.save();
    const remainingAttempts = MAX_FAILED_PIN_ATTEMPTS - nextAttempts;
    throw new AppError(
      403,
      'INVALID_PIN',
      `Incorrect PIN. ${remainingAttempts} attempt${remainingAttempts === 1 ? '' : 's'} remaining.`,
      { remainingAttempts },
    );
  }

  if (needsRehash || user.appLock.failedAttempts > 0 || user.appLock.lockedUntil) {
    if (needsRehash) {
      user.appLock.pinHash = await hashSecret(pin);
    }
    user.appLock.failedAttempts = 0;
    user.appLock.lockedUntil = undefined;
    await user.save();
  }
}

router.use(requireAuth);

router.post('/pin/setup', async (req, res, next) => {
  try {
    const data = setupPinSchema.parse(req.body);
    const user = await User.findById(req.user!.id);
    if (!user) {
      throw new AppError(404, 'NOT_FOUND', 'User not found');
    }

    const wasEnabled = Boolean(user.appLock?.enabled);
    if (wasEnabled) {
      if (!data.currentPin) {
        throw new AppError(400, 'CURRENT_PIN_REQUIRED', 'Enter your current PIN to change it');
      }
      await verifyUserPinOrThrow(user, data.currentPin, req);
    }

    const { displayCode, normalizedCode } = generateFormattedPasskey();
    const [pinHash, passkeyHash] = await Promise.all([
      hashSecret(data.pin),
      hashSecret(normalizedCode),
    ]);

    user.passkeyHash = passkeyHash;
    user.appLock = {
      enabled: true,
      pinHash,
      pinLength: data.pin.length === 6 ? 6 : 4,
      autoLockSeconds:
        data.autoLockSeconds !== undefined
          ? data.autoLockSeconds
          : (user.appLock?.autoLockSeconds ?? 60),
      recoveryCodeHash: passkeyHash,
      failedAttempts: 0,
      lockedUntil: undefined,
    };

    await user.save();
    void recordAuditLog({
      userId: String(user._id),
      action: wasEnabled ? 'APP_LOCK_PIN_CHANGED' : 'APP_LOCK_ENABLED',
      req,
    });

    res.json({
      user: user.toSafeProfile(),
      recoveryCode: displayCode,
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/pin/settings', async (req, res, next) => {
  try {
    const data = updateSettingsSchema.parse(req.body);
    const user = await User.findById(req.user!.id);
    if (!user) {
      throw new AppError(404, 'NOT_FOUND', 'User not found');
    }

    if (!user.appLock) {
      user.appLock = {
        enabled: false,
        pinLength: 4,
        autoLockSeconds: data.autoLockSeconds,
        failedAttempts: 0,
      };
    } else {
      user.appLock.autoLockSeconds = data.autoLockSeconds;
    }

    await user.save();
    await recordAuditLog({ userId: String(user._id), action: 'APP_LOCK_TIMING_UPDATED', req });

    res.json({ user: user.toSafeProfile() });
  } catch (err) {
    next(err);
  }
});

router.post('/pin/verify', authRateLimiter, async (req, res, next) => {
  try {
    const data = verifyPinSchema.parse(req.body);
    const user = await User.findById(req.user!.id).select('appLock');
    if (!user) {
      throw new AppError(404, 'NOT_FOUND', 'User not found');
    }

    await verifyUserPinOrThrow(user, data.pin, req);
    res.json({ verified: true });
  } catch (err) {
    next(err);
  }
});

router.post('/pin/disable', async (req, res, next) => {
  try {
    const data = disablePinSchema.parse(req.body);
    const user = await User.findById(req.user!.id);
    if (!user) {
      throw new AppError(404, 'NOT_FOUND', 'User not found');
    }

    await verifyUserPinOrThrow(user, data.currentPin, req);

    user.appLock.enabled = false;
    user.appLock.pinHash = undefined;
    user.appLock.failedAttempts = 0;
    user.appLock.lockedUntil = undefined;
    await user.save();

    await recordAuditLog({ userId: String(user._id), action: 'APP_LOCK_DISABLED', req });
    res.json({ user: user.toSafeProfile() });
  } catch (err) {
    next(err);
  }
});

router.post('/passkey/generate', async (req, res, next) => {
  try {
    const data = passkeyGenerateSchema.parse(req.body ?? {});
    const user = await User.findById(req.user!.id);
    if (!user) {
      throw new AppError(404, 'NOT_FOUND', 'User not found');
    }

    if (user.appLock?.enabled) {
      if (!data.currentPin) {
        throw new AppError(
          400,
          'CURRENT_PIN_REQUIRED',
          'Enter your current PIN to regenerate your passkey',
        );
      }
      await verifyUserPinOrThrow(user, data.currentPin, req);
    }

    const { displayCode, normalizedCode } = generateFormattedPasskey();
    const hash = await hashSecret(normalizedCode);
    user.passkeyHash = hash;
    if (user.appLock) {
      user.appLock.recoveryCodeHash = hash;
    }
    await user.save();

    void recordAuditLog({ userId: String(user._id), action: 'PASSKEY_GENERATED', req });
    res.json({
      user: user.toSafeProfile(),
      recoveryCode: displayCode,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/pin/recover', authRateLimiter, async (req, res, next) => {
  try {
    const data = recoverPinSchema.parse(req.body);
    const user = await User.findById(req.user!.id);
    if (!user) {
      throw new AppError(404, 'NOT_FOUND', 'User not found');
    }

    if (data.mode === 'passkey') {
      const hash = user.passkeyHash || user.appLock?.recoveryCodeHash;
      if (!hash) {
        throw new AppError(
          403,
          'NO_PASSKEY',
          'No passkey is configured for this account. Ask admin for recovery.',
        );
      }
      const normalized = normalizePasskeyInput(data.passkey);
      const { matches } = await verifySecret(normalized, hash);
      if (!matches) {
        throw new AppError(403, 'INVALID_PASSKEY', 'Passkey is incorrect');
      }
    } else {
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

    let nextRecoveryCode: string | undefined;
    if (data.newPin) {
      const { displayCode, normalizedCode } = generateFormattedPasskey();
      const [nextPasskeyHash, nextPinHash] = await Promise.all([
        hashSecret(normalizedCode),
        hashSecret(data.newPin),
      ]);
      user.passkeyHash = nextPasskeyHash;
      user.appLock.enabled = true;
      user.appLock.pinHash = nextPinHash;
      user.appLock.pinLength = data.newPin.length === 6 ? 6 : 4;
      user.appLock.recoveryCodeHash = nextPasskeyHash;
      nextRecoveryCode = displayCode;
    } else {
      user.appLock.enabled = false;
      user.appLock.pinHash = undefined;
    }

    user.appLock.failedAttempts = 0;
    user.appLock.lockedUntil = undefined;
    await user.save();

    void recordAuditLog({
      userId: String(user._id),
      action:
        data.mode === 'passkey' ? 'APP_LOCK_RECOVERED_BY_PASSKEY' : 'APP_LOCK_RECOVERED_BY_ADMIN',
      req,
    });

    res.json({
      user: user.toSafeProfile(),
      ...(nextRecoveryCode ? { recoveryCode: nextRecoveryCode } : {}),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
