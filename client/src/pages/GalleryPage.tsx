import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpDown,
  Check,
  CheckSquare,
  FolderPlus,
  Heart,
  Images,
  Loader2,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  countActiveAdvancedFilters,
  DEFAULT_FILTERS,
  type FacetOptions,
  SearchFilterBar,
  type SearchFilters,
} from '@/components/gallery/SearchFilterBar';
import { TimelineGallery, type TimelineNavYear } from '@/components/gallery/TimelineGallery';
import { YearlyAlbumsShelf } from '@/components/gallery/YearlyAlbumsShelf';
import type { YearAlbumSummary } from '@/components/gallery/yearBookTypes';
import type { MemoriesResponse } from '@/components/memories/types';
import { MediaViewerModal } from '@/components/viewer/MediaViewerModal';

const YearlyAlbumBookModal = lazy(() =>
  import('@/components/gallery/YearlyAlbumBookModal').then((m) => ({
    default: m.YearlyAlbumBookModal,
  })),
);
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useSpace } from '@/context/SpaceContext';
import { apiFetch, ApiError } from '@/lib/api';
import type { LinkedFolder, MediaFileItem, SharedFolderSummary } from '@/types';

interface AlbumSummary {
  id: string;
  title: string;
  itemCount: number;
}

interface MediaListResponse {
  items: MediaFileItem[];
  pagination: { page: number; limit: number; total: number; hasMore: boolean; nextCursor?: string };
  timelineNav?: TimelineNavYear[];
}

