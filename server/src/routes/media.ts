import mongoose, { type FilterQuery } from 'mongoose';
import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/security.js';
import { Favorite } from '../models/Favorite.js';
import { MediaFile, type IMediaFile } from '../models/MediaFile.js';
import { canUserAccessMedia, resolveMediaScope } from '../services/spaceAccess.js';

const router = Router();
router.use(requireAuth);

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

    const sortSpec: Record<string, 1 | -1> =
      view === 'recently-added'
        ? { indexedAt: -1, _id: -1 }
        : { captureDate: sortDir, _id: sortDir };

    // Fetch limit + 1 so page > 1 avoids an extra countDocuments & full-library aggregation
    const [rawItems, totalCount, yearMonthAgg] = await Promise.all([
      MediaFile.find(filter)
        .sort(sortSpec)
        .skip((page - 1) * limit)
        .limit(limit + 1)
        .lean(),
      page === 1 ? MediaFile.countDocuments(filter) : Promise.resolve(undefined),
      page === 1
        ? MediaFile.aggregate([
            { $match: baseFilter },
            {
              $group: {
                _id: {
                  year: { $year: '$captureDate' },
                  month: { $month: '$captureDate' },
                },
                count: { $sum: 1 },
              },
            },
            { $sort: { '_id.year': -1, '_id.month': -1 } },
          ])
        : Promise.resolve(undefined),
    ]);

    const hasMore = rawItems.length > limit;
    const items = hasMore ? rawItems.slice(0, limit) : rawItems;

    let timelineNav: { year: number; total: number; months: { month: number; count: number }[] }[] | undefined;
    if (yearMonthAgg) {
      const yearsMap = new Map<number, { month: number; count: number }[]>();
      for (const row of yearMonthAgg as { _id: { year: number; month: number }; count: number }[]) {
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
