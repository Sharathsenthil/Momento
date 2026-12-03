import { useState } from 'react';
import { cn } from '@/lib/utils';
import type { MediaFileItem } from '@/types';
import { OnThisDayHero } from './OnThisDayHero';
import type { MemoriesResponse, OnThisDayGroup } from './types';

export function OnThisDaySection({
  data,
  onOpenPhotos,
  onPlay,
}: {
  data: MemoriesResponse['onThisDay'];
  onOpenPhotos: (items: MediaFileItem[], index: number) => void;
  onPlay: (group: OnThisDayGroup) => void;
}) {
  const [selected, setSelected] = useState(0);
  // Hidden entirely when no earlier year has photos for this day
  if (data.groups.length === 0) return null;

  const group = data.groups[Math.min(selected, data.groups.length - 1)];

  return (
    <section aria-label="On this day" className="space-y-4">
      {data.groups.length > 1 && (
        <div
          role="group"
          aria-label="Choose a year"
          className="-mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0 thin-scrollbar"
        >
          {data.groups.map((g, idx) => (
            <button
              key={g.year}
              type="button"
              aria-pressed={idx === selected}
              onClick={() => setSelected(idx)}
              className={cn(
                'min-h-11 shrink-0 rounded-full px-4 text-sm tabular-nums transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta',
                idx === selected
                  ? 'font-semibold text-foreground underline decoration-terracotta decoration-2 underline-offset-8'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {g.year}
            </button>
          ))}
        </div>
      )}
      <OnThisDayHero
        key={group.year}
        group={group}
        month={data.month}
        day={data.day}
        isExactDay={data.isExactDay}
        onOpenPhotos={onOpenPhotos}
        onPlay={onPlay}
      />
    </section>
  );
}
