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

describe('Collaborative Spaces & Shared Folders', () => {
  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 30_000 } });
    await mongoose.connect(mongod.getUri());
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
  });

  beforeEach(async () => {
    for (const key of Object.keys(mongoose.connection.collections)) {
      await mongoose.connection.collections[key].deleteMany({});
    }
  });

  it('shares folders and nested media via Space invites while keeping private folders strictly isolated', async () => {
    const agent1 = request.agent(app);
    const agent2 = request.agent(app);

    const reg1 = await agent1.post('/api/auth/register').send({
      displayName: 'Person 1',
      email: 'p1@example.com',
      password: 'Password123!',
    });
    const csrf1 = extractCookieValue(
      reg1.headers['set-cookie'] as unknown as string[],
      'drivelens_csrf',
    )!;

    const reg2 = await agent2.post('/api/auth/register').send({
      displayName: 'Person 2',
      email: 'p2@example.com',
      password: 'Password123!',
    });
    const csrf2 = extractCookieValue(
      reg2.headers['set-cookie'] as unknown as string[],
      'drivelens_csrf',
    )!;

    const user1 = await User.findOne({ email: 'p1@example.com' });
    const acc1 = await GoogleAccount.create({
      userId: user1!._id,
      googleUserId: 'g-p1',
      email: 'p1@gmail.com',
      displayName: 'P1 Drive',
      encryptedRefreshToken: encryptToken('tok1'),
      status: 'active',
    });

    const sharedFolder = await LinkedFolder.create({
      userId: user1!._id,
      googleAccountId: acc1._id,
      driveFolderId: 'drv-shared-root',
      driveFolderName: 'Trip Root',
      displayLabel: 'Trip Root',
    });
    const privateFolder = await LinkedFolder.create({
      userId: user1!._id,
      googleAccountId: acc1._id,
      driveFolderId: 'drv-private',
      driveFolderName: 'Private Docs',
      displayLabel: 'Private Docs',
    });

    const sharedPhoto = await MediaFile.create({
      userId: user1!._id,
      googleAccountId: acc1._id,
      driveFileId: 'img-in-subfolder',
      fileName: 'beach.jpg',
      mimeType: 'image/jpeg',
      mediaType: 'image',
      fileExtension: 'jpg',
      captureDate: new Date('2026-01-10T10:00:00Z'),
      captureDateSource: 'EXIF_DateTimeOriginal',
      folderIds: [sharedFolder._id],
    });

    const privatePhoto = await MediaFile.create({
      userId: user1!._id,
      googleAccountId: acc1._id,
      driveFileId: 'img-private',
      fileName: 'secret.jpg',
      mimeType: 'image/jpeg',
      mediaType: 'image',
      fileExtension: 'jpg',
      captureDate: new Date('2026-01-11T10:00:00Z'),
      captureDateSource: 'EXIF_DateTimeOriginal',
      folderIds: [privateFolder._id],
    });

    // Person 1 creates a Collaborative Space and marks sharedFolder as shared in it
    const spaceRes = await agent1
      .post('/api/spaces')
      .set('X-CSRF-Token', csrf1)
      .send({ name: 'Goa Trip', description: 'Shared trip photos' });
    expect(spaceRes.status).toBe(201);
    const spaceId = spaceRes.body.space.id;

    const shareFolderRes = await agent1
      .patch(`/api/folders/${sharedFolder._id}`)
      .set('X-CSRF-Token', csrf1)
      .send({ spaceId });
    expect(shareFolderRes.status).toBe(200);
    expect(shareFolderRes.body.folder.spaceId).toBe(spaceId);

    // Invite Person 2 as contributor
    const inviteRes = await agent1
      .post(`/api/spaces/${spaceId}/invite`)
      .set('X-CSRF-Token', csrf1)
      .send({ email: 'p2@example.com', role: 'contributor' });
    expect(inviteRes.status).toBe(201);

    // Before accepting, Person 2 cannot access the space or shared photo
    const beforeTimeline = await agent2.get(`/api/media/timeline?spaceId=${spaceId}`);
    expect(beforeTimeline.status).toBe(404);
    const beforePhoto = await agent2.get(`/api/media/${sharedPhoto._id}`);
    expect(beforePhoto.status).toBe(404);

    // Person 2 sees pending invite and accepts it
    const p2Spaces = await agent2.get('/api/spaces');
    expect(p2Spaces.body.pendingInvites).toHaveLength(1);
    const inviteId = p2Spaces.body.pendingInvites[0].id;

    const acceptRes = await agent2
      .post(`/api/spaces/invites/${inviteId}/respond`)
      .set('X-CSRF-Token', csrf2)
      .send({ action: 'accept' });
    expect(acceptRes.status).toBe(200);

    // Person 2 now sees sharedPhoto in Space timeline and single-media endpoint
    const spaceTimeline = await agent2.get(`/api/media/timeline?spaceId=${spaceId}`);
    expect(spaceTimeline.status).toBe(200);
    expect(spaceTimeline.body.items).toHaveLength(1);
    expect(spaceTimeline.body.items[0].fileName).toBe('beach.jpg');

    const p2ReadShared = await agent2.get(`/api/media/${sharedPhoto._id}?spaceId=${spaceId}`);
    expect(p2ReadShared.status).toBe(200);

    // Person 2 STILL cannot access Person 1's private folder or privatePhoto
    const p2Personal = await agent2.get('/api/media/timeline');
    expect(p2Personal.body.items).toHaveLength(0);
    const p2ReadPrivate = await agent2.get(`/api/media/${privatePhoto._id}`);
    expect(p2ReadPrivate.status).toBe(404);

    // Person 1 switches sharedFolder back to Private -> Person 2 immediately loses access
    await agent1
      .patch(`/api/folders/${sharedFolder._id}`)
      .set('X-CSRF-Token', csrf1)
      .send({ spaceId: null });

    const afterUnshare = await agent2.get(`/api/media/${sharedPhoto._id}`);
    expect(afterUnshare.status).toBe(404);
  });
});
