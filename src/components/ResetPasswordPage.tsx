import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/hooks/useSession';

import { t, translateError, useI18n } from '@/i18n';
const inputClass =
  'w-full rounded-xl border border-wine-900/25 bg-white px-4 py-3 text-wine-900 placeholder:text-wine-900/40 outline-none transition focus:border-crimson focus:ring-4 focus:ring-crimson/15';

// Same rules as on the sign-up page.
function getPasswordChecks(password: string) {
  return {
    length: password.length >= 8 && password.length <= 12,
    chars: password.length > 0 && /^[A-Za-z0-9]+$/.test(password),
    letter: /[A-Za-z]/.test(password),
    number: /[0-9]/.test(password),
  };
}

/**
 * Step 2 of password reset. The user gets here from the email link
 * (Supabase has already signed them in with a one-time recovery session).
 */
export default function ResetPasswordPage() {
  useI18n(); // re-render when the language changes
  const { session, loading: sessionLoading } = useSession();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const checks = getPasswordChecks(password);
  const passwordValid = checks.length && checks.chars && checks.letter && checks.number;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!passwordValid) {
      setError(
        t('Password is not accepted. It must be 8-12 characters, contain letters and numbers, and use only letters and numbers.'),
      );
      return;
    }
    if (password !== confirm) {
      setError(t('Passwords do not match.'));
      return;
    }

    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password });
    setLoading(false);

    if (error) {
      setError(translateError(error.message));
      return;
    }
    setDone(true);
  }

  if (sessionLoading) {
    return <p className="mx-auto max-w-md px-4 py-14 text-cream-dim">{t('Loading...')}</p>;
  }

  // No session = the page was opened directly, or the link expired / was already used.
  if (!session && !done) {
    return (
      <div className="mx-auto max-w-md px-4 py-14">
        <h1 className="font-display text-5xl font-bold leading-tight text-gold">{t('Reset password')}</h1>
        <div className="mt-8 rounded-3xl bg-cream p-6 text-wine-900 shadow-xl shadow-black/40 sm:p-8">
          <p className="text-red-700">{t('This reset link is invalid or has expired. Request a new one.')}</p>
          <a href="#/forgot-password" className="mt-6 inline-block font-medium text-crimson underline">
            {t('Send a new reset link')}
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md px-4 py-14">
      <h1 className="font-display text-5xl font-bold leading-tight text-gold">{t('Set a new password')}</h1>

      {done ? (
        <div className="mt-8 rounded-3xl bg-cream p-6 text-wine-900 shadow-xl shadow-black/40 sm:p-8">
          <p role="status" className="text-emerald-700">{t('Your password has been changed.')}</p>
          <a href="#/profile" className="mt-6 inline-block font-medium text-crimson underline">
            {t('Go to my profile')}
          </a>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="mt-8 space-y-4 rounded-3xl bg-cream p-6 text-wine-900 shadow-xl shadow-black/40 sm:p-8"
        >
          <div>
            <label htmlFor="reset-password" className="mb-1.5 block text-sm font-medium text-wine-900">
              {t('New password')}
            </label>
            <div className="relative">
              <input
                id="reset-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                required
                className={`${inputClass} pr-16`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute inset-y-0 right-0 px-4 text-sm font-medium text-wine-900/60 hover:text-crimson"
              >
                {showPassword ? t('Hide') : t('Show')}
              </button>
            </div>
            <p className="mt-2 text-xs text-wine-900/60">{t('8 to 12 characters')} · A-Z, 0-9</p>
          </div>

          <div>
            <label htmlFor="reset-confirm" className="mb-1.5 block text-sm font-medium text-wine-900">
              {t('Confirm password')}
            </label>
            <input
              id="reset-confirm"
              type={showPassword ? 'text' : 'password'}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="new-password"
              required
              className={inputClass}
            />
          </div>

          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-full bg-crimson py-3.5 font-semibold text-cream transition hover:bg-crimson-bright disabled:opacity-60"
          >
            {loading ? t('Please wait...') : t('Save new password')}
          </button>
        </form>
      )}
    </div>
  );
}
