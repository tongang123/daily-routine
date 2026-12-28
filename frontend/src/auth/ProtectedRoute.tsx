import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Logo } from '../components/Logo';
import { useAuth } from './useAuth';

export function BootScreen() {
  return (
    <div className="screen-center">
      <div className="boot-screen" role="status" aria-live="polite">
        <span className="boot-screen__brand">
          <Logo size={34} />
          Daily Routine
        </span>
        <span className="spinner" aria-hidden="true" />
        <span>Getting your day ready…</span>
      </div>
    </div>
  );
}

/** Signed-in only. Guests are sent to /login and brought back afterwards. */
export function ProtectedRoute() {
  const { status } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return <BootScreen />;
  }

  if (status === 'guest') {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return <Outlet />;
}

/** Login/register/reset pages: signed-in users go straight to Today. */
export function PublicOnlyRoute() {
  const { status } = useAuth();

  if (status === 'loading') {
    return <BootScreen />;
  }

  if (status === 'authenticated') {
    return <Navigate to="/today" replace />;
  }

  return <Outlet />;
}
