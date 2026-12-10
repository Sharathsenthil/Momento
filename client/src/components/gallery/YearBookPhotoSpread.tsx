import { motion, useReducedMotion } from 'motion/react';
import { MapPin } from 'lucide-react';
import { ThumbImage } from '@/components/media/ThumbImage';
import { HeartBurstButton } from '@/components/ui/HeartBurstButton';
import { cn } from '@/lib/utils';
import type { MediaFileItem } from '@/types';
import type { YearBookChapter } from './yearBookTypes';

function formatPhotoCaption(item: MediaFileItem): string {
  const date = new Date(item.captureDate).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
  const place = item.gps?.city || item.gps?.locationName;
  return place ? `${date} · ${place}` : date;
}

function PhotoFrame({
  item,
  index,
  className,
  onOpenPhoto,
  onToggleFavorite,
  reducedMotion,
}: {
  item: MediaFileItem;
  index: number;
  className?: string;
  onOpenPhoto: (item: MediaFileItem) => void;
  onToggleFavorite?: (mediaId: string) => void;
  reducedMotion: boolean | null;
}) {
  const tiltDeg = index % 2 === 0 ? -0.6 : 0.6;
  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, y: 12, scale: 0.96, rotate: tiltDeg }}
      animate={{ opacity: 1, y: 0, scale: 1, rotate: tiltDeg }}
      whileHover={reducedMotion ? undefined : { scale: 1.02, rotate: 0 }}
      transition={{ duration: 0.38, delay: Math.min(index * 0.06, 0.3) }}
      className={cn(
        'group relative overflow-hidden rounded-xl border border-black/10 dark:border-white/10 bg-muted shadow-md hover:romantic-glow transition-shadow',
        className,
      )}
    >
      <button
        type="button"
        onClick={() => onOpenPhoto(item)}
        className="block h-full w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
        aria-label={`View photo ${item.fileName}`}
      >
        <ThumbImage
          mediaId={item.id}
          alt={item.fileName}
          className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
        />
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/80 via-black/25 to-transparent opacity-85 group-hover:opacity-100 transition-opacity"
        />
        <div className="absolute inset-x-0 bottom-0 p-2.5 text-xs font-medium text-white/95 truncate flex items-center gap-1.5">
          {item.gps?.city && <MapPin className="h-3 w-3 shrink-0 text-rose-300" />}
          <span className="truncate font-romantic italic text-sm">{formatPhotoCaption(item)}</span>
        </div>
      </button>

      {onToggleFavorite && (
        <HeartBurstButton
          isFavorite={item.isFavorite}
          onToggle={(e) => {
            e.stopPropagation();
            onToggleFavorite(item.id);
          }}
          ariaLabel={item.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
          className="absolute top-2 right-2 h-8 w-8 bg-black/45 text-white backdrop-blur-sm hover:bg-black/65"
          iconClassName="h-4 w-4"
        />
      )}
    </motion.div>
  );
}

export function YearBookPhotoSpread({
  year,
  chapter,
  leftPageNumber,
  rightPageNumber,
  onOpenPhoto,
  onToggleFavorite,
}: {
  year: number;
  chapter: YearBookChapter;
  leftPageNumber: number;
  rightPageNumber: number;
  onOpenPhoto: (item: MediaFileItem) => void;
  onToggleFavorite?: (mediaId: string) => void;
}) {
  const reducedMotion = useReducedMotion();
  const [hero, ...rest] = chapter.items;
  const leftExtra = rest.length >= 4 ? rest[0] : null;
  const rightItems = leftExtra ? rest.slice(1, 5) : rest.slice(0, 4);

  return (
    <div className="grid h-full w-full grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-stone-200/80 dark:divide-white/10">
      {/* LEFT PAGE: Chapter Header + Hero Print */}
      <div className="flex flex-col justify-between p-5 sm:p-7">
        <div className="space-y-3 flex-1 flex flex-col">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-rose-500/80 dark:text-rose-300/80">
                Chapter · {year}
              </div>
              <h3 className="font-romantic text-3xl sm:text-4xl font-bold tracking-tight">
                {chapter.label}
              </h3>
            </div>
            <span className="rounded-full bg-rose-500/10 px-2.5 py-0.5 text-xs font-medium text-rose-600 dark:text-rose-300">
              {chapter.totalInMonth} {chapter.totalInMonth === 1 ? 'memory' : 'memories'}
            </span>
          </div>

          {hero && (
            <div className={cn('grid gap-3 flex-1 min-h-0', leftExtra ? 'grid-rows-[1.4fr_1fr]' : '')}>
              <PhotoFrame
                item={hero}
                index={0}
                onOpenPhoto={onOpenPhoto}
                onToggleFavorite={onToggleFavorite}
                reducedMotion={reducedMotion}
                className="min-h-[180px] sm:min-h-[220px] h-full w-full"
              />
              {leftExtra && (
                <PhotoFrame
                  item={leftExtra}
                  index={1}
                  onOpenPhoto={onOpenPhoto}
                  onToggleFavorite={onToggleFavorite}
                  reducedMotion={reducedMotion}
                  className="min-h-[120px] h-full w-full"
                />
              )}
            </div>
          )}
        </div>

        <div className="mt-4 flex items-center justify-between text-[11px] text-muted-foreground pt-2 border-t border-black/5 dark:border-white/10">
          <span>{chapter.label} {year}</span>
          <span>Page {leftPageNumber}</span>
        </div>
      </div>

      {/* RIGHT PAGE: Curated Collage */}
      <div className="flex flex-col justify-between p-5 sm:p-7">
        <div className="flex-1 flex flex-col justify-center">
          {rightItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-black/15 dark:border-white/15 p-8 text-center">
              <p className="text-sm font-medium">A quiet month in {chapter.label}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Click the photo on the left to view it in full resolution.
              </p>
            </div>
          ) : (
            <div
              className={cn(
                'grid gap-3 h-full min-h-[260px]',
                rightItems.length === 1 && 'grid-cols-1',
                rightItems.length === 2 && 'grid-cols-1 grid-rows-2',
                rightItems.length === 3 && 'grid-cols-2 grid-rows-2',
                rightItems.length >= 4 && 'grid-cols-2 grid-rows-2',
              )}
            >
              {rightItems.map((item, idx) => (
                <PhotoFrame
                  key={item.id}
                  item={item}
                  index={idx + 2}
                  onOpenPhoto={onOpenPhoto}
                  onToggleFavorite={onToggleFavorite}
                  reducedMotion={reducedMotion}
                  className={cn(
                    'h-full w-full min-h-[120px]',
                    rightItems.length === 3 && idx === 0 && 'col-span-2',
                  )}
                />
              ))}
            </div>
          )}
        </div>

        <div className="mt-4 flex items-center justify-between text-[11px] text-muted-foreground pt-2 border-t border-black/5 dark:border-white/10">
          <span>Tap any photo to expand</span>
          <span>Page {rightPageNumber}</span>
        </div>
      </div>
    </div>
  );
}
