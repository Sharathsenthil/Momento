import fs from 'fs';

/**
 * Container memory awareness for the 512 MB Render free tier.
 *
 * Node's own RSS misses child processes (ffmpeg, ExifTool/perl), which is where most of the
 * memory goes during video work. The kernel OOM-kills the *whole container* (every request,
 * the sync worker, everything) when the cgroup limit is hit, so heavy child processes are
 * watched and sacrificed first.
 */

const MB = 1024 * 1024;

function readNumber(file: string): number | undefined {
  try {
    const n = Number(fs.readFileSync(file, 'utf8').trim());
    return Number.isFinite(n) ? n : undefined;
  } catch {
    return undefined;
  }
}

function readInactiveFile(): number {
  try {
    const stat = fs.readFileSync('/sys/fs/cgroup/memory.stat', 'utf8');
    const m = /^inactive_file (\d+)$/m.exec(stat);
    if (m) return Number(m[1]);
  } catch {
    // cgroup v1 / not available
  }
  try {
    const stat = fs.readFileSync('/sys/fs/cgroup/memory/memory.stat', 'utf8');
    const m = /^total_inactive_file (\d+)$/m.exec(stat);
    if (m) return Number(m[1]);
  } catch {
    // not available
  }
  return 0;
}

/** Working-set memory (MB) of the whole container; falls back to Node RSS off-Linux. */
export function getContainerMemoryMb(): number {
  const current =
    readNumber('/sys/fs/cgroup/memory.current') ??
    readNumber('/sys/fs/cgroup/memory/memory.usage_in_bytes');
  if (current === undefined) return process.memoryUsage().rss / MB;
  // Reclaimable page cache (e.g. thumbnails just written to disk) is not real pressure
  return Math.max(0, current - readInactiveFile()) / MB;
}

/** Do not start heavy child-process work above this working set. */
export const MEMORY_START_LIMIT_MB = 330;
/** Kill a running heavy child process above this working set to protect the container. */
export const MEMORY_KILL_LIMIT_MB = 430;

export class MemoryPressureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MemoryPressureError';
  }
}

/** Waits (bounded) until there is headroom to start heavy work; throws if the server stays busy. */
export async function waitForMemoryHeadroom(maxWaitMs = 30_000): Promise<void> {
  const deadline = Date.now() + maxWaitMs;
  while (getContainerMemoryMb() > MEMORY_START_LIMIT_MB) {
    if (Date.now() >= deadline) {
      throw new MemoryPressureError('Server is busy; not enough memory to process this file right now');
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

/**
 * Polls memory while a child process runs and calls `kill` if the container nears its limit.
 * Returns a stop function and a flag reader so callers can report why the process died.
 */
export function watchMemory(kill: () => void): { stop: () => void; wasKilled: () => boolean } {
  let killed = false;
  const timer = setInterval(() => {
    const mb = getContainerMemoryMb();
    if (mb > MEMORY_KILL_LIMIT_MB) {
      killed = true;
      console.error(`[memoryGuard] container working set ${Math.round(mb)}MB > ${MEMORY_KILL_LIMIT_MB}MB, killing child process`);
      kill();
    }
  }, 750);
  timer.unref();
  return { stop: () => clearInterval(timer), wasKilled: () => killed };
}
