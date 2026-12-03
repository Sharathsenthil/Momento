import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  ArrowRight,
  Calendar,
  Camera,
  ChevronLeft,
  ChevronRight,
  Film,
  FolderPlus,
  History,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Pause,
  Play,
  Sparkles,
  TrainFront,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { MediaViewerModal } from '@/components/viewer/MediaViewerModal';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useSpace } from '@/context/SpaceContext';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { MediaFileItem } from '@/types';

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_FULL = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

interface YearInsight {
  year: number;
  total: number;
  imageCount: number;
  videoCount: number;
  months: { month: number; count: number; imageCount: number; videoCount: number }[];
  busiestMonth: { month: number; count: number } | null;
  topCities: { name: string; count: number }[];
  topCameras: { name: string; count: number }[];
  highlights: MediaFileItem[];
}

interface MonthComparisonEntry {
  year: number;
  count: number;
  imageCount: number;
  videoCount: number;
  deltaFromPrevYear: number | null;
  deltaPercent: number | null;
  topCity: string | null;
  sampleItems: MediaFileItem[];
}

interface TimelineInsightsResponse {
  summary: {
    totalItems: number;
    yearsCount: number;
    firstCaptureDate: string | null;
    latestCaptureDate: string | null;
  };
  years: YearInsight[];
  monthComparison: {
    month: number;
    entries: MonthComparisonEntry[];
  };
  onThisDay: {
    month: number;
    day: number;
    groups: { year: number; count: number; items: MediaFileItem[] }[];
  };
}

