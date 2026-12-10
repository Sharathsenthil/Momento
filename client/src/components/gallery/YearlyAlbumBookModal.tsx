import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useDrag } from '@use-gesture/react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Heart,
  Loader2,
  Pause,
  Play,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MediaViewerModal } from '@/components/viewer/MediaViewerModal';
import { useSpace } from '@/context/SpaceContext';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { MediaFileItem } from '@/types';
import { preloadThumb, thumbsReady, whenThumbsReady } from './bookImagePreload';
import { YearBookAnimatedCover } from './YearBookAnimatedCover';
import { YearBookGraphicalSpread } from './YearBookGraphicalSpread';
import { YearBookPhotoSpread } from './YearBookPhotoSpread';
import type { YearAlbumSummary, YearBookChapter, YearBookResponse } from './yearBookTypes';

const AMBIENT_MOTES = [
  { left: '8%', top: '18%', size: 120, color: 'bg-rose-500/15', duration: 9 },
  { left: '82%', top: '22%', size: 140, color: 'bg-amber-400/15', duration: 11 },
  { left: '16%', top: '76%', size: 130, color: 'bg-pink-500/10', duration: 10 },
  { left: '78%', top: '74%', size: 150, color: 'bg-rose-400/15', duration: 12 },
];

const ROMAN_NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

export interface BookOriginRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CustomAlbumBookInput {
  id: string;
  title: string;
  description?: string;
  itemCount: number;
  colorIndex?: number;
}

type SpreadEntry =
  | { kind: 'cover'; key: string; label: string }
  | { kind: 'graphical'; key: string; label: string; side: 'both' | 'left' | 'right' }
  | { kind: 'chapter'; key: string; label: string; chapterIndex: number; side: 'both' | 'left' | 'right' }
  | { kind: 'back'; key: string; label: string };

