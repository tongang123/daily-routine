import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PushPermissionError } from '../../lib/push';
import { PUSH_EVENT } from '../../lib/pushEvents';
import { setLogoutTask, runLogoutTasks } from './logoutTasks';
import { PushProvider, usePush } from './usePush';

const mocks = vi.hoisted(() => ({
  detectPushEnvironment: vi.fn(),
  getExistingSubscription: vi.fn(),
  subscribeThisBrowser: vi.fn(),
  unsubscribeThisBrowser: vi.fn(),
  getPushConfig: vi.fn(),
  registerSubscription: vi.fn(),
  deleteSubscription: vi.fn(),
  getPushStatus: vi.fn(),
  sendTestPush: vi.fn(),
  auth: {
    status: 'authenticated' as 'loading' | 'authenticated' | 'guest',
    user: { id: 7, name: 'Maya Chen', email: 'maya@example.com', timezone: 'UTC' } as
      | { id: number; name: string; email: string; timezone: string }
      | null,
  },
}));

vi.mock('../../auth/useAuth', () => ({
  useAuth: () => ({
    status: mocks.auth.status,
    user: mocks.auth.user,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    refreshUser: vi.fn(),
  }),
}));

vi.mock('../../lib/push', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/push')>();
  return {
    ...actual,
    detectPushEnvironment: mocks.detectPushEnvironment,
    getExistingSubscription: mocks.getExistingSubscription,
    subscribeThisBrowser: mocks.subscribeThisBrowser,
    unsubscribeThisBrowser: mocks.unsubscribeThisBrowser,
  };
});

vi.mock('./pushApi', () => ({
  getPushConfig: mocks.getPushConfig,
  registerSubscription: mocks.registerSubscription,
  deleteSubscription: mocks.deleteSubscription,
  getPushStatus: mocks.getPushStatus,
  sendTestPush: mocks.sendTestPush,
}));

const ENDPOINT = 'https://push.example.test/subscription/abc';
const SUBSCRIPTION_JSON = {
  endpoint: ENDPOINT,
  keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
};

function fakeSubscription() {
  return {
    endpoint: ENDPOINT,
    toJSON: () => SUBSCRIPTION_JSON,
    unsubscribe: vi.fn(async () => true),
  };
}

interface FakeNotificationClass {
  permission: NotificationPermission;
  requestPermission: ReturnType<typeof vi.fn>;
}

function installNotification(permission: NotificationPermission): FakeNotificationClass {
  const fake = class {
    static permission: NotificationPermission = permission;
    static requestPermission = vi.fn(async () => fake.permission);
  } as unknown as FakeNotificationClass;
  vi.stubGlobal('Notification', fake);
  return fake;
}

function Probe() {
  const push = usePush();
  return (
    <div>
      <span data-testid="env">{push.environment.kind}</span>
      <span data-testid="permission">{push.permission}</span>
      <span data-testid="subscribed">{String(push.subscribed)}</span>
      <span data-testid="count">{push.deviceCount}</span>
      <span data-testid="key-missing">{String(push.publicKeyMissing)}</span>
      <span data-testid="loading">{String(push.loading)}</span>
      <span data-testid="error">{push.error ?? ''}</span>
      <span data-testid="notice">{push.notice ?? ''}</span>
      <button type="button" onClick={() => void push.enable()}>
        do-enable
      </button>
      <button type="button" onClick={() => void push.disable()}>
        do-disable
      </button>
      <button type="button" onClick={() => void push.sendTest()}>
        do-test
      </button>
    </div>
  );
}

function renderPush() {
  return render(
    <PushProvider>
      <Probe />
    </PushProvider>,
  );
}

beforeEach(() => {
  vi.unstubAllGlobals();
  setLogoutTask(null);
  mocks.auth.status = 'authenticated';
  mocks.auth.user = { id: 7, name: 'Maya Chen', email: 'maya@example.com', timezone: 'UTC' };

  mocks.detectPushEnvironment.mockReset().mockReturnValue({ kind: 'ready', platform: 'desktop' });
  mocks.getExistingSubscription.mockReset().mockResolvedValue(null);
  mocks.subscribeThisBrowser.mockReset().mockResolvedValue(SUBSCRIPTION_JSON);
  mocks.unsubscribeThisBrowser.mockReset().mockResolvedValue(ENDPOINT);
  mocks.getPushConfig.mockReset().mockResolvedValue({ public_key: 'BPublicKeyForTests' });
  mocks.registerSubscription
    .mockReset()
    .mockResolvedValue({ data: { id: 1, subscribed_at: '2026-12-29T03:00:00Z' } });
  mocks.deleteSubscription.mockReset().mockResolvedValue(undefined);
  mocks.getPushStatus
    .mockReset()
    .mockResolvedValue({ device_count: 0, current_endpoint_registered: false });
  mocks.sendTestPush.mockReset().mockResolvedValue({ sent: 1, failed: 0, total: 1 });

  installNotification('default');
});

