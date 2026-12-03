import { useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import { Loader2, MapPin } from 'lucide-react';
import { MediaViewerModal } from '@/components/viewer/MediaViewerModal';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useSpace } from '@/context/SpaceContext';
import { apiFetch } from '@/lib/api';
import type { MediaFileItem } from '@/types';

interface LocationGroup {
  label: string;
  country?: string;
  city?: string;
  count: number;
  lat: number;
  lng: number;
}

interface LocationsResponse {
  items: MediaFileItem[];
  locationGroups: LocationGroup[];
}

export function LocationsPage() {
  const queryClient = useQueryClient();
  const { activeSpaceId } = useSpace();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const clusterLayerRef = useRef<L.MarkerClusterGroup | null>(null);

  const [year, setYear] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedLabel, setSelectedLabel] = useState<string | null>(null);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  const locationsQuery = useQuery({
    queryKey: ['media-locations', activeSpaceId, year, startDate, endDate],
    placeholderData: keepPreviousData,
    queryFn: () => {
      const qs = new URLSearchParams();
      if (activeSpaceId) qs.set('spaceId', activeSpaceId);
      if (year) qs.set('year', year);
      if (startDate) qs.set('startDate', startDate);
      if (endDate) qs.set('endDate', endDate);
      return apiFetch<LocationsResponse>(`/api/media/locations?${qs.toString()}`);
    },
  });

  useEffect(() => {
    setSelectedLabel(null);
  }, [activeSpaceId]);

  const favoriteMutation = useMutation({
    mutationFn: (mediaId: string) =>
      apiFetch(`/api/favorites/${mediaId}/toggle`, { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['media-locations'] });
    },
  });

  const items = locationsQuery.data?.items ?? [];
  const locationGroups = locationsQuery.data?.locationGroups ?? [];

  const visibleItems = useMemo(() => {
    if (!selectedLabel) return items;
    return items.filter((item) => {
      if (!item.gps) return false;
      const itemLabel = item.gps.city
        ? `${item.gps.city}${item.gps.country ? `, ${item.gps.country}` : ''}`
        : item.gps.locationName ||
          `${item.gps.latitude.toFixed(3)}, ${item.gps.longitude.toFixed(3)}`;
      return itemLabel === selectedLabel;
    });
  }, [items, selectedLabel]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [20, 0],
      zoom: 2,
      minZoom: 2,
    });

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    mapInstanceRef.current = map;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      clusterLayerRef.current = null;
    };
  }, []);

  // Update clustered markers when geotagged items change
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (clusterLayerRef.current) {
      map.removeLayer(clusterLayerRef.current);
      clusterLayerRef.current = null;
    }

    if (items.length === 0) return;

    const clusterGroup = L.markerClusterGroup();
    const bounds: [number, number][] = [];

    items.forEach((item, idx) => {
      if (!item.gps) return;
      const pos: [number, number] = [item.gps.latitude, item.gps.longitude];
      bounds.push(pos);

      const marker = L.circleMarker(pos, {
        radius: 7,
        fillColor: '#2563eb',
        color: '#ffffff',
        weight: 2,
        opacity: 1,
        fillOpacity: 0.9,
      });

      const locLabel = item.gps.city
        ? `${item.gps.city}${item.gps.country ? `, ${item.gps.country}` : ''}`
        : item.gps.locationName || `${pos[0].toFixed(3)}, ${pos[1].toFixed(3)}`;

      marker.bindTooltip(`${item.fileName} · ${locLabel}`);
      marker.on('click', () => {
        setSelectedLabel(locLabel);
        setViewerIndex(idx);
      });

      clusterGroup.addLayer(marker);
    });

    map.addLayer(clusterGroup);
    clusterLayerRef.current = clusterGroup;

    if (bounds.length > 0) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 12 });
    }
  }, [items]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">Places</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Explore GPS-tagged photos across an interactive OpenStreetMap view. Photos without GPS
            metadata are excluded.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2">
          <Input
            type="number"
            placeholder="Year (e.g. 2025)"
            className="w-full sm:w-32 h-9"
            value={year}
            onChange={(e) => setYear(e.target.value)}
          />
          <Input
            type="date"
            className="w-full sm:w-38 h-9"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
          <Input
            type="date"
            className="w-full sm:w-38 h-9"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
          {(year || startDate || endDate || selectedLabel) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setYear('');
                setStartDate('');
                setEndDate('');
                setSelectedLabel(null);
              }}
            >
              Reset
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-2xl border overflow-hidden h-[320px] sm:h-[440px] bg-muted relative">
          <div ref={mapContainerRef} className="h-full w-full z-0" />
          {locationsQuery.isLoading && (
            <div className="absolute inset-0 bg-background/60 flex items-center justify-center gap-2 text-sm">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading GPS coordinates...
            </div>
          )}
        </div>

        <Card className="max-h-[320px] lg:max-h-none lg:h-[440px] flex flex-col">
          <CardContent className="p-4 flex-1 overflow-y-auto space-y-2">
            <div className="text-sm font-semibold mb-2 flex items-center gap-2">
              <MapPin className="h-4 w-4 text-primary" />
              Locations ({locationGroups.length})
            </div>
            {locationGroups.length === 0 ? (
              <div className="text-xs text-muted-foreground py-8 text-center">
                No GPS-tagged photos indexed yet.
              </div>
            ) : (
              locationGroups.map((grp) => (
                <button
                  key={grp.label}
                  type="button"
                  onClick={() => {
                    setSelectedLabel((prev) => (prev === grp.label ? null : grp.label));
                    mapInstanceRef.current?.setView([grp.lat, grp.lng], 11);
                  }}
                  className={`w-full flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                    selectedLabel === grp.label
                      ? 'border-primary bg-primary/10'
                      : 'hover:bg-accent'
                  }`}
                >
                  <span className="font-medium truncate pr-2">{grp.label}</span>
                  <Badge variant="secondary">{grp.count}</Badge>
                </button>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {visibleItems.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              {selectedLabel ? `Photos in ${selectedLabel}` : 'All Geotagged Photos'} (
              {visibleItems.length})
            </h2>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2">
            {visibleItems.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                data-media-tile={item.id}
                onClick={() => setViewerIndex(idx)}
                aria-label={`Open ${item.fileName}`}
                className="aspect-square overflow-hidden rounded-lg bg-muted cursor-pointer hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <img
                  src={`/api/media/${item.id}/thumbnail`}
                  alt={item.fileName}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
              </button>
            ))}
          </div>
        </div>
      )}

      <MediaViewerModal
        items={visibleItems}
        currentIndex={viewerIndex}
        onClose={() => setViewerIndex(null)}
        onNavigate={(next) => setViewerIndex(next)}
        onToggleFavorite={(id) => favoriteMutation.mutate(id)}
      />
    </div>
  );
}
