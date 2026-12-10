import React, { Suspense, lazy, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderOpen, Loader2, Plus } from 'lucide-react';
import { AlbumsBookshelfView, type BookOriginRect } from '@/components/albums/AlbumsBookshelfView';
import type { CustomAlbumBookInput } from '@/components/gallery/YearlyAlbumBookModal';

import { preloadBookModal } from '@/components/gallery/preloadBookModal';

const YearlyAlbumBookModal = lazy(() =>
  preloadBookModal().then((m) => ({
    default: m.YearlyAlbumBookModal,
  })),
);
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
  useEffect(() => {
    void preloadBookModal();
  }, []);

  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeSpaceId, activeSpace } = useSpace();
  const [createOpen, setCreateOpen] = useState(false);
  const [activeBook, setActiveBook] = useState<{
    album: CustomAlbumBookInput;
    originRect?: BookOriginRect;
  } | null>(null);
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
          <h1 className="font-romantic text-3xl sm:text-4xl font-semibold tracking-tight">
            Albums{activeSpace ? ` · ${activeSpace.name}` : ''}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Curated collections from your Google Drive library.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)} className="rounded-full">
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
        <AlbumsBookshelfView
          albums={albums}
          onOpenBook={(album, originRect) => setActiveBook({ album, originRect })}
          onManageAlbum={(id) => navigate(`/albums/${id}`)}
          onDeleteAlbum={(id) => deleteMutation.mutate(id)}
        />
      )}

      {activeBook && (
        <Suspense fallback={null}>
          <YearlyAlbumBookModal
            customAlbum={activeBook.album}
            originRect={activeBook.originRect}
            onClose={() => setActiveBook(null)}
          />
        </Suspense>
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
