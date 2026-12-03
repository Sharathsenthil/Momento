import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  Camera,
  ChevronLeft,
  ChevronRight,
  Compass,
  FolderPlus,
  History,
  Loader2,
  MapPin,
  Pause,
  Play,
  Sparkles,
  TrainFront,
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
  months: {
    month: number;
    count: number;
    imageCount: number;
    videoCount: number;
    coverMediaId?: string;
  }[];
  busiestMonth: { month: number; count: number } | null;
  topCities: { name: string; count: number }[];
  topCameras: { name: string; count: number }[];
  highlights: MediaFileItem[];
}

interface MonthComparisonEntry {
  year: number;
  count: number;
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
    isExactDay?: boolean;
    groups: { year: number; count: number; items: MediaFileItem[] }[];
  };
}

function formatYearsAgo(year: number, currentYear: number): string {
  const diff = currentYear - year;
  if (diff <= 0) return 'This year';
  if (diff === 1) return 'Last year';
  return `${diff} years ago`;
}

export function TimelinePage() {
  const queryClient = useQueryClient();
  const { activeSpaceId, activeSpace } = useSpace();
  const now = useMemo(() => new Date(), []);
  const currentYear = now.getFullYear();

  const [selectedMonthReel, setSelectedMonthReel] = useState<number>(() => now.getMonth() + 1);
  const [activeYear, setActiveYear] = useState<number | null>(null);
  const [isAutoRiding, setIsAutoRiding] = useState(false);
  const [chronologicalOrder, setChronologicalOrder] = useState(true);
  const [focusedPeriod, setFocusedPeriod] = useState<{ year: number; month?: number } | null>(null);

  const [viewerItems, setViewerItems] = useState<MediaFileItem[]>([]);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  const [journeyOpen, setJourneyOpen] = useState(false);
  const [journeyIdx, setJourneyIdx] = useState(0);
  const [journeyPlaying, setJourneyPlaying] = useState(true);

  const insightsQuery = useQuery({
    queryKey: ['timeline-insights', activeSpaceId, selectedMonthReel],
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
    queryFn: () => {
      const params = new URLSearchParams({
        month: String(selectedMonthReel),
        day: String(now.getDate()),
      });
      if (activeSpaceId) params.set('spaceId', activeSpaceId);
      return apiFetch<TimelineInsightsResponse>(`/api/media/timeline-insights?${params.toString()}`);
    },
  });

  useEffect(() => {
    setFocusedPeriod(null);
  }, [activeSpaceId]);

  const periodMediaQuery = useQuery({
    queryKey: ['timeline-period', activeSpaceId, focusedPeriod?.year, focusedPeriod?.month],
    enabled: Boolean(focusedPeriod),
    placeholderData: keepPreviousData,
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

  useEffect(() => {
    if (orderedYears.length === 0) {
      setActiveYear(null);
      return;
    }
    if (activeYear === null || !orderedYears.some((y) => y.year === activeYear)) {
      setActiveYear(orderedYears[orderedYears.length - 1].year);
    }
  }, [orderedYears, activeYear]);

  // Auto-Ride timer gliding the train along year chapters
  useEffect(() => {
    if (!isAutoRiding || orderedYears.length <= 1) return;
    const timer = window.setInterval(() => {
      setActiveYear((prev) => {
        const idx = orderedYears.findIndex((y) => y.year === prev);
        const nextIdx = idx === -1 ? 0 : (idx + 1) % orderedYears.length;
        return orderedYears[nextIdx].year;
      });
    }, 4000);
    return () => window.clearInterval(timer);
  }, [isAutoRiding, orderedYears]);

  // Chronological highlight reel for the Journey Slideshow
  const journeySlides = useMemo(() => {
    const chrono = [...(data?.years ?? [])].sort((a, b) => a.year - b.year);
    const slides: { year: number; item: MediaFileItem }[] = [];
    for (const yr of chrono) {
      for (const item of yr.highlights) {
        slides.push({ year: yr.year, item });
      }
    }
    return slides;
  }, [data?.years]);

  useEffect(() => {
    if (!journeyOpen || !journeyPlaying || journeySlides.length <= 1) return;
    const timer = window.setInterval(() => {
      setJourneyIdx((prev) => (prev + 1) % journeySlides.length);
    }, 3400);
    return () => window.clearInterval(timer);
  }, [journeyOpen, journeyPlaying, journeySlides.length]);

  useEffect(() => {
    if (!journeyOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setJourneyOpen(false);
      else if (e.key === 'ArrowRight')
        setJourneyIdx((p) => (p + 1) % Math.max(1, journeySlides.length));
      else if (e.key === 'ArrowLeft')
        setJourneyIdx(
          (p) => (p - 1 + Math.max(1, journeySlides.length)) % Math.max(1, journeySlides.length),
        );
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

  const openViewer = (items: MediaFileItem[], idx: number) => {
    setViewerItems(items);
    setViewerIndex(idx);
  };

  if (insightsQuery.isLoading && !insightsQuery.data) {
    return (
      <div className="flex items-center justify-center py-24 text-sm text-muted-foreground gap-2">
        <Loader2 className="h-5 w-5 animate-spin" />
        Opening your memory chapters...
      </div>
    );
  }

  if (insightsQuery.isError && !insightsQuery.data) {
    return (
      <Card>
        <CardContent className="py-16 text-center space-y-3">
          <div className="text-base font-medium text-destructive">Unable to load memory timeline</div>
          <Button type="button" size="sm" onClick={() => insightsQuery.refetch()}>
            Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (!data || data.summary.totalItems === 0) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
            Memory Journey{activeSpace ? ` · ${activeSpace.name}` : ''}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Travel through your years like a storybook and revisit moments from the past.
          </p>
        </div>
        <Card>
          <CardContent className="py-16 text-center space-y-3">
            <TrainFront className="h-10 w-10 mx-auto text-muted-foreground" />
            <div className="text-base font-medium">No memory chapters yet</div>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              Link a Google Drive folder to watch your memories unfold year by year.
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

  const activeMonthsWithPhotos = (activeStation?.months ?? []).filter((m) => m.coverMediaId);
  const heroHighlight = activeStation?.highlights[0];
  const secondaryHighlights = (activeStation?.highlights ?? []).slice(1, 7);
  const monthEntriesWithMedia = data.monthComparison.entries.filter((e) => e.sampleItems.length > 0);

  return (
    <div className="space-y-8 pb-12">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
              Memory Journey{activeSpace ? ` · ${activeSpace.name}` : ''}
            </h1>
            <Badge variant="secondary" className="gap-1">
              <Compass className="h-3.5 w-3.5 text-primary" />
              {data.summary.yearsCount} {data.summary.yearsCount === 1 ? 'Chapter' : 'Chapters'}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Look back at how life, places, and moments unfolded across the years.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-full"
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
              className="rounded-full"
              onClick={() => setIsAutoRiding((v) => !v)}
            >
              {isAutoRiding ? (
                <>
                  <Pause className="h-3.5 w-3.5" /> Pause Train
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" /> Auto-Ride
                </>
              )}
            </Button>
          )}
          {journeySlides.length > 0 && (
            <Button
              type="button"
              size="sm"
              className="rounded-full"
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

      {/* SECTION 1: On This Day — What happened on Dec 3 in past years */}
      {data.onThisDay.groups.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-primary" />
            <div>
              <h2 className="text-lg sm:text-xl font-semibold tracking-tight">
                {data.onThisDay.isExactDay === false ? 'Around This Time' : 'On This Day'} ·{' '}
                {MONTH_FULL[data.onThisDay.month - 1]} {data.onThisDay.day}
              </h2>
              <p className="text-xs text-muted-foreground">
                Revisit what you were capturing on this day in previous years.
              </p>
            </div>
          </div>

          <div className="flex gap-4 overflow-x-auto thin-scrollbar pb-2">
            {data.onThisDay.groups.map((grp, gIdx) => {
              const firstItem = grp.items[0];
              const place = grp.items.find((i) => i.gps?.city)?.gps?.city;
              return (
                <motion.div
                  key={grp.year}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.3, delay: gIdx * 0.06 }}
                  className="w-72 sm:w-80 shrink-0 rounded-2xl border bg-card/80 overflow-hidden shadow-sm"
                >
                  <div className="px-4 py-3 flex items-center justify-between border-b bg-muted/20">
                    <div>
                      <div className="text-sm font-semibold">{formatYearsAgo(grp.year, currentYear)}</div>
                      <div className="text-xs text-muted-foreground">
                        {firstItem
                          ? new Date(firstItem.captureDate).toLocaleDateString(undefined, {
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                            })
                          : grp.year}
                      </div>
                    </div>
                    {place && (
                      <Badge variant="secondary" className="gap-1 text-[11px] font-normal">
                        <MapPin className="h-3 w-3 text-primary" />
                        {place}
                      </Badge>
                    )}
                  </div>

                  <div className="p-2.5 grid grid-cols-2 gap-1.5">
                    {grp.items.slice(0, 4).map((item, idx) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => openViewer(grp.items, idx)}
                        className={cn(
                          'group relative overflow-hidden rounded-xl bg-muted',
                          grp.items.length === 1 ? 'col-span-2 aspect-[4/3]' : 'aspect-square',
                        )}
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
                      </button>
                    ))}
                  </div>
                </motion.div>
              );
            })}
          </div>
        </section>
      )}

      {/* SECTION 2: Memory Express — Animated Year Chapters */}
      <section className="space-y-4">
        <div className="rounded-2xl border bg-card/75 backdrop-blur-sm p-4 sm:p-5 space-y-5">
          {/* Train Rail Track */}
          <div className="relative overflow-x-auto thin-scrollbar pb-1">
            <div className="relative min-w-max flex items-center gap-4 sm:gap-6 px-2 pt-4 pb-1">
              <div
                aria-hidden="true"
                className="absolute left-6 right-6 top-[1.9rem] h-1 rounded-full bg-border"
              />
              {orderedYears.map((yr) => {
                const isActive = activeStation?.year === yr.year;
                const mainPlace = yr.topCities[0]?.name;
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
                      'relative z-10 flex flex-col items-center gap-1 min-w-[5.5rem] px-3 py-1 rounded-xl transition-colors',
                      isActive ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <div className="h-6 flex items-center justify-center">
                      {isActive ? (
                        <motion.div
                          layoutId="memory-train-locomotive"
                          transition={{ type: 'spring', stiffness: 300, damping: 26 }}
                          className="flex items-center gap-1 rounded-full bg-primary px-3 py-1 text-[11px] font-semibold text-primary-foreground shadow-md"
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
                    <span className="text-[11px] text-muted-foreground truncate max-w-[6.5rem]">
                      {mainPlace || formatYearsAgo(yr.year, currentYear)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Year Chapter Album */}
          {activeStation && (
            <AnimatePresence mode="wait">
              <motion.div
                key={activeStation.year}
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.28, ease: 'easeOut' }}
                className="space-y-5 pt-3 border-t"
              >
                {/* Chapter Heading & Place/Camera Stamps */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                        Chapter {activeStation.year}
                      </h2>
                      <Badge variant="outline" className="font-normal">
                        {formatYearsAgo(activeStation.year, currentYear)}
                      </Badge>
                    </div>
                    {(activeStation.topCities.length > 0 || activeStation.topCameras.length > 0) && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {activeStation.topCities.map((c) => (
                          <Badge key={c.name} variant="secondary" className="gap-1 text-xs font-normal">
                            <MapPin className="h-3 w-3 text-primary" />
                            {c.name}
                          </Badge>
                        ))}
                        {activeStation.topCameras.map((cam) => (
                          <Badge key={cam.name} variant="outline" className="gap-1 text-xs font-normal">
                            <Camera className="h-3 w-3 text-muted-foreground" />
                            {cam.name}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-full"
                    onClick={() =>
                      setFocusedPeriod((prev) =>
                        prev?.year === activeStation.year && !prev.month
                          ? null
                          : { year: activeStation.year },
                      )
                    }
                  >
                    {focusedPeriod?.year === activeStation.year && !focusedPeriod.month
                      ? 'Hide album'
                      : `Open ${activeStation.year} album`}
                  </Button>
                </div>

                {/* Seasonal Memory Collage (moments spread across the whole year) */}
                {heroHighlight && (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                    <motion.button
                      type="button"
                      initial={{ opacity: 0, scale: 0.97 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ duration: 0.3 }}
                      onClick={() => openViewer(activeStation.highlights, 0)}
                      className={cn(
                        'group relative overflow-hidden rounded-2xl bg-muted text-left',
                        secondaryHighlights.length > 0
                          ? 'md:col-span-5 aspect-[4/3] md:aspect-auto md:min-h-[16rem]'
                          : 'md:col-span-12 aspect-[16/9] max-h-80',
                      )}
                    >
                      <img
                        src={`/api/media/${heroHighlight.id}/thumbnail`}
                        alt={heroHighlight.fileName}
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent p-3.5 text-white">
                        <div className="text-xs font-medium">
                          {new Date(heroHighlight.captureDate).toLocaleDateString(undefined, {
                            month: 'long',
                            day: 'numeric',
                            year: 'numeric',
                          })}
                        </div>
                        {heroHighlight.gps?.city && (
                          <div className="text-[11px] text-white/80 flex items-center gap-1 mt-0.5">
                            <MapPin className="h-3 w-3" />
                            {heroHighlight.gps.city}
                          </div>
                        )}
                      </div>
                    </motion.button>

                    {secondaryHighlights.length > 0 && (
                      <div className="md:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                        {secondaryHighlights.map((item, idx) => (
                          <motion.button
                            key={item.id}
                            type="button"
                            initial={{ opacity: 0, scale: 0.95 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{ duration: 0.25, delay: (idx + 1) * 0.04 }}
                            onClick={() => openViewer(activeStation.highlights, idx + 1)}
                            className="group relative aspect-square rounded-2xl overflow-hidden bg-muted text-left"
                          >
                            <img
                              src={`/api/media/${item.id}/thumbnail`}
                              alt={item.fileName}
                              loading="lazy"
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2.5 py-1.5 text-[11px] text-white/95">
                              {new Date(item.captureDate).toLocaleDateString(undefined, {
                                month: 'short',
                                day: 'numeric',
                              })}
                              {item.gps?.city ? ` · ${item.gps.city}` : ''}
                            </div>
                            {item.mediaType === 'video' && (
                              <span className="absolute top-2 right-2 rounded-full bg-black/70 p-1 text-white">
                                <Play className="h-2.5 w-2.5 fill-white" />
                              </span>
                            )}
                          </motion.button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Visual Month-by-Month Photo Filmstrip */}
                {activeMonthsWithPhotos.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <div className="text-xs text-muted-foreground">
                      Months in {activeStation.year} (tap any month to browse its memories)
                    </div>
                    <div className="flex gap-2.5 overflow-x-auto thin-scrollbar pb-1">
                      {activeMonthsWithPhotos.map((m) => {
                        const isSelected =
                          focusedPeriod?.year === activeStation.year &&
                          focusedPeriod?.month === m.month;
                        return (
                          <button
                            key={m.month}
                            type="button"
                            onClick={() =>
                              setFocusedPeriod((prev) =>
                                prev?.year === activeStation.year && prev?.month === m.month
                                  ? null
                                  : { year: activeStation.year, month: m.month },
                              )
                            }
                            className={cn(
                              'group relative w-20 shrink-0 rounded-xl overflow-hidden border bg-muted/30 transition-all',
                              isSelected
                                ? 'ring-2 ring-primary border-primary scale-[1.02]'
                                : 'hover:border-primary/50',
                            )}
                          >
                            <div className="aspect-square overflow-hidden bg-muted">
                              <img
                                src={`/api/media/${m.coverMediaId}/thumbnail`}
                                alt={`${MONTH_FULL[m.month - 1]} ${activeStation.year}`}
                                loading="lazy"
                                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                              />
                            </div>
                            <div
                              className={cn(
                                'py-1 text-center text-[11px] font-medium',
                                isSelected ? 'bg-primary text-primary-foreground' : 'bg-card',
                              )}
                            >
                              {MONTH_SHORT[m.month - 1]}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          )}
        </div>

        {/* Inline Expanded Month or Year Memory Grid */}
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
                        : `${focusedPeriod.year} Memories`}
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
                      Loading memories...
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

      {/* SECTION 3: Same-Month Memory Reel Across Years (e.g. Every December side-by-side) */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg sm:text-xl font-semibold tracking-tight">
                Every {MONTH_FULL[selectedMonthReel - 1]} Through Time
              </h2>
              {insightsQuery.isFetching && (
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              See how your {MONTH_FULL[selectedMonthReel - 1]} moments evolved from year to year.
            </p>
          </div>
          <div className="flex flex-wrap gap-1">
            {MONTH_SHORT.map((label, idx) => {
              const mNum = idx + 1;
              const active = selectedMonthReel === mNum;
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => setSelectedMonthReel(mNum)}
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

        {monthEntriesWithMedia.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-xs text-muted-foreground">
              No {MONTH_FULL[selectedMonthReel - 1]} memories captured yet. Pick another month
              above to look back.
            </CardContent>
          </Card>
        ) : (
          <div className="flex gap-4 overflow-x-auto thin-scrollbar pb-2">
            {monthEntriesWithMedia.map((entry, idx) => (
              <motion.div
                key={entry.year}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25, delay: idx * 0.05 }}
                className="w-64 sm:w-72 shrink-0 rounded-2xl border bg-card overflow-hidden flex flex-col"
              >
                <div className="px-3.5 py-2.5 border-b flex items-center justify-between gap-2 bg-muted/20">
                  <div>
                    <div className="text-sm font-semibold">
                      {MONTH_FULL[selectedMonthReel - 1]} {entry.year}
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {formatYearsAgo(entry.year, currentYear)}
                    </div>
                  </div>
                  {entry.topCity && (
                    <Badge variant="secondary" className="gap-1 text-[11px] font-normal">
                      <MapPin className="h-3 w-3 text-primary" />
                      {entry.topCity}
                    </Badge>
                  )}
                </div>

                <div className="p-2.5 grid grid-cols-2 gap-1.5 flex-1">
                  {entry.sampleItems.map((item, sIdx) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => openViewer(entry.sampleItems, sIdx)}
                      className={cn(
                        'group relative overflow-hidden rounded-xl bg-muted',
                        entry.sampleItems.length === 1 ? 'col-span-2 aspect-[4/3]' : 'aspect-square',
                      )}
                    >
                      <img
                        src={`/api/media/${item.id}/thumbnail`}
                        alt={item.fileName}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setActiveYear(entry.year);
                    setFocusedPeriod({ year: entry.year, month: selectedMonthReel });
                  }}
                  className="px-3.5 py-2 border-t text-xs font-medium text-primary hover:bg-accent/50 transition-colors text-left"
                >
                  Open {MONTH_SHORT[selectedMonthReel - 1]} {entry.year} →
                </button>
              </motion.div>
            ))}
          </div>
        )}
      </section>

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

            <div className="px-6 pb-5 flex items-center justify-center gap-1.5 flex-wrap">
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

      {/* Full-Screen Media Viewer */}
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
