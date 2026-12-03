import { useState } from 'react';
import { Filter, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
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

export function SearchFilterBar({
  filters,
  onChange,
  facets,
  folders,
}: {
  filters: SearchFilters;
  onChange: (next: SearchFilters) => void;
  facets?: FacetOptions;
  folders: LinkedFolder[];
}) {
  const [expanded, setExpanded] = useState(false);

  const activeCount = [
    filters.year,
    filters.month,
    filters.startDate,
    filters.endDate,
    filters.location,
    filters.cameraModel,
    filters.format,
    filters.mediaType,
    filters.folderId,
    filters.favoritesOnly ? 'fav' : '',
  ].filter(Boolean).length;

  return (
    <div className="space-y-3 rounded-xl border bg-card/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-1 min-w-[200px]">
          <Input
            value={filters.q}
            onChange={(e) => onChange({ ...filters, q: e.target.value })}
            placeholder="Filter by filename, camera, city, country..."
            className="h-9 max-w-sm"
          />
          <Button
            type="button"
            variant={expanded || activeCount > 0 ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => setExpanded((v) => !v)}
          >
            <SlidersHorizontal className="h-4 w-4" />
            Filters {activeCount > 0 && `(${activeCount})`}
          </Button>
          {activeCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onChange({ ...DEFAULT_FILTERS, sort: filters.sort })}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </Button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              onChange({ ...filters, sort: filters.sort === 'desc' ? 'asc' : 'desc' })
            }
          >
            <Filter className="h-3.5 w-3.5" />
            {filters.sort === 'desc' ? 'Newest First' : 'Oldest First'}
          </Button>
        </div>
      </div>

      {expanded && (
        <div className="grid gap-3 pt-2 border-t sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div className="space-y-1">
            <label className="text-muted-foreground font-medium">Year</label>
            <select
              className="h-9 w-full rounded-lg border bg-background px-2.5 text-sm"
              value={filters.year}
              onChange={(e) => onChange({ ...filters, year: e.target.value })}
            >
              <option value="">All years</option>
              {(facets?.years ?? []).map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-muted-foreground font-medium">Month</label>
            <select
              className="h-9 w-full rounded-lg border bg-background px-2.5 text-sm"
              value={filters.month}
              onChange={(e) => onChange({ ...filters, month: e.target.value })}
            >
              <option value="">All months</option>
              {Array.from({ length: 12 }, (_, idx) => (
                <option key={idx + 1} value={String(idx + 1)}>
                  {new Date(2025, idx, 1).toLocaleString(undefined, { month: 'long' })}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-muted-foreground font-medium">From Date</label>
            <Input
              type="date"
              value={filters.startDate}
              onChange={(e) => onChange({ ...filters, startDate: e.target.value })}
            />
          </div>

          <div className="space-y-1">
            <label className="text-muted-foreground font-medium">To Date</label>
            <Input
              type="date"
              value={filters.endDate}
              onChange={(e) => onChange({ ...filters, endDate: e.target.value })}
            />
          </div>

          <div className="space-y-1">
            <label className="text-muted-foreground font-medium">Location (City / Country)</label>
            <Input
              placeholder="e.g. Bangalore, India"
              value={filters.location}
              onChange={(e) => onChange({ ...filters, location: e.target.value })}
            />
          </div>

          <div className="space-y-1">
            <label className="text-muted-foreground font-medium">Camera Model</label>
            <select
              className="h-9 w-full rounded-lg border bg-background px-2.5 text-sm"
              value={filters.cameraModel}
              onChange={(e) => onChange({ ...filters, cameraModel: e.target.value })}
            >
              <option value="">Any camera</option>
              {(facets?.cameraModels ?? []).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-muted-foreground font-medium">Folder</label>
            <select
              className="h-9 w-full rounded-lg border bg-background px-2.5 text-sm"
              value={filters.folderId}
              onChange={(e) => onChange({ ...filters, folderId: e.target.value })}
            >
              <option value="">All linked folders</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.displayLabel}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-muted-foreground font-medium">Type & Format</label>
            <div className="flex gap-2">
              <select
                className="h-9 flex-1 rounded-lg border bg-background px-2 text-sm"
                value={filters.mediaType}
                onChange={(e) =>
                  onChange({ ...filters, mediaType: e.target.value as '' | 'image' | 'video' })
                }
              >
                <option value="">All</option>
                <option value="image">Photos</option>
                <option value="video">Videos</option>
              </select>
              <select
                className="h-9 flex-1 rounded-lg border bg-background px-2 text-sm"
                value={filters.format}
                onChange={(e) => onChange({ ...filters, format: e.target.value })}
              >
                <option value="">Any ext</option>
                {(facets?.formats ?? []).map((ext) => (
                  <option key={ext} value={ext}>
                    .{ext}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-4 pt-1">
            <Switch
              checked={filters.favoritesOnly}
              onCheckedChange={(checked) => onChange({ ...filters, favoritesOnly: checked })}
            />
            <span className="text-sm">Favorites only</span>
          </div>
        </div>
      )}
    </div>
  );
}
