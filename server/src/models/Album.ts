import mongoose, { Schema, type Document } from 'mongoose';

export interface IAlbum extends Document {
  userId: mongoose.Types.ObjectId;
  spaceId?: mongoose.Types.ObjectId;
  title: string;
  description?: string;
  coverMediaId?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const albumSchema = new Schema<IAlbum>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    spaceId: { type: Schema.Types.ObjectId, ref: 'Space', index: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 500 },
    coverMediaId: { type: Schema.Types.ObjectId, ref: 'MediaFile' },
  },
  { timestamps: true },
);

albumSchema.index({ userId: 1, updatedAt: -1 });

export const Album = mongoose.model<IAlbum>('Album', albumSchema);
