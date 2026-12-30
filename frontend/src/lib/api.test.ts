import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  apiFetch,
  apiUrl,
  getToken,
  normalizeBaseUrl,
  setApiBaseUrl,
  setToken,
  setUnauthorizedHandler,
} from './api';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function catchApiError(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    return error as ApiError;
  }
  throw new Error('Expected the request to reject.');
}

describe('normalizeBaseUrl', () => {
  it('trims whitespace and trailing slashes', () => {
    expect(normalizeBaseUrl(' https://api.example.com/api/ ')).toBe('https://api.example.com/api');
    expect(normalizeBaseUrl('https://api.example.com/api///')).toBe('https://api.example.com/api');
  });

  it('appends /api when the configured base does not include it', () => {
    expect(normalizeBaseUrl('https://api.example.com')).toBe('https://api.example.com/api');
    expect(normalizeBaseUrl('https://api.example.com/')).toBe('https://api.example.com/api');
  });

  it('keeps an /api suffix that is already present', () => {
    expect(normalizeBaseUrl('http://localhost:8000/api')).toBe('http://localhost:8000/api');
    expect(normalizeBaseUrl('https://api.example.com/api')).toBe('https://api.example.com/api');
  });
});

describe('apiFetch', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    setApiBaseUrl('https://api.example.test/api/');
    setUnauthorizedHandler(null);
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    setApiBaseUrl(null);
    setUnauthorizedHandler(null);
  });

  it('builds URLs with a trailing-slash base and joins paths safely', () => {
    expect(apiUrl('/today')).toBe('https://api.example.test/api/today');
    expect(apiUrl('routines')).toBe('https://api.example.test/api/routines');
  });

  it('attaches the stored bearer token, Accept and JSON body', async () => {
    setToken('tok-123');
    fetchMock.mockResolvedValue(jsonResponse({ data: { id: 1 } }, 201));

    const result = await apiFetch<{ data: { id: number } }>('/routines', {
      method: 'POST',
      body: { title: 'Study' },
    });

    expect(result).toEqual({ data: { id: 1 } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.example.test/api/routines');
    expect(init.method).toBe('POST');
    expect(init.body).toBe(JSON.stringify({ title: 'Study' }));
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer tok-123');
    expect(headers.Accept).toBe('application/json');
    expect(headers['Content-Type']).toBe('application/json');
  });

  it('respects an explicit token override, including null for public calls', async () => {
    setToken('stored-token');
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ token: 'fresh', user: {} })));

    await apiFetch('/login', { method: 'POST', body: {}, token: null });
    await apiFetch('/me', { token: 'explicit' });

    const firstHeaders = fetchMock.mock.calls[0][1].headers as Record<string, string>;
    const secondHeaders = fetchMock.mock.calls[1][1].headers as Record<string, string>;
    expect(firstHeaders.Authorization).toBeUndefined();
    expect(secondHeaders.Authorization).toBe('Bearer explicit');
  });

  it('throws ApiError with message, status and field errors', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        {
          message: 'This block overlaps with "Deep work" on Monday.',
          errors: { schedule: ['This block overlaps with "Deep work" on Monday.'] },
        },
        422,
      ),
    );

    const error = await catchApiError(apiFetch('/routines', { method: 'POST', body: {} }));

    expect(error.status).toBe(422);
    expect(error.message).toBe('This block overlaps with "Deep work" on Monday.');
    expect(error.errors).toEqual({ schedule: ['This block overlaps with "Deep work" on Monday.'] });
  });

  it('falls back to the HTTP status text when the error body is not JSON', async () => {
    fetchMock.mockResolvedValue(new Response('Server error', { status: 500, statusText: 'Internal Server Error' }));

    const error = await catchApiError(apiFetch('/today'));

    expect(error.status).toBe(500);
    expect(error.message).toBe('Internal Server Error');
    expect(error.errors).toEqual({});
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries gateway failures during a cold start and resolves once the API wakes', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('Bad Gateway', { status: 502, statusText: 'Bad Gateway' }))
      .mockResolvedValueOnce(new Response('Service Unavailable', { status: 503, statusText: 'Service Unavailable' }))
      .mockResolvedValueOnce(jsonResponse({ token: 'fresh', user: { id: 1 } }, 201));

    const request = apiFetch('/register', {
      method: 'POST',
      body: { email: 'maya@example.com' },
      token: null,
    });

    await vi.advanceTimersByTimeAsync(1_000);
    await vi.advanceTimersByTimeAsync(2_000);

    await expect(request).resolves.toEqual({ token: 'fresh', user: { id: 1 } });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('retries network errors during a cold start and resolves once the API wakes', async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(jsonResponse({ token: 'fresh', user: { id: 1 } }, 201));

    const request = apiFetch('/register', {
      method: 'POST',
      body: { email: 'maya@example.com' },
      token: null,
    });

    await vi.advanceTimersByTimeAsync(1_000);
    await vi.advanceTimersByTimeAsync(2_000);

    await expect(request).resolves.toEqual({ token: 'fresh', user: { id: 1 } });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('stops retrying gateway failures after the cold-start wait budget and keeps the last status', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(new Response('Bad Gateway', { status: 502, statusText: 'Bad Gateway' })),
    );

    const request = catchApiError(apiFetch('/today'));
    await vi.advanceTimersByTimeAsync(60_000);

    const error = await request;
    expect(error.status).toBe(502);
    expect(error.message).toBe('Bad Gateway');
    expect(fetchMock).toHaveBeenCalledTimes(13);
  });

  it('returns undefined for 204 No Content', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await expect(apiFetch('/routines/1', { method: 'DELETE' })).resolves.toBeUndefined();
  });

  it('fires the unauthorized handler on 401 with a token unless skipped', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    setToken('expired');
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ message: 'Unauthenticated.' }, 401)));

    await expect(apiFetch('/me')).rejects.toMatchObject({ status: 401 });
    expect(handler).toHaveBeenCalledTimes(1);

    await expect(apiFetch('/login', { method: 'POST', body: {}, token: null })).rejects.toMatchObject({
      status: 401,
    });
    expect(handler).toHaveBeenCalledTimes(1);

    await expect(apiFetch('/me', { skipAuthHandler: true })).rejects.toMatchObject({ status: 401 });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('wraps network failures in a friendly ApiError after the cold-start retries are exhausted', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const request = catchApiError(apiFetch('/today'));
    await vi.advanceTimersByTimeAsync(60_000);

    const error = await request;
    expect(error.status).toBe(0);
    expect(error.message).toContain("Couldn't reach the server");
    expect(fetchMock).toHaveBeenCalledTimes(13);
  });

  it('does not retry a request the caller aborts', async () => {
    const controller = new AbortController();
    fetchMock.mockRejectedValue(new DOMException('The operation was aborted.', 'AbortError'));

    await expect(apiFetch('/today', { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('aborts a retry wait when the caller aborts', async () => {
    const controller = new AbortController();
    fetchMock.mockResolvedValue(new Response('Bad Gateway', { status: 502 }));

    const request = apiFetch('/today', { signal: controller.signal });
    const expectation = expect(request).rejects.toMatchObject({ name: 'AbortError' });

    await vi.advanceTimersByTimeAsync(0);
    controller.abort();
    await expectation;

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not retry while the browser is offline', async () => {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false });
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const error = await catchApiError(apiFetch('/today'));

    expect(error.status).toBe(0);
    expect(error.message).toContain("Couldn't reach the server");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('clears the stored token when setToken(null) is called', () => {
    setToken('abc');
    expect(getToken()).toBe('abc');
    setToken(null);
    expect(getToken()).toBeNull();
  });
});
