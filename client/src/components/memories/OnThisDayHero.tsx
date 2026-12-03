import { Play } from 'lucide-react';
import { ThumbImage } from '@/components/media/ThumbImage';
import type { MediaFileItem } from '@/types';
import { MONTH_NAMES, type OnThisDayGroup } from './types';

function formatYearsAgo(n: number): string {
  return n === 1 ? '1 year ago' : `${n} years ago`;
}

export function OnThisDayHero({
  group,
  month,
  day,
  isExactDay,
  onOpenPhotos,
  onPlay,
}: {
  group: OnThisDayGroup;
  month: number;
  day: number;
  isExactDay: boolean;
  onOpenPhotos: (items: MediaFileItem[], index: number) => void;
  onPlay: (group: OnThisDayGroup) => void;
}) {
  const cover = group.items[0];
  if (!cover) return null;

  // Only real metadata: the place is shown only if a photo actually carries a GPS city.
  const place = group.items.find((i) => i.gps?.city)?.gps?.city;
  const date = new Date(cover.captureDate).toLocaleDateString(undefined, {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
  const extras = group.items.slice(1, 4);

  return (
    <article className="grid overflow-hidden rounded-3xl border bg-card lg:grid-cols-5">
      {/* 60% image */}
      <button
        type="button"
        onClick={() => onOpenPhotos(group.items, 0)}
        aria-label={`Open photo from ${date}`}
        className="group relative block aspect-[4/3] w-full overflow-hidden bg-muted lg:col-span-3 lg:aspect-auto lg:min-h-[440px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-terracotta"
      >
        {/* The single prioritized image on the page */}
        <ThumbImage
          mediaId={cover.id}
          alt={cover.fileName}
          priority
          className="absolute inset-0 h-full w-full object-cover md:transition-transform md:duration-700 md:group-hover:scale-[1.03]"
        />
      </button>

      {/* 40% content */}
      <div className="flex flex-col justify-center gap-5 p-6 sm:p-8 lg:col-span-2 lg:p-10">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-terracotta">
            {isExactDay ? 'On this day' : 'Around this day'} · {MONTH_NAMES[month - 1]} {day}
          </p>
          <h2 className="text-3xl sm:text-4xl font-semibold tracking-tight">
            {formatYearsAgo(group.yearsAgo)}
          </h2>
          <p className="text-sm text-muted-foreground">
            {date}
            {place ? ` · ${place}` : ''}
            {` · ${group.count} ${group.count === 1 ? 'photo' : 'photos'}`}
          </p>
        </div>

        {extras.length > 0 && (
          <div className="flex gap-2">
            {extras.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onOpenPhotos(group.items, idx + 1)}
                aria-label={`Open ${item.fileName}`}
                className="relative aspect-square w-16 overflow-hidden rounded-xl bg-muted sm:w-20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
              >
                <ThumbImage mediaId={item.id} alt="" className="absolute inset-0 h-full w-full object-cover" />
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => onPlay(group)}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-terracotta px-6 text-sm font-semibold text-terracotta-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <Play className="h-4 w-4 fill-current" aria-hidden="true" />
            Play story
          </button>
          <button
            type="button"
            onClick={() => onOpenPhotos(group.items, 0)}
            className="inline-flex min-h-11 items-center rounded-full border px-6 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
          >
            View photos
          </button>
        </div>
      </div>
    </article>
  );
}
