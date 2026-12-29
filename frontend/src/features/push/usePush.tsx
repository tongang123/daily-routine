import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { BellRing } from 'lucide-react';
import { useAuth } from '../../auth/useAuth';
import { ApiError } from '../../lib/api';
import {
  PUSH_EVENT,
  PushPermissionError,
  detectPushEnvironment,
  getExistingSubscription,
  subscribeThisBrowser,
  unsubscribeThisBrowser,
  type PushEnvironment,
  type PushEventDetail,
} from '../../lib/push';
import type { PushTestResult } from '../../types/api';
import { setLogoutTask } from './logoutTasks';
import {
  deleteSubscription,
  getPushConfig,
  getPushStatus,
  registerSubscription,
  sendTestPush,
} from './pushApi';

export type PushPermissionState = NotificationPermission | 'unsupported';

export interface PushContextValue {
  environment: PushEnvironment;
  permission: PushPermissionState;
  /** True when this browser holds a push subscription that the server knows about. */
  subscribed: boolean;
  deviceCount: number;
  publicKeyMissing: boolean;
  /** Initial/refresh status check in flight. */
  loading: boolean;
  /** Enable/disable request in flight. */
  busy: boolean;
  sendingTest: boolean;
  error: string | null;
  notice: string | null;
  testResult: PushTestResult | null;
  enable(): Promise<void>;
  disable(): Promise<void>;
  sendTest(): Promise<PushTestResult | null>;
  refresh(): Promise<void>;
  clearFeedback(): void;
}

export const PushContext = createContext<PushContextValue | null>(null);

export function usePush(): PushContextValue {
  const context = useContext(PushContext);
  if (context === null) {
    throw new Error('usePush must be used inside <PushProvider>.');
  }
  return context;
}

function readPermission(): PushPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window) || !window.Notification) {
    return 'unsupported';
  }
  try {
    return window.Notification.permission;
  } catch {
    return 'unsupported';
  }
}

async function currentSubscriptionJson(): Promise<PushSubscriptionJSON | null> {
  const subscription = await getExistingSubscription();
  if (!subscription) {
    return null;
  }
  try {
    return subscription.toJSON();
  } catch {
    return null;
  }
}

