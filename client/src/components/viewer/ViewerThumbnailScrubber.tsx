import { useMemo, useRef } from 'react';
import { cn } from '@/lib/utils';
import type { MediaFileItem } from '@/types';

export function ViewerThumbnailScrubber({
  items,
  currentIndex,
  onNavigate,
}: {
  items: MediaFileItem[];
  currentIndex: number;
  onNavigate: (nextIndex: number) => void;
}) {
  const stripRef = useRef<HTMLDivElement | null>(null);
  const scrubbingRef = useRef(false);

  const scrubberWindow = useMemo(() => {
    const start = Math.max(0, currentIndex - 7);
    const end = Math.min(items.length, currentIndex + 8);
    return items.slice(start, end).map((entry, offset) => ({
      item: entry,
      index: start + offset,
    }));
  }, [items, currentIndex]);

  if (scrubberWindow.length <= 1) return null;

  const scrubToClientPoint = (clientX: number, clientY: number) => {
    const el = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
    const btn = el?.closest<HTMLElement>('[data-scrubber-idx]');
    if (!btn) return;
    const nextIdx = Number(btn.dataset.scrubberIdx);
    if (!Number.isNaN(nextIdx) && nextIdx !== currentIndex) {
      onNavigate(nextIdx);
    }
  };

  return (
    <div
      ref={stripRef}
      onPointerDown={(e) => {
        scrubbingRef.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        scrubToClientPoint(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (!scrubbingRef.current) return;
        scrubToClientPoint(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        scrubbingRef.current = false;
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      }}
      onPointerCancel={() => {
        scrubbingRef.current = false;
      }}
      className="pointer-events-auto touch-none flex items-center justify-center gap-1 md:gap-1.5 max-w-full overflow-hidden px-2 py-1 select-none"
    >
      {scrubberWindow.map(({ item: thumbItem, index }) => {
        const active = index === currentIndex;
        return (
          <button
            key={thumbItem.id}
            type="button"
            data-scrubber-idx={index}
            onClick={() => onNavigate(index)}
            aria-label={`View item ${index + 1}`}
            aria-current={active ? 'true' : undefined}
            className={cn(
              'h-9 md:h-11 lg:h-12 overflow-hidden rounded-sm transition-all duration-150 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white',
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
              draggable={false}
              className="h-full w-full object-cover pointer-events-none"
            />
          </button>
        );
      })}
    </div>
  );
}
