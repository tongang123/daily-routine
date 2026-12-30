import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider, browserTimeZone } from './AuthProvider';
import { useAuth } from './useAuth';
import { setLogoutTask } from '../features/push/logoutTasks';
import { getToken, setApiBaseUrl, setToken } from '../lib/api';
import type { User } from '../types/api';

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 1,
    name: 'Maya Chen',
    email: 'maya@example.com',
    timezone: browserTimeZone(),
    ...overrides,
  };
}

function Probe() {
  const { status, user, login, register, logout, refreshUser } = useAuth();
  return (
    <div>
      <span data-testid="status">{status}</span>
      <span data-testid="user">{user ? `${user.name}|${user.timezone}` : 'none'}</span>
      <button type="button" onClick={() => void login({ email: 'maya@example.com', password: 'password123' })}>
        do-login
      </button>
      <button
        type="button"
        onClick={() =>
          void register({
            name: 'Maya Chen',
            email: 'maya@example.com',
            password: 'password123',
            password_confirmation: 'password123',
          })
        }
      >
        do-register
      </button>
      <button type="button" onClick={() => void logout()}>
        do-logout
      </button>
      <button type="button" onClick={() => void refreshUser()}>
        do-refresh
      </button>
    </div>
  );
}

function renderAuth() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/']}>
        <AuthProvider>
          <Routes>
            <Route path="/" element={<Probe />} />
            <Route path="/login" element={<div>Login screen</div>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('AuthProvider', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    setApiBaseUrl('https://api.example.test/api');
    setLogoutTask(null);
  });

  afterEach(() => {
    setLogoutTask(null);
  });

  it('restores the session from the stored token and does not patch a matching timezone', async () => {
    setToken('stored-token');
    fetchMock.mockResolvedValue(jsonResponse({ user: makeUser() }));

    renderAuth();

    expect(await screen.findByTestId('status')).toHaveTextContent('authenticated');
    expect(screen.getByTestId('user')).toHaveTextContent(`Maya Chen|${browserTimeZone()}`);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.example.test/api/me');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer stored-token');
  });

  it('syncs the browser timezone on boot when it differs from the stored one', async () => {
    const other = browserTimeZone() === 'UTC' ? 'Asia/Tokyo' : 'UTC';
    setToken('stored-token');
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      if (init.method === 'PATCH') {
        return Promise.resolve(jsonResponse({ user: makeUser({ timezone: browserTimeZone() }) }));
      }
      return Promise.resolve(jsonResponse({ user: makeUser({ timezone: other }) }));
    });

    renderAuth();

    expect(await screen.findByTestId('status')).toHaveTextContent('authenticated');
    expect(screen.getByTestId('user')).toHaveTextContent(`Maya Chen|${browserTimeZone()}`);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [patchUrl, patchInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(patchUrl).toBe('https://api.example.test/api/me');
    expect(patchInit.method).toBe('PATCH');
    expect(JSON.parse(patchInit.body as string)).toEqual({ timezone: browserTimeZone() });
  });

  it('keeps a stored timezone that shares the browser offset (Cambodia when Windows reports Bangkok)', async () => {
    const spy = vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      timeZone: 'Asia/Bangkok',
    } as Intl.ResolvedDateTimeFormatOptions);
    setToken('stored-token');
    fetchMock.mockResolvedValue(jsonResponse({ user: makeUser({ timezone: 'Asia/Phnom_Penh' }) }));

    renderAuth();

    expect(await screen.findByTestId('status')).toHaveTextContent('authenticated');
    expect(screen.getByTestId('user')).toHaveTextContent('Maya Chen|Asia/Phnom_Penh');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it('clears an invalid stored token when /me returns 401', async () => {
    setToken('expired-token');
    fetchMock.mockResolvedValue(jsonResponse({ message: 'Unauthenticated.' }, 401));

    renderAuth();

    expect(await screen.findByTestId('status')).toHaveTextContent('guest');
    expect(screen.getByTestId('user')).toHaveTextContent('none');
    expect(getToken()).toBeNull();
  });

  it('logs in, stores the new token and exposes the user', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ token: 'fresh-token', user: makeUser() }));

    renderAuth();
    expect(screen.getByTestId('status')).toHaveTextContent('guest');

    await userEvent.click(screen.getByRole('button', { name: 'do-login' }));

    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('authenticated'));
    expect(getToken()).toBe('fresh-token');
    expect(screen.getByTestId('user')).toHaveTextContent('Maya Chen');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.example.test/api/login');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({
      email: 'maya@example.com',
      password: 'password123',
    });
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it('registers with the browser timezone attached', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ token: 'new-token', user: makeUser() }, 201));

    renderAuth();
    await userEvent.click(screen.getByRole('button', { name: 'do-register' }));

    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('authenticated'));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.example.test/api/register');
    expect(JSON.parse(init.body as string)).toEqual({
      name: 'Maya Chen',
      email: 'maya@example.com',
      password: 'password123',
      password_confirmation: 'password123',
      timezone: browserTimeZone(),
    });
  });

  it('logout revokes the token, clears the session and lands on /login', async () => {
    setToken('stored-token');
    fetchMock.mockImplementation((url: string, init: RequestInit) => {
      if (url.endsWith('/logout') && init.method === 'POST') {
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      return Promise.resolve(jsonResponse({ user: makeUser() }));
    });

    renderAuth();
    expect(await screen.findByTestId('status')).toHaveTextContent('authenticated');

    await userEvent.click(screen.getByRole('button', { name: 'do-logout' }));

    expect(await screen.findByText('Login screen')).toBeInTheDocument();
    expect(getToken()).toBeNull();
    const logoutCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/logout'));
    expect(logoutCall).toBeDefined();
    expect((logoutCall![1] as RequestInit).method).toBe('POST');
    expect(((logoutCall![1] as RequestInit).headers as Record<string, string>).Authorization).toBe(
      'Bearer stored-token',
    );
  });

  it('runs the registered push logout task while the token is still valid, before revoking it', async () => {
    setToken('stored-token');
    const order: string[] = [];
    setLogoutTask(async () => {
      order.push(`push-unsubscribe:${getToken() ?? 'none'}`);
    });
    fetchMock.mockImplementation((url: string, init: RequestInit) => {
      if (url.endsWith('/logout') && init.method === 'POST') {
        order.push('logout-request');
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      return Promise.resolve(jsonResponse({ user: makeUser() }));
    });

    renderAuth();
    expect(await screen.findByTestId('status')).toHaveTextContent('authenticated');

    await userEvent.click(screen.getByRole('button', { name: 'do-logout' }));

    expect(await screen.findByText('Login screen')).toBeInTheDocument();
    expect(order).toEqual(['push-unsubscribe:stored-token', 'logout-request']);
    expect(getToken()).toBeNull();
  });

  it('still signs out when the push logout task fails', async () => {
    setToken('stored-token');
    setLogoutTask(async () => {
      throw new Error('push service unavailable');
    });
    fetchMock.mockImplementation((url: string, init: RequestInit) => {
      if (url.endsWith('/logout') && init.method === 'POST') {
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      return Promise.resolve(jsonResponse({ user: makeUser() }));
    });

    renderAuth();
    expect(await screen.findByTestId('status')).toHaveTextContent('authenticated');

    await userEvent.click(screen.getByRole('button', { name: 'do-logout' }));

    expect(await screen.findByText('Login screen')).toBeInTheDocument();
    expect(getToken()).toBeNull();
  });

  it('refreshUser reloads the profile', async () => {
    setToken('stored-token');
    let name = 'Maya Chen';
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ user: makeUser({ name }) })));

    renderAuth();
    await screen.findByText('authenticated');

    name = 'Maya Updated';
    await userEvent.click(screen.getByRole('button', { name: 'do-refresh' }));

    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('Maya Updated'));
  });
});
