import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { apiFetch } from '@/lib/api';
import type { GoogleAccountSummary } from '@/types';

interface AccountsResponse {
  accounts: GoogleAccountSummary[];
  googleOAuthConfigured: boolean;
}

export function ConnectedAccountsPage() {
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const [accountToDisconnect, setAccountToDisconnect] = useState<GoogleAccountSummary | null>(null);
  const connectedParam = searchParams.get('connected');
  const errorParam = searchParams.get('error');

  const accountsQuery = useQuery({
    queryKey: ['google-accounts'],
    queryFn: () => apiFetch<AccountsResponse>('/api/google-accounts'),
  });

  const disconnectMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/google-accounts/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setAccountToDisconnect(null);
      queryClient.invalidateQueries({ queryKey: ['google-accounts'] });
      queryClient.invalidateQueries({ queryKey: ['folders'] });
      queryClient.invalidateQueries({ queryKey: ['albums'] });
      queryClient.invalidateQueries({ queryKey: ['sync-status'] });
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      queryClient.invalidateQueries({ queryKey: ['media-gallery'] });
      queryClient.invalidateQueries({ queryKey: ['media-facets'] });
      queryClient.invalidateQueries({ queryKey: ['media-locations'] });
    },
  });

  const accounts = accountsQuery.data?.accounts ?? [];
  const oauthConfigured = accountsQuery.data?.googleOAuthConfigured ?? true;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
            Connected Google Accounts
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Connect one or more private Google Drive accounts to index folders into your Momento
            gallery.
          </p>
        </div>

        <Button
          onClick={() => {
            window.location.href = '/api/google-accounts/connect';
          }}
        >
          <Plus className="h-4 w-4" />
          Connect Google Account
        </Button>
      </div>

      {connectedParam && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          Google account connected securely. You can now link folders from this account.
        </div>
      )}

      {errorParam && (
        <div className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {errorParam === 'google_not_configured'
            ? 'Google OAuth credentials are not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to your server .env file.'
            : `Failed to connect Google account (${errorParam}).`}
        </div>
      )}

      {!oauthConfigured && (
        <Card className="border-amber-500/30 bg-amber-500/5">
          <CardContent className="pt-6 text-sm text-amber-800 dark:text-amber-300 flex items-start gap-3">
            <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
            <div>
              <div className="font-medium">Google OAuth Credentials Required</div>
              <p className="text-xs opacity-90 mt-1">
                Configure <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> in{' '}
                <code>.env</code> with redirect URI{' '}
                <code>http://localhost:5000/api/google-accounts/callback</code> and enable the
                Google Drive API in Google Cloud Console.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-500" />
            Privacy & Read-Only Scope
          </CardTitle>
          <CardDescription>
            Momento uses <code>drive.readonly</code> so it can discover photos inside your private
            folders without ever modifying or deleting original Google Drive files. Refresh tokens
            are encrypted with AES-256-GCM on the backend and never sent to the browser.
          </CardDescription>
        </CardHeader>
      </Card>

      {accountsQuery.isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground py-8">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading connected accounts...
        </div>
      ) : accounts.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-3">
            <Cloud className="h-10 w-10 mx-auto text-muted-foreground" />
            <div className="text-base font-medium">No Google accounts connected yet</div>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              Connect your primary or backup Google Drive accounts to start picking photo folders.
            </p>
            <Button
              onClick={() => {
                window.location.href = '/api/google-accounts/connect';
              }}
            >
              <Plus className="h-4 w-4" />
              Connect First Google Account
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {accounts.map((acc) => (
            <Card key={acc.id}>
              <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <Avatar className="h-11 w-11">
                    {acc.avatarUrl && <AvatarImage src={acc.avatarUrl} alt={acc.displayName} />}
                    <AvatarFallback>{acc.displayName.slice(0, 2)}</AvatarFallback>
                  </Avatar>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{acc.displayName}</span>
                      <Badge
                        variant={
                          acc.status === 'active'
                            ? 'success'
                            : acc.status === 'expired'
                              ? 'warning'
                              : 'destructive'
                        }
                      >
                        {acc.status}
                      </Badge>
                    </div>
                    <div className="text-sm text-muted-foreground">{acc.email}</div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      Connected {new Date(acc.createdAt).toLocaleDateString()}
                      {acc.lastSyncedAt &&
                        ` · Last synced ${new Date(acc.lastSyncedAt).toLocaleString()}`}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      window.location.href = `/api/google-accounts/connect?email=${encodeURIComponent(acc.email)}`;
                    }}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Reauthorize
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={disconnectMutation.isPending}
                    onClick={() => setAccountToDisconnect(acc)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Disconnect
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(accountToDisconnect)}
        onOpenChange={(open) => {
          if (!open) setAccountToDisconnect(null);
        }}
        title="Disconnect Google Account?"
        description={
          accountToDisconnect ? (
            <>
              Are you sure you want to disconnect{' '}
              <span className="font-medium text-foreground">{accountToDisconnect.email}</span>? This
              will stop any active sync and remove its linked folders, auto-synced albums, and
              indexed media from Momento. Your original files in Google Drive will not be affected.
            </>
          ) : null
        }
        confirmLabel="Disconnect Account"
        isPending={disconnectMutation.isPending}
        onConfirm={() => {
          if (accountToDisconnect) {
            disconnectMutation.mutate(accountToDisconnect.id);
          }
        }}
      />
    </div>
  );
}
