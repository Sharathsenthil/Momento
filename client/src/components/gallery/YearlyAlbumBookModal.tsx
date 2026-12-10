import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useDrag } from '@use-gesture/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Heart,
  Loader2,
  Pause,
  Play,
  X,
} from 'lucide-react';
import { ThumbImage } from '@/components/media/ThumbImage';
import { Button } from '@/components/ui/button';
import { MediaViewerModal } from '@/components/viewer/MediaViewerModal';
import { useSpace } from '@/context/SpaceContext';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { MediaFileItem } from '@/types';
import { YearBookGraphicalSpread } from './YearBookGraphicalSpread';
import { YearBookPhotoSpread } from './YearBookPhotoSpread';
import type { YearAlbumSummary, YearBookResponse } from './yearBookTypes';

const AMBIENT_MOTES = [
  { left: '8%', top: '18%', size: 120, color: 'bg-rose-500/15', duration: 9 },
  { left: '82%', top: '22%', size: 140, color: 'bg-amber-400/15', duration: 11 },
  { left: '16%', top: '76%', size: 130, color: 'bg-pink-500/10', duration: 10 },
  { left: '78%', top: '74%', size: 150, color: 'bg-rose-400/15', duration: 12 },
];

type SpreadEntry =
  | { kind: 'cover'; key: string; label: string }
  | { kind: 'graphical'; key: string; label: string }
  | { kind: 'chapter'; key: string; label: string; chapterIndex: number }
  | { kind: 'back'; key: string; label: string };

