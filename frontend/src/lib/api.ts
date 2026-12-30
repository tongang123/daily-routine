export const TOKEN_KEY = 'daily-routine.token';

export class ApiError extends Error {
  status: number;
  errors: Record<string, string[]>;

  constructor(message: string, status: number, errors: Record<string, string[]> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.errors = errors;
  }
}

export interface ApiFetchOptions {
  method?: string;
  body?: unknown;
  /** Explicit token override. Pass `null` to send the request without a token. */
  token?: string | null;
  /** Do not trigger the global unauthorized handler on a 401 (used by login/register). */
  skipAuthHandler?: boolean;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

type UnauthorizedHandler = () => void;

let baseUrlOverride: string | null = null;
let unauthorizedHandler: UnauthorizedHandler | null = null;

function envBaseUrl(): string {
  const raw = import.meta.env.VITE_API_BASE_URL;
  return typeof raw === 'string' && raw.trim() !== '' ? raw : 'http://localhost:8000/api';
}

/**
 * Cleans up the configured API base URL:
 * - trims whitespace and trailing slashes
 * - appends `/api` when the configured value does not already end with it
 *   (so `https://api.example.com` and `https://api.example.com/` both work)
 */
export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (trimmed === '') {
    return '';
  }
  return /\/api$/i.test(trimmed) ? trimmed : `${trimmed}/api`;
}

export function getApiBaseUrl(): string {
  return baseUrlOverride ?? normalizeBaseUrl(envBaseUrl());
}

/** Test seam: override the API base URL. Pass `null` to fall back to the environment. */
export function setApiBaseUrl(url: string | null): void {
  baseUrlOverride = url === null ? null : normalizeBaseUrl(url);
}

export function apiUrl(path: string): string {
  const base = getApiBaseUrl();
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

export function getToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null): void {
  try {
    if (token === null) {
      window.localStorage.removeItem(TOKEN_KEY);
    } else {
      window.localStorage.setItem(TOKEN_KEY, token);
    }
  } catch {
    // Storage can be unavailable (private mode / blocked). The session simply won't persist.
  }
}

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readFieldErrors(payload: unknown): Record<string, string[]> {
  if (!isRecord(payload) || !isRecord(payload.errors)) {
    return {};
  }

  const errors: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(payload.errors)) {
    if (Array.isArray(value)) {
      errors[key] = value.map((item) => String(item));
    } else if (typeof value === 'string') {
      errors[key] = [value];
    }
  }
  return errors;
}

function readMessage(payload: unknown): string | null {
  if (isRecord(payload) && typeof payload.message === 'string' && payload.message.trim() !== '') {
    return payload.message;
  }
  return null;
}

// Render's free API spins down after inactivity and can return gateway errors
// for several seconds while it wakes. Retry those (and the CORS-blocked network
// errors they surface as in browsers) for roughly a minute before giving up.
const COLD_START_RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 5_000, 5_000, 5_000, 5_000, 5_000, 5_000, 5_000, 5_000, 5_000];
const RETRYABLE_STATUSES = new Set([502, 503, 504]);
const NETWORK_ERROR_MESSAGE = "Couldn't reach the server. Check your connection and try again.";

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError')
  );
}

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function waitBeforeRetry(delayMs: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);

    function onAbort() {
      clearTimeout(timer);
      reject(abortError());
    }

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const { method = 'GET', body, skipAuthHandler = false, headers = {}, signal } = options;
  const token = 'token' in options ? (options.token ?? null) : getToken();

  const requestHeaders: Record<string, string> = {
    Accept: 'application/json',
    ...headers,
  };

  let payload: BodyInit | undefined;
  if (body !== undefined) {
    requestHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  if (token) {
    requestHeaders.Authorization = `Bearer ${token}`;
  }

  let response: Response | null = null;
  let attempt = 0;

  while (true) {
    try {
      response = await fetch(apiUrl(path), {
        method,
        headers: requestHeaders,
        body: payload,
        signal,
      });
    } catch (error) {
      if (isAbortError(error)) {
        throw error;
      }
      if (attempt < COLD_START_RETRY_DELAYS_MS.length && !isBrowserOffline()) {
        await waitBeforeRetry(COLD_START_RETRY_DELAYS_MS[attempt], signal);
        attempt += 1;
        continue;
      }
      throw new ApiError(NETWORK_ERROR_MESSAGE, 0);
    }

    if (
      !RETRYABLE_STATUSES.has(response.status) ||
      attempt >= COLD_START_RETRY_DELAYS_MS.length ||
      isBrowserOffline()
    ) {
      break;
    }

    void response.body?.cancel().catch(() => {});
    await waitBeforeRetry(COLD_START_RETRY_DELAYS_MS[attempt], signal);
    attempt += 1;
  }

  if (response.status === 401 && !skipAuthHandler && token) {
    unauthorizedHandler?.();
  }

  const text = response.status === 204 ? '' : await response.text();
  let parsed: unknown = response.status === 204 ? undefined : null;
  if (text !== '') {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }

  if (!response.ok) {
    const message =
      readMessage(parsed) ?? (response.statusText || `Request failed with status ${response.status}`);
    throw new ApiError(message, response.status, readFieldErrors(parsed));
  }

  return parsed as T;
}

export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    return error.message || fallback;
  }
  return fallback;
}
