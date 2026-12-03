import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';

export const AUTO_LOCK_OPTIONS = [
  { value: 0, label: 'Immediately (when leaving app)' },
  { value: 30, label: 'After 30 seconds' },
  { value: 60, label: 'After 1 minute' },
  { value: 300, label: 'After 5 minutes' },
  { value: 900, label: 'After 15 minutes' },
] as const;

interface LockContextValue {
  isLockEnabled: boolean;
  isLocked: boolean;
  unlock: () => void;
  lockNow: () => void;
}

const LockContext = createContext<LockContextValue>({
  isLockEnabled: false,
  isLocked: false,
  unlock: () => undefined,
  lockNow: () => undefined,
});

export function LockProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const isLockEnabled = Boolean(user?.appLock?.enabled);
  const autoLockSeconds = user?.appLock?.autoLockSeconds ?? 60;

  const [unlocked, setUnlocked] = useState(false);
  const lastActivityRef = useRef<number>(Date.now());
  const hiddenAtRef = useRef<number | null>(null);

  useEffect(() => {
    if (!user || !isLockEnabled) {
      setUnlocked(false);
      hiddenAtRef.current = null;
    }
  }, [user, isLockEnabled]);

  const unlock = useCallback(() => {
    lastActivityRef.current = Date.now();
    hiddenAtRef.current = null;
    setUnlocked(true);
  }, []);

  const lockNow = useCallback(() => {
    hiddenAtRef.current = null;
    setUnlocked(false);
  }, []);

  useEffect(() => {
    if (!isLockEnabled || !unlocked) {
      return;
    }

    let lastRecorded = Date.now();
    const recordActivity = () => {
      const now = Date.now();
      if (now - lastRecorded >= 1000) {
        lastRecorded = now;
        lastActivityRef.current = now;
      }
    };

    const checkTimeout = () => {
      const baseline = hiddenAtRef.current ?? lastActivityRef.current;
      if (autoLockSeconds === 0 || Date.now() - baseline >= autoLockSeconds * 1000) {
        hiddenAtRef.current = null;
        setUnlocked(false);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
        if (autoLockSeconds === 0) {
          setUnlocked(false);
        }
      } else if (document.visibilityState === 'visible') {
        checkTimeout();
        hiddenAtRef.current = null;
        lastActivityRef.current = Date.now();
      }
    };

    const handlePageHide = () => {
      hiddenAtRef.current = Date.now();
      if (autoLockSeconds === 0) {
        setUnlocked(false);
      }
    };

    window.addEventListener('pointerdown', recordActivity, { passive: true });
    window.addEventListener('touchstart', recordActivity, { passive: true });
    window.addEventListener('keydown', recordActivity);
    window.addEventListener('scroll', recordActivity, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);

    const intervalId =
      autoLockSeconds > 0
        ? window.setInterval(() => {
            if (Date.now() - lastActivityRef.current >= autoLockSeconds * 1000) {
              setUnlocked(false);
            }
          }, 5000)
        : undefined;

    return () => {
      window.removeEventListener('pointerdown', recordActivity);
      window.removeEventListener('touchstart', recordActivity);
      window.removeEventListener('keydown', recordActivity);
      window.removeEventListener('scroll', recordActivity);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
      if (intervalId !== undefined) {
        window.clearInterval(intervalId);
      }
    };
  }, [isLockEnabled, unlocked, autoLockSeconds]);

  const isLocked = isLockEnabled && !unlocked;

  return (
    <LockContext.Provider value={{ isLockEnabled, isLocked, unlock, lockNow }}>
      {children}
    </LockContext.Provider>
  );
}

export function useAppLock() {
  return useContext(LockContext);
}
