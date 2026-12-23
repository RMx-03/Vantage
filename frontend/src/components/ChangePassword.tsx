import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { AuthApiError, changePassword } from '../lib/authClient';

const LABEL = 'text-xs font-label text-outline uppercase tracking-widest';
const INPUT =
  'w-full bg-surface-container-low border border-outline-variant text-on-surface font-body text-sm py-2.5 px-3 outline-none focus:border-primary';

function reason(error: unknown): string {
  // The server's wording is shared with the sign-in form and blames the email too.
  if (error instanceof AuthApiError && error.code === 'AUTH_INVALID') {
    return 'Your current password is incorrect.';
  }
  return error instanceof AuthApiError
    ? error.message
    : 'Your password could not be changed. Check your connection and try again.';
}

export default function ChangePassword() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await changePassword(current, next);
    } catch (err: unknown) {
      setError(reason(err));
      setSaving(false);
      return;
    }
    // The server ended every session. Leave first: signing out here would redirect without the message.
    navigate('/auth', {
      replace: true,
      state: { info: 'Your password has been changed. Sign in again.' },
    });
    await signOut();
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4 w-full max-w-md">
      <div className="space-y-1.5">
        <label htmlFor="current-password" className={LABEL}>
          Current password
        </label>
        <input
          id="current-password"
          type="password"
          autoComplete="current-password"
          required
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          className={INPUT}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="new-password" className={LABEL}>
          New password
        </label>
        <input
          id="new-password"
          type="password"
          autoComplete="new-password"
          aria-describedby="new-password-hint"
          required
          value={next}
          onChange={(e) => setNext(e.target.value)}
          className={INPUT}
        />
        <p id="new-password-hint" className="font-body text-xs text-outline">
          At least 12 characters. Avoid common passwords and your own address.
        </p>
      </div>
      {error && (
        <p role="alert" className="text-sm text-error font-body">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={saving}
        className="self-start py-2.5 px-6 font-label text-xs tracking-widest uppercase border border-outline-variant bg-surface-container-low text-on-surface hover:border-outline transition-colors disabled:opacity-50"
      >
        {saving ? 'Changing password…' : 'Change password'}
      </button>
    </form>
  );
}
