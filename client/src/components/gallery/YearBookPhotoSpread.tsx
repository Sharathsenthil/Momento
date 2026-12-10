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

function getSeasonLabel(month: number): string {
  if (month === 12 || month <= 2) return 'Winter Chapter';
  if (month <= 5) return 'Spring Chapter';
  if (month <= 8) return 'Summer Chapter';
  return 'Autumn Chapter';
}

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
  tilt = 0,
  className,
  onOpenPhoto,
  onToggleFavorite,
  reducedMotion,
}: {
  item: MediaFileItem;
  index: number;
  tilt?: number;
  className?: string;
  onOpenPhoto: (item: MediaFileItem) => void;
  onToggleFavorite?: (mediaId: string) => void;
  reducedMotion: boolean | null;
}) {
  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, scale: 0.94, rotate: tilt }}
      animate={{ opacity: 1, scale: 1, rotate: tilt }}
      whileHover={reducedMotion ? undefined : { scale: 1.03, rotate: 0, zIndex: 20 }}
      transition={{ duration: 0.35, delay: Math.min(index * 0.05, 0.25) }}
      className={cn(
        'group relative bg-[#fbf6ec] dark:bg-[#2c241c] p-1.5 pb-6 rounded-sm shadow-[0_6px_18px_rgba(35,22,10,0.28)] border border-[#d6c4a5] dark:border-[#4a3c2d] min-h-0',
        className,
      )}
    >
      {/* Vintage masking-tape corners */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-1.5 left-3 h-2.5 w-7 -rotate-6 bg-[#e6d5b3]/85 dark:bg-[#5c4c38]/85 shadow-sm z-10"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-1.5 right-3 h-2.5 w-7 rotate-6 bg-[#e6d5b3]/85 dark:bg-[#5c4c38]/85 shadow-sm z-10"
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
      <div className="absolute inset-x-1.5 bottom-1 flex items-center justify-between gap-1 text-[#5c4833] dark:text-[#d8c7b0]">
        <span className="truncate font-romantic italic text-xs flex items-center gap-1">
          {item.gps?.city && <MapPin className="h-2.5 w-2.5 shrink-0 text-rose-700/75 dark:text-rose-300/80" />}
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
          className="absolute top-2.5 right-2.5 h-6 w-6 bg-black/45 text-white backdrop-blur-sm hover:bg-black/65 z-10"
          iconClassName="h-3 w-3"
        />
      )}
    </motion.div>
  );
}

