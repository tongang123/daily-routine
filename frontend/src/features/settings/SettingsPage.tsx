import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Clock, LogOut, Mail } from 'lucide-react';
import { useAuth } from '../../auth/useAuth';
import { NotificationPanel } from '../push/NotificationPanel';
import { usePush } from '../push/usePush';

function initialOf(name: string | undefined): string {
  const trimmed = (name ?? '').trim();
  return trimmed === '' ? '?' : trimmed.charAt(0).toUpperCase();
}

function friendlyZone(timezone: string): string {
  const city = timezone.split('/').pop() ?? timezone;
  return city.replace(/_/g, ' ');
}

export function SettingsPage() {
  const { user, logout } = useAuth();
  const { clearFeedback } = usePush();
  const location = useLocation();
  const [signingOut, setSigningOut] = useState(false);

  // Clear stale "enabled"/"test sent" notices when leaving the page.
  useEffect(() => () => clearFeedback(), [clearFeedback]);

  // Deep links such as /settings#notifications land on the notification panel.
  useEffect(() => {
    if (location.hash !== '#notifications') {
      return;
    }
    const timer = window.setTimeout(() => {
      document.getElementById('notifications')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [location.hash]);

  const timezone = user?.timezone || 'UTC';

  const handleSignOut = async () => {
    if (signingOut) {
      return;
    }
    setSigningOut(true);
    try {
      await logout();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <section className="page">
      <header className="page-head">
        <div className="page-head__text">
          <span className="eyebrow">Daily Routine</span>
          <h1 className="page-title">Settings</h1>
          <p className="page-sub">Your account, timezone and reminders on this device.</p>
        </div>
      </header>

      <div className="settings-grid">
        <section className="card settings-card" aria-labelledby="account-title">
          <div className="settings-account">
            <span className="avatar settings-account__avatar" aria-hidden="true">
              {initialOf(user?.name)}
            </span>
            <div className="settings-account__meta">
              <h2 className="card__title" id="account-title">
                {user?.name}
              </h2>
              <p className="settings-account__line">
                <Mail aria-hidden="true" />
                <span>{user?.email}</span>
              </p>
            </div>
          </div>

          <dl className="settings-facts">
            <div className="settings-facts__row">
              <dt>
                <Clock aria-hidden="true" />
                Timezone
              </dt>
              <dd>
                <span className="settings-facts__city">{friendlyZone(timezone)}</span>
                <span className="settings-facts__code">{timezone}</span>
              </dd>
            </div>
          </dl>
          <p className="field__hint">
            Reminders are scheduled from this timezone. We keep it in sync with your browser
            whenever you open the app somewhere new.
          </p>

          <div className="settings-card__actions">
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => void handleSignOut()}
              disabled={signingOut}
            >
              {signingOut ? <span className="spinner" aria-hidden="true" /> : <LogOut aria-hidden="true" />}
              {signingOut ? 'Signing out…' : 'Sign out'}
            </button>
            <p className="field__hint">Signing out also stops reminders on this device.</p>
          </div>
        </section>

        <section
          id="notifications"
          className="card card--tint settings-card settings-card--notifications"
          aria-label="Notifications"
          tabIndex={-1}
        >
          <NotificationPanel />
        </section>
      </div>
    </section>
  );
}
