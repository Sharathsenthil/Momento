import { useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Heart, Images, MapPin, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { YearBookChapter, YearBookStats } from './yearBookTypes';

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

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
  side = 'both',
  onJumpToMonth,
}: {
  year: number;
  stats: YearBookStats;
  chapters: YearBookChapter[];
  side?: 'both' | 'left' | 'right';
  onJumpToMonth: (month: number) => void;
}) {
  const reducedMotion = useReducedMotion();
  const totalAnimated = useAnimatedCounter(stats.totalCount, reducedMotion);

  const activeChapterMonths = useMemo(
    () => new Set(chapters.map((c) => c.month)),
    [chapters],
  );

  return (
    <div
      className={cn(
        'relative grid h-full w-full divide-[#c9b38c]/60 dark:divide-[#4a3b2c]/70 bg-gradient-to-br from-[#f6eedb] via-[#efe2c8] to-[#e7d5b3] dark:from-[#241d17] dark:via-[#1e1812] dark:to-[#17120d] text-[#3d2e1e] dark:text-[#eadbc6] overflow-hidden',
        side === 'both' ? 'grid-cols-1 md:grid-cols-2 md:divide-x' : 'grid-cols-1',
      )}
    >
      {/* Ornate aged-book inner border */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-2.5 sm:inset-3.5 border border-[#bfa882]/45 dark:border-[#63513d]/45 rounded-lg"
      />

      {/* LEFT PAGE: Romantic Dedication, Total Memories & Places */}
      {(side === 'both' || side === 'left') && (
      <div className="relative flex flex-col justify-between overflow-hidden p-5 sm:p-8 min-h-0">
        {!reducedMotion && (
          <motion.div
            aria-hidden="true"
            animate={{ scale: [1, 1.14, 1], opacity: [0.3, 0.55, 0.3] }}
            transition={{ duration: 7, repeat: Infinity, ease: 'easeInOut' }}
            className="pointer-events-none absolute -top-16 -left-16 h-52 w-52 rounded-full bg-rose-400/15 blur-3xl"
          />
        )}

        <div className="relative z-10 space-y-5">
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
          >
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.22em] text-rose-700/80 dark:text-rose-300/85">
              <Sparkles className="h-3 w-3" />
              <span>Prologue</span>
            </div>
            <h3 className="mt-1 font-romantic text-4xl sm:text-5xl font-bold tracking-tight">
              Our {year} Story
            </h3>
            <p className="mt-2 font-romantic italic text-base sm:text-lg text-[#6a5239] dark:text-[#cbb79d]">
              “Every photograph here is a quiet promise — that these moments belong to us forever.”
            </p>
          </motion.div>

          {/* Clean Total Memories Keepsake Badge (no noisy analytics) */}
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.1 }}
            className="flex items-center gap-4 rounded-xl border border-[#bfa882]/50 dark:border-[#5e4d3a]/60 bg-[#fbf6ec]/80 dark:bg-[#2a2119]/80 p-4 shadow-sm"
          >
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-300">
              <Images className="h-5 w-5" />
            </div>
            <div>
              <div className="font-romantic text-2xl sm:text-3xl font-bold leading-none tabular-nums">
                {totalAnimated.toLocaleString()} Memories
              </div>
              <div className="mt-1 text-xs text-[#7a6043] dark:text-[#b89b78]">
                {stats.favoriteCount > 0
                  ? `Including ${stats.favoriteCount.toLocaleString()} loved favorites`
                  : 'Gathered & preserved in this volume'}
              </div>
            </div>
          </motion.div>

          {/* Places We Wandered (without count numbers) */}
          {stats.topCities.length > 0 && (
            <div className="space-y-2 pt-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#7a6043] dark:text-[#b89b78]">
                <MapPin className="h-3.5 w-3.5 text-rose-600/80 dark:text-rose-300/80" />
                <span>Places We Wandered</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {stats.topCities.slice(0, 6).map((c, idx) => (
                  <motion.span
                    key={c.city}
                    initial={reducedMotion ? false : { opacity: 0, scale: 0.88 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ type: 'spring', stiffness: 300, damping: 20, delay: 0.2 + idx * 0.05 }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#bfa882]/60 dark:border-[#63513d]/70 bg-[#fbf6ec]/75 dark:bg-[#2a2119]/75 px-3 py-1 font-romantic italic text-sm"
                  >
                    <Heart className="h-2.5 w-2.5 fill-rose-500/70 text-rose-500/70" />
                    <span>{c.city}</span>
                  </motion.span>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="relative z-10 mt-4 flex items-center justify-between text-[11px] font-romantic italic text-[#7a6043] dark:text-[#a89074] pt-2 border-t border-[#bfa882]/40 dark:border-[#5e4d3a]/50 shrink-0">
          <span>Dedicated to us</span>
          <span>— 1 —</span>
        </div>
      </div>
      )}

      {/* RIGHT PAGE: Animated Romantic 12-Month Constellation / Chapter Index */}
      {(side === 'both' || side === 'right') && (
      <div className="relative flex flex-col justify-between p-5 sm:p-8 overflow-hidden min-h-0">
        <div className="relative z-10 space-y-4 flex-1 flex flex-col">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#8a6d4b] dark:text-[#b89b78]">
              Chapters of {year}
            </div>
            <h4 className="font-romantic text-2xl sm:text-3xl font-bold tracking-tight">
              Moments Through the Months
            </h4>
            <p className="mt-1 font-romantic italic text-sm text-[#7a6043] dark:text-[#bca284]">
              Choose any glowing month to open its pages
            </p>
          </div>

          {/* Animated SVG Golden Ribbon Constellation + Interactive Month Blossoms */}
          <div className="relative flex-1 flex flex-col justify-center rounded-2xl border border-[#bfa882]/45 dark:border-[#5e4d3a]/55 bg-[#fbf6ec]/55 dark:bg-[#282018]/60 p-4 sm:p-5">
            {/* Subtle decorative animated SVG vine/wave */}
            <svg
              viewBox="0 0 320 44"
              className="w-full h-9 mb-3 overflow-visible"
              aria-hidden="true"
            >
              <motion.path
                d="M 8 22 Q 48 6, 88 22 T 168 22 T 248 22 T 312 22"
                fill="none"
                stroke="currentColor"
                strokeOpacity="0.35"
                strokeWidth="1.5"
                strokeLinecap="round"
                initial={reducedMotion ? { pathLength: 1 } : { pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 1.3, ease: 'easeInOut' }}
              />
              {[8, 68, 128, 188, 248, 312].map((cx, i) => (
                <motion.circle
                  key={cx}
                  cx={cx}
                  cy={22}
                  r={2.8}
                  className="fill-rose-500/70 dark:fill-rose-300/70"
                  initial={reducedMotion ? { scale: 1 } : { scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ delay: 0.25 + i * 0.12, type: 'spring' }}
                />
              ))}
            </svg>

            <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
              {MONTH_NAMES.map((name, idx) => {
                const monthNum = idx + 1;
                const hasChapter = activeChapterMonths.has(monthNum);
                return (
                  <motion.button
                    key={name}
                    type="button"
                    disabled={!hasChapter}
                    onClick={() => hasChapter && onJumpToMonth(monthNum)}
                    initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.3, delay: 0.08 + idx * 0.03 }}
                    whileHover={hasChapter && !reducedMotion ? { y: -2, scale: 1.03 } : undefined}
                    whileTap={hasChapter && !reducedMotion ? { scale: 0.97 } : undefined}
                    className={cn(
                      'group relative flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2.5 text-xs sm:text-sm font-medium transition-all',
                      hasChapter
                        ? 'border border-rose-400/35 bg-gradient-to-br from-rose-500/10 to-amber-500/10 text-[#3d2e1e] dark:text-[#f2e4d0] hover:border-rose-500/60 hover:romantic-glow cursor-pointer'
                        : 'border border-transparent bg-black/[0.03] dark:bg-white/[0.03] text-[#9b8468]/50 dark:text-[#786550]/50 cursor-default',
                    )}
                  >
                    {hasChapter && (
                      <Heart className="h-3 w-3 shrink-0 fill-rose-500/75 text-rose-500/75 group-hover:scale-110 transition-transform" />
                    )}
                    <span className="font-romantic text-sm sm:text-base font-semibold truncate">
                      {name}
                    </span>
                  </motion.button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between text-[11px] font-romantic italic text-[#7a6043] dark:text-[#a89074] pt-2 border-t border-[#bfa882]/40 dark:border-[#5e4d3a]/50 shrink-0">
          <span>Turn the page to begin</span>
          <span>— 2 —</span>
        </div>
      </div>
      )}
    </div>
  );
}
