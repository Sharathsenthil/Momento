import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { animate, useMotionValue } from 'motion/react';
import { useGesture } from '@use-gesture/react';
import type { MediaFileItem } from '@/types';
import { computeHeroFlipDelta, findMediaTileRect, getContainedMediaSize } from './types';

export const SLIDE_GAP_PX = 16;

const SPRING_SNAP = { type: 'spring' as const, stiffness: 380, damping: 34, mass: 0.85 };
const SPRING_ZOOM = { type: 'spring' as const, stiffness: 360, damping: 32, mass: 0.75 };

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function rubberBand(distance: number, factor = 0.28): number {
  return distance * factor;
}

function isDesktopViewport(): boolean {
  return typeof window !== 'undefined' && window.innerWidth >= 768;
}

export function useViewerGestures({
  stageRef,
  item,
  currentIndex,
  hasPrev,
  hasNext,
  showInfo,
  isClosing,
  onSetShowInfo,
  onNavigate,
  onStartClose,
  onFinishClose,
}: {
  stageRef: React.RefObject<HTMLDivElement | null>;
  item: MediaFileItem | undefined;
  currentIndex: number | null;
  hasPrev: boolean;
  hasNext: boolean;
  showInfo: boolean;
  isClosing: boolean;
  onSetShowInfo: (next: boolean) => void;
  onNavigate: (nextIndex: number) => void;
  onStartClose: () => void;
  onFinishClose: () => void;
}) {
  const [stageSize, setStageSize] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1024,
    height: typeof window !== 'undefined' ? window.innerHeight : 768,
  }));
  const [isZoomed, setIsZoomed] = useState(false);

  // MotionValues updated continuously during gestures -> 0 React re-renders per frame
  const trackX = useMotionValue(0);
  const dragX = useMotionValue(0);
  const dragY = useMotionValue(0);
  const dismissScale = useMotionValue(1);
  const bgOpacity = useMotionValue(0);
  const zoomScale = useMotionValue(1);
  const panX = useMotionValue(0);
  const panY = useMotionValue(0);
  const sheetPullY = useMotionValue(0);

  const axisLockRef = useRef<'x' | 'y' | null>(null);
  const isPinchingRef = useRef(false);
  const isNavigatingRef = useRef(false);
  const hasEnteredSessionRef = useRef(false);
  const lastTapRef = useRef<{ at: number; x: number; y: number }>({ at: 0, x: 0, y: 0 });
  const lastTouchAtRef = useRef(0);
  const wheelSwipeAccumRef = useRef(0);
  const wheelSwipeResetTimerRef = useRef<number | null>(null);
  const wheelSwipeCooldownUntilRef = useRef(0);
  const pinchMemoRef = useRef({
    startScale: 1,
    startPanX: 0,
    startPanY: 0,
    focalX: 0,
    focalY: 0,
  });

  const clampPanToBounds = useCallback(
    (px: number, py: number, scale: number) => {
      const el = stageRef.current;
      const rect = el?.getBoundingClientRect();
      const sw = rect?.width || stageSize.width;
      const sh = rect?.height || stageSize.height;
      const { mediaW, mediaH } = getContainedMediaSize(sw, sh, item?.width, item?.height);
      const maxX = Math.max(0, (mediaW * scale - sw) / 2);
      const maxY = Math.max(0, (mediaH * scale - sh) / 2);
      return {
        x: clamp(px, -maxX, maxX),
        y: clamp(py, -maxY, maxY),
      };
    },
    [stageRef, stageSize.width, stageSize.height, item?.width, item?.height],
  );

  // Track stage size, iOS visualViewport resizes & orientation changes
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ width: rect.width, height: rect.height });
        const curScale = zoomScale.get();
        if (curScale > 1.02) {
          const { mediaW, mediaH } = getContainedMediaSize(
            rect.width,
            rect.height,
            item?.width,
            item?.height,
          );
          const maxX = Math.max(0, (mediaW * curScale - rect.width) / 2);
          const maxY = Math.max(0, (mediaH * curScale - rect.height) / 2);
          panX.set(clamp(panX.get(), -maxX, maxX));
          panY.set(clamp(panY.get(), -maxY, maxY));
        }
      }
    };
    update();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    ro?.observe(el);
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    window.visualViewport?.addEventListener('resize', update);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      window.visualViewport?.removeEventListener('resize', update);
    };
  }, [stageRef, currentIndex, showInfo, item?.width, item?.height, zoomScale, panX, panY]);

  // Hero shared-element open animation on first viewer mount (0 -> open)
  useLayoutEffect(() => {
    if (currentIndex === null || !item) {
      hasEnteredSessionRef.current = false;
      return;
    }

    if (!hasEnteredSessionRef.current) {
      hasEnteredSessionRef.current = true;
      const el = stageRef.current;
      const stageRect = el?.getBoundingClientRect() ?? {
        left: 0,
        top: 0,
        width: window.innerWidth,
        height: window.innerHeight,
      };
      const tileRect = findMediaTileRect(item.id);
      const hero = computeHeroFlipDelta(tileRect, stageRect, item);

      dragX.set(hero.x);
      dragY.set(hero.y);
      dismissScale.set(hero.scale);
      bgOpacity.set(0);

      animate(dragX, 0, SPRING_SNAP);
      animate(dragY, 0, SPRING_SNAP);
      animate(dismissScale, 1, SPRING_SNAP);
      animate(bgOpacity, 1, { duration: 0.22, ease: 'easeOut' });
    }
  }, [currentIndex, item, stageRef, dragX, dragY, dismissScale, bgOpacity]);

  // Reset per-slide zoom, pan, and carousel track when switching slides
  useLayoutEffect(() => {
    trackX.set(0);
    zoomScale.set(1);
    panX.set(0);
    panY.set(0);
    sheetPullY.set(0);
    isNavigatingRef.current = false;
    setIsZoomed(false);
  }, [currentIndex, trackX, zoomScale, panX, panY, sheetPullY]);

  const animateCloseToHero = useCallback(() => {
    if (isClosing) return;
    const el = stageRef.current;
    const stageRect = el?.getBoundingClientRect() ?? {
      left: 0,
      top: 0,
      width: window.innerWidth,
      height: window.innerHeight,
    };
    const tileRect = findMediaTileRect(item?.id);
    const target = computeHeroFlipDelta(tileRect, stageRect, item);

    zoomScale.set(1);
    panX.set(0);
    panY.set(0);
    onStartClose();

    let finished = false;
    const finishOnce = () => {
      if (finished) return;
      finished = true;
      onFinishClose();
    };

    const closeSpring = { ...SPRING_SNAP, stiffness: 420, damping: 36 };
    animate(dragX, target.x, closeSpring);
    animate(dragY, target.y, closeSpring);
    animate(dismissScale, target.scale, closeSpring);
    animate(bgOpacity, 0, {
      duration: 0.2,
      ease: 'easeOut',
      onComplete: finishOnce,
    });
    window.setTimeout(finishOnce, 240);
  }, [
    isClosing,
    stageRef,
    item,
    zoomScale,
    panX,
    panY,
    onStartClose,
    onFinishClose,
    dragX,
    dragY,
    dismissScale,
    bgOpacity,
  ]);

  const resetZoomAnimated = useCallback(() => {
    animate(zoomScale, 1, SPRING_ZOOM);
    animate(panX, 0, SPRING_ZOOM);
    animate(panY, 0, SPRING_ZOOM);
    setIsZoomed(false);
  }, [zoomScale, panX, panY]);

  const applyDoubleTapZoom = useCallback(
    (clientX: number, clientY: number) => {
      if (!item || item.mediaType !== 'image') return;
      if (zoomScale.get() > 1.05) {
        resetZoomAnimated();
        return;
      }
      const el = stageRef.current;
      const rect = el?.getBoundingClientRect();
      const sw = rect?.width || stageSize.width;
      const sh = rect?.height || stageSize.height;
      const centerX = (rect?.left ?? 0) + sw / 2;
      const centerY = (rect?.top ?? 0) + sh / 2;
      const nextScale = 2.5;
      const fx = clientX - centerX;
      const fy = clientY - centerY;
      const clamped = clampPanToBounds(-fx * (nextScale - 1), -fy * (nextScale - 1), nextScale);

      animate(zoomScale, nextScale, SPRING_ZOOM);
      animate(panX, clamped.x, SPRING_ZOOM);
      animate(panY, clamped.y, SPRING_ZOOM);
      setIsZoomed(true);
    },
    [item, zoomScale, resetZoomAnimated, stageRef, stageSize.width, stageSize.height, clampPanToBounds, panX, panY],
  );

  const zoomByStep = useCallback(
    (factor: number) => {
      if (!item || item.mediaType !== 'image') return;
      const nextScale = clamp(Number((zoomScale.get() * factor).toFixed(3)), 1, 5);
      if (nextScale <= 1.04) {
        resetZoomAnimated();
        return;
      }
      const clamped = clampPanToBounds(panX.get(), panY.get(), nextScale);
      animate(zoomScale, nextScale, SPRING_ZOOM);
      animate(panX, clamped.x, SPRING_ZOOM);
      animate(panY, clamped.y, SPRING_ZOOM);
      setIsZoomed(true);
    },
    [item, zoomScale, resetZoomAnimated, clampPanToBounds, panX, panY],
  );

  const handleStageDoubleClick = useCallback(
    (clientX: number, clientY: number) => {
      // Avoid double-toggling when mobile browsers fire a synthetic dblclick right after touch
      if (Date.now() - lastTouchAtRef.current < 450) return;
      applyDoubleTapZoom(clientX, clientY);
    },
    [applyDoubleTapZoom],
  );

  const commitSlideNavigation = useCallback(
    (direction: 'prev' | 'next') => {
      if (currentIndex === null || isNavigatingRef.current) return;
      if (direction === 'prev' && !hasPrev) return;
      if (direction === 'next' && !hasNext) return;
      isNavigatingRef.current = true;
      const stride = stageSize.width + SLIDE_GAP_PX;
      const targetX = direction === 'next' ? -stride : stride;

      animate(trackX, targetX, {
        type: 'spring',
        stiffness: 420,
        damping: 38,
        mass: 0.7,
        onComplete: () => {
          onNavigate(direction === 'next' ? currentIndex + 1 : currentIndex - 1);
        },
      });
    },
    [currentIndex, hasPrev, hasNext, stageSize.width, trackX, onNavigate],
  );

  // Desktop mouse wheel zoom, laptop trackpad pinch (ctrlKey), & horizontal trackpad swipe
  useEffect(() => {
    const el = stageRef.current;
    if (!el || currentIndex === null || !item) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const prevScale = zoomScale.get();

      // Horizontal two-finger trackpad scroll / swipe
      if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.35 && Math.abs(e.deltaX) > 3) {
        if (prevScale > 1.04 && item.mediaType === 'image') {
          const clamped = clampPanToBounds(panX.get() - e.deltaX, panY.get() - e.deltaY, prevScale);
          panX.set(clamped.x);
          panY.set(clamped.y);
          return;
        }
        if ((!showInfo || isDesktopViewport()) && Date.now() >= wheelSwipeCooldownUntilRef.current) {
          wheelSwipeAccumRef.current += e.deltaX;
          if (wheelSwipeResetTimerRef.current) {
            window.clearTimeout(wheelSwipeResetTimerRef.current);
          }
          wheelSwipeResetTimerRef.current = window.setTimeout(() => {
            wheelSwipeAccumRef.current = 0;
          }, 160);
          if (Math.abs(wheelSwipeAccumRef.current) >= 48) {
            const dir = wheelSwipeAccumRef.current > 0 ? 'next' : 'prev';
            wheelSwipeAccumRef.current = 0;
            wheelSwipeCooldownUntilRef.current = Date.now() + 380;
            commitSlideNavigation(dir);
          }
        }
        return;
      }

      if (item.mediaType !== 'image') return;

      // Trackpad pinch (ctrlKey) or continuous fine wheel uses smooth exponential scale;
      // notched mouse wheel uses crisp 1.15 / 0.87 zoom steps
      const deltaFactor =
        e.ctrlKey || Math.abs(e.deltaY) < 16
          ? Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.008))
          : e.deltaY < 0
            ? 1.15
            : 0.87;
      const nextScale = clamp(Number((prevScale * deltaFactor).toFixed(3)), 1, 5);

      if (nextScale <= 1.02) {
        zoomScale.set(1);
        panX.set(0);
        panY.set(0);
        setIsZoomed(false);
        return;
      }

      const rect = el.getBoundingClientRect();
      const fx = e.clientX - (rect.left + rect.width / 2);
      const fy = e.clientY - (rect.top + rect.height / 2);
      const ratio = nextScale / prevScale;
      const rawPanX = fx - (fx - panX.get()) * ratio;
      const rawPanY = fy - (fy - panY.get()) * ratio;
      const clamped = clampPanToBounds(rawPanX, rawPanY, nextScale);

      zoomScale.set(nextScale);
      panX.set(clamped.x);
      panY.set(clamped.y);
      setIsZoomed(true);
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
      if (wheelSwipeResetTimerRef.current) {
        window.clearTimeout(wheelSwipeResetTimerRef.current);
      }
    };
  }, [
    stageRef,
    currentIndex,
    item,
    showInfo,
    zoomScale,
    panX,
    panY,
    clampPanToBounds,
    commitSlideNavigation,
  ]);

  // Prevent Safari proprietary gesturestart/gesturechange viewport zoom on viewer stage
  useEffect(() => {
    const el = stageRef.current;
    if (!el || currentIndex === null) return;
    const prevent = (e: Event) => e.preventDefault();
    el.addEventListener('gesturestart', prevent, { passive: false });
    el.addEventListener('gesturechange', prevent, { passive: false });
    return () => {
      el.removeEventListener('gesturestart', prevent);
      el.removeEventListener('gesturechange', prevent);
    };
  }, [stageRef, currentIndex]);

  const bindGestures = useGesture(
    {
      onPinchStart: ({ origin }) => {
        if (!item || item.mediaType !== 'image' || (showInfo && !isDesktopViewport())) return;
        isPinchingRef.current = true;
        const rect = stageRef.current?.getBoundingClientRect();
        const cx = (rect?.left ?? 0) + (rect?.width ?? stageSize.width) / 2;
        const cy = (rect?.top ?? 0) + (rect?.height ?? stageSize.height) / 2;
        pinchMemoRef.current = {
          startScale: zoomScale.get(),
          startPanX: panX.get(),
          startPanY: panY.get(),
          focalX: origin[0] - cx,
          focalY: origin[1] - cy,
        };
      },
      onPinch: ({ offset: [scale], origin }) => {
        if (!item || item.mediaType !== 'image' || (showInfo && !isDesktopViewport())) return;
        const nextScale = clamp(scale, 0.85, 5);
        const memo = pinchMemoRef.current;
        const rect = stageRef.current?.getBoundingClientRect();
        const cx = (rect?.left ?? 0) + (rect?.width ?? stageSize.width) / 2;
        const cy = (rect?.top ?? 0) + (rect?.height ?? stageSize.height) / 2;
        const curFocalX = origin[0] - cx;
        const curFocalY = origin[1] - cy;
        const ratio = nextScale / memo.startScale;

        const targetX = curFocalX - (memo.focalX - memo.startPanX) * ratio;
        const targetY = curFocalY - (memo.focalY - memo.startPanY) * ratio;
        const clamped =
          nextScale <= 1
            ? { x: 0, y: 0 }
            : clampPanToBounds(targetX, targetY, nextScale);

        zoomScale.set(nextScale);
        panX.set(clamped.x);
        panY.set(clamped.y);
        if (nextScale > 1.04) {
          setIsZoomed(true);
        }
      },
      onPinchEnd: ({ offset: [scale] }) => {
        isPinchingRef.current = false;
        if (scale <= 1.05) {
          resetZoomAnimated();
        } else {
          const clampedScale = clamp(scale, 1, 5);
          const clamped = clampPanToBounds(panX.get(), panY.get(), clampedScale);
          animate(zoomScale, clampedScale, SPRING_ZOOM);
          animate(panX, clamped.x, SPRING_ZOOM);
          animate(panY, clamped.y, SPRING_ZOOM);
          setIsZoomed(true);
        }
      },
      onDragStart: ({ event }) => {
        if ('touches' in event) {
          lastTouchAtRef.current = Date.now();
        }
        if (isPinchingRef.current || isClosing || isNavigatingRef.current) return;
        axisLockRef.current = null;
        if ('touches' in event && event.touches.length === 1 && !showInfo) {
          const t = event.touches[0];
          const now = Date.now();
          const dt = now - lastTapRef.current.at;
          const dist = Math.hypot(t.clientX - lastTapRef.current.x, t.clientY - lastTapRef.current.y);
          if (dt < 280 && dist < 36) {
            lastTapRef.current.at = 0;
            applyDoubleTapZoom(t.clientX, t.clientY);
          } else {
            lastTapRef.current = { at: now, x: t.clientX, y: t.clientY };
          }
        }
      },
      onDrag: ({ first, last, movement: [mx, my], velocity: [vx, vy], direction: [dxDir, dyDir], delta: [dx, dy], touches, tap }) => {
        if (tap || touches > 1 || isPinchingRef.current || isClosing || isNavigatingRef.current) {
          return;
        }
        if (first) {
          axisLockRef.current = null;
        }

        const currentZoom = zoomScale.get();
        if (currentZoom > 1.04 && item?.mediaType === 'image') {
          const clamped = clampPanToBounds(panX.get() + dx, panY.get() + dy, currentZoom);
          panX.set(clamped.x);
          panY.set(clamped.y);
          if (last) {
            const flicked = clampPanToBounds(
              panX.get() + vx * dxDir * 90,
              panY.get() + vy * dyDir * 90,
              currentZoom,
            );
            animate(panX, flicked.x, SPRING_ZOOM);
            animate(panY, flicked.y, SPRING_ZOOM);
          }
          return;
        }

        // Lock primary swipe/drag axis cleanly once threshold exceeded
        if (!axisLockRef.current) {
          if (Math.abs(mx) > 7 || Math.abs(my) > 7) {
            axisLockRef.current = Math.abs(mx) >= Math.abs(my) ? 'x' : 'y';
          } else {
            return;
          }
        }

        // Horizontal 3-panel carousel swipe (at 1x zoom; allowed on desktop even when right-side details are open)
        if (axisLockRef.current === 'x' && (!showInfo || isDesktopViewport())) {
          const damped =
            (mx > 0 && !hasPrev) || (mx < 0 && !hasNext) ? rubberBand(mx, 0.25) : mx;
          trackX.set(damped);

          if (last) {
            const threshold = Math.min(100, stageSize.width * 0.24);
            const passed = Math.abs(mx) > threshold || (vx > 0.4 && Math.abs(mx) > 25);
            if (passed && mx < 0 && hasNext) {
              commitSlideNavigation('next');
            } else if (passed && mx > 0 && hasPrev) {
              commitSlideNavigation('prev');
            } else {
              animate(trackX, 0, SPRING_SNAP);
            }
          }
          return;
        }

        // Vertical axis: drag-down-to-dismiss OR mobile drag-up-details
        if (axisLockRef.current === 'y') {
          if (showInfo) {
            if (isDesktopViewport()) return;
            if (my > 0) {
              sheetPullY.set(clamp(my, 0, 260));
            }
            if (last) {
              if (my > 55 || (vy > 0.4 && my > 20)) {
                sheetPullY.set(0);
                onSetShowInfo(false);
              } else {
                animate(sheetPullY, 0, SPRING_SNAP);
              }
            }
            return;
          }

          if (my > 0) {
            // Dragging down: shrink photo under finger + fade dark backdrop
            dragX.set(mx * 0.55);
            dragY.set(my);
            dismissScale.set(clamp(1 - my / 720, 0.6, 1));
            bgOpacity.set(clamp(1 - my / 340, 0.15, 1));

            if (last) {
              if (my > 105 || (vy > 0.5 && my > 45)) {
                animateCloseToHero();
              } else {
                animate(dragX, 0, SPRING_SNAP);
                animate(dragY, 0, SPRING_SNAP);
                animate(dismissScale, 1, SPRING_SNAP);
                animate(bgOpacity, 1, SPRING_SNAP);
              }
            }
          } else if (!isDesktopViewport()) {
            // Dragging up on small screens: live interactive reveal of details sheet
            sheetPullY.set(clamp(my, -220, 0));
            if (last) {
              if (my < -50 || (vy > 0.35 && my < -20)) {
                sheetPullY.set(0);
                onSetShowInfo(true);
              } else {
                animate(sheetPullY, 0, SPRING_SNAP);
              }
            }
          }
        }
      },
    },
    {
      target: undefined,
      drag: {
        filterTaps: true,
        pointer: { touch: true },
        from: () => [0, 0],
      },
      pinch: {
        scaleBounds: { min: 0.85, max: 5 },
        from: () => [zoomScale.get(), 0],
      },
    },
  );

  return {
    stageSize,
    isZoomed,
    trackX,
    dragX,
    dragY,
    dismissScale,
    bgOpacity,
    zoomScale,
    panX,
    panY,
    sheetPullY,
    bindGestures,
    applyDoubleTapZoom,
    handleStageDoubleClick,
    zoomByStep,
    resetZoomAnimated,
    commitSlideNavigation,
    animateCloseToHero,
  };
}
