import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { KeyRound, Loader2, Lock, Mail, ShieldCheck, User } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useTheme } from '@/context/ThemeContext';
import { apiFetch, ApiError } from '@/lib/api';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/lib/utils';

type AuthMode = 'login' | 'register' | 'forgot';

export function AuthPage({ initialMode = 'login' }: { initialMode?: AuthMode }) {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { resolvedTheme } = useTheme();
  const { loginMutation, registerMutation } = useAuth();

  const urlError = searchParams.get('error');

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [recoveryMethod, setRecoveryMethod] = useState<'passkey' | 'admin_recovery'>('passkey');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passkey, setPasskey] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(
    urlError === 'google_not_configured'
      ? 'Google Sign-In is not configured on the server yet. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.'
      : urlError
        ? 'Google authentication did not complete. Please try again.'
        : null,
  );
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFeedback(null);

    try {
      if (mode === 'login') {
        await loginMutation.mutateAsync({ email, password });
        navigate('/');
      } else if (mode === 'register') {
        await registerMutation.mutateAsync({ displayName, email, password });
        navigate('/');
      } else if (mode === 'forgot') {
        setBusy(true);
        const res = await apiFetch<{ message: string }>('/api/auth/recover-password', {
          method: 'POST',
          body: JSON.stringify(
            recoveryMethod === 'passkey'
              ? {
                  mode: 'passkey',
                  email,
                  passkey: passkey.trim(),
                  newPassword: password,
                }
              : {
                  mode: 'admin_recovery',
                  email,
                  adminPassword,
                  newPassword: password,
                },
          ),
        });
        setFeedback(res.message);
        setMode('login');
        setPassword('');
        setPasskey('');
        setAdminPassword('');
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Something went wrong. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  const isSubmitting = busy || loginMutation.isPending || registerMutation.isPending;

  return (
    <div
      style={{
        paddingTop: 'max(1rem, env(safe-area-inset-top))',
        paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
      }}
      className="min-h-[100dvh] flex items-center justify-center bg-muted/30 px-4"
    >
      <Card className="w-full max-w-md border-border/80 shadow-lg">
        <CardHeader className="space-y-2 text-center">
          <img
            src={resolvedTheme === 'dark' ? '/logo-dark.png' : '/logo-light.png'}
            alt="Momento"
            className="mx-auto h-14 w-14 rounded-2xl object-cover shadow-md border border-border/50"
          />
          <CardTitle className="text-2xl font-semibold tracking-tight">Momento</CardTitle>
          <CardDescription>
            {mode === 'login' && 'Every moment, one place. Sign in to your private memories library'}
            {mode === 'register' && 'Create an independent Momento profile'}
            {mode === 'forgot' && 'Reset password using your Passkey or Admin Recovery'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {errorMsg && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {errorMsg}
            </div>
          )}
          {feedback && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
              {feedback}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === 'register' && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Display Name</label>
                <div className="relative">
                  <User className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    className="pl-9"
                    placeholder="Sharath"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    required
                    minLength={2}
                  />
                </div>
              </div>
            )}

            {(mode === 'login' || mode === 'register' || mode === 'forgot') && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Email</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    type="email"
                    className="pl-9"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
              </div>
            )}

            {mode === 'forgot' && (
              <div className="space-y-3">
                <div className="inline-flex w-full rounded-xl border bg-muted/40 p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setRecoveryMethod('passkey');
                      setErrorMsg(null);
                    }}
                    className={cn(
                      'flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 font-medium transition-colors',
                      recoveryMethod === 'passkey'
                        ? 'bg-background shadow-xs text-foreground'
                        : 'text-muted-foreground',
                    )}
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    Passkey
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRecoveryMethod('admin_recovery');
                      setErrorMsg(null);
                    }}
                    className={cn(
                      'flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 font-medium transition-colors',
                      recoveryMethod === 'admin_recovery'
                        ? 'bg-background shadow-xs text-foreground'
                        : 'text-muted-foreground',
                    )}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Ask Admin
                  </button>
                </div>

                {recoveryMethod === 'passkey' ? (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">
                      Personal Passkey
                    </label>
                    <div className="relative">
                      <KeyRound className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                      <Input
                        className="pl-9 font-mono uppercase"
                        placeholder="MNT-XXXX-XXXX"
                        value={passkey}
                        onChange={(e) => setPasskey(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">
                      Admin Recovery Password
                    </label>
                    <div className="relative">
                      <ShieldCheck className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                      <Input
                        type="password"
                        className="pl-9"
                        placeholder="Shared recovery password from admin"
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                {mode === 'forgot' ? 'New Password' : 'Password'}
              </label>
              <div className="relative">
                <Lock className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  type="password"
                  className="pl-9"
                  placeholder="Minimum 8 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={mode === 'login' ? 1 : 8}
                />
              </div>
            </div>

            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {mode === 'login' && 'Sign In'}
              {mode === 'register' && 'Create Profile'}
              {mode === 'forgot' && 'Reset Password'}
            </Button>
          </form>

          {(mode === 'login' || mode === 'register') && (
            <>
              <div className="relative my-2">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t" />
                </div>
                <div className="relative flex justify-center text-xs uppercase">
                  <span className="bg-card px-2 text-muted-foreground">Or continue with</span>
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => {
                  window.location.href = '/api/auth/google';
                }}
              >
                Continue with Google
              </Button>
            </>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-muted-foreground">
            {mode === 'login' ? (
              <>
                <button
                  type="button"
                  className="hover:text-foreground underline-offset-4 hover:underline"
                  onClick={() => setMode('register')}
                >
                  Create an account
                </button>
                <button
                  type="button"
                  className="hover:text-foreground underline-offset-4 hover:underline"
                  onClick={() => setMode('forgot')}
                >
                  Forgot password?
                </button>
              </>
            ) : (
              <button
                type="button"
                className="hover:text-foreground underline-offset-4 hover:underline"
                onClick={() => setMode('login')}
              >
                Back to sign in
              </button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
