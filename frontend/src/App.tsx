import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthProvider';
import { BootScreen, ProtectedRoute, PublicOnlyRoute } from './auth/ProtectedRoute';
import { useAuth } from './auth/useAuth';
import { AppShell } from './components/AppShell';
import { ForgotPasswordPage } from './features/auth/ForgotPasswordPage';
import { LoginPage } from './features/auth/LoginPage';
import { RegisterPage } from './features/auth/RegisterPage';
import { ResetPasswordPage } from './features/auth/ResetPasswordPage';
import { OnboardingPage } from './features/onboarding/OnboardingPage';
import { PlaceholderPage } from './features/placeholders/PlaceholderPage';
import { PushProvider } from './features/push/usePush';
import { SettingsPage } from './features/settings/SettingsPage';

function HomeRedirect() {
  const { status } = useAuth();

  if (status === 'loading') {
    return <BootScreen />;
  }

  return <Navigate to={status === 'authenticated' ? '/today' : '/login'} replace />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomeRedirect />} />

      <Route element={<PublicOnlyRoute />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
      </Route>
      <Route path="/register" element={<RegisterPage />} />

      <Route element={<ProtectedRoute />}>
        {/* Onboarding is standalone: no app chrome so the two steps stay the focus. */}
        <Route path="/onboarding" element={<OnboardingPage />} />

        <Route element={<AppShell />}>
          <Route
            path="/today"
            element={<PlaceholderPage title="Today" note="Today's plan will appear here." />}
          />
          <Route
            path="/routines"
            element={<PlaceholderPage title="Routines" note="Your routine blocks will live here." />}
          />
          <Route
            path="/routines/new"
            element={<PlaceholderPage title="Add routine" note="The routine editor is coming next." />}
          />
          <Route
            path="/routines/:id/edit"
            element={<PlaceholderPage title="Edit routine" note="The routine editor is coming next." />}
          />
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/today" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <AuthProvider>
      <PushProvider>
        <AppRoutes />
      </PushProvider>
    </AuthProvider>
  );
}
