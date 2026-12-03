import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { createApp } from '../src/app.js';
import { Album } from '../src/models/Album.js';
import { AlbumItem } from '../src/models/AlbumItem.js';
import { GoogleAccount } from '../src/models/GoogleAccount.js';
import { LinkedFolder } from '../src/models/LinkedFolder.js';
import { MediaFile } from '../src/models/MediaFile.js';
import { SyncJob } from '../src/models/SyncJob.js';
import { User } from '../src/models/User.js';
import { encryptToken } from '../src/utils/crypto.js';
import { runIncrementalAccountSync, runInitialFolderSync } from '../src/workers/syncWorker.js';

const { driveMockState } = vi.hoisted(() => ({
  driveMockState: {
    childrenByParent: new Map<string, Array<Record<string, unknown>>>(),
    changes: [] as Array<Record<string, unknown>>,
    sampleJpegBuffer: Buffer.alloc(0),
  },
}));

vi.mock('../src/services/driveClient.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/services/driveClient.js')>();
  return {
    ...original,
    getDriveClientForAccount: vi.fn(async () => ({
      oauth2Client: {},
      drive: {
        changes: {
          getStartPageToken: vi.fn(async () => ({ data: { startPageToken: 'tok-1' } })),
          list: vi.fn(async () => ({
            data: {
              changes: driveMockState.changes,
              newStartPageToken: 'tok-2',
            },
          })),
        },
        files: {
          list: vi.fn(async ({ q }: { q: string }) => {
            const match = q.match(/'([^']+)' in parents/);
            const parentId = match ? match[1] : '';
            return {
              data: {
                files: driveMockState.childrenByParent.get(parentId) || [],
              },
            };
          }),
          get: vi.fn(async () => ({
            data: Readable.from(driveMockState.sampleJpegBuffer),
          })),
        },
      },
    })),
  };
});

let mongod: MongoMemoryServer;
const app = createApp();

function extractCookieValue(setCookies: string[] | undefined, name: string): string | undefined {
  if (!setCookies) return undefined;
  const match = setCookies.find((c) => c.startsWith(`${name}=`));
  return match ? match.split(';')[0].slice(name.length + 1) : undefined;
}

