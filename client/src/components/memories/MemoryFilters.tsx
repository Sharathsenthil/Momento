import { cn } from '@/lib/utils';
import type { MemoryFilter } from './types';

const LABELS: Record<MemoryFilter, string> = {
  all: 'All',
  years: 'Years',
  trips: 'Trips',
  months: 'Months',
};

// Filtering is purely client-side state: no navigation, no refetch. Filters with no underlying
// data are not shown at all.
export function MemoryFilters({
  value,
  available,
  onChange,
}: {
  value: MemoryFilter;
  available: MemoryFilter[];
  onChange: (next: MemoryFilter) => void;
}) {
  if (available.length <= 2) return null; // "All" plus one kind is not worth a filter bar

  return (
    <div
      role="group"
      aria-label="Filter memories"
      className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 thin-scrollbar"
    >
      {available.map((filter) => {
        const active = filter === value;
        return (
          <button
            key={filter}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(filter)}
            className={cn(
              'min-h-11 shrink-0 rounded-full border px-5 text-sm font-medium transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta focus-visible:ring-offset-2 focus-visible:ring-offset-background',
              active
                ? 'border-terracotta bg-terracotta text-terracotta-foreground'
                : 'bg-background text-muted-foreground hover:bg-accent hover:text-foreground',
            )}
          >
            {LABELS[filter]}
          </button>
        );
      })}
    </div>
  );
}
