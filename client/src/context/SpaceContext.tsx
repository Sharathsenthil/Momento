import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/hooks/useAuth';
import { apiFetch } from '@/lib/api';
import type { CollaborativeSpace, SpaceInvite } from '@/types';

interface SpacesResponse {
  spaces: CollaborativeSpace[];
  pendingInvites: SpaceInvite[];
}

interface SpaceContextValue {
  activeSpaceId: string | null;
  activeSpace: CollaborativeSpace | null;
  spaces: CollaborativeSpace[];
  pendingInvites: SpaceInvite[];
  isLoading: boolean;
  setActiveSpaceId: (spaceId: string | null) => void;
}

const SpaceContext = createContext<SpaceContextValue | undefined>(undefined);

export function SpaceProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { setOverrideTheme, syncFromUser } = useTheme();
  const syncedUserIdRef = useRef<string | null>(null);
  const [activeSpaceId, setActiveSpaceIdState] = useState<string | null>(() => {
    return localStorage.getItem('momento_active_space') || null;
  });

  const spacesQuery = useQuery({
    queryKey: ['spaces', user?.id],
    enabled: Boolean(user),
    queryFn: () => apiFetch<SpacesResponse>('/api/spaces'),
    staleTime: 30_000,
  });

  const spaces = spacesQuery.data?.spaces ?? [];
  const pendingInvites = spacesQuery.data?.pendingInvites ?? [];

  useEffect(() => {
    if (!user) {
      setActiveSpaceIdState(null);
      return;
    }
    if (activeSpaceId && !spacesQuery.isLoading && !spaces.some((s) => s.id === activeSpaceId)) {
      setActiveSpaceIdState(null);
      localStorage.removeItem('momento_active_space');
    }
  }, [user, activeSpaceId, spaces, spacesQuery.isLoading]);

  const setActiveSpaceId = (spaceId: string | null) => {
    setActiveSpaceIdState(spaceId);
    if (spaceId) {
      localStorage.setItem('momento_active_space', spaceId);
    } else {
      localStorage.removeItem('momento_active_space');
    }
  };

  const activeSpace = useMemo(
    () => (activeSpaceId ? spaces.find((s) => s.id === activeSpaceId) ?? null : null),
    [activeSpaceId, spaces],
  );

  // Sync user's saved theme from server once per authenticated user
  useEffect(() => {
    if (!user) {
      syncedUserIdRef.current = null;
      return;
    }
    if (syncedUserIdRef.current !== user.id && user.preferences?.theme) {
      syncedUserIdRef.current = user.id;
      syncFromUser(user.preferences.theme);
    }
  }, [user, syncFromUser]);

  // Follow the space owner's theme when browsing a shared library
  useEffect(() => {
    if (activeSpace?.ownerTheme) {
      setOverrideTheme(activeSpace.ownerTheme);
    } else {
      setOverrideTheme(null);
    }
  }, [activeSpace?.ownerTheme, setOverrideTheme]);

  return (
    <SpaceContext.Provider
      value={{
        activeSpaceId,
        activeSpace,
        spaces,
        pendingInvites,
        isLoading: spacesQuery.isLoading,
        setActiveSpaceId,
      }}
    >
      {children}
    </SpaceContext.Provider>
  );
}

export function useSpace() {
  const ctx = useContext(SpaceContext);
  if (!ctx) throw new Error('useSpace must be used inside SpaceProvider');
  return ctx;
}
