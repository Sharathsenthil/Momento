import { useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronRight, Folder, Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useSpace } from '@/context/SpaceContext';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { GoogleAccountSummary } from '@/types';

interface DriveFolderNode {
  id: string;
  name: string;
  parentIds: string[];
  isLinked: boolean;
}

interface BrowseResponse {
  currentFolder?: { id: string; name: string; parents: string[] };
  folders: DriveFolderNode[];
  nextPageToken?: string;
}

export function DriveFolderPickerModal({
  open,
  onOpenChange,
  accounts,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accounts: GoogleAccountSummary[];
}) {
  const queryClient = useQueryClient();
  const { spaces, activeSpaceId } = useSpace();
  const contributableSpaces = useMemo(
    () => spaces.filter((s) => s.myRole === 'owner' || s.myRole === 'contributor'),
    [spaces],
  );
  const [selectedAccountId, setSelectedAccountId] = useState<string>(accounts[0]?.id || '');
  const [targetSpaceId, setTargetSpaceId] = useState<string>('');
  const [breadcrumbs, setBreadcrumbs] = useState<{ id: string; name: string }[]>([
    { id: 'root', name: 'My Drive' },
  ]);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedFolders, setSelectedFolders] = useState<Map<string, DriveFolderNode>>(new Map());
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!selectedAccountId && accounts[0]?.id) {
      setSelectedAccountId(accounts[0].id);
    }
  }, [accounts, selectedAccountId]);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      const canUseActive = activeSpaceId && contributableSpaces.some((s) => s.id === activeSpaceId);
      setTargetSpaceId(canUseActive ? activeSpaceId : '');
    }
    wasOpenRef.current = open;
  }, [open, activeSpaceId, contributableSpaces]);

  const currentFolderId = breadcrumbs[breadcrumbs.length - 1]?.id || 'root';

  const browseQuery = useQuery({
    queryKey: ['drive-browse', selectedAccountId, currentFolderId, searchTerm],
    enabled: open && Boolean(selectedAccountId),
    placeholderData: keepPreviousData,
    queryFn: () => {
      const qs = new URLSearchParams({ parentId: currentFolderId });
      if (searchTerm.trim()) qs.set('search', searchTerm.trim());
      return apiFetch<BrowseResponse>(`/api/folders/browse/${selectedAccountId}?${qs.toString()}`);
    },
  });

  const linkMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/folders', {
        method: 'POST',
        body: JSON.stringify({
          googleAccountId: selectedAccountId,
          spaceId: targetSpaceId || null,
          folders: Array.from(selectedFolders.values()).map((f) => ({
            driveFolderId: f.id,
            driveFolderName: f.name,
            parentDriveFolderId: f.parentIds[0],
          })),
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['folders'] });
      queryClient.invalidateQueries({ queryKey: ['spaces'] });
      queryClient.invalidateQueries({ queryKey: ['sync-status'] });
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      setSelectedFolders(new Map());
      onOpenChange(false);
    },
  });

  const toggleSelect = (folder: DriveFolderNode) => {
    if (folder.isLinked) return;
    const next = new Map(selectedFolders);
    if (next.has(folder.id)) {
      next.delete(folder.id);
    } else {
      next.set(folder.id, folder);
    }
    setSelectedFolders(next);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Link Google Drive Folders</DialogTitle>
          <DialogDescription>
            Browse your private Google Drive folders and select one or more folders to index.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {accounts.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {accounts.map((acc) => (
                <Button
                  key={acc.id}
                  type="button"
                  size="sm"
                  variant={selectedAccountId === acc.id ? 'default' : 'outline'}
                  onClick={() => {
                    setSelectedAccountId(acc.id);
                    setBreadcrumbs([{ id: 'root', name: 'My Drive' }]);
                    setSelectedFolders(new Map());
                  }}
                >
                  {acc.email}
                </Button>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1 text-xs">
              {breadcrumbs.map((crumb, idx) => (
                <div key={crumb.id} className="flex items-center gap-1">
                  {idx > 0 && <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />}
                  <button
                    type="button"
                    className={cn(
                      'rounded px-1.5 py-0.5 hover:bg-accent',
                      idx === breadcrumbs.length - 1 ? 'font-semibold text-foreground' : 'text-muted-foreground',
                    )}
                    onClick={() => setBreadcrumbs(breadcrumbs.slice(0, idx + 1))}
                  >
                    {crumb.name}
                  </button>
                </div>
              ))}
            </div>

            <div className="relative w-52">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search folders..."
                className="h-8 pl-8 text-xs"
              />
            </div>
          </div>

          <div className="h-72 overflow-y-auto rounded-xl border divide-y">
            {browseQuery.isLoading ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading Drive folders...
              </div>
            ) : browseQuery.isError ? (
              <div className="h-full flex items-center justify-center p-4 text-sm text-destructive text-center">
                {(browseQuery.error as Error)?.message || 'Failed to browse Drive folders'}
              </div>
            ) : (browseQuery.data?.folders ?? []).length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                No subfolders found here.
              </div>
            ) : (
              browseQuery.data!.folders.map((folder) => {
                const isSelected = selectedFolders.has(folder.id);
                return (
                  <div
                    key={folder.id}
                    className={cn(
                      'flex items-center justify-between px-3 py-2.5 text-sm hover:bg-muted/40 transition-colors',
                      isSelected && 'bg-primary/5',
                    )}
                  >
                    <button
                      type="button"
                      className="flex items-center gap-2.5 flex-1 text-left min-w-0"
                      onClick={() =>
                        setBreadcrumbs([...breadcrumbs, { id: folder.id, name: folder.name }])
                      }
                    >
                      <Folder className="h-4 w-4 text-amber-500 shrink-0" />
                      <span className="truncate font-medium">{folder.name}</span>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        variant={folder.isLinked ? 'secondary' : isSelected ? 'default' : 'outline'}
                        disabled={folder.isLinked}
                        onClick={() => toggleSelect(folder)}
                      >
                        {folder.isLinked ? (
                          'Linked'
                        ) : isSelected ? (
                          <>
                            <Check className="h-3.5 w-3.5" /> Selected
                          </>
                        ) : (
                          'Select'
                        )}
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">
                {selectedFolders.size} selected
              </span>
              {contributableSpaces.length > 0 && (
                <select
                  className="h-8 rounded-lg border bg-background px-2 text-xs"
                  value={targetSpaceId}
                  onChange={(e) => setTargetSpaceId(e.target.value)}
                >
                  <option value="">Save as: Private</option>
                  {contributableSpaces.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      Share in: {sp.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={selectedFolders.size === 0 || linkMutation.isPending}
                onClick={() => linkMutation.mutate()}
              >
                {linkMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                Link Selected Folders
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