function friendlyError(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    return error.message || fallback;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

function friendlyEnableError(error: unknown): string {
  if (error instanceof PushPermissionError) {
    return error.permission === 'denied'
      ? 'Notifications are blocked for this site. Allow them in your browser’s site settings, then try again.'
      : 'Notifications were not allowed on this device. You can enable them any time.';
  }
  if (error instanceof ApiError) {
    return error.message || 'Couldn’t save this device for reminders. Try again.';
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'Couldn’t enable notifications on this device. Try again.';
}

const TOAST_MS = 7000;

export function PushProvider({ children }: { children: ReactNode }) {
  const { status, user } = useAuth();
  const authenticated = status === 'authenticated';
  const userId = user?.id ?? null;

  const [environment, setEnvironment] = useState<PushEnvironment>(() => detectPushEnvironment());
  const [permission, setPermission] = useState<PushPermissionState>(() => readPermission());
  const [subscribed, setSubscribed] = useState(false);
  const [deviceCount, setDeviceCount] = useState(0);
  const [publicKeyMissing, setPublicKeyMissing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<PushTestResult | null>(null);
  const [pushToast, setPushToast] = useState<(PushEventDetail & { at: number }) | null>(null);

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const clearFeedback = useCallback(() => {
    setError(null);
    setNotice(null);
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    const env = detectPushEnvironment();
    setEnvironment(env);
    setPermission(readPermission());

    if (!authenticated) {
      return;
    }

    setLoading(true);
    try {
      const config = await getPushConfig();
      if (!mounted.current) {
        return;
      }
      const key = (config.public_key ?? '').trim();
      setPublicKeyMissing(key === '');

      const perm = readPermission();
      const localJson = env.kind === 'ready' && perm === 'granted' ? await currentSubscriptionJson() : null;
      const localEndpoint = localJson?.endpoint ?? '';

      const initialStatus = await getPushStatus(localEndpoint || undefined);
      if (!mounted.current) {
        return;
      }

      let count = initialStatus.device_count;
      let registered = localEndpoint !== '' && initialStatus.current_endpoint_registered;

      // Heal this device's registration whenever permission is granted:
      // - an existing subscription is re-POSTed on every boot (upsert also revives pruned rows
      //   and picks up rotated keys);
      // - if the browser lost the subscription, re-subscribe silently when we can.
      if (env.kind === 'ready' && perm === 'granted') {
        let json = localJson;
        if (!json && key !== '') {
          try {
            json = await subscribeThisBrowser(key);
          } catch {
            json = null;
          }
        }

        if (json) {
          try {
            await registerSubscription(json);
            if (!registered || json.endpoint !== localEndpoint) {
              const after = await getPushStatus(json.endpoint);
              count = after.device_count;
              registered = after.current_endpoint_registered;
            }
          } catch {
            // Keep the server-reported status; the next action will surface any real error.
          }
        }
      }

      if (!mounted.current) {
        return;
      }
      setDeviceCount(count);
      setSubscribed(registered);
    } catch (caught) {
      if (mounted.current) {
        setError(friendlyError(caught, 'Couldn’t check notification status. Pull to refresh or try again.'));
      }
    } finally {
      if (mounted.current) {
        setLoading(false);
      }
    }
  }, [authenticated]);

  // Reload push state whenever the signed-in user changes.
  useEffect(() => {
    if (!authenticated) {
      setSubscribed(false);
      setDeviceCount(0);
      setPublicKeyMissing(false);
      setError(null);
      setNotice(null);
      setTestResult(null);
      setLoading(false);
      setEnvironment(detectPushEnvironment());
      setPermission(readPermission());
      return;
    }
    setError(null);
    setNotice(null);
    setTestResult(null);
    void refresh();
  }, [authenticated, userId, refresh]);

  const enable = useCallback(async (): Promise<void> => {
    if (busy) {
      return;
    }
    setError(null);
    setNotice(null);
    setTestResult(null);

    const env = detectPushEnvironment();
    setEnvironment(env);
    if (env.kind !== 'ready') {
      return;
    }

    setBusy(true);
    try {
      const config = await getPushConfig();
      const key = (config.public_key ?? '').trim();
      if (mounted.current) {
        setPublicKeyMissing(key === '');
      }
      if (key === '') {
        setError(
          'Notifications aren’t configured yet: the app is missing its public push key, so this device can’t subscribe.',
        );
        return;
      }

      let json: PushSubscriptionJSON;
      try {
        json = await subscribeThisBrowser(key);
      } catch (caught) {
        if (mounted.current) {
          if (caught instanceof PushPermissionError) {
            setPermission(caught.permission);
          } else {
            setPermission(readPermission());
          }
        }
        throw caught;
      }

      const endpoint = json.endpoint ?? '';
      await registerSubscription(json);
      const pushStatus = await getPushStatus(endpoint);
      if (!mounted.current) {
        return;
      }
      setPermission(readPermission());
      setSubscribed(pushStatus.current_endpoint_registered);
      setDeviceCount(pushStatus.device_count);
      setNotice('Notifications are on for this device.');
    } catch (caught) {
      if (mounted.current) {
        setError(friendlyEnableError(caught));
      }
    } finally {
      if (mounted.current) {
        setBusy(false);
      }
    }
  }, [busy]);

  const disable = useCallback(async (): Promise<void> => {
    if (busy) {
      return;
    }
    setError(null);
    setNotice(null);
    setTestResult(null);
    setBusy(true);
    try {
      const endpoint = await unsubscribeThisBrowser();
      if (endpoint) {
        try {
          await deleteSubscription(endpoint);
        } catch (caught) {
          if (!(caught instanceof ApiError && caught.status === 404)) {
            throw caught;
          }
        }
      }

      let count: number;
      try {
        count = (await getPushStatus()).device_count;
      } catch {
        count = Math.max(0, deviceCount - 1);
      }
      if (!mounted.current) {
        return;
      }
      setSubscribed(false);
      setDeviceCount(count);
      setPermission(readPermission());
      setNotice('Notifications are off for this device.');
    } catch (caught) {
      if (mounted.current) {
        setError(friendlyError(caught, 'Couldn’t turn off notifications on this device. Try again.'));
      }
    } finally {
      if (mounted.current) {
        setBusy(false);
      }
    }
  }, [busy, deviceCount]);

  const sendTest = useCallback(async (): Promise<PushTestResult | null> => {
    if (sendingTest) {
      return null;
    }
    setError(null);
    setNotice(null);
    setTestResult(null);
    setSendingTest(true);
    try {
      const result = await sendTestPush();
      if (mounted.current) {
        setTestResult(result);
        if (result.total === 0) {
          setNotice('No devices are subscribed yet. Enable notifications on a device first.');
        } else if (result.sent > 0) {
          setNotice(
            `Test notification sent to ${result.sent} of ${result.total} device${result.total === 1 ? '' : 's'}.`,
          );
        } else {
          setNotice('The test notification couldn’t be delivered. Turn notifications off and on again, then retry.');
        }
      }
      return result;
    } catch (caught) {
      if (mounted.current) {
        setError(friendlyError(caught, 'Couldn’t send a test notification. Try again.'));
      }
      return null;
    } finally {
      if (mounted.current) {
        setSendingTest(false);
      }
    }
  }, [sendingTest]);

  // Logging out on a shared device must not leave this browser subscribed.
  const unsubscribeOnLogout = useCallback(async (): Promise<void> => {
    const subscription = await getExistingSubscription();
    if (!subscription) {
      return;
    }
    const endpoint = subscription.endpoint;
    await unsubscribeThisBrowser();
    try {
      await deleteSubscription(endpoint);
    } catch {
      // Best-effort: the row may already be gone.
    }
  }, []);

  useEffect(() => {
    setLogoutTask(unsubscribeOnLogout);
    return () => setLogoutTask(null);
  }, [unsubscribeOnLogout]);

  // The service worker tells open pages about incoming pushes; show an in-app toast so
  // an open Today view reacts even when the OS hides the banner.
  useEffect(() => {
    const onPush = (event: Event) => {
      const detail = (event as CustomEvent<Partial<PushEventDetail>>).detail ?? {};
      const url = typeof detail.url === 'string' && detail.url.startsWith('/') ? detail.url : '/today';
      setPushToast({
        title: typeof detail.title === 'string' && detail.title.trim() !== '' ? detail.title : 'Time’s up',
        body: typeof detail.body === 'string' ? detail.body : '',
        url,
        at: Date.now(),
      });
    };
    window.addEventListener(PUSH_EVENT, onPush);
    return () => window.removeEventListener(PUSH_EVENT, onPush);
  }, []);

  useEffect(() => {
    if (!pushToast) {
      return;
    }
    const timer = window.setTimeout(() => setPushToast(null), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [pushToast]);

  const value = useMemo<PushContextValue>(
    () => ({
      environment,
      permission,
      subscribed,
      deviceCount,
      publicKeyMissing,
      loading,
      busy,
      sendingTest,
      error,
      notice,
      testResult,
      enable,
      disable,
      sendTest,
      refresh,
      clearFeedback,
    }),
    [
      environment,
      permission,
      subscribed,
      deviceCount,
      publicKeyMissing,
      loading,
      busy,
      sendingTest,
      error,
      notice,
      testResult,
      enable,
      disable,
      sendTest,
      refresh,
      clearFeedback,
    ],
  );

  return (
    <PushContext.Provider value={value}>
      {children}
      {pushToast && (
        <div className="toast toast--push" role="status" aria-live="polite">
          <BellRing aria-hidden="true" />
          <span className="toast__text">
            <strong>{pushToast.title}</strong>
            {pushToast.body !== '' && <span>{pushToast.body}</span>}
          </span>
        </div>
      )}
    </PushContext.Provider>
  );
}
