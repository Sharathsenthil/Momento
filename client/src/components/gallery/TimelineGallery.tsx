import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { Check, ChevronDown, ChevronRight, Loader2, Play } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { MediaFileItem } from '@/types';

const DAY_LABEL_FORMATTER = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});

export interface TimelineNavYear {
  year: number;
  total: number;
  months: { month: number; count: number }[];
}

interface DayEntry {
  item: MediaFileItem;
  flatIndex: number;
}

export type VirtualGalleryRow =
  | {
      type: 'header';
      key: string;
      year: number;
      month: number;
      dayLabel: string;
      groupIds: string[];
      height: number;
    }
  | {
      type: 'media-row';
      key: string;
      entries: DayEntry[];
      height: number;
    };

export function buildVirtualGalleryRows(
  items: MediaFileItem[],
  cols: number,
  gap: number,
  tileSize: number,
): { virtualRows: VirtualGalleryRow[]; anchorIndexMap: Map<string, number> } {
  const dayGroups: {
    key: string;
    year: number;
    month: number;
    dayLabel: string;
    entries: DayEntry[];
  }[] = [];

  const indexMap = new Map<string, number>();

  items.forEach((item, flatIndex) => {
    const d = new Date(item.captureDate);
    const year = d.getFullYear();
    const month = d.getMonth() + 1;
    const key = `${year}-${String(month).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    const existingIdx = indexMap.get(key);
    if (existingIdx !== undefined) {
      dayGroups[existingIdx].entries.push({ item, flatIndex });
    } else {
      const dayLabel = DAY_LABEL_FORMATTER.format(d);
      indexMap.set(key, dayGroups.length);
      dayGroups.push({
        key,
        year,
        month,
        dayLabel,
        entries: [{ item, flatIndex }],
      });
    }
  });

  const virtualRows: VirtualGalleryRow[] = [];
  const anchorIndexMap = new Map<string, number>();
  const headerHeight = 44;
  const rowHeight = tileSize + gap;

  for (const group of dayGroups) {
    const groupIds = group.entries.map((e) => e.item.id);
    const rowIndex = virtualRows.length;
    const ymKey = `ym-${group.year}-${group.month}`;
    const yKey = `y-${group.year}`;
    if (!anchorIndexMap.has(ymKey)) anchorIndexMap.set(ymKey, rowIndex);
    if (!anchorIndexMap.has(yKey)) anchorIndexMap.set(yKey, rowIndex);

    virtualRows.push({
      type: 'header',
      key: `h-${group.key}`,
      year: group.year,
      month: group.month,
      dayLabel: group.dayLabel,
      groupIds,
      height: headerHeight,
    });

    for (let i = 0; i < group.entries.length; i += cols) {
      const chunk = group.entries.slice(i, i + cols);
      const isLastRowOfGroup = i + cols >= group.entries.length;
      virtualRows.push({
        type: 'media-row',
        key: `r-${group.key}-${i}`,
        entries: chunk,
        height: rowHeight + (isLastRowOfGroup ? 14 : 0),
      });
    }
  }

  return { virtualRows, anchorIndexMap };
}

function formatDuration(sec?: number): string {
  if (!sec || sec <= 0) return '0:00';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

function getResponsiveGridSpec(viewportWidth: number): { cols: number; gap: number } {
  if (viewportWidth >= 1536) return { cols: 7, gap: 6 };
  if (viewportWidth >= 1024) return { cols: 6, gap: 6 };
  if (viewportWidth >= 768) return { cols: 5, gap: 6 };
  if (viewportWidth >= 640) return { cols: 4, gap: 6 };
  return { cols: 3, gap: 4 };
}

const THUMB_RETRY_DELAYS_MS = [1500, 4000, 9000];

// Skeleton + fade-in while the thumbnail loads, and bounded retry with backoff if it fails
// (cold server, transient 5xx) so a tile never stays permanently blank.
const ThumbImage = memo(function ThumbImage({
  mediaId,
  alt,
  className,
}: {
  mediaId: string;
  alt: string;
  className?: string;
}) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  // Safe against component reuse: a different media id starts from a clean state
  useEffect(() => {
    window.clearTimeout(timerRef.current);
    setAttempt(0);
    setLoaded(false);
    setFailed(false);
  }, [mediaId]);

  const handleError = () => {
    if (attempt >= THUMB_RETRY_DELAYS_MS.length) {
      setFailed(true);
      return;
    }
    timerRef.current = window.setTimeout(() => setAttempt((a) => a + 1), THUMB_RETRY_DELAYS_MS[attempt]);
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
          src={attempt === 0 ? `/api/media/${mediaId}/thumbnail` : `/api/media/${mediaId}/thumbnail?r=${attempt}`}
          alt={alt}
          loading="lazy"
          decoding="async"
          onLoad={() => setLoaded(true)}
          onError={handleError}
          className={cn(className, 'transition-opacity duration-200', loaded ? 'opacity-100' : 'opacity-0')}
        />
      )}
    </>
  );
});

const GalleryMediaTile = memo(function GalleryMediaTile({
  item,
  flatIndex,
  selectionMode,
  isSelected,
  onSelectMedia,
  onToggleSelect,
}: {
  item: MediaFileItem;
  flatIndex: number;
  selectionMode: boolean;
  isSelected: boolean;
  onSelectMedia: (index: number) => void;
  onToggleSelect?: (mediaId: string) => void;
}) {
  return (
    <button
      type="button"
      data-media-tile={item.id}
      onClick={() => (selectionMode ? onToggleSelect?.(item.id) : onSelectMedia(flatIndex))}
      aria-label={
        selectionMode
          ? `${isSelected ? 'Deselect' : 'Select'} ${item.fileName}`
          : `Open ${item.fileName}`
      }
      aria-pressed={selectionMode ? isSelected : undefined}
      className={cn(
        'group relative h-full w-full overflow-hidden rounded-lg sm:rounded-xl bg-muted cursor-pointer text-left transition-transform duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
        isSelected && 'ring-2 ring-primary ring-offset-2 ring-offset-background',
      )}
    >
      <ThumbImage
        mediaId={item.id}
        alt={item.fileName}
        className={cn(
          'h-full w-full object-cover transition-transform duration-200',
          !selectionMode && 'group-hover:scale-[1.03]',
          isSelected && 'scale-95 rounded-md',
        )}
      />

      {item.mediaType === 'video' && (
        <div className="absolute top-2 right-2 flex items-center gap-1 rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-medium text-white">
          <Play className="h-3 w-3 fill-white" aria-hidden="true" />
          <span>{formatDuration(item.durationSeconds)}</span>
        </div>
      )}

      {selectionMode && (
        <div
          aria-hidden="true"
          className={cn(
            'absolute top-2 left-2 flex h-6 w-6 items-center justify-center rounded-full border-2 shadow-sm transition-colors',
            isSelected
              ? 'border-primary bg-primary text-primary-foreground'
              : 'border-white/90 bg-black/40 text-transparent',
          )}
        >
          <Check className="h-3.5 w-3.5 stroke-[3]" />
        </div>
      )}

      {!selectionMode && item.gps?.city && (
        <div className="hidden sm:block absolute bottom-2 left-2 right-2 truncate text-[11px] text-white/95 font-medium opacity-0 group-hover:opacity-100 transition-opacity">
          {item.gps.city}
        </div>
      )}
    </button>
  );
});

export function TimelineGallery({
  items,
  timelineNav,
  hasMore,
  isFetchingMore,
  selectionMode = false,
  selectedIds,
  onLoadMore,
  onSelectMedia,
  onToggleSelect,
  onToggleDaySelect,
  pendingJump,
  onStartJump,
}: {
  items: MediaFileItem[];
  timelineNav?: TimelineNavYear[];
  hasMore?: boolean;
  isFetchingMore?: boolean;
  selectionMode?: boolean;
  selectedIds?: Set<string>;
  onLoadMore?: () => void;
  onSelectMedia: (index: number) => void;
  onToggleSelect?: (mediaId: string) => void;
  onToggleDaySelect?: (mediaIds: string[]) => void;
  pendingJump?: { year: number; month?: number } | null;
  onStartJump?: (year: number, month?: number) => void;
}) {
  const gridWrapRef = useRef<HTMLDivElement | null>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  const [gridMetrics, setGridMetrics] = useState(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const { cols, gap } = getResponsiveGridSpec(vw);
    const estWidth = typeof window !== 'undefined' ? Math.max(320, vw - 32) : 960;
    const tileSize = Math.max(72, Math.floor((estWidth - (cols - 1) * gap) / cols));
    return { cols, gap, tileSize };
  });

  useLayoutEffect(() => {
    const el = gridWrapRef.current;
    if (!el) return;

    const measure = () => {
      const containerWidth = el.clientWidth;
      if (containerWidth <= 0) return;
      const vw = window.innerWidth;
      const { cols, gap } = getResponsiveGridSpec(vw);
      const tileSize = Math.max(64, Math.floor((containerWidth - (cols - 1) * gap) / cols));
      setGridMetrics((prev) =>
        prev.cols === cols && prev.gap === gap && prev.tileSize === tileSize
          ? prev
          : { cols, gap, tileSize },
      );
      setScrollMargin(Math.round(el.getBoundingClientRect().top + window.scrollY));
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [selectionMode]);

  // Flatten days + responsive media rows for 5,000+ photo window virtualization
  const { virtualRows, anchorIndexMap } = useMemo(
    () => buildVirtualGalleryRows(items, gridMetrics.cols, gridMetrics.gap, gridMetrics.tileSize),
    [items, gridMetrics.cols, gridMetrics.gap, gridMetrics.tileSize],
  );

  const virtualizer = useWindowVirtualizer({
    count: virtualRows.length,
    estimateSize: (index) => virtualRows[index]?.height ?? 120,
    overscan: 4,
    scrollMargin,
  });

  useLayoutEffect(() => {
    virtualizer.measure();
  }, [virtualizer, gridMetrics.tileSize, gridMetrics.cols]);

  const virtualItems = virtualizer.getVirtualItems();

  // Trigger next page fetch smoothly as user approaches end of virtualized list
  useEffect(() => {
    if (!hasMore || !onLoadMore || isFetchingMore || virtualItems.length === 0) return;
    const lastVisible = virtualItems[virtualItems.length - 1];
    if (lastVisible && lastVisible.index >= virtualRows.length - 8) {
      onLoadMore();
    }
  }, [hasMore, onLoadMore, isFetchingMore, virtualItems, virtualRows.length]);

  const [collapsedYears, setCollapsedYears] = useState<Set<number>>(() => new Set());
  const initializedCollapseRef = useRef(false);

  useEffect(() => {
    if (!initializedCollapseRef.current && timelineNav && timelineNav.length > 2) {
      initializedCollapseRef.current = true;
      setCollapsedYears(new Set(timelineNav.slice(2).map((y) => y.year)));
    }
  }, [timelineNav]);

  const toggleYearCollapse = (year: number) => {
    setCollapsedYears((prev) => {
      const next = new Set(prev);
      if (next.has(year)) next.delete(year);
      else next.add(year);
      return next;
    });
  };

  const scrollToMonthOrFetch = (year: number, month?: number) => {
    const key = month ? `ym-${year}-${month}` : `y-${year}`;
    const idx = anchorIndexMap.get(key);
    if (idx !== undefined) {
      virtualizer.scrollToIndex(idx, { align: 'start', behavior: 'smooth' });
      onStartJump?.(0, undefined);
    } else if (onStartJump) {
      onStartJump(year, month);
    }
  };

  // Complete a pending scroll jump as soon as the target year/month page finishes loading
  useEffect(() => {
    if (!pendingJump || pendingJump.year === 0) return;
    const key = pendingJump.month
      ? `ym-${pendingJump.year}-${pendingJump.month}`
      : `y-${pendingJump.year}`;
    const idx = anchorIndexMap.get(key);
    if (idx !== undefined) {
      virtualizer.scrollToIndex(idx, { align: 'start', behavior: 'smooth' });
      onStartJump?.(0, undefined);
    }
  }, [pendingJump, anchorIndexMap, virtualizer, onStartJump]);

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
        <div ref={gridWrapRef} className="flex-1 min-w-0">
          <div
            style={{
              height: `${virtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {virtualItems.map((vRow) => {
              const row = virtualRows[vRow.index];
              if (!row) return null;
              const yOffset = vRow.start - virtualizer.options.scrollMargin;

              if (row.type === 'header') {
                const allDaySelected =
                  selectionMode &&
                  row.groupIds.length > 0 &&
                  row.groupIds.every((id) => selectedIds?.has(id));

                return (
                  <div
                    key={row.key}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: `${vRow.size}px`,
                      transform: `translate3d(0, ${yOffset}px, 0)`,
                    }}
                    className="flex items-center justify-between gap-2 py-2"
                  >
                    <h2 className="text-sm sm:text-base font-semibold tracking-tight text-foreground truncate">
                      {row.dayLabel}
                    </h2>
                    {selectionMode && onToggleDaySelect && (
                      <button
                        type="button"
                        onClick={() => onToggleDaySelect(row.groupIds)}
                        className="text-xs font-medium text-primary hover:underline px-1 shrink-0"
                      >
                        {allDaySelected ? 'Unselect day' : 'Select day'}
                      </button>
                    )}
                  </div>
                );
              }

              return (
                <div
                  key={row.key}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: `${gridMetrics.tileSize}px`,
                    transform: `translate3d(0, ${yOffset}px, 0)`,
                    display: 'grid',
                    gridTemplateColumns: `repeat(${gridMetrics.cols}, minmax(0, 1fr))`,
                    gap: `${gridMetrics.gap}px`,
                  }}
                >
                  {row.entries.map(({ item, flatIndex }) => (
                    <GalleryMediaTile
                      key={item.id}
                      item={item}
                      flatIndex={flatIndex}
                      selectionMode={selectionMode}
                      isSelected={Boolean(selectionMode && selectedIds?.has(item.id))}
                      onSelectMedia={onSelectMedia}
                      onToggleSelect={onToggleSelect}
                    />
                  ))}
                </div>
              );
            })}
          </div>

          <div className="h-12 flex items-center justify-center">
            {isFetchingMore && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Loading more photos...</span>
              </div>
            )}
          </div>
        </div>

        {/* Sticky Year/Month Timeline Scrubber */}
        {timelineNav && timelineNav.length > 0 && (
          <aside className="hidden xl:flex flex-col w-44 shrink-0 sticky top-20 max-h-[calc(100vh-6rem)] border-l pl-3">
            <div className="flex items-center justify-between gap-1 text-xs font-semibold text-muted-foreground uppercase tracking-wider pb-2.5 pr-2 shrink-0">
              <span>Jump to</span>
              {pendingJump && pendingJump.year > 0 && (
                <Loader2 className="h-3 w-3 animate-spin text-primary" aria-label="Jumping to date" />
              )}
            </div>
            <div className="overflow-y-auto thin-scrollbar pr-1.5 space-y-2.5">
              {timelineNav.map((yr) => {
                const isCollapsed = collapsedYears.has(yr.year);
                return (
                  <div key={yr.year} className="space-y-1">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => toggleYearCollapse(yr.year)}
                        aria-label={isCollapsed ? `Expand ${yr.year}` : `Collapse ${yr.year}`}
                        aria-expanded={!isCollapsed}
                        className="p-0.5 -ml-1 rounded text-muted-foreground hover:text-foreground hover:bg-accent/60 shrink-0"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (isCollapsed) toggleYearCollapse(yr.year);
                          scrollToMonthOrFetch(yr.year);
                        }}
                        className="text-sm font-semibold hover:text-primary flex items-center justify-between flex-1 min-w-0"
                      >
                        <span>{yr.year}</span>
                        <span className="text-xs text-muted-foreground font-normal tabular-nums">
                          {yr.total}
                        </span>
                      </button>
                    </div>
                    {!isCollapsed && (
                      <div className="space-y-0.5 pl-2.5 ml-1.5 border-l">
                        {yr.months.map((m) => (
                          <button
                            key={m.month}
                            type="button"
                            onClick={() => scrollToMonthOrFetch(yr.year, m.month)}
                            className="flex items-center justify-between w-full text-left text-xs text-muted-foreground hover:text-foreground py-0.5"
                          >
                            <span>
                              {new Date(yr.year, m.month - 1, 1).toLocaleString(undefined, {
                                month: 'short',
                              })}
                            </span>
                            <span className="tabular-nums opacity-80">{m.count}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
