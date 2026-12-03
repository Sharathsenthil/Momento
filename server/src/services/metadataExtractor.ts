import fs from 'fs/promises';
import path from 'path';
import { ExifDateTime, ExifTool, type Tags } from 'exiftool-vendored';
import ffmpeg from 'fluent-ffmpeg';
import ffprobeInstaller from '@ffprobe-installer/ffprobe';
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg';
import type { CaptureDateSource } from '../models/MediaFile.js';
import { reverseGeocode } from './geocoder.js';
import { runWithMediaSlot, sharp } from './mediaConcurrency.js';

ffmpeg.setFfprobePath(ffprobeInstaller.path);
ffmpeg.setFfmpegPath(ffmpegInstaller.path);

const exiftool = new ExifTool({ taskTimeoutMillis: 15_000, maxProcs: 1 });

export async function shutdownExifTool(): Promise<void> {
  await exiftool.end();
}

export interface ExtractedMediaMetadata {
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
  thumbnailGenerated: boolean;
}

function formatTzOffset(minutes: number | undefined): string | undefined {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes)) return undefined;
  const sign = minutes >= 0 ? '+' : '-';
  const abs = Math.abs(minutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `${sign}${hh}:${mm}`;
}

function parseExifDateValue(
  value: unknown,
): { date: Date; tzOffset?: string } | null {
  if (!value) return null;

  if (value instanceof ExifDateTime) {
    if (!value.year || value.year < 1900) return null;
    try {
      const d = value.toDate();
      if (Number.isNaN(d.getTime())) return null;
      return {
        date: d,
        tzOffset: formatTzOffset(value.tzoffsetMinutes),
      };
    } catch {
      return null;
    }
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : { date: value };
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed || trimmed.startsWith('0000:00:00')) return null;
    // Handle EXIF "YYYY:MM:DD HH:MM:SS"
    const exifNormalized = trimmed.replace(
      /^(\d{4}):(\d{2}):(\d{2})\s+/,
      '$1-$2-$3T',
    );
    const parsed = new Date(exifNormalized);
    if (!Number.isNaN(parsed.getTime()) && parsed.getFullYear() >= 1900) {
      return { date: parsed };
    }
  }

  return null;
}

function selectImageCaptureDate(
  tags: Tags,
  driveCreatedTime?: Date,
  driveModifiedTime?: Date,
): {
  captureDate: Date;
  captureTimeZoneOffset?: string;
  captureDateSource: CaptureDateSource;
  isDateEstimated: boolean;
} {
  const dto = parseExifDateValue(tags.DateTimeOriginal);
  if (dto) {
    return {
      captureDate: dto.date,
      captureTimeZoneOffset: dto.tzOffset,
      captureDateSource: 'EXIF_DateTimeOriginal',
      isDateEstimated: false,
    };
  }

  const cd = parseExifDateValue(tags.CreateDate);
  if (cd) {
    return {
      captureDate: cd.date,
      captureTimeZoneOffset: cd.tzOffset,
      captureDateSource: 'EXIF_CreateDate',
      isDateEstimated: false,
    };
  }

  const otherCandidates = [
    tags.SubSecDateTimeOriginal,
    tags.DateCreated,
    tags.MediaCreateDate,
    tags.TrackCreateDate,
  ];
  for (const candidate of otherCandidates) {
    const parsed = parseExifDateValue(candidate);
    if (parsed) {
      return {
        captureDate: parsed.date,
        captureTimeZoneOffset: parsed.tzOffset,
        captureDateSource: 'EXIF_Other',
        isDateEstimated: false,
      };
    }
  }

  if (driveCreatedTime && !Number.isNaN(driveCreatedTime.getTime())) {
    return {
      captureDate: driveCreatedTime,
      captureDateSource: 'Drive_createdTime',
      isDateEstimated: true,
    };
  }

  if (driveModifiedTime && !Number.isNaN(driveModifiedTime.getTime())) {
    return {
      captureDate: driveModifiedTime,
      captureDateSource: 'Drive_modifiedTime',
      isDateEstimated: true,
    };
  }

  return {
    captureDate: new Date(),
    captureDateSource: 'Drive_createdTime',
    isDateEstimated: true,
  };
}

