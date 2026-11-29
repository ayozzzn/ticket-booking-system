import { useState } from 'react';
import { supabase } from '@/lib/supabase';

import { t, translateError, useI18n } from '@/i18n';
const inputClass =
  'w-full rounded-xl border border-wine-900/25 bg-white px-4 py-3 text-wine-900 placeholder:text-wine-900/40 outline-none transition focus:border-crimson focus:ring-4 focus:ring-crimson/15';

/** Step 1 of password reset: the user enters an email, Supabase sends a reset link. */
export default function ForgotPasswordPage() {
  useI18n(); // re-render when the language changes
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);

    // The link in the email returns to the site root; src/lib/supabase.ts then
    // opens #/reset-password. This URL must be in Supabase → Auth → URL Configuration.
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: `${window.location.origin}/`,
    });

    setLoading(false);

    if (error) {
      setError(translateError(error.message));
      return;
    }
    // Same message whether the account exists or not, so nobody can check which emails are registered.
    setSent(true);
  }

  return (
    <div className="mx-auto max-w-md px-4 py-14">
      <h1 className="font-display text-5xl font-bold leading-tight text-gold">{t('Reset password')}</h1>
      <p className="mt-4 text-cream-dim">
        {t('Enter the email you signed up with. We will send you a link to set a new password.')}
      </p>

      {sent ? (
        <div className="mt-8 rounded-3xl bg-cream p-6 text-wine-900 shadow-xl shadow-black/40 sm:p-8">
          <p role="status" className="text-emerald-700">
            {t('If an account with this email exists, we sent a reset link. Check your inbox and the spam folder.')}
          </p>
          <a href="#/login" className="mt-6 inline-block font-medium text-crimson underline">
            {t('Back to log in')}
          </a>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="mt-8 space-y-4 rounded-3xl bg-cream p-6 text-wine-900 shadow-xl shadow-black/40 sm:p-8"
        >
          <div>
            <label htmlFor="forgot-email" className="mb-1.5 block text-sm font-medium text-wine-900">
              {t('Email')}
            </label>
            <input
              id="forgot-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t('you@example.com')}
              autoComplete="email"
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
            {loading ? t('Please wait...') : t('Send reset link')}
          </button>
        </form>
      )}

      <p className="mt-6 text-center text-sm text-cream-dim">
        <a href="#/login" className="font-medium text-gold underline">
          {t('Back to log in')}
        </a>
      </p>
    </div>
  );
}
