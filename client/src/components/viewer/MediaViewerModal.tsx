import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Calendar,
  Camera,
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
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
  const [showInfo, setShowInfo] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  );
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [showOriginalRes, setShowOriginalRes] = useState(false);
  const [albumPickerOpen, setAlbumPickerOpen] = useState(false);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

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
      setAlbumPickerOpen(false);
    },
  });

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setShowOriginalRes(false);
    setAlbumPickerOpen(false);
    setLoadedSrc(null);
  }, [currentIndex]);

  // Mouse wheel zoom in/out on the viewer stage
  useEffect(() => {
    const el = stageRef.current;
    if (!el || currentIndex === null || !item || item.mediaType !== 'image') return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const step = e.deltaY < 0 ? 0.2 : -0.2;
      setZoom((prev) => {
        const next = Math.min(5, Math.max(0.5, Number((prev + step).toFixed(2))));
        if (next <= 1) setPan({ x: 0, y: 0 });
        return next;
      });
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [currentIndex, item]);

  // Preload adjacent images so switching with Prev/Next is instant
  useEffect(() => {
    if (currentIndex === null) return;
    const neighborIndices = [currentIndex + 1, currentIndex + 2, currentIndex - 1];
    for (const idx of neighborIndices) {
      const neighbor = items[idx];
      if (neighbor && neighbor.mediaType === 'image') {
        const preloader = new Image();
        preloader.src = `/api/media/${neighbor.id}/content?mode=view`;
      }
    }
  }, [currentIndex, items]);

  useEffect(() => {
    if (currentIndex === null || !item) return;

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft' && currentIndex > 0) {
        onNavigate(currentIndex - 1);
      } else if (e.key === 'ArrowRight' && currentIndex < items.length - 1) {
        onNavigate(currentIndex + 1);
      } else if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(5, Number((z + 0.25).toFixed(2))));
      } else if (e.key === '-') {
        setZoom((z) => {
          const next = Math.max(0.5, Number((z - 0.25).toFixed(2)));
          if (next <= 1) setPan({ x: 0, y: 0 });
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
  }, [currentIndex, item, items.length, onClose, onNavigate, onToggleFavorite]);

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

  return (
    <div className="fixed inset-0 z-50 bg-black/95 text-white flex flex-col">
      {/* Top Toolbar */}
      <div
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
        className="px-4 border-b border-white/10 shrink-0"
      >
        <div className="h-14 flex items-center justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <Button
            variant="ghost"
            size="icon"
            className="text-white hover:bg-white/10"
            onClick={onClose}
          >
            <X className="h-5 w-5" />
          </Button>
          <span className="text-sm font-medium truncate">{item.fileName}</span>
          <span className="text-xs text-white/50 hidden sm:inline">
            {currentIndex + 1} / {items.length}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {item.mediaType === 'image' && (
            <>
              <Button
                variant="ghost"
                size="icon"
                className="text-white hover:bg-white/10"
                title="Zoom out (-)"
                onClick={() =>
                  setZoom((z) => {
                    const next = Math.max(0.5, Number((z - 0.25).toFixed(2)));
                    if (next <= 1) setPan({ x: 0, y: 0 });
                    return next;
                  })
                }
              >
                <ZoomOut className="h-4 w-4" />
              </Button>
              <span className="text-xs w-11 text-center text-white/80">
                {Math.round(zoom * 100)}%
              </span>
              <Button
                variant="ghost"
                size="icon"
                className="text-white hover:bg-white/10"
                title="Zoom in (+)"
                onClick={() => setZoom((z) => Math.min(5, Number((z + 0.25).toFixed(2))))}
              >
                <ZoomIn className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className={cn(
                  'text-white hover:bg-white/10 text-xs hidden sm:inline-flex',
                  showOriginalRes && 'bg-white/15',
                )}
                onClick={() => {
                  setShowOriginalRes((v) => !v);
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
              >
                <Maximize2 className="h-3.5 w-3.5" />
                {showOriginalRes ? 'Original' : 'Fit'}
              </Button>
            </>
          )}

          <Button
            variant="ghost"
            size="icon"
            className="text-white hover:bg-white/10"
            title="Favorite (f)"
            onClick={() => onToggleFavorite(item.id)}
          >
            <Heart
              className={cn(
                'h-4 w-4',
                item.isFavorite ? 'fill-rose-500 text-rose-500' : 'text-white',
              )}
            />
          </Button>

          <div className="relative">
            <Button
              variant="ghost"
              size="icon"
              className="text-white hover:bg-white/10"
              title="Add to album"
              onClick={() => setAlbumPickerOpen((v) => !v)}
            >
              <FolderPlus className="h-4 w-4" />
            </Button>
            {albumPickerOpen && (
              <div className="absolute right-0 mt-2 w-56 rounded-xl border border-white/15 bg-zinc-900 p-2 shadow-xl z-20">
                <div className="text-xs font-medium text-white/70 px-2 py-1">Add to Album</div>
                {(albumsQuery.data?.albums ?? []).length === 0 ? (
                  <div className="text-xs text-white/50 px-2 py-2">
                    No albums yet. Create one in the Albums page.
                  </div>
                ) : (
                  <div className="max-h-48 overflow-y-auto space-y-0.5">
                    {albumsQuery.data!.albums.map((alb) => (
                      <button
                        key={alb.id}
                        type="button"
                        className="w-full text-left px-2 py-1.5 rounded-lg text-xs hover:bg-white/10 flex items-center justify-between"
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
              </div>
            )}
          </div>

          <Button
            asChild
            variant="ghost"
            size="icon"
            className="text-white hover:bg-white/10"
            title="Download original"
          >
            <a href={downloadUrl}>
              <Download className="h-4 w-4" />
            </a>
          </Button>

          {item.webViewLink && (
            <Button
              asChild
              variant="ghost"
              size="icon"
              className="text-white hover:bg-white/10"
              title="Open original in Google Drive"
            >
              <a href={item.webViewLink} target="_blank" rel="noreferrer">
                <ExternalLink className="h-4 w-4" />
              </a>
            </Button>
          )}

          <Button
            variant="ghost"
            size="icon"
            className={cn('text-white hover:bg-white/10', showInfo && 'bg-white/15')}
            title="Metadata panel (i)"
            onClick={() => setShowInfo((v) => !v)}
          >
            <Info className="h-4 w-4" />
          </Button>
        </div>
        </div>
      </div>

      {/* Viewer Body */}
      <div className="flex-1 flex min-h-0">
        <div
          ref={stageRef}
          onMouseDown={(e) => {
            if (zoom <= 1 || item.mediaType !== 'image') return;
            dragRef.current = {
              active: true,
              startX: e.clientX,
              startY: e.clientY,
              origX: pan.x,
              origY: pan.y,
            };
          }}
          onMouseMove={(e) => {
            if (!dragRef.current.active) return;
            setPan({
              x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
              y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
            });
          }}
          onMouseUp={() => {
            dragRef.current.active = false;
          }}
          onMouseLeave={() => {
            dragRef.current.active = false;
          }}
          onDoubleClick={() => {
            if (item.mediaType !== 'image') return;
            if (zoom > 1) {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            } else {
              setZoom(2);
            }
          }}
          className={cn(
            'relative flex-1 flex items-center justify-center overflow-hidden p-4',
            zoom > 1 && item.mediaType === 'image' ? 'cursor-grab active:cursor-grabbing' : '',
          )}
        >
          {hasPrev && (
            <button
              type="button"
              onClick={() => onNavigate(currentIndex - 1)}
              className="absolute left-3 z-10 rounded-full bg-black/50 p-2.5 text-white hover:bg-black/80 transition-colors"
              aria-label="Previous"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
          )}

          {item.mediaType === 'video' ? (
            <video
              key={item.id}
              src={contentUrl}
              controls
              autoPlay
              className="max-h-full max-w-full rounded-lg shadow-2xl"
            />
          ) : (
            <div className="relative flex items-center justify-center max-h-full max-w-full">
              {!isHighResLoaded && (
                <>
                  <img
                    src={thumbUrl}
                    alt={item.fileName}
                    draggable={false}
                    style={{
                      transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                    }}
                    className="max-h-[calc(100vh-6rem)] max-w-full object-contain opacity-85 transition-transform duration-75 select-none"
                  />
                  <div className="absolute bottom-3 right-3 flex items-center gap-1.5 rounded-full bg-black/70 px-2.5 py-1 text-[11px] text-white/90">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Loading full view...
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
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                }}
                className={cn(
                  'transition-transform duration-75 select-none',
                  !isHighResLoaded && 'opacity-0 absolute pointer-events-none',
                  showOriginalRes
                    ? 'max-w-none max-h-none'
                    : 'max-h-[calc(100vh-6rem)] max-w-full object-contain',
                )}
              />
            </div>
          )}

          {hasNext && (
            <button
              type="button"
              onClick={() => onNavigate(currentIndex + 1)}
              className="absolute right-3 z-10 rounded-full bg-black/50 p-2.5 text-white hover:bg-black/80 transition-colors"
              aria-label="Next"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          )}
        </div>

        {/* Metadata Panel (Side drawer on md+, bottom sheet on mobile) */}
        {showInfo && (
          <aside className="fixed inset-x-0 bottom-0 z-20 max-h-[60vh] rounded-t-2xl border-t md:rounded-none md:border-t-0 md:static md:w-80 md:max-h-none md:border-l border-white/15 bg-zinc-950/95 p-5 overflow-y-auto space-y-5 shrink-0">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold">Details</h2>
                <p className="text-xs text-white/60 break-all mt-1">{item.fileName}</p>
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="md:hidden h-7 w-7 text-white hover:bg-white/10 shrink-0"
                onClick={() => setShowInfo(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex items-start gap-2.5">
                <Calendar className="h-4 w-4 text-white/60 shrink-0 mt-0.5" />
                <div>
                  <div className="font-medium">
                    {new Date(item.captureDate).toLocaleString(undefined, {
                      dateStyle: 'long',
                      timeStyle: 'short',
                    })}
                  </div>
                  <div className="flex items-center gap-1.5 mt-1">
                    <Badge variant={item.isDateEstimated ? 'warning' : 'success'}>
                      {item.isDateEstimated ? 'Estimated' : 'Exact'}
                    </Badge>
                    <span className="text-white/50">{item.captureDateSource}</span>
                  </div>
                </div>
              </div>

              {(item.camera?.make || item.camera?.model) && (
                <div className="flex items-start gap-2.5">
                  <Camera className="h-4 w-4 text-white/60 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-medium">
                      {[item.camera.make, item.camera.model].filter(Boolean).join(' ')}
                    </div>
                    {item.camera.lensModel && (
                      <div className="text-white/60">{item.camera.lensModel}</div>
                    )}
                    <div className="text-white/60 flex flex-wrap gap-x-2">
                      {item.camera.fNumber && <span>f/{item.camera.fNumber}</span>}
                      {item.camera.exposureTime && <span>{item.camera.exposureTime}s</span>}
                      {item.camera.iso && <span>ISO {item.camera.iso}</span>}
                      {item.camera.focalLength && <span>{item.camera.focalLength}</span>}
                    </div>
                  </div>
                </div>
              )}

              <div className="flex items-start gap-2.5">
                <Info className="h-4 w-4 text-white/60 shrink-0 mt-0.5" />
                <div className="text-white/80 space-y-0.5">
                  {item.width && item.height && (
                    <div>
                      Resolution: {item.width} × {item.height}
                    </div>
                  )}
                  <div>Size: {formatBytes(item.fileSize)}</div>
                  <div>Type: {item.mimeType}</div>
                </div>
              </div>

              {item.gps && (
                <div className="flex items-start gap-2.5">
                  <MapPin className="h-4 w-4 text-white/60 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-medium">
                      {[item.gps.locationName, item.gps.city, item.gps.state, item.gps.country]
                        .filter(Boolean)
                        .slice(0, 3)
                        .join(', ') || 'GPS Tagged'}
                    </div>
                    <div className="text-white/50 font-mono">
                      {item.gps.latitude.toFixed(5)}, {item.gps.longitude.toFixed(5)}
                    </div>
                  </div>
                </div>
              )}

              <div className="flex items-start gap-2.5">
                <FolderOpen className="h-4 w-4 text-white/60 shrink-0 mt-0.5" />
                <div>
                  <div className="font-medium">Linked Folder</div>
                  <div className="text-white/70">
                    {(item.folderLabels || []).join(', ') || 'Linked Folder'}
                  </div>
                </div>
              </div>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
