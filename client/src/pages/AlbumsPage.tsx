import React, { Suspense, lazy, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'motion/react';
import { BookOpen, FolderOpen, Loader2, Plus, Settings2, Trash2 } from 'lucide-react';
import { YearBookAnimatedCover } from '@/components/gallery/YearBookAnimatedCover';
import type { CustomAlbumBookInput } from '@/components/gallery/YearlyAlbumBookModal';

const YearlyAlbumBookModal = lazy(() =>
  import('@/components/gallery/YearlyAlbumBookModal').then((m) => ({
    default: m.YearlyAlbumBookModal,
  })),
);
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
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeSpaceId, activeSpace } = useSpace();
  const reducedMotion = useReducedMotion();
  const [createOpen, setCreateOpen] = useState(false);
  const [activeBook, setActiveBook] = useState<CustomAlbumBookInput | null>(null);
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
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5 sm:gap-6">
          {albums.map((album, idx) => {
            const titleSeed = album.title.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
            return (
              <motion.div
                key={album.id}
                initial={reducedMotion ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: Math.min(idx * 0.04, 0.25) }}
                whileHover={
                  reducedMotion
                    ? undefined
                    : { y: -6, rotateY: -12, scale: 1.02, transition: { type: 'spring', stiffness: 280, damping: 20 } }
                }
                style={{ transformStyle: 'preserve-3d', transformOrigin: 'left center', perspective: 1100 }}
                className="group relative"
              >
                {/* Layered paper pages peeking on the right edge */}
                <div
                  aria-hidden="true"
                  className="absolute inset-y-2 -right-1.5 w-2 rounded-r-md bg-stone-200 dark:bg-stone-700 border border-l-0 border-black/10 dark:border-white/10 transition-transform duration-300 group-hover:translate-x-1"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-y-3 -right-2.5 w-2 rounded-r-md bg-stone-100 dark:bg-stone-800 border border-l-0 border-black/10 dark:border-white/10 transition-transform duration-300 group-hover:translate-x-2"
                />

                <button
                  type="button"
                  onClick={() =>
                    setActiveBook({
                      id: album.id,
                      title: album.title,
                      description: album.description,
                      itemCount: album.itemCount,
                    })
                  }
                  className="relative block w-full aspect-[3/4] overflow-hidden rounded-r-xl rounded-l-[4px] border border-amber-200/20 shadow-md group-hover:romantic-glow transition-shadow text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  aria-label={`Open ${album.title} book`}
                >
                  <YearBookAnimatedCover
                    year={titleSeed}
                    count={album.itemCount}
                    title={album.title}
                    colorIndex={idx}
                    compact
                  />
                  <div className="absolute bottom-2.5 inset-x-0 flex justify-center pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity">
                    <span className="inline-flex items-center gap-1 rounded-full bg-black/55 backdrop-blur-sm px-2.5 py-0.5 text-[10px] text-amber-100">
                      <BookOpen className="h-2.5 w-2.5" />
                      Open Book
                    </span>
                  </div>
                </button>

                {/* Subtle top-right quick actions on hover */}
                <div className="absolute top-2 right-2 z-20 flex items-center gap-1 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                  <button
                    type="button"
                    title="Manage album photos"
                    aria-label={`Manage ${album.title} photos`}
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(`/albums/${album.id}`);
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/75 backdrop-blur-sm"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${album.title}`}
                    className="flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white hover:bg-rose-600 backdrop-blur-sm"
                    onClick={() => deleteMutation.mutate(album.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {album.isAutoSynced && (
                  <Badge
                    variant="secondary"
                    className="mt-1.5 text-[10px] px-1.5 py-0"
                  >
                    Folder
                  </Badge>
                )}
              </motion.div>
            );
          })}
        </div>
      )}

      {activeBook && (
        <Suspense fallback={null}>
          <YearlyAlbumBookModal
            customAlbum={activeBook}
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
