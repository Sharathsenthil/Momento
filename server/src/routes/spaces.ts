import mongoose from 'mongoose';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/security.js';
import { Album } from '../models/Album.js';
import { GoogleAccount } from '../models/GoogleAccount.js';
import { LinkedFolder } from '../models/LinkedFolder.js';
import { Space } from '../models/Space.js';
import { SpaceInvite } from '../models/SpaceInvite.js';
import { User } from '../models/User.js';
import { assertSpaceMembership } from '../services/spaceAccess.js';
import { recordAuditLog } from '../utils/audit.js';

const router = Router();
router.use(requireAuth);

const createSpaceSchema = z.object({
  name: z.string().trim().min(2, 'Space name must be at least 2 characters').max(100),
  description: z.string().trim().max(400).optional(),
});

const updateSpaceSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().max(400).optional(),
});

const inviteSchema = z.object({
  email: z.string().trim().email('Valid collaborator email is required').max(254),
  role: z.enum(['contributor', 'viewer']).default('contributor'),
});

const respondInviteSchema = z.object({
  action: z.enum(['accept', 'decline']),
});

router.get('/', async (req, res, next) => {
  try {
    const userId = new mongoose.Types.ObjectId(req.user!.id);
    const userEmail = req.user!.email.toLowerCase();

    const [spaces, pendingInvites] = await Promise.all([
      Space.find({ 'members.userId': userId }).sort({ updatedAt: -1 }).lean(),
      SpaceInvite.find({ invitedEmail: userEmail, status: 'pending' })
        .sort({ createdAt: -1 })
        .lean(),
    ]);

    const spaceIds = spaces.map((s) => s._id);
    const allMemberIds = Array.from(
      new Set(spaces.flatMap((s) => s.members.map((m) => String(m.userId)))),
    );
    const inviteSpaceIds = pendingInvites.map((i) => i.spaceId);
    const inviterIds = pendingInvites.map((i) => String(i.invitedByUserId));

    const sharedFoldersDocs = await LinkedFolder.find({ spaceId: { $in: spaceIds } })
      .sort({ linkedAt: -1 })
      .lean();
    const folderOwnerIds = sharedFoldersDocs.map((f) => String(f.userId));
    const folderGaIds = Array.from(new Set(sharedFoldersDocs.map((f) => f.googleAccountId)));

    const [users, sharedGas, inviteSpaces, ownerSentInvites] = await Promise.all([
      User.find({
        _id: { $in: Array.from(new Set([...allMemberIds, ...inviterIds, ...folderOwnerIds])) },
      })
        .select('_id displayName email avatarUrl preferences.theme')
        .lean(),
      GoogleAccount.find({ _id: { $in: folderGaIds } }).select('_id email').lean(),
      Space.find({ _id: { $in: inviteSpaceIds } }).select('_id name description').lean(),
      SpaceInvite.find({
        spaceId: { $in: spaces.filter((s) => String(s.ownerId) === req.user!.id).map((s) => s._id) },
        status: 'pending',
      })
        .sort({ createdAt: -1 })
        .lean(),
    ]);

    const userMap = new Map(users.map((u) => [String(u._id), u]));
    const gaEmailMap = new Map(sharedGas.map((g) => [String(g._id), g.email]));
    const spaceNameMap = new Map(spaces.map((s) => [String(s._id), s.name]));
    const sharedFoldersBySpace = new Map<
      string,
      {
        id: string;
        displayLabel: string;
        driveFolderName: string;
        imageCount: number;
        videoCount: number;
        syncStatus: string;
        lastSyncedAt?: Date;
        ownerName: string;
        ownerEmail: string;
        googleAccountEmail: string;
        isMine: boolean;
        spaceId: string;
        spaceName: string;
      }[]
    >();
    for (const f of sharedFoldersDocs) {
      const k = String(f.spaceId);
      const owner = userMap.get(String(f.userId));
      const list = sharedFoldersBySpace.get(k) || [];
      list.push({
        id: String(f._id),
        displayLabel: f.displayLabel,
        driveFolderName: f.driveFolderName,
        imageCount: f.imageCount,
        videoCount: f.videoCount,
        syncStatus: f.syncStatus,
        lastSyncedAt: f.lastSyncedAt,
        ownerName: owner?.displayName || 'Collaborator',
        ownerEmail: owner?.email || '',
        googleAccountEmail: gaEmailMap.get(String(f.googleAccountId)) || '',
        isMine: String(f.userId) === req.user!.id,
        spaceId: k,
        spaceName: spaceNameMap.get(k) || 'Shared Space',
      });
      sharedFoldersBySpace.set(k, list);
    }

    const inviteSpaceMap = new Map(inviteSpaces.map((s) => [String(s._id), s]));
    const sentInvitesBySpace = new Map<string, { id: string; invitedEmail: string; role: string }[]>();
    for (const inv of ownerSentInvites) {
      const k = String(inv.spaceId);
      const list = sentInvitesBySpace.get(k) || [];
      list.push({ id: String(inv._id), invitedEmail: inv.invitedEmail, role: inv.role });
      sentInvitesBySpace.set(k, list);
    }

    res.json({
      spaces: spaces.map((s) => {
        const me = s.members.find((m) => String(m.userId) === req.user!.id);
        const ownerUser = userMap.get(String(s.ownerId));
        const spFolders = sharedFoldersBySpace.get(String(s._id)) ?? [];
        return {
          id: String(s._id),
          name: s.name,
          description: s.description,
          ownerId: String(s.ownerId),
          ownerTheme: ownerUser?.preferences?.theme || 'system',
          myRole: me?.role || 'viewer',
          sharedFolderCount: spFolders.length,
          sharedFolders: spFolders,
          sentInvites: sentInvitesBySpace.get(String(s._id)) ?? [],
          members: s.members.map((m) => {
            const u = userMap.get(String(m.userId));
            return {
              userId: String(m.userId),
              displayName: u?.displayName || 'User',
              email: u?.email || '',
              avatarUrl: u?.avatarUrl,
              role: m.role,
              joinedAt: m.joinedAt,
            };
          }),
          createdAt: s.createdAt,
        };
      }),
      pendingInvites: pendingInvites.map((inv) => {
        const sp = inviteSpaceMap.get(String(inv.spaceId));
        const inviter = userMap.get(String(inv.invitedByUserId));
        return {
          id: String(inv._id),
          spaceId: String(inv.spaceId),
          spaceName: sp?.name || 'Shared Space',
          spaceDescription: sp?.description,
          invitedByName: inviter?.displayName || inviter?.email || 'Collaborator',
          invitedByEmail: inviter?.email || '',
          role: inv.role,
          createdAt: inv.createdAt,
        };
      }),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const data = createSpaceSchema.parse(req.body);
    const userId = new mongoose.Types.ObjectId(req.user!.id);

    const space = await Space.create({
      name: data.name,
      description: data.description,
      ownerId: userId,
      members: [{ userId, role: 'owner', joinedAt: new Date() }],
    });

    await recordAuditLog({
      userId: req.user!.id,
      action: 'SPACE_CREATED',
      metadata: { spaceId: String(space._id), name: space.name },
      req,
    });

    res.status(201).json({
      space: {
        id: String(space._id),
        name: space.name,
        description: space.description,
        ownerId: req.user!.id,
        myRole: 'owner',
        sharedFolderCount: 0,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const data = updateSpaceSchema.parse(req.body);
    const { space } = await assertSpaceMembership(req.params.id, req.user!.id, ['owner']);

    if (data.name !== undefined) space.name = data.name;
    if (data.description !== undefined) space.description = data.description;
    await space.save();

    res.json({
      space: {
        id: String(space._id),
        name: space.name,
        description: space.description,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const { space } = await assertSpaceMembership(req.params.id, req.user!.id, ['owner']);

    // Unshare all folders & space albums without deleting user's Drive/indexed media
    await LinkedFolder.updateMany({ spaceId: space._id }, { $unset: { spaceId: 1 } });
    await Album.updateMany({ spaceId: space._id }, { $unset: { spaceId: 1 } });
    await SpaceInvite.deleteMany({ spaceId: space._id });
    await Space.deleteOne({ _id: space._id });

    await recordAuditLog({
      userId: req.user!.id,
      action: 'SPACE_DELETED',
      metadata: { spaceId: String(space._id), name: space.name },
      req,
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/invites', async (req, res, next) => {
  try {
    const { space } = await assertSpaceMembership(req.params.id, req.user!.id, ['owner']);
    const invites = await SpaceInvite.find({ spaceId: space._id, status: 'pending' })
      .sort({ createdAt: -1 })
      .lean();
    res.json({
      invites: invites.map((i) => ({
        id: String(i._id),
        invitedEmail: i.invitedEmail,
        role: i.role,
        status: i.status,
        createdAt: i.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/invite', async (req, res, next) => {
  try {
    const data = inviteSchema.parse(req.body);
    const { space } = await assertSpaceMembership(req.params.id, req.user!.id, ['owner']);
    const targetEmail = data.email.toLowerCase();

    if (targetEmail === req.user!.email.toLowerCase()) {
      throw new AppError(400, 'SELF_INVITE', 'You are already the owner of this space');
    }

    const existingUser = await User.findOne({ email: targetEmail }).select('_id').lean();
    if (existingUser && space.members.some((m) => String(m.userId) === String(existingUser._id))) {
      throw new AppError(409, 'ALREADY_MEMBER', 'This user is already a collaborator in this space');
    }

    const invite = await SpaceInvite.findOneAndUpdate(
      { spaceId: space._id, invitedEmail: targetEmail, status: 'pending' },
      {
        $set: {
          invitedByUserId: new mongoose.Types.ObjectId(req.user!.id),
          role: data.role,
        },
        $setOnInsert: {
          spaceId: space._id,
          invitedEmail: targetEmail,
          status: 'pending',
        },
      },
      { upsert: true, new: true },
    );

    await recordAuditLog({
      userId: req.user!.id,
      action: 'SPACE_INVITE_SENT',
      metadata: { spaceId: String(space._id), invitedEmail: targetEmail, role: data.role },
      req,
    });

    res.status(201).json({
      invite: {
        id: String(invite._id),
        invitedEmail: invite.invitedEmail,
        role: invite.role,
        status: invite.status,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/invites/:inviteId', async (req, res, next) => {
  try {
    const { space } = await assertSpaceMembership(req.params.id, req.user!.id, ['owner']);
    await SpaceInvite.deleteOne({ _id: req.params.inviteId, spaceId: space._id });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/invites/:inviteId/respond', async (req, res, next) => {
  try {
    const { action } = respondInviteSchema.parse(req.body);
    const invite = await SpaceInvite.findOne({
      _id: req.params.inviteId,
      invitedEmail: req.user!.email.toLowerCase(),
      status: 'pending',
    });

    if (!invite) {
      throw new AppError(404, 'INVITE_NOT_FOUND', 'Pending invite not found');
    }

    if (action === 'decline') {
      invite.status = 'declined';
      invite.respondedAt = new Date();
      await invite.save();
      res.json({ ok: true, status: 'declined' });
      return;
    }

    const space = await Space.findById(invite.spaceId);
    if (!space) {
      throw new AppError(404, 'SPACE_NOT_FOUND', 'Collaborative space no longer exists');
    }

    const alreadyMember = space.members.some((m) => String(m.userId) === req.user!.id);
    if (!alreadyMember) {
      space.members.push({
        userId: new mongoose.Types.ObjectId(req.user!.id),
        role: invite.role,
        joinedAt: new Date(),
      });
      await space.save();
    }

    invite.status = 'accepted';
    invite.respondedAt = new Date();
    await invite.save();

    await recordAuditLog({
      userId: req.user!.id,
      action: 'SPACE_INVITE_ACCEPTED',
      metadata: { spaceId: String(space._id), role: invite.role },
      req,
    });

    res.json({
      ok: true,
      status: 'accepted',
      spaceId: String(space._id),
    });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/members/:memberUserId', async (req, res, next) => {
  try {
    const { space, role } = await assertSpaceMembership(req.params.id, req.user!.id);
    const targetUserId = req.params.memberUserId;

    if (targetUserId === String(space.ownerId)) {
      throw new AppError(400, 'CANNOT_REMOVE_OWNER', 'Space owner cannot be removed; delete the space instead.');
    }

    const isSelfLeave = targetUserId === req.user!.id;
    if (!isSelfLeave && role !== 'owner') {
      throw new AppError(403, 'FORBIDDEN', 'Only space owner can remove collaborators');
    }

    space.members = space.members.filter((m) => String(m.userId) !== targetUserId);
    await space.save();

    // Unshare any folders belonging to the removed member from this space
    await LinkedFolder.updateMany(
      { userId: new mongoose.Types.ObjectId(targetUserId), spaceId: space._id },
      { $unset: { spaceId: 1 } },
    );

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
