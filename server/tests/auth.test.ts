import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { User } from '../src/models/User.js';
import { GoogleAccount } from '../src/models/GoogleAccount.js';
import { decryptToken, encryptToken } from '../src/utils/crypto.js';

let mongod: MongoMemoryServer;
const app = createApp();

function extractCookieValue(setCookies: string[] | undefined, name: string): string | undefined {
  if (!setCookies) return undefined;
  const match = setCookies.find((c) => c.startsWith(`${name}=`));
  if (!match) return undefined;
  return match.split(';')[0].slice(name.length + 1);
}

describe('Phase 1 — Authentication, Security & Profile Isolation', () => {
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
    const collections = mongoose.connection.collections;
    for (const key of Object.keys(collections)) {
      await collections[key].deleteMany({});
    }
  });

  it('encrypts and decrypts OAuth refresh tokens with AES-256-GCM', () => {
    const secret = '1//0g_sample_refresh_token_secret';
    const encrypted = encryptToken(secret);
    expect(encrypted).not.toContain(secret);
    expect(decryptToken(encrypted)).toBe(secret);
  });

  it('registers, authenticates via HTTP-only cookies, enforces CSRF, and updates profile', async () => {
    const agent = request.agent(app);

    const regRes = await agent.post('/api/auth/register').send({
      displayName: 'Sharath',
      email: 'sharath@example.com',
      password: 'StrongPassword123!',
    });

    expect(regRes.status).toBe(201);
    expect(regRes.body.user.email).toBe('sharath@example.com');
    expect(regRes.body.user.passwordHash).toBeUndefined();

    const setCookies = regRes.headers['set-cookie'] as unknown as string[];
    const csrfToken = extractCookieValue(setCookies, 'drivelens_csrf');
    expect(csrfToken).toBeTruthy();

    // Mutating request without CSRF header must fail with 403
    const badPatch = await agent.patch('/api/profile').send({ displayName: 'Blocked' });
    expect(badPatch.status).toBe(403);

    // Mutating request with matching X-CSRF-Token succeeds
    const goodPatch = await agent
      .patch('/api/profile')
      .set('X-CSRF-Token', csrfToken!)
      .send({
        displayName: 'Sharath K',
        preferences: { theme: 'dark', sortOrder: 'asc' },
      });

    expect(goodPatch.status).toBe(200);
    expect(goodPatch.body.user.displayName).toBe('Sharath K');
    expect(goodPatch.body.user.preferences.theme).toBe('dark');

    // Refresh token rotation
    const refreshRes = await agent.post('/api/auth/refresh');
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.user.email).toBe('sharath@example.com');
  });

  it('isolates profiles and cascades account deletion without affecting other users', async () => {
    const agentA = request.agent(app);
    const agentB = request.agent(app);

    const regA = await agentA.post('/api/auth/register').send({
      displayName: 'User A',
      email: 'a@example.com',
      password: 'PasswordA123!',
    });
    const csrfA = extractCookieValue(
      regA.headers['set-cookie'] as unknown as string[],
      'drivelens_csrf',
    )!;

    await agentB.post('/api/auth/register').send({
      displayName: 'User B',
      email: 'b@example.com',
      password: 'PasswordB123!',
    });

    const userA = await User.findOne({ email: 'a@example.com' });
    const userB = await User.findOne({ email: 'b@example.com' });

    await GoogleAccount.create({
      userId: userA!._id,
      googleUserId: 'g-a',
      email: 'a.drive@gmail.com',
      displayName: 'A Drive',
      encryptedRefreshToken: encryptToken('token-a'),
    });
    await GoogleAccount.create({
      userId: userB!._id,
      googleUserId: 'g-b',
      email: 'b.drive@gmail.com',
      displayName: 'B Drive',
      encryptedRefreshToken: encryptToken('token-b'),
    });

    // User A deletes their own account
    const delRes = await agentA.delete('/api/profile').set('X-CSRF-Token', csrfA);
    expect(delRes.status).toBe(200);

    expect(await User.findById(userA!._id)).toBeNull();
    expect(await GoogleAccount.countDocuments({ userId: userA!._id })).toBe(0);

    // User B remains untouched
    const profB = await agentB.get('/api/profile');
    expect(profB.status).toBe(200);
    expect(profB.body.stats.connectedAccountsCount).toBe(1);
  });

  it('completes password reset and invalidates previous refresh sessions', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/register').send({
      displayName: 'Reset User',
      email: 'reset@example.com',
      password: 'OldPassword123!',
    });

    await agent.post('/api/auth/forgot-password').send({ email: 'reset@example.com' });

    // Simulate setting a known reset token in test
    const user = await User.findOne({ email: 'reset@example.com' });
    expect(user?.resetPasswordTokenHash).toBeTruthy();

    const { hashToken } = await import('../src/utils/crypto.js');
    const rawToken = 'known_test_reset_token_123456';
    user!.resetPasswordTokenHash = hashToken(rawToken);
    user!.resetPasswordExpiresAt = new Date(Date.now() + 3600_000);
    await user!.save();

    const resetRes = await agent.post('/api/auth/reset-password').send({
      token: rawToken,
      password: 'NewPassword456!',
    });
    expect(resetRes.status).toBe(200);

    // Old refresh token should now be rejected
    const refreshAfterReset = await agent.post('/api/auth/refresh');
    expect(refreshAfterReset.status).toBe(401);

    // New password works
    const loginRes = await agent.post('/api/auth/login').send({
      email: 'reset@example.com',
      password: 'NewPassword456!',
    });
    expect(loginRes.status).toBe(200);
  });
});