function QuoteNote({ quote, className }: { quote: string; className?: string }) {
  return (
    <div className={cn('relative py-1 px-2 text-center shrink-0', className)}>
      <div className="mx-auto mb-1 h-px w-10 bg-[#bfa882]/60 dark:bg-[#6b5842]/60" />
      <p className="font-romantic italic text-xs sm:text-sm leading-snug text-[#5a4632] dark:text-[#d9c7b0]">
        {quote}
      </p>
      <div className="mx-auto mt-1 h-px w-10 bg-[#bfa882]/60 dark:bg-[#6b5842]/60" />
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

  const items = chapter.items;
  const variant = chapter.month % 4;
  const leftQuote = VINTAGE_QUOTES[(chapter.month - 1) % VINTAGE_QUOTES.length];
  const rightQuote = VINTAGE_QUOTES[(chapter.month + 4) % VINTAGE_QUOTES.length];

  // Distribute up to 5 photos across left (2) and right (3) pages so nothing ever overflows
  const leftItems = items.slice(0, Math.min(2, Math.max(1, Math.ceil(items.length / 2))));
  const rightItems = items.slice(leftItems.length, leftItems.length + 3);

  const renderLeftCollage = () => {
    if (leftItems.length === 1) {
      return (
        <div className="flex-1 min-h-0 flex flex-col justify-center gap-3 py-1">
          <div className="flex-1 min-h-0 max-h-[300px] px-2">
            <AgedPhotoPrint
              item={leftItems[0]}
              index={0}
              tilt={variant % 2 === 0 ? -1.4 : 1.4}
              onOpenPhoto={onOpenPhoto}
              onToggleFavorite={onToggleFavorite}
              reducedMotion={reducedMotion}
              className="h-full w-full"
            />
          </div>
          <QuoteNote quote={leftQuote} />
        </div>
      );
    }

    // 2 photos on left page — varied organic sizes & positions
    if (variant === 0 || variant === 2) {
      return (
        <div className="flex-1 min-h-0 grid grid-cols-12 grid-rows-12 gap-2.5 py-1">
          <AgedPhotoPrint
            item={leftItems[0]}
            index={0}
            tilt={-1.5}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className="col-span-10 row-span-7 col-start-1 row-start-1"
          />
          <AgedPhotoPrint
            item={leftItems[1]}
            index={1}
            tilt={2.0}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className="col-span-7 row-span-5 col-start-6 row-start-8"
          />
          <div className="col-span-5 row-span-4 col-start-1 row-start-8 flex items-center justify-center">
            <QuoteNote quote={leftQuote} />
          </div>
        </div>
      );
    }

    return (
      <div className="flex-1 min-h-0 grid grid-cols-12 grid-rows-12 gap-2.5 py-1">
        <div className="col-span-12 row-span-2 flex items-center justify-center">
          <QuoteNote quote={leftQuote} />
        </div>
        <AgedPhotoPrint
          item={leftItems[0]}
          index={0}
          tilt={1.6}
          onOpenPhoto={onOpenPhoto}
          onToggleFavorite={onToggleFavorite}
          reducedMotion={reducedMotion}
          className="col-span-7 row-span-9 col-start-1 row-start-3"
        />
        <AgedPhotoPrint
          item={leftItems[1]}
          index={1}
          tilt={-2.1}
          onOpenPhoto={onOpenPhoto}
          onToggleFavorite={onToggleFavorite}
          reducedMotion={reducedMotion}
          className="col-span-5 row-span-6 col-start-8 row-start-5"
        />
      </div>
    );
  };

  const renderRightCollage = () => {
    if (rightItems.length === 0) {
      return (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-4 p-4 text-center">
          <QuoteNote quote={rightQuote} />
          <p className="font-romantic italic text-sm text-[#8a6d4b] dark:text-[#a89074]">
            Tap any print on the left page to view it in full resolution.
          </p>
        </div>
      );
    }

    if (rightItems.length === 1) {
      return (
        <div className="flex-1 min-h-0 flex flex-col justify-center gap-3 py-1">
          <QuoteNote quote={rightQuote} />
          <div className="flex-1 min-h-0 max-h-[300px] px-3">
            <AgedPhotoPrint
              item={rightItems[0]}
              index={2}
              tilt={1.5}
              onOpenPhoto={onOpenPhoto}
              onToggleFavorite={onToggleFavorite}
              reducedMotion={reducedMotion}
              className="h-full w-full"
            />
          </div>
        </div>
      );
    }

    if (rightItems.length === 2) {
      return (
        <div className="flex-1 min-h-0 grid grid-cols-12 grid-rows-12 gap-2.5 py-1">
          <AgedPhotoPrint
            item={rightItems[0]}
            index={2}
            tilt={1.8}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className="col-span-9 row-span-6 col-start-4 row-start-1"
          />
          <div className="col-span-12 row-span-2 row-start-7 flex items-center justify-center">
            <QuoteNote quote={rightQuote} />
          </div>
          <AgedPhotoPrint
            item={rightItems[1]}
            index={3}
            tilt={-1.6}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className="col-span-9 row-span-4 col-start-1 row-start-9"
          />
        </div>
      );
    }

    // 3 photos on right page — asymmetric random-feeling album mosaic that fits 100% inside height
    if (variant === 0 || variant === 3) {
      return (
        <div className="flex-1 min-h-0 grid grid-cols-12 grid-rows-12 gap-2.5 py-1">
          <div className="col-span-12 row-span-2 flex items-center justify-center">
            <QuoteNote quote={rightQuote} />
          </div>
          <AgedPhotoPrint
            item={rightItems[0]}
            index={2}
            tilt={-1.3}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className="col-span-7 row-span-6 col-start-1 row-start-3"
          />
          <AgedPhotoPrint
            item={rightItems[1]}
            index={3}
            tilt={2.2}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className="col-span-5 row-span-5 col-start-8 row-start-4"
          />
          <AgedPhotoPrint
            item={rightItems[2]}
            index={4}
            tilt={-0.9}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className="col-span-8 row-span-4 col-start-3 row-start-9"
          />
        </div>
      );
    }

    return (
      <div className="flex-1 min-h-0 grid grid-cols-12 grid-rows-12 gap-2.5 py-1">
        <AgedPhotoPrint
          item={rightItems[0]}
          index={2}
          tilt={1.5}
          onOpenPhoto={onOpenPhoto}
          onToggleFavorite={onToggleFavorite}
          reducedMotion={reducedMotion}
          className="col-span-6 row-span-6 col-start-1 row-start-1"
        />
        <AgedPhotoPrint
          item={rightItems[1]}
          index={3}
          tilt={-1.8}
          onOpenPhoto={onOpenPhoto}
          onToggleFavorite={onToggleFavorite}
          reducedMotion={reducedMotion}
          className="col-span-6 row-span-5 col-start-7 row-start-2"
        />
        <div className="col-span-6 row-span-5 col-start-1 row-start-8 flex items-center justify-center">
          <QuoteNote quote={rightQuote} />
        </div>
        <AgedPhotoPrint
          item={rightItems[2]}
          index={4}
          tilt={1.2}
          onOpenPhoto={onOpenPhoto}
          onToggleFavorite={onToggleFavorite}
          reducedMotion={reducedMotion}
          className="col-span-6 row-span-6 col-start-7 row-start-7"
        />
      </div>
    );
  };

  return (
    <div className="relative grid h-full w-full grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#c9b38c]/60 dark:divide-[#4a3b2c]/70 bg-gradient-to-br from-[#f6eedb] via-[#efe2c8] to-[#e7d5b3] dark:from-[#241d17] dark:via-[#1e1812] dark:to-[#17120d] text-[#3d2e1e] dark:text-[#eadbc6] overflow-hidden">
      {/* Ornate aged-book inner border */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-2.5 sm:inset-3.5 border border-[#bfa882]/45 dark:border-[#63513d]/45 rounded-lg"
      />

      {/* LEFT PAGE */}
      <div className="relative flex flex-col justify-between p-4 sm:p-6 min-h-0 overflow-hidden">
        <div className="flex items-baseline justify-between gap-2 pb-1.5 border-b border-[#bfa882]/40 dark:border-[#5e4d3a]/50 shrink-0">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#8a6d4b] dark:text-[#b89b78]">
              Chapter · {year}
            </div>
            <h3 className="font-romantic text-2xl sm:text-3xl font-bold tracking-tight leading-none mt-0.5">
              {chapter.label}
            </h3>
          </div>
          <span className="font-romantic italic text-xs sm:text-sm text-[#7a6043] dark:text-[#bca284]">
            {getSeasonLabel(chapter.month)}
          </span>
        </div>

        {renderLeftCollage()}

        <div className="flex items-center justify-between text-[11px] font-romantic italic text-[#7a6043] dark:text-[#a89074] pt-1 shrink-0">
          <span>{chapter.label} · {year}</span>
          <span>— {leftPageNumber} —</span>
        </div>
      </div>

      {/* RIGHT PAGE */}
      <div className="relative flex flex-col justify-between p-4 sm:p-6 min-h-0 overflow-hidden">
        {renderRightCollage()}

        <div className="flex items-center justify-between text-[11px] font-romantic italic text-[#7a6043] dark:text-[#a89074] pt-1 shrink-0">
          <span>Pressed in memory</span>
          <span>— {rightPageNumber} —</span>
        </div>
      </div>
    </div>
  );
}
