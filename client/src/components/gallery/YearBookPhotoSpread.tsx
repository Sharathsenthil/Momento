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

interface SlotPlacement {
  className: string;
  tilt: number;
}

interface PageTemplate {
  slots: SlotPlacement[];
  quoteClass: string;
}

// Varied (left, right) split ratios across the 12 months
const SPREAD_SPLIT_RATIOS: [number, number][] = [
  [4, 6],
  [7, 4],
  [5, 8],
  [4, 4],
  [3, 5],
  [6, 4],
  [5, 6],
  [3, 7],
  [4, 5],
  [6, 5],
  [5, 4],
  [4, 7],
];

// Multiple distinct templates per photo count (2..8), mixing big hero, mid-size, and small prints
const PAGE_TEMPLATES: Record<number, PageTemplate[]> = {
  2: [
    {
      slots: [
        { className: 'col-span-10 row-span-7 col-start-1 row-start-1', tilt: -1.5 },
        { className: 'col-span-7 row-span-5 col-start-6 row-start-8', tilt: 2.0 },
      ],
      quoteClass: 'col-span-5 row-span-4 col-start-1 row-start-8',
    },
    {
      slots: [
        { className: 'col-span-7 row-span-9 col-start-1 row-start-3', tilt: 1.6 },
        { className: 'col-span-5 row-span-6 col-start-8 row-start-5', tilt: -2.0 },
      ],
      quoteClass: 'col-span-12 row-span-2 col-start-1 row-start-1',
    },
    {
      slots: [
        { className: 'col-span-9 row-span-6 col-start-3 row-start-1', tilt: 1.3 },
        { className: 'col-span-8 row-span-4 col-start-1 row-start-9', tilt: -1.7 },
      ],
      quoteClass: 'col-span-12 row-span-2 col-start-1 row-start-7',
    },
  ],
  3: [
    {
      // 1 big hero + 2 small
      slots: [
        { className: 'col-span-8 row-span-7 col-start-1 row-start-1', tilt: -1.3 },
        { className: 'col-span-4 row-span-5 col-start-9 row-start-2', tilt: 2.1 },
        { className: 'col-span-7 row-span-5 col-start-5 row-start-8', tilt: -1.1 },
      ],
      quoteClass: 'col-span-4 row-span-4 col-start-1 row-start-8',
    },
    {
      // Wide top + 2 lower prints
      slots: [
        { className: 'col-span-11 row-span-5 col-start-1 row-start-1', tilt: 1.1 },
        { className: 'col-span-6 row-span-5 col-start-1 row-start-8', tilt: -1.7 },
        { className: 'col-span-6 row-span-5 col-start-7 row-start-8', tilt: 1.5 },
      ],
      quoteClass: 'col-span-12 row-span-2 col-start-1 row-start-6',
    },
    {
      // Tall left + 2 stacked right
      slots: [
        { className: 'col-span-6 row-span-10 col-start-1 row-start-1', tilt: -1.4 },
        { className: 'col-span-6 row-span-5 col-start-7 row-start-1', tilt: 1.8 },
        { className: 'col-span-6 row-span-5 col-start-7 row-start-6', tilt: -1.5 },
      ],
      quoteClass: 'col-span-12 row-span-2 col-start-1 row-start-11',
    },
  ],
  4: [
    {
      // 1 big + 1 mid + 2 small
      slots: [
        { className: 'col-span-7 row-span-7 col-start-1 row-start-1', tilt: -1.4 },
        { className: 'col-span-5 row-span-4 col-start-8 row-start-1', tilt: 1.8 },
        { className: 'col-span-5 row-span-4 col-start-8 row-start-5', tilt: -1.6 },
        { className: 'col-span-8 row-span-4 col-start-5 row-start-9', tilt: 1.2 },
      ],
      quoteClass: 'col-span-4 row-span-4 col-start-1 row-start-8',
    },
    {
      // Top quote + asymmetric 4
      slots: [
        { className: 'col-span-5 row-span-5 col-start-1 row-start-3', tilt: 1.5 },
        { className: 'col-span-7 row-span-5 col-start-6 row-start-3', tilt: -1.2 },
        { className: 'col-span-8 row-span-5 col-start-1 row-start-8', tilt: -1.5 },
        { className: 'col-span-4 row-span-5 col-start-9 row-start-8', tilt: 2.0 },
      ],
      quoteClass: 'col-span-12 row-span-2 col-start-1 row-start-1',
    },
    {
      // Center quote sandwich with varied widths
      slots: [
        { className: 'col-span-8 row-span-5 col-start-1 row-start-1', tilt: -1.1 },
        { className: 'col-span-4 row-span-5 col-start-9 row-start-1', tilt: 1.9 },
        { className: 'col-span-4 row-span-5 col-start-1 row-start-8', tilt: 1.6 },
        { className: 'col-span-8 row-span-5 col-start-5 row-start-8', tilt: -1.3 },
      ],
      quoteClass: 'col-span-12 row-span-2 col-start-1 row-start-6',
    },
    {
      // Right-tall feature + 3 staggered left
      slots: [
        { className: 'col-span-6 row-span-5 col-start-1 row-start-1', tilt: -1.6 },
        { className: 'col-span-6 row-span-4 col-start-1 row-start-6', tilt: 1.3 },
        { className: 'col-span-6 row-span-7 col-start-7 row-start-1', tilt: 1.1 },
        { className: 'col-span-7 row-span-4 col-start-6 row-start-9', tilt: -1.4 },
      ],
      quoteClass: 'col-span-5 row-span-3 col-start-1 row-start-10',
    },
  ],
  5: [
    {
      // 1 big + 2 mid + 2 small
      slots: [
        { className: 'col-span-7 row-span-6 col-start-1 row-start-1', tilt: -1.3 },
        { className: 'col-span-5 row-span-4 col-start-8 row-start-1', tilt: 1.7 },
        { className: 'col-span-5 row-span-4 col-start-8 row-start-5', tilt: -1.5 },
        { className: 'col-span-4 row-span-4 col-start-1 row-start-9', tilt: 1.8 },
        { className: 'col-span-4 row-span-4 col-start-5 row-start-9', tilt: -1.2 },
      ],
      quoteClass: 'col-span-4 row-span-4 col-start-9 row-start-9',
    },
    {
      // Top duo + center quote + bottom trio
      slots: [
        { className: 'col-span-6 row-span-4 col-start-1 row-start-1', tilt: -1.2 },
        { className: 'col-span-6 row-span-4 col-start-7 row-start-1', tilt: 1.4 },
        { className: 'col-span-4 row-span-6 col-start-1 row-start-7', tilt: 1.1 },
        { className: 'col-span-4 row-span-6 col-start-5 row-start-7', tilt: -1.3 },
        { className: 'col-span-4 row-span-6 col-start-9 row-start-7', tilt: 1.5 },
      ],
      quoteClass: 'col-span-12 row-span-2 col-start-1 row-start-5',
    },
    {
      // Bottom hero + 4 upper snapshots
      slots: [
        { className: 'col-span-4 row-span-5 col-start-1 row-start-1', tilt: 1.6 },
        { className: 'col-span-4 row-span-5 col-start-5 row-start-1', tilt: -1.4 },
        { className: 'col-span-4 row-span-5 col-start-9 row-start-1', tilt: 1.2 },
        { className: 'col-span-7 row-span-5 col-start-1 row-start-8', tilt: -1.1 },
        { className: 'col-span-5 row-span-5 col-start-8 row-start-8', tilt: 1.7 },
      ],
      quoteClass: 'col-span-12 row-span-2 col-start-1 row-start-6',
    },
  ],
  6: [
    {
      // 1 big + 2 mid + 3 small
      slots: [
        { className: 'col-span-6 row-span-6 col-start-1 row-start-1', tilt: -1.2 },
        { className: 'col-span-6 row-span-3 col-start-7 row-start-1', tilt: 1.5 },
        { className: 'col-span-6 row-span-3 col-start-7 row-start-4', tilt: -1.4 },
        { className: 'col-span-4 row-span-4 col-start-1 row-start-9', tilt: 1.3 },
        { className: 'col-span-4 row-span-4 col-start-5 row-start-9', tilt: -1.1 },
        { className: 'col-span-4 row-span-4 col-start-9 row-start-9', tilt: 1.6 },
      ],
      quoteClass: 'col-span-12 row-span-2 col-start-1 row-start-7',
    },
    {
      // Mixed 3x2 editorial
      slots: [
        { className: 'col-span-4 row-span-5 col-start-1 row-start-1', tilt: 1.4 },
        { className: 'col-span-4 row-span-5 col-start-5 row-start-1', tilt: -1.2 },
        { className: 'col-span-4 row-span-5 col-start-9 row-start-1', tilt: 1.7 },
        { className: 'col-span-5 row-span-5 col-start-1 row-start-8', tilt: -1.5 },
        { className: 'col-span-3 row-span-5 col-start-6 row-start-8', tilt: 1.2 },
        { className: 'col-span-4 row-span-5 col-start-9 row-start-8', tilt: -1.3 },
      ],
      quoteClass: 'col-span-12 row-span-2 col-start-1 row-start-6',
    },
  ],
  7: [
    {
      // 1 big + 2 mid + 4 small
      slots: [
        { className: 'col-span-6 row-span-5 col-start-1 row-start-1', tilt: -1.3 },
        { className: 'col-span-3 row-span-5 col-start-7 row-start-1', tilt: 1.6 },
        { className: 'col-span-3 row-span-5 col-start-10 row-start-1', tilt: -1.4 },
        { className: 'col-span-4 row-span-4 col-start-1 row-start-6', tilt: 1.2 },
        { className: 'col-span-4 row-span-4 col-start-5 row-start-6', tilt: -1.5 },
        { className: 'col-span-4 row-span-4 col-start-9 row-start-6', tilt: 1.3 },
        { className: 'col-span-6 row-span-3 col-start-7 row-start-10', tilt: -1.1 },
      ],
      quoteClass: 'col-span-6 row-span-3 col-start-1 row-start-10',
    },
    {
      slots: [
        { className: 'col-span-4 row-span-4 col-start-1 row-start-1', tilt: 1.3 },
        { className: 'col-span-4 row-span-4 col-start-5 row-start-1', tilt: -1.5 },
        { className: 'col-span-4 row-span-4 col-start-9 row-start-1', tilt: 1.2 },
        { className: 'col-span-6 row-span-5 col-start-1 row-start-5', tilt: -1.1 },
        { className: 'col-span-6 row-span-5 col-start-7 row-start-5', tilt: 1.4 },
        { className: 'col-span-4 row-span-3 col-start-1 row-start-10', tilt: -1.6 },
        { className: 'col-span-4 row-span-3 col-start-9 row-start-10', tilt: 1.5 },
      ],
      quoteClass: 'col-span-4 row-span-3 col-start-5 row-start-10',
    },
  ],
  8: [
    {
      // 8-photo rich scrapbook collage
      slots: [
        { className: 'col-span-4 row-span-4 col-start-1 row-start-1', tilt: -1.2 },
        { className: 'col-span-4 row-span-4 col-start-5 row-start-1', tilt: 1.4 },
        { className: 'col-span-4 row-span-4 col-start-9 row-start-1', tilt: -1.5 },
        { className: 'col-span-6 row-span-4 col-start-1 row-start-5', tilt: 1.1 },
        { className: 'col-span-6 row-span-4 col-start-7 row-start-5', tilt: -1.3 },
        { className: 'col-span-3 row-span-4 col-start-1 row-start-9', tilt: 1.6 },
        { className: 'col-span-3 row-span-4 col-start-4 row-start-9', tilt: -1.2 },
        { className: 'col-span-3 row-span-4 col-start-10 row-start-9', tilt: 1.4 },
      ],
      quoteClass: 'col-span-3 row-span-4 col-start-7 row-start-9',
    },
  ],
};

