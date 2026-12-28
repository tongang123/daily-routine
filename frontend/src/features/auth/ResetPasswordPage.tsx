import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, ArrowLeft, CheckCircle2, KeyRound } from 'lucide-react';
import { ApiError, apiFetch } from '../../lib/api';
import { applyApiErrors } from '../../lib/forms';
import type { SimpleMessage } from '../../types/api';
import { AuthLayout } from './AuthLayout';

const resetSchema = z
  .object({
    password: z.string().min(8, 'Use at least 8 characters.'),
    password_confirmation: z.string().min(1, 'Repeat your password.'),
  })
  .refine((values) => values.password === values.password_confirmation, {
    message: 'Passwords don\u2019t match.',
    path: ['password_confirmation'],
  });

type ResetValues = z.infer<typeof resetSchema>;

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const email = searchParams.get('email') ?? '';
  const hasLink = token !== '' && email !== '';

  const [done, setDone] = useState(false);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ResetValues>({
    resolver: zodResolver(resetSchema),
    defaultValues: { password: '', password_confirmation: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await apiFetch<SimpleMessage>('/reset-password', {
        method: 'POST',
        body: {
          token,
          email,
          password: values.password,
          password_confirmation: values.password_confirmation,
        },
        token: null,
        skipAuthHandler: true,
      });
      setDone(true);
    } catch (error) {
      // Laravel reports an invalid or expired token under `email`.
      if (error instanceof ApiError && error.errors.email?.length) {
        setError('root', { message: error.errors.email[0] });
        return;
      }
      const message = applyApiErrors(
        error,
        setError,
        ['password', 'password_confirmation'],
        "Couldn't reset your password. Check your connection and try again.",
      );
      if (message) {
        setError('root', { message });
      }
    }
  });

  if (!hasLink) {
    return (
      <AuthLayout>
        <div className="auth-success">
          <span className="auth-success__icon">
            <KeyRound aria-hidden="true" />
          </span>
          <h1 className="auth-heading">This reset link is incomplete</h1>
          <p className="auth-lede">
            The link is missing its token or email address. Request a fresh reset email and use the
            newest link.
          </p>
        </div>
        <div className="auth-form">
          <Link to="/forgot-password" className="btn btn--primary btn--lg btn--block">
            Request a new link
          </Link>
          <Link to="/login" className="btn btn--ghost btn--block">
            Back to sign in
          </Link>
        </div>
      </AuthLayout>
    );
  }

  if (done) {
    return (
      <AuthLayout>
        <div className="auth-success" role="status">
          <span className="auth-success__icon">
            <CheckCircle2 aria-hidden="true" />
          </span>
          <h1 className="auth-heading">Password updated</h1>
          <p className="auth-lede">
            Your password has been changed and older sessions were signed out. Sign in with your new
            password to continue.
          </p>
        </div>
        <div className="auth-form">
          <Link to="/login" className="btn btn--primary btn--lg btn--block">
            Sign in
          </Link>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <Link className="auth-back" to="/login">
        <ArrowLeft aria-hidden="true" />
        Back to sign in
      </Link>

      <h1 className="auth-heading">Choose a new password</h1>
      <p className="auth-lede">
        For <strong>{email}</strong>. Pick something you haven&rsquo;t used before.
      </p>

      <form className="auth-form" onSubmit={onSubmit} noValidate>
        {errors.root?.message && (
          <div className="alert alert--error" role="alert">
            <AlertCircle aria-hidden="true" />
            <span>{errors.root.message}</span>
          </div>
        )}

        <div className="field">
          <label className="field__label" htmlFor="reset-password">
            New password
          </label>
          <input
            id="reset-password"
            type="password"
            autoComplete="new-password"
            className="input"
            placeholder="At least 8 characters"
            aria-invalid={errors.password ? 'true' : undefined}
            aria-describedby={errors.password ? 'reset-password-error' : undefined}
            {...register('password')}
          />
          {errors.password?.message && (
            <p className="field__error" id="reset-password-error">
              <AlertCircle aria-hidden="true" />
              <span>{errors.password.message}</span>
            </p>
          )}
        </div>

        <div className="field">
          <label className="field__label" htmlFor="reset-password-confirmation">
            Confirm new password
          </label>
          <input
            id="reset-password-confirmation"
            type="password"
            autoComplete="new-password"
            className="input"
            placeholder="Type it once more"
            aria-invalid={errors.password_confirmation ? 'true' : undefined}
            aria-describedby={
              errors.password_confirmation ? 'reset-password-confirmation-error' : undefined
            }
            {...register('password_confirmation')}
          />
          {errors.password_confirmation?.message && (
            <p className="field__error" id="reset-password-confirmation-error">
              <AlertCircle aria-hidden="true" />
              <span>{errors.password_confirmation.message}</span>
            </p>
          )}
        </div>

        <button type="submit" className="btn btn--primary btn--lg btn--block" disabled={isSubmitting}>
          {isSubmitting && <span className="spinner" aria-hidden="true" />}
          {isSubmitting ? 'Saving…' : 'Save new password'}
        </button>
      </form>
    </AuthLayout>
  );
}
