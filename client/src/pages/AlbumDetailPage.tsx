import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowLeftRight, Edit3, Loader2, Trash2 } from 'lucide-react';
import { MediaViewerModal } from '@/components/viewer/MediaViewerModal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import type { MediaFileItem } from '@/types';

interface AlbumDetailResponse {
  album: {
    id: string;
    title: string;
    description?: string;
    itemCount: number;
  };
  items: MediaFileItem[];
}

export function AlbumDetailPage() {
  const { albumId } = useParams();
  const queryClient = useQueryClient();
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [newTitle, setNewTitle] = useState('');

  const detailQuery = useQuery({
    queryKey: ['album-detail', albumId],
    enabled: Boolean(albumId),
    queryFn: () => apiFetch<AlbumDetailResponse>(`/api/albums/${albumId}`),
  });

  const renameMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/albums/${albumId}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: newTitle }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['album-detail', albumId] });
      queryClient.invalidateQueries({ queryKey: ['albums'] });
      setRenaming(false);
    },
  });

  const removeItemMutation = useMutation({
    mutationFn: (mediaId: string) =>
      apiFetch(`/api/albums/${albumId}/items/${mediaId}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['album-detail', albumId] });
      queryClient.invalidateQueries({ queryKey: ['albums'] });
    },
  });

  const reorderMutation = useMutation({
    mutationFn: (mediaIds: string[]) =>
      apiFetch(`/api/albums/${albumId}/reorder`, {
        method: 'PATCH',
        body: JSON.stringify({ mediaIds }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['album-detail', albumId] });
    },
  });

  const favoriteMutation = useMutation({
    mutationFn: (mediaId: string) =>
      apiFetch(`/api/favorites/${mediaId}/toggle`, { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['album-detail', albumId] });
    },
  });

  if (detailQuery.isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground py-12">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading album...
      </div>
    );
  }

  const album = detailQuery.data?.album;
  const items = detailQuery.data?.items ?? [];
  if (!album) return null;

  const swapWithPrev = (idx: number) => {
    if (idx <= 0) return;
    const ids = items.map((i) => i.id);
    [ids[idx - 1], ids[idx]] = [ids[idx], ids[idx - 1]];
    reorderMutation.mutate(ids);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button asChild variant="ghost" size="icon">
            <Link to="/albums">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          {renaming ? (
            <div className="flex items-center gap-2">
              <Input
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="h-8 w-56"
              />
              <Button size="sm" onClick={() => renameMutation.mutate()}>
                Save
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setRenaming(false)}>
                Cancel
              </Button>
            </div>
          ) : (
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight">{album.title}</h1>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  onClick={() => {
                    setNewTitle(album.title);
                    setRenaming(true);
                  }}
                >
                  <Edit3 className="h-3.5 w-3.5" />
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                {items.length} {items.length === 1 ? 'item' : 'items'}
                {album.description ? ` · ${album.description}` : ''}
              </p>
            </div>
          )}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="rounded-xl border p-12 text-center text-sm text-muted-foreground">
          This album is empty. Open any photo in the full-screen viewer and click the{' '}
          <strong>Add to album</strong> icon to include it here.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-2.5">
          {items.map((item, idx) => (
            <div
              key={item.id}
              onClick={() => setViewerIndex(idx)}
              className="group relative aspect-square rounded-xl overflow-hidden bg-muted cursor-pointer"
            >
              <img
                src={`/api/media/${item.id}/thumbnail`}
                alt={item.fileName}
                className="h-full w-full object-cover"
              />
              <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                {idx > 0 && (
                  <button
                    type="button"
                    title="Move earlier"
                    onClick={(e) => {
                      e.stopPropagation();
                      swapWithPrev(idx);
                    }}
                    className="rounded-full bg-black/60 p-1.5 text-white hover:bg-black/80"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  title="Remove from album"
                  onClick={(e) => {
                    e.stopPropagation();
                    removeItemMutation.mutate(item.id);
                  }}
                  className="rounded-full bg-black/60 p-1.5 text-white hover:bg-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <MediaViewerModal
        items={items}
        currentIndex={viewerIndex}
        onClose={() => setViewerIndex(null)}
        onNavigate={(next) => setViewerIndex(next)}
        onToggleFavorite={(id) => favoriteMutation.mutate(id)}
      />
    </div>
  );
}
