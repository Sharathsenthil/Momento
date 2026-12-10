import mongoose, { type FilterQuery } from 'mongoose';
import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/security.js';
import { Favorite } from '../models/Favorite.js';
import { MediaFile, type IMediaFile } from '../models/MediaFile.js';
import { canUserAccessMedia, resolveMediaScope } from '../services/spaceAccess.js';

const router = Router();
router.use(requireAuth);

const MEDIA_LIST_PROJECTION =
  '_id googleAccountId driveFileId fileName mimeType mediaType fileSize captureDate captureTimeZoneOffset captureDateSource isDateEstimated width height durationSeconds camera gps folderIds driveWebViewLink indexedAt';

function parseMediaCursor(raw: unknown): { date: Date; id: mongoose.Types.ObjectId } | null {
  if (typeof raw !== 'string' || !raw.includes('|')) return null;
  const [dateStr, idStr] = raw.split('|');
  if (!dateStr || !idStr || !mongoose.isValidObjectId(idStr)) return null;
  const parsedDate = new Date(dateStr);
  if (Number.isNaN(parsedDate.getTime())) return null;
  return { date: parsedDate, id: new mongoose.Types.ObjectId(idStr) };
}

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function serializeMedia(
  doc: IMediaFile | (Record<string, unknown> & { _id: unknown }),
  favoriteSet: Set<string>,
  folderNameMap: Map<string, string>,
) {
  const id = String(doc._id);
  const folderIds = Array.isArray(doc.folderIds) ? doc.folderIds.map(String) : [];
  return {
    id,
    googleAccountId: String(doc.googleAccountId),
    driveFileId: doc.driveFileId,
    fileName: doc.fileName,
    mimeType: doc.mimeType,
    mediaType: doc.mediaType,
    fileSize: doc.fileSize,
    captureDate: doc.captureDate,
    captureTimeZoneOffset: doc.captureTimeZoneOffset,
    captureDateSource: doc.captureDateSource,
    isDateEstimated: Boolean(doc.isDateEstimated),
    width: doc.width,
    height: doc.height,
    durationSeconds: doc.durationSeconds,
    camera: doc.camera,
    gps: doc.gps,
    folderIds,
    folderLabels: folderIds.map((fid) => folderNameMap.get(fid) || 'Linked Folder'),
    isFavorite: favoriteSet.has(id),
    webViewLink: doc.driveWebViewLink,
    indexedAt: doc.indexedAt,
  };
}

type YearMonthRow = { _id: { year: number; month: number }; count: number };
const NAV_CACHE_TTL_MS = 60_000;
const NAV_CACHE_MAX = 100;
const navCache = new Map<string, { expires: number; rows: Promise<YearMonthRow[]> }>();

// The year/month jump rail depends only on the user/space scope (not on search filters), so
// repeated first-page loads (filter changes, route switches) reuse one aggregation for a minute.
function getYearMonthCounts(baseFilter: FilterQuery<IMediaFile>): Promise<YearMonthRow[]> {
  const key = JSON.stringify(baseFilter);
  const hit = navCache.get(key);
  if (hit && hit.expires > Date.now()) return hit.rows;

  const rows = MediaFile.aggregate<YearMonthRow>([
    { $match: baseFilter },
    {
      $group: {
        _id: { year: { $year: '$captureDate' }, month: { $month: '$captureDate' } },
        count: { $sum: 1 },
      },
    },
    { $sort: { '_id.year': -1, '_id.month': -1 } },
  ]);
  if (navCache.size >= NAV_CACHE_MAX) navCache.clear();
  navCache.set(key, { expires: Date.now() + NAV_CACHE_TTL_MS, rows });
  rows.catch(() => navCache.delete(key));
  return rows;
}

async function getUserContextMaps(userId: string, spaceId?: string) {
  const userObjId = new mongoose.Types.ObjectId(userId);
  const [favorites, scope] = await Promise.all([
    Favorite.find({ userId: userObjId }).select('mediaId').lean(),
    resolveMediaScope(userId, spaceId),
  ]);
  const favoriteSet = new Set(favorites.map((f) => String(f.mediaId)));
  return { favoriteSet, ...scope };
}

