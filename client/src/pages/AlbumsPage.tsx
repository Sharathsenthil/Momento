import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderOpen, Loader2, Plus, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useSpace } from '@/context/SpaceContext';
import { apiFetch, ApiError } from '@/lib/api';

interface AlbumCard {
  id: string;
  title: string;
  description?: string;
  coverMediaId?: string;
  itemCount: number;
  isAutoSynced?: boolean;
  updatedAt: string;
}

export function AlbumsPage() {
  const queryClient = useQueryClient();
  const { activeSpaceId, activeSpace } = useSpace();
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const syncStatusQuery = useQuery({
    queryKey: ['sync-status'],
    queryFn: () => apiFetch<{ isSyncing: boolean }>('/api/sync/status'),
    refetchInterval: (query) => (query.state.data?.isSyncing ? 2500 : 30_000),
  });
  const isSyncing = syncStatusQuery.data?.isSyncing ?? false;

  const albumsQuery = useQuery({
    queryKey: ['albums', activeSpaceId],
    placeholderData: keepPreviousData,
    queryFn: () =>
      apiFetch<{ albums: AlbumCard[] }>(
        activeSpaceId ? `/api/albums?spaceId=${activeSpaceId}` : '/api/albums',
      ),
    refetchInterval: isSyncing ? 4000 : false,
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/albums', {
        method: 'POST',
        body: JSON.stringify({ title, description, spaceId: activeSpaceId || null }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['albums'] });
      setTitle('');
      setDescription('');
      setCreateOpen(false);
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to create album.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/albums/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['albums'] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to delete album.');
    },
  });

  const albums = albumsQuery.data?.albums ?? [];

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    createMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
            Albums{activeSpace ? ` · ${activeSpace.name}` : ''}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Virtual albums referencing your Google Drive photos without duplicating original files.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          New Album
        </Button>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm text-destructive">
          {errorMsg}
        </div>
      )}

      {albumsQuery.isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground py-8">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading albums...
        </div>
      ) : albumsQuery.isError ? (
        <Card>
          <CardContent className="py-12 text-center space-y-3">
            <div className="text-base font-medium text-destructive">Unable to load albums</div>
            <Button size="sm" onClick={() => albumsQuery.refetch()}>
              Retry
            </Button>
          </CardContent>
        </Card>
      ) : albums.length === 0 ? (
        <Card>
          <CardContent className="py-14 text-center space-y-3">
            <FolderOpen className="h-10 w-10 mx-auto text-muted-foreground" />
            <div className="text-base font-medium">No albums yet</div>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              Organize memories into virtual albums like Family, Trips, College, or Birthdays.
            </p>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Create Your First Album
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {albums.map((album) => (
            <Card key={album.id} className="overflow-hidden group">
              <Link to={`/albums/${album.id}`} className="block">
                <div className="aspect-[4/3] bg-muted relative overflow-hidden">
                  {album.coverMediaId ? (
                    <img
                      src={`/api/media/${album.coverMediaId}/thumbnail`}
                      alt={album.title}
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                    />
                  ) : (
                    <div className="h-full w-full flex items-center justify-center text-muted-foreground">
                      <FolderOpen className="h-10 w-10" />
                    </div>
                  )}
                </div>
              </Link>
              <CardContent className="p-3.5 flex items-start justify-between gap-2">
                <Link to={`/albums/${album.id}`} className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-medium truncate">{album.title}</span>
                    {album.isAutoSynced && (
                      <Badge variant="secondary" className="text-[10px] px-1.5 py-0 shrink-0">
                        Folder
                      </Badge>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {album.itemCount} {album.itemCount === 1 ? 'item' : 'items'}
                  </div>
                </Link>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-muted-foreground hover:text-destructive shrink-0"
                  onClick={() => deleteMutation.mutate(album.id)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Virtual Album</DialogTitle>
            <DialogDescription>
              Create an album to group existing Drive photos and videos.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">Album Title</label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Trips 2025"
                required
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                Description (optional)
              </label>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Memories from Bangalore & Coorg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                Create Album
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
