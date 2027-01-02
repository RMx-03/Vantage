import { useState } from 'react';
import type { FormEvent } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Logo } from '../components/ui';
import { forgotPassword, resendVerification } from '../lib/authClient';

type Mode = 'login' | 'register';

export default function Auth() {
  const navigate = useNavigate();
  const { state } = useLocation() as { state: { info?: string; mode?: Mode } | null };
  const { signIn, signUp } = useAuth();
  const prefersReducedMotion = useReducedMotion();
  const [mode, setMode] = useState<Mode>(state?.mode ?? 'login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(state?.info ?? null);
  const [loading, setLoading] = useState(false);
  const [justRegistered, setJustRegistered] = useState(false);

  const handleForgotPassword = async () => {
    if (!email.trim()) {
      setError('Enter your email address to request a reset link.');
      return;
    }
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      await forgotPassword(email.trim());
      setInfo('If that address can receive mail, a message is on its way.');
    } catch {
      setInfo('If that address can receive mail, a message is on its way.');
    } finally {
      setLoading(false);
    }
  };

  // Resend lives here, not only inside the app. A user whose first email never
  // arrived lands on this page; with no way to ask again they registered a
  // second time. Same generic answer as the backend, whatever the outcome.
  const handleResendVerification = async () => {
    if (!email.trim()) {
      setError('Enter your email address to resend the verification link.');
      return;
    }
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      await resendVerification(email.trim());
    } catch {
      // Deliberately ignored: the message must not depend on the outcome.
    } finally {
      setInfo('If that address can receive mail, a message is on its way.');
      setLoading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);

    try {
      if (mode === 'login') {
        await signIn(email, password);
        navigate('/app', { replace: true });
      } else {
        await signUp(email, password);
        // Deliberately generic: the same message appears whether or not this
        // address was already registered, so the form cannot be used to
        // discover who has an account.
        setInfo('If that address can receive mail, a message is on its way.');
        setJustRegistered(true);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'An unexpected error occurred.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <motion.div
      initial={prefersReducedMotion ? false : { opacity: 0, x: 8 }}
      animate={{ opacity: 1, x: 0 }}
      transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className="dark font-body antialiased min-h-screen flex items-center justify-center p-6 bg-background text-on-surface selection:bg-primary selection:text-on-primary"
    >
      <div className="w-full max-w-md relative z-10">

        <Link
          to="/"
          className="group/home mb-5 inline-flex items-center gap-2 font-label text-xs text-on-surface-variant transition-colors duration-150 hover:text-on-surface focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary focus-visible:ring-offset-4 focus-visible:ring-offset-background"
        >
          <span
            aria-hidden="true"
            className={`material-symbols-outlined text-[16px] ${
              prefersReducedMotion
                ? ''
                : 'transition-transform duration-150 group-hover/home:-translate-x-1'
            }`}
          >
            arrow_back
          </span>
          <span>Return to overview</span>
        </Link>

        {/* Glassmorphic Card */}
        <div className="bg-surface-container/80 backdrop-blur-2xl border border-surface-variant p-8 md:p-12 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.8)] relative overflow-hidden group">

          {/* Atmospheric glow */}
          <div className="absolute -bottom-24 -left-24 w-64 h-64 bg-primary/5 blur-[100px] pointer-events-none transition-opacity duration-1000 opacity-50 group-hover:opacity-100" />

          {/* Header */}
          <div className="text-center mb-10 relative z-10">
            <h1 className="text-3xl text-on-surface mb-2 uppercase">
              <Logo />
            </h1>
            <p className="font-label text-sm text-on-surface-variant tracking-wider uppercase opacity-80">
              Authenticate to initialize terminal.
            </p>
          </div>

          {/* Mode toggle */}
          <div className="flex p-1 bg-surface-container-lowest border border-surface-variant mb-8 relative z-10">
            <button
              type="button"
              onClick={() => { setMode('login'); setError(null); setInfo(null); setJustRegistered(false); }}
              className={`flex-1 py-3 text-sm font-headline font-medium transition-colors duration-200 ${
                mode === 'login'
                  ? 'text-on-surface bg-surface-bright'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Login
            </button>
            <button
              type="button"
              aria-label="Create Account mode"
              onClick={() => { setMode('register'); setError(null); setInfo(null); setJustRegistered(false); }}
              className={`flex-1 py-3 text-sm font-headline font-medium transition-colors duration-200 ${
                mode === 'register'
                  ? 'text-on-surface bg-surface-bright'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Create Account
            </button>
          </div>

          {/* Feedback messages */}
          {error && (
            <div className="mb-6 px-4 py-3 border border-error bg-error/10 text-error text-xs font-label uppercase tracking-wider relative z-10">
              {error}
            </div>
          )}
          {info && (
            <div className="mb-6 px-4 py-3 border border-primary bg-primary/10 text-primary text-xs font-label uppercase tracking-wider relative z-10">
              {info}
              {justRegistered && mode === 'register' && (
                <button
                  type="button"
                  onClick={handleResendVerification}
                  disabled={loading}
                  className="block mt-2 underline font-label text-xs uppercase tracking-wider text-primary hover:text-on-surface transition-colors cursor-pointer disabled:opacity-50"
                >
                  Resend verification email
                </button>
              )}
            </div>
          )}

          {/* Form */}
          <form className="space-y-6 relative z-10" onSubmit={handleSubmit}>
            {/* Email */}
            <div className="space-y-1">
              <label
                className="block font-label text-xs uppercase tracking-widest text-on-surface-variant mb-2"
                htmlFor="email"
              >
                Email Address
              </label>
              <div className="relative">
                <span className="absolute left-0 top-1/2 -translate-y-1/2 text-on-surface-variant material-symbols-outlined text-[18px]">
                  mail
                </span>
                <input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="OPERATOR@VANTAGE.QUANT"
                  className="w-full bg-[#131313] border-0 border-b border-[#484848] text-[#c6c6c7] focus:ring-0 focus:border-primary px-4 pl-10 py-4 text-sm font-body transition-all duration-200 placeholder:text-[#484848] outline-none"
                />
              </div>
            </div>

            {/* Password */}
            <div className="space-y-1">
              <label
                className="block font-label text-xs uppercase tracking-widest text-on-surface-variant mb-2"
                htmlFor="password"
              >
                Security Credential
              </label>
              <div className="relative">
                <span className="absolute left-0 top-1/2 -translate-y-1/2 text-on-surface-variant material-symbols-outlined text-[18px]">
                  key
                </span>
                <input
                  id="password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full bg-[#131313] border-0 border-b border-[#484848] text-[#c6c6c7] focus:ring-0 focus:border-primary px-4 pl-10 py-4 text-sm font-body transition-all duration-200 placeholder:text-[#484848] outline-none"
                />
              </div>
              {mode === 'register' && (
                <p className="font-label text-[10px] uppercase tracking-wider text-on-surface-variant mt-2 opacity-70">
                  At least 12 characters. Avoid common passwords and your own address.
                </p>
              )}
            </div>

            {/* Retain session / Forgot (login mode only) */}
            {mode === 'login' && (
              <div className="flex items-center justify-between pt-2">
                <div className="flex items-center">
                  <input
                    id="remember-me"
                    name="remember-me"
                    type="checkbox"
                    className="h-4 w-4 rounded-none border border-[#484848] bg-[#000000] text-primary focus:ring-0 focus:ring-offset-0 appearance-none checked:bg-primary"
                  />
                  <label
                    htmlFor="remember-me"
                    className="ml-2 block text-xs font-label uppercase tracking-wider text-on-surface-variant"
                  >
                    Retain Session
                  </label>
                </div>
                <div className="flex flex-col items-end gap-2">
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    className="font-label text-xs uppercase tracking-wider text-on-surface-variant hover:text-primary transition-colors cursor-pointer"
                  >
                    Forgot Credential?
                  </button>
                  <button
                    type="button"
                    onClick={handleResendVerification}
                    className="font-label text-xs uppercase tracking-wider text-on-surface-variant hover:text-primary transition-colors cursor-pointer"
                  >
                    Resend verification email
                  </button>
                </div>
              </div>
            )}

            {/* Submit */}
            <div className="pt-6">
              <button
                type="submit"
                disabled={loading}
                className="w-full flex justify-center py-4 px-4 border border-transparent text-sm font-headline font-bold text-on-primary bg-primary hover:bg-surface-bright hover:text-primary hover:border-outline-variant transition-all duration-150 uppercase tracking-widest relative overflow-hidden group/btn disabled:opacity-50"
              >
                <span className="relative z-10 flex items-center gap-2">
                  {loading
                    ? 'Processing...'
                    : mode === 'login'
                    ? 'Access Terminal'
                    : 'Create Account'}
                  {!loading && (
                    <span
                      aria-hidden="true"
                      className="material-symbols-outlined text-[16px] transition-transform duration-200 group-hover/btn:translate-x-1"
                    >
                      arrow_forward
                    </span>
                  )}
                </span>
              </button>
            </div>
          </form>
        </div>

        {/* Ambient decorative label */}
        <div className="absolute -bottom-6 right-0 font-label text-[10px] text-surface-variant tracking-widest select-none pointer-events-none">
          SYS.AUTH.REQ // 0x0001
        </div>
      </div>
    </motion.div>
  );
}