export function TimelinePage() {
  const queryClient = useQueryClient();
  const { activeSpaceId, activeSpace } = useSpace();
  const now = useMemo(() => new Date(), []);
  const [selectedMonthForCompare, setSelectedMonthForCompare] = useState<number>(
    () => now.getMonth() + 1,
  );
  const [activeYear, setActiveYear] = useState<number | null>(null);
  const [isAutoRiding, setIsAutoRiding] = useState(false);
  const [chronologicalOrder, setChronologicalOrder] = useState(true);
  const [focusedPeriod, setFocusedPeriod] = useState<{ year: number; month?: number } | null>(null);
  const [compareYearA, setCompareYearA] = useState<number | null>(null);
  const [compareYearB, setCompareYearB] = useState<number | null>(null);

  // Lightbox viewer state
  const [viewerItems, setViewerItems] = useState<MediaFileItem[]>([]);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  // Animated Journey Slideshow modal state
  const [journeyOpen, setJourneyOpen] = useState(false);
  const [journeyIdx, setJourneyIdx] = useState(0);
  const [journeyPlaying, setJourneyPlaying] = useState(true);

  const insightsQuery = useQuery({
    queryKey: ['timeline-insights', activeSpaceId, selectedMonthForCompare],
    queryFn: () => {
      const params = new URLSearchParams({
        month: String(selectedMonthForCompare),
        day: String(now.getDate()),
      });
      if (activeSpaceId) params.set('spaceId', activeSpaceId);
      return apiFetch<TimelineInsightsResponse>(`/api/media/timeline-insights?${params.toString()}`);
    },
  });

  const periodMediaQuery = useQuery({
    queryKey: ['timeline-period', activeSpaceId, focusedPeriod?.year, focusedPeriod?.month],
    enabled: Boolean(focusedPeriod),
    queryFn: () => {
      const params = new URLSearchParams({
        year: String(focusedPeriod!.year),
        limit: '120',
        sort: 'desc',
      });
      if (focusedPeriod?.month) params.set('month', String(focusedPeriod.month));
      if (activeSpaceId) params.set('spaceId', activeSpaceId);
      return apiFetch<{ items: MediaFileItem[] }>(`/api/media/timeline?${params.toString()}`);
    },
  });

  const favoriteMutation = useMutation({
    mutationFn: (mediaId: string) =>
      apiFetch<{ isFavorite: boolean }>(`/api/favorites/${mediaId}/toggle`, { method: 'POST' }),
    onSuccess: (res, mediaId) => {
      setViewerItems((prev) =>
        prev.map((m) => (m.id === mediaId ? { ...m, isFavorite: res.isFavorite } : m)),
      );
      queryClient.invalidateQueries({ queryKey: ['timeline-insights'] });
      queryClient.invalidateQueries({ queryKey: ['timeline-period'] });
      queryClient.invalidateQueries({ queryKey: ['media-gallery'] });
    },
  });

  const data = insightsQuery.data;

  const orderedYears = useMemo(() => {
    const list = data?.years ?? [];
    return chronologicalOrder ? [...list].sort((a, b) => a.year - b.year) : list;
  }, [data?.years, chronologicalOrder]);

  // Keep activeYear valid when data loads or space changes
  useEffect(() => {
    if (orderedYears.length === 0) {
      setActiveYear(null);
      return;
    }
    if (activeYear === null || !orderedYears.some((y) => y.year === activeYear)) {
      setActiveYear(orderedYears[orderedYears.length - 1].year);
    }
  }, [orderedYears, activeYear]);

  // Initialize Year A / Year B comparison defaults
  useEffect(() => {
    const descYears = data?.years ?? [];
    if (descYears.length >= 2) {
      setCompareYearA((prev) =>
        prev !== null && descYears.some((y) => y.year === prev) ? prev : descYears[1].year,
      );
      setCompareYearB((prev) =>
        prev !== null && descYears.some((y) => y.year === prev) ? prev : descYears[0].year,
      );
    } else if (descYears.length === 1) {
      setCompareYearA(descYears[0].year);
      setCompareYearB(descYears[0].year);
    }
  }, [data?.years]);

  // Auto-Ride timer gliding the train along the year stations
  useEffect(() => {
    if (!isAutoRiding || orderedYears.length <= 1) return;
    const timer = window.setInterval(() => {
      setActiveYear((prev) => {
        const idx = orderedYears.findIndex((y) => y.year === prev);
        const nextIdx = idx === -1 ? 0 : (idx + 1) % orderedYears.length;
        return orderedYears[nextIdx].year;
      });
    }, 3500);
    return () => window.clearInterval(timer);
  }, [isAutoRiding, orderedYears]);

  // Chronological highlight reel for the Journey Slideshow
  const journeySlides = useMemo(() => {
    const chrono = [...(data?.years ?? [])].sort((a, b) => a.year - b.year);
    const slides: { year: number; item: MediaFileItem }[] = [];
    for (const yr of chrono) {
      for (const item of [...yr.highlights].reverse()) {
        slides.push({ year: yr.year, item });
      }
    }
    return slides;
  }, [data?.years]);

  useEffect(() => {
    if (!journeyOpen || !journeyPlaying || journeySlides.length <= 1) return;
    const timer = window.setInterval(() => {
      setJourneyIdx((prev) => (prev + 1) % journeySlides.length);
    }, 3200);
    return () => window.clearInterval(timer);
  }, [journeyOpen, journeyPlaying, journeySlides.length]);

  useEffect(() => {
    if (!journeyOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setJourneyOpen(false);
      else if (e.key === 'ArrowRight')
        setJourneyIdx((p) => (p + 1) % Math.max(1, journeySlides.length));
      else if (e.key === 'ArrowLeft')
        setJourneyIdx((p) => (p - 1 + Math.max(1, journeySlides.length)) % Math.max(1, journeySlides.length));
      else if (e.key === ' ') {
        e.preventDefault();
        setJourneyPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [journeyOpen, journeySlides.length]);

  const activeStation = useMemo(
    () => orderedYears.find((y) => y.year === activeYear) ?? orderedYears[0],
    [orderedYears, activeYear],
  );

  const prevStationByYear = useMemo(() => {
    const chrono = [...(data?.years ?? [])].sort((a, b) => a.year - b.year);
    const map = new Map<number, YearInsight | undefined>();
    chrono.forEach((yr, idx) => {
      map.set(yr.year, idx > 0 ? chrono[idx - 1] : undefined);
    });
    return map;
  }, [data?.years]);

  const openViewer = (items: MediaFileItem[], idx: number) => {
    setViewerItems(items);
    setViewerIndex(idx);
  };

  if (insightsQuery.isLoading) {
    return (
      <div className="flex items-center justify-center py-24 text-sm text-muted-foreground gap-2">
        <Loader2 className="h-5 w-5 animate-spin" />
        Preparing your Memory Timeline...
      </div>
    );
  }

  if (!data || data.summary.totalItems === 0) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
            Memory Timeline{activeSpace ? ` · ${activeSpace.name}` : ''}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Travel year-by-year through your photos and compare how your memories grew over time.
          </p>
        </div>
        <Card>
          <CardContent className="py-16 text-center space-y-3">
            <TrainFront className="h-10 w-10 mx-auto text-muted-foreground" />
            <div className="text-base font-medium">No memories on the track yet</div>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              Link a Google Drive folder to see your animated year-by-year timeline and monthly
              comparisons.
            </p>
            <Button asChild>
              <Link to="/folders">
                <FolderPlus className="h-4 w-4" />
                Link Google Drive Folders
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const maxMonthCountInActiveYear = activeStation
    ? Math.max(1, ...activeStation.months.map((m) => m.count))
    : 1;
  const activePrevYear = activeStation ? prevStationByYear.get(activeStation.year) : undefined;
  const activeYearDelta =
    activeStation && activePrevYear ? activeStation.total - activePrevYear.total : null;
  const activeYearDeltaPct =
    activeStation && activePrevYear && activePrevYear.total > 0
      ? Math.round(((activeStation.total - activePrevYear.total) / activePrevYear.total) * 100)
      : null;

  const yearAData = data.years.find((y) => y.year === compareYearA);
  const yearBData = data.years.find((y) => y.year === compareYearB);

  return (
    <div className="space-y-8 pb-10">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
              Memory Timeline{activeSpace ? ` · ${activeSpace.name}` : ''}
            </h1>
            <Badge variant="secondary" className="gap-1">
              <TrainFront className="h-3.5 w-3.5 text-primary" />
              {data.summary.yearsCount} {data.summary.yearsCount === 1 ? 'Year' : 'Years'}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            {data.summary.totalItems.toLocaleString()} indexed memories · Ride through each year or
            compare months across time.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setChronologicalOrder((v) => !v)}
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            {chronologicalOrder ? 'Oldest → Newest' : 'Newest → Oldest'}
          </Button>
          {orderedYears.length > 1 && (
            <Button
              type="button"
              variant={isAutoRiding ? 'default' : 'outline'}
              size="sm"
              onClick={() => setIsAutoRiding((v) => !v)}
            >
              {isAutoRiding ? (
                <>
                  <Pause className="h-3.5 w-3.5" /> Pause Train
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" /> Auto-Ride Years
                </>
              )}
            </Button>
          )}
          {journeySlides.length > 0 && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setJourneyIdx(0);
                setJourneyPlaying(true);
                setJourneyOpen(true);
              }}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Play Journey
            </Button>
          )}
        </div>
      </div>

      {/* SECTION 1: Animated Memory Express Train Rail */}
      <section className="space-y-4">
        <div className="rounded-2xl border bg-card/70 backdrop-blur-sm p-4 sm:p-5 space-y-5">
          {/* Train Track */}
          <div className="relative overflow-x-auto thin-scrollbar pb-2">
            <div className="relative min-w-max flex items-center gap-3 sm:gap-5 px-2 pt-5 pb-2">
              {/* Continuous track rail */}
              <div
                aria-hidden="true"
                className="absolute left-6 right-6 top-[2.15rem] h-1 rounded-full bg-border"
              />
              {orderedYears.map((yr) => {
                const isActive = activeStation?.year === yr.year;
                return (
                  <button
                    key={yr.year}
                    type="button"
                    onClick={() => {
                      setIsAutoRiding(false);
                      setActiveYear(yr.year);
                      setFocusedPeriod(null);
                    }}
                    className={cn(
                      'relative z-10 flex flex-col items-center gap-1.5 min-w-[5.25rem] px-3 py-1.5 rounded-xl transition-colors',
                      isActive ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <div className="h-6 flex items-center justify-center">
                      {isActive ? (
                        <motion.div
                          layoutId="memory-train-locomotive"
                          transition={{ type: 'spring', stiffness: 320, damping: 28 }}
                          className="flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground shadow-md"
                        >
                          <TrainFront className="h-3.5 w-3.5" />
                          <span>{yr.year}</span>
                        </motion.div>
                      ) : (
                        <span className="h-3.5 w-3.5 rounded-full border-2 border-muted-foreground/60 bg-background transition-transform hover:scale-125" />
                      )}
                    </div>
                    <span className={cn('text-sm font-semibold tabular-nums', isActive && 'text-primary')}>
                      {yr.year}
                    </span>
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {yr.total.toLocaleString()} items
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Year Station Carriage */}
          {activeStation && (
            <AnimatePresence mode="wait">
              <motion.div
                key={activeStation.year}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.25, ease: 'easeOut' }}
                className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2 border-t"
              >
                {/* Station Metadata + 12-Month Rhythm Bars */}
                <div className="lg:col-span-6 space-y-5 pt-2">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2.5">
                        <span className="text-3xl sm:text-4xl font-bold tracking-tight tabular-nums">
                          {activeStation.year}
                        </span>
                        {activeYearDelta !== null && (
                          <Badge
                            variant={activeYearDelta >= 0 ? 'secondary' : 'outline'}
                            className={cn(
                              'gap-1 tabular-nums',
                              activeYearDelta > 0 && 'text-emerald-600 dark:text-emerald-400',
                              activeYearDelta < 0 && 'text-amber-600 dark:text-amber-400',
                            )}
                          >
                            {activeYearDelta >= 0 ? (
                              <TrendingUp className="h-3 w-3" />
                            ) : (
                              <TrendingDown className="h-3 w-3" />
                            )}
                            {activeYearDelta >= 0 ? '+' : ''}
                            {activeYearDelta} vs {activePrevYear?.year}
                            {activeYearDeltaPct !== null && ` (${activeYearDeltaPct >= 0 ? '+' : ''}${activeYearDeltaPct}%)`}
                          </Badge>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground mt-1.5">
                        <span className="inline-flex items-center gap-1">
                          <ImageIcon className="h-3.5 w-3.5" />
                          {activeStation.imageCount.toLocaleString()} photos
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Film className="h-3.5 w-3.5" />
                          {activeStation.videoCount.toLocaleString()} videos
                        </span>
                        {activeStation.busiestMonth && activeStation.busiestMonth.count > 0 && (
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="h-3.5 w-3.5" />
                            Peak: {MONTH_FULL[activeStation.busiestMonth.month - 1]} (
                            {activeStation.busiestMonth.count})
                          </span>
                        )}
                      </div>
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setFocusedPeriod((prev) =>
                          prev?.year === activeStation.year && !prev.month
                            ? null
                            : { year: activeStation.year },
                        )
                      }
                    >
                      {focusedPeriod?.year === activeStation.year && !focusedPeriod.month
                        ? 'Hide photos'
                        : `View all ${activeStation.year}`}
                    </Button>
                  </div>

                  {/* 12-Month Interactive Sparkline */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>Monthly activity (click any month to inspect photos)</span>
                      <span>Max {maxMonthCountInActiveYear}/mo</span>
                    </div>
                    <div className="grid grid-cols-12 gap-1.5 items-end h-28 rounded-xl border bg-muted/20 p-2.5">
                      {activeStation.months.map((m) => {
                        const pct = m.count > 0 ? Math.max(12, Math.round((m.count / maxMonthCountInActiveYear) * 100)) : 4;
                        const isSelected =
                          focusedPeriod?.year === activeStation.year &&
                          focusedPeriod?.month === m.month;
                        return (
                          <button
                            key={m.month}
                            type="button"
                            disabled={m.count === 0}
                            onClick={() =>
                              setFocusedPeriod((prev) =>
                                prev?.year === activeStation.year && prev?.month === m.month
                                  ? null
                                  : { year: activeStation.year, month: m.month },
                              )
                            }
                            title={`${MONTH_FULL[m.month - 1]} ${activeStation.year}: ${m.count} items`}
                            className={cn(
                              'group flex flex-col items-center justify-end h-full gap-1 focus-visible:outline-none',
                              m.count === 0 ? 'opacity-35 cursor-default' : 'cursor-pointer',
                            )}
                          >
                            <span className="text-[10px] text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity tabular-nums">
                              {m.count}
                            </span>
                            <div className="w-full flex-1 flex items-end">
                              <motion.div
                                initial={{ height: 0 }}
                                animate={{ height: `${pct}%` }}
                                transition={{ duration: 0.35, delay: m.month * 0.02 }}
                                className={cn(
                                  'w-full rounded-t-md transition-colors',
                                  m.count === 0
                                    ? 'bg-muted'
                                    : isSelected
                                      ? 'bg-primary ring-2 ring-primary/40'
                                      : 'bg-primary/65 group-hover:bg-primary',
                                )}
                              />
                            </div>
                            <span
                              className={cn(
                                'text-[10px] leading-none',
                                isSelected ? 'font-semibold text-primary' : 'text-muted-foreground',
                              )}
                            >
                              {MONTH_SHORT[m.month - 1][0]}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Top Places & Cameras */}
                  {(activeStation.topCities.length > 0 || activeStation.topCameras.length > 0) && (
                    <div className="flex flex-wrap gap-2">
                      {activeStation.topCities.map((c) => (
                        <Badge key={c.name} variant="secondary" className="gap-1 text-xs font-normal">
                          <MapPin className="h-3 w-3 text-primary" />
                          {c.name} ({c.count})
                        </Badge>
                      ))}
                      {activeStation.topCameras.map((cam) => (
                        <Badge key={cam.name} variant="outline" className="gap-1 text-xs font-normal">
                          <Camera className="h-3 w-3 text-muted-foreground" />
                          {cam.name} ({cam.count})
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>

                {/* Year Highlight Photo Mosaic */}
                <div className="lg:col-span-6 pt-2">
                  <div className="grid grid-cols-3 gap-2">
                    {activeStation.highlights.map((item, idx) => (
                      <motion.button
                        key={item.id}
                        type="button"
                        initial={{ opacity: 0, scale: 0.94 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ duration: 0.25, delay: idx * 0.04 }}
                        onClick={() => openViewer(activeStation.highlights, idx)}
                        className="group relative aspect-square rounded-xl overflow-hidden bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <img
                          src={`/api/media/${item.id}/thumbnail`}
                          alt={item.fileName}
                          loading="lazy"
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                        {item.mediaType === 'video' && (
                          <span className="absolute top-1.5 right-1.5 rounded-full bg-black/70 p-1 text-white">
                            <Play className="h-2.5 w-2.5 fill-white" />
                          </span>
                        )}
                      </motion.button>
                    ))}
                  </div>
                </div>
              </motion.div>
            </AnimatePresence>
          )}
        </div>

        {/* Inline Expanded Drawer for Clicked Month or Year */}
        <AnimatePresence>
          {focusedPeriod && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <Card>
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-semibold">
                      {focusedPeriod.month
                        ? `${MONTH_FULL[focusedPeriod.month - 1]} ${focusedPeriod.year}`
                        : `All of ${focusedPeriod.year}`}
                      {periodMediaQuery.data && (
                        <span className="ml-2 text-xs font-normal text-muted-foreground">
                          ({periodMediaQuery.data.items.length} loaded)
                        </span>
                      )}
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setFocusedPeriod(null)}
                    >
                      <X className="h-4 w-4" />
                      Close
                    </Button>
                  </div>

                  {periodMediaQuery.isLoading ? (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground py-6">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Loading photos...
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-8 gap-2">
                      {(periodMediaQuery.data?.items ?? []).map((item, idx) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => openViewer(periodMediaQuery.data!.items, idx)}
                          className="group relative aspect-square rounded-lg overflow-hidden bg-muted"
                        >
                          <img
                            src={`/api/media/${item.id}/thumbnail`}
                            alt={item.fileName}
                            loading="lazy"
                            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      {/* SECTION 2: Same-Month Comparison Across Years (e.g. This December vs Last December) */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-semibold tracking-tight">
              {MONTH_FULL[selectedMonthForCompare - 1]} Across the Years
            </h2>
            <p className="text-xs text-muted-foreground">
              See how your {MONTH_FULL[selectedMonthForCompare - 1]} photos &amp; videos changed from
              year to year.
            </p>
          </div>
          <div className="flex flex-wrap gap-1">
            {MONTH_SHORT.map((label, idx) => {
              const mNum = idx + 1;
              const active = selectedMonthForCompare === mNum;
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => setSelectedMonthForCompare(mNum)}
                  className={cn(
                    'rounded-full px-2.5 py-1 text-xs font-medium transition-colors',
                    active
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted/60 text-muted-foreground hover:text-foreground hover:bg-muted',
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex gap-3 overflow-x-auto thin-scrollbar pb-2">
          {data.monthComparison.entries.map((entry, idx) => (
            <div key={entry.year} className="flex items-center gap-3 shrink-0">
              {idx > 0 && (
                <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0 hidden sm:block" />
              )}
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25, delay: idx * 0.05 }}
                className="w-60 rounded-2xl border bg-card p-3.5 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold">
                      {MONTH_SHORT[selectedMonthForCompare - 1]} {entry.year}
                    </div>
                    <div className="text-2xl font-bold tabular-nums mt-0.5">{entry.count}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {entry.imageCount} photos · {entry.videoCount} videos
                    </div>
                  </div>
                  {entry.deltaFromPrevYear !== null && (
                    <Badge
                      variant="secondary"
                      className={cn(
                        'text-[11px] tabular-nums shrink-0',
                        entry.deltaFromPrevYear > 0 && 'text-emerald-600 dark:text-emerald-400',
                        entry.deltaFromPrevYear < 0 && 'text-amber-600 dark:text-amber-400',
                      )}
                    >
                      {entry.deltaFromPrevYear >= 0 ? '+' : ''}
                      {entry.deltaFromPrevYear}
                      {entry.deltaPercent !== null
                        ? ` (${entry.deltaPercent >= 0 ? '+' : ''}${entry.deltaPercent}%)`
                        : ''}
                    </Badge>
                  )}
                </div>

                {entry.topCity && (
                  <div className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                    <MapPin className="h-3 w-3 text-primary" />
                    {entry.topCity}
                  </div>
                )}

                {entry.sampleItems.length > 0 ? (
                  <div className="grid grid-cols-4 gap-1.5">
                    {entry.sampleItems.map((item, sIdx) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => openViewer(entry.sampleItems, sIdx)}
                        className="aspect-square rounded-md overflow-hidden bg-muted"
                      >
                        <img
                          src={`/api/media/${item.id}/thumbnail`}
                          alt={item.fileName}
                          loading="lazy"
                          className="h-full w-full object-cover hover:scale-105 transition-transform"
                        />
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="h-12 rounded-lg border border-dashed flex items-center justify-center text-[11px] text-muted-foreground">
                    No photos this {MONTH_SHORT[selectedMonthForCompare - 1]}
                  </div>
                )}
              </motion.div>
            </div>
          ))}
        </div>

        {/* Quick 2-Year Side-by-Side Comparison */}
        {data.years.length >= 2 && yearAData && yearBData && (
          <Card>
            <CardContent className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">Compare years:</span>
                <select
                  aria-label="First comparison year"
                  className="h-8 rounded-lg border bg-background px-2 text-xs font-medium"
                  value={compareYearA ?? ''}
                  onChange={(e) => setCompareYearA(Number(e.target.value))}
                >
                  {data.years.map((y) => (
                    <option key={y.year} value={y.year}>
                      {y.year}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-muted-foreground">vs</span>
                <select
                  aria-label="Second comparison year"
                  className="h-8 rounded-lg border bg-background px-2 text-xs font-medium"
                  value={compareYearB ?? ''}
                  onChange={(e) => setCompareYearB(Number(e.target.value))}
                >
                  {data.years.map((y) => (
                    <option key={y.year} value={y.year}>
                      {y.year}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs">
                <div>
                  <span className="font-semibold">{yearAData.year}:</span>{' '}
                  {yearAData.total.toLocaleString()} items ({yearAData.imageCount} photos,{' '}
                  {yearAData.videoCount} videos)
                </div>
                <div>
                  <span className="font-semibold">{yearBData.year}:</span>{' '}
                  {yearBData.total.toLocaleString()} items ({yearBData.imageCount} photos,{' '}
                  {yearBData.videoCount} videos)
                </div>
                <Badge variant="outline" className="tabular-nums">
                  Diff: {yearBData.total - yearAData.total >= 0 ? '+' : ''}
                  {(yearBData.total - yearAData.total).toLocaleString()}
                  {yearAData.total > 0 &&
                    ` (${Math.round(((yearBData.total - yearAData.total) / yearAData.total) * 100) >= 0 ? '+' : ''}${Math.round(((yearBData.total - yearAData.total) / yearAData.total) * 100)}%)`}
                </Badge>
              </div>
            </CardContent>
          </Card>
        )}
      </section>

      {/* SECTION 3: On This Day Flashback */}
      {data.onThisDay.groups.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-primary" />
            <h2 className="text-lg sm:text-xl font-semibold tracking-tight">
              On This Day · {MONTH_FULL[data.onThisDay.month - 1]} {data.onThisDay.day}
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.onThisDay.groups.map((grp) => (
              <Card key={grp.year}>
                <CardContent className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between text-sm font-semibold">
                    <span>{grp.year}</span>
                    <span className="text-xs font-normal text-muted-foreground">
                      {grp.count} {grp.count === 1 ? 'memory' : 'memories'}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {grp.items.map((item, idx) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => openViewer(grp.items, idx)}
                        className="aspect-square rounded-lg overflow-hidden bg-muted"
                      >
                        <img
                          src={`/api/media/${item.id}/thumbnail`}
                          alt={item.fileName}
                          loading="lazy"
                          className="h-full w-full object-cover hover:scale-105 transition-transform"
                        />
                      </button>
                    ))}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      )}

      {/* Full-Screen Journey Slideshow Modal */}
      <AnimatePresence>
        {journeyOpen && journeySlides[journeyIdx] && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/95 text-white flex flex-col"
          >
            <div className="flex items-center justify-between px-4 sm:px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-sm font-semibold">
                  <TrainFront className="h-4 w-4 text-primary" />
                  <AnimatePresence mode="wait">
                    <motion.span
                      key={journeySlides[journeyIdx].year}
                      initial={{ y: 8, opacity: 0 }}
                      animate={{ y: 0, opacity: 1 }}
                      exit={{ y: -8, opacity: 0 }}
                      className="tabular-nums"
                    >
                      {journeySlides[journeyIdx].year}
                    </motion.span>
                  </AnimatePresence>
                </div>
                <span className="text-xs text-white/70">
                  {new Date(journeySlides[journeyIdx].item.captureDate).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })}
                  {journeySlides[journeyIdx].item.gps?.city
                    ? ` · ${journeySlides[journeyIdx].item.gps.city}`
                    : ''}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setJourneyPlaying((p) => !p)}
                >
                  {journeyPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                  {journeyPlaying ? 'Pause' : 'Play'}
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="text-white hover:bg-white/10"
                  onClick={() => setJourneyOpen(false)}
                >
                  <X className="h-5 w-5" />
                </Button>
              </div>
            </div>

            <div className="relative flex-1 flex items-center justify-center px-12 pb-6 overflow-hidden">
              <button
                type="button"
                aria-label="Previous memory"
                onClick={() =>
                  setJourneyIdx((p) => (p - 1 + journeySlides.length) % journeySlides.length)
                }
                className="absolute left-3 z-10 rounded-full bg-white/10 p-2.5 hover:bg-white/20"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>

              <AnimatePresence mode="wait">
                <motion.div
                  key={journeySlides[journeyIdx].item.id}
                  initial={{ opacity: 0, scale: 1.04 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.97 }}
                  transition={{ duration: 0.65, ease: 'easeOut' }}
                  className="max-h-full max-w-4xl flex items-center justify-center"
                >
                  {journeySlides[journeyIdx].item.mediaType === 'video' ? (
                    <video
                      src={`/api/media/${journeySlides[journeyIdx].item.id}/content`}
                      controls
                      autoPlay
                      muted
                      playsInline
                      className="max-h-[75vh] max-w-full rounded-xl object-contain shadow-2xl"
                    />
                  ) : (
                    <img
                      src={`/api/media/${journeySlides[journeyIdx].item.id}/content?mode=view`}
                      alt={journeySlides[journeyIdx].item.fileName}
                      className="max-h-[75vh] max-w-full rounded-xl object-contain shadow-2xl"
                    />
                  )}
                </motion.div>
              </AnimatePresence>

              <button
                type="button"
                aria-label="Next memory"
                onClick={() => setJourneyIdx((p) => (p + 1) % journeySlides.length)}
                className="absolute right-3 z-10 rounded-full bg-white/10 p-2.5 hover:bg-white/20"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>

            <div className="px-6 pb-5 flex items-center justify-center gap-1.5">
              {journeySlides.map((s, i) => (
                <button
                  key={`${s.year}-${s.item.id}`}
                  type="button"
                  aria-label={`Slide ${i + 1}`}
                  onClick={() => setJourneyIdx(i)}
                  className={cn(
                    'h-1.5 rounded-full transition-all',
                    i === journeyIdx ? 'w-6 bg-white' : 'w-1.5 bg-white/30 hover:bg-white/60',
                  )}
                />
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Standard Full-Screen Media Viewer */}
      <MediaViewerModal
        items={viewerItems}
        currentIndex={viewerIndex}
        onClose={() => setViewerIndex(null)}
        onNavigate={(next) => setViewerIndex(next)}
        onToggleFavorite={(id) => favoriteMutation.mutate(id)}
      />
    </div>
  );
}
