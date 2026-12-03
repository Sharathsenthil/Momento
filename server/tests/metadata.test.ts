import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import sharp from 'sharp';
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg';
import ffprobeInstaller from '@ffprobe-installer/ffprobe';
import { ExifTool } from 'exiftool-vendored';
import { LocationCache } from '../src/models/LocationCache.js';
import { MediaFile } from '../src/models/MediaFile.js';
import { classifyDriveMedia } from '../src/services/mediaTypes.js';
import { reverseGeocode } from '../src/services/geocoder.js';
import {
  extractImageMetadataAndThumb,
  shutdownExifTool,
  transcodeVideoForBrowser,
} from '../src/services/metadataExtractor.js';
import { convertImageToWebpFile } from '../src/services/mediaConcurrency.js';

const execFileAsync = promisify(execFile);

let mongod: MongoMemoryServer;
let tmpDir: string;

describe('Phase 3 — Media Discovery, EXIF Priority, Thumbnails & Deduplication', () => {
  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 30_000 } });
    await mongoose.connect(mongod.getUri());
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'drivelens-meta-'));
  });

  afterAll(async () => {
    await shutdownExifTool();
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
    if (tmpDir) await fs.rm(tmpDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    for (const key of Object.keys(mongoose.connection.collections)) {
      await mongoose.connection.collections[key].deleteMany({});
    }
  });

  it('classifies supported image and video formats accurately', () => {
    expect(classifyDriveMedia('image/jpeg', 'IMG_001.JPG')).toEqual({
      mediaType: 'image',
      extension: 'jpg',
    });
    expect(classifyDriveMedia('image/heic', 'photo.heic')).toEqual({
      mediaType: 'image',
      extension: 'heic',
    });
    expect(classifyDriveMedia('application/octet-stream', 'clip.MKV')).toEqual({
      mediaType: 'video',
      extension: 'mkv',
    });
    expect(classifyDriveMedia('application/vnd.google-apps.folder', 'Vacation')).toBeNull();
    expect(classifyDriveMedia('application/pdf', 'document.pdf')).toBeNull();
  });

  it('extracts EXIF DateTimeOriginal, GPS, camera fields and generates WebP thumbnail', async () => {
    const srcImg = path.join(tmpDir, 'with-exif.jpg');
    const outThumb = path.join(tmpDir, 'thumb-exif.webp');

    await sharp({
      create: { width: 800, height: 600, channels: 3, background: { r: 60, g: 120, b: 200 } },
    })
      .jpeg()
      .toFile(srcImg);

    const writer = new ExifTool({ taskTimeoutMillis: 15000 });
    await writer.write(srcImg, {
      DateTimeOriginal: '2025:06:15 14:30:00',
      Make: 'Apple',
      Model: 'iPhone 17',
      ISO: 100,
      FNumber: 1.8,
      GPSLatitude: 12.9716,
      GPSLongitude: 77.5946,
      GPSLatitudeRef: 'N',
      GPSLongitudeRef: 'E',
    });
    await writer.end();

    // Seed LocationCache to test reverse-geocode cache hit without network
    await LocationCache.create({
      coordKey: '12.9716,77.5946',
      latitude: 12.9716,
      longitude: 77.5946,
      country: 'India',
      state: 'Karnataka',
      city: 'Bengaluru',
      locationName: 'Bengaluru',
    });

    const result = await extractImageMetadataAndThumb({
      sourcePath: srcImg,
      thumbnailOutputPath: outThumb,
      driveCreatedTime: new Date('2026-01-01T00:00:00Z'),
    });

    expect(result.captureDateSource).toBe('EXIF_DateTimeOriginal');
    expect(result.isDateEstimated).toBe(false);
    expect(result.captureDate.getFullYear()).toBe(2025);
    expect(result.camera?.make).toBe('Apple');
    expect(result.camera?.model).toBe('iPhone 17');
    expect(result.gps?.city).toBe('Bengaluru');
    expect(result.thumbnailGenerated).toBe(true);

    const thumbStat = await fs.stat(outThumb);
    expect(thumbStat.size).toBeGreaterThan(0);

    const cachedGeo = await reverseGeocode(12.9716, 77.5946);
    expect(cachedGeo?.country).toBe('India');
  }, 20_000);

  it('falls back gracefully to Drive createdTime when EXIF is missing', async () => {
    const srcPng = path.join(tmpDir, 'no-exif.png');
    const outThumb = path.join(tmpDir, 'thumb-png.webp');

    await sharp({
      create: { width: 320, height: 240, channels: 3, background: { r: 220, g: 80, b: 80 } },
    })
      .png()
      .toFile(srcPng);

    const driveCreated = new Date('2024-08-20T09:00:00Z');
    const result = await extractImageMetadataAndThumb({
      sourcePath: srcPng,
      thumbnailOutputPath: outThumb,
      driveCreatedTime: driveCreated,
      skipGeocoding: true,
    });

    expect(result.captureDateSource).toBe('Drive_createdTime');
    expect(result.isDateEstimated).toBe(true);
    expect(result.captureDate.toISOString()).toBe(driveCreated.toISOString());
    expect(result.width).toBe(320);
    expect(result.height).toBe(240);
    expect(result.thumbnailGenerated).toBe(true);
  });

  it('deduplicates overlapping Drive folders using unique compound index', async () => {
    const userId = new mongoose.Types.ObjectId();
    const googleAccountId = new mongoose.Types.ObjectId();
    const folder1 = new mongoose.Types.ObjectId();
    const folder2 = new mongoose.Types.ObjectId();

    await MediaFile.findOneAndUpdate(
      { userId, googleAccountId, driveFileId: 'drive-file-xyz' },
      {
        $set: {
          fileName: 'IMG_SHARED.jpg',
          mimeType: 'image/jpeg',
          mediaType: 'image',
          fileExtension: 'jpg',
          captureDate: new Date('2025-05-01T10:00:00Z'),
          captureDateSource: 'EXIF_DateTimeOriginal',
        },
        $addToSet: { folderIds: folder1 },
      },
      { upsert: true, new: true },
    );

    await MediaFile.findOneAndUpdate(
      { userId, googleAccountId, driveFileId: 'drive-file-xyz' },
      {
        $addToSet: { folderIds: folder2 },
      },
      { upsert: true, new: true },
    );

    const docs = await MediaFile.find({ userId });
    expect(docs).toHaveLength(1);
    expect(docs[0].folderIds.map(String)).toEqual([String(folder1), String(folder2)]);
  });

  it('converts standard images to WebP and rejects malformed HEIC cleanly through heic-decode fallback', async () => {
    const jpgPath = path.join(tmpDir, 'conv-src.jpg');
    const outWebp = path.join(tmpDir, 'conv-out.webp');

    await sharp({
      create: { width: 320, height: 240, channels: 3, background: { r: 100, g: 150, b: 200 } },
    })
      .jpeg()
      .toFile(jpgPath);

    const meta = await convertImageToWebpFile({
      source: jpgPath,
      targetPath: outWebp,
      maxSize: 160,
      quality: 80,
    });
    expect(meta.width).toBe(320);
    expect(meta.height).toBe(240);
    const outStats = await fs.stat(outWebp);
    expect(outStats.size).toBeGreaterThan(0);

    // Fake ftyp/heic header triggers the heic-decode fallback path rather than failing only inside Sharp
    const fakeHeic = Buffer.from('00000018667479706865696300000000686569636d696631', 'hex');
    await expect(
      convertImageToWebpFile({
        source: fakeHeic,
        targetPath: path.join(tmpDir, 'fake-heic.webp'),
        maxSize: 480,
        quality: 80,
      }),
    ).rejects.toThrow();
  });

  it('transcodes HEVC MOV video into browser-compatible H.264/AAC MP4', async () => {
    const hevcMov = path.join(tmpDir, 'sample-hevc.mov');
    const compatMp4 = path.join(tmpDir, 'sample-compat.mp4');

    // Generate a 1-second synthetic HEVC + AAC MOV clip
    await execFileAsync(ffmpegInstaller.path, [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=blue:s=320x240:d=1',
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=44100:cl=mono',
      '-t',
      '1',
      '-c:v',
      'libx265',
      '-c:a',
      'aac',
      hevcMov,
    ]);

    await transcodeVideoForBrowser(hevcMov, compatMp4);

    const probeRes = await execFileAsync(ffprobeInstaller.path, [
      '-v',
      'quiet',
      '-print_format',
      'json',
      '-show_streams',
      compatMp4,
    ]);
    const parsed = JSON.parse(probeRes.stdout) as {
      streams: Array<{ codec_type: string; codec_name: string; pix_fmt?: string }>;
    };
    const vStream = parsed.streams.find((s) => s.codec_type === 'video');
    const aStream = parsed.streams.find((s) => s.codec_type === 'audio');
    expect(vStream?.codec_name).toBe('h264');
    expect(vStream?.pix_fmt).toBe('yuv420p');
    expect(aStream?.codec_name).toBe('aac');
  });
});
