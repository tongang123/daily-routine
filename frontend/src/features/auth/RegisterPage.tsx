import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, Eye, EyeOff } from 'lucide-react';
import { BootScreen } from '../../auth/ProtectedRoute';
import { useAuth } from '../../auth/useAuth';
import { applyApiErrors } from '../../lib/forms';
import { AuthLayout } from './AuthLayout';

const registerSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter your name.').max(255, 'Keep your name under 255 characters.'),
    email: z
      .string()
      .trim()
      .min(1, 'Enter your email address.')
      .pipe(z.email('Enter a valid email address.')),
    password: z.string().min(8, 'Use at least 8 characters.'),
    password_confirmation: z.string().min(1, 'Repeat your password.'),
  })
  .refine((values) => values.password === values.password_confirmation, {
    message: 'Passwords don\u2019t match.',
    path: ['password_confirmation'],
  });

type RegisterValues = z.infer<typeof registerSchema>;

export function RegisterPage() {
  const { status, register: registerUser } = useAuth();
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);
  // Once a sign-up succeeds the account is authenticated, but this page still
  // needs to hand over to /onboarding before the "already signed in" redirect wins.
  const [hasSubmitted, setHasSubmitted] = useState(false);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: '', email: '', password: '', password_confirmation: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setHasSubmitted(true);
    try {
      await registerUser({
        name: values.name.trim(),
        email: values.email,
        password: values.password,
        password_confirmation: values.password_confirmation,
      });
      navigate('/onboarding', { replace: true });
    } catch (error) {
      const message = applyApiErrors(
        error,
        setError,
        ['name', 'email', 'password', 'password_confirmation'],
        "Couldn't create your account. Check your connection and try again.",
      );
      if (message) {
        setError('root', { message });
      }
    }
  });

  if (!hasSubmitted && status === 'loading') {
    return <BootScreen />;
  }

  if (status === 'authenticated' && !hasSubmitted) {
    return <Navigate to="/today" replace />;
  }

  return (
    <AuthLayout>
      <h1 className="auth-heading">Create your account</h1>
      <p className="auth-lede">Start with one block. Add more as your days take shape.</p>

      <form className="auth-form" onSubmit={onSubmit} noValidate>
        {errors.root?.message && (
          <div className="alert alert--error" role="alert">
            <AlertCircle aria-hidden="true" />
            <span>{errors.root.message}</span>
          </div>
        )}

        <div className="field">
          <label className="field__label" htmlFor="register-name">
            Name
          </label>
          <input
            id="register-name"
            type="text"
            autoComplete="name"
            className="input"
            placeholder="What should we call you?"
            aria-invalid={errors.name ? 'true' : undefined}
            aria-describedby={errors.name ? 'register-name-error' : undefined}
            {...register('name')}
          />
          {errors.name?.message && (
            <p className="field__error" id="register-name-error">
              <AlertCircle aria-hidden="true" />
              <span>{errors.name.message}</span>
            </p>
          )}
        </div>

        <div className="field">
          <label className="field__label" htmlFor="register-email">
            Email
          </label>
          <input
            id="register-email"
            type="email"
            inputMode="email"
            autoComplete="email"
            className="input"
            placeholder="you@example.com"
            aria-invalid={errors.email ? 'true' : undefined}
            aria-describedby={errors.email ? 'register-email-error' : undefined}
            {...register('email')}
          />
          {errors.email?.message && (
            <p className="field__error" id="register-email-error">
              <AlertCircle aria-hidden="true" />
              <span>{errors.email.message}</span>
            </p>
          )}
        </div>

        <div className="field">
          <label className="field__label" htmlFor="register-password">
            Password
          </label>
          <div className="input-wrap">
            <input
              id="register-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              className="input"
              placeholder="At least 8 characters"
              aria-invalid={errors.password ? 'true' : undefined}
              aria-describedby={
                errors.password ? 'register-password-error' : 'register-password-hint'
              }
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
          {errors.password?.message ? (
            <p className="field__error" id="register-password-error">
              <AlertCircle aria-hidden="true" />
              <span>{errors.password.message}</span>
            </p>
          ) : (
            <p className="field__hint" id="register-password-hint">
              Use 8 or more characters.
            </p>
          )}
        </div>

        <div className="field">
          <label className="field__label" htmlFor="register-password-confirmation">
            Confirm password
          </label>
          <input
            id="register-password-confirmation"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            className="input"
            placeholder="Type it once more"
            aria-invalid={errors.password_confirmation ? 'true' : undefined}
            aria-describedby={
              errors.password_confirmation ? 'register-password-confirmation-error' : undefined
            }
            {...register('password_confirmation')}
          />
          {errors.password_confirmation?.message && (
            <p className="field__error" id="register-password-confirmation-error">
              <AlertCircle aria-hidden="true" />
              <span>{errors.password_confirmation.message}</span>
            </p>
          )}
        </div>

        <button type="submit" className="btn btn--primary btn--lg btn--block" disabled={isSubmitting}>
          {isSubmitting && <span className="spinner" aria-hidden="true" />}
          {isSubmitting ? 'Creating account…' : 'Create account'}
        </button>
      </form>

      <p className="auth-footnote">
        We use your browser&rsquo;s timezone so reminders arrive at the right local time. No emails
        unless you ask for a password reset.
      </p>

      <p className="auth-switch">
        Already have an account? <Link to="/login">Sign in</Link>
      </p>
    </AuthLayout>
  );
}
