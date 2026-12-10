import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BookOriginRect } from '@/components/gallery/YearlyAlbumBookModal';
import type { YearAlbumSummary } from '@/components/gallery/yearBookTypes';

import { preloadBookModal } from '@/components/gallery/preloadBookModal';

const YearlyAlbumBookModal = lazy(() =>
  preloadBookModal().then((m) => ({
    default: m.YearlyAlbumBookModal,
  })),
);
import { MemoriesEmptyState } from '@/components/memories/MemoriesEmptyState';
import { YearlyAlbumsShelf } from '@/components/gallery/YearlyAlbumsShelf';
import { MemoriesHeader } from '@/components/memories/MemoriesHeader';
import { MemoryFilters } from '@/components/memories/MemoryFilters';
import { MemoryLoadingSkeleton } from '@/components/memories/MemoryLoadingSkeleton';
import { MonthsSection } from '@/components/memories/MonthsSection';
import { OnThisDaySection } from '@/components/memories/OnThisDaySection';
import { StoryPlayer } from '@/components/memories/StoryPlayer';
import { TripsSection } from '@/components/memories/TripsSection';
import { YearsSection } from '@/components/memories/YearsSection';
import {
  MONTH_NAMES,
  type MemoriesResponse,
  type MemoryCardData,
  type MemoryFilter,
  type OnThisDayGroup,
} from '@/components/memories/types';
import { MediaViewerModal } from '@/components/viewer/MediaViewerModal';
import { Button } from '@/components/ui/button';
import { useSpace } from '@/context/SpaceContext';
import { apiFetch } from '@/lib/api';
import type { MediaFileItem } from '@/types';

type ActiveStory =
  | { kind: 'items'; title: string; subtitle: string; items: MediaFileItem[] }
  | { kind: 'memory'; memory: MemoryCardData };

