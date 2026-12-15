import { QueryClient } from '@tanstack/react-query';

/**
 * One cache for server data read outside the project store (settings, notifications, logs).
 * Data stays fresh for 30 s, so moving between pages does not refetch; leaving the tab and
 * coming back does not refetch either (staff often keep forms open). Cleared on sign-out / role switch.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 10 * 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

/** The message of a failed query, for showing inline. */
export const errorText = (e: unknown, fallback = 'Unable to load') => (e instanceof Error ? e.message : e ? String(e) : fallback);
