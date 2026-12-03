import mongoose, { Schema, type Document } from 'mongoose';

export interface ILocationCache extends Document {
  coordKey: string;
  latitude: number;
  longitude: number;
  country?: string;
  state?: string;
  city?: string;
  locationName?: string;
  cachedAt: Date;
}

const locationCacheSchema = new Schema<ILocationCache>({
  coordKey: { type: String, required: true, unique: true },
  latitude: { type: Number, required: true },
  longitude: { type: Number, required: true },
  country: { type: String },
  state: { type: String },
  city: { type: String },
  locationName: { type: String },
  cachedAt: { type: Date, default: Date.now },
});

export const LocationCache = mongoose.model<ILocationCache>('LocationCache', locationCacheSchema);
