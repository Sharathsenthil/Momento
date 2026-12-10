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

// 12 distinct scrapbook collage templates (left + right page placements)
interface SlotPlacement {
  className: string;
  tilt: number;
}

interface ScrapbookTemplate {
  leftSlots: SlotPlacement[];
  leftQuoteClass: string;
  rightSlots: SlotPlacement[];
  rightQuoteClass: string;
}

const SCRAPBOOK_TEMPLATES: ScrapbookTemplate[] = [
  // 0: Hero top-left + corner snapshot | Asymmetric trio + top quote
  {
    leftSlots: [
      { className: 'col-span-10 row-span-7 col-start-1 row-start-1', tilt: -1.5 },
      { className: 'col-span-7 row-span-5 col-start-6 row-start-8', tilt: 2.1 },
    ],
    leftQuoteClass: 'col-span-5 row-span-4 col-start-1 row-start-8',
    rightSlots: [
      { className: 'col-span-7 row-span-6 col-start-1 row-start-3', tilt: -1.3 },
      { className: 'col-span-5 row-span-5 col-start-8 row-start-4', tilt: 2.2 },
      { className: 'col-span-8 row-span-4 col-start-3 row-start-9', tilt: -0.9 },
    ],
    rightQuoteClass: 'col-span-12 row-span-2 col-start-1 row-start-1',
  },
  // 1: Top quote + tall vertical + small inset | Diagonal trio + bottom-left quote
  {
    leftSlots: [
      { className: 'col-span-7 row-span-9 col-start-1 row-start-3', tilt: 1.6 },
      { className: 'col-span-5 row-span-6 col-start-8 row-start-5', tilt: -2.1 },
    ],
    leftQuoteClass: 'col-span-12 row-span-2 col-start-1 row-start-1',
    rightSlots: [
      { className: 'col-span-6 row-span-6 col-start-1 row-start-1', tilt: 1.5 },
      { className: 'col-span-6 row-span-5 col-start-7 row-start-2', tilt: -1.8 },
      { className: 'col-span-6 row-span-6 col-start-7 row-start-7', tilt: 1.2 },
    ],
    rightQuoteClass: 'col-span-6 row-span-5 col-start-1 row-start-8',
  },
  // 2: Right-aligned hero + bottom-left mini | Wide panoramic + twin prints
  {
    leftSlots: [
      { className: 'col-span-10 row-span-7 col-start-3 row-start-1', tilt: 1.4 },
      { className: 'col-span-6 row-span-5 col-start-1 row-start-8', tilt: -1.9 },
    ],
    leftQuoteClass: 'col-span-6 row-span-4 col-start-7 row-start-8',
    rightSlots: [
      { className: 'col-span-11 row-span-5 col-start-1 row-start-1', tilt: -0.8 },
      { className: 'col-span-6 row-span-5 col-start-1 row-start-8', tilt: 1.9 },
      { className: 'col-span-6 row-span-5 col-start-7 row-start-8', tilt: -1.5 },
    ],
    rightQuoteClass: 'col-span-12 row-span-2 col-start-1 row-start-6',
  },
  // 3: Bottom-heavy feature + top-right polaroid | Tall right + stacked left
  {
    leftSlots: [
      { className: 'col-span-6 row-span-5 col-start-7 row-start-1', tilt: 2.0 },
      { className: 'col-span-10 row-span-7 col-start-1 row-start-6', tilt: -1.2 },
    ],
    leftQuoteClass: 'col-span-6 row-span-5 col-start-1 row-start-1',
    rightSlots: [
      { className: 'col-span-6 row-span-5 col-start-1 row-start-1', tilt: -1.6 },
      { className: 'col-span-6 row-span-5 col-start-1 row-start-6', tilt: 1.4 },
      { className: 'col-span-6 row-span-9 col-start-7 row-start-2', tilt: -1.1 },
    ],
    rightQuoteClass: 'col-span-12 row-span-2 col-start-1 row-start-11',
  },
  // 4: Centered dual-stagger | Staircase trio
  {
    leftSlots: [
      { className: 'col-span-8 row-span-5 col-start-1 row-start-1', tilt: -1.7 },
      { className: 'col-span-8 row-span-5 col-start-5 row-start-6', tilt: 1.8 },
    ],
    leftQuoteClass: 'col-span-12 row-span-2 col-start-1 row-start-11',
    rightSlots: [
      { className: 'col-span-6 row-span-4 col-start-1 row-start-1', tilt: 1.3 },
      { className: 'col-span-7 row-span-5 col-start-6 row-start-4', tilt: -1.7 },
      { className: 'col-span-7 row-span-4 col-start-1 row-start-9', tilt: 1.1 },
    ],
    rightQuoteClass: 'col-span-5 row-span-4 col-start-8 row-start-9',
  },
  // 5: Split vertical + center quote | Top-right feature + bottom-left pair
  {
    leftSlots: [
      { className: 'col-span-6 row-span-9 col-start-1 row-start-1', tilt: -1.3 },
      { className: 'col-span-6 row-span-9 col-start-7 row-start-2', tilt: 1.5 },
    ],
    leftQuoteClass: 'col-span-12 row-span-2 col-start-1 row-start-11',
    rightSlots: [
      { className: 'col-span-9 row-span-6 col-start-4 row-start-1', tilt: 1.6 },
      { className: 'col-span-6 row-span-5 col-start-1 row-start-8', tilt: -1.9 },
      { className: 'col-span-6 row-span-5 col-start-7 row-start-8', tilt: 1.2 },
    ],
    rightQuoteClass: 'col-span-3 row-span-5 col-start-1 row-start-2',
  },
  // 6: Floating corner mini + wide bottom | 2-up top + wide bottom
  {
    leftSlots: [
      { className: 'col-span-5 row-span-5 col-start-1 row-start-1', tilt: -2.2 },
      { className: 'col-span-11 row-span-6 col-start-2 row-start-7', tilt: 1.1 },
    ],
    leftQuoteClass: 'col-span-7 row-span-5 col-start-6 row-start-1',
    rightSlots: [
      { className: 'col-span-6 row-span-5 col-start-1 row-start-1', tilt: -1.4 },
      { className: 'col-span-6 row-span-5 col-start-7 row-start-1', tilt: 1.7 },
      { className: 'col-span-10 row-span-5 col-start-2 row-start-8', tilt: -0.8 },
    ],
    rightQuoteClass: 'col-span-12 row-span-2 col-start-1 row-start-6',
  },
  // 7: Mid-quote sandwich | Tall left + two right
  {
    leftSlots: [
      { className: 'col-span-11 row-span-5 col-start-1 row-start-1', tilt: 1.2 },
      { className: 'col-span-11 row-span-5 col-start-2 row-start-8', tilt: -1.3 },
    ],
    leftQuoteClass: 'col-span-12 row-span-2 col-start-1 row-start-6',
    rightSlots: [
      { className: 'col-span-6 row-span-10 col-start-1 row-start-1', tilt: -1.2 },
      { className: 'col-span-6 row-span-5 col-start-7 row-start-1', tilt: 1.8 },
      { className: 'col-span-6 row-span-5 col-start-7 row-start-6', tilt: -1.5 },
    ],
    rightQuoteClass: 'col-span-12 row-span-2 col-start-1 row-start-11',
  },
  // 8: Left-heavy vertical + top-right | Pinwheel quartet-feel
  {
    leftSlots: [
      { className: 'col-span-7 row-span-10 col-start-1 row-start-3', tilt: -1.4 },
      { className: 'col-span-5 row-span-6 col-start-8 row-start-1', tilt: 2.0 },
    ],
    leftQuoteClass: 'col-span-5 row-span-5 col-start-8 row-start-8',
    rightSlots: [
      { className: 'col-span-7 row-span-5 col-start-1 row-start-1', tilt: 1.4 },
      { className: 'col-span-5 row-span-6 col-start-8 row-start-1', tilt: -1.9 },
      { className: 'col-span-8 row-span-5 col-start-2 row-start-8', tilt: 0.9 },
    ],
    rightQuoteClass: 'col-span-12 row-span-2 col-start-1 row-start-6',
  },
  // 9: Editorial offset | Cornerstone + twin cascade
  {
    leftSlots: [
      { className: 'col-span-9 row-span-6 col-start-2 row-start-1', tilt: 1.3 },
      { className: 'col-span-8 row-span-4 col-start-4 row-start-9', tilt: -1.7 },
    ],
    leftQuoteClass: 'col-span-12 row-span-2 col-start-1 row-start-7',
    rightSlots: [
      { className: 'col-span-8 row-span-6 col-start-5 row-start-1', tilt: -1.3 },
      { className: 'col-span-6 row-span-5 col-start-1 row-start-7', tilt: 1.8 },
      { className: 'col-span-6 row-span-5 col-start-7 row-start-8', tilt: -1.2 },
    ],
    rightQuoteClass: 'col-span-4 row-span-5 col-start-1 row-start-1',
  },
  // 10: Diagonal twin | Top-wide + bottom-right inset
  {
    leftSlots: [
      { className: 'col-span-7 row-span-6 col-start-1 row-start-1', tilt: -1.8 },
      { className: 'col-span-7 row-span-6 col-start-6 row-start-7', tilt: 1.6 },
    ],
    leftQuoteClass: 'col-span-5 row-span-5 col-start-1 row-start-8',
    rightSlots: [
      { className: 'col-span-10 row-span-5 col-start-2 row-start-3', tilt: 1.0 },
      { className: 'col-span-6 row-span-5 col-start-1 row-start-8', tilt: -1.7 },
      { className: 'col-span-6 row-span-5 col-start-7 row-start-8', tilt: 1.9 },
    ],
    rightQuoteClass: 'col-span-12 row-span-2 col-start-1 row-start-1',
  },
  // 11: December Finale — Balanced gallery
  {
    leftSlots: [
      { className: 'col-span-10 row-span-6 col-start-2 row-start-3', tilt: -1.1 },
      { className: 'col-span-7 row-span-4 col-start-1 row-start-9', tilt: 1.8 },
    ],
    leftQuoteClass: 'col-span-12 row-span-2 col-start-1 row-start-1',
    rightSlots: [
      { className: 'col-span-6 row-span-5 col-start-1 row-start-1', tilt: 1.5 },
      { className: 'col-span-6 row-span-6 col-start-7 row-start-1', tilt: -1.4 },
      { className: 'col-span-9 row-span-5 col-start-2 row-start-8', tilt: 1.1 },
    ],
    rightQuoteClass: 'col-span-12 row-span-2 col-start-1 row-start-6',
  },
];

