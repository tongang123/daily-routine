import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { ListChecks, LogOut, Settings as SettingsIcon, Sun } from 'lucide-react';
import { useAuth } from '../auth/useAuth';
import { Logo } from './Logo';

const NAV_ITEMS = [
  { to: '/today', label: 'Today', icon: Sun },
  { to: '/routines', label: 'Routines', icon: ListChecks },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
];

function initialOf(name: string | undefined): string {
  const trimmed = (name ?? '').trim();
  return trimmed === '' ? '?' : trimmed.charAt(0).toUpperCase();
}

export function AppShell() {
  const { user, logout } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const initial = initialOf(user?.name);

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
    <div className="app-shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>

      <aside className="rail">
        <Link to="/today" className="rail__brand" aria-label="Daily Routine — Today">
          <Logo size={38} />
          <span>Daily Routine</span>
        </Link>

        <nav className="rail__nav" aria-label="Primary">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} className="rail__link">
              <Icon aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="rail__foot">
          <div className="user-card">
            <span className="avatar" aria-hidden="true">
              {initial}
            </span>
            <div className="user-card__meta">
              <p className="user-card__name">{user?.name}</p>
              <p className="user-card__email">{user?.email}</p>
            </div>
          </div>
          <button
            type="button"
            className="btn btn--ghost btn--block"
            onClick={() => void handleSignOut()}
            disabled={signingOut}
          >
            {signingOut ? <span className="spinner" aria-hidden="true" /> : <LogOut aria-hidden="true" />}
            {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </aside>

      <header className="topbar">
        <Link to="/today" className="topbar__brand" aria-label="Daily Routine — Today">
          <Logo size={30} />
          <span>Daily Routine</span>
        </Link>
        <Link to="/settings" className="avatar avatar--link" aria-label="Open settings">
          {initial}
        </Link>
      </header>

      <main id="main" className="shell-main" tabIndex={-1}>
        <div className="shell-content">
          <Outlet />
        </div>
      </main>

      <nav className="bottom-nav" aria-label="Primary mobile">
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} className="bottom-nav__link">
            <Icon aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
