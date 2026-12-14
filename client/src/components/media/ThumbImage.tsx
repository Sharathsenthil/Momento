import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { refreshSessionIfNeeded } from '@/lib/api';
import { cn } from '@/lib/utils';

const THUMB_RETRY_DELAYS_MS = [1500, 4000, 9000];

// Skeleton + fade-in while the thumbnail loads, and bounded retry with backoff if it fails
// (cold server, transient 5xx) so a tile never stays permanently blank.
export const ThumbImage = memo(function ThumbImage({
  mediaId,
  alt,
  className,
  priority = false,
}: {
  mediaId: string;
  alt: string;
  className?: string;
  /** Eager + high fetch priority; use for at most one above-the-fold image. */
  priority?: boolean;
}) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const timerRef = useRef<number | undefined>(undefined);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  // Safe against component reuse: a different media id starts from a clean state
  useEffect(() => {
    window.clearTimeout(timerRef.current);
    setAttempt(0);
    setFailed(false);
    if (imgRef.current?.complete && imgRef.current.naturalWidth > 0) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [mediaId]);

  useLayoutEffect(() => {
    if (imgRef.current?.complete && imgRef.current.naturalWidth > 0) {
      setLoaded(true);
    }
  }, [mediaId, attempt]);

  const handleError = () => {
    if (attempt >= THUMB_RETRY_DELAYS_MS.length) {
      setFailed(true);
      return;
    }
    const jitter = Math.floor(Math.random() * 600);
    const delay = THUMB_RETRY_DELAYS_MS[attempt] + jitter;
    if (attempt === 0) {
      void refreshSessionIfNeeded().then((refreshed) => {
        window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(
          () => setAttempt((a) => a + 1),
          refreshed ? 100 + Math.floor(Math.random() * 250) : delay,
        );
      });
      return;
    }
    timerRef.current = window.setTimeout(() => setAttempt((a) => a + 1), delay);
  };

  return (
    <>
      {!loaded && !failed && <div aria-hidden="true" className="absolute inset-0 animate-pulse bg-muted" />}
      {failed ? (
        <button
          type="button"
          aria-label={`Retry loading ${alt}`}
          onClick={(e) => {
            e.stopPropagation();
            setFailed(false);
            setAttempt(0);
          }}
          className="absolute inset-0 flex items-center justify-center text-[11px] text-muted-foreground"
        >
          Tap to retry
        </button>
      ) : (
        <img
          ref={imgRef}
          src={attempt === 0 ? `/api/media/${mediaId}/thumbnail` : `/api/media/${mediaId}/thumbnail?r=${attempt}`}
          alt={alt}
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : 'auto'}
          decoding="async"
          onLoad={() => setLoaded(true)}
          onError={handleError}
          className={cn(className, 'transition-opacity duration-200', loaded ? 'opacity-100' : 'opacity-0')}
        />
      )}
    </>
  );
});
