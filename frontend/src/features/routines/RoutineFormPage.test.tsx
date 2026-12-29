import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '../../lib/api';
import type { Routine } from '../../types/api';
import { RoutineFormPage } from './RoutineFormPage';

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

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const bankRoutine: Routine = {
  id: 9,
  title: 'Call the bank',
  category: 'todo',
  notes: 'Ask about the fee',
  start_time: '09:30:00',
  end_time: '10:15:00',
  days_of_week: [1, 3, 5],
  is_active: true,
  created_at: '2026-12-01T08:00:00.000Z',
  updated_at: '2026-12-01T08:00:00.000Z',
};

function renderForm(path = '/routines/new') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/routines" element={<div>Routines list</div>} />
          <Route path="/routines/new" element={<RoutineFormPage />} />
          <Route path="/routines/:id/edit" element={<RoutineFormPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const callsTo = (method: string, path?: string) =>
  apiFetchMock.mock.calls.filter(
    ([callPath, options]) =>
      (options?.method ?? 'GET') === method && (path === undefined || callPath === path),
  );

const titleInput = () => screen.getByLabelText('Title');
const startsInput = () => screen.getByLabelText('Starts');
const endsInput = () => screen.getByLabelText('Ends');
const notesInput = () => screen.getByLabelText(/Notes/);
const switchInput = () => screen.getByRole('switch', { name: 'Active' });

beforeEach(() => {
  apiFetchMock.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('RoutineFormPage — create', () => {
  it('shows inline validation errors instead of calling the API', async () => {
    apiFetchMock.mockRejectedValue(new Error('The API should not be called'));
    const user = userEvent.setup();
    renderForm();

    expect(screen.getByRole('heading', { level: 1, name: 'Add a routine' })).toBeInTheDocument();
    expect(switchInput()).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('button', { name: 'Every day' })).toHaveAttribute('aria-pressed', 'true');

    // Empty title.
    await user.click(screen.getByRole('button', { name: 'Save routine' }));
    expect(await screen.findByText('Give this block a title.')).toBeInTheDocument();
    expect(titleInput()).toHaveAttribute('aria-invalid', 'true');
    expect(titleInput()).toHaveAttribute('aria-describedby', 'routine-title-error');

    // End time not after start time.
    await user.type(titleInput(), 'Read chapter 4');
    fireEvent.change(startsInput(), { target: { value: '10:00' } });
    fireEvent.change(endsInput(), { target: { value: '09:00' } });
    await user.click(screen.getByRole('button', { name: 'Save routine' }));
    expect(await screen.findByText('End time must be after start time.')).toBeInTheDocument();
    expect(endsInput()).toHaveAttribute('aria-invalid', 'true');

    fireEvent.change(startsInput(), { target: { value: '09:00' } });
    fireEvent.change(endsInput(), { target: { value: '10:00' } });

    // At least one weekday.
    for (const day of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']) {
      await user.click(screen.getByRole('button', { name: day }));
    }
    expect(await screen.findByText('Pick at least one day.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Every day' })).toHaveAttribute('aria-pressed', 'false');

    // Notes limit and counter.
    fireEvent.change(notesInput(), { target: { value: 'n'.repeat(501) } });
    expect(screen.getByText('501/500')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save routine' }));
    expect(await screen.findByText('Keep notes to 500 characters or fewer.')).toBeInTheDocument();

    expect(callsTo('POST')).toHaveLength(0);
    expect(screen.queryByText('Routines list')).not.toBeInTheDocument();
  });

  it('submits the trimmed payload, shows a pending state and returns to the list', async () => {
    const request = deferred<unknown>();
    apiFetchMock.mockReturnValue(request.promise);
    const user = userEvent.setup();
    renderForm();

    await user.type(titleInput(), '  Deep work  ');
    await user.click(screen.getByRole('button', { name: 'Work' }));
    expect(screen.getByRole('button', { name: 'Work' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Study' })).toHaveAttribute('aria-pressed', 'false');

    fireEvent.change(startsInput(), { target: { value: '09:30' } });
    fireEvent.change(endsInput(), { target: { value: '10:45' } });

    await user.click(screen.getByRole('button', { name: 'Weekdays' }));
    expect(screen.getByRole('button', { name: 'Weekdays' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Every day' })).toHaveAttribute('aria-pressed', 'false');
    for (const [day, pressed] of [
      ['Monday', 'true'],
      ['Tuesday', 'true'],
      ['Wednesday', 'true'],
      ['Thursday', 'true'],
      ['Friday', 'true'],
      ['Saturday', 'false'],
      ['Sunday', 'false'],
    ] as const) {
      expect(screen.getByRole('button', { name: day })).toHaveAttribute('aria-pressed', pressed);
    }

    // Tweak the preset with the pills: add Saturday, then take it back off.
    await user.click(screen.getByRole('button', { name: 'Saturday' }));
    expect(screen.getByRole('button', { name: 'Saturday' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Weekdays' })).toHaveAttribute('aria-pressed', 'false');
    await user.click(screen.getByRole('button', { name: 'Saturday' }));
    expect(screen.getByRole('button', { name: 'Weekdays' })).toHaveAttribute('aria-pressed', 'true');

    await user.type(notesInput(), '  Bring the outline.  ');
    expect(screen.getByText('22/500')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save routine' }));

    await waitFor(() => expect(callsTo('POST')).toHaveLength(1));
    expect(apiFetchMock).toHaveBeenCalledWith('/routines', {
      method: 'POST',
      body: {
        title: 'Deep work',
        category: 'work',
        notes: 'Bring the outline.',
        start_time: '09:30',
        end_time: '10:45',
        days_of_week: [1, 2, 3, 4, 5],
        is_active: true,
      },
    });

    const saving = screen.getByRole('button', { name: 'Saving…' });
    expect(saving).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();

    const created: Routine = {
      id: 12,
      title: 'Deep work',
      category: 'work',
      notes: 'Bring the outline.',
      start_time: '09:30',
      end_time: '10:45',
      days_of_week: [1, 2, 3, 4, 5],
      is_active: true,
      created_at: null,
      updated_at: null,
    };
    await act(async () => {
      request.resolve({ data: created });
    });

    expect(await screen.findByText('Routines list')).toBeInTheDocument();
  });

  it('previews the next reminder live as days, end time and active state change', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // Tuesday 29 Dec 2026, 09:15 in Phnom Penh (UTC+7).
    vi.setSystemTime(new Date('2026-12-29T02:15:00.000Z'));
    renderForm();

    expect(screen.getByText('Next reminder: Tue, 29 Dec, 10:00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Weekends' }));
    expect(screen.getByText('Next reminder: Sat, 2 Jan, 10:00')).toBeInTheDocument();

    fireEvent.change(endsInput(), { target: { value: '08:30' } });
    expect(screen.getByText('Next reminder: Sat, 2 Jan, 08:30')).toBeInTheDocument();

    fireEvent.click(switchInput());
    expect(switchInput()).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText(/Paused — no reminder will be sent/)).toBeInTheDocument();

    fireEvent.click(switchInput());
    expect(switchInput()).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Next reminder: Sat, 2 Jan, 08:30')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Saturday' }));
    expect(screen.getByText('Next reminder: Sun, 3 Jan, 08:30')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Sunday' }));
    expect(screen.getByText('Next reminder: —')).toBeInTheDocument();
    expect(await screen.findByText('Pick at least one day.')).toBeInTheDocument();
  });

  it('shows a schedule conflict from the server in a top alert and stays on the form', async () => {
    apiFetchMock.mockRejectedValue(
      new ApiError('The block overlaps with another routine.', 422, {
        schedule: ['This block overlaps with “Deep work” on Monday.'],
      }),
    );
    const user = userEvent.setup();
    renderForm();

    await user.type(titleInput(), 'Read chapter 4');
    await user.click(screen.getByRole('button', { name: 'Save routine' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This block overlaps with “Deep work” on Monday.',
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Add a routine' })).toBeInTheDocument();
    expect(screen.queryByText('Routines list')).not.toBeInTheDocument();
    expect(titleInput()).not.toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save routine' })).toBeEnabled());
  });

  it('maps server field errors under the matching fields', async () => {
    apiFetchMock.mockRejectedValue(
      new ApiError('The given data was invalid.', 422, {
        title: ['The title has already been used.'],
        end_time: ['The end time must be a date after start time.'],
        days_of_week: ['The selected days are invalid.'],
      }),
    );
    const user = userEvent.setup();
    renderForm();

    await user.type(titleInput(), 'Read chapter 4');
    await user.click(screen.getByRole('button', { name: 'Save routine' }));

    expect(await screen.findByText('The title has already been used.')).toBeInTheDocument();
    expect(titleInput()).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('The end time must be a date after start time.')).toBeInTheDocument();
    expect(endsInput()).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('The selected days are invalid.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('RoutineFormPage — edit', () => {
  it('loads the routine into the form and PUTs the edited values', async () => {
    const request = deferred<unknown>();
    apiFetchMock.mockImplementation((path: string, options: MockOptions = {}) => {
      const method = options.method ?? 'GET';
      if (path === '/routines/9' && method === 'GET') {
        return Promise.resolve({ data: bankRoutine });
      }
      if (path === '/routines/9' && method === 'PUT') {
        return request.promise;
      }
      return Promise.reject(new Error(`Unexpected request: ${method} ${path}`));
    });

    const user = userEvent.setup();
    renderForm('/routines/9/edit');

    expect(await screen.findByRole('heading', { level: 1, name: 'Edit routine' })).toBeInTheDocument();
    await waitFor(() => expect(titleInput()).toHaveValue('Call the bank'));

    expect(screen.getByText(/Adjust the time, days or details for “Call the bank”/)).toBeInTheDocument();
    expect(startsInput()).toHaveValue('09:30');
    expect(endsInput()).toHaveValue('10:15');
    expect(notesInput()).toHaveValue('Ask about the fee');
    expect(screen.getByRole('button', { name: 'To-do' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Study' })).toHaveAttribute('aria-pressed', 'false');
    for (const [day, pressed] of [
      ['Monday', 'true'],
      ['Tuesday', 'false'],
      ['Wednesday', 'true'],
      ['Thursday', 'false'],
      ['Friday', 'true'],
      ['Saturday', 'false'],
      ['Sunday', 'false'],
    ] as const) {
      expect(screen.getByRole('button', { name: day })).toHaveAttribute('aria-pressed', pressed);
    }
    expect(screen.getByRole('button', { name: 'Weekdays' })).toHaveAttribute('aria-pressed', 'false');
    expect(switchInput()).toHaveAttribute('aria-checked', 'true');

    await user.clear(titleInput());
    await user.type(titleInput(), 'Call the bank about the fee');
    await user.click(screen.getByRole('button', { name: 'Tuesday' }));
    await user.click(switchInput());
    expect(switchInput()).toHaveAttribute('aria-checked', 'false');

    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(callsTo('PUT')).toHaveLength(1));
    expect(apiFetchMock).toHaveBeenCalledWith('/routines/9', {
      method: 'PUT',
      body: {
        title: 'Call the bank about the fee',
        category: 'todo',
        notes: 'Ask about the fee',
        start_time: '09:30',
        end_time: '10:15',
        days_of_week: [1, 2, 3, 5],
        is_active: false,
      },
    });
    const saving = screen.getByRole('button', { name: 'Saving…' });
    expect(saving).toBeDisabled();

    await act(async () => {
      request.resolve({
        data: {
          ...bankRoutine,
          title: 'Call the bank about the fee',
          days_of_week: [1, 2, 3, 5],
          is_active: false,
        },
      });
    });

    expect(await screen.findByText('Routines list')).toBeInTheDocument();
  });

  it('shows a loading skeleton, then an error panel that retries into the form', async () => {
    const first = deferred<unknown>();
    let attempts = 0;
    apiFetchMock.mockImplementation((path: string) => {
      if (path === '/routines/9') {
        attempts += 1;
        if (attempts === 1) {
          return first.promise;
        }
        return Promise.resolve({ data: bankRoutine });
      }
      return Promise.reject(new Error(`Unexpected request: ${path}`));
    });

    const user = userEvent.setup();
    renderForm('/routines/9/edit');

    expect(screen.getByRole('status')).toHaveTextContent('Loading routine…');
    expect(screen.queryByLabelText('Title')).not.toBeInTheDocument();

    await act(async () => {
      first.reject(new ApiError('Server Error', 500));
    });

    expect(await screen.findByRole('heading', { name: 'Couldn’t load this routine' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(titleInput()).toHaveValue('Call the bank'));
    expect(screen.queryByRole('heading', { name: 'Couldn’t load this routine' })).not.toBeInTheDocument();
    expect(attempts).toBe(2);
  });

  it('shows a not-found state with a way back when the routine is missing', async () => {
    apiFetchMock.mockRejectedValue(new ApiError('Not Found', 404));

    renderForm('/routines/404/edit');

    expect(await screen.findByRole('heading', { name: 'Routine not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to routines' })).toHaveAttribute('href', '/routines');
    expect(screen.getByRole('link', { name: 'All routines' })).toHaveAttribute('href', '/routines');
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  });

  it('treats a non-numeric id as not found without calling the API', async () => {
    renderForm('/routines/not-a-number/edit');

    expect(await screen.findByRole('heading', { name: 'Routine not found' })).toBeInTheDocument();
    expect(apiFetchMock).not.toHaveBeenCalled();
  });

  it('deletes the routine from the editor after confirmation and returns to the list', async () => {
    const request = deferred<void>();
    apiFetchMock.mockImplementation((path: string, options: MockOptions = {}) => {
      const method = options.method ?? 'GET';
      if (path === '/routines/9' && method === 'GET') {
        return Promise.resolve({ data: bankRoutine });
      }
      if (path === '/routines/9' && method === 'DELETE') {
        return request.promise;
      }
      return Promise.reject(new Error(`Unexpected request: ${method} ${path}`));
    });

    const user = userEvent.setup();
    renderForm('/routines/9/edit');

    await waitFor(() => expect(titleInput()).toHaveValue('Call the bank'));

    await user.click(screen.getByRole('button', { name: 'Delete routine' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Delete “Call the bank”?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete routine' }));

    expect(apiFetchMock).toHaveBeenCalledWith('/routines/9', { method: 'DELETE' });
    expect(within(dialog).getByRole('button', { name: 'Deleting…' })).toBeDisabled();

    await act(async () => {
      request.resolve();
    });

    expect(await screen.findByText('Routines list')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('keeps the editor open with an error in the dialog when deleting fails', async () => {
    apiFetchMock.mockImplementation((path: string, options: MockOptions = {}) => {
      const method = options.method ?? 'GET';
      if (path === '/routines/9' && method === 'GET') {
        return Promise.resolve({ data: bankRoutine });
      }
      if (path === '/routines/9' && method === 'DELETE') {
        return Promise.reject(new ApiError('Server Error', 500));
      }
      return Promise.reject(new Error(`Unexpected request: ${method} ${path}`));
    });

    const user = userEvent.setup();
    renderForm('/routines/9/edit');

    await waitFor(() => expect(titleInput()).toHaveValue('Call the bank'));
    await user.click(screen.getByRole('button', { name: 'Delete routine' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Delete “Call the bank”?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete routine' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Couldn’t delete this routine. Please try again.',
    );
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument();
    expect(screen.queryByText('Routines list')).not.toBeInTheDocument();
  });
});
