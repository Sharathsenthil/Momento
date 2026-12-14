import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { LoveThemeAtmosphere } from '@/components/layout/LoveThemeAtmosphere';
import { apiFetch } from '@/lib/api';
import type { ThemePreference } from '@/types';

export type ResolvedTheme = 'light' | 'dark' | 'love';

interface ThemeContextValue {
  theme: ThemePreference;
  resolvedTheme: ResolvedTheme;
  overrideTheme: ThemePreference | null;
  isFollowingSpaceOwner: boolean;
  setTheme: (theme: ThemePreference, persistToServer?: boolean) => void;
  setOverrideTheme: (theme: ThemePreference | null) => void;
  syncFromUser: (theme: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

function getSystemTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function isValidTheme(val: unknown): val is ThemePreference {
  return val === 'light' || val === 'dark' || val === 'system' || val === 'love';
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemePreference>(() => {
    const stored = localStorage.getItem('drivelens_theme');
    return isValidTheme(stored) ? stored : 'love';
  });

  const [overrideTheme, setOverrideTheme] = useState<ThemePreference | null>(null);
  const [systemTheme, setSystemTheme] = useState<'light' | 'dark'>(getSystemTheme);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => setSystemTheme(mq.matches ? 'dark' : 'light');
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const effectiveTheme = overrideTheme ?? theme;
  const resolvedTheme: ResolvedTheme =
    effectiveTheme === 'system' ? systemTheme : effectiveTheme;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('light', 'dark', 'love');
    root.classList.add(resolvedTheme);
  }, [resolvedTheme]);

  const setTheme = useCallback((next: ThemePreference, persistToServer = true) => {
    setThemeState(next);
    localStorage.setItem('drivelens_theme', next);
    if (persistToServer) {
      void apiFetch('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ preferences: { theme: next } }),
      }).catch(() => {
        // Ignore if not authenticated yet
      });
    }
  }, []);

  const syncFromUser = useCallback((serverTheme: ThemePreference) => {
    if (!isValidTheme(serverTheme)) return;
    setThemeState(serverTheme);
    localStorage.setItem('drivelens_theme', serverTheme);
  }, []);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        resolvedTheme,
        overrideTheme,
        isFollowingSpaceOwner: Boolean(overrideTheme),
        setTheme,
        setOverrideTheme,
        syncFromUser,
      }}
    >
      <LoveThemeAtmosphere active={resolvedTheme === 'love'} />
      <div className="relative z-10">{children}</div>
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
