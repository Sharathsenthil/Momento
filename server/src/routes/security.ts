import crypto from 'crypto';
import { Router, type Request } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { AppError, authRateLimiter } from '../middleware/security.js';
import { User, type IUser } from '../models/User.js';
import { recordAuditLog } from '../utils/audit.js';

const router = Router();

const ALLOWED_LOCK_SECONDS = [0, 30, 60, 300, 900] as const;
const MAX_FAILED_PIN_ATTEMPTS = 5;
const PIN_LOCKOUT_MS = 30 * 1000;
const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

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

const regenerateRecoverySchema = z.object({
  currentPin: pinSchema,
});

const recoverPinSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('recovery_code'),
    recoveryCode: z.string().trim().min(6, 'Recovery key is required').max(32),
    newPin: pinSchema.optional(),
  }),
  z.object({
    mode: z.literal('password'),
    password: z.string().min(1, 'Account password is required').max(128),
    newPin: pinSchema.optional(),
  }),
]);

function generateFormattedRecoveryCode(): { displayCode: string; normalizedCode: string } {
  const bytes = crypto.randomBytes(8);
  let chars = '';
  for (let i = 0; i < 8; i += 1) {
    chars += RECOVERY_ALPHABET[bytes[i] % RECOVERY_ALPHABET.length];
  }
  const part1 = chars.slice(0, 4);
  const part2 = chars.slice(4, 8);
  return {
    displayCode: `MNT-${part1}-${part2}`,
    normalizedCode: `MNT${part1}${part2}`,
  };
}

function normalizeRecoveryInput(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (cleaned.length === 8 && !cleaned.startsWith('MNT')) {
    return `MNT${cleaned}`;
  }
  return cleaned;
}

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

  const matches = await bcrypt.compare(pin, user.appLock.pinHash);
  if (!matches) {
    const nextAttempts = (user.appLock.failedAttempts || 0) + 1;
    if (nextAttempts >= MAX_FAILED_PIN_ATTEMPTS) {
      user.appLock.failedAttempts = 0;
      user.appLock.lockedUntil = new Date(Date.now() + PIN_LOCKOUT_MS);
      await user.save();
      await recordAuditLog({ userId: String(user._id), action: 'APP_LOCK_LOCKOUT', req });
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

  if (user.appLock.failedAttempts > 0 || user.appLock.lockedUntil) {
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

    const pinHash = await bcrypt.hash(data.pin, 12);
    const { displayCode, normalizedCode } = generateFormattedRecoveryCode();
    const recoveryCodeHash = await bcrypt.hash(normalizedCode, 10);

    user.appLock = {
      enabled: true,
      pinHash,
      pinLength: data.pin.length === 6 ? 6 : 4,
      autoLockSeconds:
        data.autoLockSeconds !== undefined
          ? data.autoLockSeconds
          : (user.appLock?.autoLockSeconds ?? 60),
      recoveryCodeHash,
      failedAttempts: 0,
      lockedUntil: undefined,
    };

    await user.save();
    await recordAuditLog({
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
    const user = await User.findById(req.user!.id);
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
    user.appLock.recoveryCodeHash = undefined;
    user.appLock.failedAttempts = 0;
    user.appLock.lockedUntil = undefined;
    await user.save();

    await recordAuditLog({ userId: String(user._id), action: 'APP_LOCK_DISABLED', req });
    res.json({ user: user.toSafeProfile() });
  } catch (err) {
    next(err);
  }
});

router.post('/pin/recovery-code', async (req, res, next) => {
  try {
    const data = regenerateRecoverySchema.parse(req.body);
    const user = await User.findById(req.user!.id);
    if (!user) {
      throw new AppError(404, 'NOT_FOUND', 'User not found');
    }

    await verifyUserPinOrThrow(user, data.currentPin, req);

    const { displayCode, normalizedCode } = generateFormattedRecoveryCode();
    user.appLock.recoveryCodeHash = await bcrypt.hash(normalizedCode, 10);
    await user.save();

    await recordAuditLog({ userId: String(user._id), action: 'APP_LOCK_RECOVERY_REGENERATED', req });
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

    if (data.mode === 'recovery_code') {
      if (!user.appLock?.recoveryCodeHash) {
        throw new AppError(400, 'NO_RECOVERY_CODE', 'No recovery key is configured for this account');
      }
      const normalized = normalizeRecoveryInput(data.recoveryCode);
      const matches = await bcrypt.compare(normalized, user.appLock.recoveryCodeHash);
      if (!matches) {
        throw new AppError(403, 'INVALID_RECOVERY_CODE', 'Recovery key is incorrect');
      }
    } else {
      if (!user.passwordHash) {
        throw new AppError(
          400,
          'NO_LOCAL_PASSWORD',
          'This account uses Google Sign-In. Verify with Google to reset your PIN.',
        );
      }
      const matches = await bcrypt.compare(data.password, user.passwordHash);
      if (!matches) {
        throw new AppError(403, 'INVALID_PASSWORD', 'Account password is incorrect');
      }
    }

    let nextRecoveryCode: string | undefined;
    if (data.newPin) {
      const { displayCode, normalizedCode } = generateFormattedRecoveryCode();
      user.appLock.enabled = true;
      user.appLock.pinHash = await bcrypt.hash(data.newPin, 12);
      user.appLock.pinLength = data.newPin.length === 6 ? 6 : 4;
      user.appLock.recoveryCodeHash = await bcrypt.hash(normalizedCode, 10);
      nextRecoveryCode = displayCode;
    } else {
      user.appLock.enabled = false;
      user.appLock.pinHash = undefined;
      user.appLock.recoveryCodeHash = undefined;
    }

    user.appLock.failedAttempts = 0;
    user.appLock.lockedUntil = undefined;
    await user.save();

    await recordAuditLog({
      userId: String(user._id),
      action:
        data.mode === 'recovery_code'
          ? 'APP_LOCK_RECOVERED_BY_KEY'
          : 'APP_LOCK_RECOVERED_BY_PASSWORD',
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
