import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { runLogoutTasks } from '../features/push/logoutTasks';
import { ApiError, apiFetch, getToken, setToken, setUnauthorizedHandler } from '../lib/api';
import { sameUtcOffset } from '../lib/time';
import type { AuthResponse, User } from '../types/api';
import {
  AuthContext,
  type AuthContextValue,
  type AuthStatus,
  type LoginInput,
  type RegisterInput,
} from './useAuth';

export function browserTimeZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof zone === 'string' && zone.trim() !== '' ? zone : 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Sends the browser's IANA timezone when it differs from the stored one. */
async function syncTimezone(user: User): Promise<User> {
  const timezone = browserTimeZone();
  if (user.timezone === timezone || sameUtcOffset(user.timezone, timezone)) {
    return user;
  }

  try {
    const response = await apiFetch<{ user: User }>('/me', {
      method: 'PATCH',
      body: { timezone },
    });
    return response.user;
  } catch {
    return user;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<AuthStatus>(() => (getToken() ? 'loading' : 'guest'));
  const [user, setUser] = useState<User | null>(null);

  const clearSession = useCallback(() => {
    setToken(null);
    setUser(null);
    setStatus('guest');
    queryClient.clear();
  }, [queryClient]);

  // Any authenticated request that comes back 401 ends the session.
  useEffect(() => {
    setUnauthorizedHandler(clearSession);
    return () => setUnauthorizedHandler(null);
  }, [clearSession]);

  // Restore the session from the stored bearer token on boot.
  useEffect(() => {
    let cancelled = false;

    if (!getToken()) {
      setStatus('guest');
      return;
    }

    (async () => {
      try {
        const response = await apiFetch<{ user: User }>('/me');
        const synced = await syncTimezone(response.user);
        if (!cancelled) {
          setUser(synced);
          setStatus('authenticated');
        }
      } catch (error) {
        if (cancelled) {
          return;
        }
        if (error instanceof ApiError && error.status === 401) {
          setToken(null);
        }
        setUser(null);
        setStatus('guest');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (input: LoginInput): Promise<User> => {
    const response = await apiFetch<AuthResponse>('/login', {
      method: 'POST',
      body: input,
      token: null,
      skipAuthHandler: true,
    });
    setToken(response.token);
    const synced = await syncTimezone(response.user);
    setUser(synced);
    setStatus('authenticated');
    return synced;
  }, []);

  const register = useCallback(async (input: RegisterInput): Promise<User> => {
    const response = await apiFetch<AuthResponse>('/register', {
      method: 'POST',
      body: { ...input, timezone: browserTimeZone() },
      token: null,
      skipAuthHandler: true,
    });
    setToken(response.token);
    const synced = await syncTimezone(response.user);
    setUser(synced);
    setStatus('authenticated');
    return synced;
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    const token = getToken();
    // Unsubscribe this browser from push while the token is still valid, so a shared
    // device stops receiving the previous user's reminders.
    await runLogoutTasks();
    if (token) {
      try {
        await apiFetch('/logout', { method: 'POST', token, skipAuthHandler: true });
      } catch {
        // Revoking the server token is best-effort; the local session is cleared regardless.
      }
    }
    clearSession();
    navigate('/login', { replace: true });
  }, [clearSession, navigate]);

  const refreshUser = useCallback(async (): Promise<void> => {
    if (!getToken()) {
      return;
    }
    const response = await apiFetch<{ user: User }>('/me');
    setUser(response.user);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, login, register, logout, refreshUser }),
    [status, user, login, register, logout, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
