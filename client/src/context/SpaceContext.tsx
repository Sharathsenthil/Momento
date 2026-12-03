import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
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
