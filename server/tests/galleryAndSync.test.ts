import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { GoogleAccount } from '../src/models/GoogleAccount.js';
import { LinkedFolder } from '../src/models/LinkedFolder.js';
import { MediaFile } from '../src/models/MediaFile.js';
import { SyncJob } from '../src/models/SyncJob.js';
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

    // Memories (On This Day + auto-generated year / month cards)
    const memoriesRes = await agentA.get('/api/media/memories?month=6&day=15');
    expect(memoriesRes.status).toBe(200);
    expect(memoriesRes.body.summary.totalPhotos).toBe(1);
    expect(memoriesRes.body.onThisDay.isExactDay).toBe(true);
    expect(memoriesRes.body.onThisDay.groups).toHaveLength(1);
    expect(memoriesRes.body.onThisDay.groups[0].year).toBe(2025);
    expect(memoriesRes.body.onThisDay.groups[0].items[0].fileName).toBe('IMG_BLR.jpg');
    expect(memoriesRes.body.memories.some((m: { kind: string; year: number }) => m.kind === 'year' && m.year === 2025)).toBe(true);

    const storyRes = await agentA.get('/api/media/memories/items?year=2025');
    expect(storyRes.status).toBe(200);
    expect(storyRes.body.items).toHaveLength(1);
    expect((await agentA.get('/api/media/memories/items?year=abc')).status).toBe(400);

    const bMemories = await agentB.get('/api/media/memories?month=6&day=15');
    expect(bMemories.status).toBe(200);
    expect(bMemories.body.summary.totalPhotos).toBe(0);
    expect(bMemories.body.onThisDay.groups).toHaveLength(0);
    expect(bMemories.body.memories).toHaveLength(0);
    const bStory = await agentB.get('/api/media/memories/items?year=2025');
    expect(bStory.body.items).toHaveLength(0);

    // Sync status endpoint works
    const syncStatus = await agentA.get('/api/sync/status');
    expect(syncStatus.status).toBe(200);
    expect(syncStatus.body.folders).toHaveLength(1);

    // Invalid ObjectIds return clean 404 instead of 500 CastError
    expect((await agentA.get('/api/media/bad-id/thumbnail')).status).toBe(404);
    expect((await agentA.get('/api/media/bad-id/content')).status).toBe(404);
    expect((await agentA.get('/api/folders/browse/bad-id')).status).toBe(404);
    expect((await agentA.delete('/api/folders/bad-id').set('X-CSRF-Token', csrfA)).status).toBe(404);
    expect(
      (await agentA.delete('/api/google-accounts/bad-id').set('X-CSRF-Token', csrfA)).status,
    ).toBe(404);
    expect(
      (await agentA.delete(`/api/albums/${albumId}/items/bad-id`).set('X-CSRF-Token', csrfA)).status,
    ).toBe(404);

    // Malformed search dates do not throw
    expect((await agentA.get('/api/media/search?startDate=not-a-date')).status).toBe(200);

    // Same-host LAN/PWA Origin succeeds on CSRF check, while cross-origin rejects with 403
    const sameHostPost = await agentA
      .post('/api/favorites/' + m2._id + '/toggle')
      .set('Host', '192.168.1.50:5173')
      .set('Origin', 'http://192.168.1.50:5173')
      .set('X-CSRF-Token', csrfA);
    expect(sameHostPost.status).toBe(200);

    const crossOriginPost = await agentA
      .post('/api/favorites/' + m2._id + '/toggle')
      .set('Host', '192.168.1.50:5173')
      .set('Origin', 'https://evil.example')
      .set('X-CSRF-Token', csrfA);
    expect(crossOriginPost.status).toBe(403);

    // Unlinking folder cascades to clear orphaned album items, favorites, and coverMediaId
    const unlinkRes = await agentA
      .delete(`/api/folders/${folderA._id}`)
      .set('X-CSRF-Token', csrfA);
    expect(unlinkRes.status).toBe(200);
    const albumsAfterUnlink = await agentA.get('/api/albums');
    expect(albumsAfterUnlink.status).toBe(200);
    expect(albumsAfterUnlink.body.albums[0].itemCount).toBe(0);
    expect(albumsAfterUnlink.body.albums[0].coverMediaId).toBeUndefined();
    const favsAfterUnlink = await agentA.get('/api/favorites');
    expect(favsAfterUnlink.body.favoriteMediaIds).toHaveLength(0);
  });

  it('paginates and aggregates 5,000+ indexed media records accurately', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/register').send({
      displayName: 'Perf User',
      email: 'perf5000@example.com',
      password: 'Password123!',
    });

    const user = await User.findOne({ email: 'perf5000@example.com' });
    const acc = await GoogleAccount.create({
      userId: user!._id,
      googleUserId: 'ga-perf',
      email: 'perf@gmail.com',
      displayName: 'Perf',
      encryptedRefreshToken: encryptToken('tok'),
      status: 'active',
    });
    const folder = await LinkedFolder.create({
      userId: user!._id,
      googleAccountId: acc._id,
      driveFolderId: 'df-perf',
      driveFolderName: 'Large Library',
      displayLabel: 'Large Library',
    });

    const docs = Array.from({ length: 5000 }, (_, i) => ({
      userId: user!._id,
      googleAccountId: acc._id,
      driveFileId: `perf-file-${i}`,
      fileName: `IMG_${String(i).padStart(5, '0')}.jpg`,
      mimeType: 'image/jpeg',
      mediaType: 'image' as const,
      fileExtension: 'jpg',
      fileSize: 1_500_000,
      captureDate: new Date(Date.UTC(2024, Math.floor(i / 450), (i % 28) + 1, 12, i % 60, 0)),
      captureDateSource: 'EXIF_DateTimeOriginal' as const,
      isDateEstimated: false,
      folderIds: [folder._id],
    }));
    await MediaFile.insertMany(docs, { ordered: false });

    const page1 = await agent.get('/api/media/timeline?page=1&limit=60');
    expect(page1.status).toBe(200);
    expect(page1.body.items).toHaveLength(60);
    expect(page1.body.pagination.total).toBe(5000);
    expect(page1.body.pagination.hasMore).toBe(true);
    expect(page1.body.pagination.nextCursor).toBeTruthy();
    expect(page1.body.timelineNav.length).toBeGreaterThan(0);

    // Cursor-based O(1) pagination returns non-overlapping next batch
    const cursorPage2 = await agent.get(
      `/api/media/timeline?page=2&limit=60&cursor=${encodeURIComponent(page1.body.pagination.nextCursor)}`,
    );
    expect(cursorPage2.status).toBe(200);
    expect(cursorPage2.body.items).toHaveLength(60);
    expect(cursorPage2.body.items[0].id).not.toBe(page1.body.items[59].id);

    const page50 = await agent.get('/api/media/timeline?page=50&limit=60');
    expect(page50.status).toBe(200);
    expect(page50.body.items).toHaveLength(60);
    expect(page50.body.pagination.hasMore).toBe(true);

    const facets = await agent.get('/api/media/facets');
    expect(facets.status).toBe(200);
    expect(facets.body.years).toContain(2024);
  });

  it('prevents duplicate sync requests for already-syncing folders and cleans up jobs on unlink', async () => {
    const agent = request.agent(app);
    const reg = await agent.post('/api/auth/register').send({
      displayName: 'Sync Guard User',
      email: 'syncguard@example.com',
      password: 'Password123!',
    });
    const csrf = extractCookieValue(
      reg.headers['set-cookie'] as unknown as string[],
      'drivelens_csrf',
    )!;

    const user = await User.findOne({ email: 'syncguard@example.com' });
    const acc = await GoogleAccount.create({
      userId: user!._id,
      googleUserId: 'ga-syncguard',
      email: 'syncguard@gmail.com',
      displayName: 'Sync Guard',
      encryptedRefreshToken: encryptToken('tok'),
      status: 'active',
    });

    const folder1 = await LinkedFolder.create({
      userId: user!._id,
      googleAccountId: acc._id,
      driveFolderId: 'df-guard-1',
      driveFolderName: 'Folder One',
      displayLabel: 'Folder One',
    });

    const folder2 = await LinkedFolder.create({
      userId: user!._id,
      googleAccountId: acc._id,
      driveFolderId: 'df-guard-2',
      driveFolderName: 'Folder Two',
      displayLabel: 'Folder Two',
    });

    // Concurrent triggers for the same folder should only enqueue one SyncJob
    const [r1, r2] = await Promise.all([
      agent
        .post('/api/sync/trigger')
        .set('X-CSRF-Token', csrf)
        .send({ folderId: String(folder1._id) }),
      agent
        .post('/api/sync/trigger')
        .set('X-CSRF-Token', csrf)
        .send({ folderId: String(folder1._id) }),
    ]);
    expect(r1.status).toBe(202);
    expect(r2.status).toBe(202);

    const startedCount = [r1.body.started, r2.body.started].filter(Boolean).length;
    expect(startedCount).toBe(1);
    const rejectedBody = r1.body.started ? r2.body : r1.body;
    expect(rejectedBody.alreadySyncing).toBe(true);

    // Syncing all folders while folder1 is queued should only enqueue folder2
    const syncAllRes = await agent
      .post('/api/sync/trigger')
      .set('X-CSRF-Token', csrf)
      .send({});
    expect(syncAllRes.status).toBe(202);
    expect(syncAllRes.body.started).toBe(true);
    expect(syncAllRes.body.jobsCount).toBe(1);
    expect(syncAllRes.body.jobs[0].linkedFolderId).toBe(String(folder2._id));

    // Re-triggering all folders while both are queued returns started: false, alreadySyncing: true
    const dupAllRes = await agent
      .post('/api/sync/trigger')
      .set('X-CSRF-Token', csrf)
      .send({});
    expect(dupAllRes.status).toBe(202);
    expect(dupAllRes.body.started).toBe(false);
    expect(dupAllRes.body.alreadySyncing).toBe(true);

    // Status exposes googleAccountId and linkedFolderId on activeJobs
    const statusRes = await agent.get('/api/sync/status');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.isSyncing).toBe(true);
    expect(statusRes.body.activeJobs).toHaveLength(2);
    expect(statusRes.body.activeJobs[0].googleAccountId).toBe(String(acc._id));

    // Unlinking folder1 deletes its queued SyncJob
    const unlinkRes = await agent
      .delete(`/api/folders/${folder1._id}`)
      .set('X-CSRF-Token', csrf);
    expect(unlinkRes.status).toBe(200);
    const remainingForFolder1 = await SyncJob.countDocuments({ linkedFolderId: folder1._id });
    expect(remainingForFolder1).toBe(0);
    const remainingForFolder2 = await SyncJob.countDocuments({ linkedFolderId: folder2._id });
    expect(remainingForFolder2).toBe(1);
  });
});
