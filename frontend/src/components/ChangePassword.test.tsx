import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setAccessToken } from '../lib/authClient';
import Auth from '../pages/Auth';
import ChangePassword from './ChangePassword';

const signOut = vi.fn();
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ signOut, signIn: vi.fn(), signUp: vi.fn(), user: { id: 'user-1' } }),
}));

const respond = (status: number, body: unknown) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status }));

const refuse = (status: number, code: string, message: string) =>
  respond(status, { detail: { code, message, retryable: false } });

const submit = async (current = 'old password 123', next = 'new password 456') => {
  render(
    <MemoryRouter initialEntries={['/settings']}>
      <Routes>
        <Route path="/settings" element={<ChangePassword />} />
        <Route path="/auth" element={<Auth />} />
      </Routes>
    </MemoryRouter>
  );
  await userEvent.click(screen.getByRole('button', { name: 'Change your password' }));
  await userEvent.type(screen.getByLabelText('Current password'), current);
  await userEvent.type(screen.getByLabelText('New password'), next);
  await userEvent.click(screen.getByRole('button', { name: 'Change password' }));
};

beforeEach(() => {
  setAccessToken('tok', 900);
  signOut.mockReset().mockResolvedValue(undefined);
});

afterEach(() => vi.restoreAllMocks());

describe('ChangePassword', () => {
  it('changes the password, signs out, and says why on the sign-in page', async () => {
    const fetchMock = respond(200, { message: 'ok' });
    await submit();

    expect(await screen.findByText(/your password has been changed\. sign in again/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /access terminal/i })).toBeInTheDocument();
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      current_password: 'old password 123',
      new_password: 'new password 456',
    });
  });

  it('names the current password as the problem and keeps the session', async () => {
    refuse(401, 'AUTH_INVALID', 'Email or password is incorrect.');
    await submit();

    expect(await screen.findByRole('alert')).toHaveTextContent('Your current password is incorrect.');
    expect(screen.getByLabelText('New password')).toHaveValue('new password 456');
    expect(signOut).not.toHaveBeenCalled();
  });

  it.each([
    [400, 'AUTH_WEAK_PASSWORD', 'Password must be at least 12 characters.'],
    [429, 'AUTH_RATE_LIMITED', 'Too many attempts. Try again shortly.'],
  ])('shows the server reason for a %i', async (status, code, message) => {
    refuse(status, code, message);
    await submit();

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('button', { name: 'Change password' })).toBeEnabled();
    expect(signOut).not.toHaveBeenCalled();
  });
});
