import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Cloud,
  Loader2,
  RefreshCw,
  Shield,
  Trash2,
  User,
} from 'lucide-react';
import { AppLockSettingsCard } from '@/components/security/AppLockSettingsCard';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/hooks/useAuth';
import { apiFetch, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { SortOrder, ThemePreference, UserProfile } from '@/types';

interface AuditLogEntry {
  _id: string;
  action: string;
  ip?: string;
  createdAt: string;
}

export function SettingsPage() {
  const { user } = useAuth();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const pinResetSuccess = searchParams.get('pinReset') === '1';

  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl || '');
  const [sortOrder, setSortOrder] = useState<SortOrder>(user?.preferences.sortOrder || 'desc');
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(
    user?.syncSettings.autoSyncEnabled ?? true,
  );
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setAvatarUrl(user.avatarUrl || '');
      setSortOrder(user.preferences.sortOrder);
      setAutoSyncEnabled(user.syncSettings.autoSyncEnabled);
    }
  }, [user]);

  const auditQuery = useQuery({
    queryKey: ['audit-logs'],
    queryFn: () => apiFetch<{ logs: AuditLogEntry[] }>('/api/profile/audit-logs'),
  });

  const updateMutation = useMutation({
    mutationFn: (payload: {
      displayName: string;
      avatarUrl: string;
      preferences: { theme: ThemePreference; sortOrder: SortOrder };
      syncSettings: { autoSyncEnabled: boolean };
    }) =>
      apiFetch<{ user: UserProfile }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
      setSavedBanner('Profile and preferences updated.');
      setErrorBanner(null);
    },
    onError: (err) => {
      setErrorBanner(err instanceof ApiError ? err.message : 'Failed to update profile');
    },
  });

  const triggerSyncMutation = useMutation({
    mutationFn: () => apiFetch('/api/sync/trigger', { method: 'POST', body: JSON.stringify({}) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sync-status'] });
      queryClient.invalidateQueries({ queryKey: ['folders'] });
      setSavedBanner('Background Google Drive sync started.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => apiFetch('/api/profile', { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.clear();
      navigate('/login');
    },
  });

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setSavedBanner(null);
    updateMutation.mutate({
      displayName,
      avatarUrl,
      preferences: { theme, sortOrder },
      syncSettings: { autoSyncEnabled },
    });
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">Profile & Settings</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Manage your Momento profile, gallery preferences, and privacy controls.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <User className="h-4 w-4" />
            Profile & Preferences
          </CardTitle>
          <CardDescription>
            Signed in as <span className="font-medium text-foreground">{user?.email}</span>
            {user?.createdAt && (
              <> · Member since {new Date(user.createdAt).toLocaleDateString()}</>
            )}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="space-y-4">
            {savedBanner && (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
                <Check className="h-4 w-4" />
                {savedBanner}
              </div>
            )}
            {errorBanner && (
              <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {errorBanner}
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Display Name</label>
                <Input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                  minLength={2}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  Profile Picture URL
                </label>
                <Input
                  value={avatarUrl}
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  placeholder="https://..."
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Appearance</label>
                <div className="flex gap-2">
                  {(['light', 'dark', 'system'] as ThemePreference[]).map((opt) => (
                    <Button
                      key={opt}
                      type="button"
                      size="sm"
                      variant={theme === opt ? 'default' : 'outline'}
                      onClick={() => setTheme(opt)}
                      className="capitalize"
                    >
                      {opt}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  Default Timeline Order
                </label>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={sortOrder === 'desc' ? 'default' : 'outline'}
                    onClick={() => setSortOrder('desc')}
                  >
                    Newest First
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={sortOrder === 'asc' ? 'default' : 'outline'}
                    onClick={() => setSortOrder('asc')}
                  >
                    Oldest First
                  </Button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border p-3">
              <div>
                <div className="text-sm font-medium">Background Synchronization</div>
                <div className="text-xs text-muted-foreground">
                  Periodically check linked Google Drive folders for incremental changes.
                </div>
              </div>
              <Switch checked={autoSyncEnabled} onCheckedChange={setAutoSyncEnabled} />
            </div>

            <Button type="submit" disabled={updateMutation.isPending}>
              {updateMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Save Changes
            </Button>
          </form>
        </CardContent>
      </Card>

      <AppLockSettingsCard resetSuccessNotice={pinResetSuccess} />

      <Card>
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          aria-expanded={showAdvanced}
          className="flex w-full items-center justify-between gap-3 px-6 py-4 text-left transition-colors hover:bg-muted/30"
        >
          <div>
            <div className="text-base font-semibold leading-none tracking-tight">
              Advanced, Sync &amp; Security
            </div>
            <div className="text-xs text-muted-foreground mt-1">
              Connected accounts, manual sync, security activity log, and account deletion.
            </div>
          </div>
          <ChevronDown
            className={cn(
              'h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200',
              showAdvanced && 'rotate-180',
            )}
          />
        </button>
      </Card>

      {showAdvanced && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Cloud className="h-4 w-4" />
                Drive Accounts &amp; Manual Sync
              </CardTitle>
              <CardDescription>
                Manage connected Google accounts or trigger an incremental Drive sync now.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/accounts">
                  <Cloud className="h-4 w-4" />
                  Connected Accounts
                </Link>
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={triggerSyncMutation.isPending}
                onClick={() => triggerSyncMutation.mutate()}
              >
                <RefreshCw
                  className={cn('h-4 w-4', triggerSyncMutation.isPending && 'animate-spin')}
                />
                Sync All Folders Now
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Shield className="h-4 w-4" />
                Recent Security & Account Activity
              </CardTitle>
              <CardDescription>
                Audit trail for authentication, Drive connections, and profile updates.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-2 max-h-56 overflow-y-auto text-xs">
                {(auditQuery.data?.logs ?? []).map((log) => (
                  <div
                    key={log._id}
                    className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2"
                  >
                    <span className="font-mono font-medium">{log.action}</span>
                    <span className="text-muted-foreground">
                      {new Date(log.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))}
                {auditQuery.data?.logs.length === 0 && (
                  <div className="text-muted-foreground">No audit events recorded yet.</div>
                )}
              </div>
            </CardContent>
          </Card>

          <Card className="border-destructive/40">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base text-destructive">
                <AlertTriangle className="h-4 w-4" />
                Delete Momento Account
              </CardTitle>
              <CardDescription>
                Removes your Momento profile, encrypted Google OAuth tokens, indexed metadata,
                albums, and cached thumbnails. Your original photos and folders in Google Drive are
                never deleted.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!confirmDelete ? (
                <Button variant="destructive" onClick={() => setConfirmDelete(true)}>
                  <Trash2 className="h-4 w-4" />
                  Delete Account
                </Button>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    variant="destructive"
                    disabled={deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate()}
                  >
                    {deleteMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                    Confirm Permanent Deletion
                  </Button>
                  <Button variant="outline" onClick={() => setConfirmDelete(false)}>
                    Cancel
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
