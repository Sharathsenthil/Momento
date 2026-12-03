import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Cloud,
  Edit3,
  Film,
  FolderPlus,
  Image as ImageIcon,
  Info,
  Loader2,
  Lock,
  MoreVertical,
  RefreshCw,
  Trash2,
  Users,
} from 'lucide-react';
import { DriveFolderPickerModal } from '@/components/folders/DriveFolderPickerModal';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { useSpace } from '@/context/SpaceContext';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { GoogleAccountSummary, LinkedFolder, SharedFolderSummary } from '@/types';

interface SyncStatusResponse {
  isSyncing: boolean;
  activeJobs: {
    id: string;
    type: string;
    status: string;
    totalDiscovered: number;
    processedCount: number;
    failedCount: number;
  }[];
  recentJobs: {
    id: string;
    type: string;
    status: string;
    totalDiscovered: number;
    processedCount: number;
    failedCount: number;
    createdAt: string;
    completedAt?: string;
  }[];
}

export function FoldersPage() {
  const queryClient = useQueryClient();
  const { spaces, activeSpace, activeSpaceId } = useSpace();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [showSyncHistory, setShowSyncHistory] = useState(false);
  const [expandedDetails, setExpandedDetails] = useState<Record<string, boolean>>({});

  const accountsQuery = useQuery({
    queryKey: ['google-accounts'],
    queryFn: () => apiFetch<{ accounts: GoogleAccountSummary[] }>('/api/google-accounts'),
  });

  const foldersQuery = useQuery({
    queryKey: ['folders', activeSpaceId],
    queryFn: () =>
      apiFetch<{ folders: LinkedFolder[]; sharedFolders: SharedFolderSummary[] }>(
        activeSpaceId ? `/api/folders?spaceId=${activeSpaceId}` : '/api/folders',
      ),
  });

  const syncStatusQuery = useQuery({
    queryKey: ['sync-status'],
    queryFn: () => apiFetch<SyncStatusResponse>('/api/sync/status'),
    refetchInterval: (query) => (query.state.data?.isSyncing ? 2000 : 15_000),
  });

  const isSyncing = syncStatusQuery.data?.isSyncing ?? false;
  const wasSyncingRef = useRef(false);

  useEffect(() => {
    if (isSyncing) {
      wasSyncingRef.current = true;
      queryClient.invalidateQueries({ queryKey: ['folders'] });
    } else if (wasSyncingRef.current) {
      wasSyncingRef.current = false;
      queryClient.invalidateQueries({ queryKey: ['folders'] });
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      queryClient.invalidateQueries({ queryKey: ['media-gallery'] });
      queryClient.invalidateQueries({ queryKey: ['media-facets'] });
    }
  }, [isSyncing, queryClient]);

  const triggerSyncMutation = useMutation({
    mutationFn: (payload: { folderId?: string; fullRescan?: boolean }) =>
      apiFetch('/api/sync/trigger', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sync-status'] });
      queryClient.invalidateQueries({ queryKey: ['folders'] });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      data,
    }: {
      id: string;
      data: { displayLabel?: string; syncEnabled?: boolean; spaceId?: string | null };
    }) =>
      apiFetch(`/api/folders/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['folders'] });
      queryClient.invalidateQueries({ queryKey: ['spaces'] });
      queryClient.invalidateQueries({ queryKey: ['media-gallery'] });
      queryClient.invalidateQueries({ queryKey: ['media-facets'] });
      queryClient.invalidateQueries({ queryKey: ['media-locations'] });
      setEditingId(null);
    },
  });

  const unlinkMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/folders/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['folders'] });
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      queryClient.invalidateQueries({ queryKey: ['media-gallery'] });
    },
  });

  const accounts = accountsQuery.data?.accounts ?? [];
  const folders = foldersQuery.data?.folders ?? [];
  const sharedFolders = foldersQuery.data?.sharedFolders ?? [];
  const contributableSpaces = spaces.filter(
    (s) => s.myRole === 'owner' || s.myRole === 'contributor',
  );
  const syncStatus = syncStatusQuery.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">Folders</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Manage Google Drive folders and control which spaces can see them.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {accounts.length > 0 ? (
            <Button onClick={() => setPickerOpen(true)}>
              <FolderPlus className="h-4 w-4" />
              Link Drive Folder
            </Button>
          ) : (
            <Button asChild>
              <Link to="/accounts">
                <Cloud className="h-4 w-4" />
                Connect Google Account
              </Link>
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" aria-label="Advanced folder options">
                <MoreVertical className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              {folders.length > 0 && (
                <DropdownMenuItem
                  disabled={triggerSyncMutation.isPending || syncStatus?.isSyncing}
                  onClick={() => triggerSyncMutation.mutate({})}
                >
                  <RefreshCw className={cn('h-4 w-4', syncStatus?.isSyncing && 'animate-spin')} />
                  <span>{syncStatus?.isSyncing ? 'Syncing...' : 'Sync All Folders'}</span>
                </DropdownMenuItem>
              )}
              <DropdownMenuItem asChild>
                <Link to="/accounts">
                  <Cloud className="h-4 w-4" />
                  <span>Connected Accounts</span>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/settings">
                  <Info className="h-4 w-4" />
                  <span>Sync Settings</span>
                </Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {syncStatus?.isSyncing && (
        <Card className="border-primary/40 bg-primary/5">
          <CardContent className="p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              Background synchronization in progress
            </div>
            {syncStatus.activeJobs.map((job) => (
              <div key={job.id} className="text-xs text-muted-foreground flex justify-between">
                <span className="capitalize">
                  {job.type} sync ({job.status})
                </span>
                <span>
                  Processed {job.processedCount} / {job.totalDiscovered}
                  {job.failedCount > 0 && ` · ${job.failedCount} failed`}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {foldersQuery.isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground py-8">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading linked folders...
        </div>
      ) : folders.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-3">
            <FolderPlus className="h-10 w-10 mx-auto text-muted-foreground" />
            <div className="text-base font-medium">No Google Drive folders linked</div>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              Select folders like Personal Photos, Travel Photos, or Backups from your connected
              Google accounts.
            </p>
            {accounts.length > 0 && (
              <Button onClick={() => setPickerOpen(true)}>
                <FolderPlus className="h-4 w-4" />
                Browse Google Drive Folders
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3">
          {folders.map((folder) => {
            const showDetails = Boolean(expandedDetails[folder.id]);
            return (
              <Card key={folder.id}>
                <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0 flex-1">
                    {editingId === folder.id ? (
                      <div className="flex items-center gap-2 max-w-sm">
                        <Input
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          className="h-8"
                        />
                        <Button
                          size="sm"
                          onClick={() =>
                            updateMutation.mutate({
                              id: folder.id,
                              data: { displayLabel: editLabel },
                            })
                          }
                        >
                          Save
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/folders/${folder.id}`}
                          className="font-medium truncate hover:underline"
                        >
                          {folder.displayLabel}
                        </Link>
                        {folder.syncStatus === 'syncing' && (
                          <Badge variant="secondary" className="gap-1 whitespace-nowrap">
                            <Loader2 className="h-3 w-3 animate-spin" />
                            Syncing
                          </Badge>
                        )}
                        {folder.syncStatus === 'error' && (
                          <Badge variant="destructive" className="whitespace-nowrap">
                            Sync Error
                          </Badge>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <ImageIcon className="h-3.5 w-3.5" /> {folder.imageCount} photos
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Film className="h-3.5 w-3.5" /> {folder.videoCount} videos
                      </span>
                    </div>

                    {folder.lastError && (
                      <div className="text-xs text-destructive">{folder.lastError}</div>
                    )}

                    {showDetails && (
                      <div className="mt-2 rounded-lg border bg-muted/20 px-3 py-2 text-xs text-muted-foreground space-y-1">
                        <div>Account: {folder.googleAccountEmail || 'Google Account'}</div>
                        {folder.displayLabel !== folder.driveFolderName && (
                          <div>Drive Folder: {folder.driveFolderName}</div>
                        )}
                        <div>
                          Status: <span className="capitalize">{folder.syncStatus}</span> · Auto
                          sync {folder.syncEnabled ? 'on' : 'off'}
                        </div>
                        {folder.lastSyncedAt && (
                          <div>
                            Last synced {new Date(folder.lastSyncedAt).toLocaleString()}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2 pt-2.5 border-t sm:border-t-0 sm:pt-0 shrink-0">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant={folder.spaceName ? 'secondary' : 'outline'}
                          size="sm"
                          disabled={updateMutation.isPending}
                          title="Folder sharing visibility (applies to all nested subfolders)"
                          className="h-8 text-xs"
                        >
                          {folder.spaceName ? (
                            <>
                              <Users className="h-3.5 w-3.5 text-primary" />
                              <span>Shared: {folder.spaceName}</span>
                            </>
                          ) : (
                            <>
                              <Lock className="h-3.5 w-3.5 text-muted-foreground" />
                              <span>Private</span>
                            </>
                          )}
                          <ChevronDown className="h-3 w-3 opacity-60" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-52">
                        <DropdownMenuItem
                          onClick={() =>
                            updateMutation.mutate({
                              id: folder.id,
                              data: { spaceId: null },
                            })
                          }
                        >
                          <Lock className="h-3.5 w-3.5 text-muted-foreground" />
                          <span className="flex-1 text-xs">Private (Only me)</span>
                          {!folder.spaceId && <Check className="h-3.5 w-3.5 text-primary" />}
                        </DropdownMenuItem>
                        {contributableSpaces.length > 0 && <DropdownMenuSeparator />}
                        {contributableSpaces.map((sp) => (
                          <DropdownMenuItem
                            key={sp.id}
                            onClick={() =>
                              updateMutation.mutate({
                                id: folder.id,
                                data: { spaceId: sp.id },
                              })
                            }
                          >
                            <Users className="h-3.5 w-3.5 text-muted-foreground" />
                            <span className="flex-1 text-xs truncate">Share: {sp.name}</span>
                            {folder.spaceId === sp.id && (
                              <Check className="h-3.5 w-3.5 text-primary" />
                            )}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Folder options">
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-52">
                        <DropdownMenuItem
                          disabled={triggerSyncMutation.isPending}
                          onClick={() => triggerSyncMutation.mutate({ folderId: folder.id })}
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span>Sync This Folder</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() =>
                            updateMutation.mutate({
                              id: folder.id,
                              data: { syncEnabled: !folder.syncEnabled },
                            })
                          }
                        >
                          <Check
                            className={cn(
                              'h-3.5 w-3.5',
                              folder.syncEnabled ? 'opacity-100 text-primary' : 'opacity-0',
                            )}
                          />
                          <span>Auto Sync</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() =>
                            setExpandedDetails((prev) => ({
                              ...prev,
                              [folder.id]: !prev[folder.id],
                            }))
                          }
                        >
                          <Info className="h-3.5 w-3.5" />
                          <span>{showDetails ? 'Hide Details' : 'Folder Details'}</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => {
                            setEditingId(folder.id);
                            setEditLabel(folder.displayLabel);
                          }}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>Rename</span>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onClick={() => unlinkMutation.mutate(folder.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Unlink Folder</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {activeSpace && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Users className="h-4 w-4" />
              Shared Folders in &ldquo;{activeSpace.name}&rdquo;
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {sharedFolders.length === 0 ? (
              <div className="text-muted-foreground">
                No folders shared in this space yet. Set any folder above from{' '}
                <strong>Private</strong> to <strong>Share in: {activeSpace.name}</strong> (all
                nested subfolders will automatically be included).
              </div>
            ) : (
              sharedFolders.map((sf) => (
                <div
                  key={sf.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2"
                >
                  <div>
                    <Link to={`/folders/${sf.id}`} className="font-medium hover:underline">
                      {sf.displayLabel}
                    </Link>
                    <span className="text-muted-foreground ml-2">
                      shared by {sf.isMine ? 'You' : sf.ownerName}
                    </span>
                  </div>
                  <div className="text-muted-foreground">
                    {sf.imageCount} photos · {sf.videoCount} videos
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {(syncStatus?.recentJobs ?? []).length > 0 && (
        <Card>
          <button
            type="button"
            onClick={() => setShowSyncHistory((prev) => !prev)}
            aria-expanded={showSyncHistory}
            className="flex w-full items-center justify-between gap-3 px-6 py-4 text-left transition-colors hover:bg-muted/30"
          >
            <div className="flex items-center gap-2">
              <span className="text-base font-semibold leading-none tracking-tight">
                Recent Sync History
              </span>
              <Badge variant="secondary" className="text-[11px]">
                {Math.min(syncStatus!.recentJobs.length, 8)}
              </Badge>
            </div>
            <ChevronDown
              className={cn(
                'h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200',
                showSyncHistory && 'rotate-180',
              )}
            />
          </button>
          {showSyncHistory && (
            <CardContent className="space-y-2 border-t pt-4 text-xs">
              {syncStatus!.recentJobs.slice(0, 8).map((job) => (
                <div
                  key={job.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2"
                >
                  <div className="flex items-center gap-2">
                    <CheckCircle2
                      className={cn(
                        'h-3.5 w-3.5',
                        job.status === 'completed'
                          ? 'text-emerald-500'
                          : job.status === 'failed'
                            ? 'text-destructive'
                            : 'text-amber-500',
                      )}
                    />
                    <span className="font-medium capitalize">{job.type}</span>
                    <Badge variant="outline">{job.status}</Badge>
                  </div>
                  <div className="text-muted-foreground">
                    {job.processedCount}/{job.totalDiscovered} processed
                    {job.failedCount > 0 ? ` · ${job.failedCount} failed` : ''} ·{' '}
                    {new Date(job.createdAt).toLocaleString()}
                  </div>
                </div>
              ))}
            </CardContent>
          )}
        </Card>
      )}

      <DriveFolderPickerModal open={pickerOpen} onOpenChange={setPickerOpen} accounts={accounts} />
    </div>
  );
}
