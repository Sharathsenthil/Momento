import type { QueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import type { MediaFileItem } from '@/types';
import type { CustomAlbumBookInput } from './YearlyAlbumBookModal';
import { preloadBookModal } from './preloadBookModal';
import type { YearBookResponse } from './yearBookTypes';

// Keys, URLs and staleTime must match the queries in YearlyAlbumBookModal.

export function prefetchYearBook(qc: QueryClient, year: number, spaceId: string | null | undefined) {
  void preloadBookModal();
  void qc.prefetchQuery({
    queryKey: ['year-book', year, spaceId],
    staleTime: 5 * 60_000,
    queryFn: () => {
      const params = new URLSearchParams({ year: String(year) });
      if (spaceId) params.set('spaceId', spaceId);
      return apiFetch<YearBookResponse>(`/api/media/year-book?${params.toString()}`);
    },
  });
}

export function prefetchAlbumBook(qc: QueryClient, albumId: string) {
  void preloadBookModal();
  void qc.prefetchQuery({
    queryKey: ['album-detail', albumId],
    staleTime: 2 * 60_000,
    queryFn: () =>
      apiFetch<{ album: CustomAlbumBookInput; items: MediaFileItem[] }>(`/api/albums/${albumId}`),
  });
}

const HOVER_DELAY_MS = 250;

/** Pointer handlers that run `fn` only if the pointer rests on the element, so sweeping across a shelf fires nothing. */
export function hoverIntent(fn: () => void) {
  let timer: number | undefined;
  return {
    onPointerEnter: () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(fn, HOVER_DELAY_MS);
    },
    onPointerLeave: () => window.clearTimeout(timer),
  };
}
