import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../lib/api';
import type { Routine, RoutinePayload } from '../../types/api';
import { TODAY_QUERY_KEY } from '../today/useToday';

export const ROUTINES_QUERY_KEY = ['routines'] as const;

export function routineQueryKey(id: number | undefined) {
  return [...ROUTINES_QUERY_KEY, 'detail', id ?? null] as const;
}

interface RoutineResponse {
  data: Routine;
}

interface RoutineListResponse {
  data: Routine[];
}

function sortRoutines(routines: Routine[]): Routine[] {
  return [...routines].sort(
    (a, b) => a.start_time.localeCompare(b.start_time) || a.id - b.id,
  );
}

export function useRoutines() {
  return useQuery({
    queryKey: ROUTINES_QUERY_KEY,
    queryFn: () => apiFetch<RoutineListResponse>('/routines').then((response) => response.data),
  });
}

export function useRoutine(id: number | undefined) {
  return useQuery({
    queryKey: routineQueryKey(id),
    queryFn: () => apiFetch<RoutineResponse>(`/routines/${id}`).then((response) => response.data),
    enabled: typeof id === 'number' && Number.isInteger(id) && id > 0,
  });
}

/** Any routine change can move a block in or out of today's plan, so refresh both lists. */
function useInvalidateRoutineViews() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ROUTINES_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: TODAY_QUERY_KEY });
  };
}

export function useCreateRoutine() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateRoutineViews();

  return useMutation<Routine, Error, RoutinePayload>({
    mutationFn: (payload) =>
      apiFetch<RoutineResponse>('/routines', { method: 'POST', body: payload }).then(
        (response) => response.data,
      ),
    onSuccess: (routine) => {
      queryClient.setQueryData<Routine[]>(ROUTINES_QUERY_KEY, (current) =>
        current ? sortRoutines([...current.filter((item) => item.id !== routine.id), routine]) : current,
      );
      queryClient.setQueryData(routineQueryKey(routine.id), routine);
      invalidate();
    },
  });
}

export interface UpdateRoutineVariables {
  id: number;
  payload: RoutinePayload;
}

export function useUpdateRoutine() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateRoutineViews();

  return useMutation<Routine, Error, UpdateRoutineVariables>({
    mutationFn: ({ id, payload }) =>
      apiFetch<RoutineResponse>(`/routines/${id}`, { method: 'PUT', body: payload }).then(
        (response) => response.data,
      ),
    onSuccess: (routine, { id }) => {
      queryClient.setQueryData<Routine[]>(ROUTINES_QUERY_KEY, (current) =>
        current
          ? sortRoutines(current.map((item) => (item.id === id ? routine : item)))
          : current,
      );
      queryClient.setQueryData(routineQueryKey(id), routine);
      invalidate();
    },
  });
}

export function useDeleteRoutine() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateRoutineViews();

  return useMutation<void, Error, number>({
    mutationFn: (id) => apiFetch<void>(`/routines/${id}`, { method: 'DELETE' }),
    onSuccess: (_result, id) => {
      queryClient.setQueryData<Routine[]>(ROUTINES_QUERY_KEY, (current) =>
        current ? current.filter((item) => item.id !== id) : current,
      );
      queryClient.removeQueries({ queryKey: routineQueryKey(id), exact: true });
      invalidate();
    },
  });
}
