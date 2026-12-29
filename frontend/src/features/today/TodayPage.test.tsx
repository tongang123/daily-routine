import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TodayPage } from './TodayPage';
import { PushContext, type PushContextValue } from '../push/usePush';
import { PUSH_EVENT, type PushEnvironment } from '../../lib/push';
import type { TodayBlock, TodayResponse } from '../../types/api';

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

const READY: PushEnvironment = { kind: 'ready', platform: 'desktop' };
const SERVER_NOW = '2026-12-29T03:15:30.000Z'; // 10:15:30 in Phnom Penh (UTC+7)

function makePush(overrides: Partial<PushContextValue> = {}): PushContextValue {
  return {
    environment: READY,
    permission: 'granted',
    subscribed: true,
    deviceCount: 1,
    publicKeyMissing: false,
    loading: false,
    busy: false,
    sendingTest: false,
    error: null,
    notice: null,
    testResult: null,
    enable: vi.fn(),
    disable: vi.fn(),
    sendTest: vi.fn(),
    refresh: vi.fn(),
    clearFeedback: vi.fn(),
    ...overrides,
  };
}

function makeBlock(
  id: number,
  title: string,
  category: TodayBlock['category'],
  startsAt: string,
  endsAt: string,
  overrides: Partial<TodayBlock> = {},
): TodayBlock {
  return {
    id,
    title,
    category,
    notes: null,
    start_time: '09:00',
    end_time: '10:00',
    days_of_week: [1, 2, 3, 4, 5, 6, 7],
    is_active: true,
    created_at: null,
    updated_at: null,
    starts_at: startsAt,
    ends_at: endsAt,
    completed_at: null,
    ...overrides,
  };
}

function standardBlocks(): TodayBlock[] {
  return [
    // 09:00–10:00 local — already ended at 10:15:30.
    makeBlock(1, 'Read chapter 4', 'study', '2026-12-29T02:00:00.000Z', '2026-12-29T03:00:00.000Z'),
    // 10:00–11:00 local — in progress, 44m30s left.
    makeBlock(2, 'Deep work block', 'work', '2026-12-29T03:00:00.000Z', '2026-12-29T04:00:00.000Z', {
      notes: 'Phone in the drawer.',
    }),
    // 11:00–12:00 local — upcoming.
    makeBlock(3, 'Call the bank', 'todo', '2026-12-29T04:00:00.000Z', '2026-12-29T05:00:00.000Z', {
      notes: 'Before 3pm.',
    }),
  ];
}

function payload(overrides: Partial<TodayResponse> = {}): TodayResponse {
  const blocks = overrides.blocks ?? standardBlocks();
  return {
    date: '2026-12-29',
    weekday: 2,
    timezone: 'Asia/Phnom_Penh',
    server_now: SERVER_NOW,
    completed_count: blocks.filter((block) => block.completed_at !== null).length,
    total_count: blocks.length,
    ...overrides,
    blocks,
  };
}

const todayCalls = () => apiFetchMock.mock.calls.filter(([path]) => path === '/today').length;