// Deterministic per-year seeded permutation of 0..11 so each year gets a unique random layout order
function getTemplateForMonth(seed: number, month: number): ScrapbookTemplate {
  const order = Array.from({ length: 12 }, (_, i) => i);
  let s = Math.abs(seed) * 2654435761 + 1013904223;
  for (let i = order.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  const idx = order[(Math.max(1, month) - 1) % 12];
  return SCRAPBOOK_TEMPLATES[idx];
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
      'bg-[#f8f1e3] dark:bg-[#272019] p-2 pb-6 rounded-none border border-[#cbb794] dark:border-[#504132] shadow-[0_6px_16px_rgba(35,22,10,0.25)]',
    wax:
      'bg-[#faf3e6] dark:bg-[#2b221a] p-1.5 pb-6 rounded-xl border border-[#d9c5a3] dark:border-[#524232] shadow-[0_6px_18px_rgba(35,22,10,0.26)]',
    stitched:
      'bg-[#f5ead4] dark:bg-[#261f18] p-2 pb-6 rounded-md border border-dashed border-[#9c815a] dark:border-[#6e5942] shadow-[0_5px_16px_rgba(35,22,10,0.24)]',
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
  const template = getTemplateForMonth(year, chapter.month);
  const leftQuote = VINTAGE_QUOTES[(year + chapter.month - 1) % VINTAGE_QUOTES.length];
  const rightQuote = VINTAGE_QUOTES[(year + chapter.month + 4) % VINTAGE_QUOTES.length];

  // Vary split across 3..9 photos (up to 4 on Left, up to 5 on Right)
  const leftCount = Math.min(4, Math.max(1, Math.floor(items.length / 2)));
  const leftItems = items.slice(0, leftCount);
  const rightItems = items.slice(leftCount, leftCount + 5);

  const renderLeftCollage = () => {
    if (leftItems.length === 1) {
      return (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-4 py-2">
          <div className="w-full max-w-[380px] aspect-[4/3]">
            <AgedPhotoPrint
              item={leftItems[0]}
              index={0}
              tilt={template.leftSlots[0].tilt}
              frameStyle={frameFor(0)}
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

    if (leftItems.length === 3) {
      const alt = (year + chapter.month) % 2 === 0;
      return (
        <div className="flex-1 min-h-0 grid grid-cols-12 grid-rows-12 gap-2.5 py-1">
          <AgedPhotoPrint
            item={leftItems[0]}
            index={0}
            tilt={alt ? -1.4 : 1.5}
            frameStyle={frameFor(0)}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className={alt ? 'col-span-7 row-span-6 col-start-1 row-start-1' : 'col-span-11 row-span-5 col-start-1 row-start-1'}
          />
          <AgedPhotoPrint
            item={leftItems[1]}
            index={1}
            tilt={alt ? 1.8 : -1.6}
            frameStyle={frameFor(1)}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className={alt ? 'col-span-5 row-span-5 col-start-8 row-start-1' : 'col-span-6 row-span-5 col-start-1 row-start-8'}
          />
          <AgedPhotoPrint
            item={leftItems[2]}
            index={2}
            tilt={alt ? 1.1 : 1.3}
            frameStyle={frameFor(2)}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className={alt ? 'col-span-8 row-span-5 col-start-5 row-start-8' : 'col-span-6 row-span-5 col-start-7 row-start-8'}
          />
          <QuoteNote
            quote={leftQuote}
            className={alt ? 'col-span-4 row-span-5 col-start-1 row-start-8' : 'col-span-12 row-span-2 col-start-1 row-start-6'}
          />
        </div>
      );
    }

    if (leftItems.length >= 4) {
      const alt = (year + chapter.month) % 2 === 0;
      return (
        <div className="flex-1 min-h-0 grid grid-cols-12 grid-rows-12 gap-2.5 py-1">
          <AgedPhotoPrint
            item={leftItems[0]}
            index={0}
            tilt={-1.3}
            frameStyle={frameFor(0)}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className={alt ? 'col-span-7 row-span-5 col-start-1 row-start-1' : 'col-span-5 row-span-5 col-start-1 row-start-1'}
          />
          <AgedPhotoPrint
            item={leftItems[1]}
            index={1}
            tilt={1.6}
            frameStyle={frameFor(1)}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className={alt ? 'col-span-5 row-span-5 col-start-8 row-start-1' : 'col-span-7 row-span-5 col-start-6 row-start-1'}
          />
          <QuoteNote quote={leftQuote} className="col-span-12 row-span-2 col-start-1 row-start-6" />
          <AgedPhotoPrint
            item={leftItems[2]}
            index={2}
            tilt={1.4}
            frameStyle={frameFor(2)}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className={alt ? 'col-span-5 row-span-5 col-start-1 row-start-8' : 'col-span-7 row-span-5 col-start-1 row-start-8'}
          />
          <AgedPhotoPrint
            item={leftItems[3]}
            index={3}
            tilt={-1.5}
            frameStyle={frameFor(3)}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className={alt ? 'col-span-7 row-span-5 col-start-6 row-start-8' : 'col-span-5 row-span-5 col-start-8 row-start-8'}
          />
        </div>
      );
    }

    return (
      <div className="flex-1 min-h-0 grid grid-cols-12 grid-rows-12 gap-2.5 py-1">
        {leftItems.map((item, i) => {
          const slot = template.leftSlots[i] ?? template.leftSlots[0];
          return (
            <AgedPhotoPrint
              key={item.id}
              item={item}
              index={i}
              tilt={slot.tilt}
              frameStyle={frameFor(i)}
              onOpenPhoto={onOpenPhoto}
              onToggleFavorite={onToggleFavorite}
              reducedMotion={reducedMotion}
              className={slot.className}
            />
          );
        })}
        <QuoteNote quote={leftQuote} className={template.leftQuoteClass} />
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
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-4 py-2">
          <QuoteNote quote={rightQuote} />
          <div className="w-full max-w-[380px] aspect-[4/3]">
            <AgedPhotoPrint
              item={rightItems[0]}
              index={2}
              tilt={template.rightSlots[0].tilt}
              frameStyle={frameFor(2)}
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
            tilt={1.6}
            frameStyle={frameFor(2)}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className="col-span-9 row-span-5 col-start-4 row-start-1"
          />
          <QuoteNote quote={rightQuote} className="col-span-12 row-span-2 row-start-6" />
          <AgedPhotoPrint
            item={rightItems[1]}
            index={3}
            tilt={-1.5}
            frameStyle={frameFor(3)}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className="col-span-9 row-span-5 col-start-1 row-start-8"
          />
        </div>
      );
    }

    if (rightItems.length === 4) {
      const alt = (year + chapter.month) % 2 === 0;
      return (
        <div className="flex-1 min-h-0 grid grid-cols-12 grid-rows-12 gap-2.5 py-1">
          <QuoteNote quote={rightQuote} className="col-span-12 row-span-2 col-start-1 row-start-1" />
          <AgedPhotoPrint
            item={rightItems[0]}
            index={2}
            tilt={-1.4}
            frameStyle={frameFor(2)}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className={alt ? 'col-span-7 row-span-5 col-start-1 row-start-3' : 'col-span-5 row-span-5 col-start-1 row-start-3'}
          />
          <AgedPhotoPrint
            item={rightItems[1]}
            index={3}
            tilt={1.7}
            frameStyle={frameFor(3)}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className={alt ? 'col-span-5 row-span-5 col-start-8 row-start-3' : 'col-span-7 row-span-5 col-start-6 row-start-3'}
          />
          <AgedPhotoPrint
            item={rightItems[2]}
            index={4}
            tilt={1.3}
            frameStyle={frameFor(4)}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className={alt ? 'col-span-5 row-span-5 col-start-1 row-start-8' : 'col-span-7 row-span-5 col-start-1 row-start-8'}
          />
          <AgedPhotoPrint
            item={rightItems[3]}
            index={5}
            tilt={-1.5}
            frameStyle={frameFor(5)}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className={alt ? 'col-span-7 row-span-5 col-start-6 row-start-8' : 'col-span-5 row-span-5 col-start-8 row-start-8'}
          />
        </div>
      );
    }

    if (rightItems.length >= 5) {
      return (
        <div className="flex-1 min-h-0 grid grid-cols-12 grid-rows-12 gap-2 py-1">
          <AgedPhotoPrint
            item={rightItems[0]}
            index={2}
            tilt={-1.2}
            frameStyle={frameFor(2)}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className="col-span-6 row-span-4 col-start-1 row-start-1"
          />
          <AgedPhotoPrint
            item={rightItems[1]}
            index={3}
            tilt={1.4}
            frameStyle={frameFor(3)}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className="col-span-6 row-span-4 col-start-7 row-start-1"
          />
          <QuoteNote quote={rightQuote} className="col-span-12 row-span-2 col-start-1 row-start-5" />
          <AgedPhotoPrint
            item={rightItems[2]}
            index={4}
            tilt={1.1}
            frameStyle={frameFor(4)}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className="col-span-4 row-span-6 col-start-1 row-start-7"
          />
          <AgedPhotoPrint
            item={rightItems[3]}
            index={5}
            tilt={-1.3}
            frameStyle={frameFor(5)}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className="col-span-4 row-span-6 col-start-5 row-start-7"
          />
          <AgedPhotoPrint
            item={rightItems[4]}
            index={6}
            tilt={1.5}
            frameStyle={frameFor(6)}
            onOpenPhoto={onOpenPhoto}
            onToggleFavorite={onToggleFavorite}
            reducedMotion={reducedMotion}
            className="col-span-4 row-span-6 col-start-9 row-start-7"
          />
        </div>
      );
    }

    return (
      <div className="flex-1 min-h-0 grid grid-cols-12 grid-rows-12 gap-2.5 py-1">
        {rightItems.map((item, i) => {
          const slot = template.rightSlots[i] ?? template.rightSlots[0];
          return (
            <AgedPhotoPrint
              key={item.id}
              item={item}
              index={i + 2}
              tilt={slot.tilt}
              frameStyle={frameFor(i + 2)}
              onOpenPhoto={onOpenPhoto}
              onToggleFavorite={onToggleFavorite}
              reducedMotion={reducedMotion}
              className={slot.className}
            />
          );
        })}
        <QuoteNote quote={rightQuote} className={template.rightQuoteClass} />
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

      {/* LEFT PAGE (Click background to turn to previous page) */}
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

        {renderLeftCollage()}

        <div className="flex items-center justify-between text-[11px] font-romantic italic text-[#7a6043] dark:text-[#a89074] pt-1 shrink-0">
          <span>{chapter.label}</span>
          <span>— {leftPageNumber} —</span>
        </div>
      </div>
      )}

      {/* RIGHT PAGE (Click background to turn to next page) */}
      {(side === 'both' || side === 'right') && (
      <div
        onClick={onNextPage}
        title={onNextPage ? 'Click right page for next spread' : undefined}
        className={cn(
          'relative flex flex-col justify-between p-4 sm:p-6 min-h-0 overflow-hidden',
          onNextPage && 'cursor-pointer',
        )}
      >
        {renderRightCollage()}

        <div className="flex items-center justify-between text-[11px] font-romantic italic text-[#7a6043] dark:text-[#a89074] pt-1 shrink-0">
          <span>Pressed in memory</span>
          <span>— {rightPageNumber} —</span>
        </div>
      </div>
      )}
    </div>
  );
}
