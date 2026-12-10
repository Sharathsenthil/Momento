import { motion, useReducedMotion } from 'motion/react';
import { MapPin } from 'lucide-react';
import { ThumbImage } from '@/components/media/ThumbImage';
import { HeartBurstButton } from '@/components/ui/HeartBurstButton';
import { cn } from '@/lib/utils';
import type { MediaFileItem } from '@/types';
import type { YearBookChapter } from './yearBookTypes';

const VINTAGE_QUOTES = [
  '“Some moments are too beautiful to let fade into yesterday.”',
  '“In every quiet frame lives a piece of our forever.”',
  '“Sunlight, laughter, and the days we wished would never end.”',
  '“We didn’t realize we were making memories, we just knew we were happy.”',
  '“Time passes, yet the warmth of these pages remains.”',
  '“Little snapshots of a life deeply loved.”',
  '“Every photograph is a love letter to the days we lived.”',
  '“Hold close the moments that made your heart feel full.”',
  '“Between these dates are a thousand unspoken smiles.”',
  '“Golden hours and gentle memories, kept safe in ink and light.”',
  '“Where life took us, and how brightly it shone.”',
  '“A year remembered not by days, but by the moments that took our breath.”',
];

function formatPhotoCaption(item: MediaFileItem): string {
  const date = new Date(item.captureDate).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
  const place = item.gps?.city || item.gps?.locationName;
  return place ? `${date} · ${place}` : date;
}

