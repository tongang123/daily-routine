import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, ArrowLeft, MailCheck } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { applyApiErrors } from '../../lib/forms';
import type { SimpleMessage } from '../../types/api';
import { AuthLayout } from './AuthLayout';

const forgotSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Enter your email address.')
    .pipe(z.email('Enter a valid email address.')),
});

type ForgotValues = z.infer<typeof forgotSchema>;

export function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const [sentMessage, setSentMessage] = useState('');

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ForgotValues>({
    resolver: zodResolver(forgotSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const response = await apiFetch<SimpleMessage>('/forgot-password', {
        method: 'POST',
        body: { email: values.email },
        token: null,
        skipAuthHandler: true,
      });
      setSentMessage(response.message || 'If that email exists, a reset link has been sent.');
      setSent(true);
    } catch (error) {
      const message = applyApiErrors(
        error,
        setError,
        ['email'],
        "Couldn't send the reset email. Check your connection and try again.",
      );
      if (message) {
        setError('root', { message });
      }
    }
  });

  return (
    <AuthLayout>
      <Link className="auth-back" to="/login">
        <ArrowLeft aria-hidden="true" />
        Back to sign in
      </Link>

      {sent ? (
        <>
          <div className="auth-success" role="status">
            <span className="auth-success__icon">
              <MailCheck aria-hidden="true" />
            </span>
            <h1 className="auth-heading">Check your inbox</h1>
            <p className="auth-lede">{sentMessage}</p>
          </div>
          <p className="auth-footnote">
            The link expires in 60 minutes. Remember to check your spam folder if it doesn&rsquo;t
            arrive within a few minutes.
          </p>
          <div className="auth-form">
            <Link to="/login" className="btn btn--primary btn--lg btn--block">
              Back to sign in
            </Link>
          </div>
        </>
      ) : (
        <>
          <h1 className="auth-heading">Forgot your password?</h1>
          <p className="auth-lede">
            Enter the email you signed up with and we&rsquo;ll send you a link to choose a new
            password.
          </p>

          <form className="auth-form" onSubmit={onSubmit} noValidate>
            {errors.root?.message && (
              <div className="alert alert--error" role="alert">
                <AlertCircle aria-hidden="true" />
                <span>{errors.root.message}</span>
              </div>
            )}

            <div className="field">
              <label className="field__label" htmlFor="forgot-email">
                Email
              </label>
              <input
                id="forgot-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                className="input"
                placeholder="you@example.com"
                aria-invalid={errors.email ? 'true' : undefined}
                aria-describedby={errors.email ? 'forgot-email-error' : undefined}
                {...register('email')}
              />
              {errors.email?.message && (
                <p className="field__error" id="forgot-email-error">
                  <AlertCircle aria-hidden="true" />
                  <span>{errors.email.message}</span>
                </p>
              )}
            </div>

            <button type="submit" className="btn btn--primary btn--lg btn--block" disabled={isSubmitting}>
              {isSubmitting && <span className="spinner" aria-hidden="true" />}
              {isSubmitting ? 'Sending…' : 'Send reset link'}
            </button>
          </form>
        </>
      )}
    </AuthLayout>
  );
}
