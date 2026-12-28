import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ApiError } from '../../lib/api';
import { LoginPage } from './LoginPage';

const { loginMock } = vi.hoisted(() => ({ loginMock: vi.fn() }));

vi.mock('../../auth/useAuth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../auth/useAuth')>();
  return {
    ...actual,
    useAuth: () => ({
      status: 'guest',
      user: null,
      login: loginMock,
      register: vi.fn(),
      logout: vi.fn(),
      refreshUser: vi.fn(),
    }),
  };
});

function renderLogin(initialEntry: string | { pathname: string; state?: unknown } = '/login') {
  const entry = typeof initialEntry === 'string' ? { pathname: initialEntry } : initialEntry;
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/today" element={<div>Today screen</div>} />
        <Route path="/routines" element={<div>Routines screen</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('LoginPage', () => {
  beforeEach(() => {
    loginMock.mockReset();
  });

  it('renders the promise, form fields and helper links', () => {
    renderLogin();

    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Forgot password?' })).toHaveAttribute(
      'href',
      '/forgot-password',
    );
    expect(screen.getByRole('link', { name: 'Create an account' })).toHaveAttribute('href', '/register');
    expect(screen.getAllByText(/when time’s up/i).length).toBeGreaterThan(0);
  });

  it('submits trimmed credentials and navigates to Today', async () => {
    const user = userEvent.setup();
    loginMock.mockResolvedValue({ id: 1, name: 'Maya', email: 'maya@example.com', timezone: 'UTC' });
    renderLogin();

    await user.type(screen.getByLabelText('Email'), '  maya@example.com ');
    await user.type(screen.getByLabelText('Password'), 'password123');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(loginMock).toHaveBeenCalledWith({ email: 'maya@example.com', password: 'password123' });
    expect(await screen.findByText('Today screen')).toBeInTheDocument();
  });

  it('returns the user to the page they originally asked for', async () => {
    const user = userEvent.setup();
    loginMock.mockResolvedValue({ id: 1, name: 'Maya', email: 'maya@example.com', timezone: 'UTC' });
    renderLogin({ pathname: '/login', state: { from: { pathname: '/routines', search: '' } } });

    await user.type(screen.getByLabelText('Email'), 'maya@example.com');
    await user.type(screen.getByLabelText('Password'), 'password123');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Routines screen')).toBeInTheDocument();
  });

  it('shows validation errors and does not call the API for empty fields', async () => {
    const user = userEvent.setup();
    renderLogin();

    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Enter your email address.')).toBeInTheDocument();
    expect(screen.getByText('Enter your password.')).toBeInTheDocument();
    expect(loginMock).not.toHaveBeenCalled();
  });

  it('shows the server error message under the email field for bad credentials', async () => {
    const user = userEvent.setup();
    loginMock.mockRejectedValue(
      new ApiError('The provided credentials are incorrect.', 422, {
        email: ['The provided credentials are incorrect.'],
      }),
    );
    renderLogin();

    await user.type(screen.getByLabelText('Email'), 'maya@example.com');
    await user.type(screen.getByLabelText('Password'), 'wrong-password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('The provided credentials are incorrect.')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByText('Today screen')).not.toBeInTheDocument();
  });

  it('shows a form-level alert for unreachable-server errors', async () => {
    const user = userEvent.setup();
    loginMock.mockRejectedValue(new ApiError("Couldn't reach the server.", 0));
    renderLogin();

    await user.type(screen.getByLabelText('Email'), 'maya@example.com');
    await user.type(screen.getByLabelText('Password'), 'password123');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't reach the server.");
  });

  it('toggles password visibility', async () => {
    const user = userEvent.setup();
    renderLogin();
    const password = screen.getByLabelText('Password');

    expect(password).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: 'Show password' }));
    expect(password).toHaveAttribute('type', 'text');
    await user.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(password).toHaveAttribute('type', 'password');
  });
});
