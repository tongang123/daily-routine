import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { SettingsPage } from './SettingsPage';
import { PushContext, type PushContextValue } from '../push/usePush';
import type { PushEnvironment } from '../../lib/push';

const { logoutMock, enableMock, disableMock, sendTestMock, refreshMock, clearFeedbackMock } = vi.hoisted(
  () => ({
    logoutMock: vi.fn(),
    enableMock: vi.fn(),
    disableMock: vi.fn(),
    sendTestMock: vi.fn(),
    refreshMock: vi.fn(),
    clearFeedbackMock: vi.fn(),
  }),
);

vi.mock('../../auth/useAuth', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: { id: 7, name: 'Maya Chen', email: 'maya@example.com', timezone: 'Asia/Phnom_Penh' },
    login: vi.fn(),
    register: vi.fn(),
    logout: logoutMock,
    refreshUser: vi.fn(),
  }),
}));

const READY: PushEnvironment = { kind: 'ready', platform: 'desktop' };

function makePush(overrides: Partial<PushContextValue> = {}): PushContextValue {
  return {
    environment: READY,
    permission: 'default',
    subscribed: false,
    deviceCount: 0,
    publicKeyMissing: false,
    loading: false,
    busy: false,
    sendingTest: false,
    error: null,
    notice: null,
    testResult: null,
    enable: enableMock,
    disable: disableMock,
    sendTest: sendTestMock,
    refresh: refreshMock,
    clearFeedback: clearFeedbackMock,
    ...overrides,
  };
}

function renderSettings(overrides: Partial<PushContextValue> = {}, entry = '/settings') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <PushContext.Provider value={makePush(overrides)}>
        <SettingsPage />
      </PushContext.Provider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  logoutMock.mockReset().mockResolvedValue(undefined);
  enableMock.mockReset().mockResolvedValue(undefined);
  disableMock.mockReset().mockResolvedValue(undefined);
  sendTestMock.mockReset().mockResolvedValue({ sent: 1, failed: 0, total: 1 });
  refreshMock.mockReset().mockResolvedValue(undefined);
  clearFeedbackMock.mockReset();
});

