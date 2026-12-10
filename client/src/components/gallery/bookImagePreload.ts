const MAX_ENTRIES = 80;
const entries = new Map<string, { img: HTMLImageElement; ready: Promise<void> }>();
const done = new Set<string>();

/** Fetch + decode a thumbnail once; the Image is retained so decode work isn't dropped by GC. */
export function preloadThumb(id: string): Promise<void> {
  const hit = entries.get(id);
  if (hit) return hit.ready;
  const img = new Image();
  img.src = `/api/media/${id}/thumbnail`;
  const finish = () => {
    done.add(id);
  };
  const ready =
    typeof img.decode === 'function'
      ? img.decode().then(finish, finish)
      : new Promise<void>((resolve) => {
          img.onload = img.onerror = () => {
            finish();
            resolve();
          };
        });
  entries.set(id, { img, ready });
  if (entries.size > MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest !== undefined) entries.delete(oldest);
  }
  return ready;
}

export function thumbsReady(ids: string[]): boolean {
  return ids.every((id) => done.has(id));
}

/** Resolves when all thumbnails are decoded, or after `timeoutMs` so a slow server never blocks navigation. */
export function whenThumbsReady(ids: string[], timeoutMs: number): Promise<void> {
  if (thumbsReady(ids)) return Promise.resolve();
  return Promise.race([
    Promise.all(ids.map(preloadThumb)).then(() => undefined),
    new Promise<void>((resolve) => window.setTimeout(resolve, timeoutMs)),
  ]);
}
