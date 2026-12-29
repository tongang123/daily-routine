import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '../../lib/api';
import type { Routine } from '../../types/api';
import { RoutinesPage } from './RoutinesPage';

const { apiFetchMock } = vi.hoisted(() => ({ apiFetchMock: vi.fn() }));

vi.mock('../../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api')>();
  return { ...actual, apiFetch: apiFetchMock };
});

vi.mock('../../auth/useAuth', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: { id: 7, name: 'Maya Chen', email: 'maya@example.com', timezone: 'Asia/Phnom_Penh' },
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    refreshUser: vi.fn(),
  }),
}));

interface MockOptions {
  method?: string;
  body?: unknown;
}

function makeRoutine(
  id: number,
  title: string,
  overrides: Partial<Routine> = {},
): Routine {
  return {
    id,
    title,
    category: 'study',
    notes: null,
    start_time: '09:00:00',
    end_time: '10:00:00',
    days_of_week: [1, 2, 3, 4, 5, 6, 7],
    is_active: true,
    created_at: null,
    updated_at: null,
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function standardRoutines(): Routine[] {
  return [
    makeRoutine(1, 'Morning pages', {
      category: 'study',
      notes: 'Three pages, longhand.',
      start_time: '09:00:00',
      end_time: '10:00:00',
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
    }),
    makeRoutine(2, 'Deep work', {
      category: 'work',
      start_time: '13:00:00',
      end_time: '15:00:00',
      days_of_week: [1, 2, 3, 4, 5],
    }),
    makeRoutine(3, 'Call the bank', {
      category: 'todo',
      notes: 'Before 3pm.',
      start_time: '11:00:00',
      end_time: '11:30:00',
      days_of_week: [1, 3, 5],
    }),
    makeRoutine(4, 'Evening stretch', {
      category: 'other',
      start_time: '20:00:00',
      end_time: '20:30:00',
      days_of_week: [6, 7],
    }),
    makeRoutine(5, 'Old reading', {
      category: 'study',
      start_time: '07:00:00',
      end_time: '07:45:00',
      days_of_week: [1, 2, 3, 4, 5],
      is_active: false,
    }),
  ];
}

const getCalls = () =>
  apiFetchMock.mock.calls.filter(([path, options]) => path === '/routines' && (options?.method ?? 'GET') === 'GET')
    .length;

function renderRoutines() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/routines']}>
        <Routes>
          <Route path="/routines" element={<RoutinesPage />} />
          <Route path="/routines/new" element={<div>New routine page</div>} />
          <Route path="/routines/:id/edit" element={<div>Edit routine page</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  apiFetchMock.mockReset();
});

describe('RoutinesPage — list', () => {
  it('shows the header CTA and an inviting empty state when there are no routines', async () => {
    apiFetchMock.mockResolvedValue({ data: [] });

    renderRoutines();

    expect(await screen.findByRole('heading', { level: 1, name: 'Routines' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'No routines yet' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add routine' })).toHaveAttribute('href', '/routines/new');
    expect(screen.getByRole('link', { name: 'Add your first routine' })).toHaveAttribute(
      'href',
      '/routines/new',
    );
    expect(screen.queryByRole('region', { name: 'Active' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Paused' })).not.toBeInTheDocument();
  });

  it('groups active and paused routines, sorts by start time and summarises each block', async () => {
    const routines = standardRoutines();
    // Returned out of order to prove the page sorts by start time.
    apiFetchMock.mockResolvedValue({ data: [routines[3], routines[2], routines[0], routines[4], routines[1]] });

    renderRoutines();

    const active = await screen.findByRole('region', { name: 'Active' });
    const activeRows = within(active).getAllByRole('listitem');
    expect(activeRows).toHaveLength(4);
    expect(
      within(active)
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(['Morning pages', 'Call the bank', 'Deep work', 'Evening stretch']);
    expect(within(active).getByText('4')).toBeInTheDocument();

    const first = activeRows[0];
    expect(within(first).getByText('09:00 – 10:00')).toBeInTheDocument();
    expect(within(first).getByText('Study')).toBeInTheDocument();
    expect(within(first).getByText('Every day')).toBeInTheDocument();
    expect(within(first).getByText('Three pages, longhand.')).toBeInTheDocument();
    expect(within(first).getByRole('heading', { level: 3, name: 'Morning pages' })).toBeInTheDocument();
    expect(within(first).getByRole('link', { name: 'Edit Morning pages' })).toHaveAttribute(
      'href',
      '/routines/1/edit',
    );

    expect(within(activeRows[1]).getByText('Mon, Wed, Fri')).toBeInTheDocument();
    expect(within(activeRows[2]).getByText('Weekdays')).toBeInTheDocument();
    expect(within(activeRows[2]).getByText('Work')).toBeInTheDocument();
    expect(within(activeRows[3]).getByText('Weekends')).toBeInTheDocument();
    expect(within(activeRows[3]).getByText('Other')).toBeInTheDocument();

    const paused = screen.getByRole('region', { name: 'Paused' });
    const pausedRows = within(paused).getAllByRole('listitem');
    expect(pausedRows).toHaveLength(1);
    expect(within(pausedRows[0]).getByRole('heading', { level: 3, name: 'Old reading' })).toBeInTheDocument();
    expect(within(pausedRows[0]).getByText('Paused')).toBeInTheDocument();
    expect(within(pausedRows[0]).getByRole('button', { name: 'Resume Old reading' })).toBeInTheDocument();
    expect(within(pausedRows[0]).queryByText(/Next reminder/)).not.toBeInTheDocument();
  });

  it('omits the Active section when every routine is paused', async () => {
    apiFetchMock.mockResolvedValue({
      data: [makeRoutine(5, 'Old reading', { is_active: false })],
    });

    renderRoutines();

    expect(await screen.findByRole('region', { name: 'Paused' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Active' })).not.toBeInTheDocument();
  });

  it('shows a loading skeleton while routines are being fetched', async () => {
    const pending = deferred<unknown>();
    apiFetchMock.mockReturnValue(pending.promise);

    renderRoutines();

    expect(screen.getByRole('status')).toHaveTextContent('Loading routines…');
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument();

    await act(async () => {
      pending.resolve({ data: [makeRoutine(1, 'Morning pages')] });
    });

    expect(await screen.findByRole('heading', { level: 3, name: 'Morning pages' })).toBeInTheDocument();
  });

  it('shows an error panel and retries the request', async () => {
    let attempts = 0;
    apiFetchMock.mockImplementation(() => {
      attempts += 1;
      if (attempts === 1) {
        return Promise.reject(new ApiError('Server Error', 500));
      }
      return Promise.resolve({ data: [makeRoutine(1, 'Morning pages')] });
    });

    const user = userEvent.setup();
    renderRoutines();

    expect(await screen.findByRole('heading', { name: 'Couldn’t load your routines' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Check your connection and try again.');

    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('heading', { level: 3, name: 'Morning pages' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Couldn’t load your routines' })).not.toBeInTheDocument();
    expect(attempts).toBe(2);
  });
});

describe('RoutinesPage — pause, resume and delete', () => {
  it('pauses and resumes a routine with the full payload and moves it between sections', async () => {
    let routines = [
      makeRoutine(1, 'Morning pages', { notes: 'Three pages, longhand.' }),
      makeRoutine(2, 'Deep work', { category: 'work', start_time: '13:00:00', end_time: '15:00:00' }),
      makeRoutine(5, 'Old reading', { is_active: false, start_time: '07:00:00', end_time: '07:45:00' }),
    ];
    const pauseRequest = deferred<unknown>();
    const resumeRequest = deferred<unknown>();
    const putBodies: unknown[] = [];

    apiFetchMock.mockImplementation((path: string, options: MockOptions = {}) => {
      const method = options.method ?? 'GET';
      if (path === '/routines' && method === 'GET') {
        return Promise.resolve({ data: routines.map((routine) => ({ ...routine })) });
      }
      if (path === '/routines/1' && method === 'PUT') {
        putBodies.push(options.body);
        return putBodies.length === 1 ? pauseRequest.promise : resumeRequest.promise;
      }
      return Promise.reject(new Error(`Unexpected request: ${method} ${path}`));
    });

    const user = userEvent.setup();
    renderRoutines();

    await screen.findByRole('region', { name: 'Active' });
    await user.click(screen.getByRole('button', { name: 'Pause Morning pages' }));

    expect(putBodies[0]).toEqual({
      title: 'Morning pages',
      category: 'study',
      notes: 'Three pages, longhand.',
      start_time: '09:00',
      end_time: '10:00',
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
      is_active: false,
    });
    const pausing = screen.getByRole('button', { name: 'Pause Morning pages' });
    expect(pausing).toBeDisabled();
    expect(pausing).toHaveTextContent('Pausing…');

    routines = routines.map((routine) =>
      routine.id === 1 ? { ...routine, is_active: false } : routine,
    );
    await act(async () => {
      pauseRequest.resolve({ data: { ...routines[0] } });
    });

    const resume = await screen.findByRole('button', { name: 'Resume Morning pages' });
    await waitFor(() => expect(resume).toBeEnabled());
    expect(getCalls()).toBeGreaterThanOrEqual(2);

    const activeAfterPause = screen.getByRole('region', { name: 'Active' });
    expect(
      within(activeAfterPause)
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(['Deep work']);
    const pausedAfterPause = screen.getByRole('region', { name: 'Paused' });
    expect(
      within(pausedAfterPause)
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(['Old reading', 'Morning pages']);

    await user.click(resume);

    expect(putBodies[1]).toEqual({
      title: 'Morning pages',
      category: 'study',
      notes: 'Three pages, longhand.',
      start_time: '09:00',
      end_time: '10:00',
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
      is_active: true,
    });
    const resuming = screen.getByRole('button', { name: 'Resume Morning pages' });
    expect(resuming).toBeDisabled();
    expect(resuming).toHaveTextContent('Resuming…');

    routines = routines.map((routine) =>
      routine.id === 1 ? { ...routine, is_active: true } : routine,
    );
    await act(async () => {
      resumeRequest.resolve({ data: { ...routines[0] } });
    });

    await waitFor(() =>
      expect(
        within(screen.getByRole('region', { name: 'Active' }))
          .getAllByRole('heading', { level: 3 })
          .map((heading) => heading.textContent),
      ).toEqual(['Morning pages', 'Deep work']),
    );
    expect(
      within(screen.getByRole('region', { name: 'Paused' }))
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(['Old reading']);
  });

  it('keeps the routine unchanged and explains when pausing fails', async () => {
    const routines = [makeRoutine(1, 'Morning pages')];
    apiFetchMock.mockImplementation((path: string, options: MockOptions = {}) => {
      const method = options.method ?? 'GET';
      if (path === '/routines' && method === 'GET') {
        return Promise.resolve({ data: routines });
      }
      if (path === '/routines/1' && method === 'PUT') {
        return Promise.reject(new ApiError('Server Error', 500));
      }
      return Promise.reject(new Error(`Unexpected request: ${method} ${path}`));
    });

    const user = userEvent.setup();
    renderRoutines();

    await screen.findByRole('heading', { level: 3, name: 'Morning pages' });
    await user.click(screen.getByRole('button', { name: 'Pause Morning pages' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Couldn’t pause “Morning pages”. Your routine is unchanged — please try again.',
    );
    const active = screen.getByRole('region', { name: 'Active' });
    expect(within(active).getByRole('heading', { level: 3, name: 'Morning pages' })).toBeInTheDocument();
    expect(within(active).getByRole('button', { name: 'Pause Morning pages' })).toBeEnabled();
    expect(screen.queryByRole('region', { name: 'Paused' })).not.toBeInTheDocument();
  });

  it('asks for confirmation before deleting, then removes the routine', async () => {
    let routines = [
      makeRoutine(1, 'Morning pages'),
      makeRoutine(5, 'Old reading', { is_active: false }),
    ];
    const deleteRequest = deferred<void>();

    apiFetchMock.mockImplementation((path: string, options: MockOptions = {}) => {
      const method = options.method ?? 'GET';
      if (path === '/routines' && method === 'GET') {
        return Promise.resolve({ data: routines });
      }
      if (path === '/routines/1' && method === 'DELETE') {
        return deleteRequest.promise;
      }
      return Promise.reject(new Error(`Unexpected request: ${method} ${path}`));
    });

    const user = userEvent.setup();
    renderRoutines();

    await screen.findByRole('heading', { level: 3, name: 'Morning pages' });

    // Cancel first: nothing is deleted.
    await user.click(screen.getByRole('button', { name: 'Delete Morning pages' }));
    let dialog = screen.getByRole('alertdialog', { name: 'Delete “Morning pages”?' });
    expect(within(dialog).getByText(/This removes the block and its reminders for good/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    expect(apiFetchMock.mock.calls.some(([, options]) => options?.method === 'DELETE')).toBe(false);

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete Morning pages' })).toHaveFocus();

    // Confirm: DELETE is called, the button shows a pending state, then the row disappears.
    await user.click(screen.getByRole('button', { name: 'Delete Morning pages' }));
    dialog = screen.getByRole('alertdialog', { name: 'Delete “Morning pages”?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete routine' }));

    expect(apiFetchMock).toHaveBeenCalledWith('/routines/1', { method: 'DELETE' });
    const deleting = within(dialog).getByRole('button', { name: 'Deleting…' });
    expect(deleting).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled();

    routines = routines.filter((routine) => routine.id !== 1);
    await act(async () => {
      deleteRequest.resolve();
    });

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('heading', { level: 3, name: 'Morning pages' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Old reading' })).toBeInTheDocument();
    await waitFor(() => expect(getCalls()).toBeGreaterThanOrEqual(2));
  });

  it('keeps the dialog open with an inline error when deleting fails, and clears it on reopen', async () => {
    const routines = [makeRoutine(1, 'Morning pages')];
    apiFetchMock.mockImplementation((path: string, options: MockOptions = {}) => {
      const method = options.method ?? 'GET';
      if (path === '/routines' && method === 'GET') {
        return Promise.resolve({ data: routines });
      }
      if (path === '/routines/1' && method === 'DELETE') {
        return Promise.reject(new ApiError('Server Error', 500));
      }
      return Promise.reject(new Error(`Unexpected request: ${method} ${path}`));
    });

    const user = userEvent.setup();
    renderRoutines();

    await screen.findByRole('heading', { level: 3, name: 'Morning pages' });
    await user.click(screen.getByRole('button', { name: 'Delete Morning pages' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Delete “Morning pages”?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete routine' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Couldn’t delete “Morning pages”. Please try again.',
    );
    expect(screen.getByRole('alertdialog', { name: 'Delete “Morning pages”?' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Delete routine' })).toBeEnabled();
    expect(screen.getByRole('heading', { level: 3, name: 'Morning pages' })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete Morning pages' }));
    const reopened = screen.getByRole('alertdialog', { name: 'Delete “Morning pages”?' });
    expect(within(reopened).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('navigates to the editor when the title or Edit link is used', async () => {
    apiFetchMock.mockResolvedValue({ data: [makeRoutine(1, 'Morning pages')] });

    const user = userEvent.setup();
    renderRoutines();

    await screen.findByRole('heading', { level: 3, name: 'Morning pages' });
    expect(screen.getByRole('link', { name: 'Morning pages' })).toHaveAttribute('href', '/routines/1/edit');

    await user.click(screen.getByRole('link', { name: 'Edit Morning pages' }));

    expect(await screen.findByText('Edit routine page')).toBeInTheDocument();
  });
});
