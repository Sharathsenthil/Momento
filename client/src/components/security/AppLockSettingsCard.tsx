import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, KeyRound, Loader2, Lock, LockOpen, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { AUTO_LOCK_OPTIONS, useAppLock } from '@/context/LockContext';
import { useAuth } from '@/hooks/useAuth';
import { apiFetch, ApiError } from '@/lib/api';
import type { UserProfile } from '@/types';

type ActiveAction = 'none' | 'setup' | 'change' | 'recovery' | 'disable';

export function AppLockSettingsCard({ resetSuccessNotice }: { resetSuccessNotice?: boolean }) {
  const { user } = useAuth();
  const { unlock, lockNow } = useAppLock();
  const queryClient = useQueryClient();

  const isEnabled = Boolean(user?.appLock?.enabled);
  const hasPasskey = Boolean(user?.hasPasskey || user?.appLock?.hasRecoveryCode);
  const currentPinLength = user?.appLock?.pinLength === 6 ? 6 : 4;
  const currentTiming = user?.appLock?.autoLockSeconds ?? 60;

  const [action, setAction] = useState<ActiveAction>('none');
  const [pinLength, setPinLength] = useState<4 | 6>(currentPinLength);
  const [autoLockSeconds, setAutoLockSeconds] = useState<number>(currentTiming);
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(
    resetSuccessNotice
      ? 'PIN lock was reset after Google verification. Set a new PIN whenever you are ready.'
      : null,
  );
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  const resetForm = () => {
    setAction('none');
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    setErrorMsg(null);
  };

  const setupMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ user: UserProfile; recoveryCode: string }>('/api/security/pin/setup', {
        method: 'POST',
        body: JSON.stringify({
          pin: newPin,
          ...(isEnabled ? { currentPin } : {}),
          autoLockSeconds,
        }),
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      unlock();
      setRecoveryCode(res.recoveryCode);
      setCopiedKey(false);
      setStatusMsg(isEnabled ? 'Security PIN updated.' : 'Security PIN lock enabled.');
      resetForm();
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to save PIN');
    },
  });

  const timingMutation = useMutation({
    mutationFn: (nextSeconds: number) =>
      apiFetch<{ user: UserProfile }>('/api/security/pin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ autoLockSeconds: nextSeconds }),
      }),
    onSuccess: (_res, nextSeconds) => {
      setAutoLockSeconds(nextSeconds);
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      setStatusMsg('Auto-lock timing updated.');
      setErrorMsg(null);
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to update timing');
    },
  });

  const disableMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ user: UserProfile }>('/api/security/pin/disable', {
        method: 'POST',
        body: JSON.stringify({ currentPin }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      setRecoveryCode(null);
      setStatusMsg('Security PIN lock turned off.');
      resetForm();
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to disable lock');
    },
  });

  const regenerateKeyMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ user: UserProfile; recoveryCode: string }>('/api/security/passkey/generate', {
        method: 'POST',
        body: JSON.stringify(isEnabled ? { currentPin } : {}),
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      setRecoveryCode(res.recoveryCode);
      setCopiedKey(false);
      setStatusMsg('New personal passkey generated. Save it safely.');
      resetForm();
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to generate passkey');
    },
  });

  const handlePinFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (newPin.length !== pinLength || !/^\d+$/.test(newPin)) {
      setErrorMsg(`PIN must be exactly ${pinLength} digits.`);
      return;
    }
    if (newPin !== confirmPin) {
      setErrorMsg('PIN entries do not match.');
      return;
    }
    setupMutation.mutate();
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4 text-primary" />
            App Security Lock (Optional)
          </CardTitle>
          <Badge variant={isEnabled ? 'success' : 'secondary'}>
            {isEnabled ? `Active · ${currentPinLength}-digit PIN` : 'Off'}
          </Badge>
        </div>
        <CardDescription>
          Require a numeric PIN whenever you open Momento or return after inactivity—built for
          mobile privacy.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {statusMsg && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
            <Check className="h-4 w-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {errorMsg}
          </div>
        )}

        {recoveryCode && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
              <KeyRound className="h-4 w-4 shrink-0" />
              <span>Save Your Personal Passkey</span>
            </div>
            <p className="text-xs text-muted-foreground">
              If you ever forget your login password or app PIN, use this passkey (or ask Admin for
              recovery). It is shown only once.
            </p>
            <div className="flex items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2 font-mono text-sm font-semibold tracking-wider">
              <span>{recoveryCode}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={async () => {
                  await navigator.clipboard.writeText(recoveryCode);
                  setCopiedKey(true);
                }}
              >
                {copiedKey ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedKey ? 'Copied' : 'Copy'}
              </Button>
            </div>
          </div>
        )}

        {action === 'none' && !isEnabled && (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => {
                setStatusMsg(null);
                setErrorMsg(null);
                setPinLength(4);
                setAutoLockSeconds(60);
                setAction('setup');
              }}
            >
              <Lock className="h-4 w-4" />
              Enable PIN Lock
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={regenerateKeyMutation.isPending}
              onClick={() => {
                setStatusMsg(null);
                setErrorMsg(null);
                regenerateKeyMutation.mutate();
              }}
            >
              <KeyRound className="h-4 w-4" />
              {hasPasskey ? 'Regenerate Passkey' : 'Generate Passkey'}
            </Button>
          </div>
        )}

        {action === 'none' && isEnabled && (
          <div className="space-y-4">
            <div className="space-y-1.5 max-w-sm">
              <label className="text-xs font-medium text-muted-foreground">Auto-Lock Timing</label>
              <select
                className="h-9 w-full rounded-lg border bg-background px-3 text-sm"
                disabled={timingMutation.isPending}
                value={currentTiming}
                onChange={(e) => timingMutation.mutate(Number(e.target.value))}
              >
                {AUTO_LOCK_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={lockNow}>
                <Lock className="h-3.5 w-3.5" />
                Lock Now
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setStatusMsg(null);
                  setErrorMsg(null);
                  setPinLength(currentPinLength);
                  setAutoLockSeconds(currentTiming);
                  setAction('change');
                }}
              >
                Change PIN
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setStatusMsg(null);
                  setErrorMsg(null);
                  setAction('recovery');
                }}
              >
                <KeyRound className="h-3.5 w-3.5" />
                New Passkey
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-destructive hover:text-destructive"
                onClick={() => {
                  setStatusMsg(null);
                  setErrorMsg(null);
                  setAction('disable');
                }}
              >
                <LockOpen className="h-3.5 w-3.5" />
                Turn Off Lock
              </Button>
            </div>
          </div>
        )}

        {(action === 'setup' || action === 'change') && (
          <form onSubmit={handlePinFormSubmit} className="space-y-3 rounded-xl border bg-muted/20 p-4">
            <div className="text-sm font-medium">
              {action === 'change' ? 'Change Security PIN' : 'Set Up Security PIN'}
            </div>

            {action === 'change' && (
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Current PIN</label>
                <Input
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  value={currentPin}
                  onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="Enter current PIN"
                  required
                />
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">PIN Length</label>
                <div className="flex gap-2">
                  {([4, 6] as const).map((len) => (
                    <Button
                      key={len}
                      type="button"
                      size="sm"
                      variant={pinLength === len ? 'default' : 'outline'}
                      onClick={() => {
                        setPinLength(len);
                        setNewPin('');
                        setConfirmPin('');
                      }}
                    >
                      {len} Digits
                    </Button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Auto-Lock Timing</label>
                <select
                  className="h-9 w-full rounded-lg border bg-background px-2.5 text-sm"
                  value={autoLockSeconds}
                  onChange={(e) => setAutoLockSeconds(Number(e.target.value))}
                >
                  {AUTO_LOCK_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">New PIN</label>
                <Input
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={pinLength}
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, pinLength))}
                  placeholder={`${pinLength} digits`}
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Confirm PIN</label>
                <Input
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={pinLength}
                  value={confirmPin}
                  onChange={(e) =>
                    setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, pinLength))
                  }
                  placeholder={`Re-enter ${pinLength} digits`}
                  required
                />
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <Button type="submit" size="sm" disabled={setupMutation.isPending}>
                {setupMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Save PIN
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={resetForm}>
                Cancel
              </Button>
            </div>
          </form>
        )}

        {(action === 'disable' || action === 'recovery') && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setErrorMsg(null);
              if (action === 'disable') {
                disableMutation.mutate();
              } else {
                regenerateKeyMutation.mutate();
              }
            }}
            className="space-y-3 rounded-xl border bg-muted/20 p-4 max-w-sm"
          >
            <div className="text-sm font-medium">
              {action === 'disable'
                ? 'Confirm Current PIN to Turn Off Lock'
                : 'Confirm Current PIN for New Passkey'}
            </div>
            <Input
              type="password"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={6}
              value={currentPin}
              onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ''))}
              placeholder="Enter current PIN"
              required
            />
            <div className="flex gap-2">
              <Button
                type="submit"
                size="sm"
                variant={action === 'disable' ? 'destructive' : 'default'}
                disabled={disableMutation.isPending || regenerateKeyMutation.isPending}
              >
                {(disableMutation.isPending || regenerateKeyMutation.isPending) && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                {action === 'disable' ? 'Turn Off Lock' : 'Generate Key'}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={resetForm}>
                Cancel
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
