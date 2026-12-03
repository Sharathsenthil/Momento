import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Expand, Loader2, Pause, Play, X } from 'lucide-react';
import type { MediaFileItem } from '@/types';

const SLIDE_MS = 5000;

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function StoryPlayer({
  title,
  subtitle,
  items,
  loading = false,
  error = false,
  onClose,
  onOpenViewer,
}: {
  title: string;
  subtitle?: string;
  items: MediaFileItem[];
  loading?: boolean;
  error?: boolean;
  onClose: () => void;
  /** Hand the current photo to the app's existing full-screen viewer. */
  onOpenViewer: (index: number) => void;
}) {
  const [index, setIndex] = useState(0);
  // Reduced-motion users get a manual story: no auto-advancing slides
  const [playing, setPlaying] = useState(() => !prefersReducedMotion());
  const [hdLoadedId, setHdLoadedId] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  const count = items.length;
  const item = items[index];

  const next = useCallback(() => {
    setIndex((i) => {
      if (i >= count - 1) {
        setPlaying(false); // end of the story: stay on the last photo
        return i;
      }
      return i + 1;
    });
  }, [count]);
  const prev = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  // Auto-advance (restarts for each slide; paused while `playing` is false)
  useEffect(() => {
    if (!playing || count === 0) return;
    const timer = window.setTimeout(next, SLIDE_MS);
    return () => window.clearTimeout(timer);
  }, [playing, index, count, next]);

  // Keyboard controls + scroll lock + initial focus
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') prev();
      else if (e.key === ' ') {
        e.preventDefault();
        setPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose, next, prev]);

  const caption = item
    ? [
        new Date(item.captureDate).toLocaleDateString(undefined, {
          month: 'long',
          day: 'numeric',
          year: 'numeric',
        }),
        item.gps?.city, // real GPS only; never inferred
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  const btn =
    'flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${title} story`}
      className="fixed inset-0 z-50 flex flex-col bg-black text-white"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
        paddingLeft: 'env(safe-area-inset-left)',
        paddingRight: 'env(safe-area-inset-right)',
      }}
    >
      {/* Progress segments */}
      {count > 0 && (
        <div className="flex gap-1 px-3 pt-3" aria-hidden="true">
          {items.map((it, i) => (
            <div key={it.id} className="h-0.5 flex-1 overflow-hidden rounded-full bg-white/25">
              {i < index && <div className="h-full w-full bg-white" />}
              {i === index && (
                <div
                  key={`${index}-${playing}`}
                  className="h-full w-full origin-left bg-white"
                  style={{
                    animation: playing ? `story-progress ${SLIDE_MS}ms linear forwards` : undefined,
                    transform: playing ? undefined : 'scaleX(1)',
                    opacity: playing ? 1 : 0.6,
                  }}
                />
              )}
            </div>
          ))}
        </div>
      )}

      {/* Top bar */}
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <div className="truncate text-base font-semibold">{title}</div>
          {subtitle && <div className="truncate text-xs text-white/70">{subtitle}</div>}
        </div>
        <div className="flex items-center gap-2">
          {count > 1 && (
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              aria-label={playing ? 'Pause story' : 'Play story'}
              className={btn}
            >
              {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 fill-current" />}
            </button>
          )}
          {count > 0 && (
            <button
              type="button"
              onClick={() => onOpenViewer(index)}
              aria-label="Open this photo in the viewer"
              className={btn}
            >
              <Expand className="h-5 w-5" />
            </button>
          )}
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close story" className={btn}>
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Stage: tap left third = previous, the rest = next */}
      <div
        className="relative flex-1 overflow-hidden"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          if (e.clientX - rect.left < rect.width * 0.33) prev();
          else next();
        }}
      >
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-white/70">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            Preparing your story…
          </div>
        )}
        {!loading && (error || count === 0) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center text-sm text-white/80">
            <p>{error ? 'This story could not be loaded.' : 'There are no photos in this story.'}</p>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              className="min-h-11 rounded-full border border-white/30 px-6 font-medium hover:bg-white/10"
            >
              Close
            </button>
          </div>
        )}

        {item && (
          // Only the current slide is mounted: its 480 px thumbnail paints instantly, then ONE
          // 1600 px preview fades in. Neighbouring slides are never preloaded.
          <div
            key={item.id}
            className="absolute inset-0 flex items-center justify-center p-2 sm:p-6"
            style={{ animation: playing ? `story-zoom ${SLIDE_MS + 1000}ms ease-out forwards` : undefined }}
          >
            <img
              src={`/api/media/${item.id}/thumbnail`}
              alt=""
              draggable={false}
              className="absolute max-h-full max-w-full select-none object-contain"
            />
            <img
              src={`/api/media/${item.id}/content?mode=view`}
              alt={item.fileName}
              draggable={false}
              decoding="async"
              fetchPriority="high"
              onLoad={() => setHdLoadedId(item.id)}
              className="absolute max-h-full max-w-full select-none object-contain transition-opacity duration-300"
              style={{ opacity: hdLoadedId === item.id ? 1 : 0 }}
            />
          </div>
        )}

        {/* Desktop arrows (touch users use the tap zones) */}
        {count > 1 && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                prev();
              }}
              disabled={index === 0}
              aria-label="Previous photo"
              className={`${btn} absolute left-3 top-1/2 hidden -translate-y-1/2 md:flex disabled:opacity-30`}
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                next();
              }}
              disabled={index >= count - 1}
              aria-label="Next photo"
              className={`${btn} absolute right-3 top-1/2 hidden -translate-y-1/2 md:flex disabled:opacity-30`}
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </>
        )}
      </div>

      {/* Caption */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-white/80">
        <span className="truncate">{caption}</span>
        {count > 0 && (
          <span className="shrink-0 tabular-nums text-white/60">
            {index + 1} / {count}
          </span>
        )}
      </div>
    </div>
  );
}