describe('SettingsPage — account card', () => {
  it('shows the account details, timezone and a working sign out button', async () => {
    const user = userEvent.setup();
    renderSettings();

    expect(screen.getByRole('heading', { name: 'Settings', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Maya Chen' })).toBeInTheDocument();
    expect(screen.getByText('maya@example.com')).toBeInTheDocument();
    expect(screen.getByText('Phnom Penh')).toBeInTheDocument();
    expect(screen.getByText('Asia/Phnom_Penh')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(logoutMock).toHaveBeenCalledTimes(1);
  });

  it('scrolls the notification panel into view for /settings#notifications', async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;

    renderSettings({}, '/settings#notifications');

    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));
  });
});

describe('SettingsPage — notification states', () => {
  it('ready + default permission: offers Enable and calls enable()', async () => {
    const user = userEvent.setup();
    renderSettings({ environment: READY, permission: 'default', deviceCount: 0 });

    expect(screen.queryByText('Notifications are on for this device')).not.toBeInTheDocument();
    expect(screen.getByText('No devices are subscribed to reminders yet.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Enable notifications' }));
    expect(enableMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Send test notification' })).not.toBeInTheDocument();
  });

  it('ready + granted but not yet subscribed: still offers Enable', () => {
    renderSettings({ environment: READY, permission: 'granted', subscribed: false });

    expect(screen.getByText(/one more tap finishes linking this device/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enable notifications' })).toBeEnabled();
  });

  it('ready + granted + subscribed: shows the on state, device count, Send test and Disable', async () => {
    const user = userEvent.setup();
    renderSettings({ environment: READY, permission: 'granted', subscribed: true, deviceCount: 1 });

    expect(screen.getByText('Notifications are on for this device')).toBeInTheDocument();
    expect(screen.getByText('1 device is subscribed to reminders.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enable notifications' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Send test notification' }));
    expect(sendTestMock).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Disable on this device' }));
    expect(disableMock).toHaveBeenCalledTimes(1);
  });

  it('shows the test result notice returned by the provider', () => {
    renderSettings({
      environment: READY,
      permission: 'granted',
      subscribed: true,
      deviceCount: 1,
      notice: 'Test notification sent to 1 of 1 device.',
    });

    expect(screen.getByRole('status')).toHaveTextContent('Test notification sent to 1 of 1 device.');
  });

  it('shows a busy Enable button while enabling', () => {
    renderSettings({ environment: READY, permission: 'default', busy: true });

    const button = screen.getByRole('button', { name: /Enabling…/ });
    expect(button).toBeDisabled();
  });

  it('denied: explains how to re-enable in browser settings and offers Check again', async () => {
    const user = userEvent.setup();
    renderSettings({ environment: READY, permission: 'denied', deviceCount: 0 });

    expect(screen.getByText('Notifications are blocked for this site')).toBeInTheDocument();
    expect(screen.getByText(/padlock or site-controls icon/i)).toBeInTheDocument();
    expect(screen.getByText(/site settings menu/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enable notifications' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Check again' }));
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it('loading: shows a checking state instead of actions', () => {
    renderSettings({ environment: READY, loading: true });

    expect(screen.getByText('Checking notification status…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enable notifications' })).not.toBeInTheDocument();
    expect(screen.queryByText('No devices are subscribed to reminders yet.')).not.toBeInTheDocument();
  });

  it('publicKeyMissing: explains the server is missing its VAPID key and disables Enable', () => {
    renderSettings({ environment: READY, publicKeyMissing: true });

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Notifications aren’t configured yet');
    expect(alert).toHaveTextContent('VAPID');
    expect(screen.getByRole('button', { name: 'Enable notifications' })).toBeDisabled();
  });

  it('surfaces provider errors as an alert', () => {
    renderSettings({
      environment: READY,
      permission: 'denied',
      error: 'Notifications are blocked for this site. Allow them in your browser’s site settings, then try again.',
    });

    expect(screen.getByRole('alert')).toHaveTextContent('Allow them in your browser’s site settings');
  });

  it('ios-install-required: shows Home Screen steps and no Enable button', () => {
    renderSettings({
      environment: { kind: 'ios-install-required', platform: 'ios' },
      permission: 'default',
    });

    const panel = document.querySelector('.notif-panel') as HTMLElement;
    expect(panel).toHaveAttribute('data-env', 'ios-install-required');
    expect(screen.getByText('Add Daily Routine to your Home Screen to get reminders')).toBeInTheDocument();
    expect(screen.getByText(/Tap Share/i)).toBeInTheDocument();
    expect(screen.getByText(/Add to Home Screen/)).toBeInTheDocument();
    expect(screen.getByText(/Open the new icon/)).toBeInTheDocument();
    expect(screen.getByText(/iOS 16.4 or later/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enable notifications' })).not.toBeInTheDocument();
  });

  it('ios-version-unsupported: explains the iOS 16.4 requirement and shows no Enable button', () => {
    renderSettings({
      environment: { kind: 'ios-version-unsupported', platform: 'ios' },
      permission: 'default',
    });

    expect(screen.getByText('This iPhone or iPad can’t receive reminders yet')).toBeInTheDocument();
    expect(screen.getByText('iOS 16.4 or later')).toBeInTheDocument();
    expect(screen.getByText(/Web push on iPhone and iPad requires/)).toHaveTextContent(
      /requires iOS 16\.4 or later, with Daily Routine added to the Home Screen/,
    );
    expect(screen.getByText(/Software Update/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enable notifications' })).not.toBeInTheDocument();
  });

  it('unsupported: explains the browser cannot do web push', () => {
    renderSettings({
      environment: { kind: 'unsupported', platform: 'desktop' },
      permission: 'unsupported',
    });

    expect(screen.getByText('This browser doesn’t support web push')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enable notifications' })).not.toBeInTheDocument();
  });

  it('insecure: explains that HTTPS is required', () => {
    renderSettings({
      environment: { kind: 'insecure', platform: 'desktop' },
      permission: 'unsupported',
    });

    expect(screen.getByText('Notifications need a secure connection')).toBeInTheDocument();
    expect(screen.getByText(/only allow service workers and push notifications on secure origins/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enable notifications' })).not.toBeInTheDocument();
  });

  it('still lets the user test other subscribed devices when this device cannot enable (iOS install required)', async () => {
    const user = userEvent.setup();
    renderSettings({
      environment: { kind: 'ios-install-required', platform: 'ios' },
      deviceCount: 2,
    });

    expect(screen.getByText('2 devices are subscribed to reminders.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Send test notification' }));
    expect(sendTestMock).toHaveBeenCalledTimes(1);
  });
});