router.get('/timeline', async (req, res, next) => {
  try {
    const sortDir = req.query.sort === 'asc' ? 1 : -1;
    const view = typeof req.query.view === 'string' ? req.query.view : 'all';
    const spaceId = typeof req.query.spaceId === 'string' && req.query.spaceId ? req.query.spaceId : undefined;
    const folderId = typeof req.query.folderId === 'string' ? req.query.folderId : undefined;
    const year = req.query.year ? Number(req.query.year) : undefined;
    const month = req.query.month ? Number(req.query.month) : undefined;
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(120, Math.max(12, Number(req.query.limit || 60)));
    const parsedCursor = parseMediaCursor(req.query.cursor);
    const isFirstFetch = !parsedCursor && page === 1;

    const { favoriteSet, folderNameMap, baseFilter, spaceFolderIds } = await getUserContextMaps(
      req.user!.id,
      spaceId,
    );

    const filter: FilterQuery<IMediaFile> = { ...baseFilter };

    if (view === 'videos') {
      filter.mediaType = 'video';
    } else if (view === 'favorites') {
      filter._id = {
        $in: Array.from(favoriteSet).map((id) => new mongoose.Types.ObjectId(id)),
      };
    }

    if (folderId && mongoose.isValidObjectId(folderId)) {
      const fid = new mongoose.Types.ObjectId(folderId);
      if (spaceFolderIds && !spaceFolderIds.some((id) => String(id) === folderId)) {
        filter.folderIds = { $in: [] };
      } else {
        filter.folderIds = fid;
      }
    }

    if (year && Number.isInteger(year)) {
      const startMonth = month && month >= 1 && month <= 12 ? month - 1 : 0;
      const endMonth = month && month >= 1 && month <= 12 ? month : 12;
      const start = new Date(Date.UTC(year, startMonth, 1, 0, 0, 0));
      const end = new Date(Date.UTC(year, endMonth, 1, 0, 0, 0));
      filter.captureDate = { $gte: start, $lt: end };
    }

    const cursorField = view === 'recently-added' ? 'indexedAt' : 'captureDate';
    const sortSpec: Record<string, 1 | -1> =
      view === 'recently-added'
        ? { indexedAt: -1, _id: -1 }
        : { captureDate: sortDir, _id: sortDir };

    if (parsedCursor) {
      const op = sortDir === -1 || view === 'recently-added' ? '$lt' : '$gt';
      filter.$and = [
        ...(filter.$and || []),
        {
          $or: [
            { [cursorField]: { [op]: parsedCursor.date } },
            { [cursorField]: parsedCursor.date, _id: { [op]: parsedCursor.id } },
          ],
        },
      ];
    }

    // Keyset cursor pagination gives O(1) seeks; fallback to skip() only when page > 1 without cursor
    const findQuery = MediaFile.find(filter)
      .select(MEDIA_LIST_PROJECTION)
      .sort(sortSpec)
      .limit(limit + 1);
    if (!parsedCursor && page > 1) {
      findQuery.skip((page - 1) * limit);
    }

    const [rawItems, totalCount, yearMonthAgg] = await Promise.all([
      findQuery.lean(),
      isFirstFetch ? MediaFile.countDocuments(filter) : Promise.resolve(undefined),
      isFirstFetch ? getYearMonthCounts(baseFilter) : Promise.resolve(undefined),
    ]);

    const hasMore = rawItems.length > limit;
    const items = hasMore ? rawItems.slice(0, limit) : rawItems;
    const lastDoc = items[items.length - 1];
    const nextCursor =
      hasMore && lastDoc
        ? `${new Date(
            ((view === 'recently-added' ? lastDoc.indexedAt : lastDoc.captureDate) || new Date()) as Date,
          ).toISOString()}|${String(lastDoc._id)}`
        : undefined;

    let timelineNav: { year: number; total: number; months: { month: number; count: number }[] }[] | undefined;
    if (yearMonthAgg) {
      const yearsMap = new Map<number, { month: number; count: number }[]>();
      for (const row of yearMonthAgg) {
        const list = yearsMap.get(row._id.year) || [];
        list.push({ month: row._id.month, count: row.count });
        yearsMap.set(row._id.year, list);
      }
      timelineNav = Array.from(yearsMap.entries()).map(([yr, months]) => ({
        year: yr,
        total: months.reduce((acc, m) => acc + m.count, 0),
        months,
      }));
    }

    res.json({
      items: items.map((doc) => serializeMedia(doc, favoriteSet, folderNameMap)),
      pagination: {
        page,
        limit,
        total: totalCount ?? (page - 1) * limit + items.length,
        hasMore,
        ...(nextCursor ? { nextCursor } : {}),
      },
      ...(timelineNav ? { timelineNav } : {}),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/search', async (req, res, next) => {
  try {
    const spaceId = typeof req.query.spaceId === 'string' && req.query.spaceId ? req.query.spaceId : undefined;
    const { favoriteSet, folderNameMap, baseFilter, spaceFolderIds } = await getUserContextMaps(
      req.user!.id,
      spaceId,
    );

    const filter: FilterQuery<IMediaFile> = { ...baseFilter };

    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q) {
      const rx = new RegExp(escapeRegex(q), 'i');
      filter.$or = [
        { fileName: rx },
        { 'gps.country': rx },
        { 'gps.state': rx },
        { 'gps.city': rx },
        { 'gps.locationName': rx },
        { 'camera.make': rx },
        { 'camera.model': rx },
      ];
    }

    const year = req.query.year ? Number(req.query.year) : undefined;
    const month = req.query.month ? Number(req.query.month) : undefined;
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : undefined;

    if (startDate || endDate) {
      const dateCond: { $gte?: Date; $lte?: Date } = {};
      if (startDate) {
        const parsedStart = new Date(`${startDate}T00:00:00.000Z`);
        if (!Number.isNaN(parsedStart.getTime())) dateCond.$gte = parsedStart;
      }
      if (endDate) {
        const parsedEnd = new Date(`${endDate}T23:59:59.999Z`);
        if (!Number.isNaN(parsedEnd.getTime())) dateCond.$lte = parsedEnd;
      }
      if (dateCond.$gte || dateCond.$lte) filter.captureDate = dateCond;
    } else if (year && Number.isInteger(year)) {
      const startMonth = month && month >= 1 && month <= 12 ? month - 1 : 0;
      const endMonth = month && month >= 1 && month <= 12 ? month : 12;
      filter.captureDate = {
        $gte: new Date(Date.UTC(year, startMonth, 1, 0, 0, 0)),
        $lt: new Date(Date.UTC(year, endMonth, 1, 0, 0, 0)),
      };
    }

    if (typeof req.query.country === 'string' && req.query.country.trim()) {
      filter['gps.country'] = new RegExp(escapeRegex(req.query.country.trim()), 'i');
    }
    if (typeof req.query.city === 'string' && req.query.city.trim()) {
      filter['gps.city'] = new RegExp(escapeRegex(req.query.city.trim()), 'i');
    }
    if (typeof req.query.location === 'string' && req.query.location.trim()) {
      const locRx = new RegExp(escapeRegex(req.query.location.trim()), 'i');
      filter.$and = [
        ...(filter.$and || []),
        {
          $or: [
            { 'gps.locationName': locRx },
            { 'gps.city': locRx },
            { 'gps.state': locRx },
            { 'gps.country': locRx },
          ],
        },
      ];
    }
    if (typeof req.query.cameraMake === 'string' && req.query.cameraMake.trim()) {
      filter['camera.make'] = new RegExp(escapeRegex(req.query.cameraMake.trim()), 'i');
    }
    if (typeof req.query.cameraModel === 'string' && req.query.cameraModel.trim()) {
      filter['camera.model'] = new RegExp(escapeRegex(req.query.cameraModel.trim()), 'i');
    }
    if (typeof req.query.format === 'string' && req.query.format.trim()) {
      filter.fileExtension = req.query.format.trim().toLowerCase();
    }
    if (req.query.mediaType === 'image' || req.query.mediaType === 'video') {
      filter.mediaType = req.query.mediaType;
    }
    if (typeof req.query.folderId === 'string' && mongoose.isValidObjectId(req.query.folderId)) {
      const fid = new mongoose.Types.ObjectId(req.query.folderId);
      if (spaceFolderIds && !spaceFolderIds.some((id) => String(id) === req.query.folderId)) {
        filter.folderIds = { $in: [] };
      } else {
        filter.folderIds = fid;
      }
    }
    if (req.query.favoritesOnly === 'true') {
      filter._id = {
        $in: Array.from(favoriteSet).map((id) => new mongoose.Types.ObjectId(id)),
      };
    }

    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(120, Math.max(12, Number(req.query.limit || 60)));
    const sortDir = req.query.sort === 'asc' ? 1 : -1;

    const [items, total] = await Promise.all([
      MediaFile.find(filter)
        .select(MEDIA_LIST_PROJECTION)
        .sort({ captureDate: sortDir, _id: sortDir })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      MediaFile.countDocuments(filter),
    ]);

    res.json({
      items: items.map((doc) => serializeMedia(doc, favoriteSet, folderNameMap)),
      pagination: { page, limit, total, hasMore: page * limit < total },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/facets', async (req, res, next) => {
  try {
    const spaceId = typeof req.query.spaceId === 'string' && req.query.spaceId ? req.query.spaceId : undefined;
    const { baseFilter: match } = await resolveMediaScope(req.user!.id, spaceId);

    const [years, countries, cities, cameraModels, formats] = await Promise.all([
      MediaFile.aggregate([
        { $match: match },
        { $group: { _id: { $year: '$captureDate' } } },
        { $sort: { _id: -1 } },
      ]),
      MediaFile.distinct('gps.country', { ...match, 'gps.country': { $ne: null } }),
      MediaFile.distinct('gps.city', { ...match, 'gps.city': { $ne: null } }),
      MediaFile.distinct('camera.model', { ...match, 'camera.model': { $ne: null } }),
      MediaFile.distinct('fileExtension', match),
    ]);

    res.setHeader('Cache-Control', 'private, max-age=60');
    res.json({
      years: years.map((y: { _id: number }) => y._id).filter(Boolean),
      countries: (countries as string[]).filter(Boolean).sort(),
      cities: (cities as string[]).filter(Boolean).sort(),
      cameraModels: (cameraModels as string[]).filter(Boolean).sort(),
      formats: (formats as string[]).filter(Boolean).sort(),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/locations', async (req, res, next) => {
  try {
    const spaceId = typeof req.query.spaceId === 'string' && req.query.spaceId ? req.query.spaceId : undefined;
    const { favoriteSet, folderNameMap, baseFilter } = await getUserContextMaps(
      req.user!.id,
      spaceId,
    );

    const filter: FilterQuery<IMediaFile> = {
      ...baseFilter,
      'gps.latitude': { $ne: null },
      'gps.longitude': { $ne: null },
    };

    const year = req.query.year ? Number(req.query.year) : undefined;
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : undefined;

    if (startDate || endDate) {
      const dateCond: { $gte?: Date; $lte?: Date } = {};
      if (startDate) {
        const parsedStart = new Date(`${startDate}T00:00:00.000Z`);
        if (!Number.isNaN(parsedStart.getTime())) dateCond.$gte = parsedStart;
      }
      if (endDate) {
        const parsedEnd = new Date(`${endDate}T23:59:59.999Z`);
        if (!Number.isNaN(parsedEnd.getTime())) dateCond.$lte = parsedEnd;
      }
      if (dateCond.$gte || dateCond.$lte) filter.captureDate = dateCond;
    } else if (year && Number.isInteger(year)) {
      filter.captureDate = {
        $gte: new Date(Date.UTC(year, 0, 1)),
        $lt: new Date(Date.UTC(year + 1, 0, 1)),
      };
    }

    const items = await MediaFile.find(filter)
      .select(MEDIA_LIST_PROJECTION)
      .sort({ captureDate: -1 })
      .limit(2000)
      .lean();

    const groupsMap = new Map<
      string,
      { label: string; country?: string; city?: string; count: number; lat: number; lng: number }
    >();

    for (const item of items) {
      if (!item.gps) continue;
      const key = item.gps.city || item.gps.locationName || `${item.gps.latitude.toFixed(2)},${item.gps.longitude.toFixed(2)}`;
      const existing = groupsMap.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        groupsMap.set(key, {
          label: item.gps.city
            ? `${item.gps.city}${item.gps.country ? `, ${item.gps.country}` : ''}`
            : item.gps.locationName || `${item.gps.latitude.toFixed(3)}, ${item.gps.longitude.toFixed(3)}`,
          country: item.gps.country,
          city: item.gps.city,
          count: 1,
          lat: item.gps.latitude,
          lng: item.gps.longitude,
        });
      }
    }

    res.json({
      items: items.map((doc) => serializeMedia(doc, favoriteSet, folderNameMap)),
      locationGroups: Array.from(groupsMap.values()).sort((a, b) => b.count - a.count),
    });
  } catch (err) {
    next(err);
  }
});

type MemoryMonthRow = { _id: { year: number; month: number }; count: number; cover: mongoose.Types.ObjectId };
type MemoryPlaceRow = {
  _id: { year: number; month: number; city: string };
  count: number;
  cover: mongoose.Types.ObjectId;
};

const MEMORY_CACHE_TTL_MS = 5 * 60_000;
const MEMORY_CACHE_MAX = 100;
const memoryAggCache = new Map<string, { expires: number; data: Promise<[MemoryMonthRow[], MemoryPlaceRow[]]> }>();

// Both aggregations only read a few small fields of image documents and are cached per scope, so
// opening Memories repeatedly (or switching tabs) does not rescan the collection each time.
function getMemoryAggregates(baseFilter: FilterQuery<IMediaFile>) {
  const key = JSON.stringify(baseFilter);
  const hit = memoryAggCache.get(key);
  if (hit && hit.expires > Date.now()) return hit.data;

  const imageFilter = { ...baseFilter, mediaType: 'image' };
  const data = Promise.all([
    MediaFile.aggregate<MemoryMonthRow>([
      { $match: imageFilter },
      { $sort: { captureDate: -1 } },
      {
        $group: {
          _id: { year: { $year: '$captureDate' }, month: { $month: '$captureDate' } },
          count: { $sum: 1 },
          cover: { $first: '$_id' },
        },
      },
    ]),
    MediaFile.aggregate<MemoryPlaceRow>([
      { $match: { ...imageFilter, 'gps.city': { $nin: [null, ''] } } },
      { $sort: { captureDate: -1 } },
      {
        $group: {
          _id: {
            year: { $year: '$captureDate' },
            month: { $month: '$captureDate' },
            city: '$gps.city',
          },
          count: { $sum: 1 },
          cover: { $first: '$_id' },
        },
      },
    ]),
  ]);
  if (memoryAggCache.size >= MEMORY_CACHE_MAX) memoryAggCache.clear();
  memoryAggCache.set(key, { expires: Date.now() + MEMORY_CACHE_TTL_MS, data });
  data.catch(() => memoryAggCache.delete(key));
  return data;
}

const MEMORY_MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

router.get('/memories', async (req, res, next) => {
  try {
    const spaceId =
      typeof req.query.spaceId === 'string' && req.query.spaceId ? req.query.spaceId : undefined;
    const now = new Date();
    const currentYear = now.getUTCFullYear();
    const rawMonth = req.query.month ? Number(req.query.month) : now.getUTCMonth() + 1;
    const rawDay = req.query.day ? Number(req.query.day) : now.getUTCDate();
    const targetMonth =
      Number.isInteger(rawMonth) && rawMonth >= 1 && rawMonth <= 12 ? rawMonth : now.getUTCMonth() + 1;
    const targetDay =
      Number.isInteger(rawDay) && rawDay >= 1 && rawDay <= 31 ? rawDay : now.getUTCDate();

    const { favoriteSet, folderNameMap, baseFilter } = await getUserContextMaps(req.user!.id, spaceId);
    const [monthRows, placeRows] = await getMemoryAggregates(baseFilter);

    // ---- On this day: same calendar day in earlier years (index-friendly date ranges) ----
    const pastYears = Array.from(
      new Set(
        monthRows
          .filter((r) => r._id.month === targetMonth && r._id.year < currentYear)
          .map((r) => r._id.year),
      ),
    )
      .sort((a, b) => b - a)
      .slice(0, 25);

    const findOnThisDay = async (windowDays: number) => {
      if (pastYears.length === 0) return [];
      return MediaFile.find({
        ...baseFilter,
        mediaType: 'image',
        $or: pastYears.map((yr) => ({
          captureDate: {
            $gte: new Date(Date.UTC(yr, targetMonth - 1, targetDay - windowDays)),
            $lt: new Date(Date.UTC(yr, targetMonth - 1, targetDay + windowDays + 1)),
          },
        })),
      })
        .select(MEDIA_LIST_PROJECTION)
        .sort({ captureDate: -1 })
        .limit(60)
        .lean();
    };

    let flashbackDocs = await findOnThisDay(0);
    const isExactDay = flashbackDocs.length > 0;
    if (!isExactDay) flashbackDocs = await findOnThisDay(3);

    const byYear = new Map<number, ReturnType<typeof serializeMedia>[]>();
    for (const doc of flashbackDocs) {
      const yr = new Date(doc.captureDate).getUTCFullYear();
      const list = byYear.get(yr) || [];
      if (list.length < 12) {
        list.push(serializeMedia(doc, favoriteSet, folderNameMap));
        byYear.set(yr, list);
      }
    }
    const groups = Array.from(byYear.entries())
      .sort((a, b) => b[0] - a[0])
      .map(([year, items]) => ({ year, yearsAgo: currentYear - year, count: items.length, items }));

    // ---- Auto-generated memory cards (ids + labels only; cards render the cover thumbnail) ----
    type Memory = {
      id: string;
      kind: 'year' | 'month' | 'place';
      title: string;
      subtitle: string;
      year: number;
      month?: number;
      city?: string;
      count: number;
      coverId: string;
      previewIds?: string[];
    };
    const memories: Memory[] = [];

    const yearTotals = new Map<
      number,
      { count: number; bestMonthCount: number; cover: string; monthCovers: { count: number; cover: string }[] }
    >();
    for (const r of monthRows) {
      const cover = String(r.cover);
      const y = yearTotals.get(r._id.year) || {
        count: 0,
        bestMonthCount: 0,
        cover,
        monthCovers: [],
      };
      y.count += r.count;
      y.monthCovers.push({ count: r.count, cover });
      if (r.count > y.bestMonthCount) {
        y.bestMonthCount = r.count;
        y.cover = cover;
      }
      yearTotals.set(r._id.year, y);
    }
    for (const [year, y] of Array.from(yearTotals.entries()).sort((a, b) => b[0] - a[0])) {
      if (!year) continue;
      const previewIds = Array.from(
        new Set(
          y.monthCovers
            .sort((a, b) => b.count - a.count)
            .map((m) => m.cover),
        ),
      ).slice(0, 4);
      memories.push({
        id: `year-${year}`,
        kind: 'year',
        title: String(year),
        subtitle: `${y.count} ${y.count === 1 ? 'photo' : 'photos'}`,
        year,
        count: y.count,
        coverId: y.cover,
        previewIds,
      });
    }

    // Trips = places other than the home city (the most photographed city overall)
    const cityTotals = new Map<string, number>();
    for (const r of placeRows) cityTotals.set(r._id.city, (cityTotals.get(r._id.city) || 0) + r.count);
    const homeCity = Array.from(cityTotals.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];
    const trips = placeRows
      .filter((r) => r.count >= 6 && (cityTotals.size < 2 || r._id.city !== homeCity))
      .sort((a, b) => b.count - a.count)
      .slice(0, 24);
    for (const r of trips) {
      memories.push({
        id: `place-${r._id.year}-${r._id.month}-${r._id.city}`,
        kind: 'place',
        title: r._id.city,
        subtitle: `${MEMORY_MONTH_NAMES[r._id.month - 1]} ${r._id.year} · ${r.count} photos`,
        year: r._id.year,
        month: r._id.month,
        city: r._id.city,
        count: r.count,
        coverId: String(r.cover),
      });
    }

    const monthHighlights = monthRows
      .filter((r) => r.count >= 12)
      .sort((a, b) => b._id.year - a._id.year || b._id.month - a._id.month)
      .slice(0, 36);
    for (const r of monthHighlights) {
      memories.push({
        id: `month-${r._id.year}-${r._id.month}`,
        kind: 'month',
        title: `${MEMORY_MONTH_NAMES[r._id.month - 1]} ${r._id.year}`,
        subtitle: `${r.count} photos`,
        year: r._id.year,
        month: r._id.month,
        count: r.count,
        coverId: String(r.cover),
      });
    }

    res.json({
      summary: {
        totalPhotos: monthRows.reduce((acc, r) => acc + r.count, 0),
        yearsCount: yearTotals.size,
      },
      onThisDay: { month: targetMonth, day: targetDay, isExactDay, groups },
      memories,
    });
  } catch (err) {
    next(err);
  }
});

// Photos for one memory's story. Year memories are sampled across the months so the story spans
// the whole year (not just January); month/place memories return the first photos chronologically.
router.get('/memories/items', async (req, res, next) => {
  try {
    const spaceId =
      typeof req.query.spaceId === 'string' && req.query.spaceId ? req.query.spaceId : undefined;
    const year = Number(req.query.year);
    const month = req.query.month ? Number(req.query.month) : undefined;
    const city = typeof req.query.city === 'string' ? req.query.city.trim() : '';
    if (!Number.isInteger(year) || year < 1900 || year > 3000) {
      throw new AppError(400, 'INVALID_YEAR', 'A valid year is required');
    }
    if (month !== undefined && !(Number.isInteger(month) && month >= 1 && month <= 12)) {
      throw new AppError(400, 'INVALID_MONTH', 'Month must be between 1 and 12');
    }

    const { favoriteSet, folderNameMap, baseFilter } = await getUserContextMaps(req.user!.id, spaceId);
    const base: FilterQuery<IMediaFile> = { ...baseFilter, mediaType: 'image' };
    if (city) base['gps.city'] = city;

    const range = (m: number) => ({
      $gte: new Date(Date.UTC(year, m - 1, 1)),
      $lt: new Date(Date.UTC(year, m, 1)),
    });
    const sort = { captureDate: 1, _id: 1 } as const;

    let docs;
    if (month) {
      docs = await MediaFile.find({ ...base, captureDate: range(month) })
        .select(MEDIA_LIST_PROJECTION)
        .sort(sort)
        .limit(48)
        .lean();
    } else {
      const perMonth = await Promise.all(
        Array.from({ length: 12 }, (_, i) =>
          MediaFile.find({ ...base, captureDate: range(i + 1) })
            .select(MEDIA_LIST_PROJECTION)
            .sort(sort)
            .limit(4)
            .lean(),
        ),
      );
      docs = perMonth.flat();
    }

    res.json({ items: docs.map((doc) => serializeMedia(doc, favoriteSet, folderNameMap)) });
  } catch (err) {
    next(err);
  }
});

// Rich data for the interactive Yearly Album Book (stats + monthly photo chapters)
router.get('/year-book', async (req, res, next) => {
  try {
    const spaceId =
      typeof req.query.spaceId === 'string' && req.query.spaceId ? req.query.spaceId : undefined;
    const year = Number(req.query.year);
    if (!Number.isInteger(year) || year < 1900 || year > 3000) {
      throw new AppError(400, 'INVALID_YEAR', 'A valid year is required');
    }

    const { favoriteSet, folderNameMap, baseFilter } = await getUserContextMaps(req.user!.id, spaceId);
    const yearStart = new Date(Date.UTC(year, 0, 1));
    const yearEnd = new Date(Date.UTC(year + 1, 0, 1));
    const yearMatch: FilterQuery<IMediaFile> = {
      ...baseFilter,
      captureDate: { $gte: yearStart, $lt: yearEnd },
    };

    const [aggResult, favoriteCount] = await Promise.all([
      MediaFile.aggregate([
        { $match: yearMatch },
        {
          $facet: {
            totals: [
              {
                $group: {
                  _id: null,
                  totalCount: { $sum: 1 },
                  imageCount: { $sum: { $cond: [{ $eq: ['$mediaType', 'image'] }, 1, 0] } },
                  videoCount: { $sum: { $cond: [{ $eq: ['$mediaType', 'video'] }, 1, 0] } },
                },
              },
            ],
            byMonth: [
              { $group: { _id: { $month: '$captureDate' }, count: { $sum: 1 } } },
              { $sort: { _id: 1 } },
            ],
            byCity: [
              { $match: { 'gps.city': { $exists: true, $nin: [null, ''] } } },
              { $group: { _id: '$gps.city', count: { $sum: 1 } } },
              { $sort: { count: -1 } },
              { $limit: 8 },
            ],
            byCamera: [
              { $match: { 'camera.model': { $exists: true, $nin: [null, ''] } } },
              { $group: { _id: '$camera.model', count: { $sum: 1 } } },
              { $sort: { count: -1 } },
              { $limit: 5 },
            ],
            byMonthDay: [
              { $match: { mediaType: 'image' } },
              { $sort: { captureDate: 1 } },
              {
                $group: {
                  _id: {
                    month: { $month: '$captureDate' },
                    day: { $dayOfMonth: '$captureDate' },
                  },
                  count: { $sum: 1 },
                  docIds: { $push: '$_id' },
                },
              },
            ],
          },
        },
      ]),
      favoriteSet.size > 0
        ? MediaFile.countDocuments({
            ...yearMatch,
            _id: {
              $in: Array.from(favoriteSet)
                .filter((id) => mongoose.isValidObjectId(id))
                .map((id) => new mongoose.Types.ObjectId(id)),
            },
          })
        : Promise.resolve(0),
    ]);

    const dayGroupsByMonth: { _id: number; count: number; docIds: mongoose.Types.ObjectId[] }[][] =
      Array.from({ length: 12 }, () => []);
    for (const row of (aggResult[0]?.byMonthDay ?? []) as {
      _id: { month: number; day: number };
      count: number;
      docIds: mongoose.Types.ObjectId[];
    }[]) {
      const mIdx = row._id.month - 1;
      if (mIdx >= 0 && mIdx < 12) {
        dayGroupsByMonth[mIdx].push({ _id: row._id.day, count: row.count, docIds: row.docIds });
      }
    }

    // Weighted proportional selection: busy days (e.g. birthdays/trips with 20 photos) get 2-3+ photos,
    // medium days get 1-2, and 1-photo days get at most 1.
    const pickWeightedMonthIds = (
      dayGroups: { _id: number; count: number; docIds: mongoose.Types.ObjectId[] }[],
      target = 13,
    ): mongoose.Types.ObjectId[] => {
      if (dayGroups.length === 0) return [];
      const totalAvailable = dayGroups.reduce((s, g) => s + g.docIds.length, 0);
      if (totalAvailable <= target) {
        return dayGroups.flatMap((g) => g.docIds);
      }

      // If more distinct days than target, pick `target` days using weighted random sampling (weight = sqrt/linear count)
      let chosen = [...dayGroups];
      if (chosen.length > target) {
        const pool = [...dayGroups];
        chosen = [];
        while (chosen.length < target && pool.length > 0) {
          const totalW = pool.reduce((s, g) => s + Math.max(1, g.count), 0);
          let r = Math.random() * totalW;
          let pickIdx = pool.length - 1;
          for (let i = 0; i < pool.length; i++) {
            r -= Math.max(1, pool[i].count);
            if (r <= 0) {
              pickIdx = i;
              break;
            }
          }
          chosen.push(pool.splice(pickIdx, 1)[0]);
        }
      }

      // Allocate slots proportionally to each chosen day's photo count (at least 1 per chosen day)
      const alloc = new Map<number, number>(chosen.map((g) => [g._id, 1]));
      let remainingSlots = Math.max(0, target - chosen.length);
      const totalChosenCount = chosen.reduce((s, g) => s + g.count, 0) || 1;

      if (remainingSlots > 0) {
        // Largest-remainder / proportional distribution for extra slots
        const extras = chosen.map((g) => {
          const ideal = (g.count / totalChosenCount) * target;
          const extra = Math.max(0, ideal - 1);
          return { id: g._id, floor: Math.floor(extra), rem: extra - Math.floor(extra), maxExtra: g.docIds.length - 1 };
        });
        for (const e of extras) {
          const add = Math.min(remainingSlots, e.floor, e.maxExtra);
          alloc.set(e.id, (alloc.get(e.id) || 1) + add);
          remainingSlots -= add;
        }
        if (remainingSlots > 0) {
          extras.sort((a, b) => b.rem - a.rem);
          let safety = 0;
          while (remainingSlots > 0 && safety < 50) {
            safety++;
            let progressed = false;
            for (const e of extras) {
              if (remainingSlots <= 0) break;
              const cur = alloc.get(e.id) || 1;
              const maxAllowed = e.maxExtra + 1;
              if (cur < maxAllowed) {
                alloc.set(e.id, cur + 1);
                remainingSlots--;
                progressed = true;
              }
            }
            if (!progressed) break;
          }
        }
      }

      // Pick evenly spaced random photos within each chosen day's docIds
      const pickedIds: mongoose.Types.ObjectId[] = [];
      for (const g of chosen) {
        const k = alloc.get(g._id) || 1;
        const n = g.docIds.length;
        if (k >= n) {
          pickedIds.push(...g.docIds);
        } else {
          const step = n / k;
          for (let j = 0; j < k; j++) {
            const start = Math.floor(j * step);
            const end = Math.max(start + 1, Math.floor((j + 1) * step));
            const randIdx = start + Math.floor(Math.random() * (end - start));
            pickedIds.push(g.docIds[Math.min(n - 1, randIdx)]);
          }
        }
      }
      return pickedIds;
    };

    const monthIdsList = dayGroupsByMonth.map((groups) => pickWeightedMonthIds(groups, 13));
    const allPickedIds = monthIdsList.flat();
    const fetchedDocs =
      allPickedIds.length > 0
        ? await MediaFile.find({ _id: { $in: allPickedIds } })
            .select(MEDIA_LIST_PROJECTION)
            .sort({ captureDate: 1, _id: 1 })
            .lean()
        : [];
    const docById = new Map(fetchedDocs.map((d) => [String(d._id), d]));

    const facet = aggResult[0] ?? {};
    const totals = facet.totals?.[0] ?? { totalCount: 0, imageCount: 0, videoCount: 0 };
    const monthCountMap = new Map<number, number>(
      (facet.byMonth ?? []).map((r: { _id: number; count: number }) => [r._id, r.count]),
    );
    const monthlyCounts = Array.from({ length: 12 }, (_, i) => ({
      month: i + 1,
      count: monthCountMap.get(i + 1) ?? 0,
    }));
    const monthsActive = monthlyCounts.filter((m) => m.count > 0).length;

    const chapters = monthIdsList
      .map((ids, idx) => {
        const docs = ids
          .map((id) => docById.get(String(id)))
          .filter((d): d is NonNullable<typeof d> => Boolean(d))
          .sort((a, b) => new Date(a.captureDate).getTime() - new Date(b.captureDate).getTime());
        return {
          month: idx + 1,
          label: MEMORY_MONTH_NAMES[idx],
          totalInMonth: monthCountMap.get(idx + 1) ?? docs.length,
          items: docs.map((doc) => serializeMedia(doc, favoriteSet, folderNameMap)),
        };
      })
      .filter((ch) => ch.items.length > 0);

    res.json({
      year,
      stats: {
        totalCount: totals.totalCount,
        imageCount: totals.imageCount,
        videoCount: totals.videoCount,
        favoriteCount,
        monthsActive,
        monthlyCounts,
        topCities: (facet.byCity ?? []).map((c: { _id: string; count: number }) => ({
          city: c._id,
          count: c.count,
        })),
        topCameras: (facet.byCamera ?? []).map((c: { _id: string }) => c._id),
      },
      chapters,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new AppError(404, 'MEDIA_NOT_FOUND', 'Media not found');
    }
    const doc = await MediaFile.findById(req.params.id).lean();
    if (!doc || !(await canUserAccessMedia(req.user!.id, doc))) {
      throw new AppError(404, 'MEDIA_NOT_FOUND', 'Media not found');
    }
    const spaceId = typeof req.query.spaceId === 'string' && req.query.spaceId ? req.query.spaceId : undefined;
    const { favoriteSet, folderNameMap } = await getUserContextMaps(req.user!.id, spaceId);
    res.json({ item: serializeMedia(doc, favoriteSet, folderNameMap) });
  } catch (err) {
    next(err);
  }
});

export default router;
