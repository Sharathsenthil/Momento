import mongoose from 'mongoose';
import { LocationCache } from '../models/LocationCache.js';
import { MediaFile } from '../models/MediaFile.js';

export interface GeocodedLocation {
  country?: string;
  state?: string;
  city?: string;
  locationName?: string;
}

let lastRequestAt = 0;
let geocodingStopped = false;
const activeGeocodeUsers = new Set<string>();
const pendingGeocodeUsers = new Set<string>();

export function formatCoordKey(lat: number, lon: number): string {
  return `${lat.toFixed(4)},${lon.toFixed(4)}`;
}

export function stopBackgroundGeocoding(): void {
  geocodingStopped = true;
}

export function resetBackgroundGeocoding(): void {
  geocodingStopped = false;
}

async function waitForRateLimit(): Promise<void> {
  const now = Date.now();
  const elapsed = now - lastRequestAt;
  if (elapsed < 1100) {
    await new Promise((r) => setTimeout(r, 1100 - elapsed));
  }
  lastRequestAt = Date.now();
}

export async function reverseGeocode(
  latitude: number,
  longitude: number,
  options: { skipNetwork?: boolean } = {},
): Promise<GeocodedLocation | null> {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return null;
  }

  const coordKey = formatCoordKey(latitude, longitude);
  const cached = await LocationCache.findOne({ coordKey }).lean();
  if (cached) {
    return {
      country: cached.country,
      state: cached.state,
      city: cached.city,
      locationName: cached.locationName,
    };
  }

  if (options.skipNetwork || process.env.NODE_ENV === 'test') {
    return null;
  }

  try {
    await waitForRateLimit();
    if (geocodingStopped) return null;
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      latitude,
    )}&lon=${encodeURIComponent(longitude)}&zoom=14&addressdetails=1`;

    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Momento/1.0 (Private Photo Gallery)',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      return null;
    }

    const payload = (await res.json()) as {
      name?: string;
      display_name?: string;
      address?: {
        country?: string;
        state?: string;
        region?: string;
        city?: string;
        town?: string;
        village?: string;
        suburb?: string;
        county?: string;
      };
    };

    const addr = payload.address || {};
    const country = addr.country;
    const state = addr.state || addr.region;
    const city = addr.city || addr.town || addr.village || addr.county;
    const locationName =
      payload.name || addr.suburb || city || payload.display_name?.split(',')[0];

    await LocationCache.findOneAndUpdate(
      { coordKey },
      {
        $setOnInsert: {
          coordKey,
          latitude,
          longitude,
          country,
          state,
          city,
          locationName,
          cachedAt: new Date(),
        },
      },
      { upsert: true },
    );

    return { country, state, city, locationName };
  } catch (err) {
    console.warn('[geocoder] Reverse geocoding failed:', (err as Error).message);
    return null;
  }
}

/**
 * Enriches newly synced media items that have GPS coordinates with city/state/country names
 * asynchronously so background Drive syncs are never stalled by Nominatim's 1 req/sec rate limit.
 */
export async function runBackgroundGeocodingForUser(userId: string): Promise<void> {
  if (geocodingStopped || process.env.NODE_ENV === 'test' || !mongoose.isValidObjectId(userId)) {
    return;
  }

  const userObjId = new mongoose.Types.ObjectId(userId);
  const attemptedCoordKeys = new Set<string>();

  while (!geocodingStopped) {
    pendingGeocodeUsers.delete(userId);

    const docs = await MediaFile.find({
      userId: userObjId,
      'gps.latitude': { $ne: null },
      'gps.longitude': { $ne: null },
      'gps.city': { $in: [null, ''] },
      'gps.country': { $in: [null, ''] },
      'gps.locationName': { $in: [null, ''] },
    })
      .select('_id gps.latitude gps.longitude')
      .limit(1000)
      .lean();

    if (docs.length === 0) break;

    const byCoord = new Map<
      string,
      { lat: number; lon: number; mediaIds: mongoose.Types.ObjectId[] }
    >();

    for (const doc of docs) {
      const lat = doc.gps?.latitude;
      const lon = doc.gps?.longitude;
      if (typeof lat !== 'number' || typeof lon !== 'number') continue;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const coordKey = formatCoordKey(lat, lon);
      if (attemptedCoordKeys.has(coordKey)) continue;

      const existing = byCoord.get(coordKey);
      if (existing) {
        existing.mediaIds.push(doc._id);
      } else {
        byCoord.set(coordKey, { lat, lon, mediaIds: [doc._id] });
      }
    }

    if (byCoord.size === 0) {
      if (!pendingGeocodeUsers.has(userId)) break;
      continue;
    }

    for (const [coordKey, group] of byCoord.entries()) {
      if (geocodingStopped) break;
      attemptedCoordKeys.add(coordKey);

      const geo = await reverseGeocode(group.lat, group.lon);
      if (!geo) continue;

      const gpsSet: Record<string, string> = {};
      if (geo.country) gpsSet['gps.country'] = geo.country;
      if (geo.state) gpsSet['gps.state'] = geo.state;
      if (geo.city) gpsSet['gps.city'] = geo.city;
      if (geo.locationName) gpsSet['gps.locationName'] = geo.locationName;

      if (Object.keys(gpsSet).length > 0) {
        await MediaFile.updateMany(
          { _id: { $in: group.mediaIds }, userId: userObjId },
          { $set: gpsSet },
        );
      }
    }

    // If we hit the batch cap or new items arrived mid-pass, continue; otherwise stop if nothing new
    if (docs.length < 1000 && !pendingGeocodeUsers.has(userId)) {
      break;
    }
  }
}

export function enqueueBackgroundGeocoding(userId: string): void {
  if (geocodingStopped || process.env.NODE_ENV === 'test') return;
  if (activeGeocodeUsers.has(userId)) {
    pendingGeocodeUsers.add(userId);
    return;
  }
  activeGeocodeUsers.add(userId);
  void runBackgroundGeocodingForUser(userId)
    .catch((err) => {
      console.warn('[geocoder] Background geocoding error:', (err as Error).message);
    })
    .finally(() => {
      activeGeocodeUsers.delete(userId);
      if (pendingGeocodeUsers.has(userId) && !geocodingStopped) {
        pendingGeocodeUsers.delete(userId);
        enqueueBackgroundGeocoding(userId);
      }
    });
}
