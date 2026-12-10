import { useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Calendar, Camera, Film, Heart, Images, MapPin, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { YearBookChapter, YearBookStats } from './yearBookTypes';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function useAnimatedCounter(target: number, reducedMotion: boolean | null, durationMs = 900): number {
  const [value, setValue] = useState(reducedMotion ? target : 0);

  useEffect(() => {
    if (reducedMotion) {
      setValue(target);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      // easeOutCubic
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(Math.round(target * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, reducedMotion, durationMs]);

  return value;
}

export function YearBookGraphicalSpread({
  year,
  stats,
  chapters,
  onJumpToMonth,
}: {
  year: number;
  stats: YearBookStats;
  chapters: YearBookChapter[];
  onJumpToMonth: (month: number) => void;
}) {
  const reducedMotion = useReducedMotion();
  const [hoveredMonth, setHoveredMonth] = useState<number | null>(null);

  const totalAnimated = useAnimatedCounter(stats.totalCount, reducedMotion);
  const favAnimated = useAnimatedCounter(stats.favoriteCount, reducedMotion, 750);
  const monthsAnimated = useAnimatedCounter(stats.monthsActive, reducedMotion, 650);
  const videosAnimated = useAnimatedCounter(stats.videoCount, reducedMotion, 700);

  const maxMonthCount = useMemo(
    () => Math.max(1, ...stats.monthlyCounts.map((m) => m.count)),
    [stats.monthlyCounts],
  );

  const peakMonth = useMemo(() => {
    let best = stats.monthlyCounts[0];
    for (const m of stats.monthlyCounts) {
      if (m.count > (best?.count ?? 0)) best = m;
    }
    return best;
  }, [stats.monthlyCounts]);

  const activeChapterMonths = useMemo(
    () => new Set(chapters.map((c) => c.month)),
    [chapters],
  );

  // Smooth SVG polyline path across the 12 month peaks
  const wavePath = useMemo(() => {
    const pts = stats.monthlyCounts.map((m, idx) => {
      const x = 14 + idx * 28;
      const ratio = m.count / maxMonthCount;
      const y = 108 - ratio * 84;
      return `${x},${y.toFixed(1)}`;
    });
    return `M ${pts.join(' L ')}`;
  }, [stats.monthlyCounts, maxMonthCount]);

  return (
    <div className="grid h-full w-full grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-stone-200/80 dark:divide-white/10">
      {/* LEFT PAGE: Animated Stats & Places Constellation */}
      <div className="relative flex flex-col justify-between overflow-hidden p-5 sm:p-7">
        {/* Ambient breathing gradient orbs */}
        {!reducedMotion && (
          <>
            <motion.div
              aria-hidden="true"
              animate={{ scale: [1, 1.15, 1], opacity: [0.35, 0.55, 0.35] }}
              transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
              className="pointer-events-none absolute -top-16 -left-16 h-52 w-52 rounded-full bg-amber-400/20 blur-3xl dark:bg-amber-500/15"
            />
            <motion.div
              aria-hidden="true"
              animate={{ scale: [1.1, 0.95, 1.1], opacity: [0.25, 0.45, 0.25] }}
              transition={{ duration: 7.5, repeat: Infinity, ease: 'easeInOut' }}
              className="pointer-events-none absolute -bottom-16 -right-12 h-56 w-56 rounded-full bg-rose-400/20 blur-3xl dark:bg-indigo-500/20"
            />
          </>
        )}

        <div className="relative z-10 space-y-4">
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
          >
            <div className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-primary">
              <Sparkles className="h-3 w-3" />
              Year in Review
            </div>
            <h3 className="mt-2 text-3xl sm:text-4xl font-bold tracking-tight">
              {year} <span className="font-light text-muted-foreground">Highlights</span>
            </h3>
          </motion.div>

          {/* Animated KPI Grid */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            {[
              {
                label: 'Total Memories',
                value: totalAnimated.toLocaleString(),
                icon: Images,
                accent: 'text-amber-600 dark:text-amber-400 bg-amber-500/10',
              },
              {
                label: 'Active Months',
                value: `${monthsAnimated} / 12`,
                icon: Calendar,
                accent: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10',
              },
              {
                label: 'Favorites',
                value: favAnimated.toLocaleString(),
                icon: Heart,
                accent: 'text-rose-600 dark:text-rose-400 bg-rose-500/10',
              },
              {
                label: 'Videos',
                value: videosAnimated.toLocaleString(),
                icon: Film,
                accent: 'text-sky-600 dark:text-sky-400 bg-sky-500/10',
              },
            ].map((stat, idx) => {
              const Icon = stat.icon;
              return (
                <motion.div
                  key={stat.label}
                  initial={reducedMotion ? false : { opacity: 0, y: 12, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ duration: 0.4, delay: 0.08 * idx }}
                  className="rounded-xl border border-black/5 dark:border-white/10 bg-background/70 backdrop-blur-sm p-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-muted-foreground">{stat.label}</span>
                    <span className={cn('rounded-md p-1', stat.accent)}>
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                  </div>
                  <div className="mt-1 text-xl sm:text-2xl font-bold tracking-tight tabular-nums">
                    {stat.value}
                  </div>
                </motion.div>
              );
            })}
          </div>

          {/* Top Cities */}
          {stats.topCities.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <MapPin className="h-3.5 w-3.5 text-primary" />
                <span>Places Captured</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {stats.topCities.slice(0, 6).map((c, idx) => (
                  <motion.span
                    key={c.city}
                    initial={reducedMotion ? false : { opacity: 0, scale: 0.85 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ type: 'spring', stiffness: 320, damping: 20, delay: 0.25 + idx * 0.05 }}
                    className="inline-flex items-center gap-1 rounded-full border border-black/10 dark:border-white/10 bg-background/80 px-2.5 py-0.5 text-xs font-medium"
                  >
                    <span>{c.city}</span>
                    <span className="text-[10px] text-muted-foreground">({c.count})</span>
                  </motion.span>
                ))}
              </div>
            </div>
          )}

          {/* Top Cameras */}
          {stats.topCameras.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Camera className="h-3.5 w-3.5 text-primary" />
                <span>Shot On</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {stats.topCameras.slice(0, 3).map((cam, idx) => (
                  <motion.span
                    key={cam}
                    initial={reducedMotion ? false : { opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.3, delay: 0.35 + idx * 0.06 }}
                    className="rounded-md bg-muted/80 px-2 py-0.5 text-[11px] font-medium text-foreground/85"
                  >
                    {cam}
                  </motion.span>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="relative z-10 mt-4 flex items-center justify-between text-[11px] text-muted-foreground pt-2 border-t border-black/5 dark:border-white/10">
          <span>Graphical Summary</span>
          <span>Page 1</span>
        </div>
      </div>

      {/* RIGHT PAGE: Animated 12-Month Activity Skyline & SVG Waveform */}
      <div className="relative flex flex-col justify-between p-5 sm:p-7">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Monthly Rhythm
              </div>
              <h4 className="text-lg sm:text-xl font-bold tracking-tight">
                {peakMonth && peakMonth.count > 0
                  ? `Peak in ${SHORT_MONTHS[peakMonth.month - 1]} (${peakMonth.count} items)`
                  : 'Activity Across the Year'}
              </h4>
            </div>
            {hoveredMonth !== null && (
              <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary tabular-nums">
                {SHORT_MONTHS[hoveredMonth - 1]}:{' '}
                {stats.monthlyCounts[hoveredMonth - 1]?.count ?? 0}
              </span>
            )}
          </div>

          {/* Animated SVG Waveform + Interactive Bar Chart */}
          <div className="relative mt-2 rounded-2xl border border-black/5 dark:border-white/10 bg-background/60 p-4">
            <svg
              viewBox="0 0 336 120"
              className="w-full h-36 sm:h-44 overflow-visible"
              role="img"
              aria-label={`Monthly photo distribution for ${year}`}
            >
              <defs>
                <linearGradient id={`waveGrad-${year}`} x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.9" />
                  <stop offset="50%" stopColor="#f59e0b" stopOpacity="0.9" />
                  <stop offset="100%" stopColor="#ec4899" stopOpacity="0.9" />
                </linearGradient>
              </defs>

              {/* Subtle horizontal guide lines */}
              {[24, 56, 88].map((y) => (
                <line
                  key={y}
                  x1="0"
                  x2="336"
                  y1={y}
                  y2={y}
                  stroke="currentColor"
                  strokeOpacity="0.08"
                  strokeDasharray="3 3"
                />
              ))}

              {/* Animated bars */}
              {stats.monthlyCounts.map((m, idx) => {
                const ratio = m.count / maxMonthCount;
                const barH = Math.max(m.count > 0 ? 6 : 2, ratio * 84);
                const x = 6 + idx * 28;
                const y = 108 - barH;
                const hasChapter = activeChapterMonths.has(m.month);
                const isPeak = peakMonth?.month === m.month && m.count > 0;

                return (
                  <g
                    key={m.month}
                    onMouseEnter={() => setHoveredMonth(m.month)}
                    onMouseLeave={() => setHoveredMonth(null)}
                    onClick={() => hasChapter && onJumpToMonth(m.month)}
                    className={hasChapter ? 'cursor-pointer' : 'cursor-default'}
                  >
                    <motion.rect
                      x={x}
                      width={16}
                      rx={4}
                      initial={reducedMotion ? { y, height: barH } : { y: 108, height: 0 }}
                      animate={{ y, height: barH }}
                      transition={{
                        type: 'spring',
                        stiffness: 200,
                        damping: 20,
                        delay: 0.1 + idx * 0.04,
                      }}
                      className={cn(
                        'transition-opacity',
                        isPeak
                          ? 'fill-amber-500'
                          : hasChapter
                            ? 'fill-primary/75 hover:fill-primary'
                            : 'fill-muted-foreground/20',
                      )}
                    />
                    <text
                      x={x + 8}
                      y={122}
                      textAnchor="middle"
                      className="fill-muted-foreground text-[9px] font-medium select-none"
                    >
                      {SHORT_MONTHS[idx]}
                    </text>
                  </g>
                );
              })}

              {/* Animated trend curve */}
              <motion.path
                d={wavePath}
                fill="none"
                stroke={`url(#waveGrad-${year})`}
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={reducedMotion ? { pathLength: 1 } : { pathLength: 0, opacity: 0.4 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 1.1, delay: 0.25, ease: 'easeInOut' }}
                className="pointer-events-none"
              />
            </svg>

            <p className="mt-3 text-[11px] text-muted-foreground text-center">
              Click any highlighted month bar to flip directly to that chapter
            </p>
          </div>

          {/* Quick chapter pills */}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {chapters.map((ch) => (
              <button
                key={ch.month}
                type="button"
                onClick={() => onJumpToMonth(ch.month)}
                className="rounded-full border border-black/10 dark:border-white/10 bg-background/80 px-2.5 py-1 text-[11px] font-medium hover:bg-primary hover:text-primary-foreground transition-colors"
              >
                {ch.label} · {ch.totalInMonth}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between text-[11px] text-muted-foreground pt-2 border-t border-black/5 dark:border-white/10">
          <span>Tap a month to jump</span>
          <span>Page 2</span>
        </div>
      </div>
    </div>
  );
}