export function GalleryPage({
  view = 'all',
  title = 'All Photos',
}: {
  view?: 'all' | 'timeline' | 'videos' | 'favorites' | 'recently-added' | 'folder';
  title?: string;
}) {
  const { folderId: routeFolderId } = useParams();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { activeSpaceId, activeSpace } = useSpace();

  const [filters, setFilters] = useState<SearchFilters>(() => ({
    ...DEFAULT_FILTERS,
    q: searchParams.get('q') || '',
    folderId: routeFolderId || '',
    mediaType: view === 'videos' ? 'video' : '',
    favoritesOnly: view === 'favorites',
  }));
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [activeYearBook, setActiveYearBook] = useState<YearAlbumSummary | null>(null);
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [pendingJump, setPendingJump] = useState<{ year: number; month?: number } | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [albumMenuOpen, setAlbumMenuOpen] = useState(false);
  const [showNewAlbumForm, setShowNewAlbumForm] = useState(false);
  const [newAlbumTitle, setNewAlbumTitle] = useState('');
  const [actionBanner, setActionBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const albumMenuRef = useRef<HTMLDivElement | null>(null);
  const prevRouteFolderRef = useRef<string | undefined>(routeFolderId);
  const [debouncedQ, setDebouncedQ] = useState(filters.q);
  const [debouncedLocation, setDebouncedLocation] = useState(filters.location);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(filters.q), 220);
    return () => window.clearTimeout(t);
  }, [filters.q]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedLocation(filters.location), 220);
    return () => window.clearTimeout(t);
  }, [filters.location]);

  useEffect(() => {
    if (!albumMenuOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (albumMenuRef.current && !albumMenuRef.current.contains(e.target as Node)) {
        setAlbumMenuOpen(false);
        setShowNewAlbumForm(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [albumMenuOpen]);

  useEffect(() => {
    const qParam = searchParams.get('q') || '';
    const wasFolderRoute = Boolean(prevRouteFolderRef.current);
    prevRouteFolderRef.current = routeFolderId;
    setFilters((prev) => ({
      ...prev,
      q: qParam,
      folderId: routeFolderId ? routeFolderId : wasFolderRoute ? '' : prev.folderId,
      mediaType: view === 'videos' ? 'video' : '',
      favoritesOnly: view === 'favorites',
    }));
    setSelectionMode(false);
    setSelectedIds(new Set());
  }, [searchParams, routeFolderId, view]);

  useEffect(() => {
    setSelectionMode(false);
    setSelectedIds(new Set());
  }, [activeSpaceId]);

  const foldersQuery = useQuery({
    queryKey: ['folders', activeSpaceId],
    queryFn: () =>
      apiFetch<{ folders: LinkedFolder[]; sharedFolders?: SharedFolderSummary[] }>(
        activeSpaceId ? `/api/folders?spaceId=${activeSpaceId}` : '/api/folders',
      ),
  });

  const facetsQuery = useQuery({
    queryKey: ['media-facets', activeSpaceId],
    queryFn: () =>
      apiFetch<FacetOptions>(
        activeSpaceId ? `/api/media/facets?spaceId=${activeSpaceId}` : '/api/media/facets',
      ),
  });

  const effectiveFilters = useMemo(
    () => ({ ...filters, q: debouncedQ, location: debouncedLocation }),
    [filters, debouncedQ, debouncedLocation],
  );

  const isSearchActive = Boolean(
    effectiveFilters.q.trim() ||
    effectiveFilters.year ||
    effectiveFilters.month ||
    effectiveFilters.startDate ||
    effectiveFilters.endDate ||
    effectiveFilters.location.trim() ||
    effectiveFilters.cameraModel ||
    effectiveFilters.format ||
    (effectiveFilters.mediaType && view !== 'videos') ||
    (effectiveFilters.folderId && view !== 'folder') ||
    (effectiveFilters.favoritesOnly && view !== 'favorites'),
  );

  const apiView = view === 'timeline' ? 'all' : view;

  const mediaQuery = useInfiniteQuery({
    queryKey: ['media-gallery', apiView, activeSpaceId, routeFolderId, effectiveFilters, isSearchActive],
    initialPageParam: { page: 1, cursor: undefined as string | undefined },
    placeholderData: keepPreviousData,
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams({
        page: String(pageParam.page),
        limit: '60',
        sort: effectiveFilters.sort,
      });
      if (pageParam.cursor) params.set('cursor', pageParam.cursor);
      if (activeSpaceId) params.set('spaceId', activeSpaceId);

      if (isSearchActive) {
        if (effectiveFilters.q.trim()) params.set('q', effectiveFilters.q.trim());
        if (effectiveFilters.year) params.set('year', effectiveFilters.year);
        if (effectiveFilters.month) params.set('month', effectiveFilters.month);
        if (effectiveFilters.startDate) params.set('startDate', effectiveFilters.startDate);
        if (effectiveFilters.endDate) params.set('endDate', effectiveFilters.endDate);
        if (effectiveFilters.location.trim()) params.set('location', effectiveFilters.location.trim());
        if (effectiveFilters.cameraModel) params.set('cameraModel', effectiveFilters.cameraModel);
        if (effectiveFilters.format) params.set('format', effectiveFilters.format);
        if (effectiveFilters.mediaType) params.set('mediaType', effectiveFilters.mediaType);
        if (effectiveFilters.folderId) params.set('folderId', effectiveFilters.folderId);
        if (effectiveFilters.favoritesOnly) params.set('favoritesOnly', 'true');
        return apiFetch<MediaListResponse>(`/api/media/search?${params.toString()}`);
      }

      params.set('view', apiView);
      if (routeFolderId) params.set('folderId', routeFolderId);
      return apiFetch<MediaListResponse>(`/api/media/timeline?${params.toString()}`);
    },
    getNextPageParam: (lastPage) =>
      lastPage.pagination.hasMore
        ? { page: lastPage.pagination.page + 1, cursor: lastPage.pagination.nextCursor }
        : undefined,
  });

  const favoriteMutation = useMutation({
    mutationFn: (mediaId: string) =>
      apiFetch<{ isFavorite: boolean }>(`/api/favorites/${mediaId}/toggle`, { method: 'POST' }),
    onSuccess: () => {
      setErrorBanner(null);
      queryClient.invalidateQueries({ queryKey: ['media-gallery'] });
    },
    onError: (err) => {
      setErrorBanner(err instanceof ApiError ? err.message : 'Failed to update favorite status.');
    },
  });

  const showYearlyShelf = view === 'timeline' && !isSearchActive;

  const yearlyMemoriesQuery = useQuery({
    queryKey: ['memories', activeSpaceId],
    enabled: showYearlyShelf,
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
    queryFn: () => {
      const now = new Date();
      const params = new URLSearchParams({
        month: String(now.getMonth() + 1),
        day: String(now.getDate()),
      });
      if (activeSpaceId) params.set('spaceId', activeSpaceId);
      return apiFetch<MemoriesResponse>(`/api/media/memories?${params.toString()}`);
    },
  });

  const yearAlbums = useMemo<YearAlbumSummary[]>(() => {
    const list = yearlyMemoriesQuery.data?.memories ?? [];
    return list
      .filter((m) => m.kind === 'year')
      .map((m) => ({
        year: m.year,
        count: m.count,
        coverId: m.coverId,
        previewIds: m.previewIds,
      }));
  }, [yearlyMemoriesQuery.data?.memories]);

  const albumsQuery = useQuery({
    queryKey: ['albums', activeSpaceId],
    enabled: albumMenuOpen || selectionMode,
    queryFn: () =>
      apiFetch<{ albums: AlbumSummary[] }>(
        activeSpaceId ? `/api/albums?spaceId=${activeSpaceId}` : '/api/albums',
      ),
  });

  const batchFavoriteMutation = useMutation({
    mutationFn: ({ mediaIds, favorite }: { mediaIds: string[]; favorite: boolean }) =>
      apiFetch<{ ok: boolean; count: number; favorite: boolean }>('/api/favorites/batch', {
        method: 'POST',
        body: JSON.stringify({ mediaIds, favorite }),
      }),
    onSuccess: (res) => {
      setErrorBanner(null);
      queryClient.invalidateQueries({ queryKey: ['media-gallery'] });
      setSelectionMode(false);
      setSelectedIds(new Set());
      setActionBanner(
        res.favorite
          ? `Added ${res.count} ${res.count === 1 ? 'item' : 'items'} to Favorites.`
          : `Removed ${res.count} ${res.count === 1 ? 'item' : 'items'} from Favorites.`,
      );
    },
    onError: (err) => {
      setErrorBanner(err instanceof ApiError ? err.message : 'Failed to update favorites.');
    },
  });

  const batchAddToAlbumMutation = useMutation({
    mutationFn: async ({
      albumId,
      albumTitle,
      mediaIds,
    }: {
      albumId: string;
      albumTitle: string;
      mediaIds: string[];
    }) => {
      await apiFetch(`/api/albums/${albumId}/items`, {
        method: 'POST',
        body: JSON.stringify({ mediaIds }),
      });
      return { albumTitle, count: mediaIds.length };
    },
    onSuccess: (res) => {
      setErrorBanner(null);
      queryClient.invalidateQueries({ queryKey: ['albums'] });
      queryClient.invalidateQueries({ queryKey: ['album-detail'] });
      setAlbumMenuOpen(false);
      setShowNewAlbumForm(false);
      setSelectionMode(false);
      setSelectedIds(new Set());
      setActionBanner(
        `Added ${res.count} ${res.count === 1 ? 'item' : 'items'} to "${res.albumTitle}".`,
      );
    },
    onError: (err) => {
      setErrorBanner(err instanceof ApiError ? err.message : 'Failed to add items to album.');
    },
  });

  const createAndAddAlbumMutation = useMutation({
    mutationFn: async ({ title: albumTitle, mediaIds }: { title: string; mediaIds: string[] }) => {
      const created = await apiFetch<{ album: { id: string; title: string } }>('/api/albums', {
        method: 'POST',
        body: JSON.stringify({
          title: albumTitle,
          spaceId: activeSpaceId || null,
        }),
      });
      await apiFetch(`/api/albums/${created.album.id}/items`, {
        method: 'POST',
        body: JSON.stringify({ mediaIds }),
      });
      return { albumTitle: created.album.title, count: mediaIds.length };
    },
    onSuccess: (res) => {
      setErrorBanner(null);
      queryClient.invalidateQueries({ queryKey: ['albums'] });
      setNewAlbumTitle('');
      setAlbumMenuOpen(false);
      setShowNewAlbumForm(false);
      setSelectionMode(false);
      setSelectedIds(new Set());
      setActionBanner(
        `Created "${res.albumTitle}" and added ${res.count} ${res.count === 1 ? 'item' : 'items'}.`,
      );
    },
    onError: (err) => {
      setErrorBanner(err instanceof ApiError ? err.message : 'Failed to create album.');
    },
  });

  const allItems = useMemo(
    () => mediaQuery.data?.pages.flatMap((p) => p.items) ?? [],
    [mediaQuery.data],
  );

  // Keep viewerIndex valid if list shrinks (e.g. unfavoriting inside Favorites view)
  useEffect(() => {
    if (viewerIndex === null) return;
    if (allItems.length === 0) {
      setViewerIndex(null);
    } else if (viewerIndex >= allItems.length) {
      setViewerIndex(allItems.length - 1);
    }
  }, [viewerIndex, allItems.length]);

  useEffect(() => {
    setPendingJump(null);
  }, [activeSpaceId, routeFolderId, filters.sort, isSearchActive]);

  // Automatically fetch subsequent pages until a pending Jump To target is loaded in All Photos
  useEffect(() => {
    if (!pendingJump || pendingJump.year === 0) return;
    if (mediaQuery.isFetchingNextPage) return;
    if (mediaQuery.hasNextPage) {
      void mediaQuery.fetchNextPage();
    } else {
      setPendingJump(null);
    }
  }, [pendingJump, mediaQuery.hasNextPage, mediaQuery.isFetchingNextPage, mediaQuery.fetchNextPage]);
  const timelineNav = mediaQuery.data?.pages[0]?.timelineNav;
  const totalCount = mediaQuery.data?.pages[0]?.pagination.total ?? 0;

  const folderOptions: LinkedFolder[] = activeSpaceId
    ? (foldersQuery.data?.sharedFolders ?? []).map((sf) => ({
      id: sf.id,
      googleAccountId: '',
      driveFolderId: '',
      driveFolderName: sf.driveFolderName,
      displayLabel: `${sf.displayLabel} (${sf.isMine ? 'You' : sf.ownerName})`,
      syncEnabled: true,
      syncStatus: sf.syncStatus as LinkedFolder['syncStatus'],
      imageCount: sf.imageCount,
      videoCount: sf.videoCount,
      linkedAt: '',
    }))
    : (foldersQuery.data?.folders ?? []);

  const activeAdvancedCount = countActiveAdvancedFilters({
    ...filters,
    mediaType: view === 'videos' ? '' : filters.mediaType,
    folderId: view === 'folder' ? '' : filters.folderId,
    favoritesOnly: view === 'favorites' ? false : filters.favoritesOnly,
  });

  const selectedList = Array.from(selectedIds);
  const allLoadedSelected =
    allItems.length > 0 && allItems.every((item) => selectedIds.has(item.id));

  const toggleSelectItem = useCallback((mediaId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(mediaId)) {
        next.delete(mediaId);
      } else {
        next.add(mediaId);
      }
      return next;
    });
  }, []);

  const toggleDayItems = useCallback((dayMediaIds: string[]) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const everySelected = dayMediaIds.every((id) => next.has(id));
      for (const id of dayMediaIds) {
        if (everySelected) {
          next.delete(id);
        } else {
          next.add(id);
        }
      }
      return next;
    });
  }, []);

  const handleLoadMore = useCallback(() => {
    void mediaQuery.fetchNextPage();
  }, [mediaQuery.fetchNextPage]);

  const handleSelectMedia = useCallback((idx: number) => {
    setViewerIndex(idx);
  }, []);

  const handleStartJump = useCallback((yr: number, mo?: number) => {
    setPendingJump(yr > 0 ? { year: yr, month: mo } : null);
  }, []);

  const toggleSelectAllLoaded = () => {
    if (allLoadedSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(allItems.map((i) => i.id)));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-romantic text-3xl sm:text-4xl font-semibold tracking-tight">
            {title}
            {activeSpace ? ` · ${activeSpace.name}` : ''}
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5 flex items-center gap-2">
            <span>
              {totalCount} {totalCount === 1 ? 'item' : 'items'}
              {activeSpace ? ` in ${activeSpace.name}` : ''}
            </span>
            {mediaQuery.isFetching && !mediaQuery.isLoading && !mediaQuery.isFetchingNextPage && (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {allItems.length > 0 && (
            <Button
              type="button"
              variant={selectionMode ? 'default' : 'outline'}
              size="sm"
              className="rounded-full"
              onClick={() => {
                setActionBanner(null);
                if (selectionMode) {
                  setSelectionMode(false);
                  setAlbumMenuOpen(false);
                  setShowNewAlbumForm(false);
                  setSelectedIds(new Set());
                } else {
                  setSelectionMode(true);
                }
              }}
            >
              <CheckSquare className="h-3.5 w-3.5" />
              <span>{selectionMode ? 'Done' : 'Select'}</span>
            </Button>
          )}

          <Button
            type="button"
            variant={filtersExpanded || activeAdvancedCount > 0 ? 'secondary' : 'outline'}
            size="sm"
            className="rounded-full"
            onClick={() => setFiltersExpanded((v) => !v)}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Filters</span>
            {activeAdvancedCount > 0 && <span>({activeAdvancedCount})</span>}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-full"
            onClick={() =>
              setFilters((prev) => ({
                ...prev,
                sort: prev.sort === 'desc' ? 'asc' : 'desc',
              }))
            }
          >
            <ArrowUpDown className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">
              {filters.sort === 'desc' ? 'Newest' : 'Oldest'}
            </span>
          </Button>

          {activeAdvancedCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="rounded-full"
              onClick={() =>
                setFilters({
                  ...DEFAULT_FILTERS,
                  folderId: routeFolderId || '',
                  mediaType: view === 'videos' ? 'video' : '',
                  favoritesOnly: view === 'favorites',
                  sort: filters.sort,
                })
              }
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Reset</span>
            </Button>
          )}
        </div>
      </div>

      {actionBanner && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs sm:text-sm text-emerald-700 dark:text-emerald-300">
          <div className="flex items-center gap-2">
            <Check className="h-4 w-4 shrink-0" />
            <span>{actionBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            className="text-current/70 hover:text-current"
            aria-label="Dismiss"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {errorBanner && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2 text-xs sm:text-sm text-destructive">
          <span>{errorBanner}</span>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="text-current/70 hover:text-current"
            aria-label="Dismiss error"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {selectionMode && (
        <div
          style={{ top: 'calc(4.25rem + env(safe-area-inset-top))' }}
          className="sticky z-20 flex flex-wrap items-center justify-between gap-2 rounded-2xl border bg-background/95 backdrop-blur-md px-3.5 py-2.5 shadow-md"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs sm:text-sm font-semibold px-1">
              {selectedList.length} selected
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 rounded-full text-xs"
              onClick={toggleSelectAllLoaded}
            >
              {allLoadedSelected ? 'Deselect All' : 'Select All'}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 rounded-full text-xs"
              onClick={() => {
                setSelectionMode(false);
                setAlbumMenuOpen(false);
                setShowNewAlbumForm(false);
                setSelectedIds(new Set());
              }}
            >
              Cancel
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 rounded-full text-xs"
              disabled={selectedList.length === 0 || batchFavoriteMutation.isPending}
              onClick={() =>
                batchFavoriteMutation.mutate({
                  mediaIds: selectedList,
                  favorite: view !== 'favorites',
                })
              }
            >
              <Heart
                className={
                  view !== 'favorites'
                    ? 'h-3.5 w-3.5 text-rose-500 fill-rose-500'
                    : 'h-3.5 w-3.5'
                }
              />
              <span>{view === 'favorites' ? 'Unfavorite' : 'Favorite'}</span>
            </Button>

            <div className="relative" ref={albumMenuRef}>
              <Button
                type="button"
                size="sm"
                className="h-8 rounded-full text-xs"
                disabled={selectedList.length === 0}
                aria-expanded={albumMenuOpen}
                onClick={() => {
                  setAlbumMenuOpen((v) => !v);
                  setShowNewAlbumForm(false);
                }}
              >
                <FolderPlus className="h-3.5 w-3.5" />
                <span>Add to Album</span>
              </Button>

              {albumMenuOpen && (
                <div className="absolute right-0 top-full mt-2 w-72 sm:w-80 rounded-2xl border bg-popover text-popover-foreground p-2.5 shadow-2xl z-30 space-y-2">
                  <div className="flex items-center justify-between px-1.5 py-0.5">
                    <span className="text-xs font-semibold">
                      Add {selectedList.length} {selectedList.length === 1 ? 'item' : 'items'} to album
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setAlbumMenuOpen(false);
                        setShowNewAlbumForm(false);
                      }}
                      className="text-muted-foreground hover:text-foreground p-0.5"
                      aria-label="Close album menu"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {albumsQuery.isLoading ? (
                    <div className="flex items-center gap-2 px-2 py-3 text-xs text-muted-foreground">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Loading albums...
                    </div>
                  ) : (albumsQuery.data?.albums ?? []).length === 0 ? (
                    <div className="px-2 py-2 text-xs text-muted-foreground">
                      No albums yet. Create one below.
                    </div>
                  ) : (
                    <div className="max-h-56 overflow-y-auto space-y-1">
                      {albumsQuery.data!.albums.map((alb) => (
                        <button
                          key={alb.id}
                          type="button"
                          disabled={batchAddToAlbumMutation.isPending}
                          onClick={() =>
                            batchAddToAlbumMutation.mutate({
                              albumId: alb.id,
                              albumTitle: alb.title,
                              mediaIds: selectedList,
                            })
                          }
                          className="w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm hover:bg-accent active:bg-accent/80 transition-colors"
                        >
                          <span className="font-medium truncate">{alb.title}</span>
                          <span className="text-xs text-muted-foreground shrink-0">
                            {alb.itemCount} {alb.itemCount === 1 ? 'item' : 'items'}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="border-t pt-2">
                    {!showNewAlbumForm ? (
                      <button
                        type="button"
                        onClick={() => setShowNewAlbumForm(true)}
                        className="w-full flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-primary hover:bg-accent transition-colors"
                      >
                        <Plus className="h-4 w-4" />
                        <span>New Album</span>
                      </button>
                    ) : (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!newAlbumTitle.trim() || selectedList.length === 0) return;
                          createAndAddAlbumMutation.mutate({
                            title: newAlbumTitle.trim(),
                            mediaIds: selectedList,
                          });
                        }}
                        className="flex items-center gap-1.5"
                      >
                        <Input
                          value={newAlbumTitle}
                          onChange={(e) => setNewAlbumTitle(e.target.value)}
                          placeholder="New album name..."
                          className="h-9 flex-1"
                          required
                        />
                        <Button
                          type="submit"
                          size="sm"
                          disabled={
                            !newAlbumTitle.trim() ||
                            selectedList.length === 0 ||
                            createAndAddAlbumMutation.isPending
                          }
                        >
                          {createAndAddAlbumMutation.isPending ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            'Add'
                          )}
                        </Button>
                      </form>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <SearchFilterBar
        filters={filters}
        onChange={setFilters}
        facets={facetsQuery.data}
        folders={folderOptions}
        expanded={filtersExpanded}
      />

      {mediaQuery.isLoading && allItems.length === 0 ? (
        <div className="flex items-center justify-center py-20 gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
          Loading your gallery...
        </div>
      ) : mediaQuery.isError ? (
        <Card>
          <CardContent className="py-16 text-center space-y-3">
            <div className="text-base font-medium text-destructive">Unable to load gallery</div>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              {mediaQuery.error instanceof ApiError
                ? mediaQuery.error.message
                : 'A network or server error occurred while loading your photos.'}
            </p>
            <Button type="button" size="sm" onClick={() => mediaQuery.refetch()}>
              Retry
            </Button>
          </CardContent>
        </Card>
      ) : allItems.length === 0 ? (
        <Card>
          <CardContent className="py-16 text-center space-y-3">
            <Images className="h-10 w-10 mx-auto text-muted-foreground" />
            <div className="text-base font-medium">No photos or videos match this view</div>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              {(foldersQuery.data?.folders ?? []).length === 0
                ? 'Connect a Google account, link one or more Google Drive folders, and run a sync to populate your gallery.'
                : 'Try adjusting your search filters or trigger a folder synchronization.'}
            </p>
            <Button asChild size="sm">
              <Link to="/folders">
                <FolderPlus className="h-4 w-4" />
                Manage Linked Folders
              </Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {showYearlyShelf && (
            <YearlyAlbumsShelf
              years={yearAlbums}
              isLoading={yearlyMemoriesQuery.isLoading && yearAlbums.length === 0}
              onOpenYear={setActiveYearBook}
            />
          )}
          <TimelineGallery
            items={allItems}
            timelineNav={timelineNav}
            hasMore={mediaQuery.hasNextPage}
            isFetchingMore={mediaQuery.isFetchingNextPage}
            selectionMode={selectionMode}
            selectedIds={selectedIds}
            onLoadMore={handleLoadMore}
            onSelectMedia={handleSelectMedia}
            onToggleSelect={toggleSelectItem}
            onToggleDaySelect={toggleDayItems}
            pendingJump={pendingJump}
            onStartJump={handleStartJump}
          />
        </div>
      )}

      {activeYearBook && (
        <Suspense fallback={null}>
          <YearlyAlbumBookModal
            album={activeYearBook}
            availableYears={yearAlbums}
            onSelectYear={setActiveYearBook}
            onJumpToTimelineYear={(year) => handleStartJump(year)}
            onClose={() => setActiveYearBook(null)}
          />
        </Suspense>
      )}

      <MediaViewerModal
        items={allItems}
        currentIndex={viewerIndex}
        onClose={() => setViewerIndex(null)}
        onNavigate={(nextIdx) => setViewerIndex(nextIdx)}
        onToggleFavorite={(id) => favoriteMutation.mutate(id)}
      />
    </div>
  );
}
