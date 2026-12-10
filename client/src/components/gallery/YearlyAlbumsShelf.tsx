import { memo, useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { BookOpen, ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useSpace } from '@/context/SpaceContext';
import { cn } from '@/lib/utils';
import { hoverIntent, prefetchYearBook } from './bookPrefetch';
import { YearBookAnimatedCover } from './YearBookAnimatedCover';
import type { BookOriginRect } from './YearlyAlbumBookModal';
import type { YearAlbumSummary } from './yearBookTypes';

function getYearsPerShelf(): number {
  if (typeof window === 'undefined') return 5;
  const w = window.innerWidth;
  if (w >= 1280) return 5;
  if (w >= 768) return 4;
  if (w >= 520) return 3;
  return 2;
}

export const YearlyAlbumsShelf = memo(function YearlyAlbumsShelf({
  years,
  isLoading,
  onOpenYear,
}: {
  years: YearAlbumSummary[];
  isLoading?: boolean;
  onOpenYear: (year: YearAlbumSummary, originRect?: BookOriginRect) => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [perShelf, setPerShelf] = useState(getYearsPerShelf);
  const reducedMotion = useReducedMotion();
  const queryClient = useQueryClient();
  const { activeSpaceId } = useSpace();

  useEffect(() => {
    const onResize = () => setPerShelf(getYearsPerShelf());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const shelves = useMemo(() => {
    const rows: YearAlbumSummary[][] = [];
    for (let i = 0; i < years.length; i += perShelf) {
      rows.push(years.slice(i, i + perShelf));
    }
    return rows;
  }, [years, perShelf]);

  if (!isLoading && years.length === 0) return null;

  return (
    <section aria-label="Yearly Albums" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-rose-500/20 to-amber-500/20 text-rose-500 dark:text-rose-400">
            <BookOpen className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="font-romantic text-xl sm:text-2xl font-semibold tracking-tight truncate">
                Yearly Albums
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2 py-0.5 text-[10px] font-medium text-rose-600 dark:text-rose-300">
                <Sparkles className="h-2.5 w-2.5" />
                {years.length} {years.length === 1 ? 'Book' : 'Books'}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-muted-foreground truncate italic font-romantic">
              Every year, a love letter written in light — pick a book from the shelf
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
        <div className="relative overflow-hidden rounded-3xl border border-[#c9b38c]/40 dark:border-[#3d291a] bg-gradient-to-b from-[#f5ebe0] via-[#efe1d1] to-[#e4d0ba] dark:from-[#1b1410] dark:via-[#150f0c] dark:to-[#100b08] p-4 sm:p-7 shadow-xl">
          {/* Cozy home room ambient lamp light */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 h-56 w-[32rem] rounded-full bg-amber-300/30 dark:bg-amber-500/15 blur-3xl"
          />

          {/* 3D Wooden Bookcase Frame */}
          <div className="relative mx-auto rounded-2xl border-[10px] sm:border-[12px] border-[#5c3a21] dark:border-[#3d2414] bg-gradient-to-b from-[#331e11] via-[#2b190e] to-[#23140b] shadow-[inset_0_16px_40px_rgba(0,0,0,0.65),0_20px_50px_rgba(0,0,0,0.4)] pt-6">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-2 bg-gradient-to-b from-amber-200/15 to-transparent"
            />

            {isLoading ? (
              <div className="flex gap-5 px-6 pb-4">
                {Array.from({ length: 4 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-44 w-32 sm:h-52 sm:w-36 shrink-0 rounded-r-xl rounded-l-sm bg-white/10 animate-pulse"
                  />
                ))}
              </div>
            ) : (
              <div className="space-y-8">
                {shelves.map((row, shelfIdx) => (
                  <div key={shelfIdx} className="relative">
                    <div className="relative z-10 flex items-end justify-center sm:justify-start gap-5 sm:gap-7 px-4 sm:px-8 pb-2">
                      {row.map((yr, idxInRow) => {
                        const globalIdx = shelfIdx * perShelf + idxInRow;
                        const lean = idxInRow % 3 === 0 ? -1.2 : idxInRow % 3 === 2 ? 1.1 : 0;

                        return (
                          <motion.button
                            key={yr.year}
                            type="button"
                            {...hoverIntent(() => prefetchYearBook(queryClient, yr.year, activeSpaceId))}
                            onPointerDown={() => prefetchYearBook(queryClient, yr.year, activeSpaceId)}
                            onFocus={() => prefetchYearBook(queryClient, yr.year, activeSpaceId)}
                            onClick={(e) => {
                              const r = e.currentTarget.getBoundingClientRect();
                              onOpenYear(
                                { ...yr, colorIndex: globalIdx },
                                {
                                  left: r.left,
                                  top: r.top,
                                  width: r.width,
                                  height: r.height,
                                },
                              );
                            }}
                            initial={reducedMotion ? false : { opacity: 0, y: 14, rotate: lean }}
                            animate={{ opacity: 1, y: 0, rotate: lean }}
                            transition={{ duration: 0.32, delay: Math.min(globalIdx * 0.05, 0.3) }}
                            whileHover={
                              reducedMotion
                                ? undefined
                                : {
                                    y: -12,
                                    rotate: 0,
                                    rotateY: -18,
                                    scale: 1.05,
                                    transition: { type: 'spring', stiffness: 280, damping: 20 },
                                  }
                            }
                            whileTap={reducedMotion ? undefined : { scale: 0.96 }}
                            style={{
                              transformStyle: 'preserve-3d',
                              transformOrigin: 'left center',
                              perspective: 1200,
                            }}
                            className={cn(
                              'group relative w-32 sm:w-36 md:w-40 shrink-0 text-left',
                              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 rounded-r-xl',
                            )}
                            aria-label={`Open ${yr.year} album book (${yr.count} items)`}
                          >
                            {/* Contact shadow on wooden shelf */}
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute -bottom-2 inset-x-1 h-3 rounded-full bg-black/55 blur-sm transition-all duration-300 group-hover:scale-90 group-hover:opacity-40"
                            />

                            {/* Layered paper pages peeking on right edge */}
                            <div
                              aria-hidden="true"
                              className="absolute inset-y-2 -right-1.5 w-2 rounded-r-md bg-stone-200 dark:bg-stone-700 border border-l-0 border-black/15 transition-transform duration-300 group-hover:translate-x-1"
                            />
                            <div
                              aria-hidden="true"
                              className="absolute inset-y-3 -right-2.5 w-2 rounded-r-md bg-stone-100 dark:bg-stone-800 border border-l-0 border-black/15 transition-transform duration-300 group-hover:translate-x-2"
                            />

                            <div className="relative w-full aspect-[3/4] overflow-hidden rounded-r-xl rounded-l-[4px] border border-amber-200/25 shadow-[0_10px_22px_rgba(0,0,0,0.55)] group-hover:shadow-[0_18px_36px_rgba(0,0,0,0.75)] transition-shadow">
                              <YearBookAnimatedCover
                                year={yr.year}
                                count={yr.count}
                                colorIndex={globalIdx}
                                compact
                              />
                            </div>
                          </motion.button>
                        );
                      })}
                    </div>

                    {/* 3D Wooden Shelf Plank */}
                    <div className="relative z-0 -mt-1">
                      <div className="h-3 sm:h-4 bg-gradient-to-b from-[#7b4f2e] to-[#613c21] dark:from-[#52321c] dark:to-[#3e2514] border-t border-amber-200/20" />
                      <div className="h-3 sm:h-3.5 bg-gradient-to-b from-[#4d2f19] to-[#341f0f] dark:from-[#301c0e] dark:to-[#1f1209] shadow-[0_10px_24px_rgba(0,0,0,0.65)]" />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
});