describe('Auto-synced first-level subfolder albums', () => {
  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    driveMockState.sampleJpegBuffer = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 20, g: 120, b: 220 } },
    })
      .jpeg()
      .toBuffer();

    mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 30_000 } });
    await mongoose.connect(mongod.getUri());
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongod.stop();
    // Clean any test thumbnails/tmp files created by syncWorker
    await fs.promises.rm(path.resolve('./cache'), { recursive: true, force: true }).catch(() => undefined);
    await fs.promises.rm(path.resolve('./tmp'), { recursive: true, force: true }).catch(() => undefined);
  });

  beforeEach(async () => {
    driveMockState.childrenByParent.clear();
    driveMockState.changes = [];
    for (const key of Object.keys(mongoose.connection.collections)) {
      await mongoose.connection.collections[key].deleteMany({});
    }
  });

  it('creates albums for 1st-level subfolders, handles incremental moves/renames, space sharing, and unlink cleanup', async () => {
    const agent = request.agent(app);
    const reg = await agent.post('/api/auth/register').send({
      displayName: 'Album User',
      email: 'autoalbum@example.com',
      password: 'Password123!',
    });
    const csrf = extractCookieValue(
      reg.headers['set-cookie'] as unknown as string[],
      'drivelens_csrf',
    )!;

    const user = (await User.findOne({ email: 'autoalbum@example.com' }))!;
    const account = await GoogleAccount.create({
      userId: user._id,
      googleUserId: 'g-auto-1',
      email: 'auto@gmail.com',
      displayName: 'Auto Drive',
      encryptedRefreshToken: encryptToken('tok'),
      status: 'active',
    });

    const folder = await LinkedFolder.create({
      userId: user._id,
      googleAccountId: account._id,
      driveFolderId: 'drv-root',
      driveFolderName: 'All Grouped Photos',
      displayLabel: 'All Grouped Photos',
    });

    // Root has: 1 root photo, 1st-level 'Trips' (with nested 'Day 1'), 1st-level 'Family', and empty 'EmptyDocs'
    driveMockState.childrenByParent.set('drv-root', [
      {
        id: 'img-root',
        name: 'root.jpg',
        mimeType: 'image/jpeg',
        size: '1024',
        md5Checksum: 'md5-root',
        createdTime: '2025-01-01T10:00:00Z',
        modifiedTime: '2025-01-01T10:00:00Z',
        parents: ['drv-root'],
      },
      {
        id: 'sub-trips',
        name: 'Trips',
        mimeType: 'application/vnd.google-apps.folder',
        parents: ['drv-root'],
      },
      {
        id: 'sub-family',
        name: 'Family',
        mimeType: 'application/vnd.google-apps.folder',
        parents: ['drv-root'],
      },
      {
        id: 'sub-empty',
        name: 'EmptyDocs',
        mimeType: 'application/vnd.google-apps.folder',
        parents: ['drv-root'],
      },
    ]);

    driveMockState.childrenByParent.set('sub-trips', [
      {
        id: 'img-trip-1',
        name: 'beach.jpg',
        mimeType: 'image/jpeg',
        size: '1024',
        md5Checksum: 'md5-trip1',
        createdTime: '2025-02-01T10:00:00Z',
        modifiedTime: '2025-02-01T10:00:00Z',
        parents: ['sub-trips'],
      },
      {
        id: 'sub-trips-day1',
        name: 'Day 1',
        mimeType: 'application/vnd.google-apps.folder',
        parents: ['sub-trips'],
      },
    ]);

    driveMockState.childrenByParent.set('sub-trips-day1', [
      {
        id: 'img-trip-day1',
        name: 'sunset.jpg',
        mimeType: 'image/jpeg',
        size: '1024',
        md5Checksum: 'md5-trip2',
        createdTime: '2025-02-02T10:00:00Z',
        modifiedTime: '2025-02-02T10:00:00Z',
        parents: ['sub-trips-day1'],
      },
    ]);

    driveMockState.childrenByParent.set('sub-family', [
      {
        id: 'img-family-1',
        name: 'dinner.jpg',
        mimeType: 'image/jpeg',
        size: '1024',
        md5Checksum: 'md5-fam1',
        createdTime: '2025-03-01T10:00:00Z',
        modifiedTime: '2025-03-01T10:00:00Z',
        parents: ['sub-family'],
      },
    ]);

    driveMockState.childrenByParent.set('sub-empty', []);

    const initialJob = await SyncJob.create({
      userId: user._id,
      googleAccountId: account._id,
      linkedFolderId: folder._id,
      type: 'initial',
      status: 'running',
    });

    await runInitialFolderSync(account, folder, initialJob);

    // Also create a manual album to ensure auto-album cleanup never touches manual albums
    const manualAlbumRes = await agent
      .post('/api/albums')
      .set('X-CSRF-Token', csrf)
      .send({ title: 'Manual Favorites' });
    expect(manualAlbumRes.status).toBe(201);

    const albumsRes = await agent.get('/api/albums');
    expect(albumsRes.status).toBe(200);
    const titles = albumsRes.body.albums.map((a: { title: string }) => a.title).sort();
    expect(titles).toEqual(['Family', 'Manual Favorites', 'Trips']);

    const tripsAlbum = albumsRes.body.albums.find((a: { title: string }) => a.title === 'Trips');
    const familyAlbum = albumsRes.body.albums.find((a: { title: string }) => a.title === 'Family');
    expect(tripsAlbum.isAutoSynced).toBe(true);
    expect(tripsAlbum.itemCount).toBe(2); // beach.jpg + nested Day 1/sunset.jpg
    expect(familyAlbum.isAutoSynced).toBe(true);
    expect(familyAlbum.itemCount).toBe(1);

    // All 4 photos are indexed under the single LinkedFolder
    expect(await MediaFile.countDocuments({ userId: user._id, folderIds: folder._id })).toBe(4);

    // Incremental sync: rename 'Family' -> 'Family Moments', create new 1st-level 'Pets' + photo, move 'beach.jpg' to 'Family'
    const freshAccount = (await GoogleAccount.findById(account._id))!;
    const freshFolder = (await LinkedFolder.findById(folder._id))!;

    driveMockState.changes = [
      {
        fileId: 'sub-family',
        file: {
          id: 'sub-family',
          name: 'Family Moments',
          mimeType: 'application/vnd.google-apps.folder',
          parents: ['drv-root'],
        },
      },
      {
        fileId: 'sub-pets',
        file: {
          id: 'sub-pets',
          name: 'Pets',
          mimeType: 'application/vnd.google-apps.folder',
          parents: ['drv-root'],
        },
      },
      {
        fileId: 'img-pet-1',
        file: {
          id: 'img-pet-1',
          name: 'dog.jpg',
          mimeType: 'image/jpeg',
          size: '1024',
          md5Checksum: 'md5-pet1',
          createdTime: '2025-04-01T10:00:00Z',
          modifiedTime: '2025-04-01T10:00:00Z',
          parents: ['sub-pets'],
        },
      },
      {
        fileId: 'img-trip-1',
        file: {
          id: 'img-trip-1',
          name: 'beach.jpg',
          mimeType: 'image/jpeg',
          size: '1024',
          md5Checksum: 'md5-trip1',
          createdTime: '2025-02-01T10:00:00Z',
          modifiedTime: '2025-02-01T10:00:00Z',
          parents: ['sub-family'],
        },
      },
    ];

    const incJob = await SyncJob.create({
      userId: user._id,
      googleAccountId: account._id,
      type: 'incremental',
      status: 'running',
    });
    await runIncrementalAccountSync(freshAccount, [freshFolder], incJob);

    const afterIncAlbums = await agent.get('/api/albums');
    const byTitle = new Map<string, { id: string; itemCount: number; isAutoSynced: boolean }>(
      afterIncAlbums.body.albums.map(
        (a: { id: string; title: string; itemCount: number; isAutoSynced: boolean }) => [a.title, a],
      ),
    );
    expect(byTitle.get('Family Moments')?.itemCount).toBe(2);
    expect(byTitle.get('Trips')?.itemCount).toBe(1);
    expect(byTitle.get('Pets')?.itemCount).toBe(1);
    expect(byTitle.has('Family')).toBe(false);

    // Sharing the LinkedFolder in a Space propagates spaceId to auto-synced albums
    const spaceRes = await agent
      .post('/api/spaces')
      .set('X-CSRF-Token', csrf)
      .send({ name: 'Shared Memories' });
    const spaceId = spaceRes.body.space.id;

    await agent
      .patch(`/api/folders/${folder._id}`)
      .set('X-CSRF-Token', csrf)
      .send({ spaceId });

    const spaceAlbums = await agent.get(`/api/albums?spaceId=${spaceId}`);
    expect(spaceAlbums.status).toBe(200);
    expect(spaceAlbums.body.albums).toHaveLength(3);

    // Unlinking the folder deletes its auto-synced albums, leaving the manual album intact
    const delRes = await agent
      .delete(`/api/folders/${folder._id}`)
      .set('X-CSRF-Token', csrf);
    expect(delRes.status).toBe(200);

    const remainingAlbums = await Album.find({ userId: user._id }).lean();
    expect(remainingAlbums).toHaveLength(1);
    expect(remainingAlbums[0].title).toBe('Manual Favorites');
    expect(await AlbumItem.countDocuments({ userId: user._id })).toBe(0);
  });
});
