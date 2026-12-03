import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FolderOpen,
  FolderPlus,
  Heart,
  Info,
  Loader2,
  MapPin,
  Maximize2,
  MoreHorizontal,
  Plus,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { useSpace } from '@/context/SpaceContext';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { MediaFileItem } from '@/types';

interface AlbumSummary {
  id: string;
  title: string;
  itemCount: number;
}

function formatBytes(bytes: number): string {
  if (!bytes) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let i = 0;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i++;
  }
  return `${val.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function getFormatLabel(item: MediaFileItem): string {
  const extMatch = item.fileName.match(/\.([a-zA-Z0-9]+)$/);
  if (extMatch) return extMatch[1].toUpperCase();
  const mimePart = item.mimeType.split('/')[1];
  return (mimePart || item.mediaType).toUpperCase();
}

function getMegapixelsLabel(width?: number, height?: number): string | null {
  if (!width || !height) return null;
  const mp = (width * height) / 1_000_000;
  return `${mp >= 10 ? Math.round(mp) : Math.max(1, Number(mp.toFixed(1)))} MP`;
}

function getTouchDistance(t1: React.Touch, t2: React.Touch): number {
  const dx = t1.clientX - t2.clientX;
  const dy = t1.clientY - t2.clientY;
  return Math.hypot(dx, dy);
}

export function MediaViewerModal({
  items,
  currentIndex,
  onClose,
  onNavigate,
  onToggleFavorite,
}: {
  items: MediaFileItem[];
  currentIndex: number | null;
  onClose: () => void;
  onNavigate: (nextIndex: number) => void;
  onToggleFavorite: (mediaId: string) => void;
}) {
  const queryClient = useQueryClient();
  const { activeSpaceId } = useSpace();

  const [showInfo, setShowInfo] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [swipeDragX, setSwipeDragX] = useState(0);
  const [showOriginalRes, setShowOriginalRes] = useState(false);
  const [albumPickerOpen, setAlbumPickerOpen] = useState(false);
  const [showViewerNewAlbum, setShowViewerNewAlbum] = useState(false);
  const [newAlbumTitle, setNewAlbumTitle] = useState('');
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const detailsScrollRef = useRef<HTMLDivElement | null>(null);

  const mouseDragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ active: false, startX: 0, startY: 0, origX: 0, origY: 0 });

  const touchRef = useRef<{
    mode: 'none' | 'pan' | 'pinch' | 'swipe';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    pinchStartDist: number;
    pinchStartZoom: number;
    lastTapAt: number;
  }>({
    mode: 'none',
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
    pinchStartDist: 0,
    pinchStartZoom: 1,
    lastTapAt: 0,
  });

  const sheetDragRef = useRef<{ active: boolean; startY: number }>({ active: false, startY: 0 });

  const item = currentIndex !== null ? items[currentIndex] : undefined;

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

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setSwipeDragX(0);
    setShowOriginalRes(false);
    setAlbumPickerOpen(false);
    setShowViewerNewAlbum(false);
    setMoreMenuOpen(false);
    setLoadedSrc(null);
  }, [currentIndex]);

  // Mouse wheel zoom in/out on desktop
  useEffect(() => {
    const el = stageRef.current;
    if (!el || currentIndex === null || !item || item.mediaType !== 'image') return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const step = e.deltaY < 0 ? 0.2 : -0.2;
      setZoom((prev) => {
        const next = Math.min(5, Math.max(1, Number((prev + step).toFixed(2))));
        if (next <= 1.01) setPan({ x: 0, y: 0 });
        return next;
      });
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [currentIndex, item]);

  // Preload & decode adjacent images so Prev/Next navigation feels instant
  useEffect(() => {
    if (currentIndex === null) return;
    const neighborIndices = [currentIndex + 1, currentIndex + 2, currentIndex - 1];
    for (const idx of neighborIndices) {
      const neighbor = items[idx];
      if (neighbor && neighbor.mediaType === 'image') {
        const preloader = new Image();
        preloader.src = `/api/media/${neighbor.id}/content?mode=view`;
        if (typeof preloader.decode === 'function') {
          preloader.decode().catch(() => undefined);
        }
      }
    }
  }, [currentIndex, items]);

  // Keyboard shortcuts on desktop
  useEffect(() => {
    if (currentIndex === null || !item) return;

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showInfo) {
          setShowInfo(false);
        } else {
          onClose();
        }
      } else if (e.key === 'ArrowLeft' && currentIndex > 0) {
        onNavigate(currentIndex - 1);
      } else if (e.key === 'ArrowRight' && currentIndex < items.length - 1) {
        onNavigate(currentIndex + 1);
      } else if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(5, Number((z + 0.25).toFixed(2))));
      } else if (e.key === '-') {
        setZoom((z) => {
          const next = Math.max(1, Number((z - 0.25).toFixed(2)));
          if (next <= 1.01) setPan({ x: 0, y: 0 });
          return next;
        });
      } else if (e.key.toLowerCase() === 'i') {
        setShowInfo((s) => !s);
      } else if (e.key.toLowerCase() === 'f') {
        onToggleFavorite(item.id);
      }
    };

    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [currentIndex, item, items.length, showInfo, onClose, onNavigate, onToggleFavorite]);

  const scrubberWindow = useMemo(() => {
    if (currentIndex === null) return [];
    const start = Math.max(0, currentIndex - 6);
    const end = Math.min(items.length, currentIndex + 7);
    return items.slice(start, end).map((entry, offset) => ({
      item: entry,
      index: start + offset,
    }));
  }, [items, currentIndex]);

  if (currentIndex === null || !item) return null;

  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex < items.length - 1;
  const contentUrl =
    item.mediaType === 'image' && !showOriginalRes
      ? `/api/media/${item.id}/content?mode=view`
      : `/api/media/${item.id}/content`;
  const thumbUrl = `/api/media/${item.id}/thumbnail`;
  const downloadUrl = `/api/media/${item.id}/content?download=1`;
  const isHighResLoaded = loadedSrc === contentUrl;

  const captureDateObj = new Date(item.captureDate);
  const weekdayLabel = captureDateObj.toLocaleDateString(undefined, { weekday: 'long' });
  const timeLabel = captureDateObj.toLocaleTimeString(undefined, { timeStyle: 'short' });
  const fullDateLabel = captureDateObj.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const formatBadge = getFormatLabel(item);
  const mpLabel = getMegapixelsLabel(item.width, item.height);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (item.mediaType === 'video') return;

    if (e.touches.length === 2) {
      touchRef.current.mode = 'pinch';
      touchRef.current.pinchStartDist = getTouchDistance(e.touches[0], e.touches[1]);
      touchRef.current.pinchStartZoom = zoom;
      setSwipeDragX(0);
      return;
    }

    if (e.touches.length === 1) {
      const now = Date.now();
      const t = e.touches[0];

      // Double-tap zoom toggle
      if (now - touchRef.current.lastTapAt < 280) {
        touchRef.current.lastTapAt = 0;
        if (zoom > 1.05) {
          setZoom(1);
          setPan({ x: 0, y: 0 });
        } else {
          setZoom(2.5);
        }
        return;
      }
      touchRef.current.lastTapAt = now;

      touchRef.current.startX = t.clientX;
      touchRef.current.startY = t.clientY;
      touchRef.current.origX = pan.x;
      touchRef.current.origY = pan.y;
      touchRef.current.mode = zoom > 1.05 ? 'pan' : 'swipe';
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchRef.current.mode === 'pinch' && e.touches.length === 2) {
      const dist = getTouchDistance(e.touches[0], e.touches[1]);
      if (touchRef.current.pinchStartDist > 0) {
        const nextZoom = Math.min(
          5,
          Math.max(1, touchRef.current.pinchStartZoom * (dist / touchRef.current.pinchStartDist)),
        );
        setZoom(Number(nextZoom.toFixed(2)));
        if (nextZoom <= 1.02) {
          setPan({ x: 0, y: 0 });
        }
      }
      return;
    }

    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - touchRef.current.startX;
    const dy = t.clientY - touchRef.current.startY;

    if (touchRef.current.mode === 'pan') {
      setPan({
        x: touchRef.current.origX + dx,
        y: touchRef.current.origY + dy,
      });
    } else if (touchRef.current.mode === 'swipe' && Math.abs(dx) > Math.abs(dy)) {
      // Dampen horizontal drag slightly at edges
      if ((dx > 0 && !hasPrev) || (dx < 0 && !hasNext)) {
        setSwipeDragX(dx * 0.25);
      } else {
        setSwipeDragX(dx);
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchRef.current.mode === 'pinch') {
      if (zoom <= 1.05) {
        setZoom(1);
        setPan({ x: 0, y: 0 });
      }
      touchRef.current.mode = 'none';
      return;
    }

    if (touchRef.current.mode === 'swipe' && e.changedTouches.length === 1) {
      const t = e.changedTouches[0];
      const dx = t.clientX - touchRef.current.startX;
      const dy = t.clientY - touchRef.current.startY;

      if (Math.abs(dy) > Math.abs(dx)) {
        if (dy < -50 && !showInfo) {
          setShowInfo(true);
        } else if (dy > 90 && !showInfo) {
          onClose();
        } else if (dy > 60 && showInfo) {
          setShowInfo(false);
        }
      } else if (Math.abs(dx) > 48) {
        if (dx < 0 && hasNext) {
          onNavigate(currentIndex + 1);
        } else if (dx > 0 && hasPrev) {
          onNavigate(currentIndex - 1);
        }
      }
    }

    setSwipeDragX(0);
    touchRef.current.mode = 'none';
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={item.fileName}
      className="fixed inset-0 z-50 bg-black text-white flex flex-col animate-in fade-in duration-200"
    >
      {/* Top Overlay Header (iOS Photos style on phone, filename + date + controls on tablet/PC) */}
      <div
        style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}
        className="pointer-events-none fixed top-0 inset-x-0 z-30 px-3 sm:px-5 lg:px-6"
      >
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-3 min-w-0 justify-start">
            <button
              type="button"
              onClick={() => (showInfo ? setShowInfo(false) : onClose())}
              aria-label="Back to gallery"
              className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-zinc-900/75 backdrop-blur-md text-white hover:bg-zinc-800 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white transition-all"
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
                      setZoom(1);
                      setPan({ x: 0, y: 0 });
                      setMoreMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 rounded-xl px-2.5 py-2 hover:bg-white/10 text-left"
                  >
                    <Maximize2 className="h-4 w-4 text-white/75" />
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
                    <ExternalLink className="h-4 w-4 text-white/75" />
                    <span>Open in Google Drive</span>
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Content Area: Photo Stage + iPhone Swipe-Up / Side Details */}
      <div className="flex-1 flex flex-col md:flex-row min-h-0">
        {/* Media Stage */}
        <div
          ref={stageRef}
          onClick={() => {
            if (moreMenuOpen) setMoreMenuOpen(false);
            if (albumPickerOpen) setAlbumPickerOpen(false);
            if (showInfo && typeof window !== 'undefined' && window.innerWidth < 768) {
              setShowInfo(false);
            }
          }}
          onMouseDown={(e) => {
            if (zoom <= 1.05 || item.mediaType !== 'image') return;
            mouseDragRef.current = {
              active: true,
              startX: e.clientX,
              startY: e.clientY,
              origX: pan.x,
              origY: pan.y,
            };
          }}
          onMouseMove={(e) => {
            if (!mouseDragRef.current.active) return;
            setPan({
              x: mouseDragRef.current.origX + (e.clientX - mouseDragRef.current.startX),
              y: mouseDragRef.current.origY + (e.clientY - mouseDragRef.current.startY),
            });
          }}
          onMouseUp={() => {
            mouseDragRef.current.active = false;
          }}
          onMouseLeave={() => {
            mouseDragRef.current.active = false;
          }}
          onDoubleClick={() => {
            if (item.mediaType !== 'image') return;
            if (zoom > 1.05) {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            } else {
              setZoom(2.5);
            }
          }}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          className={cn(
            'relative flex items-center justify-center overflow-hidden touch-none transition-all duration-200',
            showInfo
              ? 'h-[36dvh] shrink-0 md:h-auto md:flex-1 pt-14 md:pt-16 md:pb-24 md:px-14'
              : 'flex-1 md:pt-16 md:pb-24 md:px-16',
            zoom > 1.05 && item.mediaType === 'image' ? 'cursor-grab active:cursor-grabbing' : '',
          )}
        >
          {hasPrev && !showInfo && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onNavigate(currentIndex - 1);
              }}
              className="hidden md:flex absolute left-4 lg:left-6 z-10 h-12 w-12 lg:h-14 lg:w-14 items-center justify-center rounded-full border border-white/15 bg-black/50 backdrop-blur-md text-white hover:bg-black/80 active:scale-95 transition-all"
              aria-label="Previous"
            >
              <ChevronLeft className="h-6 w-6 lg:h-7 lg:w-7" />
            </button>
          )}

          {item.mediaType === 'video' ? (
            <video
              key={item.id}
              src={contentUrl}
              controls
              autoPlay
              playsInline
              className="max-h-full max-w-full object-contain"
            />
          ) : (
            <div className="relative flex items-center justify-center h-full w-full animate-in fade-in zoom-in-95 duration-200">
              {!isHighResLoaded && (
                <>
                  <img
                    src={thumbUrl}
                    alt={item.fileName}
                    draggable={false}
                    style={{
                      transform: `translate(${pan.x + swipeDragX}px, ${pan.y}px) scale(${zoom})`,
                    }}
                    className="max-h-full max-w-full object-contain opacity-90 transition-transform duration-75 select-none"
                  />
                  <div className="absolute bottom-24 md:bottom-24 right-4 flex items-center gap-1.5 rounded-full bg-black/65 backdrop-blur-md px-2.5 py-1 text-[11px] text-white/90">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Loading HD...
                  </div>
                </>
              )}
              <img
                key={contentUrl}
                src={contentUrl}
                alt={item.fileName}
                draggable={false}
                onLoad={() => setLoadedSrc(contentUrl)}
                style={{
                  transform: `translate(${pan.x + swipeDragX}px, ${pan.y}px) scale(${zoom})`,
                }}
                className={cn(
                  'transition-transform duration-75 select-none',
                  !isHighResLoaded && 'opacity-0 absolute pointer-events-none',
                  showOriginalRes
                    ? 'max-w-none max-h-none'
                    : 'max-h-full max-w-full object-contain',
                )}
              />
            </div>
          )}

          {hasNext && !showInfo && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onNavigate(currentIndex + 1);
              }}
              className="hidden md:flex absolute right-4 lg:right-6 z-10 h-12 w-12 lg:h-14 lg:w-14 items-center justify-center rounded-full border border-white/15 bg-black/50 backdrop-blur-md text-white hover:bg-black/80 active:scale-95 transition-all"
              aria-label="Next"
            >
              <ChevronRight className="h-6 w-6 lg:h-7 lg:w-7" />
            </button>
          )}
        </div>

        {/* iPhone-Style Details Sheet (bottom sheet on mobile when dragged up / ⓘ, side panel on desktop) */}
        {showInfo && (
          <aside
            ref={detailsScrollRef}
            onTouchStart={(e) => {
              if (e.touches.length === 1 && (detailsScrollRef.current?.scrollTop ?? 0) <= 2) {
                sheetDragRef.current = { active: true, startY: e.touches[0].clientY };
              }
            }}
            onTouchEnd={(e) => {
              if (sheetDragRef.current.active && e.changedTouches.length === 1) {
                const dy = e.changedTouches[0].clientY - sheetDragRef.current.startY;
                if (dy > 55 && (detailsScrollRef.current?.scrollTop ?? 0) <= 2) {
                  setShowInfo(false);
                }
              }
              sheetDragRef.current.active = false;
            }}
            className="flex-1 md:flex-none md:w-96 md:border-l border-white/10 bg-black md:bg-zinc-950/95 px-4 pt-3 pb-28 md:pt-20 md:pb-24 overflow-y-auto space-y-3 shrink-0"
          >
            {/* Mobile drag handle */}
            <div className="flex justify-center md:hidden pb-1">
              <div className="h-1 w-10 rounded-full bg-white/25" />
            </div>

            {/* Card 1: Date, Time & Full Filename */}
            <div className="rounded-2xl border border-white/10 bg-zinc-900/90 p-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-medium text-white">
                  {weekdayLabel} · {fullDateLabel} · {timeLabel}
                </div>
                <Badge
                  variant={item.isDateEstimated ? 'warning' : 'success'}
                  className="text-[10px] shrink-0"
                >
                  {item.isDateEstimated ? 'Est.' : 'Exact'}
                </Badge>
              </div>
              <div className="text-xs text-white/55 break-all">{item.fileName}</div>
            </div>

            {/* Card 2: Camera, Lens & Technical Spec Strip */}
            <div className="rounded-2xl border border-white/10 bg-zinc-900/90 overflow-hidden text-xs">
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 border-b border-white/10">
                <span className="font-medium text-white truncate">
                  {item.camera?.make || item.camera?.model
                    ? [item.camera.make, item.camera.model].filter(Boolean).join(' ')
                    : 'No camera information'}
                </span>
                <span className="rounded-md border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-white/90 shrink-0">
                  {formatBadge}
                </span>
              </div>

              <div className="px-3.5 py-2.5 space-y-1 text-white/70">
                <div>{item.camera?.lensModel || 'No lens information'}</div>
                <div className="text-white/55">
                  {[
                    mpLabel,
                    item.width && item.height ? `${item.width} × ${item.height}` : null,
                    formatBytes(item.fileSize),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </div>

              <div className="grid grid-cols-5 divide-x divide-white/10 border-t border-white/10 text-center text-[11px] text-white/75">
                <div className="py-2 px-1 truncate">
                  {item.camera?.iso ? `ISO ${item.camera.iso}` : '—'}
                </div>
                <div className="py-2 px-1 truncate">
                  {item.camera?.focalLength || '—'}
                </div>
                <div className="py-2 px-1 truncate capitalize">
                  {item.captureDateSource || '—'}
                </div>
                <div className="py-2 px-1 truncate">
                  {item.camera?.fNumber ? `ƒ/${item.camera.fNumber}` : '—'}
                </div>
                <div className="py-2 px-1 truncate">
                  {item.camera?.exposureTime ? `${item.camera.exposureTime}s` : '—'}
                </div>
              </div>
            </div>

            {/* Card 3: Location */}
            <div className="rounded-2xl border border-white/10 bg-zinc-900/90 p-3.5 flex items-start gap-2.5 text-xs">
              <MapPin className="h-4 w-4 text-white/55 shrink-0 mt-0.5" />
              {item.gps ? (
                <div className="space-y-0.5 min-w-0">
                  <div className="font-medium text-white">
                    {[item.gps.locationName, item.gps.city, item.gps.state, item.gps.country]
                      .filter(Boolean)
                      .slice(0, 3)
                      .join(', ') || 'GPS Location Tagged'}
                  </div>
                  <div className="text-white/50 font-mono text-[11px]">
                    {item.gps.latitude.toFixed(5)}, {item.gps.longitude.toFixed(5)}
                  </div>
                </div>
              ) : (
                <div className="text-white/50">No location information</div>
              )}
            </div>

            {/* Card 4: Linked Folder & Drive Link */}
            <div className="rounded-2xl border border-white/10 bg-zinc-900/90 p-3.5 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-start gap-2.5 min-w-0">
                <FolderOpen className="h-4 w-4 text-white/55 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-white/55">Folder</div>
                  <div className="font-medium text-white truncate">
                    {(item.folderLabels || []).join(', ') || 'Linked Folder'}
                  </div>
                </div>
              </div>
              {item.webViewLink && (
                <a
                  href={item.webViewLink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-white/20 shrink-0"
                >
                  <ExternalLink className="h-3 w-3" />
                  Drive
                </a>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Bottom Floating Thumbnail Strip + iOS Glass Dock */}
      <div
        style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
        className="pointer-events-none fixed bottom-0 inset-x-0 z-30 flex flex-col items-center gap-2.5 md:gap-3 px-4"
      >
        {!showInfo && scrubberWindow.length > 1 && (
          <div className="pointer-events-auto flex items-center justify-center gap-1 md:gap-1.5 max-w-full overflow-x-auto px-2 py-1">
            {scrubberWindow.map(({ item: thumbItem, index }) => {
              const active = index === currentIndex;
              return (
                <button
                  key={thumbItem.id}
                  type="button"
                  onClick={() => onNavigate(index)}
                  aria-label={`View item ${index + 1}`}
                  className={cn(
                    'h-9 md:h-11 lg:h-12 overflow-hidden rounded-sm transition-all shrink-0',
                    active
                      ? 'w-9 md:w-11 lg:w-12 ring-2 ring-white scale-110 mx-1'
                      : 'w-5 md:w-7 lg:w-8 opacity-60 hover:opacity-100',
                  )}
                >
                  <img
                    src={`/api/media/${thumbItem.id}/thumbnail`}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                </button>
              );
            })}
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

          {/* Right Circle: Open in Drive (or balanced spacer) */}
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

          {/* Upward Album Picker Popover */}
          {albumPickerOpen && (
            <div className="pointer-events-auto absolute bottom-14 md:bottom-16 right-0 w-72 rounded-2xl border border-white/15 bg-zinc-900/95 backdrop-blur-xl p-3 shadow-2xl z-40 space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-semibold text-white/85">Add to Album</span>
                <button
                  type="button"
                  onClick={() => setAlbumPickerOpen(false)}
                  className="text-white/50 hover:text-white"
                  aria-label="Close"
                >
                  <X className="h-3.5 w-3.5" />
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
                    <Plus className="h-3.5 w-3.5" />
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
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Plus className="h-4 w-4" />
                      )}
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
