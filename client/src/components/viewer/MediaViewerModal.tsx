import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, MotionConfig, motion, useTransform } from 'motion/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FolderPlus,
  Heart,
  Info,
  Loader2,
  Maximize2,
  MoreHorizontal,
  Plus,
  X,
} from 'lucide-react';
import { useSpace } from '@/context/SpaceContext';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { MediaViewerModalProps } from './types';
import { SLIDE_GAP_PX, useViewerGestures } from './useViewerGestures';
import { ViewerCarouselSlide } from './ViewerCarouselSlide';
import { ViewerDetailsSheet } from './ViewerDetailsSheet';
import { ViewerThumbnailScrubber } from './ViewerThumbnailScrubber';

interface AlbumSummary {
  id: string;
  title: string;
  itemCount: number;
}

export function MediaViewerModal({
  items,
  currentIndex,
  onClose,
  onNavigate,
  onToggleFavorite,
}: MediaViewerModalProps) {
  const queryClient = useQueryClient();
  const { activeSpaceId } = useSpace();

  const [showInfo, setShowInfo] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [showOriginalRes, setShowOriginalRes] = useState(false);
  const [albumPickerOpen, setAlbumPickerOpen] = useState(false);
  const [showViewerNewAlbum, setShowViewerNewAlbum] = useState(false);
  const [newAlbumTitle, setNewAlbumTitle] = useState('');
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [currentHighResReady, setCurrentHighResReady] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const item = currentIndex !== null ? items[currentIndex] : undefined;
  const hasPrev = currentIndex !== null && currentIndex > 0;
  const hasNext = currentIndex !== null && currentIndex < items.length - 1;

  const albumsQuery = useQuery({
    queryKey: ['albums', activeSpaceId],
    enabled: Boolean(item) && albumPickerOpen,
    queryFn: () =>
      apiFetch<{ albums: AlbumSummary[] }>(
        activeSpaceId ? `/api/albums?spaceId=${activeSpaceId}` : '/api/albums',
      ),
  });

  const addToAlbumMutation = useMutation({
    mutationFn: ({ albumId, mediaId }: { albumId: string; mediaId: string }) =>
      apiFetch(`/api/albums/${albumId}/items`, {
        method: 'POST',
        body: JSON.stringify({ mediaIds: [mediaId] }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['albums'] });
      queryClient.invalidateQueries({ queryKey: ['album-detail'] });
      setAlbumPickerOpen(false);
    },
  });

  const createAndAddAlbumMutation = useMutation({
    mutationFn: async ({ title, mediaId }: { title: string; mediaId: string }) => {
      const created = await apiFetch<{ album: { id: string } }>('/api/albums', {
        method: 'POST',
        body: JSON.stringify({ title, spaceId: activeSpaceId || null }),
      });
      await apiFetch(`/api/albums/${created.album.id}/items`, {
        method: 'POST',
        body: JSON.stringify({ mediaIds: [mediaId] }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['albums'] });
      queryClient.invalidateQueries({ queryKey: ['album-detail'] });
      setNewAlbumTitle('');
      setShowViewerNewAlbum(false);
      setAlbumPickerOpen(false);
    },
  });

  const handleStartClose = useCallback(() => {
    setIsClosing(true);
    setAlbumPickerOpen(false);
    setMoreMenuOpen(false);
  }, []);

  const handleFinishClose = useCallback(() => {
    setIsClosing(false);
    setShowInfo(false);
    onClose();
  }, [onClose]);

  const {
    stageSize,
    isZoomed,
    trackX,
    dragX,
    dragY,
    dismissScale,
    bgOpacity,
    zoomScale,
    panX,
    panY,
    sheetPullY,
    bindGestures,
    handleStageDoubleClick,
    zoomByStep,
    resetZoomAnimated,
    commitSlideNavigation,
    animateCloseToHero,
  } = useViewerGestures({
    stageRef,
    item,
    currentIndex,
    hasPrev,
    hasNext,
    showInfo,
    isClosing,
    onSetShowInfo: setShowInfo,
    onNavigate,
    onStartClose: handleStartClose,
    onFinishClose: handleFinishClose,
  });

  // Live finger-tracked upward lift + details sheet peek before release
  const combinedStageY = useTransform(
    [dragY, sheetPullY],
    ([dy, sy]: number[]) => dy + (sy < 0 ? Math.max(-90, sy * 0.42) : 0),
  );
  const pullPreviewY = useTransform(sheetPullY, [-180, -8, 0], [0, 172, 220]);
  const pullPreviewOpacity = useTransform(sheetPullY, [-45, -6, 0], [1, 0.85, 0]);
  // Hide adjacent Prev/Next panels during Hero open, drag-to-dismiss & close scaling
  const neighborOpacity = useTransform(dismissScale, [0.995, 1], [0, 1]);

  // Reset per-photo transient UI state on slide change
  useEffect(() => {
    setShowOriginalRes(false);
    setAlbumPickerOpen(false);
    setShowViewerNewAlbum(false);
    setMoreMenuOpen(false);
    setIsClosing(false);
    setCurrentHighResReady(item?.mediaType !== 'image');
    if (item?.mediaType === 'image') {
      const fallback = window.setTimeout(() => setCurrentHighResReady(true), 900);
      return () => window.clearTimeout(fallback);
    }
  }, [currentIndex, item?.mediaType]);

  // Preload next-next neighbor only after current image has loaded so current HD loads first
  useEffect(() => {
    if (currentIndex === null || !currentHighResReady) return;
    const neighbor = items[currentIndex + 2];
    if (neighbor && neighbor.mediaType === 'image') {
      const preloader = new Image();
      preloader.src = `/api/media/${neighbor.id}/content?mode=view`;
      if (typeof preloader.decode === 'function') {
        preloader.decode().catch(() => undefined);
      }
    }
  }, [currentIndex, currentHighResReady, items]);

  // Prevent background page scrolling & iOS rubber-band overscroll while viewer is open
  useEffect(() => {
    if (currentIndex === null || !item) return;
    const prevOverflow = document.body.style.overflow;
    const prevOverscroll = document.documentElement.style.overscrollBehavior;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overscrollBehavior = 'none';
    return () => {
      document.body.style.overflow = prevOverflow;
      document.documentElement.style.overscrollBehavior = prevOverscroll;
    };
  }, [currentIndex, item]);

  // Desktop keyboard navigation & zoom shortcuts
  useEffect(() => {
    if (currentIndex === null || !item) return;

    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        if (e.key === 'Escape') target.blur();
        return;
      }

      if (e.key === 'Escape') {
        if (showInfo) {
          setShowInfo(false);
        } else if (isZoomed) {
          resetZoomAnimated();
        } else {
          animateCloseToHero();
        }
      } else if (e.key === 'ArrowLeft' && hasPrev) {
        commitSlideNavigation('prev');
      } else if (e.key === 'ArrowRight' && hasNext) {
        commitSlideNavigation('next');
      } else if (e.key === 'Home' && items.length > 0 && currentIndex > 0) {
        onNavigate(0);
      } else if (e.key === 'End' && items.length > 0 && currentIndex < items.length - 1) {
        onNavigate(items.length - 1);
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        zoomByStep(1.4);
      } else if (e.key === '-') {
        e.preventDefault();
        zoomByStep(1 / 1.4);
      } else if (e.key === '0' && isZoomed) {
        resetZoomAnimated();
      } else if (e.key.toLowerCase() === 'i') {
        setShowInfo((s) => !s);
      } else if (e.key.toLowerCase() === 'f') {
        onToggleFavorite(item.id);
      }
    };

    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [
    currentIndex,
    items.length,
    item,
    hasPrev,
    hasNext,
    showInfo,
    isZoomed,
    onNavigate,
    animateCloseToHero,
    commitSlideNavigation,
    resetZoomAnimated,
    zoomByStep,
    onToggleFavorite,
  ]);

  if (currentIndex === null || !item) return null;

  const prevItem = hasPrev ? items[currentIndex - 1] : null;
  const nextItem = hasNext ? items[currentIndex + 1] : null;
  const slideStride = stageSize.width + SLIDE_GAP_PX;

  const downloadUrl = `/api/media/${item.id}/content?download=1`;
  const captureDateObj = new Date(item.captureDate);
  const weekdayLabel = captureDateObj.toLocaleDateString(undefined, { weekday: 'long' });
  const timeLabel = captureDateObj.toLocaleTimeString(undefined, { timeStyle: 'short' });
  const fullDateLabel = captureDateObj.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const gestureBindings = bindGestures();

  return createPortal(
    <MotionConfig reducedMotion="user">
    <div
      role="dialog"
      aria-modal="true"
      aria-label={item.fileName}
      className="fixed inset-0 h-[100dvh] w-screen z-50 text-white flex flex-col overflow-hidden overscroll-none"
    >
      {/* Fading dark backdrop synced 1:1 with Hero open & drag-down dismiss */}
      <motion.div
        style={{ opacity: bgOpacity }}
        className="fixed inset-0 bg-black pointer-events-none"
      />

      {/* Top Overlay Header */}
      <motion.div
        style={{
          opacity: isClosing ? 0 : bgOpacity,
          paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
          paddingLeft: 'max(0.75rem, env(safe-area-inset-left))',
          paddingRight: 'max(0.75rem, env(safe-area-inset-right))',
        }}
        className={cn(
          'pointer-events-none fixed top-0 left-0 right-0 z-30 sm:px-5 lg:px-6 transition-all duration-150',
          showInfo && 'md:right-96 lg:right-[400px]',
        )}
      >
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-3 min-w-0 justify-start">
            <button
              type="button"
              onClick={() => (showInfo ? setShowInfo(false) : animateCloseToHero())}
              aria-label="Back to gallery"
              className="pointer-events-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/15 bg-zinc-900/75 backdrop-blur-md text-white hover:bg-zinc-800 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white transition-all"
            >
              <ChevronLeft className="h-5 w-5 md:h-6 md:w-6" aria-hidden="true" />
            </button>

            <div className="hidden sm:flex items-center gap-2 min-w-0 pointer-events-auto">
              <span className="text-sm md:text-base font-medium text-white truncate max-w-[26vw] lg:max-w-[30vw]">
                {item.fileName}
              </span>
              <span className="hidden lg:inline text-xs text-white/55 shrink-0">
                {currentIndex + 1} / {items.length}
              </span>
            </div>
          </div>

          <div className="pointer-events-auto justify-self-center rounded-full border border-white/15 bg-zinc-900/75 backdrop-blur-md px-4 py-1 md:px-5 md:py-1.5 text-center shadow-lg max-w-[58vw] sm:max-w-xs">
            <div className="text-xs md:text-sm font-semibold leading-tight truncate">
              {weekdayLabel}
            </div>
            <div className="text-[11px] md:text-xs text-white/75 leading-tight truncate">
              {fullDateLabel} · {timeLabel}
            </div>
          </div>

          <div className="relative pointer-events-auto justify-self-end">
            <button
              type="button"
              onClick={() => setMoreMenuOpen((v) => !v)}
              aria-label="More options"
              aria-expanded={moreMenuOpen}
              className="flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-zinc-900/75 backdrop-blur-md text-white hover:bg-zinc-800 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white transition-all"
            >
              <MoreHorizontal className="h-5 w-5 md:h-6 md:w-6" aria-hidden="true" />
            </button>

            {moreMenuOpen && (
              <div className="absolute right-0 mt-2 w-64 rounded-2xl border border-white/15 bg-zinc-900/95 backdrop-blur-xl p-2 shadow-2xl text-xs space-y-1">
                <div className="px-2.5 py-1.5 border-b border-white/10">
                  <div className="font-medium text-white truncate">{item.fileName}</div>
                  <div className="text-[11px] text-white/55 mt-0.5">
                    Item {currentIndex + 1} of {items.length}
                  </div>
                </div>
                {item.mediaType === 'image' && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowOriginalRes((v) => !v);
                      setMoreMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 rounded-xl px-2.5 py-2 hover:bg-white/10 text-left"
                  >
                    <Maximize2 className="h-4 w-4 text-white/75" aria-hidden="true" />
                    <span>
                      {showOriginalRes ? 'Switch to Screen-Fit View' : 'Load Original Quality'}
                    </span>
                  </button>
                )}
                {item.webViewLink && (
                  <a
                    href={item.webViewLink}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full flex items-center gap-2 rounded-xl px-2.5 py-2 hover:bg-white/10"
                    onClick={() => setMoreMenuOpen(false)}
                  >
                    <ExternalLink className="h-4 w-4 text-white/75" aria-hidden="true" />
                    <span>Open in Google Drive</span>
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      </motion.div>

      {/* Viewer Main Stage: 3-Panel Swipe Carousel + Hero/Drag Wrapper + Details */}
      <div className="relative z-10 flex-1 flex flex-col md:flex-row min-h-0">
        <div
          ref={stageRef}
          {...gestureBindings}
          onClick={() => {
            if (moreMenuOpen) setMoreMenuOpen(false);
            if (albumPickerOpen) setAlbumPickerOpen(false);
            if (showInfo && typeof window !== 'undefined' && window.innerWidth < 768) {
              setShowInfo(false);
            }
          }}
          onDoubleClick={(e) => {
            handleStageDoubleClick(e.clientX, e.clientY);
          }}
          className={cn(
            'relative flex items-center justify-center overflow-hidden touch-none select-none transition-all duration-200',
            showInfo
              ? 'h-[36dvh] shrink-0 md:h-auto md:flex-1 pt-14 md:pt-16 md:pb-24 md:px-14'
              : 'flex-1 md:pt-16 md:pb-24 md:px-16',
            item.mediaType === 'image' && (isZoomed ? 'cursor-grab active:cursor-grabbing' : 'md:cursor-zoom-in'),
          )}
        >
          {hasPrev && !isZoomed && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                commitSlideNavigation('prev');
              }}
              className={cn(
                'hidden md:flex absolute left-4 lg:left-6 z-20 h-12 w-12 lg:h-14 lg:w-14 items-center justify-center rounded-full border border-white/15 bg-black/50 backdrop-blur-md text-white hover:bg-black/80 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white transition-all',
              )}
              aria-label="Previous"
            >
              <ChevronLeft className="h-6 w-6 lg:h-7 lg:w-7" aria-hidden="true" />
            </button>
          )}

          {/* Outer Hero/Dismiss + Drag-Up Stage Lift GPU transform wrapper */}
          <motion.div
            style={{
              x: dragX,
              y: combinedStageY,
              scale: dismissScale,
              willChange: 'transform',
            }}
            className="relative w-full h-full overflow-hidden"
          >
            {/* Inner 3-panel swipe track (Prev | Current | Next) */}
            <motion.div
              style={{
                x: trackX,
                willChange: 'transform',
              }}
              className="relative w-full h-full"
            >
              {prevItem && (
                <motion.div
                  key={prevItem.id}
                  style={{ x: -slideStride, opacity: neighborOpacity }}
                  className="absolute inset-0"
                >
                  <ViewerCarouselSlide
                    item={prevItem}
                    isCurrent={false}
                    showOriginalRes={false}
                    showInfo={showInfo}
                    deferHighRes={!currentHighResReady}
                  />
                </motion.div>
              )}

              <div key={item.id} className="absolute inset-0">
                <ViewerCarouselSlide
                  item={item}
                  isCurrent
                  showOriginalRes={showOriginalRes}
                  showInfo={showInfo}
                  onHighResLoaded={() => setCurrentHighResReady(true)}
                  zoomScale={zoomScale}
                  panX={panX}
                  panY={panY}
                />
              </div>

              {nextItem && (
                <motion.div
                  key={nextItem.id}
                  style={{ x: slideStride, opacity: neighborOpacity }}
                  className="absolute inset-0"
                >
                  <ViewerCarouselSlide
                    item={nextItem}
                    isCurrent={false}
                    showOriginalRes={false}
                    showInfo={showInfo}
                    deferHighRes={!currentHighResReady}
                  />
                </motion.div>
              )}
            </motion.div>
          </motion.div>

          {hasNext && !isZoomed && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                commitSlideNavigation('next');
              }}
              className="hidden md:flex absolute right-4 lg:right-6 z-20 h-12 w-12 lg:h-14 lg:w-14 items-center justify-center rounded-full border border-white/15 bg-black/50 backdrop-blur-md text-white hover:bg-black/80 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white transition-all"
              aria-label="Next"
            >
              <ChevronRight className="h-6 w-6 lg:h-7 lg:w-7" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Live finger-tracked drag-up details sheet peek (before release) */}
        {!showInfo && (
          <motion.div
            style={{
              y: pullPreviewY,
              opacity: pullPreviewOpacity,
              willChange: 'transform, opacity',
            }}
            aria-hidden="true"
            className="pointer-events-none md:hidden fixed inset-x-0 bottom-0 z-20 rounded-t-3xl border-t border-white/15 bg-zinc-950/95 backdrop-blur-xl px-4 pt-3 pb-28 shadow-2xl"
          >
            <div className="flex justify-center pb-2">
              <div className="h-1 w-10 rounded-full bg-white/30" />
            </div>
            <div className="rounded-2xl border border-white/10 bg-zinc-900/90 p-3.5 space-y-1">
              <div className="text-sm font-medium text-white">
                {weekdayLabel} · {fullDateLabel} · {timeLabel}
              </div>
              <div className="text-xs text-white/55 truncate">{item.fileName}</div>
            </div>
          </motion.div>
        )}

        {/* Finger-Tracked / Animated Details Sheet (bottom sheet on mobile, right sidebar on md+) */}
        <AnimatePresence>
          {showInfo && (
            <ViewerDetailsSheet
              key="details-sheet"
              item={item}
              sheetPullY={sheetPullY}
              onCloseSheet={() => setShowInfo(false)}
            />
          )}
        </AnimatePresence>
      </div>

      {/* Bottom Interactive Scrubber + Glass Dock */}
      <motion.div
        style={{
          opacity: isClosing ? 0 : bgOpacity,
          paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
          paddingLeft: 'max(1rem, env(safe-area-inset-left))',
          paddingRight: 'max(1rem, env(safe-area-inset-right))',
        }}
        className={cn(
          'pointer-events-none fixed bottom-0 left-0 right-0 z-30 flex flex-col items-center gap-2.5 md:gap-3 transition-all duration-150',
          showInfo && 'md:right-96 lg:right-[400px]',
        )}
      >
        {!isZoomed && (
          <div className={cn('w-full flex justify-center', showInfo && 'hidden md:flex')}>
            <ViewerThumbnailScrubber
              items={items}
              currentIndex={currentIndex}
              onNavigate={onNavigate}
            />
          </div>
        )}

        <div className="relative w-full max-w-md md:max-w-lg flex items-center justify-between gap-3">
          {/* Left Circle: Download */}
          <a
            href={downloadUrl}
            aria-label="Download original"
            className="pointer-events-auto flex h-11 w-11 md:h-12 md:w-12 items-center justify-center rounded-full border border-white/15 bg-zinc-900/80 backdrop-blur-md text-white hover:bg-zinc-800 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white transition-all shadow-lg"
          >
            <Download className="h-5 w-5 md:h-[22px] md:w-[22px]" aria-hidden="true" />
          </a>

          {/* Center Pill: Favorite | Info (ⓘ) | Add to Album */}
          <div className="pointer-events-auto flex items-center gap-1 md:gap-2 rounded-full border border-white/15 bg-zinc-900/85 backdrop-blur-md px-2 py-1 md:px-3 md:py-1.5 shadow-xl">
            <button
              type="button"
              onClick={() => onToggleFavorite(item.id)}
              aria-label="Favorite"
              aria-pressed={item.isFavorite}
              className="flex h-10 w-11 md:h-10 md:w-14 items-center justify-center rounded-full hover:bg-white/10 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white transition-all"
            >
              <Heart
                aria-hidden="true"
                className={cn(
                  'h-5 w-5 md:h-[22px] md:w-[22px]',
                  item.isFavorite ? 'fill-rose-500 text-rose-500' : 'text-white',
                )}
              />
            </button>

            <button
              type="button"
              onClick={() => setShowInfo((v) => !v)}
              aria-label="Photo details"
              aria-expanded={showInfo}
              className={cn(
                'flex h-10 w-11 md:h-10 md:w-14 items-center justify-center rounded-full active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white transition-all',
                showInfo ? 'bg-white text-black' : 'text-white hover:bg-white/10',
              )}
            >
              <Info className="h-5 w-5 md:h-[22px] md:w-[22px]" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setAlbumPickerOpen((v) => !v)}
              aria-label="Add to album"
              aria-expanded={albumPickerOpen}
              className={cn(
                'flex h-10 w-11 md:h-10 md:w-14 items-center justify-center rounded-full active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white transition-all',
                albumPickerOpen ? 'bg-white/20 text-white' : 'text-white hover:bg-white/10',
              )}
            >
              <FolderPlus className="h-5 w-5 md:h-[22px] md:w-[22px]" aria-hidden="true" />
            </button>
          </div>

          {/* Right Circle: Open in Drive */}
          {item.webViewLink ? (
            <a
              href={item.webViewLink}
              target="_blank"
              rel="noreferrer"
              aria-label="Open in Google Drive"
              className="pointer-events-auto flex h-11 w-11 md:h-12 md:w-12 items-center justify-center rounded-full border border-white/15 bg-zinc-900/80 backdrop-blur-md text-white hover:bg-zinc-800 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white transition-all shadow-lg"
            >
              <ExternalLink className="h-5 w-5 md:h-[22px] md:w-[22px]" aria-hidden="true" />
            </a>
          ) : (
            <div className="h-11 w-11 md:h-12 md:w-12" aria-hidden="true" />
          )}

          {/* Upward Album Picker Popover (Existing Albums First, Expandable New Album) */}
          {albumPickerOpen && (
            <div className="pointer-events-auto absolute bottom-14 md:bottom-16 right-0 w-72 rounded-2xl border border-white/15 bg-zinc-900/95 backdrop-blur-xl p-3 shadow-2xl z-40 space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-semibold text-white/85">Add to Album</span>
                <button
                  type="button"
                  onClick={() => {
                    setAlbumPickerOpen(false);
                    setShowViewerNewAlbum(false);
                  }}
                  className="text-white/50 hover:text-white"
                  aria-label="Close"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
              {(albumsQuery.data?.albums ?? []).length === 0 ? (
                <div className="text-xs text-white/55 px-1 py-1.5">
                  No existing albums yet. Create one below.
                </div>
              ) : (
                <div className="max-h-48 overflow-y-auto space-y-0.5">
                  {albumsQuery.data!.albums.map((alb) => (
                    <button
                      key={alb.id}
                      type="button"
                      className="w-full text-left px-2.5 py-2 rounded-xl text-xs hover:bg-white/10 flex items-center justify-between"
                      onClick={() =>
                        addToAlbumMutation.mutate({ albumId: alb.id, mediaId: item.id })
                      }
                    >
                      <span className="truncate">{alb.title}</span>
                      <span className="text-white/50">{alb.itemCount}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="border-t border-white/10 pt-2">
                {!showViewerNewAlbum ? (
                  <button
                    type="button"
                    onClick={() => setShowViewerNewAlbum(true)}
                    className="w-full flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/10"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>New Album</span>
                  </button>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!newAlbumTitle.trim() || createAndAddAlbumMutation.isPending) return;
                      createAndAddAlbumMutation.mutate({
                        title: newAlbumTitle.trim(),
                        mediaId: item.id,
                      });
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      value={newAlbumTitle}
                      onChange={(e) => setNewAlbumTitle(e.target.value)}
                      placeholder="New album name..."
                      className="h-8 flex-1 min-w-0 rounded-lg border border-white/15 bg-white/10 px-2.5 text-base md:text-xs text-white placeholder:text-white/45 focus:outline-none focus:ring-1 focus:ring-white/40"
                    />
                    <button
                      type="submit"
                      disabled={!newAlbumTitle.trim() || createAndAddAlbumMutation.isPending}
                      aria-label="Create album and add photo"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-black hover:bg-white/90 disabled:opacity-40"
                    >
                      {createAndAddAlbumMutation.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Plus className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </div>
    </MotionConfig>,
    document.body,
  );
}
