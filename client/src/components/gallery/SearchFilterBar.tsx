import { useState } from 'react';
import { Calendar, Heart, MapPin, Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { LinkedFolder } from '@/types';

export interface SearchFilters {
  q: string;
  year: string;
  month: string;
  startDate: string;
  endDate: string;
  location: string;
  cameraModel: string;
  format: string;
  mediaType: '' | 'image' | 'video';
  folderId: string;
  favoritesOnly: boolean;
  sort: 'desc' | 'asc';
}

export const DEFAULT_FILTERS: SearchFilters = {
  q: '',
  year: '',
  month: '',
  startDate: '',
  endDate: '',
  location: '',
  cameraModel: '',
  format: '',
  mediaType: '',
  folderId: '',
  favoritesOnly: false,
  sort: 'desc',
};

export interface FacetOptions {
  years: number[];
  countries: string[];
  cities: string[];
  cameraModels: string[];
  formats: string[];
}

export function countActiveAdvancedFilters(filters: SearchFilters): number {
  return [
    filters.q.trim(),
    filters.year,
    filters.month,
    filters.startDate,
    filters.endDate,
    filters.location.trim(),
    filters.cameraModel,
    filters.format,
    filters.mediaType,
    filters.folderId,
    filters.favoritesOnly ? 'fav' : '',
  ].filter(Boolean).length;
}

const pillSelectClass =
  'h-8 rounded-full border bg-background/80 px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40';

export function SearchFilterBar({
  filters,
  onChange,
  facets,
  folders,
  expanded,
}: {
  filters: SearchFilters;
  onChange: (next: SearchFilters) => void;
  facets?: FacetOptions;
  folders: LinkedFolder[];
  expanded: boolean;
}) {
  const [showExtra, setShowExtra] = useState(false);

  if (!expanded) {
    return null;
  }

  const hasExtraActive = Boolean(filters.startDate || filters.endDate || filters.location.trim());

  return (
    <div className="rounded-2xl border bg-card/60 backdrop-blur-sm p-2.5 space-y-2">
      {/* Compact single-flow pill toolbar */}
      <div className="flex flex-wrap items-center gap-1.5">
        {/* Compact search input */}
        <div className="relative flex-1 min-w-[170px] max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            value={filters.q}
            onChange={(e) => onChange({ ...filters, q: e.target.value })}
            placeholder="Search name, city, camera..."
            className="h-8 rounded-full pl-8 pr-7 text-xs bg-background/80"
          />
          {filters.q && (
            <button
              type="button"
              onClick={() => onChange({ ...filters, q: '' })}
              aria-label="Clear keyword"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Media Type segmented pill */}
        <div className="inline-flex h-8 items-center rounded-full border bg-background/80 p-0.5 text-xs">
          {(
            [
              { value: '', label: 'All' },
              { value: 'image', label: 'Photos' },
              { value: 'video', label: 'Videos' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.label}
              type="button"
              onClick={() => onChange({ ...filters, mediaType: opt.value })}
              className={cn(
                'h-7 rounded-full px-2.5 font-medium transition-colors',
                filters.mediaType === opt.value
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* Favorites toggle pill */}
        <button
          type="button"
          onClick={() => onChange({ ...filters, favoritesOnly: !filters.favoritesOnly })}
          className={cn(
            'inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition-colors',
            filters.favoritesOnly
              ? 'border-rose-500/40 bg-rose-500/15 text-rose-600 dark:text-rose-400'
              : 'bg-background/80 text-muted-foreground hover:text-foreground',
          )}
        >
          <Heart
            className={cn('h-3.5 w-3.5', filters.favoritesOnly && 'fill-current')}
          />
          <span>Favorites</span>
        </button>

        {/* Compact facet pill dropdowns */}
        {(facets?.years ?? []).length > 0 && (
          <select
            aria-label="Filter by year"
            className={pillSelectClass}
            value={filters.year}
            onChange={(e) => onChange({ ...filters, year: e.target.value })}
          >
            <option value="">Year</option>
            {facets!.years.map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>
        )}

        <select
          aria-label="Filter by month"
          className={pillSelectClass}
          value={filters.month}
          onChange={(e) => onChange({ ...filters, month: e.target.value })}
        >
          <option value="">Month</option>
          {Array.from({ length: 12 }, (_, idx) => (
            <option key={idx + 1} value={String(idx + 1)}>
              {new Date(2025, idx, 1).toLocaleString(undefined, { month: 'short' })}
            </option>
          ))}
        </select>

        {folders.length > 0 && (
          <select
            aria-label="Filter by folder"
            className={cn(pillSelectClass, 'max-w-[140px]')}
            value={filters.folderId}
            onChange={(e) => onChange({ ...filters, folderId: e.target.value })}
          >
            <option value="">Folder</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.displayLabel}
              </option>
            ))}
          </select>
        )}

        {(facets?.cameraModels ?? []).length > 0 && (
          <select
            aria-label="Filter by camera"
            className={cn(pillSelectClass, 'max-w-[140px]')}
            value={filters.cameraModel}
            onChange={(e) => onChange({ ...filters, cameraModel: e.target.value })}
          >
            <option value="">Camera</option>
            {facets!.cameraModels.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        )}

        {(facets?.formats ?? []).length > 1 && (
          <select
            aria-label="Filter by file format"
            className={pillSelectClass}
            value={filters.format}
            onChange={(e) => onChange({ ...filters, format: e.target.value })}
          >
            <option value="">Format</option>
            {facets!.formats.map((ext) => (
              <option key={ext} value={ext}>
                .{ext}
              </option>
            ))}
          </select>
        )}

        <button
          type="button"
          onClick={() => setShowExtra((v) => !v)}
          className={cn(
            'inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition-colors',
            showExtra || hasExtraActive
              ? 'bg-secondary text-secondary-foreground'
              : 'bg-background/80 text-muted-foreground hover:text-foreground',
          )}
        >
          <Calendar className="h-3.5 w-3.5" />
          <span>Dates &amp; Place</span>
        </button>
      </div>

      {/* Optional compact secondary row for Dates & Place */}
      {(showExtra || hasExtraActive) && (
        <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-border/60 text-xs">
          <div className="relative flex-1 min-w-[160px] max-w-[220px]">
            <MapPin className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="City or country..."
              value={filters.location}
              onChange={(e) => onChange({ ...filters, location: e.target.value })}
              className="h-8 rounded-full pl-8 text-xs bg-background/80"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground">From</span>
            <Input
              type="date"
              value={filters.startDate}
              onChange={(e) => onChange({ ...filters, startDate: e.target.value })}
              className="h-8 w-auto rounded-full text-xs bg-background/80"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground">To</span>
            <Input
              type="date"
              value={filters.endDate}
              onChange={(e) => onChange({ ...filters, endDate: e.target.value })}
              className="h-8 w-auto rounded-full text-xs bg-background/80"
            />
          </div>
        </div>
      )}
    </div>
  );
}