function AgedPhotoPrint({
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
  const tiltDeg = index % 2 === 0 ? -1.1 : 1.1;
  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, y: 12, scale: 0.96, rotate: tiltDeg }}
      animate={{ opacity: 1, y: 0, scale: 1, rotate: tiltDeg }}
      whileHover={reducedMotion ? undefined : { scale: 1.025, rotate: 0 }}
      transition={{ duration: 0.4, delay: Math.min(index * 0.06, 0.3) }}
      className={cn(
        'group relative bg-[#fbf6ec] dark:bg-[#2c241c] p-2 pb-7 rounded-sm shadow-[0_6px_18px_rgba(45,30,15,0.22)] border border-[#d6c4a5] dark:border-[#4a3c2d]',
        className,
      )}
    >
      {/* Vintage masking-tape corners */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-1.5 left-4 h-3 w-8 -rotate-6 bg-[#e6d5b3]/85 dark:bg-[#5c4c38]/80 shadow-sm"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-1.5 right-4 h-3 w-8 rotate-6 bg-[#e6d5b3]/85 dark:bg-[#5c4c38]/80 shadow-sm"
      />

      <button
        type="button"
        onClick={() => onOpenPhoto(item)}
        className="relative block h-full w-full overflow-hidden bg-stone-200 dark:bg-stone-800 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700"
        aria-label={`View photo ${item.fileName}`}
      >
        <ThumbImage
          mediaId={item.id}
          alt={item.fileName}
          className="h-full w-full object-cover sepia-[0.08] contrast-[1.02] transition-transform duration-700 group-hover:scale-105 group-hover:sepia-0"
        />
      </button>

      {/* Handwritten-style caption in the lower polaroid margin */}
      <div className="absolute inset-x-2 bottom-1.5 flex items-center justify-between gap-1 text-[#5c4833] dark:text-[#d8c7b0]">
        <span className="truncate font-romantic italic text-xs sm:text-sm flex items-center gap-1">
          {item.gps?.city && <MapPin className="h-3 w-3 shrink-0 text-rose-700/75 dark:text-rose-300/80" />}
          <span className="truncate">{formatPhotoCaption(item)}</span>
        </span>
      </div>

      {onToggleFavorite && (
        <HeartBurstButton
          isFavorite={item.isFavorite}
          onToggle={(e) => {
            e.stopPropagation();
            onToggleFavorite(item.id);
          }}
          ariaLabel={item.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
          className="absolute top-3 right-3 h-7 w-7 bg-black/40 text-white backdrop-blur-sm hover:bg-black/60"
          iconClassName="h-3.5 w-3.5"
        />
      )}
    </motion.div>
  );
}

function QuoteNote({ quote }: { quote: string }) {
  return (
    <div className="relative py-2 px-3 text-center">
      <div className="mx-auto mb-1.5 h-px w-12 bg-[#bfa882]/60 dark:bg-[#6b5842]/60" />
      <p className="font-romantic italic text-sm sm:text-base leading-snug text-[#5a4632] dark:text-[#d9c7b0]">
        {quote}
      </p>
      <div className="mx-auto mt-1.5 h-px w-12 bg-[#bfa882]/60 dark:bg-[#6b5842]/60" />
    </div>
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

  // Split items cleanly across BOTH left and right pages
  const items = chapter.items;
  const leftSplit = Math.max(1, Math.ceil(items.length / 2));
  const leftItems = items.slice(0, Math.min(2, leftSplit));
  const rightItems = items.slice(leftItems.length, leftItems.length + 3);

  const leftQuote = VINTAGE_QUOTES[(chapter.month - 1) % VINTAGE_QUOTES.length];
  const rightQuote = VINTAGE_QUOTES[(chapter.month + 4) % VINTAGE_QUOTES.length];

  return (
    <div className="relative grid h-full w-full grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#c9b38c]/60 dark:divide-[#4a3b2c]/70 bg-gradient-to-br from-[#f6eedb] via-[#efe2c8] to-[#e7d5b3] dark:from-[#241d17] dark:via-[#1e1812] dark:to-[#17120d] text-[#3d2e1e] dark:text-[#eadbc6]">
      {/* Ornate aged-book inner border on left & right pages */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-2.5 sm:inset-3.5 border border-[#bfa882]/45 dark:border-[#63513d]/45 rounded-lg"
      />

      {/* LEFT PAGE */}
      <div className="relative flex flex-col justify-between p-5 sm:p-7">
        <div className="flex items-baseline justify-between gap-2 pb-2 border-b border-[#bfa882]/40 dark:border-[#5e4d3a]/50">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#8a6d4b] dark:text-[#b89b78]">
              Chapter · {year}
            </div>
            <h3 className="font-romantic text-3xl sm:text-4xl font-bold tracking-tight">
              {chapter.label}
            </h3>
          </div>
          <span className="font-romantic italic text-xs sm:text-sm text-[#7a6043] dark:text-[#bca284]">
            {chapter.totalInMonth} {chapter.totalInMonth === 1 ? 'memory' : 'memories'}
          </span>
        </div>

        <div className="my-3 flex-1 flex flex-col justify-center gap-3 min-h-0">
          <div className={cn('grid gap-3.5 flex-1 min-h-0', leftItems.length > 1 ? 'grid-rows-[1.25fr_1fr]' : '')}>
            {leftItems.map((item, idx) => (
              <AgedPhotoPrint
                key={item.id}
                item={item}
                index={idx}
                onOpenPhoto={onOpenPhoto}
                onToggleFavorite={onToggleFavorite}
                reducedMotion={reducedMotion}
                className="min-h-[150px] h-full w-full"
              />
            ))}
          </div>

          <QuoteNote quote={leftQuote} />
        </div>

        <div className="flex items-center justify-between text-[11px] font-romantic italic text-[#7a6043] dark:text-[#a89074] pt-1">
          <span>{chapter.label} · {year}</span>
          <span>— {leftPageNumber} —</span>
        </div>
      </div>

      {/* RIGHT PAGE */}
      <div className="relative flex flex-col justify-between p-5 sm:p-7">
        <div className="flex-1 flex flex-col justify-between gap-3 min-h-0">
          <QuoteNote quote={rightQuote} />

          {rightItems.length > 0 ? (
            <div
              className={cn(
                'grid gap-3.5 flex-1 min-h-[220px]',
                rightItems.length === 1 && 'grid-cols-1',
                rightItems.length === 2 && 'grid-cols-1 grid-rows-2',
                rightItems.length >= 3 && 'grid-cols-2 grid-rows-2',
              )}
            >
              {rightItems.map((item, idx) => (
                <AgedPhotoPrint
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
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center rounded-xl border border-dashed border-[#bfa882]/50 dark:border-[#5e4d3a]/50 p-6 text-center">
              <p className="font-romantic italic text-lg text-[#6e563b] dark:text-[#cdb89e]">
                “Quiet days leave the softest footprints.”
              </p>
              <p className="mt-1 text-xs text-[#8a6d4b] dark:text-[#a89074]">
                Tap the print on the left to inspect it in full detail.
              </p>
            </div>
          )}
        </div>

        <div className="mt-3 flex items-center justify-between text-[11px] font-romantic italic text-[#7a6043] dark:text-[#a89074] pt-1">
          <span>Pressed in memory</span>
          <span>— {rightPageNumber} —</span>
        </div>
      </div>
    </div>
  );
}
