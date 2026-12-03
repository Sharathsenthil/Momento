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

router.get('/timeline-insights', async (req, res, next) => {
  try {
    const spaceId =
      typeof req.query.spaceId === 'string' && req.query.spaceId ? req.query.spaceId : undefined;
    const now = new Date();
    const rawMonth = req.query.month ? Number(req.query.month) : now.getUTCMonth() + 1;
    const rawDay = req.query.day ? Number(req.query.day) : now.getUTCDate();
    const targetMonth =
      Number.isInteger(rawMonth) && rawMonth >= 1 && rawMonth <= 12
        ? rawMonth
        : now.getUTCMonth() + 1;
    const targetDay =
      Number.isInteger(rawDay) && rawDay >= 1 && rawDay <= 31 ? rawDay : now.getUTCDate();

    const { favoriteSet, folderNameMap, baseFilter } = await getUserContextMaps(
      req.user!.id,
      spaceId,
    );

    const [yearMonthAgg, cityAgg, cameraAgg, dateRangeAgg, onThisDayDocs] = await Promise.all([
      MediaFile.aggregate([
        { $match: baseFilter },
        { $sort: { captureDate: -1 } },
        {
          $group: {
            _id: {
              year: { $year: '$captureDate' },
              month: { $month: '$captureDate' },
            },
            count: { $sum: 1 },
            imageCount: { $sum: { $cond: [{ $eq: ['$mediaType', 'image'] }, 1, 0] } },
            videoCount: { $sum: { $cond: [{ $eq: ['$mediaType', 'video'] }, 1, 0] } },
            coverMediaId: { $first: '$_id' },
          },
        },
        { $sort: { '_id.year': -1, '_id.month': 1 } },
      ]),
      MediaFile.aggregate([
        { $match: { ...baseFilter, 'gps.city': { $nin: [null, ''] } } },
        {
          $group: {
            _id: { year: { $year: '$captureDate' }, city: '$gps.city' },
            count: { $sum: 1 },
          },
        },
        { $sort: { '_id.year': -1, count: -1 } },
      ]),
      MediaFile.aggregate([
        { $match: { ...baseFilter, 'camera.model': { $nin: [null, ''] } } },
        {
          $group: {
            _id: { year: { $year: '$captureDate' }, model: '$camera.model' },
            count: { $sum: 1 },
          },
        },
        { $sort: { '_id.year': -1, count: -1 } },
      ]),
      MediaFile.aggregate([
        { $match: baseFilter },
        {
          $group: {
            _id: null,
            totalItems: { $sum: 1 },
            firstCaptureDate: { $min: '$captureDate' },
            latestCaptureDate: { $max: '$captureDate' },
          },
        },
      ]),
      MediaFile.find({
        ...baseFilter,
        $expr: {
          $and: [
            { $eq: [{ $month: '$captureDate' }, targetMonth] },
            { $eq: [{ $dayOfMonth: '$captureDate' }, targetDay] },
          ],
        },
      })
        .select(MEDIA_LIST_PROJECTION)
        .sort({ captureDate: -1 })
        .limit(36)
        .lean(),
    ]);

    type YearBucket = {
      year: number;
      total: number;
      imageCount: number;
      videoCount: number;
      monthsMap: Map<
        number,
        {
          count: number;
          imageCount: number;
          videoCount: number;
          coverMediaId?: mongoose.Types.ObjectId;
        }
      >;
    };

    const yearBuckets = new Map<number, YearBucket>();
    const allMonthCoverIds: mongoose.Types.ObjectId[] = [];
    for (const row of yearMonthAgg as {
      _id: { year: number; month: number };
      count: number;
      imageCount: number;
      videoCount: number;
      coverMediaId?: mongoose.Types.ObjectId;
    }[]) {
      const yr = row._id.year;
      if (!yr) continue;
      let bucket = yearBuckets.get(yr);
      if (!bucket) {
        bucket = { year: yr, total: 0, imageCount: 0, videoCount: 0, monthsMap: new Map() };
        yearBuckets.set(yr, bucket);
      }
      bucket.total += row.count;
      bucket.imageCount += row.imageCount;
      bucket.videoCount += row.videoCount;
      bucket.monthsMap.set(row._id.month, {
        count: row.count,
        imageCount: row.imageCount,
        videoCount: row.videoCount,
        coverMediaId: row.coverMediaId,
      });
      if (row.coverMediaId) {
        allMonthCoverIds.push(row.coverMediaId);
      }
    }

    const sortedYearNums = Array.from(yearBuckets.keys()).sort((a, b) => b - a);

    const citiesByYear = new Map<number, { name: string; count: number }[]>();
    for (const row of cityAgg as { _id: { year: number; city: string }; count: number }[]) {
      const list = citiesByYear.get(row._id.year) || [];
      if (list.length < 4) {
        list.push({ name: row._id.city, count: row.count });
        citiesByYear.set(row._id.year, list);
      }
    }

    const camerasByYear = new Map<number, { name: string; count: number }[]>();
    for (const row of cameraAgg as { _id: { year: number; model: string }; count: number }[]) {
      const list = camerasByYear.get(row._id.year) || [];
      if (list.length < 3) {
        list.push({ name: row._id.model, count: row.count });
        camerasByYear.set(row._id.year, list);
      }
    }

    // Fetch highlights only for years with < 6 monthly covers, and samples only for years active in targetMonth
    const cappedYears = sortedYearNums.slice(0, 20);
    const [yearHighlightsList, monthSamplesList, monthTopCityList, monthCoverDocs, nearbyDocs] =
      await Promise.all([
        Promise.all(
          cappedYears.map((yr) =>
            (yearBuckets.get(yr)?.monthsMap.size ?? 0) >= 6
              ? Promise.resolve([])
              : MediaFile.find({
                  ...baseFilter,
                  captureDate: {
                    $gte: new Date(Date.UTC(yr, 0, 1, 0, 0, 0)),
                    $lt: new Date(Date.UTC(yr + 1, 0, 1, 0, 0, 0)),
                  },
                })
                  .select(MEDIA_LIST_PROJECTION)
                  .sort({ captureDate: -1 })
                  .limit(6)
                  .lean(),
          ),
        ),
        Promise.all(
          cappedYears.map((yr) =>
            !yearBuckets.get(yr)?.monthsMap.has(targetMonth)
              ? Promise.resolve([])
              : MediaFile.find({
                  ...baseFilter,
                  captureDate: {
                    $gte: new Date(Date.UTC(yr, targetMonth - 1, 1, 0, 0, 0)),
                    $lt: new Date(Date.UTC(yr, targetMonth, 1, 0, 0, 0)),
                  },
                })
                  .select(MEDIA_LIST_PROJECTION)
                  .sort({ captureDate: -1 })
                  .limit(4)
                  .lean(),
          ),
        ),
        MediaFile.aggregate([
          {
            $match: {
              ...baseFilter,
              'gps.city': { $nin: [null, ''] },
              $expr: { $eq: [{ $month: '$captureDate' }, targetMonth] },
            },
          },
          {
            $group: {
              _id: { year: { $year: '$captureDate' }, city: '$gps.city' },
              count: { $sum: 1 },
            },
          },
          { $sort: { '_id.year': -1, count: -1 } },
        ]),
        allMonthCoverIds.length > 0
          ? MediaFile.find({ _id: { $in: allMonthCoverIds } })
              .select(MEDIA_LIST_PROJECTION)
              .lean()
          : Promise.resolve([]),
        onThisDayDocs.length === 0
          ? MediaFile.find({
              ...baseFilter,
              $expr: {
                $and: [
                  { $eq: [{ $month: '$captureDate' }, targetMonth] },
                  { $lte: [{ $abs: { $subtract: [{ $dayOfMonth: '$captureDate' }, targetDay] } }, 4] },
                ],
              },
            })
              .select(MEDIA_LIST_PROJECTION)
              .sort({ captureDate: -1 })
              .limit(24)
              .lean()
          : Promise.resolve([]),
      ]);

    const monthCoverById = new Map(monthCoverDocs.map((d) => [String(d._id), d]));

    const monthTopCityMap = new Map<number, string>();
    for (const row of monthTopCityList as { _id: { year: number; city: string } }[]) {
      if (!monthTopCityMap.has(row._id.year)) {
        monthTopCityMap.set(row._id.year, row._id.city);
      }
    }

    const years = sortedYearNums.map((yr, idx) => {
      const bucket = yearBuckets.get(yr)!;
      const months = Array.from({ length: 12 }, (_, i) => {
        const m = i + 1;
        const stats = bucket.monthsMap.get(m);
        return {
          month: m,
          count: stats?.count ?? 0,
          imageCount: stats?.imageCount ?? 0,
          videoCount: stats?.videoCount ?? 0,
          coverMediaId: stats?.coverMediaId ? String(stats.coverMediaId) : undefined,
        };
      });
      const busiest = months.reduce<{ month: number; count: number } | null>(
        (best, cur) => (cur.count > (best?.count ?? 0) ? { month: cur.month, count: cur.count } : best),
        null,
      );

      // Prefer 1 representative memory per active month across the year so the collage shows growth through the year
      const seasonalPicks = months
        .filter((m) => m.coverMediaId)
        .map((m) => monthCoverById.get(m.coverMediaId!))
        .filter((d): d is NonNullable<typeof d> => Boolean(d));
      const fallbackPicks = yearHighlightsList[idx] || [];
      const mergedMap = new Map<string, (typeof fallbackPicks)[number]>();
      for (const d of [...seasonalPicks, ...fallbackPicks]) {
        if (mergedMap.size >= 8) break;
        if (!mergedMap.has(String(d._id))) {
          mergedMap.set(String(d._id), d);
        }
      }
      const rawHighlights = Array.from(mergedMap.values());

      return {
        year: yr,
        total: bucket.total,
        imageCount: bucket.imageCount,
        videoCount: bucket.videoCount,
        months,
        busiestMonth: busiest,
        topCities: citiesByYear.get(yr) || [],
        topCameras: camerasByYear.get(yr) || [],
        highlights: rawHighlights.map((doc) => serializeMedia(doc, favoriteSet, folderNameMap)),
      };
    });

    // Build chronological (oldest -> newest) comparison for targetMonth across all years
    const chronoYears = [...cappedYears].sort((a, b) => a - b);
    const sampleMapByYear = new Map<number, ReturnType<typeof serializeMedia>[]>();
    cappedYears.forEach((yr, idx) => {
      sampleMapByYear.set(
        yr,
        (monthSamplesList[idx] || []).map((doc) => serializeMedia(doc, favoriteSet, folderNameMap)),
      );
    });

    const monthComparisonEntries = chronoYears.map((yr, idx) => {
      const bucket = yearBuckets.get(yr)!;
      const mStats = bucket.monthsMap.get(targetMonth) ?? {
        count: 0,
        imageCount: 0,
        videoCount: 0,
      };
      const prevYear = idx > 0 ? chronoYears[idx - 1] : undefined;
      const prevStats = prevYear !== undefined ? yearBuckets.get(prevYear)?.monthsMap.get(targetMonth) : undefined;
      const prevCount = prevStats?.count ?? 0;
      const deltaFromPrevYear = prevYear !== undefined ? mStats.count - prevCount : null;
      const deltaPercent =
        prevYear !== undefined && prevCount > 0
          ? Math.round(((mStats.count - prevCount) / prevCount) * 100)
          : null;

      return {
        year: yr,
        count: mStats.count,
        imageCount: mStats.imageCount,
        videoCount: mStats.videoCount,
        deltaFromPrevYear,
        deltaPercent,
        topCity: monthTopCityMap.get(yr) || null,
        sampleItems: sampleMapByYear.get(yr) || [],
      };
    });

    // Group "On This Day" (or nearby week if exact day has none) memories by year
    const sourceFlashbacks = onThisDayDocs.length > 0 ? onThisDayDocs : nearbyDocs;
    const isExactDayMatch = onThisDayDocs.length > 0;
    const onThisDayByYear = new Map<number, ReturnType<typeof serializeMedia>[]>();
    for (const doc of sourceFlashbacks) {
      const yr = new Date(doc.captureDate).getUTCFullYear();
      const list = onThisDayByYear.get(yr) || [];
      if (list.length < 8) {
        list.push(serializeMedia(doc, favoriteSet, folderNameMap));
        onThisDayByYear.set(yr, list);
      }
    }
    const onThisDayGroups = Array.from(onThisDayByYear.entries())
      .sort((a, b) => b[0] - a[0])
      .map(([yr, items]) => ({ year: yr, count: items.length, items }));

    const rangeStats = dateRangeAgg[0] as
      | { totalItems: number; firstCaptureDate?: Date; latestCaptureDate?: Date }
      | undefined;

    res.json({
      summary: {
        totalItems: rangeStats?.totalItems ?? 0,
        yearsCount: sortedYearNums.length,
        firstCaptureDate: rangeStats?.firstCaptureDate ?? null,
        latestCaptureDate: rangeStats?.latestCaptureDate ?? null,
      },
      years,
      monthComparison: {
        month: targetMonth,
        entries: monthComparisonEntries,
      },
      onThisDay: {
        month: targetMonth,
        day: targetDay,
        isExactDay: isExactDayMatch,
        groups: onThisDayGroups,
      },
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
