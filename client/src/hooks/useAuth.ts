import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import type { ProfileStats, UserProfile } from '@/types';

interface ProfileResponse {
  user: UserProfile;
  stats: ProfileStats;
}

export function useAuth() {
  const queryClient = useQueryClient();

  const profileQuery = useQuery<ProfileResponse | null>({
    queryKey: ['profile'],
    queryFn: async () => {
      try {
        return await apiFetch<ProfileResponse>('/api/profile');
      } catch (err: unknown) {
        if ((err as { status?: number })?.status === 401) {
          return null;
        }
        throw err;
      }
    },
    retry: (failureCount, err: unknown) => {
      const status = (err as { status?: number })?.status;
      if (status === 401 || status === 403 || status === 404) return false;
      return failureCount < 4;
    },
    retryDelay: (attemptIndex) => Math.min(8000, 2000 * (attemptIndex + 1)),
    retryOnMount: false,
    refetchOnWindowFocus: false,
    staleTime: 60_000,
  });

  const loginMutation = useMutation({
    mutationFn: (body: { email: string; password: string }) =>
      apiFetch<{ user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profile'] });
    },
  });

  const registerMutation = useMutation({
    mutationFn: (body: { displayName: string; email: string; password: string }) =>
      apiFetch<{ user: UserProfile }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profile'] });
    },
  });

  const logoutMutation = useMutation({
    mutationFn: () => apiFetch('/api/auth/logout', { method: 'POST' }),
    onSuccess: () => {
      queryClient.setQueryData(['profile'], null);
      queryClient.clear();
      if (typeof navigator !== 'undefined' && navigator.serviceWorker?.controller) {
        navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_USER_CACHE' });
      }
    },
  });

  return {
    user: profileQuery.data?.user ?? null,
    stats: profileQuery.data?.stats ?? null,
    isLoading: profileQuery.isLoading,
    isError: profileQuery.isError,
    loginMutation,
    registerMutation,
    logoutMutation,
    refetchProfile: profileQuery.refetch,
  };
}