export function YearlyAlbumBookModal({
  album,
  customAlbum,
  originRect,
  availableYears = [],
  onSelectYear,
  onClose,
}: {
  album?: YearAlbumSummary;
  customAlbum?: CustomAlbumBookInput;
  originRect?: BookOriginRect | null;
  availableYears?: YearAlbumSummary[];
  onSelectYear?: (year: YearAlbumSummary) => void;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const { activeSpaceId } = useSpace();
  const queryClient = useQueryClient();
  const reducedMotion = useReducedMotion();
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const isCustom = Boolean(customAlbum);
  const bookKey = customAlbum ? `album-${customAlbum.id}` : `year-${album?.year ?? 0}`;
  const bookTitle = customAlbum ? customAlbum.title : `${album?.year} Album Book`;
  const bookCount = customAlbum ? customAlbum.itemCount : (album?.count ?? 0);
  const bookSeed = customAlbum
    ? customAlbum.title.split('').reduce((a, c) => a + c.charCodeAt(0), 0)
    : (album?.year ?? 2025);

  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)').matches : false,
  );
  const [spreadIndex, setSpreadIndex] = useState(0);
  const [isClosing, setIsClosing] = useState(false);
  const [turnState, setTurnState] = useState<{
    id: number;
    fromIdx: number;
    toIdx: number;
    dir: 1 | -1;
  } | null>(null);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [autoPlay, setAutoPlay] = useState(false);

  const handleClose = useCallback(() => {
    if (reducedMotion) {
      onClose();
      return;
    }
    setIsClosing(true);
    window.setTimeout(() => onClose(), 860);
  }, [reducedMotion, onClose]);

  const flyOffset = useMemo(() => {
    if (!originRect || typeof window === 'undefined') {
      return { x: 0, y: 24, scale: 0.88 };
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const originCx = originRect.left + originRect.width / 2;
    const originCy = originRect.top + originRect.height / 2;
    return {
      x: originCx - vw / 2,
      y: originCy - vh / 2,
      scale: Math.max(0.18, Math.min(0.45, originRect.height / Math.max(1, vh * 0.85))),
    };
  }, [originRect]);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = () => setIsMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    setSpreadIndex(0);
    setTurnState(null);
    setViewerIndex(null);
    setAutoPlay(false);
  }, [bookKey]);

  useEffect(() => {
    if (!turnState) return;
    const timer = window.setTimeout(() => setTurnState(null), 1120);
    return () => window.clearTimeout(timer);
  }, [turnState]);

  const yearBookQuery = useQuery({
    queryKey: ['year-book', album?.year, activeSpaceId],
    enabled: !isCustom && Boolean(album),
    staleTime: 5 * 60_000,
    queryFn: () => {
      const params = new URLSearchParams({ year: String(album!.year) });
      if (activeSpaceId) params.set('spaceId', activeSpaceId);
      return apiFetch<YearBookResponse>(`/api/media/year-book?${params.toString()}`);
    },
  });

  const customAlbumQuery = useQuery({
    queryKey: ['album-detail', customAlbum?.id],
    enabled: isCustom && Boolean(customAlbum?.id),
    staleTime: 2 * 60_000,
    queryFn: () =>
      apiFetch<{ album: CustomAlbumBookInput; items: MediaFileItem[] }>(
        `/api/albums/${customAlbum!.id}`,
      ),
  });

  const bookData = useMemo<YearBookResponse | undefined>(() => {
    if (!isCustom) return yearBookQuery.data;
    if (!customAlbumQuery.data) return undefined;
    const items = [...customAlbumQuery.data.items].sort(
      (a, b) => new Date(a.captureDate).getTime() - new Date(b.captureDate).getTime(),
    );
    const chapters: YearBookChapter[] = [];
    const chunkSizes = [10, 11, 8, 13, 9, 12];
    let cursor = 0;
    while (cursor < items.length) {
      const idx = chapters.length;
      const targetSize = chunkSizes[idx % chunkSizes.length];
      let slice = items.slice(cursor, cursor + targetSize);
      // Avoid leaving < 3 photos in the final spread when total >= 3
      const remainingAfter = items.length - (cursor + slice.length);
      if (remainingAfter > 0 && remainingAfter < 3) {
        if (slice.length + remainingAfter <= 13) {
          slice = items.slice(cursor);
        } else {
          slice = items.slice(cursor, items.length - 3);
        }
      }
      cursor += slice.length;
      chapters.push({
        month: (idx % 12) + 1,
        label: `Chapter ${ROMAN_NUMERALS[idx] ?? idx + 1}`,
        totalInMonth: slice.length,
        items: slice,
      });
    }
    const cityCounts = new Map<string, number>();
    let favs = 0;
    for (const m of items) {
      if (m.isFavorite) favs++;
      if (m.gps?.city) cityCounts.set(m.gps.city, (cityCounts.get(m.gps.city) || 0) + 1);
    }
    return {
      year: bookSeed,
      stats: {
        totalCount: items.length,
        imageCount: items.filter((m) => m.mediaType === 'image').length,
        videoCount: items.filter((m) => m.mediaType === 'video').length,
        favoriteCount: favs,
        monthsActive: chapters.length,
        monthlyCounts: [],
        topCities: Array.from(cityCounts.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 6)
          .map(([city, count]) => ({ city, count })),
        topCameras: [],
      },
      chapters,
    };
  }, [isCustom, yearBookQuery.data, customAlbumQuery.data, bookSeed]);

  // Every month with photos gets its own separate pages (only months with 0 photos are skipped)
  const mergedBookData = bookData;

  const isLoading = isCustom ? customAlbumQuery.isLoading : yearBookQuery.isLoading;
  const isError = isCustom ? customAlbumQuery.isError : yearBookQuery.isError;
  const refetch = isCustom ? customAlbumQuery.refetch : yearBookQuery.refetch;

  const spreads = useMemo<SpreadEntry[]>(() => {
    const list: SpreadEntry[] = [{ kind: 'cover', key: `cover-${bookKey}`, label: 'Cover' }];
    if (mergedBookData) {
      if (!isCustom) {
        if (isMobile) {
          list.push({ kind: 'graphical', key: `graph-l-${bookKey}`, label: 'Prologue', side: 'left' });
          list.push({ kind: 'graphical', key: `graph-r-${bookKey}`, label: 'Chapters', side: 'right' });
        } else {
          list.push({ kind: 'graphical', key: `graph-${bookKey}`, label: 'Our Story', side: 'both' });
        }
      }
      mergedBookData.chapters.forEach((ch, idx) => {
        if (isMobile) {
          list.push({
            kind: 'chapter',
            key: `ch-l-${bookKey}-${idx}`,
            label: `${ch.label} (1)`,
            chapterIndex: idx,
            side: 'left',
          });
          list.push({
            kind: 'chapter',
            key: `ch-r-${bookKey}-${idx}`,
            label: `${ch.label} (2)`,
            chapterIndex: idx,
            side: 'right',
          });
        } else {
          list.push({
            kind: 'chapter',
            key: `ch-${bookKey}-${idx}`,
            label: ch.label,
            chapterIndex: idx,
            side: 'both',
          });
        }
      });
      list.push({ kind: 'back', key: `back-${bookKey}`, label: 'Summary' });
    }
    return list;
  }, [bookKey, mergedBookData, isCustom, isMobile]);

  const currentSpread = spreads[spreadIndex] ?? spreads[0];
  const canPrev = spreadIndex > 0;
  const canNext = spreadIndex < spreads.length - 1;

  const turningRef = useRef(false);
  const [isPreparing, setIsPreparing] = useState(false);

  const spreadPhotoIds = useCallback(
    (idx: number): string[] => {
      const sp = spreads[idx];
      if (!mergedBookData || sp?.kind !== 'chapter') return [];
      return mergedBookData.chapters[sp.chapterIndex]?.items.map((i) => i.id) ?? [];
    },
    [spreads, mergedBookData],
  );

  const goToSpread = useCallback(
    (nextIdx: number) => {
      if (nextIdx < 0 || nextIdx >= spreads.length || nextIdx === spreadIndex) return;
      if (turningRef.current) return;
      const dir: 1 | -1 = nextIdx > spreadIndex ? 1 : -1;
      const commit = () => {
        if (!reducedMotion) {
          setTurnState({ id: Date.now(), fromIdx: spreadIndex, toIdx: nextIdx, dir });
        } else {
          setTurnState(null);
        }
        setSpreadIndex(nextIdx);
      };
      // Make sure the destination photos are decoded BEFORE the page turns; otherwise, after a reload
      // (cold cache), the turning leaf shows blank pages and the 3D turn looks like it never happened.
      const ids = spreadPhotoIds(nextIdx);
      if (reducedMotion || thumbsReady(ids)) {
        commit();
        return;
      }
      turningRef.current = true;
      setIsPreparing(true);
      void whenThumbsReady(ids, 2500).then(() => {
        turningRef.current = false;
        setIsPreparing(false);
        commit();
      });
    },
    [spreads.length, spreadIndex, reducedMotion, spreadPhotoIds],
  );

  const goNext = useCallback(() => {
    if (canNext) goToSpread(spreadIndex + 1);
  }, [canNext, goToSpread, spreadIndex]);

  const goPrev = useCallback(() => {
    if (canPrev) goToSpread(spreadIndex - 1);
  }, [canPrev, goToSpread, spreadIndex]);

  useEffect(() => {
    if (!autoPlay || viewerIndex !== null || !bookData) return;
    if (!canNext) {
      setAutoPlay(false);
      return;
    }
    const timer = window.setTimeout(goNext, 5500);
    return () => window.clearTimeout(timer);
  }, [autoPlay, canNext, goNext, viewerIndex, bookData, spreadIndex]);

  const jumpToMonth = useCallback(
    (month: number) => {
      if (!mergedBookData) return;
      const idx = spreads.findIndex((s) => {
        if (s.kind !== 'chapter') return false;
        const ch = mergedBookData.chapters[s.chapterIndex];
        if (!ch) return false;
        if (ch.month === month) return true;
        // Also match if this chapter was merged from multiple months (e.g. "March & April")
        const rawCh = bookData?.chapters.find((rc) => rc.month === month);
        return rawCh ? ch.label.includes(rawCh.label) : false;
      });
      if (idx !== -1) goToSpread(idx);
    },
    [spreads, mergedBookData, bookData, goToSpread],
  );

  const allBookPhotos = useMemo<MediaFileItem[]>(() => {
    if (!mergedBookData) return [];
    return mergedBookData.chapters.flatMap((c) => c.items);
  }, [mergedBookData]);

  const favoriteMutation = useMutation({
    mutationFn: (mediaId: string) =>
      apiFetch<{ isFavorite: boolean }>(`/api/favorites/${mediaId}/toggle`, { method: 'POST' }),
    onSuccess: (res, mediaId) => {
      if (!isCustom && album) {
        queryClient.setQueryData<YearBookResponse>(['year-book', album.year, activeSpaceId], (old) => {
          if (!old) return old;
          return {
            ...old,
            chapters: old.chapters.map((ch) => ({
              ...ch,
              items: ch.items.map((m) => (m.id === mediaId ? { ...m, isFavorite: res.isFavorite } : m)),
            })),
          };
        });
      } else if (customAlbum) {
        queryClient.invalidateQueries({ queryKey: ['album-detail', customAlbum.id] });
      }
      queryClient.invalidateQueries({ queryKey: ['media-gallery'] });
    },
  });

  // Preload + decode the upcoming spread(s) as soon as book data arrives, so the first turn is never blank
  useEffect(() => {
    if (!mergedBookData) return;
    const targets = spreadIndex === 0 ? [1, 2, 3] : [spreadIndex + 1];
    targets.forEach((idx) => spreadPhotoIds(idx).forEach((id) => void preloadThumb(id)));
  }, [spreadIndex, mergedBookData, spreadPhotoIds]);

  useEffect(() => {
    if (viewerIndex !== null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
      else if (e.key === 'ArrowRight') goNext();
      else if (e.key === 'ArrowLeft') goPrev();
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [viewerIndex, handleClose, goNext, goPrev]);

  const bindDrag = useDrag(
    ({ last, movement: [mx], velocity: [vx], direction: [dx] }) => {
      if (!last || viewerIndex !== null) return;
      if (Math.abs(mx) > 55 || (vx > 0.35 && Math.abs(mx) > 20)) {
        if (dx < 0) goNext();
        else if (dx > 0) goPrev();
      }
    },
    { axis: 'x', filterTaps: true },
  );

  const adjacentYears = useMemo(() => {
    if (!album) return { newer: undefined, older: undefined };
    const idx = availableYears.findIndex((y) => y.year === album.year);
    if (idx === -1) return { newer: undefined, older: undefined };
    return {
      newer: idx > 0 ? availableYears[idx - 1] : undefined,
      older: idx < availableYears.length - 1 ? availableYears[idx + 1] : undefined,
    };
  }, [availableYears, album]);

  const renderBookPageHalf = (
    entry: SpreadEntry,
    forcedSide: 'both' | 'left' | 'right',
    interactive = true,
  ) => {
    if (!mergedBookData) return null;
    if (entry.kind === 'graphical') {
      return (
        <YearBookGraphicalSpread
          year={bookSeed}
          stats={mergedBookData.stats}
          chapters={bookData?.chapters ?? mergedBookData.chapters}
          side={forcedSide}
          onJumpToMonth={jumpToMonth}
        />
      );
    }
    if (entry.kind === 'chapter') {
      return (
        <YearBookPhotoSpread
          year={bookSeed}
          chapter={mergedBookData.chapters[entry.chapterIndex]}
          leftPageNumber={entry.chapterIndex * 2 + (isCustom ? 1 : 3)}
          rightPageNumber={entry.chapterIndex * 2 + (isCustom ? 2 : 4)}
          side={forcedSide}
          chapterEyebrow={customAlbum ? customAlbum.title : undefined}
          chapterSubtitle={customAlbum ? 'Keepsake Album' : undefined}
          onOpenPhoto={(item) => {
            if (!interactive) return;
            const idx = allBookPhotos.findIndex((p) => p.id === item.id);
            if (idx !== -1) setViewerIndex(idx);
          }}
          onToggleFavorite={interactive ? (id) => favoriteMutation.mutate(id) : undefined}
          onPrevPage={interactive && canPrev ? goPrev : undefined}
          onNextPage={interactive && canNext ? goNext : undefined}
        />
      );
    }
    return null;
  };

  const fromSpread = turnState ? spreads[turnState.fromIdx] : null;
  const toSpread = turnState ? spreads[turnState.toIdx] : null;
  const isTwoPageTurn = Boolean(
    !isMobile &&
      turnState &&
      fromSpread &&
      toSpread &&
      (fromSpread.kind === 'graphical' || fromSpread.kind === 'chapter') &&
      (toSpread.kind === 'graphical' || toSpread.kind === 'chapter'),
  );
  const isCoverOrEdgeTurn = Boolean(turnState && !isTwoPageTurn);

  const modalContent = (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label={bookTitle}
      initial={reducedMotion ? false : { opacity: 0 }}
      animate={{ opacity: isClosing ? 0 : 1 }}
      transition={{ duration: isClosing ? 0.75 : 0.7, ease: 'easeInOut' }}
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
      className="fixed inset-0 z-[60] flex h-[100dvh] w-screen flex-col bg-zinc-950/95 text-white overflow-hidden"
    >
      {/* Floating Candlelight Bokeh */}
      {!reducedMotion &&
        AMBIENT_MOTES.map((mote, i) => (
          <motion.div
            key={i}
            aria-hidden="true"
            animate={{
              y: [0, -18, 0],
              x: [0, i % 2 === 0 ? 12 : -12, 0],
              scale: [1, 1.12, 1],
              opacity: [0.45, 0.75, 0.45],
            }}
            transition={{ duration: mote.duration, repeat: Infinity, ease: 'easeInOut' }}
            style={{ left: mote.left, top: mote.top, width: mote.size, height: mote.size }}
            className={cn('pointer-events-none absolute rounded-full blur-3xl', mote.color)}
          />
        ))}

      {/* Top Bar */}
      <div className="relative z-20 flex items-center justify-between gap-3 px-4 py-3 sm:px-6 text-white">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-500/25 text-rose-300">
            <BookOpen className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="font-romantic text-lg sm:text-xl font-semibold tracking-tight truncate">
              {bookTitle}
            </div>
            <div className="text-[11px] text-white/70 truncate">
              {currentSpread.label} · Spread {spreadIndex + 1} of {spreads.length}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {bookData && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className={cn(
                'rounded-full border-0 transition-colors',
                autoPlay
                  ? 'bg-rose-500/35 text-rose-100 hover:bg-rose-500/45'
                  : 'bg-white/15 text-white hover:bg-white/25',
              )}
              onClick={() => setAutoPlay((v) => !v)}
            >
              {autoPlay ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{autoPlay ? 'Pause Story' : 'Relive Story'}</span>
            </Button>
          )}
          {customAlbum && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => {
                const targetId = customAlbum.id;
                onClose();
                navigate(`/albums/${targetId}`);
              }}
              className="inline-flex rounded-full bg-white/15 text-white hover:bg-white/25 border-0"
              aria-label="Manage Photos"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Manage Photos</span>
            </Button>
          )}
          <button
            ref={closeBtnRef}
            type="button"
            onClick={handleClose}
            aria-label="Close album book"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Book Stage — perspective lives here WITHOUT overflow-hidden so 3D page turns render in true 3D */}
      <div
        {...bindDrag()}
        style={{ perspective: '2600px', touchAction: 'pan-y' }}
        className="relative z-10 flex-1 flex items-center justify-center px-2 py-1 sm:px-4 sm:py-2 min-h-0"
      >
        <button
          type="button"
          onClick={goPrev}
          disabled={!canPrev}
          aria-label="Previous spread"
          className={cn(
            'hidden lg:flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-sm transition-all mr-2',
            canPrev ? 'hover:bg-white/25 hover:scale-105' : 'opacity-20 cursor-not-allowed',
          )}
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        {/* Outer FLIP Container — handles pop-out / fly-back ONLY (no preserve-3d here so 3D children never flatten!) */}
        <motion.div
          initial={
            reducedMotion
              ? false
              : {
                  x: flyOffset.x,
                  y: flyOffset.y,
                  scale: flyOffset.scale,
                  opacity: 0.85,
                }
          }
          animate={
            isClosing && !reducedMotion
              ? {
                  x: flyOffset.x,
                  y: flyOffset.y,
                  scale: flyOffset.scale,
                  opacity: [1, 1, 0],
                }
              : {
                  x: 0,
                  y: 0,
                  scale: 1,
                  opacity: 1,
                }
          }
          transition={
            isClosing
              ? { duration: 0.85, times: [0, 0.82, 1], ease: [0.22, 1, 0.36, 1] }
              : {
                  // Springy pop-out: slight overshoot, then a gentle settle
                  x: { type: 'spring', stiffness: 95, damping: 15, mass: 0.9 },
                  y: { type: 'spring', stiffness: 95, damping: 15, mass: 0.9 },
                  scale: { type: 'spring', stiffness: 110, damping: 14, mass: 0.9 },
                  opacity: { duration: 0.35 },
                }
          }
          className={cn(
            'relative w-full h-full flex items-center justify-center',
            currentSpread.kind === 'cover' || currentSpread.kind === 'back' ? 'max-w-xl' : 'max-w-[1600px]',
          )}
        >
          {/* Static 3D Stage — zero transform/opacity on this wrapper so perspective + preserve-3d always work */}
          <div
            style={{ perspective: '2000px', transformStyle: 'preserve-3d' }}
            className="relative w-full h-full"
          >
          {/* Base Book Spread (constant key so React never remounts mid-turn) */}
          <motion.div
            key="book-stage-base"
            initial={false}
            animate={
              isCoverOrEdgeTurn && turnState && !reducedMotion
                ? {
                    rotateY: [turnState.dir > 0 ? 35 : -35, 0],
                    scale: [0.96, 1],
                  }
                : { rotateY: 0, scale: 1 }
            }
            transition={{ duration: 0.95, ease: [0.22, 1, 0.36, 1] }}
            style={{
              transformOrigin:
                turnState && turnState.dir < 0 ? 'right center' : 'left center',
            }}
            className={cn(
              'relative w-full h-full overflow-hidden rounded-2xl sm:rounded-3xl shadow-[0_25px_70px_rgba(0,0,0,0.65)]',
              currentSpread.kind === 'cover' || currentSpread.kind === 'back'
                ? 'border border-amber-200/20 bg-zinc-900 text-white'
                : 'border-[6px] border-[#3d2518] dark:border-[#2a1a11] bg-[#f4ebd9] dark:bg-[#211b15] text-foreground',
            )}
          >
            {/* Crimson silk bookmark ribbon on open spreads */}
            {(currentSpread.kind === 'graphical' || currentSpread.kind === 'chapter') && (
              <div
                aria-hidden="true"
                className="pointer-events-none hidden md:block absolute top-0 left-[51%] w-3 h-10 bg-gradient-to-b from-rose-700 to-rose-900 shadow-md z-30"
                style={{ clipPath: 'polygon(0 0, 100% 0, 100% 100%, 50% 78%, 0 100%)' }}
              />
            )}

            {/* Center Book Spine Gutter Shadow on two-page spreads */}
            {(currentSpread.kind === 'graphical' || currentSpread.kind === 'chapter') && (
              <div
                aria-hidden="true"
                className="pointer-events-none hidden md:block absolute inset-y-0 left-1/2 -translate-x-1/2 w-12 bg-gradient-to-r from-transparent via-black/25 dark:via-black/55 to-transparent z-20"
              />
            )}

            {currentSpread.kind === 'cover' && (
              <div
                onClick={() => !isLoading && !isError && goNext()}
                className={cn('relative h-full w-full', !isLoading && !isError && 'cursor-pointer')}
              >
                <YearBookAnimatedCover
                  year={bookSeed}
                  count={bookCount}
                  title={customAlbum?.title}
                  subtitle={customAlbum?.description}
                  colorIndex={customAlbum?.colorIndex ?? album?.colorIndex}
                />

                <div className="absolute inset-x-0 bottom-7 z-20 flex justify-center px-6">
                  {isError ? (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={(e) => {
                        e.stopPropagation();
                        refetch();
                      }}
                      className="rounded-full"
                    >
                      Retry Loading Book
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="lg"
                      disabled={isLoading || isPreparing}
                      onClick={(e) => {
                        e.stopPropagation();
                        goNext();
                      }}
                      className="rounded-full bg-amber-100 text-zinc-950 hover:bg-white font-semibold shadow-xl border border-amber-200/50"
                    >
                      <span>Open Book</span>
                      {isLoading || isPreparing ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <ArrowRight className="h-4 w-4" />
                      )}
                    </Button>
                  )}
                </div>
              </div>
            )}

            {/* During a desktop 2-page turn, show [leftBase | rightBase] underneath the turning 3D leaf */}
            {isTwoPageTurn && fromSpread && toSpread ? (
              <div className="grid h-full w-full grid-cols-2">
                <div className="h-full overflow-hidden">
                  {renderBookPageHalf(turnState!.dir > 0 ? fromSpread : toSpread, 'left', false)}
                </div>
                <div className="h-full overflow-hidden">
                  {renderBookPageHalf(turnState!.dir > 0 ? toSpread : fromSpread, 'right', false)}
                </div>
              </div>
            ) : (
              <>
                {currentSpread.kind === 'graphical' && mergedBookData && (
                  <div className="relative h-full w-full">
                    {canPrev && (
                      <div
                        onClick={goPrev}
                        title="Previous page"
                        className="hidden md:block absolute inset-y-0 left-0 w-10 z-20 cursor-pointer"
                      />
                    )}
                    {canNext && (
                      <div
                        onClick={goNext}
                        title="Next page"
                        className="hidden md:block absolute inset-y-0 right-0 w-10 z-20 cursor-pointer"
                      />
                    )}
                    {renderBookPageHalf(currentSpread, currentSpread.side, true)}
                  </div>
                )}

                {currentSpread.kind === 'chapter' && mergedBookData && (
                  renderBookPageHalf(currentSpread, currentSpread.side, true)
                )}
              </>
            )}

            {currentSpread.kind === 'back' && mergedBookData && (
              <div
                onClick={() => canPrev && goPrev()}
                className={cn(
                  'relative flex h-full w-full flex-col items-center justify-center p-8 text-center',
                  canPrev && 'cursor-pointer',
                )}
              >
                <div className="pointer-events-none absolute inset-0">
                  <YearBookAnimatedCover
                    year={bookSeed}
                    count={bookCount}
                    title={customAlbum?.title}
                    colorIndex={customAlbum?.colorIndex ?? album?.colorIndex}
                    isBackCover
                  />
                </div>
                <div className="relative z-10 inline-flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-rose-500/30 to-amber-500/20 border border-rose-300/25 text-rose-300 mb-4 shadow-lg">
                  <Heart className="h-6 w-6 fill-rose-400 text-rose-400" />
                </div>
                <h3 className="relative z-10 font-romantic text-4xl sm:text-5xl font-bold tracking-tight text-amber-100">
                  {customAlbum ? customAlbum.title : `That was ${album?.year}`}
                </h3>
                <p className="relative z-10 mt-2 max-w-md font-romantic italic text-base sm:text-lg text-amber-100/80">
                  {mergedBookData.stats.totalCount.toLocaleString()} cherished memories — kept safe forever.
                </p>

                <div
                  onClick={(e) => e.stopPropagation()}
                  className="relative z-10 mt-6 flex flex-wrap items-center justify-center gap-3"
                >
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => goToSpread(isCustom ? 0 : 1)}
                    className="rounded-full border-white/25 bg-transparent text-white hover:bg-white/10"
                  >
                    {isCustom ? 'Back to Cover' : 'Back to Prologue'}
                  </Button>
                  {customAlbum && (
                    <Button
                      type="button"
                      onClick={() => {
                        const targetId = customAlbum.id;
                        onClose();
                        navigate(`/albums/${targetId}`);
                      }}
                      className="rounded-full bg-amber-100 text-zinc-950 hover:bg-white"
                    >
                      <ExternalLink className="h-4 w-4" />
                      <span>Manage Album Photos</span>
                    </Button>
                  )}
                </div>

                {!isCustom && onSelectYear && (adjacentYears.newer || adjacentYears.older) && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="relative z-10 mt-8 flex items-center gap-3 pt-6 border-t border-white/10"
                  >
                    {adjacentYears.newer && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="rounded-full text-white/80 hover:text-white hover:bg-white/10"
                        onClick={() => onSelectYear(adjacentYears.newer!)}
                      >
                        <ChevronLeft className="h-4 w-4" />
                        <span>{adjacentYears.newer.year} Book</span>
                      </Button>
                    )}
                    {adjacentYears.older && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="rounded-full text-white/80 hover:text-white hover:bg-white/10"
                        onClick={() => onSelectYear(adjacentYears.older!)}
                      >
                        <span>{adjacentYears.older.year} Book</span>
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}
          </motion.div>

          {/* Shadow cast by the turning page onto the page it covers, fading in then out */}
          {isTwoPageTurn && turnState && (
            <motion.div
              key={`shadow-${turnState.id}`}
              aria-hidden="true"
              initial={{ opacity: 0 }}
              animate={{ opacity: [0, 1, 0] }}
              transition={{ duration: 1.05, ease: 'easeInOut' }}
              className={cn(
                'pointer-events-none hidden md:block absolute inset-y-[6px] w-[calc(50%-6px)] z-30',
                turnState.dir > 0
                  ? 'left-1/2 bg-gradient-to-r from-black/35 via-black/10 to-transparent'
                  : 'right-1/2 bg-gradient-to-l from-black/35 via-black/10 to-transparent',
              )}
            />
          )}

          {/* Real 2-Sided 3D Turning Page Leaf (elevated on Z-axis so it never clips into base!) */}
          {isTwoPageTurn && turnState && fromSpread && toSpread && (
            <motion.div
              key={turnState.id}
              aria-hidden="true"
              initial={{ rotateY: 0, z: 24 }}
              animate={{
                rotateY: turnState.dir > 0 ? -180 : 180,
                z: 24,
                // paper bends mid-turn instead of staying rigid
                skewY: [0, turnState.dir > 0 ? -2.5 : 2.5, 0],
                scaleX: [1, 1.015, 1],
              }}
              transition={{
                rotateY: { duration: 1.05, ease: [0.22, 1, 0.36, 1] },
                z: { duration: 0 },
                skewY: { duration: 1.05, ease: 'easeInOut' },
                scaleX: { duration: 1.05, ease: 'easeInOut' },
              }}
              onAnimationComplete={() =>
                setTurnState((cur) => (cur?.id === turnState.id ? null : cur))
              }
              style={{
                transformStyle: 'preserve-3d',
                transformOrigin: turnState.dir > 0 ? 'left center' : 'right center',
              }}
              className={cn(
                'pointer-events-none hidden md:block absolute inset-y-[6px] w-[calc(50%-6px)] z-40',
                turnState.dir > 0 ? 'left-1/2' : 'right-1/2',
              )}
            >
              {/* Front of turning leaf */}
              <div
                style={{ backfaceVisibility: 'hidden' }}
                className={cn(
                  'absolute inset-0 overflow-hidden shadow-[0_14px_40px_rgba(0,0,0,0.45)]',
                  turnState.dir > 0 ? 'rounded-r-2xl' : 'rounded-l-2xl',
                )}
              >
                {renderBookPageHalf(fromSpread, turnState.dir > 0 ? 'right' : 'left', false)}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/20 via-transparent to-black/10" />
                <motion.div
                  aria-hidden="true"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: [0, 0.5, 0.75] }}
                  transition={{ duration: 0.55, ease: 'easeIn' }}
                  className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/45 via-black/10 to-transparent"
                />
              </div>

              {/* Back of turning leaf */}
              <div
                style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}
                className={cn(
                  'absolute inset-0 overflow-hidden shadow-[0_14px_40px_rgba(0,0,0,0.45)]',
                  turnState.dir > 0 ? 'rounded-l-2xl' : 'rounded-r-2xl',
                )}
              >
                {renderBookPageHalf(toSpread, turnState.dir > 0 ? 'left' : 'right', false)}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-l from-black/20 via-transparent to-black/10" />
                <motion.div
                  aria-hidden="true"
                  initial={{ opacity: 0.75 }}
                  animate={{ opacity: 0 }}
                  transition={{ delay: 0.45, duration: 0.6, ease: 'easeOut' }}
                  className="pointer-events-none absolute inset-0 bg-gradient-to-l from-black/45 via-black/10 to-transparent"
                />
              </div>
            </motion.div>
          )}
          </div>
        </motion.div>

        <button
          type="button"
          onClick={goNext}
          disabled={!canNext}
          aria-label="Next spread"
          className={cn(
            'hidden lg:flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-sm transition-all ml-2',
            canNext ? 'hover:bg-white/25 hover:scale-105' : 'opacity-20 cursor-not-allowed',
          )}
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {/* Bottom Scrubber & Mobile Controls */}
      <div className="relative z-20 flex items-center justify-center gap-3 px-4 py-3 sm:py-4 text-white">
        <button
          type="button"
          onClick={goPrev}
          disabled={!canPrev}
          aria-label="Previous page"
          className="lg:hidden flex h-8 w-8 items-center justify-center rounded-full bg-white/15 disabled:opacity-25"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-1.5 overflow-x-auto max-w-[70vw] px-2 py-1">
          {spreads.map((sp, idx) => (
            <button
              key={sp.key}
              type="button"
              onClick={() => goToSpread(idx)}
              aria-label={`Go to ${sp.label}`}
              title={sp.label}
              className={cn(
                'h-2 rounded-full transition-all',
                idx === spreadIndex
                  ? 'w-6 bg-amber-300'
                  : 'w-2 bg-white/35 hover:bg-white/65',
              )}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={goNext}
          disabled={!canNext}
          aria-label="Next page"
          className="lg:hidden flex h-8 w-8 items-center justify-center rounded-full bg-white/15 disabled:opacity-25"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      <MediaViewerModal
        items={allBookPhotos}
        currentIndex={viewerIndex}
        onClose={() => setViewerIndex(null)}
        onNavigate={(nextIdx) => setViewerIndex(nextIdx)}
        onToggleFavorite={(id) => favoriteMutation.mutate(id)}
      />
    </motion.div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
