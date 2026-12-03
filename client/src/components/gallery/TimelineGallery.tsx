import { useEffect, useMemo, useRef } from 'react';
import { Heart, Loader2, Play } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { MediaFileItem } from '@/types';

export interface TimelineNavYear {
  year: number;
  total: number;
  months: { month: number; count: number }[];
}

function formatDuration(sec?: number): string {
  if (!sec || sec <= 0) return '0:00';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function TimelineGallery({
  items,
  timelineNav,
  hasMore,
  isFetchingMore,
  onLoadMore,
  onSelectMedia,
  onToggleFavorite,
  onJumpToYearMonth,
}: {
  items: MediaFileItem[];
  timelineNav?: TimelineNavYear[];
  hasMore?: boolean;
  isFetchingMore?: boolean;
  onLoadMore?: () => void;
  onSelectMedia: (index: number) => void;
  onToggleFavorite: (mediaId: string) => void;
  onJumpToYearMonth?: (year: number, month?: number) => void;
}) {
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!hasMore || !onLoadMore || !sentinelRef.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !isFetchingMore) {
          onLoadMore();
        }
      },
      { rootMargin: '600px' },
    );
    observer.observe(sentinelRef.current);
    return () => observer.disconnect();
  }, [hasMore, isFetchingMore, onLoadMore]);

  // Group items by Year -> Month -> Day preserving display order
  const grouped = useMemo(() => {
    const dayGroups: {
      key: string;
      year: number;
      month: number;
      dayLabel: string;
      monthAnchor: string;
      entries: { item: MediaFileItem; flatIndex: number }[];
    }[] = [];

    const indexMap = new Map<string, number>();

    items.forEach((item, flatIndex) => {
      const d = new Date(item.captureDate);
      const year = d.getFullYear();
      const month = d.getMonth() + 1;
      const key = `${year}-${String(month).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const dayLabel = d.toLocaleDateString(undefined, {
        weekday: 'short',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });

      const existingIdx = indexMap.get(key);
      if (existingIdx !== undefined) {
        dayGroups[existingIdx].entries.push({ item, flatIndex });
      } else {
        indexMap.set(key, dayGroups.length);
        dayGroups.push({
          key,
          year,
          month,
          dayLabel,
          monthAnchor: `ym-${year}-${month}`,
          entries: [{ item, flatIndex }],
        });
      }
    });

    return dayGroups;
  }, [items]);

  const scrollToMonthOrFetch = (year: number, month?: number) => {
    const selector = month ? `#ym-${year}-${month}` : `[data-year="${year}"]`;
    const el = document.querySelector(selector);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (onJumpToYearMonth) {
      onJumpToYearMonth(year, month);
    }
  };

  return (
    <div className="space-y-4">
      {/* Mobile/Tablet Year Jump Pills */}
      {timelineNav && timelineNav.length > 0 && (
        <div className="xl:hidden flex items-center gap-1.5 overflow-x-auto pb-1">
          <span className="text-xs font-medium text-muted-foreground shrink-0 mr-1">Year:</span>
          {timelineNav.map((yr) => (
            <button
              key={yr.year}
              type="button"
              onClick={() => scrollToMonthOrFetch(yr.year)}
              className="shrink-0 rounded-full border bg-card px-3 py-1 text-xs font-medium hover:bg-accent transition-colors"
            >
              {yr.year} <span className="text-muted-foreground">({yr.total})</span>
            </button>
          ))}
        </div>
      )}

      <div className="flex gap-6 items-start">
        <div className="flex-1 min-w-0 space-y-6">
          {grouped.map((group) => (
            <section
              key={group.key}
              id={group.monthAnchor}
              data-year={group.year}
              style={{ contentVisibility: 'auto', containIntrinsicSize: '260px' }}
              className="space-y-2.5 scroll-mt-20"
            >
              <h2
                style={{ top: 'calc(4rem + env(safe-area-inset-top))' }}
                className="sticky z-10 bg-background/95 py-2 text-sm sm:text-base font-semibold tracking-tight text-foreground"
              >
                {group.dayLabel}
              </h2>

              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 2xl:grid-cols-7 gap-1 sm:gap-1.5">
                {group.entries.map(({ item, flatIndex }) => (
                  <div
                    key={item.id}
                    onClick={() => onSelectMedia(flatIndex)}
                    className="group relative aspect-square overflow-hidden rounded-lg sm:rounded-xl bg-muted cursor-pointer"
                  >
                  <img
                    src={`/api/media/${item.id}/thumbnail`}
                    alt={item.fileName}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                  />

                  <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />

                  {item.mediaType === 'video' && (
                    <div className="absolute top-2 right-2 flex items-center gap-1 rounded-full bg-black/65 px-2 py-0.5 text-[11px] font-medium text-white">
                      <Play className="h-3 w-3 fill-white" />
                      {formatDuration(item.durationSeconds)}
                    </div>
                  )}

                  <button
                    type="button"
                    aria-label="Toggle favorite"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavorite(item.id);
                    }}
                    className={cn(
                      'absolute top-2 left-2 rounded-full p-1.5 transition-opacity',
                      item.isFavorite
                        ? 'opacity-100 bg-black/45'
                        : 'opacity-0 group-hover:opacity-100 bg-black/45 hover:bg-black/70',
                    )}
                  >
                    <Heart
                      className={cn(
                        'h-4 w-4',
                        item.isFavorite ? 'fill-rose-500 text-rose-500' : 'text-white',
                      )}
                    />
                  </button>

                  {item.gps?.city && (
                    <div className="absolute bottom-2 left-2 right-2 truncate text-[11px] text-white/95 font-medium opacity-0 group-hover:opacity-100 transition-opacity">
                      {item.gps.city}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        ))}

          <div ref={sentinelRef} className="h-10 flex items-center justify-center">
            {isFetchingMore && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading more photos...
              </div>
            )}
          </div>
        </div>

        {/* Sticky Year/Month Timeline Scrubber */}
        {timelineNav && timelineNav.length > 0 && (
          <aside className="hidden xl:block w-40 shrink-0 sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto border-l pl-4 space-y-3">
            <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Jump to
            </div>
            {timelineNav.map((yr) => (
              <div key={yr.year} className="space-y-1">
                <button
                  type="button"
                  onClick={() => scrollToMonthOrFetch(yr.year)}
                  className="text-sm font-semibold hover:text-primary flex items-center justify-between w-full"
                >
                  <span>{yr.year}</span>
                  <span className="text-xs text-muted-foreground font-normal">{yr.total}</span>
                </button>
                <div className="space-y-0.5 pl-2.5 border-l">
                  {yr.months.map((m) => (
                    <button
                      key={m.month}
                      type="button"
                      onClick={() => scrollToMonthOrFetch(yr.year, m.month)}
                      className="block w-full text-left text-xs text-muted-foreground hover:text-foreground py-0.5"
                    >
                      {new Date(yr.year, m.month - 1, 1).toLocaleString(undefined, {
                        month: 'short',
                      })}{' '}
                      ({m.count})
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </aside>
        )}
      </div>
    </div>
  );
}
