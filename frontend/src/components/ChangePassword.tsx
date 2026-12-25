import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { AuthApiError, changePassword } from '../lib/authClient';
import SettingRow, { SettingButton } from './SettingRow';

const LABEL = 'text-[10px] font-label text-outline uppercase tracking-widest';
const INPUT =
  'w-full h-9 px-2.5 bg-surface-container border border-outline-variant text-on-surface font-body text-sm outline-none focus:border-primary';

function reason(error: unknown): string {
  // The server's wording is shared with the sign-in form and blames the email too.
  if (error instanceof AuthApiError && error.code === 'AUTH_INVALID') {
    return 'Your current password is incorrect.';
  }
  return error instanceof AuthApiError
    ? error.message
    : 'Your password could not be changed. Check your connection and try again.';
}

/** The password row; its form opens under it, and closing it drops whatever was typed. */
export default function ChangePassword() {
  const [open, setOpen] = useState(false);
  return (
    <SettingRow title="Password" description="Changing it signs you out on every device.">
      <SettingButton
        aria-expanded={open}
        aria-label={open ? 'Cancel the password change' : 'Change your password'}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? 'Cancel' : 'Change'}
      </SettingButton>
      {open && <PasswordForm />}
    </SettingRow>
  );
}

function PasswordForm() {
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
    <form onSubmit={handleSubmit} className="basis-full flex flex-col gap-3 pb-1">
      <div className="flex flex-col gap-1">
        <label htmlFor="current-password" className={LABEL}>
          Current password
        </label>
        <input
          id="current-password"
          autoFocus
          type="password"
          autoComplete="current-password"
          required
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          className={INPUT}
        />
      </div>
      <div className="flex flex-col gap-1">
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
        <p id="new-password-hint" className="font-body text-xs text-on-surface-variant">
          At least 12 characters. Avoid common passwords and your own address.
        </p>
      </div>
      {error && (
        <p role="alert" className="text-sm text-error font-body">
          {error}
        </p>
      )}
      <SettingButton type="submit" disabled={saving} className="self-start border-outline text-on-surface font-bold">
        {saving ? 'Changing password…' : 'Change password'}
      </SettingButton>
    </form>
  );
}
