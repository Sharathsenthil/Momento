import mongoose, { Schema, type Document } from 'mongoose';

export type CaptureDateSource =
  | 'EXIF_DateTimeOriginal'
  | 'EXIF_CreateDate'
  | 'EXIF_Other'
  | 'Video_CreationTime'
  | 'Drive_createdTime'
  | 'Drive_modifiedTime';

export interface IMediaFile extends Document {
  userId: mongoose.Types.ObjectId;
  googleAccountId: mongoose.Types.ObjectId;
  driveFileId: string;
  fileName: string;
  mimeType: string;
  mediaType: 'image' | 'video';
  fileExtension: string;
  fileSize: number;
  driveMd5Checksum?: string;
  driveCreatedTime?: Date;
  driveModifiedTime?: Date;
  driveWebViewLink?: string;
  driveThumbnailLink?: string;
  captureDate: Date;
  captureTimeZoneOffset?: string;
  captureDateSource: CaptureDateSource;
  isDateEstimated: boolean;
  width?: number;
  height?: number;
  orientation?: number;
  durationSeconds?: number;
  camera?: {
    make?: string;
    model?: string;
    lensModel?: string;
    exposureTime?: string;
    fNumber?: number;
    iso?: number;
    focalLength?: string;
  };
  gps?: {
    latitude: number;
    longitude: number;
    altitude?: number;
    country?: string;
    state?: string;
    city?: string;
    locationName?: string;
  };
  folderIds: mongoose.Types.ObjectId[];
  driveParentIds: string[];
  thumbnailPath?: string;
  isTrashedInDrive: boolean;
  indexedAt: Date;
  updatedAt: Date;
}

const mediaFileSchema = new Schema<IMediaFile>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    googleAccountId: { type: Schema.Types.ObjectId, ref: 'GoogleAccount', required: true },
    driveFileId: { type: String, required: true },
    fileName: { type: String, required: true, trim: true },
    mimeType: { type: String, required: true },
    mediaType: { type: String, enum: ['image', 'video'], required: true },
    fileExtension: { type: String, required: true, lowercase: true },
    fileSize: { type: Number, default: 0 },
    driveMd5Checksum: { type: String },
    driveCreatedTime: { type: Date },
    driveModifiedTime: { type: Date },
    driveWebViewLink: { type: String },
    driveThumbnailLink: { type: String },
    captureDate: { type: Date, required: true },
    captureTimeZoneOffset: { type: String },
    captureDateSource: {
      type: String,
      enum: [
        'EXIF_DateTimeOriginal',
        'EXIF_CreateDate',
        'EXIF_Other',
        'Video_CreationTime',
        'Drive_createdTime',
        'Drive_modifiedTime',
      ],
      required: true,
    },
    isDateEstimated: { type: Boolean, default: false },
    width: { type: Number },
    height: { type: Number },
    orientation: { type: Number },
    durationSeconds: { type: Number },
    camera: {
      make: { type: String, trim: true },
      model: { type: String, trim: true },
      lensModel: { type: String, trim: true },
      exposureTime: { type: String },
      fNumber: { type: Number },
      iso: { type: Number },
      focalLength: { type: String },
    },
    gps: {
      latitude: { type: Number },
      longitude: { type: Number },
      altitude: { type: Number },
      country: { type: String, trim: true },
      state: { type: String, trim: true },
      city: { type: String, trim: true },
      locationName: { type: String, trim: true },
    },
    folderIds: { type: [Schema.Types.ObjectId], ref: 'LinkedFolder', default: [] },
    driveParentIds: { type: [String], default: [] },
    thumbnailPath: { type: String },
    isTrashedInDrive: { type: Boolean, default: false },
    indexedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

mediaFileSchema.index({ userId: 1, googleAccountId: 1, driveFileId: 1 }, { unique: true });
mediaFileSchema.index({ userId: 1, isTrashedInDrive: 1, captureDate: -1, _id: -1 });
mediaFileSchema.index({ userId: 1, isTrashedInDrive: 1, indexedAt: -1, _id: -1 });
mediaFileSchema.index({ userId: 1, isTrashedInDrive: 1, mediaType: 1, captureDate: -1, _id: -1 });
mediaFileSchema.index({ userId: 1, isTrashedInDrive: 1, folderIds: 1, captureDate: -1, _id: -1 });
mediaFileSchema.index({ folderIds: 1, isTrashedInDrive: 1, captureDate: -1, _id: -1 });
mediaFileSchema.index({ userId: 1, folderIds: 1, captureDate: -1 });
mediaFileSchema.index({ userId: 1, isTrashedInDrive: 1, indexedAt: -1 });
mediaFileSchema.index({ userId: 1, mediaType: 1, captureDate: -1 });
mediaFileSchema.index({ userId: 1, 'gps.latitude': 1, 'gps.longitude': 1 });
mediaFileSchema.index({ userId: 1, isTrashedInDrive: 1, 'gps.latitude': 1, 'gps.longitude': 1 });
mediaFileSchema.index({ userId: 1, 'camera.make': 1, 'camera.model': 1 });
mediaFileSchema.index({ userId: 1, 'gps.country': 1, 'gps.city': 1 });
mediaFileSchema.index({ userId: 1, isTrashedInDrive: 1, fileExtension: 1 });

export const MediaFile = mongoose.model<IMediaFile>('MediaFile', mediaFileSchema);
