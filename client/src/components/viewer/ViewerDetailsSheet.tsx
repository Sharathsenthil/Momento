import { useRef } from 'react';
import { animate, motion, useMotionValue, type MotionValue } from 'motion/react';
import { ExternalLink, FolderOpen, MapPin, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import type { MediaFileItem } from '@/types';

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

export function ViewerDetailsSheet({
  item,
  sheetPullY,
  onCloseSheet,
}: {
  item: MediaFileItem;
  sheetPullY?: MotionValue<number>;
  onCloseSheet: () => void;
}) {
  const detailsScrollRef = useRef<HTMLDivElement | null>(null);
  const sheetDragRef = useRef<{ active: boolean; startY: number }>({ active: false, startY: 0 });
  const fallbackPullY = useMotionValue(0);
  const activePullY = sheetPullY ?? fallbackPullY;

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

  return (
    <motion.aside
      ref={detailsScrollRef}
      initial={{ x: 24, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 24, opacity: 0 }}
      transition={{ type: 'spring', stiffness: 360, damping: 34 }}
      onTouchStart={(e) => {
        if (typeof window !== 'undefined' && window.innerWidth >= 768) return;
        if (e.touches.length === 1 && (detailsScrollRef.current?.scrollTop ?? 0) <= 2) {
          sheetDragRef.current = { active: true, startY: e.touches[0].clientY };
        }
      }}
      onTouchMove={(e) => {
        if (typeof window !== 'undefined' && window.innerWidth >= 768) return;
        if (sheetDragRef.current.active && e.touches.length === 1) {
          const dy = e.touches[0].clientY - sheetDragRef.current.startY;
          if (dy > 0 && (detailsScrollRef.current?.scrollTop ?? 0) <= 2) {
            activePullY.set(Math.min(260, dy));
          }
        }
      }}
      onTouchEnd={(e) => {
        if (typeof window !== 'undefined' && window.innerWidth >= 768) return;
        if (sheetDragRef.current.active && e.changedTouches.length === 1) {
          const dy = e.changedTouches[0].clientY - sheetDragRef.current.startY;
          if (dy > 55 && (detailsScrollRef.current?.scrollTop ?? 0) <= 2) {
            activePullY.set(0);
            onCloseSheet();
          } else {
            animate(activePullY, 0, { type: 'spring', stiffness: 380, damping: 34 });
          }
        }
        sheetDragRef.current.active = false;
      }}
      className="flex-1 md:flex-none md:w-96 lg:w-[400px] md:border-l border-white/10 bg-black md:bg-zinc-950/95 px-4 pt-3 pb-[calc(7rem+env(safe-area-inset-bottom))] md:pt-4 md:pb-8 overflow-y-auto thin-scrollbar shrink-0"
    >
      <motion.div style={{ y: activePullY, willChange: 'transform' }} className="space-y-3">
      {/* Mobile pull handle */}
      <div className="flex justify-center md:hidden pb-1">
        <div className="h-1 w-10 rounded-full bg-white/25" />
      </div>

      {/* Desktop details header */}
      <div className="hidden md:flex items-center justify-between px-1 pb-0.5">
        <span className="text-xs font-semibold uppercase tracking-wider text-white/60">
          Photo Details
        </span>
        <button
          type="button"
          onClick={onCloseSheet}
          aria-label="Close details"
          className="rounded-full p-1 text-white/60 hover:bg-white/10 hover:text-white transition-colors"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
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
          <div className="py-2 px-1 truncate">{item.camera?.focalLength || '—'}</div>
          <div className="py-2 px-1 truncate capitalize">{item.captureDateSource || '—'}</div>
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
        <MapPin className="h-4 w-4 text-white/55 shrink-0 mt-0.5" aria-hidden="true" />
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
          <FolderOpen className="h-4 w-4 text-white/55 shrink-0 mt-0.5" aria-hidden="true" />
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
            className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-white/20 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
            <span>Drive</span>
          </a>
        )}
      </div>
      </motion.div>
    </motion.aside>
  );
}