describe('PushProvider', () => {
  it('loads config and status on boot for a signed-in user', async () => {
    renderPush();

    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
    expect(screen.getByTestId('env')).toHaveTextContent('ready');
    expect(screen.getByTestId('key-missing')).toHaveTextContent('false');
    expect(mocks.getPushConfig).toHaveBeenCalledTimes(1);
    expect(mocks.getPushStatus).toHaveBeenCalledWith(undefined);
    expect(mocks.registerSubscription).not.toHaveBeenCalled();
  });

  it('enable(): subscribes with the VAPID key, registers the endpoint and reports success', async () => {
    const notification = installNotification('default');
    mocks.subscribeThisBrowser.mockImplementation(async () => {
      notification.permission = 'granted';
      return SUBSCRIPTION_JSON;
    });
    mocks.getPushStatus.mockImplementation(async (endpoint?: string) =>
      endpoint === ENDPOINT
        ? { device_count: 1, current_endpoint_registered: true }
        : { device_count: 0, current_endpoint_registered: false },
    );

    const user = userEvent.setup();
    renderPush();
    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));

    await user.click(screen.getByRole('button', { name: 'do-enable' }));

    await waitFor(() => expect(screen.getByTestId('subscribed')).toHaveTextContent('true'));
    expect(mocks.subscribeThisBrowser).toHaveBeenCalledWith('BPublicKeyForTests');
    expect(mocks.registerSubscription).toHaveBeenCalledWith(SUBSCRIPTION_JSON);
    expect(mocks.getPushStatus).toHaveBeenCalledWith(ENDPOINT);
    expect(screen.getByTestId('permission')).toHaveTextContent('granted');
    expect(screen.getByTestId('count')).toHaveTextContent('1');
    expect(screen.getByTestId('notice')).toHaveTextContent('Notifications are on for this device.');
  });

  it('enable(): reports a blocked permission without registering anything', async () => {
    const notification = installNotification('default');
    mocks.subscribeThisBrowser.mockImplementation(async () => {
      notification.permission = 'denied';
      throw new PushPermissionError('denied');
    });

    const user = userEvent.setup();
    renderPush();
    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));

    await user.click(screen.getByRole('button', { name: 'do-enable' }));

    await waitFor(() => expect(screen.getByTestId('permission')).toHaveTextContent('denied'));
    expect(screen.getByTestId('subscribed')).toHaveTextContent('false');
    expect(screen.getByTestId('error')).toHaveTextContent('blocked for this site');
    expect(mocks.registerSubscription).not.toHaveBeenCalled();
  });

  it('enable(): refuses politely when the server has no VAPID public key', async () => {
    mocks.getPushConfig.mockResolvedValue({ public_key: '' });

    const user = userEvent.setup();
    renderPush();
    await waitFor(() => expect(screen.getByTestId('key-missing')).toHaveTextContent('true'));

    await user.click(screen.getByRole('button', { name: 'do-enable' }));

    await waitFor(() => expect(screen.getByTestId('error')).toHaveTextContent('aren’t configured yet'));
    expect(mocks.subscribeThisBrowser).not.toHaveBeenCalled();
    expect(mocks.registerSubscription).not.toHaveBeenCalled();
  });

  it('re-registers an existing browser subscription on boot (heals the server record)', async () => {
    installNotification('granted');
    mocks.getExistingSubscription.mockResolvedValue(fakeSubscription());
    mocks.getPushStatus.mockImplementation(async (endpoint?: string) =>
      endpoint === ENDPOINT
        ? { device_count: 1, current_endpoint_registered: true }
        : { device_count: 0, current_endpoint_registered: false },
    );

    renderPush();

    await waitFor(() => expect(screen.getByTestId('subscribed')).toHaveTextContent('true'));
    expect(mocks.registerSubscription).toHaveBeenCalledWith(SUBSCRIPTION_JSON);
    expect(mocks.subscribeThisBrowser).not.toHaveBeenCalled();
    expect(screen.getByTestId('count')).toHaveTextContent('1');
  });

  it('registeres a granted subscription that exists locally but is missing on the server', async () => {
    installNotification('granted');
    mocks.getExistingSubscription.mockResolvedValue(fakeSubscription());
    let registeredOnServer = false;
    mocks.registerSubscription.mockImplementation(async () => {
      registeredOnServer = true;
      return { data: { id: 1, subscribed_at: '2026-12-29T03:00:00Z' } };
    });
    mocks.getPushStatus.mockImplementation(async (endpoint?: string) =>
      endpoint === ENDPOINT
        ? { device_count: registeredOnServer ? 1 : 0, current_endpoint_registered: registeredOnServer }
        : { device_count: 0, current_endpoint_registered: false },
    );

    renderPush();

    await waitFor(() => expect(screen.getByTestId('subscribed')).toHaveTextContent('true'));
    expect(mocks.getPushStatus).toHaveBeenCalledWith(ENDPOINT);
    expect(mocks.getPushStatus).toHaveBeenCalledTimes(2);
  });

  it('does not auto-subscribe when permission is only "default"', async () => {
    renderPush();
    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));

    expect(mocks.getExistingSubscription).not.toHaveBeenCalled();
    expect(mocks.subscribeThisBrowser).not.toHaveBeenCalled();
    expect(mocks.registerSubscription).not.toHaveBeenCalled();
  });

  it('disable(): unsubscribes locally, deletes the server row and refreshes the device count', async () => {
    installNotification('granted');
    mocks.getExistingSubscription.mockResolvedValue(fakeSubscription());
    let subscribedOnServer = true;
    mocks.registerSubscription.mockImplementation(async () => ({
      data: { id: 1, subscribed_at: '2026-12-29T03:00:00Z' },
    }));
    mocks.getPushStatus.mockImplementation(async (endpoint?: string) =>
      endpoint === ENDPOINT
        ? { device_count: subscribedOnServer ? 1 : 0, current_endpoint_registered: subscribedOnServer }
        : { device_count: subscribedOnServer ? 1 : 0, current_endpoint_registered: false },
    );
    mocks.deleteSubscription.mockImplementation(async () => {
      subscribedOnServer = false;
    });

    const user = userEvent.setup();
    renderPush();
    await waitFor(() => expect(screen.getByTestId('subscribed')).toHaveTextContent('true'));

    await user.click(screen.getByRole('button', { name: 'do-disable' }));

    await waitFor(() => expect(screen.getByTestId('subscribed')).toHaveTextContent('false'));
    expect(mocks.unsubscribeThisBrowser).toHaveBeenCalledTimes(1);
    expect(mocks.deleteSubscription).toHaveBeenCalledWith(ENDPOINT);
    expect(mocks.getPushStatus).toHaveBeenLastCalledWith();
    expect(screen.getByTestId('count')).toHaveTextContent('0');
    expect(screen.getByTestId('notice')).toHaveTextContent('Notifications are off for this device.');
  });

  it('sendTest(): reports how many devices received the test', async () => {
    installNotification('granted');
    mocks.getExistingSubscription.mockResolvedValue(fakeSubscription());
    mocks.getPushStatus.mockImplementation(async (endpoint?: string) =>
      endpoint === ENDPOINT
        ? { device_count: 1, current_endpoint_registered: true }
        : { device_count: 0, current_endpoint_registered: false },
    );

    const user = userEvent.setup();
    renderPush();
    await waitFor(() => expect(screen.getByTestId('subscribed')).toHaveTextContent('true'));

    await user.click(screen.getByRole('button', { name: 'do-test' }));

    await waitFor(() =>
      expect(screen.getByTestId('notice')).toHaveTextContent('Test notification sent to 1 of 1 device.'),
    );
    expect(mocks.sendTestPush).toHaveBeenCalledTimes(1);
  });

  it('registers a logout task that unsubscribes this browser and deletes its server row', async () => {
    installNotification('granted');
    mocks.getExistingSubscription.mockResolvedValue(fakeSubscription());
    mocks.getPushStatus.mockImplementation(async (endpoint?: string) =>
      endpoint === ENDPOINT
        ? { device_count: 1, current_endpoint_registered: true }
        : { device_count: 0, current_endpoint_registered: false },
    );
    mocks.deleteSubscription.mockClear();

    renderPush();
    await waitFor(() => expect(screen.getByTestId('subscribed')).toHaveTextContent('true'));

    await runLogoutTasks();

    expect(mocks.unsubscribeThisBrowser).toHaveBeenCalledTimes(1);
    expect(mocks.deleteSubscription).toHaveBeenCalledWith(ENDPOINT);
  });

  it('shows an in-app toast when the service worker reports a push', async () => {
    renderPush();
    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));

    act(() => {
      window.dispatchEvent(
        new CustomEvent(PUSH_EVENT, {
          detail: { title: "Time's up: Study maths", body: 'Study block finished.', url: '/today' },
        }),
      );
    });

    const toast = await screen.findByRole('status');
    expect(toast).toHaveTextContent("Time's up: Study maths");
    expect(toast).toHaveTextContent('Study block finished.');
  });

  it('does not touch push APIs when the user is signed out', async () => {
    mocks.auth.status = 'guest';
    mocks.auth.user = null;

    renderPush();
    await waitFor(() => expect(screen.getByTestId('env')).toHaveTextContent('ready'));

    expect(mocks.getPushConfig).not.toHaveBeenCalled();
    expect(mocks.getPushStatus).not.toHaveBeenCalled();
    expect(screen.getByTestId('subscribed')).toHaveTextContent('false');
  });
});