export function YearlyAlbumBookModal({
  album,
  availableYears = [],
  onSelectYear,
  onJumpToTimelineYear,
  onClose,
}: {
  album: YearAlbumSummary;
  availableYears?: YearAlbumSummary[];
  onSelectYear?: (year: YearAlbumSummary) => void;
  onJumpToTimelineYear?: (year: number) => void;
  onClose: () => void;
}) {
  const { activeSpaceId } = useSpace();
  const queryClient = useQueryClient();
  const reducedMotion = useReducedMotion();
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const [spreadIndex, setSpreadIndex] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [autoPlay, setAutoPlay] = useState(false);

  // Reset to cover when switching years
  useEffect(() => {
    setSpreadIndex(0);
    setDirection(1);
    setViewerIndex(null);
    setAutoPlay(false);
  }, [album.year]);

  const bookQuery = useQuery({
    queryKey: ['year-book', album.year, activeSpaceId],
    staleTime: 5 * 60_000,
    queryFn: () => {
      const params = new URLSearchParams({ year: String(album.year) });
      if (activeSpaceId) params.set('spaceId', activeSpaceId);
      return apiFetch<YearBookResponse>(`/api/media/year-book?${params.toString()}`);
    },
  });

  const bookData = bookQuery.data;

  const spreads = useMemo<SpreadEntry[]>(() => {
    const list: SpreadEntry[] = [{ kind: 'cover', key: `cover-${album.year}`, label: 'Cover' }];
    if (bookData) {
      list.push({ kind: 'graphical', key: `graph-${album.year}`, label: 'Year in Review' });
      bookData.chapters.forEach((ch, idx) => {
        list.push({
          kind: 'chapter',
          key: `ch-${album.year}-${ch.month}`,
          label: ch.label,
          chapterIndex: idx,
        });
      });
      list.push({ kind: 'back', key: `back-${album.year}`, label: 'Summary' });
    }
    return list;
  }, [album.year, bookData]);

  const currentSpread = spreads[spreadIndex] ?? spreads[0];
  const canPrev = spreadIndex > 0;
  const canNext = spreadIndex < spreads.length - 1;

  const goToSpread = useCallback(
    (nextIdx: number) => {
      if (nextIdx < 0 || nextIdx >= spreads.length || nextIdx === spreadIndex) return;
      setDirection(nextIdx > spreadIndex ? 1 : -1);
      setSpreadIndex(nextIdx);
    },
    [spreads.length, spreadIndex],
  );

  const goNext = useCallback(() => {
    if (canNext) goToSpread(spreadIndex + 1);
  }, [canNext, goToSpread, spreadIndex]);

  const goPrev = useCallback(() => {
    if (canPrev) goToSpread(spreadIndex - 1);
  }, [canPrev, goToSpread, spreadIndex]);

  // Auto-flip story mode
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
      const idx = spreads.findIndex(
        (s) => s.kind === 'chapter' && bookData?.chapters[s.chapterIndex]?.month === month,
      );
      if (idx !== -1) goToSpread(idx);
    },
    [spreads, bookData, goToSpread],
  );

  // All sampled photos across the book for MediaViewerModal navigation
  const allBookPhotos = useMemo<MediaFileItem[]>(() => {
    if (!bookData) return [];
    return bookData.chapters.flatMap((c) => c.items);
  }, [bookData]);

  const favoriteMutation = useMutation({
    mutationFn: (mediaId: string) =>
      apiFetch<{ isFavorite: boolean }>(`/api/favorites/${mediaId}/toggle`, { method: 'POST' }),
    onSuccess: (res, mediaId) => {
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
      queryClient.invalidateQueries({ queryKey: ['media-gallery'] });
    },
  });

  // Preload next spread thumbnails for instant page turns
  useEffect(() => {
    if (!bookData) return;
    const nextSpread = spreads[spreadIndex + 1];
    if (nextSpread?.kind === 'chapter') {
      const ch = bookData.chapters[nextSpread.chapterIndex];
      ch?.items.slice(0, 6).forEach((item) => {
        const img = new Image();
        img.src = `/api/media/thumb/${item.id}`;
      });
    }
  }, [spreadIndex, spreads, bookData]);

  // Keyboard navigation + body scroll lock
  useEffect(() => {
    if (viewerIndex !== null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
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
  }, [viewerIndex, onClose, goNext, goPrev]);

  // Swipe / drag gesture to turn pages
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
    const idx = availableYears.findIndex((y) => y.year === album.year);
    if (idx === -1) return { newer: undefined, older: undefined };
    return {
      newer: idx > 0 ? availableYears[idx - 1] : undefined,
      older: idx < availableYears.length - 1 ? availableYears[idx + 1] : undefined,
    };
  }, [availableYears, album.year]);

  const pageVariants = reducedMotion
    ? {
        enter: { opacity: 0 },
        center: { opacity: 1 },
        exit: { opacity: 0 },
      }
    : {
        enter: (dir: number) => ({
          opacity: 0.15,
          rotateY: dir > 0 ? 68 : -68,
          skewY: dir > 0 ? 1.5 : -1.5,
          x: dir > 0 ? 72 : -72,
          scale: 0.94,
          transformOrigin: dir > 0 ? 'left center' : 'right center',
        }),
        center: {
          opacity: 1,
          rotateY: 0,
          skewY: 0,
          x: 0,
          scale: 1,
          transformOrigin: 'center center',
        },
        exit: (dir: number) => ({
          opacity: 0,
          rotateY: dir > 0 ? -78 : 78,
          skewY: dir > 0 ? -1.8 : 1.8,
          x: dir > 0 ? -72 : 72,
          scale: 0.93,
          transformOrigin: dir > 0 ? 'left center' : 'right center',
        }),
      };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${album.year} Yearly Album Book`}
      className="fixed inset-0 z-50 flex flex-col bg-zinc-950/92 backdrop-blur-md text-foreground overflow-hidden"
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
      <div className="relative z-10 flex items-center justify-between gap-3 px-4 py-3 sm:px-6 text-white">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-500/20 text-rose-300">
            <BookOpen className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="font-romantic text-lg sm:text-xl font-semibold tracking-tight truncate">
              {album.year} Album Book
            </div>
            <div className="text-[11px] text-white/65 truncate">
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
                  ? 'bg-rose-500/30 text-rose-100 hover:bg-rose-500/40'
                  : 'bg-white/10 text-white hover:bg-white/20',
              )}
              onClick={() => setAutoPlay((v) => !v)}
            >
              {autoPlay ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{autoPlay ? 'Pause Story' : 'Relive Story'}</span>
            </Button>
          )}
          {onJumpToTimelineYear && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="hidden sm:inline-flex rounded-full bg-white/10 text-white hover:bg-white/20 border-0"
              onClick={() => {
                onClose();
                onJumpToTimelineYear(album.year);
              }}
            >
              <Calendar className="h-3.5 w-3.5" />
              <span>View {album.year} in Timeline</span>
            </Button>
          )}
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close album book"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Book Stage */}
      <div
        {...bindDrag()}
        style={{ perspective: '2600px', touchAction: 'pan-y' }}
        className="relative z-10 flex-1 flex items-center justify-center px-3 py-2 sm:px-8 sm:py-4 overflow-hidden"
      >
        {/* Left/Right Desktop Flip Buttons */}
        <button
          type="button"
          onClick={goPrev}
          disabled={!canPrev}
          aria-label="Previous spread"
          className={cn(
            'hidden lg:flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur-sm transition-all mr-4',
            canPrev ? 'hover:bg-white/20 hover:scale-105' : 'opacity-20 cursor-not-allowed',
          )}
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        {/* Open Book Container */}
        <div className="relative w-full max-w-5xl h-full max-h-[680px] flex items-center justify-center">
          <AnimatePresence mode="wait" custom={direction}>
            <motion.div
              key={currentSpread.key}
              custom={direction}
              variants={pageVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: reducedMotion ? 0.18 : 0.62, ease: [0.16, 1, 0.3, 1] }}
              style={{ transformStyle: 'preserve-3d' }}
              className={cn(
                'relative w-full h-full overflow-y-auto md:overflow-hidden rounded-2xl sm:rounded-3xl shadow-2xl border',
                currentSpread.kind === 'cover' || currentSpread.kind === 'back'
                  ? 'border-white/15 bg-zinc-900 text-white max-w-xl mx-auto'
                  : 'border-stone-200/80 dark:border-white/10 bg-[#faf7f2] dark:bg-zinc-900 text-foreground',
              )}
            >
              {/* Sweeping fluid page-turn light & shadow sheen */}
              {!reducedMotion && (
                <motion.div
                  key={`sheen-${currentSpread.key}`}
                  aria-hidden="true"
                  initial={{ x: direction > 0 ? '100%' : '-100%', opacity: 0.45 }}
                  animate={{ x: direction > 0 ? '-120%' : '120%', opacity: 0 }}
                  transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }}
                  className="pointer-events-none absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/25 dark:via-amber-200/15 to-transparent z-30"
                />
              )}
              {/* Center Book Spine Crease Shadow on two-page spreads */}
              {(currentSpread.kind === 'graphical' || currentSpread.kind === 'chapter') && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none hidden md:block absolute inset-y-0 left-1/2 -translate-x-1/2 w-10 bg-gradient-to-r from-transparent via-black/10 dark:via-black/40 to-transparent z-20"
                />
              )}

              {currentSpread.kind === 'cover' && (
                <div className="relative flex h-full w-full flex-col justify-between overflow-hidden p-7 sm:p-10">
                  <motion.div
                    initial={reducedMotion ? false : { scale: 1.08 }}
                    animate={{ scale: 1 }}
                    transition={{ duration: 8, ease: 'easeOut' }}
                    className="absolute inset-0"
                  >
                    <ThumbImage
                      mediaId={album.coverId}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  </motion.div>
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/30"
                  />
                  {/* Left spine highlight */}
                  <div
                    aria-hidden="true"
                    className="absolute inset-y-0 left-0 w-4 bg-gradient-to-r from-black/70 via-white/15 to-transparent"
                  />
                  {/* Gold-foil cover shimmer */}
                  {!reducedMotion && (
                    <motion.div
                      aria-hidden="true"
                      animate={{ x: ['-120%', '160%'] }}
                      transition={{ duration: 4.5, repeat: Infinity, repeatDelay: 2.5, ease: 'easeInOut' }}
                      className="pointer-events-none absolute inset-y-0 w-1/3 -skew-x-12 bg-gradient-to-r from-transparent via-amber-200/20 to-transparent"
                    />
                  )}

                  <div className="relative z-10 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/25 border border-rose-300/25 backdrop-blur-md px-3 py-1 text-xs font-medium text-rose-100">
                      <Heart className="h-3.5 w-3.5 fill-rose-400 text-rose-400" />
                      Annual Keepsake
                    </span>
                    <span className="rounded-full bg-black/40 backdrop-blur-md px-3 py-1 text-xs text-white/85">
                      {album.count.toLocaleString()} {album.count === 1 ? 'item' : 'items'}
                    </span>
                  </div>

                  <div className="relative z-10 space-y-4">
                    <div>
                      <div className="text-xs uppercase tracking-[0.25em] text-amber-200/90 font-semibold">
                        Chapters Written in Light
                      </div>
                      <h2 className="mt-1 font-romantic text-6xl sm:text-8xl font-bold tracking-tight text-white leading-none">
                        {album.year}
                      </h2>
                      <p className="mt-2 font-romantic italic text-base sm:text-lg text-white/85 max-w-sm">
                        Every frame a heartbeat, every month a story worth keeping forever.
                      </p>
                    </div>

                    {bookQuery.isLoading ? (
                      <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-sm text-white">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Preparing pages...</span>
                      </div>
                    ) : bookQuery.isError ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => bookQuery.refetch()}
                        className="rounded-full"
                      >
                        Retry Loading Book
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="lg"
                        onClick={goNext}
                        className="rounded-full bg-white text-zinc-950 hover:bg-white/90 font-semibold shadow-lg"
                      >
                        <span>Open Book</span>
                        <ArrowRight className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {currentSpread.kind === 'graphical' && bookData && (
                <YearBookGraphicalSpread
                  year={album.year}
                  stats={bookData.stats}
                  chapters={bookData.chapters}
                  onJumpToMonth={jumpToMonth}
                />
              )}

              {currentSpread.kind === 'chapter' && bookData && (
                <YearBookPhotoSpread
                  year={album.year}
                  chapter={bookData.chapters[currentSpread.chapterIndex]}
                  leftPageNumber={currentSpread.chapterIndex * 2 + 3}
                  rightPageNumber={currentSpread.chapterIndex * 2 + 4}
                  onOpenPhoto={(item) => {
                    const idx = allBookPhotos.findIndex((p) => p.id === item.id);
                    if (idx !== -1) setViewerIndex(idx);
                  }}
                  onToggleFavorite={(id) => favoriteMutation.mutate(id)}
                />
              )}

              {currentSpread.kind === 'back' && bookData && (
                <div className="relative flex h-full w-full flex-col items-center justify-center p-8 text-center">
                  <div className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-rose-500/30 to-amber-500/20 border border-rose-300/25 text-rose-300 mb-4 shadow-lg">
                    <Heart className="h-6 w-6 fill-rose-400 text-rose-400" />
                  </div>
                  <h3 className="font-romantic text-4xl sm:text-5xl font-bold tracking-tight">
                    That was {album.year}
                  </h3>
                  <p className="mt-2 max-w-md font-romantic italic text-base sm:text-lg text-white/80">
                    {bookData.stats.totalCount.toLocaleString()} memories captured across{' '}
                    {bookData.stats.monthsActive}{' '}
                    {bookData.stats.monthsActive === 1 ? 'month' : 'months'} — cherished forever.
                  </p>

                  <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                    {onJumpToTimelineYear && (
                      <Button
                        type="button"
                        onClick={() => {
                          onClose();
                          onJumpToTimelineYear(album.year);
                        }}
                        className="rounded-full bg-white text-zinc-950 hover:bg-white/90"
                      >
                        <Calendar className="h-4 w-4" />
                        <span>Jump to {album.year} in Timeline</span>
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => goToSpread(1)}
                      className="rounded-full border-white/20 bg-transparent text-white hover:bg-white/10"
                    >
                      Back to Highlights
                    </Button>
                  </div>

                  {onSelectYear && (adjacentYears.newer || adjacentYears.older) && (
                    <div className="mt-8 flex items-center gap-3 pt-6 border-t border-white/10">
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
          </AnimatePresence>
        </div>

        <button
          type="button"
          onClick={goNext}
          disabled={!canNext}
          aria-label="Next spread"
          className={cn(
            'hidden lg:flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur-sm transition-all ml-4',
            canNext ? 'hover:bg-white/20 hover:scale-105' : 'opacity-20 cursor-not-allowed',
          )}
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {/* Bottom Scrubber & Mobile Controls */}
      <div className="flex items-center justify-center gap-3 px-4 py-3 sm:py-4 text-white">
        <button
          type="button"
          onClick={goPrev}
          disabled={!canPrev}
          aria-label="Previous page"
          className="lg:hidden flex h-8 w-8 items-center justify-center rounded-full bg-white/10 disabled:opacity-25"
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
                  : 'w-2 bg-white/30 hover:bg-white/60',
              )}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={goNext}
          disabled={!canNext}
          aria-label="Next page"
          className="lg:hidden flex h-8 w-8 items-center justify-center rounded-full bg-white/10 disabled:opacity-25"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      {/* Full-screen MediaViewerModal handoff */}
      <MediaViewerModal
        items={allBookPhotos}
        currentIndex={viewerIndex}
        onClose={() => setViewerIndex(null)}
        onNavigate={(nextIdx) => setViewerIndex(nextIdx)}
        onToggleFavorite={(id) => favoriteMutation.mutate(id)}
      />
    </div>
  );
}