function formatExposureTime(val: unknown): string | undefined {
  if (typeof val === 'string') return val;
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    if (val >= 1) return `${val.toFixed(1)}s`;
    const denom = Math.round(1 / val);
    return `1/${denom}`;
  }
  return undefined;
}

export async function extractImageMetadataAndThumb(params: {
  sourcePath: string;
  thumbnailOutputPath: string;
  driveCreatedTime?: Date;
  driveModifiedTime?: Date;
  skipGeocoding?: boolean;
}): Promise<ExtractedMediaMetadata> {
  let tags: Tags = {};
  try {
    tags = await exiftool.read(params.sourcePath);
  } catch (err) {
    console.warn('[exiftool] Failed to parse EXIF tags:', (err as Error).message);
  }

  const dateInfo = selectImageCaptureDate(tags, params.driveCreatedTime, params.driveModifiedTime);

  let width = typeof tags.ExifImageWidth === 'number' ? tags.ExifImageWidth : tags.ImageWidth;
  let height = typeof tags.ExifImageHeight === 'number' ? tags.ExifImageHeight : tags.ImageHeight;
  const orientation = typeof tags.Orientation === 'number' ? tags.Orientation : undefined;

  // Generate 480px WebP thumbnail under bounded media concurrency
  let thumbnailGenerated = false;
  await runWithMediaSlot(async () => {
    try {
      await fs.mkdir(path.dirname(params.thumbnailOutputPath), { recursive: true });
      const imagePipeline = sharp(params.sourcePath, {
        failOn: 'none',
        limitInputPixels: 100_000_000,
      }).rotate();
      const meta = await imagePipeline.metadata();
      if (!width && meta.width) width = meta.width;
      if (!height && meta.height) height = meta.height;

      await imagePipeline
        .resize(480, 480, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80 })
        .toFile(params.thumbnailOutputPath);
      thumbnailGenerated = true;
    } catch {
      // Fallback for RAW formats: attempt embedded JPEG preview extraction via ExifTool
      const previewTmp = `${params.thumbnailOutputPath}.preview.jpg`;
      try {
        await exiftool.extractPreview(params.sourcePath, previewTmp);
        await sharp(previewTmp, { failOn: 'none', limitInputPixels: 100_000_000 })
          .rotate()
          .resize(480, 480, { fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 80 })
          .toFile(params.thumbnailOutputPath);
        thumbnailGenerated = true;
      } catch {
        thumbnailGenerated = false;
      } finally {
        await fs.rm(previewTmp, { force: true }).catch(() => undefined);
      }
    }
  });

  const lat = typeof tags.GPSLatitude === 'number' ? tags.GPSLatitude : undefined;
  const lon = typeof tags.GPSLongitude === 'number' ? tags.GPSLongitude : undefined;
  const alt = typeof tags.GPSAltitude === 'number' ? tags.GPSAltitude : undefined;

  let gps: ExtractedMediaMetadata['gps'];
  if (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  ) {
    const geo = await reverseGeocode(lat, lon, { skipNetwork: params.skipGeocoding });
    gps = {
      latitude: lat,
      longitude: lon,
      altitude: alt,
      ...(geo || {}),
    };
  }

  const camera = {
    make: typeof tags.Make === 'string' ? tags.Make.trim() : undefined,
    model: typeof tags.Model === 'string' ? tags.Model.trim() : undefined,
    lensModel: typeof tags.LensModel === 'string' ? tags.LensModel.trim() : undefined,
    exposureTime: formatExposureTime(tags.ExposureTime),
    fNumber: typeof tags.FNumber === 'number' ? tags.FNumber : undefined,
    iso: typeof tags.ISO === 'number' ? tags.ISO : undefined,
    focalLength: tags.FocalLength ? String(tags.FocalLength) : undefined,
  };

  return {
    ...dateInfo,
    width: typeof width === 'number' ? width : undefined,
    height: typeof height === 'number' ? height : undefined,
    orientation,
    camera: Object.values(camera).some((v) => v !== undefined) ? camera : undefined,
    gps,
    thumbnailGenerated,
  };
}

