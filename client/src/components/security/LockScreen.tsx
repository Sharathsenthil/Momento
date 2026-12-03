import React, { useCallback, useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Delete, KeyRound, Loader2, Lock, LogOut, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAppLock } from '@/context/LockContext';
import { useAuth } from '@/hooks/useAuth';
import { useTheme } from '@/context/ThemeContext';
import { apiFetch, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { UserProfile } from '@/types';

const KEYPAD_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
] as const;

export function LockScreen() {
  const { user, logoutMutation } = useAuth();
  const { unlock } = useAppLock();
  const { resolvedTheme } = useTheme();
  const queryClient = useQueryClient();

  const pinLength = user?.appLock?.pinLength === 6 ? 6 : 4;
  const hasPassword = Boolean(user?.authProviders?.includes('local'));
  const hasGoogle = Boolean(user?.authProviders?.includes('google'));

  const [digits, setDigits] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(() => {
    const errParam = new URLSearchParams(window.location.search).get('pinResetError');
    if (errParam === 'account_mismatch') {
      return 'Google account did not match this Momento user. Try your Google account or Recovery Key.';
    }
    return null;
  });
  const [shake, setShake] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  const [forgotOpen, setForgotOpen] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState<'recovery_code' | 'password'>(
    user?.appLock?.hasRecoveryCode ? 'recovery_code' : hasPassword ? 'password' : 'recovery_code',
  );
  const [recoveryCode, setRecoveryCode] = useState('');
  const [accountPassword, setAccountPassword] = useState('');
  const [newPinAfterRecovery, setNewPinAfterRecovery] = useState('');
  const [newRecoveryBanner, setNewRecoveryBanner] = useState<string | null>(null);
  const [copiedRecovery, setCopiedRecovery] = useState(false);

  // Sync cooldown if server already reported a lockout timestamp
  useEffect(() => {
    if (!user?.appLock?.lockedUntil) return;
    const diff = Math.ceil((new Date(user.appLock.lockedUntil).getTime() - Date.now()) / 1000);
    if (diff > 0) {
      setCooldownSeconds(diff);
    }
  }, [user?.appLock?.lockedUntil]);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  const verifyMutation = useMutation({
    mutationFn: (pin: string) =>
      apiFetch<{ verified: boolean }>('/api/security/pin/verify', {
        method: 'POST',
        body: JSON.stringify({ pin }),
      }),
    onSuccess: () => {
      setDigits('');
      setErrorMsg(null);
      unlock();
    },
    onError: (err) => {
      setDigits('');
      setShake(true);
      window.setTimeout(() => setShake(false), 450);

      if (err instanceof ApiError) {
        setErrorMsg(err.message);
        const details = err.details as { retryAfterSeconds?: number } | undefined;
        if (details?.retryAfterSeconds) {
          setCooldownSeconds(details.retryAfterSeconds);
        }
      } else {
        setErrorMsg('Unable to verify PIN right now');
      }
    },
  });

  const recoverMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ user: UserProfile; recoveryCode?: string }>('/api/security/pin/recover', {
        method: 'POST',
        body: JSON.stringify(
          recoveryMode === 'recovery_code'
            ? {
                mode: 'recovery_code',
                recoveryCode: recoveryCode.trim(),
                ...(newPinAfterRecovery ? { newPin: newPinAfterRecovery } : {}),
              }
            : {
                mode: 'password',
                password: accountPassword,
                ...(newPinAfterRecovery ? { newPin: newPinAfterRecovery } : {}),
              },
        ),
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      setErrorMsg(null);
      if (res.recoveryCode) {
        setNewRecoveryBanner(res.recoveryCode);
      } else {
        unlock();
      }
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : 'Recovery failed');
    },
  });

  const handleDigit = useCallback(
    (d: string) => {
      if (verifyMutation.isPending || cooldownSeconds > 0 || forgotOpen) return;
      setErrorMsg(null);
      setDigits((prev) => {
        if (prev.length >= pinLength) return prev;
        const next = prev + d;
        if (next.length === pinLength) {
          verifyMutation.mutate(next);
        }
        return next;
      });
    },
    [verifyMutation, cooldownSeconds, forgotOpen, pinLength],
  );

  const handleBackspace = useCallback(() => {
    if (verifyMutation.isPending || forgotOpen) return;
    setDigits((prev) => prev.slice(0, -1));
  }, [verifyMutation.isPending, forgotOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (forgotOpen) return;
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Escape') {
        setDigits('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [forgotOpen, handleDigit, handleBackspace]);

  const handleRecoverSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (newPinAfterRecovery && !/^(?:\d{4}|\d{6})$/.test(newPinAfterRecovery)) {
      setErrorMsg('New PIN must be 4 or 6 digits');
      return;
    }
    setErrorMsg(null);
    recoverMutation.mutate();
  };

  if (newRecoveryBanner) {
    return (
      <div
        style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
        className="fixed inset-0 z-50 flex items-center justify-center bg-background p-4 overflow-y-auto"
      >
        <Card className="w-full max-w-md shadow-2xl">
          <CardHeader className="text-center space-y-2">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-500">
              <KeyRound className="h-6 w-6" />
            </div>
            <CardTitle>PIN Updated — Save New Recovery Key</CardTitle>
            <CardDescription>
              Keep this key somewhere safe. If you ever forget your PIN, you can unlock Momento with
              it.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/40 px-4 py-3 font-mono text-base font-semibold tracking-wider">
              <span>{newRecoveryBanner}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={async () => {
                  await navigator.clipboard.writeText(newRecoveryBanner);
                  setCopiedRecovery(true);
                }}
              >
                {copiedRecovery ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copiedRecovery ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <Button className="w-full" onClick={unlock}>
              Continue to Momento
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-background px-4 py-6 overflow-y-auto select-none"
    >
      <div className="w-full max-w-sm flex flex-col items-center space-y-6">
        <div className="flex flex-col items-center text-center space-y-2">
          <img
            src={resolvedTheme === 'dark' ? '/logo-dark.png' : '/logo-light.png'}
            alt="Momento"
            className="h-14 w-14 rounded-2xl object-cover shadow-md border border-border/50"
          />
          <div className="flex items-center gap-1.5 text-sm font-semibold tracking-tight mt-1">
            <Lock className="h-4 w-4 text-primary" />
            <span>Momento Locked</span>
          </div>
          {user?.email && <div className="text-xs text-muted-foreground">{user.email}</div>}
        </div>

        {!forgotOpen ? (
          <>
            <div className="space-y-3 text-center">
              <div className="text-xs text-muted-foreground">
                {cooldownSeconds > 0
                  ? `Locked out. Try again in ${cooldownSeconds}s`
                  : `Enter your ${pinLength}-digit PIN`}
              </div>

              <div
                className={cn(
                  'flex items-center justify-center gap-3.5 py-2 transition-transform',
                  shake && 'animate-pulse',
                )}
              >
                {Array.from({ length: pinLength }, (_, idx) => {
                  const filled = idx < digits.length;
                  return (
                    <div
                      key={idx}
                      className={cn(
                        'h-3.5 w-3.5 rounded-full border-2 transition-all duration-150',
                        filled
                          ? 'border-primary bg-primary scale-110'
                          : 'border-muted-foreground/40 bg-transparent',
                        errorMsg && !filled && 'border-destructive/60',
                      )}
                    />
                  );
                })}
              </div>

              {verifyMutation.isPending && (
                <div className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Verifying...
                </div>
              )}

              {errorMsg && (
                <div className="text-xs font-medium text-destructive px-3">{errorMsg}</div>
              )}
            </div>

            {/* Mobile-first numeric keypad */}
            <div className="grid grid-cols-3 gap-4 pt-1">
              {KEYPAD_ROWS.flat().map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={verifyMutation.isPending || cooldownSeconds > 0}
                  onClick={() => handleDigit(n)}
                  className="h-16 w-16 sm:h-[68px] sm:w-[68px] rounded-full border bg-card hover:bg-accent active:scale-95 active:bg-primary/15 text-2xl font-medium transition-all flex items-center justify-center shadow-xs disabled:opacity-40"
                >
                  {n}
                </button>
              ))}

              <button
                type="button"
                onClick={() => {
                  setDigits('');
                  setErrorMsg(null);
                }}
                disabled={!digits || verifyMutation.isPending}
                className="h-16 w-16 sm:h-[68px] sm:w-[68px] rounded-full text-xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-30 flex items-center justify-center"
              >
                Clear
              </button>

              <button
                type="button"
                disabled={verifyMutation.isPending || cooldownSeconds > 0}
                onClick={() => handleDigit('0')}
                className="h-16 w-16 sm:h-[68px] sm:w-[68px] rounded-full border bg-card hover:bg-accent active:scale-95 active:bg-primary/15 text-2xl font-medium transition-all flex items-center justify-center shadow-xs disabled:opacity-40"
              >
                0
              </button>

              <button
                type="button"
                aria-label="Delete digit"
                disabled={!digits || verifyMutation.isPending}
                onClick={handleBackspace}
                className="h-16 w-16 sm:h-[68px] sm:w-[68px] rounded-full text-muted-foreground hover:text-foreground active:scale-95 disabled:opacity-30 flex items-center justify-center"
              >
                <Delete className="h-6 w-6" />
              </button>
            </div>

            <div className="flex items-center justify-center gap-5 pt-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setForgotOpen(true);
                }}
                className="font-medium text-primary hover:underline"
              >
                Forgot PIN?
              </button>
              <span className="text-muted-foreground/40">·</span>
              <button
                type="button"
                onClick={() => logoutMutation.mutate()}
                className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          </>
        ) : (
          <Card className="w-full">
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-primary" />
                Reset PIN Lock
              </CardTitle>
              <CardDescription className="text-xs">
                Verify your identity to unlock Momento and reset your PIN.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {hasGoogle && (
                <div className="space-y-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    onClick={() => {
                      window.location.href = '/api/auth/google?purpose=reset_pin';
                    }}
                  >
                    Verify with Google Account
                  </Button>
                  <div className="relative flex items-center justify-center text-[11px] text-muted-foreground">
                    <span className="bg-card px-2">or reset manually</span>
                  </div>
                </div>
              )}

              {hasPassword && (
                <div className="inline-flex w-full rounded-xl border bg-muted/40 p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setRecoveryMode('recovery_code');
                      setErrorMsg(null);
                    }}
                    className={cn(
                      'flex-1 rounded-lg py-1.5 font-medium transition-colors',
                      recoveryMode === 'recovery_code'
                        ? 'bg-background shadow-xs text-foreground'
                        : 'text-muted-foreground',
                    )}
                  >
                    Recovery Key
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRecoveryMode('password');
                      setErrorMsg(null);
                    }}
                    className={cn(
                      'flex-1 rounded-lg py-1.5 font-medium transition-colors',
                      recoveryMode === 'password'
                        ? 'bg-background shadow-xs text-foreground'
                        : 'text-muted-foreground',
                    )}
                  >
                    Password
                  </button>
                </div>
              )}

              <form onSubmit={handleRecoverSubmit} className="space-y-3 text-xs">
                {recoveryMode === 'recovery_code' ? (
                  <div className="space-y-1">
                    <label className="font-medium text-muted-foreground">Recovery Key</label>
                    <Input
                      value={recoveryCode}
                      onChange={(e) => setRecoveryCode(e.target.value)}
                      placeholder="MNT-XXXX-XXXX"
                      className="font-mono uppercase"
                      required
                    />
                  </div>
                ) : (
                  <div className="space-y-1">
                    <label className="font-medium text-muted-foreground">Account Password</label>
                    <Input
                      type="password"
                      value={accountPassword}
                      onChange={(e) => setAccountPassword(e.target.value)}
                      placeholder="Enter your Momento password"
                      required
                    />
                  </div>
                )}

                <div className="space-y-1">
                  <label className="font-medium text-muted-foreground">
                    New PIN (optional — leave blank to remove lock)
                  </label>
                  <Input
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={6}
                    value={newPinAfterRecovery}
                    onChange={(e) => setNewPinAfterRecovery(e.target.value.replace(/\D/g, ''))}
                    placeholder="4 or 6 digits"
                  />
                </div>

                {errorMsg && <div className="text-xs font-medium text-destructive">{errorMsg}</div>}

                <div className="flex gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    className="flex-1"
                    onClick={() => {
                      setForgotOpen(false);
                      setErrorMsg(null);
                    }}
                  >
                    Back
                  </Button>
                  <Button type="submit" className="flex-1" disabled={recoverMutation.isPending}>
                    {recoverMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Unlock
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
