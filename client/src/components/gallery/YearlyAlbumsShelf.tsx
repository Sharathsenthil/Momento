import { memo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { BookOpen, ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';
import { YearBookAnimatedCover } from './YearBookAnimatedCover';
import type { YearAlbumSummary } from './yearBookTypes';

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
      className="relative overflow-hidden rounded-2xl border border-rose-500/15 bg-gradient-to-br from-card/85 via-card/70 to-rose-500/[0.04] backdrop-blur-sm px-3.5 py-3 sm:px-5 sm:py-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-rose-500/20 to-amber-500/20 text-rose-500 dark:text-rose-400">
            <BookOpen className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="font-romantic text-lg sm:text-xl font-semibold tracking-tight truncate">
                Yearly Albums
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2 py-0.5 text-[10px] font-medium text-rose-600 dark:text-rose-300">
                <Sparkles className="h-2.5 w-2.5" />
                {years.length} {years.length === 1 ? 'Book' : 'Books'}
              </span>
            </div>
            <p className="text-[11px] sm:text-xs text-muted-foreground truncate italic font-romantic">
              Every year, a love letter written in light — open a book to relive it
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
            : years.map((yr, idx) => (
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
                            y: -7,
                            rotateY: -18,
                            scale: 1.03,
                            transition: { type: 'spring', stiffness: 280, damping: 20 },
                          }
                    }
                    whileTap={reducedMotion ? undefined : { scale: 0.96 }}
                    style={{ transformStyle: 'preserve-3d', transformOrigin: 'left center', perspective: 1100 }}
                    className={cn(
                      'group relative h-40 w-32 sm:h-48 sm:w-36 shrink-0 snap-start text-left',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background rounded-r-xl',
                    )}
                    aria-label={`Open ${yr.year} album book (${yr.count} items)`}
                  >
                    {/* Layered paper pages fanning out on hover */}
                    <div
                      aria-hidden="true"
                      className="absolute inset-y-1.5 -right-1.5 w-2.5 rounded-r-md bg-stone-200 dark:bg-stone-700 border border-l-0 border-black/10 dark:border-white/10 transition-transform duration-300 group-hover:translate-x-1 group-hover:rotate-1"
                    />
                    <div
                      aria-hidden="true"
                      className="absolute inset-y-2.5 -right-2.5 w-2.5 rounded-r-md bg-stone-100 dark:bg-stone-800 border border-l-0 border-black/10 dark:border-white/10 transition-transform duration-300 group-hover:translate-x-2 group-hover:rotate-2"
                    />

                    {/* Hardcover body with unique animated illustrated cover */}
                    <div className="relative h-full w-full overflow-hidden rounded-r-xl rounded-l-[4px] border border-amber-200/20 shadow-md group-hover:romantic-glow transition-shadow duration-300">
                      <YearBookAnimatedCover year={yr.year} count={yr.count} colorIndex={idx} compact />
                    </div>
                  </motion.button>
                ))}
        </div>
      )}
    </section>
  );
});
