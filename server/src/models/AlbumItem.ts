import mongoose, { Schema, type Document } from 'mongoose';

export interface IAlbumItem extends Document {
  userId: mongoose.Types.ObjectId;
  albumId: mongoose.Types.ObjectId;
  mediaId: mongoose.Types.ObjectId;
  order: number;
  addedAt: Date;
}

const albumItemSchema = new Schema<IAlbumItem>({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  albumId: { type: Schema.Types.ObjectId, ref: 'Album', required: true },
  mediaId: { type: Schema.Types.ObjectId, ref: 'MediaFile', required: true },
  order: { type: Number, default: 0 },
  addedAt: { type: Date, default: Date.now },
});

albumItemSchema.index({ albumId: 1, mediaId: 1 }, { unique: true });
albumItemSchema.index({ albumId: 1, order: 1 });
albumItemSchema.index({ userId: 1, albumId: 1 });

export const AlbumItem = mongoose.model<IAlbumItem>('AlbumItem', albumItemSchema);
