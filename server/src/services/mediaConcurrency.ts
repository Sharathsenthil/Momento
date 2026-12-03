import sharp from 'sharp';

// Disable libvips operation cache and limit internal thread pool to prevent native RSS bloat on 512 MB hosts
sharp.cache(false);
sharp.concurrency(1);

const MAX_MEDIA_SLOTS = 2;
let activeSlots = 0;
const waitQueue: Array<() => void> = [];

/**
 * Limits concurrent heavy image/video processing (Sharp / FFmpeg) across both
 * background sync and HTTP media proxy routes so memory stays bounded.
 */
export async function runWithMediaSlot<T>(task: () => Promise<T>): Promise<T> {
  if (activeSlots >= MAX_MEDIA_SLOTS) {
    await new Promise<void>((resolve) => {
      waitQueue.push(resolve);
    });
  }
  activeSlots += 1;
  try {
    return await task();
  } finally {
    activeSlots -= 1;
    const next = waitQueue.shift();
    if (next) next();
  }
}

export { sharp };
