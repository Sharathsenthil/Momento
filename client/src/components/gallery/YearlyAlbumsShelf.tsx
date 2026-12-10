import { memo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { BookOpen, ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import { ThumbImage } from '@/components/media/ThumbImage';
import { cn } from '@/lib/utils';
import type { YearAlbumSummary } from './yearBookTypes';

const BOOK_ACCENTS = [
  'from-amber-500/25 via-rose-500/15 to-indigo-500/25',
  'from-emerald-500/25 via-teal-500/15 to-sky-500/25',
  'from-violet-500/25 via-fuchsia-500/15 to-amber-500/25',
  'from-sky-500/25 via-blue-500/15 to-purple-500/25',
];

export const YearlyAlbumsShelf = memo(function YearlyAlbumsShelf({
  years,
  isLoading,
  onOpenYear,
}: {
  years: YearAlbumSummary[];
  isLoading?: boolean;
  onOpenYear: (year: YearAlbumSummary) => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const reducedMotion = useReducedMotion();

  if (!isLoading && years.length === 0) return null;

  return (
    <section
      aria-label="Yearly Albums"
      className="rounded-2xl border bg-card/60 backdrop-blur-sm px-3.5 py-3 sm:px-5 sm:py-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <BookOpen className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="text-sm sm:text-base font-semibold tracking-tight truncate">
                Yearly Albums
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                <Sparkles className="h-2.5 w-2.5" />
                {years.length} {years.length === 1 ? 'Book' : 'Books'}
              </span>
            </div>
            <p className="text-[11px] sm:text-xs text-muted-foreground truncate">
              Open a year to flip through photo spreads &amp; animated highlights
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
          aria-expanded={!collapsed}
        >
          <span className="hidden sm:inline">{collapsed ? 'Show' : 'Hide'}</span>
          {collapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
        </button>
      </div>

      {!collapsed && (
        <div className="mt-3 flex gap-3.5 sm:gap-4 overflow-x-auto pb-2 pt-1 snap-x snap-mandatory scrollbar-thin">
          {isLoading
            ? Array.from({ length: 4 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-40 w-32 sm:h-48 sm:w-36 shrink-0 rounded-r-xl rounded-l-sm bg-muted animate-pulse"
                />
              ))
            : years.map((yr, idx) => {
                const accent = BOOK_ACCENTS[idx % BOOK_ACCENTS.length];
                return (
                  <motion.button
                    key={yr.year}
                    type="button"
                    onClick={() => onOpenYear(yr)}
                    initial={reducedMotion ? false : { opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.35, delay: Math.min(idx * 0.05, 0.35) }}
                    whileHover={
                      reducedMotion
                        ? undefined
                        : {
                            y: -5,
                            rotateY: -10,
                            scale: 1.02,
                            transition: { type: 'spring', stiffness: 320, damping: 22 },
                          }
                    }
                    whileTap={reducedMotion ? undefined : { scale: 0.97 }}
                    style={{ transformStyle: 'preserve-3d', perspective: 1000 }}
                    className={cn(
                      'group relative h-40 w-32 sm:h-48 sm:w-36 shrink-0 snap-start text-left',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background rounded-r-xl',
                    )}
                    aria-label={`Open ${yr.year} album book (${yr.count} items)`}
                  >
                    {/* Layered paper pages peeking on the right edge */}
                    <div
                      aria-hidden="true"
                      className="absolute inset-y-1.5 -right-1.5 w-2 rounded-r-md bg-stone-200 dark:bg-stone-700 border border-l-0 border-black/10 dark:border-white/10 transition-transform duration-300 group-hover:translate-x-0.5"
                    />
                    <div
                      aria-hidden="true"
                      className="absolute inset-y-2.5 -right-2.5 w-2 rounded-r-md bg-stone-100 dark:bg-stone-800 border border-l-0 border-black/10 dark:border-white/10 transition-transform duration-300 group-hover:translate-x-1"
                    />

                    {/* Hardcover body */}
                    <div className="relative h-full w-full overflow-hidden rounded-r-xl rounded-l-[4px] border border-black/15 dark:border-white/15 bg-zinc-900 shadow-md group-hover:shadow-xl transition-shadow duration-300">
                      <ThumbImage
                        mediaId={yr.coverId}
                        alt=""
                        className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />

                      {/* Color tint & editorial vignette */}
                      <div
                        aria-hidden="true"
                        className={cn('absolute inset-0 bg-gradient-to-br opacity-70 mix-blend-multiply', accent)}
                      />
                      <div
                        aria-hidden="true"
                        className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-black/20"
                      />

                      {/* Book spine crease on the left */}
                      <div
                        aria-hidden="true"
                        className="absolute inset-y-0 left-0 w-3 bg-gradient-to-r from-black/65 via-white/20 to-transparent"
                      />

                      {/* Top mini-badge */}
                      <div className="absolute top-2.5 right-2.5 rounded-full bg-black/45 backdrop-blur-md px-2 py-0.5 text-[10px] font-medium text-white/90 border border-white/15">
                        {yr.count.toLocaleString()}
                      </div>

                      {/* Year title & subtitle */}
                      <div className="absolute inset-x-0 bottom-0 p-3 pl-4 text-white">
                        <div className="text-[10px] uppercase tracking-[0.18em] text-white/70 font-medium">
                          Album
                        </div>
                        <div className="text-2xl sm:text-3xl font-bold tracking-tight leading-none mt-0.5">
                          {yr.year}
                        </div>
                        <div className="mt-1.5 flex items-center gap-1 text-[10px] text-white/80 opacity-85 group-hover:opacity-100">
                          <BookOpen className="h-3 w-3" />
                          <span>Open Book</span>
                        </div>
                      </div>
                    </div>
                  </motion.button>
                );
              })}
        </div>
      )}
    </section>
  );
});
