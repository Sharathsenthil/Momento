import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { GoogleAccount } from '../src/models/GoogleAccount.js';
import { LinkedFolder } from '../src/models/LinkedFolder.js';
import { User } from '../src/models/User.js';
import { encryptToken } from '../src/utils/crypto.js';

vi.mock('../src/services/driveClient.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/services/driveClient.js')>();
  return {
    ...original,
    listDriveFolders: vi.fn(async ({ parentId }) => ({
      currentFolder: { id: parentId || 'root', name: 'My Drive', parents: [] },
      folders: [
        { id: 'drv-folder-1', name: 'Personal Photos', parentIds: ['root'] },
        { id: 'drv-folder-2', name: 'Travel Photos', parentIds: ['root'] },
      ],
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

describe('Phase 2 — Multi-Account Google Drive & Folder Management', () => {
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

  it('never exposes encrypted tokens and isolates Drive accounts/folders across users', async () => {
    const agentA = request.agent(app);
    const agentB = request.agent(app);

    const regA = await agentA.post('/api/auth/register').send({
      displayName: 'Sharath',
      email: 'sharath2@example.com',
      password: 'Password123!',
    });
    const csrfA = extractCookieValue(
      regA.headers['set-cookie'] as unknown as string[],
      'drivelens_csrf',
    )!;

    await agentB.post('/api/auth/register').send({
      displayName: 'Other User',
      email: 'other@example.com',
      password: 'Password123!',
    });

    const userA = await User.findOne({ email: 'sharath2@example.com' });
    const acc1 = await GoogleAccount.create({
      userId: userA!._id,
      googleUserId: 'g-1',
      email: 'personal@gmail.com',
      displayName: 'Personal',
      encryptedRefreshToken: encryptToken('secret-refresh-1'),
      encryptedAccessToken: encryptToken('secret-access-1'),
      status: 'active',
    });
    const acc2 = await GoogleAccount.create({
      userId: userA!._id,
      googleUserId: 'g-2',
      email: 'work@gmail.com',
      displayName: 'Work',
      encryptedRefreshToken: encryptToken('secret-refresh-2'),
      status: 'active',
    });

    const listRes = await agentA.get('/api/google-accounts');
    expect(listRes.status).toBe(200);
    expect(listRes.body.accounts).toHaveLength(2);
    expect(JSON.stringify(listRes.body)).not.toContain('encryptedRefreshToken');
    expect(JSON.stringify(listRes.body)).not.toContain('secret-refresh');

    // User B cannot browse or delete User A's Google account
    const bBrowse = await agentB.get(`/api/folders/browse/${acc1._id}`);
    expect(bBrowse.status).toBe(404);

    // User A browses Drive folders
    const browseRes = await agentA.get(`/api/folders/browse/${acc1._id}?parentId=root`);
    expect(browseRes.status).toBe(200);
    expect(browseRes.body.folders).toHaveLength(2);

    // Link multiple folders across accounts
    const linkRes = await agentA
      .post('/api/folders')
      .set('X-CSRF-Token', csrfA)
      .send({
        googleAccountId: String(acc1._id),
        folders: [
          { driveFolderId: 'drv-folder-1', driveFolderName: 'Personal Photos' },
          { driveFolderId: 'drv-folder-2', driveFolderName: 'Travel Photos' },
        ],
      });
    expect(linkRes.status).toBe(201);
    expect(linkRes.body.folders).toHaveLength(2);

    // Rename display label & toggle sync
    const folderId = linkRes.body.folders[0].id;
    const patchRes = await agentA
      .patch(`/api/folders/${folderId}`)
      .set('X-CSRF-Token', csrfA)
      .send({ displayLabel: 'Family Archive', syncEnabled: false });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.folder.displayLabel).toBe('Family Archive');
    expect(patchRes.body.folder.syncEnabled).toBe(false);

    // Disconnect acc1 cascades its linked folders, leaving acc2 intact
    const delAcc = await agentA
      .delete(`/api/google-accounts/${acc1._id}`)
      .set('X-CSRF-Token', csrfA);
    expect(delAcc.status).toBe(200);
    expect(await LinkedFolder.countDocuments({ userId: userA!._id })).toBe(0);
    expect(await GoogleAccount.countDocuments({ userId: userA!._id })).toBe(1);
    expect(await GoogleAccount.findById(acc2._id)).not.toBeNull();
  });
});
