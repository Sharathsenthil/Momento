import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { GoogleAccount } from '../src/models/GoogleAccount.js';
import { LinkedFolder } from '../src/models/LinkedFolder.js';
import { MediaFile } from '../src/models/MediaFile.js';
import { User } from '../src/models/User.js';
import { encryptToken } from '../src/utils/crypto.js';

let mongod: MongoMemoryServer;
const app = createApp();

function extractCookieValue(setCookies: string[] | undefined, name: string): string | undefined {
  if (!setCookies) return undefined;
  const match = setCookies.find((c) => c.startsWith(`${name}=`));
  return match ? match.split(';')[0].slice(name.length + 1) : undefined;
}

describe('Phases 4–6 — Timeline, Search, Albums, Favorites, Locations & Sync Status', () => {
  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 30_000 } });
    await mongoose.connect(mongod.getUri());
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongod.stop();
  });

  beforeEach(async () => {
    for (const key of Object.keys(mongoose.connection.collections)) {
      await mongoose.connection.collections[key].deleteMany({});
    }
  });

  it('supports timeline, multi-facet search, favorites, albums, locations & user isolation', async () => {
    const agentA = request.agent(app);
    const agentB = request.agent(app);

    const regA = await agentA.post('/api/auth/register').send({
      displayName: 'Sharath',
      email: 'galleryA@example.com',
      password: 'Password123!',
    });
    const csrfA = extractCookieValue(
      regA.headers['set-cookie'] as unknown as string[],
      'drivelens_csrf',
    )!;

    await agentB.post('/api/auth/register').send({
      displayName: 'User B',
      email: 'galleryB@example.com',
      password: 'Password123!',
    });

    const userA = await User.findOne({ email: 'galleryA@example.com' });
    const accA = await GoogleAccount.create({
      userId: userA!._id,
      googleUserId: 'ga-1',
      email: 'a@gmail.com',
      displayName: 'A',
      encryptedRefreshToken: encryptToken('tok'),
      status: 'active',
    });

    const folderA = await LinkedFolder.create({
      userId: userA!._id,
      googleAccountId: accA._id,
      driveFolderId: 'df-1',
      driveFolderName: 'Travel Photos',
      displayLabel: 'Travel Photos',
    });

    const m1 = await MediaFile.create({
      userId: userA!._id,
      googleAccountId: accA._id,
      driveFileId: 'file-1',
      fileName: 'IMG_BLR.jpg',
      mimeType: 'image/jpeg',
      mediaType: 'image',
      fileExtension: 'jpg',
      fileSize: 2500000,
      captureDate: new Date('2025-06-15T10:45:00Z'),
      captureDateSource: 'EXIF_DateTimeOriginal',
      isDateEstimated: false,
      width: 4032,
      height: 3024,
      camera: { make: 'Apple', model: 'iPhone 17' },
      gps: {
        latitude: 12.9716,
        longitude: 77.5946,
        country: 'India',
        city: 'Bangalore',
        locationName: 'Bangalore',
      },
      folderIds: [folderA._id],
    });

    const m2 = await MediaFile.create({
      userId: userA!._id,
      googleAccountId: accA._id,
      driveFileId: 'file-2',
      fileName: 'VID_2024.mp4',
      mimeType: 'video/mp4',
      mediaType: 'video',
      fileExtension: 'mp4',
      fileSize: 12000000,
      durationSeconds: 18,
      captureDate: new Date('2024-02-10T15:00:00Z'),
      captureDateSource: 'Video_CreationTime',
      isDateEstimated: false,
      folderIds: [folderA._id],
    });

    // Timeline returns both items + year/month nav
    const tlRes = await agentA.get('/api/media/timeline');
    expect(tlRes.status).toBe(200);
    expect(tlRes.body.items).toHaveLength(2);
    expect(tlRes.body.timelineNav).toHaveLength(2);

    // Search by city + camera model
    const searchRes = await agentA.get('/api/media/search?location=Bangalore&cameraModel=iPhone%2017');
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.items).toHaveLength(1);
    expect(searchRes.body.items[0].fileName).toBe('IMG_BLR.jpg');

    // Videos search
    const vidSearch = await agentA.get('/api/media/search?mediaType=video&year=2024');
    expect(vidSearch.status).toBe(200);
    expect(vidSearch.body.items).toHaveLength(1);
    expect(vidSearch.body.items[0].fileName).toBe('VID_2024.mp4');

    // Toggle favorite
    const favRes = await agentA
      .post(`/api/favorites/${m1._id}/toggle`)
      .set('X-CSRF-Token', csrfA);
    expect(favRes.status).toBe(200);
    expect(favRes.body.isFavorite).toBe(true);

    // Locations view excludes m2 (no GPS) and returns m1
    const locRes = await agentA.get('/api/media/locations');
    expect(locRes.status).toBe(200);
    expect(locRes.body.items).toHaveLength(1);
    expect(locRes.body.locationGroups[0].city).toBe('Bangalore');

    // Albums CRUD + add + reorder
    const albRes = await agentA
      .post('/api/albums')
      .set('X-CSRF-Token', csrfA)
      .send({ title: 'Trips', description: 'India trips' });
    expect(albRes.status).toBe(201);
    const albumId = albRes.body.album.id;

    await agentA
      .post(`/api/albums/${albumId}/items`)
      .set('X-CSRF-Token', csrfA)
      .send({ mediaIds: [String(m1._id), String(m2._id)] });

    await agentA
      .patch(`/api/albums/${albumId}/reorder`)
      .set('X-CSRF-Token', csrfA)
      .send({ mediaIds: [String(m2._id), String(m1._id)] });

    const albDetail = await agentA.get(`/api/albums/${albumId}`);
    expect(albDetail.status).toBe(200);
    expect(albDetail.body.items.map((i: { id: string }) => i.id)).toEqual([
      String(m2._id),
      String(m1._id),
    ]);

    // User B cannot see User A's media, albums, or locations
    const bTimeline = await agentB.get('/api/media/timeline');
    expect(bTimeline.body.items).toHaveLength(0);
    const bMedia = await agentB.get(`/api/media/${m1._id}`);
    expect(bMedia.status).toBe(404);
    const bAlbum = await agentB.get(`/api/albums/${albumId}`);
    expect(bAlbum.status).toBe(404);

    // Sync status endpoint works
    const syncStatus = await agentA.get('/api/sync/status');
    expect(syncStatus.status).toBe(200);
    expect(syncStatus.body.folders).toHaveLength(1);
  });
});
