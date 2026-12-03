import mongoose, { Schema, type Document } from 'mongoose';

export type SpaceMemberRole = 'owner' | 'contributor' | 'viewer';

export interface ISpaceMember {
  userId: mongoose.Types.ObjectId;
  role: SpaceMemberRole;
  joinedAt: Date;
}

export interface ISpace extends Document {
  name: string;
  description?: string;
  ownerId: mongoose.Types.ObjectId;
  members: ISpaceMember[];
  createdAt: Date;
  updatedAt: Date;
}

const spaceSchema = new Schema<ISpace>(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, trim: true, maxlength: 400 },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    members: {
      type: [
        {
          userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
          role: { type: String, enum: ['owner', 'contributor', 'viewer'], required: true },
          joinedAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
  },
  { timestamps: true },
);

spaceSchema.index({ 'members.userId': 1 });

export const Space = mongoose.model<ISpace>('Space', spaceSchema);