function seededIndex(seed: number, modulo: number): number {
  const s = ((Math.abs(seed) * 1664525 + 1013904223) >>> 0);
  return s % Math.max(1, modulo);
}

function getSplitRatioForMonth(year: number, month: number): [number, number] {
  const order = Array.from({ length: SPREAD_SPLIT_RATIOS.length }, (_, i) => i);
  let s = Math.abs(year) * 2654435761 + 1013904223;
  for (let i = order.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return SPREAD_SPLIT_RATIOS[order[(Math.max(1, month) - 1) % order.length]];
}

function getPageTemplate(count: number, seed: number): PageTemplate {
  const clamped = Math.min(8, Math.max(2, count));
  const list = PAGE_TEMPLATES[clamped] ?? PAGE_TEMPLATES[4];
  return list[seededIndex(seed, list.length)];
}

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

type FrameStyle = 'taped' | 'corners' | 'wax' | 'stitched';
const FRAME_STYLES: FrameStyle[] = ['taped', 'corners', 'wax', 'stitched'];

function AgedPhotoPrint({
  item,
  index: _index,
  tilt = 0,
  frameStyle = 'taped',
  className,
  onOpenPhoto,
  onToggleFavorite,
  reducedMotion,
}: {
  item: MediaFileItem;
  index: number;
  tilt?: number;
  frameStyle?: FrameStyle;
  className?: string;
  onOpenPhoto: (item: MediaFileItem) => void;
  onToggleFavorite?: (mediaId: string) => void;
  reducedMotion: boolean | null;
}) {
  const frameClasses: Record<FrameStyle, string> = {
    taped:
      'bg-[#fbf6ec] dark:bg-[#2c241c] p-1.5 pb-6 rounded-sm border border-[#d6c4a5] dark:border-[#4a3c2d] shadow-[0_6px_18px_rgba(35,22,10,0.28)]',
    corners:
      'bg-[#f8f1e3] dark:bg-[#272019] p-1.5 pb-6 rounded-none border border-[#cbb794] dark:border-[#504132] shadow-[0_6px_16px_rgba(35,22,10,0.25)]',
    wax:
      'bg-[#faf3e6] dark:bg-[#2b221a] p-1.5 pb-6 rounded-xl border border-[#d9c5a3] dark:border-[#524232] shadow-[0_6px_18px_rgba(35,22,10,0.26)]',
    stitched:
      'bg-[#f5ead4] dark:bg-[#261f18] p-1.5 pb-6 rounded-md border border-dashed border-[#9c815a] dark:border-[#6e5942] shadow-[0_5px_16px_rgba(35,22,10,0.24)]',
  };

  return (
    <motion.div
      initial={false}
      animate={{ rotate: tilt }}
      whileHover={reducedMotion ? undefined : { scale: 1.03, rotate: 0, zIndex: 20 }}
      transition={{ duration: 0.16 }}
      className={cn('group relative min-h-0', frameClasses[frameStyle], className)}
    >
      {frameStyle === 'taped' && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-1.5 left-3 h-2.5 w-7 -rotate-6 bg-[#e6d5b3]/85 dark:bg-[#5c4c38]/85 shadow-sm z-10"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-1.5 right-3 h-2.5 w-7 rotate-6 bg-[#e6d5b3]/85 dark:bg-[#5c4c38]/85 shadow-sm z-10"
          />
        </>
      )}

      {frameStyle === 'corners' && (
        <>
          <span aria-hidden="true" className="pointer-events-none absolute top-1 left-1 h-2.5 w-2.5 border-t-2 border-l-2 border-[#4a3726] dark:border-[#c9b08e] z-10" />
          <span aria-hidden="true" className="pointer-events-none absolute top-1 right-1 h-2.5 w-2.5 border-t-2 border-r-2 border-[#4a3726] dark:border-[#c9b08e] z-10" />
          <span aria-hidden="true" className="pointer-events-none absolute bottom-5 left-1 h-2.5 w-2.5 border-b-2 border-l-2 border-[#4a3726] dark:border-[#c9b08e] z-10" />
          <span aria-hidden="true" className="pointer-events-none absolute bottom-5 right-1 h-2.5 w-2.5 border-b-2 border-r-2 border-[#4a3726] dark:border-[#c9b08e] z-10" />
        </>
      )}

      {frameStyle === 'wax' && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-1 right-3 h-3.5 w-3.5 rounded-full bg-gradient-to-br from-rose-600 to-rose-900 shadow-sm border border-rose-300/40 z-10"
        />
      )}

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onOpenPhoto(item);
        }}
        className={cn(
          'relative block h-full w-full overflow-hidden bg-stone-200 dark:bg-stone-800 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700',
          frameStyle === 'wax' && 'rounded-lg',
        )}
        aria-label={`View photo ${item.fileName}`}
      >
        <ThumbImage
          mediaId={item.id}
          alt={item.fileName}
          priority
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
        />
      </button>

      <div className="absolute inset-x-1.5 bottom-1 flex items-center justify-between gap-1 text-[#5c4833] dark:text-[#d8c7b0]">
        <span className="truncate font-romantic italic text-xs flex items-center gap-1">
          {item.gps?.city && (
            <MapPin className="h-2.5 w-2.5 shrink-0 text-rose-700/75 dark:text-rose-300/80" />
          )}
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
          className="absolute top-2.5 right-2.5 h-6 w-6 bg-black/55 text-white hover:bg-black/75 z-10"
          iconClassName="h-3 w-3"
        />
      )}
    </motion.div>
  );
}

