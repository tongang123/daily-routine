import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../../auth/useAuth';
import { applyApiErrors } from '../../lib/forms';
import { AuthLayout } from './AuthLayout';

const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Enter your email address.')
    .pipe(z.email('Enter a valid email address.')),
  password: z.string().min(1, 'Enter your password.'),
});

type LoginValues = z.infer<typeof loginSchema>;

interface LocationState {
  from?: { pathname?: string; search?: string };
}

function redirectTarget(state: unknown): string {
  const from = (state as LocationState | null)?.from;
  if (!from || typeof from.pathname !== 'string') {
    return '/today';
  }
  if (from.pathname === '/login' || from.pathname === '/register') {
    return '/today';
  }
  return `${from.pathname}${typeof from.search === 'string' ? from.search : ''}`;
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [showPassword, setShowPassword] = useState(false);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await login(values);
      navigate(redirectTarget(location.state), { replace: true });
    } catch (error) {
      const message = applyApiErrors(
        error,
        setError,
        ['email', 'password'],
        "Couldn't sign in. Check your connection and try again.",
      );
      if (message) {
        setError('root', { message });
      }
    }
  });

  return (
    <AuthLayout>
      <h1 className="auth-heading">Welcome back</h1>
      <p className="auth-lede">Sign in to see today&rsquo;s plan and pick up where you left off.</p>

      <form className="auth-form" onSubmit={onSubmit} noValidate>
        {errors.root?.message && (
          <div className="alert alert--error" role="alert">
            <AlertCircle aria-hidden="true" />
            <span>{errors.root.message}</span>
          </div>
        )}

        <div className="field">
          <label className="field__label" htmlFor="login-email">
            Email
          </label>
          <input
            id="login-email"
            type="email"
            inputMode="email"
            autoComplete="email"
            className="input"
            placeholder="you@example.com"
            aria-invalid={errors.email ? 'true' : undefined}
            aria-describedby={errors.email ? 'login-email-error' : undefined}
            {...register('email')}
          />
          {errors.email?.message && (
            <p className="field__error" id="login-email-error">
              <AlertCircle aria-hidden="true" />
              <span>{errors.email.message}</span>
            </p>
          )}
        </div>

        <div className="field">
          <div className="field__label-row">
            <label className="field__label" htmlFor="login-password">
              Password
            </label>
            <Link className="auth-link" to="/forgot-password">
              Forgot password?
            </Link>
          </div>
          <div className="input-wrap">
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              className="input"
              placeholder="Your password"
              aria-invalid={errors.password ? 'true' : undefined}
              aria-describedby={errors.password ? 'login-password-error' : undefined}
              {...register('password')}
            />
            <button
              type="button"
              className="icon-btn input-wrap__action"
              onClick={() => setShowPassword((visible) => !visible)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
            >
              {showPassword ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
            </button>
          </div>
          {errors.password?.message && (
            <p className="field__error" id="login-password-error">
              <AlertCircle aria-hidden="true" />
              <span>{errors.password.message}</span>
            </p>
          )}
        </div>

        <button type="submit" className="btn btn--primary btn--lg btn--block" disabled={isSubmitting}>
          {isSubmitting && <span className="spinner" aria-hidden="true" />}
          {isSubmitting ? 'Signing in…' : 'Sign in'}
        </button>
      </form>

      <p className="auth-switch">
        New to Daily Routine? <Link to="/register">Create an account</Link>
      </p>
    </AuthLayout>
  );
}
