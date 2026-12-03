import { useEffect, useRef, useState } from 'react';
import { motion, type MotionValue } from 'motion/react';
import { Loader2, RotateCw } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { MediaFileItem } from '@/types';

export function ViewerCarouselSlide({
  item,
  isCurrent,
  showOriginalRes,
  showInfo,
  deferHighRes = false,
  onHighResLoaded,
  zoomScale,
  panX,
  panY,
}: {
  item: MediaFileItem;
  isCurrent: boolean;
  showOriginalRes: boolean;
  showInfo: boolean;
  deferHighRes?: boolean;
  onHighResLoaded?: () => void;
  zoomScale?: MotionValue<number>;
  panX?: MotionValue<number>;
  panY?: MotionValue<number>;
}) {
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [useCompatVideo, setUseCompatVideo] = useState(false);
  const [compatStreamReady, setCompatStreamReady] = useState(false);
  const [compatVideoReady, setCompatVideoReady] = useState(false);
  const [compatVideoFailed, setCompatVideoFailed] = useState(false);
  const [compatRetryCount, setCompatRetryCount] = useState(0);

  const [hdAttempt, setHdAttempt] = useState(0);
  const hdRetryTimerRef = useRef<number | undefined>(undefined);

  const thumbUrl = `/api/media/${item.id}/thumbnail`;
  const contentUrl =
    item.mediaType === 'image' && !showOriginalRes
      ? `/api/media/${item.id}/content?mode=view${hdAttempt > 0 ? `&r=${hdAttempt}` : ''}`
      : item.mediaType === 'video' && useCompatVideo
        ? `/api/media/${item.id}/content?mode=compat`
        : `/api/media/${item.id}/content`;
  const isHighResLoaded = loadedUrl === contentUrl;
  const isHighResFailed = failedUrl === contentUrl;

  useEffect(() => {
    setFailedUrl(null);
  }, [contentUrl]);

  useEffect(() => {
    window.clearTimeout(hdRetryTimerRef.current);
    setHdAttempt(0);
  }, [item.id]);

  useEffect(() => () => window.clearTimeout(hdRetryTimerRef.current), []);

  useEffect(() => {
    setUseCompatVideo(false);
    setCompatStreamReady(false);
    setCompatVideoReady(false);
    setCompatVideoFailed(false);
    setCompatRetryCount(0);
  }, [item.id]);

  // Prepare & poll server compat H.264 transcode without hitting reverse-proxy request timeouts
  useEffect(() => {
    if (item.mediaType !== 'video' || !isCurrent || !useCompatVideo || compatStreamReady) {
      return;
    }

    let cancelled = false;
    let pollTimer: number | undefined;

    const checkStatus = async () => {
      try {
        const res = await apiFetch<{ status: 'ready' | 'processing' | 'failed'; error?: string }>(
          `/api/media/${item.id}/compat-status`,
        );
        if (cancelled) return;
        if (res.status === 'ready') {
          setCompatStreamReady(true);
          return;
        }
        if (res.status === 'failed') {
          setCompatVideoFailed(true);
          return;
        }
        pollTimer = window.setTimeout(checkStatus, 1500);
      } catch {
        if (!cancelled) {
          pollTimer = window.setTimeout(checkStatus, 2500);
        }
      }
    };

    void checkStatus();

    return () => {
      cancelled = true;
      if (pollTimer) window.clearTimeout(pollTimer);
    };
  }, [item.id, item.mediaType, isCurrent, useCompatVideo, compatStreamReady, compatRetryCount]);

  if (item.mediaType === 'video') {
    const canRenderVideoElement = !useCompatVideo || compatStreamReady;

    return (
      <div className="relative flex items-center justify-center h-full w-full shrink-0">
        {isCurrent ? (
          compatVideoFailed ? (
            <div className="flex flex-col items-center gap-3 px-6 text-center text-white/85">
              <img
                src={thumbUrl}
                alt={item.fileName}
                className="max-h-[45vh] max-w-full rounded-xl object-contain opacity-60"
              />
              <p className="text-xs text-white/75 max-w-xs">
                This video could not be converted for inline playback. You can retry, Download, or
                Open in Google Drive from the top menu.
              </p>
              <button
                type="button"
                onClick={() => {
                  setCompatVideoFailed(false);
                  setCompatStreamReady(false);
                  setCompatVideoReady(false);
                  setUseCompatVideo(true);
                  setCompatRetryCount((c) => c + 1);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white/20"
              >
                <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Retry Playback</span>
              </button>
            </div>
          ) : (
            <>
              {canRenderVideoElement ? (
                <video
                  key={`${item.id}-${useCompatVideo ? 'compat' : 'direct'}`}
                  src={contentUrl}
                  poster={thumbUrl}
                  controls
                  autoPlay
                  playsInline
                  onLoadedData={(e) => {
                    const el = e.currentTarget;
                    if (!useCompatVideo && el.videoWidth === 0 && el.videoHeight === 0) {
                      setUseCompatVideo(true);
                    } else if (useCompatVideo) {
                      setCompatVideoReady(true);
                    }
                  }}
                  onCanPlay={(e) => {
                    const el = e.currentTarget;
                    if (!useCompatVideo && el.videoWidth === 0 && el.videoHeight === 0) {
                      setUseCompatVideo(true);
                    } else if (useCompatVideo) {
                      setCompatVideoReady(true);
                    }
                  }}
                  onError={() => {
                    if (!useCompatVideo) {
                      setUseCompatVideo(true);
                    } else {
                      setCompatVideoFailed(true);
                    }
                  }}
                  className="max-h-full max-w-full object-contain"
                />
              ) : (
                <img
                  src={thumbUrl}
                  alt={item.fileName}
                  className="max-h-full max-w-full object-contain select-none opacity-80"
                />
              )}
              {useCompatVideo && !compatVideoReady && (
                <div className="pointer-events-none absolute bottom-24 right-4 flex items-center gap-1.5 rounded-full bg-black/70 backdrop-blur-md px-3 py-1.5 text-xs text-white/90">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Converting video for browser playback...</span>
                </div>
              )}
            </>
          )
        ) : (
          <img
            src={thumbUrl}
            alt={item.fileName}
            draggable={false}
            className="max-h-full max-w-full object-contain select-none"
          />
        )}
      </div>
    );
  }

  return (
    <div className="relative flex items-center justify-center h-full w-full shrink-0 overflow-hidden">
      <motion.div
        style={
          isCurrent && zoomScale && panX && panY
            ? {
                scale: zoomScale,
                x: panX,
                y: panY,
                willChange: 'transform',
              }
            : undefined
        }
        className="relative flex items-center justify-center h-full w-full"
      >
        {/* Cached instant grid thumbnail layer (zero blank frame) */}
        <img
          src={thumbUrl}
          alt={isHighResLoaded ? '' : item.fileName}
          draggable={false}
          decoding="async"
          className={cn(
            'max-h-full max-w-full object-contain select-none transition-opacity duration-200',
            isHighResLoaded ? 'opacity-0 pointer-events-none' : 'opacity-95',
          )}
        />

        {/* High-res view / original image fades seamlessly over top (deferred on neighbors until current loads) */}
        {!deferHighRes && !isHighResFailed && (
          <img
            key={contentUrl}
            src={contentUrl}
            alt={item.fileName}
            draggable={false}
            decoding="async"
            fetchPriority={isCurrent ? 'high' : 'low'}
            onLoad={() => {
              setLoadedUrl(contentUrl);
              if (isCurrent) onHighResLoaded?.();
            }}
            onError={() => {
              if (isCurrent) onHighResLoaded?.();
              // Retry transient failures (cold server, 5xx) twice with backoff before giving up
              if (hdAttempt < 2 && item.mediaType === 'image' && !showOriginalRes) {
                hdRetryTimerRef.current = window.setTimeout(
                  () => setHdAttempt((n) => n + 1),
                  hdAttempt === 0 ? 1500 : 4000,
                );
                return;
              }
              setFailedUrl(contentUrl);
            }}
            className={cn(
              'select-none transition-opacity duration-200',
              isHighResLoaded ? 'opacity-100' : 'opacity-0 pointer-events-none',
              showOriginalRes && isCurrent
                ? 'absolute max-w-none max-h-none'
                : 'absolute inset-0 m-auto max-h-full max-w-full object-contain',
              showInfo && 'md:max-h-full',
            )}
          />
        )}
      </motion.div>

      {isCurrent && !isHighResLoaded && !isHighResFailed && (
        <div className="pointer-events-none absolute bottom-24 right-4 flex items-center gap-1.5 rounded-full bg-black/65 backdrop-blur-md px-2.5 py-1 text-[11px] text-white/90">
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
          <span>Loading HD...</span>
        </div>
      )}
    </div>
  );
}