function QuoteNote({ quote, className }: { quote: string; className?: string }) {
  return (
    <div className={cn('relative py-1 px-2 text-center shrink-0 flex flex-col items-center justify-center', className)}>
      <div className="mx-auto mb-1 h-px w-10 bg-[#bfa882]/60 dark:bg-[#6b5842]/60" />
      <p className="font-romantic italic text-xs leading-snug text-[#5a4632] dark:text-[#d9c7b0] line-clamp-3">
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
  side = 'both',
  chapterEyebrow,
  chapterSubtitle,
  onOpenPhoto,
  onToggleFavorite,
  onPrevPage,
  onNextPage,
}: {
  year: number;
  chapter: YearBookChapter;
  leftPageNumber: number;
  rightPageNumber: number;
  side?: 'both' | 'left' | 'right';
  chapterEyebrow?: string;
  chapterSubtitle?: string;
  onOpenPhoto: (item: MediaFileItem) => void;
  onToggleFavorite?: (mediaId: string) => void;
  onPrevPage?: () => void;
  onNextPage?: () => void;
}) {
  const reducedMotion = useReducedMotion();
  const frameFor = (slotIdx: number): FrameStyle =>
    FRAME_STYLES[(Math.abs(year) + chapter.month + slotIdx) % FRAME_STYLES.length];

  const items = chapter.items;
  const [targetLeft, targetRight] = getSplitRatioForMonth(year, chapter.month);
  // Proportionally split available items according to target ratio (keeping 1..8 per side)
  const totalTarget = targetLeft + targetRight;
  const leftCount =
    items.length <= 2
      ? 1
      : Math.min(8, Math.max(2, Math.round((items.length * targetLeft) / totalTarget)));
  const clampedLeft = Math.min(leftCount, Math.max(1, items.length - 1));
  const leftItems = items.slice(0, clampedLeft);
  const rightItems = items.slice(clampedLeft, clampedLeft + 8);

  const leftSeed = year * 131 + chapter.month * 37 + 11;
  const rightSeed = year * 131 + chapter.month * 37 + 997;

  const leftQuote = VINTAGE_QUOTES[(year + chapter.month - 1) % VINTAGE_QUOTES.length];
  const rightQuote = VINTAGE_QUOTES[(year + chapter.month + 4) % VINTAGE_QUOTES.length];

  const renderPageItems = (pageItems: MediaFileItem[], seed: number, quote: string, indexOffset: number) => {
    if (pageItems.length === 0) {
      return (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-4 p-4 text-center">
          <QuoteNote quote={quote} />
        </div>
      );
    }

    if (pageItems.length === 1) {
      return (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-4 py-2">
          <div className="w-full max-w-[380px] aspect-[4/3]">
            <AgedPhotoPrint
              item={pageItems[0]}
              index={indexOffset}
              tilt={indexOffset === 0 ? -1.4 : 1.4}
              frameStyle={frameFor(indexOffset)}
              onOpenPhoto={onOpenPhoto}
              onToggleFavorite={onToggleFavorite}
              reducedMotion={reducedMotion}
              className="h-full w-full"
            />
          </div>
          <QuoteNote quote={quote} />
        </div>
      );
    }

    const template = getPageTemplate(pageItems.length, seed);
    return (
      <div className="flex-1 min-h-0 grid grid-cols-12 grid-rows-12 gap-2 py-1">
        {pageItems.map((item, i) => {
          const slot = template.slots[i] ?? template.slots[0];
          return (
            <AgedPhotoPrint
              key={item.id}
              item={item}
              index={indexOffset + i}
              tilt={slot.tilt}
              frameStyle={frameFor(indexOffset + i)}
              onOpenPhoto={onOpenPhoto}
              onToggleFavorite={onToggleFavorite}
              reducedMotion={reducedMotion}
              className={slot.className}
            />
          );
        })}
        <QuoteNote quote={quote} className={template.quoteClass} />
      </div>
    );
  };

  return (
    <div
      className={cn(
        'relative grid h-full w-full divide-[#c9b38c]/60 dark:divide-[#4a3b2c]/70 bg-gradient-to-br from-[#f6eedb] via-[#efe2c8] to-[#e7d5b3] dark:from-[#241d17] dark:via-[#1e1812] dark:to-[#17120d] text-[#3d2e1e] dark:text-[#eadbc6] overflow-hidden',
        side === 'both' ? 'grid-cols-1 md:grid-cols-2 md:divide-x' : 'grid-cols-1',
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-2.5 sm:inset-3.5 border border-[#bfa882]/45 dark:border-[#63513d]/45 rounded-lg"
      />

      {(side === 'both' || side === 'left') && (
        <div
          onClick={onPrevPage}
          title={onPrevPage ? 'Click left page for previous spread' : undefined}
          className={cn(
            'relative flex flex-col justify-between p-4 sm:p-6 min-h-0 overflow-hidden',
            onPrevPage && 'cursor-pointer',
          )}
        >
          <div className="flex items-baseline justify-between gap-2 pb-1.5 border-b border-[#bfa882]/40 dark:border-[#5e4d3a]/50 shrink-0">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#8a6d4b] dark:text-[#b89b78]">
                {chapterEyebrow ?? `Chapter · ${year}`}
              </div>
              <h3 className="font-romantic text-2xl sm:text-3xl font-bold tracking-tight leading-none mt-0.5">
                {chapter.label}
              </h3>
            </div>
            <span className="font-romantic italic text-xs sm:text-sm text-[#7a6043] dark:text-[#bca284]">
              {chapterSubtitle ?? getSeasonLabel(chapter.month)}
            </span>
          </div>

          {renderPageItems(leftItems, leftSeed, leftQuote, 0)}

          <div className="flex items-center justify-between text-[11px] font-romantic italic text-[#7a6043] dark:text-[#a89074] pt-1 shrink-0">
            <span>{chapter.label}</span>
            <span>— {leftPageNumber} —</span>
          </div>
        </div>
      )}

      {(side === 'both' || side === 'right') && (
        <div
          onClick={onNextPage}
          title={onNextPage ? 'Click right page for next spread' : undefined}
          className={cn(
            'relative flex flex-col justify-between p-4 sm:p-6 min-h-0 overflow-hidden',
            onNextPage && 'cursor-pointer',
          )}
        >
          {renderPageItems(rightItems, rightSeed, rightQuote, leftItems.length)}

          <div className="flex items-center justify-between text-[11px] font-romantic italic text-[#7a6043] dark:text-[#a89074] pt-1 shrink-0">
            <span>Pressed in memory</span>
            <span>— {rightPageNumber} —</span>
          </div>
        </div>
      )}
    </div>
  );
}
