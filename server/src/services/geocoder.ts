import { LocationCache } from '../models/LocationCache.js';

export interface GeocodedLocation {
  country?: string;
  state?: string;
  city?: string;
  locationName?: string;
}

let lastRequestAt = 0;

function formatCoordKey(lat: number, lon: number): string {
  return `${lat.toFixed(4)},${lon.toFixed(4)}`;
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
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      latitude,
    )}&lon=${encodeURIComponent(longitude)}&zoom=14&addressdetails=1`;

    const res = await fetch(url, {
      headers: {
        'User-Agent': 'DriveLens/1.0 (Private Photo Gallery)',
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
