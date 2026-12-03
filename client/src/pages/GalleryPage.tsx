import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpDown, FolderPlus, Images, Loader2, RotateCcw, SlidersHorizontal } from 'lucide-react';
import {
  countActiveAdvancedFilters,
  DEFAULT_FILTERS,
  type FacetOptions,
  SearchFilterBar,
  type SearchFilters,
} from '@/components/gallery/SearchFilterBar';
import { TimelineGallery, type TimelineNavYear } from '@/components/gallery/TimelineGallery';
import { MediaViewerModal } from '@/components/viewer/MediaViewerModal';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useSpace } from '@/context/SpaceContext';
import { apiFetch } from '@/lib/api';
import type { LinkedFolder, MediaFileItem, SharedFolderSummary } from '@/types';

interface MediaListResponse {
  items: MediaFileItem[];
  pagination: { page: number; limit: number; total: number; hasMore: boolean };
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
  const [filtersExpanded, setFiltersExpanded] = useState(false);

  useEffect(() => {
    const qParam = searchParams.get('q') || '';
    setFilters((prev) => ({
      ...prev,
      q: qParam,
      folderId: routeFolderId || prev.folderId,
      mediaType: view === 'videos' ? 'video' : '',
      favoritesOnly: view === 'favorites',
    }));
  }, [searchParams, routeFolderId, view]);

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

  const isSearchActive = Boolean(
    filters.q.trim() ||
    filters.year ||
    filters.month ||
    filters.startDate ||
    filters.endDate ||
    filters.location.trim() ||
    filters.cameraModel ||
    filters.format ||
    (filters.mediaType && view !== 'videos') ||
    (filters.folderId && view !== 'folder') ||
    (filters.favoritesOnly && view !== 'favorites'),
  );

  const apiView = view === 'timeline' ? 'all' : view;

  const mediaQuery = useInfiniteQuery({
    queryKey: ['media-gallery', apiView, activeSpaceId, routeFolderId, filters, isSearchActive],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams({
        page: String(pageParam),
        limit: '60',
        sort: filters.sort,
      });
      if (activeSpaceId) params.set('spaceId', activeSpaceId);

      if (isSearchActive) {
        if (filters.q.trim()) params.set('q', filters.q.trim());
        if (filters.year) params.set('year', filters.year);
        if (filters.month) params.set('month', filters.month);
        if (filters.startDate) params.set('startDate', filters.startDate);
        if (filters.endDate) params.set('endDate', filters.endDate);
        if (filters.location.trim()) params.set('location', filters.location.trim());
        if (filters.cameraModel) params.set('cameraModel', filters.cameraModel);
        if (filters.format) params.set('format', filters.format);
        if (filters.mediaType) params.set('mediaType', filters.mediaType);
        if (filters.folderId) params.set('folderId', filters.folderId);
        if (filters.favoritesOnly) params.set('favoritesOnly', 'true');
        return apiFetch<MediaListResponse>(`/api/media/search?${params.toString()}`);
      }

      params.set('view', apiView);
      if (routeFolderId) params.set('folderId', routeFolderId);
      return apiFetch<MediaListResponse>(`/api/media/timeline?${params.toString()}`);
    },
    getNextPageParam: (lastPage) =>
      lastPage.pagination.hasMore ? lastPage.pagination.page + 1 : undefined,
  });

  const favoriteMutation = useMutation({
    mutationFn: (mediaId: string) =>
      apiFetch<{ isFavorite: boolean }>(`/api/favorites/${mediaId}/toggle`, { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['media-gallery'] });
    },
  });

  const allItems = useMemo(
    () => mediaQuery.data?.pages.flatMap((p) => p.items) ?? [],
    [mediaQuery.data],
  );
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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
            {title}
            {activeSpace ? ` · ${activeSpace.name}` : ''}
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            {totalCount} {totalCount === 1 ? 'item' : 'items'}
            {activeSpace ? ` in ${activeSpace.name}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2">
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

      <SearchFilterBar
        filters={filters}
        onChange={setFilters}
        facets={facetsQuery.data}
        folders={folderOptions}
        expanded={filtersExpanded}
      />

      {mediaQuery.isLoading ? (
        <div className="flex items-center justify-center py-20 gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
          Loading your gallery...
        </div>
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
        <TimelineGallery
          items={allItems}
          timelineNav={timelineNav}
          hasMore={mediaQuery.hasNextPage}
          isFetchingMore={mediaQuery.isFetchingNextPage}
          onLoadMore={() => mediaQuery.fetchNextPage()}
          onSelectMedia={(idx) => setViewerIndex(idx)}
          onToggleFavorite={(id) => favoriteMutation.mutate(id)}
          onJumpToYearMonth={(yr, mo) =>
            setFilters((prev) => ({
              ...prev,
              year: String(yr),
              month: mo ? String(mo) : '',
            }))
          }
        />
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
