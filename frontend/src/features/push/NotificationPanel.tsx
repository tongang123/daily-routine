import type { ReactNode } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BellOff,
  BellRing,
  CheckCircle2,
  RefreshCw,
  Send,
  ShieldAlert,
  Smartphone,
} from 'lucide-react';
import { usePush } from './usePush';

function deviceCountLabel(count: number): string {
  if (count <= 0) {
    return 'No devices are subscribed to reminders yet.';
  }
  return count === 1
    ? '1 device is subscribed to reminders.'
    : `${count} devices are subscribed to reminders.`;
}

function StateLine({ tone, icon, children }: { tone: 'on' | 'warn'; icon: ReactNode; children: ReactNode }) {
  return (
    <p className={`notif-panel__state notif-panel__state--${tone}`}>
      {icon}
      <span>{children}</span>
    </p>
  );
}

/**
 * Notification status and controls for this device. Shared by Settings and
 * Onboarding so both explain the same platform rules (iOS needs Home Screen
 * install on 16.4+, denied permissions need browser settings, etc.).
 */
export function NotificationPanel() {
  const push = usePush();
  const {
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
  } = push;
  const { kind, platform } = environment;

  const checking = kind === 'ready' && loading;
  const canEnable = kind === 'ready' && permission !== 'denied' && !subscribed;
  const denied = kind === 'ready' && permission === 'denied' && !subscribed;
  const activeOnThisDevice = kind === 'ready' && permission === 'granted' && subscribed;
  const sendTestDisabled = sendingTest || busy;

  return (
    <div className="notif-panel" data-env={kind}>
      <header className="notif-panel__head">
        <span className="notif-panel__icon" aria-hidden="true">
          <BellRing />
        </span>
        <div>
          <h2 className="card__title" id="notifications-title">
            Notifications
          </h2>
          <p className="card__sub">
            A gentle push the moment a block ends — even when the app is closed.
          </p>
        </div>
      </header>

      {kind === 'ready' && publicKeyMissing && (
        <div className="alert alert--warn" role="alert">
          <AlertTriangle aria-hidden="true" />
          <div>
            <p className="alert__title">Notifications aren’t configured yet</p>
            <p>
              The server is missing its public push key (VAPID), so this device can’t subscribe. Ask
              the person running the app to add <code>VAPID_PUBLIC_KEY</code> and{' '}
              <code>VAPID_PRIVATE_KEY</code>, then try again.
            </p>
          </div>
        </div>
      )}

      {checking && (
        <p className="notif-panel__checking" role="status">
          <span className="spinner" aria-hidden="true" />
          Checking notification status…
        </p>
      )}

      {kind === 'ready' && !loading && !subscribed && !denied && (
        <div className="notif-panel__block">
          <p>
            {permission === 'granted'
              ? 'Permission is granted — one more tap finishes linking this device.'
              : 'Enable reminders on this device. Your browser will ask for permission once.'}
          </p>
          {platform === 'ios' && (
            <p className="field__hint">
              On iPhone and iPad, reminders only work in the copy of the app installed to your Home
              Screen.
            </p>
          )}
        </div>
      )}

      {activeOnThisDevice && (
        <div className="notif-panel__block">
          <StateLine tone="on" icon={<CheckCircle2 aria-hidden="true" />}>
            Notifications are on for this device
          </StateLine>
          <p>
            We’ll send a reminder here when each block ends. If one doesn’t appear, check that your
            browser and phone allow notifications for this app or site, and that battery saver isn’t
            holding them back.
          </p>
        </div>
      )}

      {denied && (
        <div className="notif-panel__block">
          <StateLine tone="warn" icon={<BellOff aria-hidden="true" />}>
            Notifications are blocked for this site
          </StateLine>
          <p>Your browser is blocking reminders from this site. To turn them back on:</p>
          <ol className="steps-list">
            <li>
              Open this site’s settings — tap the padlock or site-controls icon in the address bar
              (or the browser’s site settings menu).
            </li>
            <li>
              Set <strong>Notifications</strong> to <strong>Allow</strong>.
            </li>
            <li>Come back here and choose “Check again”.</li>
          </ol>
        </div>
      )}

      {kind === 'ios-install-required' && (
        <div className="notif-panel__block">
          <StateLine tone="warn" icon={<Smartphone aria-hidden="true" />}>
            Add Daily Routine to your Home Screen to get reminders
          </StateLine>
          <p>
            Safari tabs on iPhone and iPad can’t receive push notifications. Install the app first —
            it takes about ten seconds:
          </p>
          <ol className="steps-list steps-list--numbered">
            <li>
              <strong>Tap Share</strong> in Safari’s toolbar (the square with an upward arrow).
            </li>
            <li>
              <strong>Add to Home Screen</strong> — scroll down the share sheet, tap it, then tap
              Add.
            </li>
            <li>
              <strong>Open the new icon</strong> from your Home Screen and sign in.
            </li>
            <li>
              <strong>Enable notifications</strong> here, inside the installed app.
            </li>
          </ol>
          <p className="field__hint">
            Requires iOS 16.4 or later — web push is only available to apps added to the Home Screen.
            Android and desktop browsers don’t need this step.
          </p>
        </div>
      )}

      {kind === 'ios-version-unsupported' && (
        <div className="notif-panel__block">
          <StateLine tone="warn" icon={<BellOff aria-hidden="true" />}>
            This iPhone or iPad can’t receive reminders yet
          </StateLine>
          <p>
            Web push on iPhone and iPad requires <strong>iOS 16.4 or later</strong>, with Daily
            Routine added to the Home Screen.
          </p>
          <ol className="steps-list">
            <li>Update in Settings → General → Software Update.</li>
            <li>In Safari, tap Share → Add to Home Screen.</li>
            <li>Open Daily Routine from the Home Screen and enable notifications here.</li>
          </ol>
        </div>
      )}

      {kind === 'unsupported' && (
        <div className="notif-panel__block">
          <StateLine tone="warn" icon={<BellOff aria-hidden="true" />}>
            This browser doesn’t support web push
          </StateLine>
          <p>
            Reminders need a browser with service worker and Push API support — for example Chrome,
            Edge or Firefox on desktop and Android, or Safari 16.4+ on iPhone and iPad (installed to
            the Home Screen). Your schedule still works here; only reminders are unavailable on this
            browser.
          </p>
        </div>
      )}

      {kind === 'insecure' && (
        <div className="notif-panel__block">
          <StateLine tone="warn" icon={<ShieldAlert aria-hidden="true" />}>
            Notifications need a secure connection
          </StateLine>
          <p>
            Open Daily Routine over HTTPS (or on localhost while developing). Browsers only allow
            service workers and push notifications on secure origins.
          </p>
        </div>
      )}

      {error && (
        <div className="alert alert--error" role="alert">
          <AlertCircle aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="alert alert--success" role="status">
          <CheckCircle2 aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {!checking && (
        <>
          <p className="inline-note notif-panel__meta">
            <BellRing aria-hidden="true" />
            {deviceCountLabel(deviceCount)}
          </p>

          <div className="notif-panel__actions">
            {canEnable && (
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => void push.enable()}
                disabled={busy || publicKeyMissing}
              >
                {busy ? <span className="spinner" aria-hidden="true" /> : <BellRing aria-hidden="true" />}
                {busy ? 'Enabling…' : 'Enable notifications'}
              </button>
            )}

            {denied && (
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => void push.refresh()}
                disabled={busy || loading}
              >
                <RefreshCw aria-hidden="true" />
                Check again
              </button>
            )}

            {activeOnThisDevice && (
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => void push.sendTest()}
                disabled={sendTestDisabled}
              >
                {sendingTest ? <span className="spinner" aria-hidden="true" /> : <Send aria-hidden="true" />}
                {sendingTest ? 'Sending…' : 'Send test notification'}
              </button>
            )}

            {activeOnThisDevice && (
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => void push.disable()}
                disabled={busy || sendingTest}
              >
                <BellOff aria-hidden="true" />
                Disable on this device
              </button>
            )}

            {!activeOnThisDevice && deviceCount > 0 && (
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => void push.sendTest()}
                disabled={sendTestDisabled}
              >
                {sendingTest ? <span className="spinner" aria-hidden="true" /> : <Send aria-hidden="true" />}
                {sendingTest ? 'Sending…' : 'Send test notification'}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
