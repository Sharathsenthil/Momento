import { useState } from 'react';
import { cn } from '@/lib/utils';
import { MemoryCard, type MemoryCardVariant } from './MemoryCard';
import type { MemoryCardData } from './types';

/**
 * Shared editorial section used by Years / Trips / Months. Collections are paginated in the UI
 * (a page of cards at a time) so only a handful of cover thumbnails are ever requested at once.
 */
export function MemoryGridSection({
  title,
  description,
  memories,
  variant,
  gridClassName,
  pageSize,
  onOpen,
  featureFirstOnMobile = false,
}: {
  title: string;
  description: string;
  memories: MemoryCardData[];
  variant: MemoryCardVariant;
  gridClassName: string;
  pageSize: number;
  onOpen: (memory: MemoryCardData) => void;
  featureFirstOnMobile?: boolean;
}) {
  const [visible, setVisible] = useState(pageSize);
  if (memories.length === 0) return null;

  const shown = memories.slice(0, visible);
  const remaining = memories.length - shown.length;

  return (
    <section aria-labelledby={`memories-${title.replace(/\s+/g, '-').toLowerCase()}`} className="space-y-5 sm:space-y-6">
      <div>
        <h2
          id={`memories-${title.replace(/\s+/g, '-').toLowerCase()}`}
          className="text-2xl sm:text-3xl font-semibold tracking-tight"
        >
          {title}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>

      <div className={cn('grid gap-3 sm:gap-5', gridClassName)}>
        {shown.map((memory, idx) => (
          <MemoryCard
            key={memory.id}
            memory={memory}
            variant={variant}
            onOpen={onOpen}
            className={featureFirstOnMobile && idx === 0 ? 'col-span-2 lg:col-span-1' : undefined}
          />
        ))}
      </div>

      {remaining > 0 && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            onClick={() => setVisible((v) => v + pageSize)}
            className="min-h-11 rounded-full border px-6 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
          >
            Show {Math.min(remaining, pageSize)} more
          </button>
        </div>
      )}
    </section>
  );
}
