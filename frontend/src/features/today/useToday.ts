import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../lib/api';
import type { CompletionResponse, TodayBlock, TodayResponse } from '../../types/api';

export const TODAY_QUERY_KEY = ['today'] as const;

export function useToday() {
  return useQuery({
    queryKey: TODAY_QUERY_KEY,
    queryFn: () => apiFetch<TodayResponse>('/today'),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
}

/**
 * A clock that ticks every second and is anchored to the server's `server_now`
 * so countdowns stay right even when the device clock is off.
 */
export function useServerNow(serverNowIso: string | undefined): number {
  const offsetRef = useRef(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (serverNowIso) {
      const parsed = Date.parse(serverNowIso);
      if (Number.isFinite(parsed)) {
        offsetRef.current = parsed - Date.now();
      }
    }
    setNowMs(Date.now() + offsetRef.current);
    const timer = window.setInterval(() => {
      setNowMs(Date.now() + offsetRef.current);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [serverNowIso]);

  return nowMs;
}

export interface ToggleCompletionVariables {
  routineId: number;
  date: string;
  /** true → mark done (PUT); false → clear completion (DELETE). */
  complete: boolean;
  title: string;
}

/** Applies a completion toggle to a cached Today payload without mutating it. */
export function withOptimisticCompletion(
  today: TodayResponse,
  variables: Pick<ToggleCompletionVariables, 'routineId' | 'date' | 'complete'>,
): TodayResponse {
  const completedAt = variables.complete ? new Date().toISOString() : null;
  const blocks: TodayBlock[] = today.blocks.map((block) =>
    block.id === variables.routineId ? { ...block, completed_at: completedAt } : block,
  );
  return {
    ...today,
    blocks,
    completed_count: blocks.filter((block) => block.completed_at !== null).length,
    total_count: blocks.length,
  };
}

interface ToggleContext {
  previous: TodayResponse | undefined;
}

export function useToggleCompletion() {
  const queryClient = useQueryClient();

  return useMutation<CompletionResponse | void, Error, ToggleCompletionVariables, ToggleContext>({
    mutationFn: ({ routineId, date, complete }) => {
      const path = `/routines/${routineId}/completions/${date}`;
      return complete
        ? apiFetch<CompletionResponse>(path, { method: 'PUT' })
        : apiFetch<void>(path, { method: 'DELETE' });
    },
    onMutate: async (variables) => {
      await queryClient.cancelQueries({ queryKey: TODAY_QUERY_KEY });
      const previous = queryClient.getQueryData<TodayResponse>(TODAY_QUERY_KEY);
      if (previous) {
        queryClient.setQueryData<TodayResponse>(
          TODAY_QUERY_KEY,
          withOptimisticCompletion(previous, variables),
        );
      }
      return { previous };
    },
    onError: (_error, _variables, context) => {
      // Roll the optimistic change back; the server is the source of truth.
      if (context?.previous) {
        queryClient.setQueryData<TodayResponse>(TODAY_QUERY_KEY, context.previous);
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: TODAY_QUERY_KEY });
    },
  });
}
