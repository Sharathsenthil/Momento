import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Cloud,
  Edit3,
  Film,
  FolderPlus,
  Image as ImageIcon,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  Trash2,
  Users,
} from 'lucide-react';
import { DriveFolderPickerModal } from '@/components/folders/DriveFolderPickerModal';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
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
    googleAccountId?: string;
    linkedFolderId?: string;
    totalDiscovered: number;
    processedCount: number;
    failedCount: number;
  }[];
  recentJobs: {
    id: string;
    type: string;
    status: string;
    linkedFolderId?: string;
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
  const [folderToUnlink, setFolderToUnlink] = useState<{
    id: string;
    displayLabel: string;
  } | null>(null);

  const accountsQuery = useQuery({
    queryKey: ['google-accounts'],
    queryFn: () => apiFetch<{ accounts: GoogleAccountSummary[] }>('/api/google-accounts'),
  });

  const foldersQuery = useQuery({
    queryKey: ['folders', activeSpaceId],
    placeholderData: keepPreviousData,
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
      queryClient.invalidateQueries({ queryKey: ['albums'] });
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
      queryClient.invalidateQueries({ queryKey: ['albums'] });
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
      setFolderToUnlink(null);
      queryClient.invalidateQueries({ queryKey: ['folders'] });
      queryClient.invalidateQueries({ queryKey: ['albums'] });
      queryClient.invalidateQueries({ queryKey: ['spaces'] });
      queryClient.invalidateQueries({ queryKey: ['sync-status'] });
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      queryClient.invalidateQueries({ queryKey: ['media-gallery'] });
      queryClient.invalidateQueries({ queryKey: ['media-facets'] });
      queryClient.invalidateQueries({ queryKey: ['media-locations'] });
    },
  });

  const accounts = accountsQuery.data?.accounts ?? [];
  const folders = foldersQuery.data?.folders ?? [];
  const sharedFolders = foldersQuery.data?.sharedFolders ?? [];
  const contributableSpaces = spaces.filter(
    (s) => s.myRole === 'owner' || s.myRole === 'contributor',
  );
  const syncStatus = syncStatusQuery.data;
  const activeJobs = syncStatus?.activeJobs ?? [];

  const isFolderSyncing = (folder: LinkedFolder) =>
    folder.syncStatus === 'syncing' ||
    activeJobs.some(
      (j) =>
        j.linkedFolderId === folder.id ||
        (!j.linkedFolderId && j.googleAccountId === folder.googleAccountId),
    );

  // Group owned linked folders by connected Google account email ("mail-wise")
  const foldersByEmail = new Map<string, LinkedFolder[]>();
  for (const folder of folders) {
    const emailKey = folder.googleAccountEmail || 'Google Account';
    const existing = foldersByEmail.get(emailKey) || [];
    existing.push(folder);
    foldersByEmail.set(emailKey, existing);
  }
  const emailGroups = Array.from(foldersByEmail.entries());

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">Linked Drive Folders</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Link folders from your connected Google accounts and control sharing visibility.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {folders.length > 0 && (
            <Button
              variant="outline"
              disabled={triggerSyncMutation.isPending || syncStatus?.isSyncing}
              onClick={() => triggerSyncMutation.mutate({})}
            >
              <RefreshCw className={cn('h-4 w-4', syncStatus?.isSyncing && 'animate-spin')} />
              {syncStatus?.isSyncing ? 'Syncing...' : 'Sync All Folders'}
            </Button>
          )}
          {accounts.length > 0 ? (
            <Button onClick={() => setPickerOpen(true)}>
              <FolderPlus className="h-4 w-4" />
              Link Drive Folder
            </Button>
          ) : (
            <Button asChild>
              <Link to="/accounts">
                <Cloud className="h-4 w-4" />
                Connect Google Account First
              </Link>
            </Button>
          )}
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
        <div className="space-y-6">
          <div className="space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              My Linked Folders (By Google Account)
            </h2>
            {emailGroups.map(([accountEmail, accountFolders]) => (
              <div key={accountEmail} className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-2 text-sm font-medium min-w-0">
                    <Mail className="h-4 w-4 text-primary shrink-0" />
                    <span className="truncate">{accountEmail}</span>
                  </div>
                  <Badge variant="secondary" className="text-[11px] shrink-0">
                    {accountFolders.length} {accountFolders.length === 1 ? 'folder' : 'folders'}
                  </Badge>
                </div>

                <div className="grid gap-3">
                  {accountFolders.map((folder) => (
                    <Card key={folder.id}>
                      <CardContent className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div className="space-y-1.5 min-w-0 flex-1">
                          {editingId === folder.id ? (
                            <div className="flex flex-wrap items-center gap-2 max-w-md">
                              <Input
                                value={editLabel}
                                onChange={(e) => setEditLabel(e.target.value)}
                                className="h-8 flex-1 min-w-[160px]"
                              />
                              <Button
                                size="sm"
                                disabled={updateMutation.isPending}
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
                              {folder.displayLabel !== folder.driveFolderName && (
                                <span className="text-xs text-muted-foreground">
                                  ({folder.driveFolderName})
                                </span>
                              )}
                              {(folder.syncStatus === 'syncing' || isFolderSyncing(folder)) && (
                                <Badge variant="secondary" className="gap-1 whitespace-nowrap">
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                  Syncing
                                </Badge>
                              )}
                              {folder.syncStatus === 'error' && (
                                <Badge variant="destructive" className="whitespace-nowrap">
                                  Error
                                </Badge>
                              )}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                            <span className="inline-flex items-center gap-1">
                              <ImageIcon className="h-3.5 w-3.5" /> {folder.imageCount} photos
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Film className="h-3.5 w-3.5" /> {folder.videoCount} videos
                            </span>
                            {folder.lastSyncedAt && (
                              <span className="inline-flex items-center gap-1">
                                <RefreshCw className="h-3 w-3" /> Synced{' '}
                                {new Date(folder.lastSyncedAt).toLocaleString()}
                              </span>
                            )}
                          </div>
                          {folder.lastError && (
                            <div className="text-xs text-destructive">{folder.lastError}</div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-3 border-t md:border-t-0 md:pt-0 shrink-0">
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

                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs"
                            disabled={triggerSyncMutation.isPending || isFolderSyncing(folder)}
                            onClick={() => triggerSyncMutation.mutate({ folderId: folder.id })}
                            title={
                              isFolderSyncing(folder)
                                ? 'Folder is already syncing'
                                : 'Sync this folder'
                            }
                          >
                            <RefreshCw
                              className={cn('h-3.5 w-3.5', isFolderSyncing(folder) && 'animate-spin')}
                            />
                            {isFolderSyncing(folder) ? 'Syncing...' : 'Sync'}
                          </Button>

                          <div
                            className="flex items-center gap-1.5 text-xs text-muted-foreground px-1"
                            title="Toggle background auto-sync"
                          >
                            <span className="hidden sm:inline">Auto</span>
                            <Switch
                              checked={folder.syncEnabled}
                              onCheckedChange={(checked) =>
                                updateMutation.mutate({
                                  id: folder.id,
                                  data: { syncEnabled: checked },
                                })
                              }
                            />
                          </div>

                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            title="Rename display label"
                            onClick={() => {
                              setEditingId(folder.id);
                              setEditLabel(folder.displayLabel);
                            }}
                          >
                            <Edit3 className="h-4 w-4" />
                          </Button>

                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive hover:text-destructive"
                            title="Delete / unlink folder"
                            disabled={unlinkMutation.isPending}
                            onClick={() =>
                              setFolderToUnlink({
                                id: folder.id,
                                displayLabel: folder.displayLabel,
                              })
                            }
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {(sharedFolders.length > 0 || activeSpace) && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Users className="h-4 w-4" />
              {activeSpace
                ? `Shared Folders in "${activeSpace.name}"`
                : 'Shared Folders Across Your Spaces'}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            {sharedFolders.length === 0 ? (
              <div className="text-muted-foreground">
                No folders shared in this space yet. Set any folder above from{' '}
                <strong>Private</strong> to <strong>Share: {activeSpace?.name}</strong> (all nested
                subfolders are included automatically).
              </div>
            ) : (
              sharedFolders.map((sf) => (
                <div
                  key={sf.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border bg-muted/20 p-3"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    {editingId === `shared:${sf.id}` ? (
                      <div className="flex flex-wrap items-center gap-2 max-w-md">
                        <Input
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          className="h-8 flex-1 min-w-[150px]"
                        />
                        <Button
                          size="sm"
                          disabled={updateMutation.isPending}
                          onClick={() =>
                            updateMutation.mutate({
                              id: sf.id,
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
                          to={`/folders/${sf.id}`}
                          className="text-sm font-medium hover:underline truncate"
                        >
                          {sf.displayLabel}
                        </Link>
                        {!activeSpace && (
                          <Badge variant="secondary" className="text-[11px]">
                            Space: {sf.spaceName}
                          </Badge>
                        )}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
                      <span>Shared by {sf.isMine ? 'You' : sf.ownerName}</span>
                      {(sf.googleAccountEmail || sf.ownerEmail) && (
                        <span className="inline-flex items-center gap-1">
                          <Mail className="h-3 w-3" />
                          {sf.googleAccountEmail || sf.ownerEmail}
                        </span>
                      )}
                      <span>
                        {sf.imageCount} photos · {sf.videoCount} videos
                      </span>
                    </div>
                  </div>

                  {sf.isMine && (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        disabled={updateMutation.isPending}
                        onClick={() =>
                          updateMutation.mutate({
                            id: sf.id,
                            data: { spaceId: null },
                          })
                        }
                      >
                        <Lock className="h-3 w-3" />
                        Make Private
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        title="Rename folder"
                        onClick={() => {
                          setEditingId(`shared:${sf.id}`);
                          setEditLabel(sf.displayLabel);
                        }}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-destructive hover:text-destructive"
                        title="Delete / unlink folder"
                        disabled={unlinkMutation.isPending}
                        onClick={() =>
                          setFolderToUnlink({ id: sf.id, displayLabel: sf.displayLabel })
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}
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

      <ConfirmDialog
        open={Boolean(folderToUnlink)}
        onOpenChange={(open) => {
          if (!open) setFolderToUnlink(null);
        }}
        title="Unlink Drive Folder?"
        description={
          folderToUnlink ? (
            <>
              Are you sure you want to unlink{' '}
              <span className="font-medium text-foreground">{folderToUnlink.displayLabel}</span>?
              This will stop any active sync and remove auto-synced albums and media exclusive to
              this folder from Momento. Your original Google Drive files will not be deleted.
            </>
          ) : null
        }
        confirmLabel="Unlink Folder"
        isPending={unlinkMutation.isPending}
        onConfirm={() => {
          if (folderToUnlink) {
            unlinkMutation.mutate(folderToUnlink.id);
          }
        }}
      />
    </div>
  );
}