export function MemoriesPage() {
  useEffect(() => {
    void preloadBookModal();
  }, []);

  const queryClient = useQueryClient();
  const { activeSpaceId, activeSpace } = useSpace();
  const now = useMemo(() => new Date(), []);

  const [filter, setFilter] = useState<MemoryFilter>('all');
  const [story, setStory] = useState<ActiveStory | null>(null);
  const [viewerItems, setViewerItems] = useState<MediaFileItem[]>([]);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [activeYearBook, setActiveYearBook] = useState<{
    year: YearAlbumSummary;
    originRect?: BookOriginRect;
  } | null>(null);

  const memoriesQuery = useQuery({
    queryKey: ['memories', activeSpaceId],
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
    queryFn: () => {
      const params = new URLSearchParams({
        month: String(now.getMonth() + 1),
        day: String(now.getDate()),
      });
      if (activeSpaceId) params.set('spaceId', activeSpaceId);
      return apiFetch<MemoriesResponse>(`/api/media/memories?${params.toString()}`);
    },
  });

  // Story photos are fetched only when a memory card is opened (never for the whole library)
  const storyMemory = story?.kind === 'memory' ? story.memory : null;
  const storyItemsQuery = useQuery({
    queryKey: ['memory-items', activeSpaceId, storyMemory?.id],
    enabled: Boolean(storyMemory),
    staleTime: 5 * 60_000,
    queryFn: () => {
      const params = new URLSearchParams({ year: String(storyMemory!.year) });
      if (storyMemory!.month) params.set('month', String(storyMemory!.month));
      if (storyMemory!.city) params.set('city', storyMemory!.city);
      if (activeSpaceId) params.set('spaceId', activeSpaceId);
      return apiFetch<{ items: MediaFileItem[] }>(`/api/media/memories/items?${params.toString()}`);
    },
  });

  const favoriteMutation = useMutation({
    mutationFn: (mediaId: string) =>
      apiFetch<{ isFavorite: boolean }>(`/api/favorites/${mediaId}/toggle`, { method: 'POST' }),
    onSuccess: (res, mediaId) => {
      setViewerItems((prev) => prev.map((m) => (m.id === mediaId ? { ...m, isFavorite: res.isFavorite } : m)));
      queryClient.invalidateQueries({ queryKey: ['memories'] });
      queryClient.invalidateQueries({ queryKey: ['media-gallery'] });
    },
  });

  const data = memoriesQuery.data;

  const byKind = useMemo(() => {
    const list = data?.memories ?? [];
    return {
      years: list.filter((m) => m.kind === 'year'),
      trips: list.filter((m) => m.kind === 'place'),
      months: list.filter((m) => m.kind === 'month'),
    };
  }, [data?.memories]);

  const availableFilters = useMemo<MemoryFilter[]>(() => {
    const out: MemoryFilter[] = ['all'];
    if (byKind.years.length) out.push('years');
    if (byKind.trips.length) out.push('trips');
    if (byKind.months.length) out.push('months');
    return out;
  }, [byKind]);

  // If the active filter's data disappears (e.g. switching Spaces), fall back to All
  const activeFilter = availableFilters.includes(filter) ? filter : 'all';

  const openViewer = useCallback((items: MediaFileItem[], index: number) => {
    setViewerItems(items);
    setViewerIndex(index);
  }, []);

  const openMemory = useCallback((memory: MemoryCardData) => {
    if (memory.kind === 'year') {
      setActiveYearBook({
        year: {
          year: memory.year,
          count: memory.count,
          coverId: memory.coverId,
          previewIds: memory.previewIds,
        },
      });
      return;
    }
    setStory({ kind: 'memory', memory });
  }, []);

  const playOnThisDay = useCallback(
    (group: OnThisDayGroup) => {
      if (!data) return;
      setStory({
        kind: 'items',
        title: group.yearsAgo === 1 ? '1 year ago' : `${group.yearsAgo} years ago`,
        subtitle: `${MONTH_NAMES[data.onThisDay.month - 1]} ${data.onThisDay.day}, ${group.year}`,
        items: group.items,
      });
    },
    [data],
  );

  const storyView = useMemo(() => {
    if (!story) return null;
    if (story.kind === 'items') {
      return { title: story.title, subtitle: story.subtitle, items: story.items, loading: false, error: false };
    }
    return {
      title: story.memory.title,
      subtitle: story.memory.subtitle,
      items: storyItemsQuery.data?.items ?? [],
      loading: storyItemsQuery.isLoading,
      error: storyItemsQuery.isError,
    };
  }, [story, storyItemsQuery.data, storyItemsQuery.isLoading, storyItemsQuery.isError]);

  const header = (
    <MemoriesHeader
      spaceName={activeSpace?.name}
      totalPhotos={data?.summary.totalPhotos}
      yearsCount={data?.summary.yearsCount}
    />
  );

  let body: React.ReactNode;
  if (memoriesQuery.isLoading && !data) {
    return (
      <div className="mx-auto w-full max-w-[1160px] pb-16">
        <MemoryLoadingSkeleton />
      </div>
    );
  } else if (memoriesQuery.isError && !data) {
    body = (
      <div className="flex flex-col items-center gap-3 rounded-3xl border border-dashed px-6 py-20 text-center">
        <p className="text-base font-medium">Memories couldn&apos;t be loaded</p>
        <Button type="button" size="sm" className="rounded-full" onClick={() => memoriesQuery.refetch()}>
          Try again
        </Button>
      </div>
    );
  } else if (!data || data.summary.totalPhotos === 0) {
    body = <MemoriesEmptyState variant="no-library" />;
  } else if (data.memories.length === 0 && data.onThisDay.groups.length === 0) {
    body = <MemoriesEmptyState variant="no-memories" />;
  } else {
    body = (
      <>
        <MemoryFilters value={activeFilter} available={availableFilters} onChange={setFilter} />
        {activeFilter === 'all' && (
          <OnThisDaySection data={data.onThisDay} onOpenPhotos={openViewer} onPlay={playOnThisDay} />
        )}
        {(activeFilter === 'all' || activeFilter === 'years') && (
          <>
            <YearlyAlbumsShelf
              years={byKind.years.map((y) => ({
                year: y.year,
                count: y.count,
                coverId: y.coverId,
                previewIds: y.previewIds,
              }))}
              isLoading={memoriesQuery.isLoading}
              onOpenYear={(year, originRect) => setActiveYearBook({ year, originRect })}
            />
            <YearsSection memories={byKind.years} onOpen={openMemory} />
          </>
        )}
        {(activeFilter === 'all' || activeFilter === 'trips') && (
          <TripsSection memories={byKind.trips} onOpen={openMemory} />
        )}
        {(activeFilter === 'all' || activeFilter === 'months') && (
          <MonthsSection memories={byKind.months} onOpen={openMemory} />
        )}
      </>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1160px] space-y-10 pb-16 sm:space-y-14">
      {header}
      {body}

      {storyView && (
        <StoryPlayer
          title={storyView.title}
          subtitle={storyView.subtitle}
          items={storyView.items}
          loading={storyView.loading}
          error={storyView.error}
          onClose={() => setStory(null)}
          onOpenViewer={(index) => {
            const items = storyView.items;
            setStory(null);
            openViewer(items, index);
          }}
        />
      )}

      <MediaViewerModal
        items={viewerItems}
        currentIndex={viewerIndex}
        onClose={() => setViewerIndex(null)}
        onNavigate={(next) => setViewerIndex(next)}
        onToggleFavorite={(id) => favoriteMutation.mutate(id)}
      />

      {activeYearBook && (
        <Suspense fallback={null}>
          <YearlyAlbumBookModal
            album={activeYearBook.year}
            originRect={activeYearBook.originRect}
            availableYears={byKind.years.map((y) => ({
              year: y.year,
              count: y.count,
              coverId: y.coverId,
              previewIds: y.previewIds,
            }))}
            onSelectYear={(yr) => setActiveYearBook({ year: yr })}
            onClose={() => setActiveYearBook(null)}
          />
        </Suspense>
      )}
    </div>
  );
}