function renderToday(push: Partial<PushContextValue> = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/today']}>
        <PushContext.Provider value={makePush(push)}>
          <TodayPage />
        </PushContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function setupUser() {
  return userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
}

beforeEach(() => {
  apiFetchMock.mockReset();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(SERVER_NOW));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('TodayPage — plan', () => {
  it('renders the greeting, live Now card, Up next and the sorted timeline', async () => {
    apiFetchMock.mockImplementation((path: string) => {
      if (path === '/today') {
        const blocks = standardBlocks();
        // Deliberately out of order to prove the page sorts by start time.
        return Promise.resolve(payload({ blocks: [blocks[2], blocks[0], blocks[1]] }));
      }
      return Promise.reject(new Error(`Unexpected request: ${path}`));
    });

    renderToday();

    expect(await screen.findByRole('heading', { level: 1, name: 'Good morning, Maya' })).toBeInTheDocument();
    expect(screen.getByText('Tuesday, 29 December')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add block' })).toHaveAttribute('href', '/routines/new');
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');

    expect(screen.getByText('0 of 3 done')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '0 of 3 blocks done' })).toBeInTheDocument();

    const nowCard = screen.getByRole('region', { name: 'Deep work block' });
    expect(within(nowCard).getByText('Happening now')).toBeInTheDocument();
    expect(within(nowCard).getByText('Work')).toBeInTheDocument();
    expect(within(nowCard).getByText('Phone in the drawer.')).toBeInTheDocument();
    expect(within(nowCard).getByText('44m')).toBeInTheDocument();
    expect(within(nowCard).getByText('remaining')).toBeInTheDocument();
    expect(within(nowCard).getByText('11:00')).toBeInTheDocument();
    expect(within(nowCard).getByRole('progressbar', { name: 'Block progress' })).toBeInTheDocument();

    const upNext = screen.getByRole('region', { name: 'Up next' });
    expect(within(upNext).getByText('Call the bank')).toBeInTheDocument();
    expect(within(upNext).getByText(/11:00 – 12:00 · starts in 44m/)).toBeInTheDocument();

    const list = screen.getByRole('list', { name: 'Today’s plan' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(3);

    expect(within(rows[0]).getByRole('heading', { name: 'Read chapter 4' })).toBeInTheDocument();
    expect(within(rows[0]).getByText('Ended')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Study')).toBeInTheDocument();
    expect(within(rows[0]).getByText('09:00')).toBeInTheDocument();
    expect(within(rows[0]).getByText('10:00')).toBeInTheDocument();

    expect(within(rows[1]).getByRole('heading', { name: 'Deep work block' })).toBeInTheDocument();
    expect(within(rows[1]).getByText('Now')).toBeInTheDocument();

    expect(within(rows[2]).getByRole('heading', { name: 'Call the bank' })).toBeInTheDocument();
    expect(within(rows[2]).getByText('Upcoming')).toBeInTheDocument();
    expect(within(rows[2]).getByText('To-do')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Before 3pm.')).toBeInTheDocument();
  });

  it('shows a quiet note with the next start time when nothing is in progress', async () => {
    // 08:15 local: the first block has not started yet.
    vi.setSystemTime(new Date('2026-12-29T01:15:00.000Z'));
    apiFetchMock.mockResolvedValue(payload({ server_now: '2026-12-29T01:15:00.000Z' }));

    renderToday();

    const idleCard = await screen.findByRole('region', { name: 'Nothing scheduled right now' });
    expect(within(idleCard).getByText(/Next block at/)).toHaveTextContent('Next block at 09:00 — Read chapter 4');
    expect(within(idleCard).queryByText('Happening now')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Up next' })).toBeInTheDocument();
  });

  it('shows the empty state with a CTA to add the first routine', async () => {
    apiFetchMock.mockResolvedValue(payload({ blocks: [] }));

    renderToday();

    expect(await screen.findByRole('heading', { name: 'Your day is clear' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add your first routine' })).toHaveAttribute(
      'href',
      '/routines/new',
    );
    expect(screen.queryByText('Nothing scheduled right now')).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Today’s plan' })).not.toBeInTheDocument();
  });

  it('shows a loading skeleton while today is being fetched', () => {
    apiFetchMock.mockImplementation(() => new Promise(() => {}));

    renderToday();

    expect(screen.getByText('Loading today’s plan…')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Today’s plan' })).not.toBeInTheDocument();
  });

  it('shows an error card and retries the request', async () => {
    const user = setupUser();
    apiFetchMock.mockRejectedValueOnce(new Error('Network down')).mockResolvedValue(payload());

    renderToday();

    expect(await screen.findByRole('heading', { name: 'Couldn’t load today’s plan' })).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Today’s plan' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('region', { name: 'Deep work block' })).toBeInTheDocument();
    expect(todayCalls()).toBe(2);
  });
});

describe('TodayPage — completing blocks', () => {
  it('marks a block done with PUT and updates the progress count', async () => {
    const user = setupUser();
    let blocks = standardBlocks();
    apiFetchMock.mockImplementation((path: string, init?: RequestInit) => {
      if (path === '/today') {
        return Promise.resolve(payload({ blocks: blocks.map((block) => ({ ...block })) }));
      }
      if (path === '/routines/1/completions/2026-12-29' && init?.method === 'PUT') {
        blocks = blocks.map((block) =>
          block.id === 1 ? { ...block, completed_at: '2026-12-29T03:16:00.000Z' } : block,
        );
        return Promise.resolve({
          routine_id: 1,
          date: '2026-12-29',
          completed_at: '2026-12-29T03:16:00.000Z',
        });
      }
      return Promise.reject(new Error(`Unexpected ${init?.method ?? 'GET'} ${path}`));
    });

    renderToday();

    const toggle = await screen.findByRole('button', { name: 'Mark Read chapter 4 as done' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');

    await user.click(toggle);

    expect(apiFetchMock).toHaveBeenCalledWith('/routines/1/completions/2026-12-29', { method: 'PUT' });
    await waitFor(() => expect(screen.getByText('1 of 3 done')).toBeInTheDocument());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Mark Read chapter 4 as not done' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    );
    expect(screen.getByRole('img', { name: '1 of 3 blocks done' })).toBeInTheDocument();

    const row = within(screen.getByRole('list', { name: 'Today’s plan' })).getAllByRole('listitem')[0];
    expect(within(row).getByText('Done')).toBeInTheDocument();
    await waitFor(() => expect(todayCalls()).toBe(2));
  });

  it('clears a completed block with DELETE', async () => {
    const user = setupUser();
    let blocks = standardBlocks().map((block) =>
      block.id === 3 ? { ...block, completed_at: '2026-12-29T03:10:00.000Z' } : block,
    );
    apiFetchMock.mockImplementation((path: string, init?: RequestInit) => {
      if (path === '/today') {
        return Promise.resolve(payload({ blocks: blocks.map((block) => ({ ...block })) }));
      }
      if (path === '/routines/3/completions/2026-12-29' && init?.method === 'DELETE') {
        blocks = blocks.map((block) => (block.id === 3 ? { ...block, completed_at: null } : block));
        return Promise.resolve(undefined);
      }
      return Promise.reject(new Error(`Unexpected ${init?.method ?? 'GET'} ${path}`));
    });

    renderToday();

    expect(await screen.findByText('1 of 3 done')).toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: 'Mark Call the bank as not done' });
    expect(toggle).toHaveAttribute('aria-pressed', 'true');

    await user.click(toggle);

    expect(apiFetchMock).toHaveBeenCalledWith('/routines/3/completions/2026-12-29', { method: 'DELETE' });
    await waitFor(() => expect(screen.getByText('0 of 3 done')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Mark Call the bank as done' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await waitFor(() => expect(todayCalls()).toBe(2));
  });

  it('rolls back the optimistic toggle and explains when the request fails', async () => {
    const user = setupUser();
    let rejectPut!: (reason: Error) => void;
    apiFetchMock.mockImplementation((path: string, init?: RequestInit) => {
      if (path === '/today') {
        return Promise.resolve(payload());
      }
      if (path === '/routines/1/completions/2026-12-29' && init?.method === 'PUT') {
        return new Promise((_resolve, reject) => {
          rejectPut = reject;
        });
      }
      return Promise.reject(new Error(`Unexpected ${init?.method ?? 'GET'} ${path}`));
    });

    renderToday();

    const toggle = await screen.findByRole('button', { name: 'Mark Read chapter 4 as done' });
    await user.click(toggle);

    // Optimistic: the toggle flips and the count updates before the server answers.
    await waitFor(() => expect(toggle).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.getByText('1 of 3 done')).toBeInTheDocument();

    await act(async () => {
      rejectPut(new Error('Network down'));
    });

    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t update “Read chapter 4”');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Mark Read chapter 4 as done' })).toHaveAttribute(
        'aria-pressed',
        'false',
      ),
    );
    expect(screen.getByText('0 of 3 done')).toBeInTheDocument();
    expect(screen.queryByText('Done')).not.toBeInTheDocument();
  });
});

describe('TodayPage — notifications banner', () => {
  it('invites the user to turn reminders on when this device is not subscribed', async () => {
    apiFetchMock.mockResolvedValue(payload());

    renderToday({ environment: READY, permission: 'default', subscribed: false, deviceCount: 0 });

    expect(await screen.findByText('Reminders are off on this device')).toBeInTheDocument();
    expect(screen.getByText(/know the moment a block ends/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Turn on reminders' })).toHaveAttribute(
      'href',
      '/settings#notifications',
    );
  });

  it('is hidden once this device is subscribed', async () => {
    apiFetchMock.mockResolvedValue(payload());

    renderToday({ subscribed: true, permission: 'granted', deviceCount: 1 });

    expect(await screen.findByText('0 of 3 done')).toBeInTheDocument();
    expect(screen.queryByText('Reminders are off on this device')).not.toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Reminder notifications' })).not.toBeInTheDocument();
  });

  it('is hidden while the push status is still being checked', async () => {
    apiFetchMock.mockResolvedValue(payload());

    renderToday({ subscribed: false, loading: true });

    expect(await screen.findByText('0 of 3 done')).toBeInTheDocument();
    expect(screen.queryByText('Reminders are off on this device')).not.toBeInTheDocument();
  });

  it('tells iPhone and iPad users to add the app to their Home Screen', async () => {
    apiFetchMock.mockResolvedValue(payload());

    renderToday({
      environment: { kind: 'ios-install-required', platform: 'ios' },
      permission: 'default',
      subscribed: false,
      deviceCount: 0,
    });

    expect(await screen.findByText('Add to Home Screen to get reminders')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Show me how' })).toHaveAttribute(
      'href',
      '/settings#notifications',
    );
  });

  it('explains when notifications are blocked in the browser', async () => {
    apiFetchMock.mockResolvedValue(payload());

    renderToday({ permission: 'denied', subscribed: false, deviceCount: 0 });

    expect(await screen.findByText(/Notifications are blocked in your browser/)).toBeInTheDocument();
  });

  it('stays hidden when push cannot be enabled or the server lacks a public key', async () => {
    apiFetchMock.mockResolvedValue(payload());

    const first = renderToday({
      environment: { kind: 'unsupported', platform: 'desktop' },
      permission: 'unsupported',
      subscribed: false,
      deviceCount: 0,
    });
    expect(await screen.findByText('0 of 3 done')).toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Reminder notifications' })).not.toBeInTheDocument();
    first.unmount();

    renderToday({ publicKeyMissing: true, permission: 'default', subscribed: false, deviceCount: 0 });
    expect(await screen.findByText('0 of 3 done')).toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Reminder notifications' })).not.toBeInTheDocument();
  });
});

describe('TodayPage — staying fresh', () => {
  it('refreshes the plan when the service worker reports a push', async () => {
    apiFetchMock.mockResolvedValue(payload());

    renderToday();

    expect(await screen.findByText('0 of 3 done')).toBeInTheDocument();
    expect(todayCalls()).toBe(1);

    act(() => {
      window.dispatchEvent(
        new CustomEvent(PUSH_EVENT, {
          detail: { title: 'Time’s up: Read chapter 4', body: 'Study block finished.', url: '/today' },
        }),
      );
    });

    await waitFor(() => expect(todayCalls()).toBe(2));
  });

  it('fetches the new day once when the local date rolls past the loaded plan', async () => {
    apiFetchMock.mockResolvedValueOnce(payload({ date: '2026-12-28' })).mockResolvedValue(payload());

    renderToday();

    expect(await screen.findByRole('heading', { level: 1, name: 'Good morning, Maya' })).toBeInTheDocument();
    await waitFor(() => expect(todayCalls()).toBe(2));
    expect(await screen.findByText('0 of 3 done')).toBeInTheDocument();
    expect(todayCalls()).toBe(2);
  });
});
