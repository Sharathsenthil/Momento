import type { MediaFileItem } from '@/types';

export interface HeroTileRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface MediaViewerModalProps {
  items: MediaFileItem[];
  currentIndex: number | null;
  onClose: () => void;
  onNavigate: (nextIndex: number) => void;
  onToggleFavorite: (mediaId: string) => void;
}

export function findMediaTileRect(mediaId: string | undefined): HeroTileRect | null {
  if (!mediaId || typeof document === 'undefined') return null;
  const escaped =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(mediaId) : mediaId;
  const el = document.querySelector<HTMLElement>(`[data-media-tile="${escaped}"]`);
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  // Treat scrolled-completely-offscreen tiles as unavailable so closing fades out smoothly instead of flying off-viewport
  if (rect.bottom < 0 || rect.top > window.innerHeight) return null;
  return {
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
  };
}

export function getContainedMediaSize(
  stageW: number,
  stageH: number,
  width?: number,
  height?: number,
): { mediaW: number; mediaH: number } {
  if (stageW <= 0 || stageH <= 0) return { mediaW: 300, mediaH: 300 };
  const ar = width && height && width > 0 && height > 0 ? width / height : 1;
  if (stageW / stageH > ar) {
    const mediaH = stageH;
    return { mediaW: mediaH * ar, mediaH };
  }
  const mediaW = stageW;
  return { mediaW, mediaH: mediaW / ar };
}

export function computeHeroFlipDelta(
  tileRect: HeroTileRect | null,
  stageRect: { left: number; top: number; width: number; height: number },
  item?: MediaFileItem,
): { x: number; y: number; scale: number } {
  if (!tileRect || stageRect.width <= 0 || stageRect.height <= 0) {
    return { x: 0, y: 24, scale: 0.92 };
  }
  const { mediaW, mediaH } = getContainedMediaSize(
    stageRect.width,
    stageRect.height,
    item?.width,
    item?.height,
  );
  const tileCx = tileRect.left + tileRect.width / 2;
  const tileCy = tileRect.top + tileRect.height / 2;
  const stageCx = stageRect.left + stageRect.width / 2;
  const stageCy = stageRect.top + stageRect.height / 2;
  const rawScale = Math.max(tileRect.width / Math.max(1, mediaW), tileRect.height / Math.max(1, mediaH));
  return {
    x: tileCx - stageCx,
    y: tileCy - stageCy,
    scale: Math.min(0.95, Math.max(0.08, rawScale)),
  };
}
