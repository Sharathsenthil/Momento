import mongoose, { Schema, type Document } from 'mongoose';

export type SpaceInviteStatus = 'pending' | 'accepted' | 'declined' | 'revoked';

export interface ISpaceInvite extends Document {
  spaceId: mongoose.Types.ObjectId;
  invitedByUserId: mongoose.Types.ObjectId;
  invitedEmail: string;
  role: 'contributor' | 'viewer';
  status: SpaceInviteStatus;
  createdAt: Date;
  respondedAt?: Date;
}

const spaceInviteSchema = new Schema<ISpaceInvite>(
  {
    spaceId: { type: Schema.Types.ObjectId, ref: 'Space', required: true, index: true },
    invitedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    invitedEmail: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    role: { type: String, enum: ['contributor', 'viewer'], default: 'contributor' },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'declined', 'revoked'],
      default: 'pending',
    },
    respondedAt: { type: Date },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

spaceInviteSchema.index({ invitedEmail: 1, status: 1 });
spaceInviteSchema.index({ spaceId: 1, invitedEmail: 1 });

export const SpaceInvite = mongoose.model<ISpaceInvite>('SpaceInvite', spaceInviteSchema);