function runFfprobe(sourcePath: string): Promise<ffmpeg.FfprobeData> {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(sourcePath, (err, data) => {
      if (err) reject(err);
      else resolve(data);
    });
  });
}

function captureVideoFrame(sourcePath: string, outPngPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    ffmpeg(sourcePath)
      .inputOptions(['-threads', '1'])
      .outputOptions(['-threads', '1'])
      .on('end', () => resolve())
      .on('error', (err) => reject(err))
      .screenshots({
        timestamps: ['00:00:01'],
        filename: path.basename(outPngPath),
        folder: path.dirname(outPngPath),
        size: '480x?',
      });
  });
}

export async function extractVideoMetadataAndThumb(params: {
  sourcePath: string;
  thumbnailOutputPath: string;
  driveCreatedTime?: Date;
  driveModifiedTime?: Date;
}): Promise<ExtractedMediaMetadata> {
  let width: number | undefined;
  let height: number | undefined;
  let durationSeconds: number | undefined;
  let videoCreationDate: Date | undefined;

  try {
    const probe = await runFfprobe(params.sourcePath);
    const videoStream = probe.streams.find((s) => s.codec_type === 'video');
    width = videoStream?.width;
    height = videoStream?.height;
    durationSeconds =
      typeof probe.format.duration === 'number' ? Math.round(probe.format.duration) : undefined;

    const rawCreation = probe.format.tags?.creation_time;
    if (typeof rawCreation === 'string') {
      const parsed = new Date(rawCreation);
      if (!Number.isNaN(parsed.getTime()) && parsed.getFullYear() >= 1900) {
        videoCreationDate = parsed;
      }
    }
  } catch (err) {
    console.warn('[ffprobe] Failed to probe video:', (err as Error).message);
  }

  let captureDate: Date;
  let captureDateSource: CaptureDateSource;
  let isDateEstimated: boolean;

  if (videoCreationDate) {
    captureDate = videoCreationDate;
    captureDateSource = 'Video_CreationTime';
    isDateEstimated = false;
  } else if (params.driveCreatedTime && !Number.isNaN(params.driveCreatedTime.getTime())) {
    captureDate = params.driveCreatedTime;
    captureDateSource = 'Drive_createdTime';
    isDateEstimated = true;
  } else if (params.driveModifiedTime && !Number.isNaN(params.driveModifiedTime.getTime())) {
    captureDate = params.driveModifiedTime;
    captureDateSource = 'Drive_modifiedTime';
    isDateEstimated = true;
  } else {
    captureDate = new Date();
    captureDateSource = 'Drive_createdTime';
    isDateEstimated = true;
  }

  let thumbnailGenerated = false;
  const frameTmp = `${params.thumbnailOutputPath}.frame.png`;
  await runWithMediaSlot(async () => {
    try {
      await fs.mkdir(path.dirname(params.thumbnailOutputPath), { recursive: true });
      await captureVideoFrame(params.sourcePath, frameTmp);
      await sharp(frameTmp, { limitInputPixels: 100_000_000 })
        .resize(480, 480, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80 })
        .toFile(params.thumbnailOutputPath);
      thumbnailGenerated = true;
    } catch {
      thumbnailGenerated = false;
    } finally {
      await fs.rm(frameTmp, { force: true }).catch(() => undefined);
    }
  });

  return {
    captureDate,
    captureDateSource,
    isDateEstimated,
    width,
    height,
    durationSeconds,
    thumbnailGenerated,
  };
}
