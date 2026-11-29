import { AlertCircle, Loader2, Search } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import BookingActions from '@/components/BookingActions';
import BookingReceiptCard from '@/components/BookingReceiptCard';
import FormField from '@/components/FormField';
import { fetchBooking } from '@/lib/bookingApi';
import type { BookingReceipt } from '@/types/ticketing';

import { t, useI18n } from '@/i18n';
type LookupStatus = 'idle' | 'loading' | 'found' | 'notFound' | 'error';

export default function BookingLookupPage() {
  useI18n(); // re-render when the language changes
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<LookupStatus>('idle');
  const [receipt, setReceipt] = useState<BookingReceipt | null>(null);
  const [errorMessage, setErrorMessage] = useState('');

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setStatus('loading');
    setReceipt(null);
    try {
      const result = await fetchBooking(code.trim(), email.trim());
      if (result) {
        setReceipt(result);
        setStatus('found');
      } else {
        setStatus('notFound');
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : t('Something went wrong.'));
      setStatus('error');
    }
  }

  return (
    <div className="mx-auto max-w-xl px-4 py-16 sm:px-6 lg:px-8">
      <p className="text-base font-medium text-cream-dim">{t('Bought without an account?')}</p>
      <h1 className="mt-3 font-display text-5xl font-bold leading-tight text-gold">{t('Find my booking')}</h1>
      <p className="mt-4 text-cream-dim">
        {t('Enter the booking code from your confirmation and the email you booked with. You can also finish a payment, transfer or cancel here.')}
      </p>

      <form
        onSubmit={handleSubmit}
        className="mt-10 space-y-5 rounded-3xl bg-cream p-6 text-wine-900 shadow-xl shadow-black/40 sm:p-8"
      >
        <FormField
          id="lookup-code"
          label={t('Booking code')}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="A1B2C3D4E5"
          autoComplete="off"
          required
          className="uppercase"
        />
        <FormField
          id="lookup-email"
          label={t('Email address')}
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t('you@example.com')}
          autoComplete="email"
          required
        />
        <button
          type="submit"
          disabled={status === 'loading'}
          className="flex w-full items-center justify-center gap-2 rounded-full bg-crimson py-3.5 font-semibold text-cream transition hover:bg-crimson-bright disabled:cursor-wait disabled:opacity-70"
        >
          {status === 'loading' ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Search className="h-4 w-4" aria-hidden="true" />
          )}
          {status === 'loading' ? t('Searching...') : t('Find booking')}
        </button>
      </form>

      <div className="mt-8" aria-live="polite">
        {status === 'notFound' && (
          <div className="flex items-start gap-3 rounded-2xl bg-amber-50 p-5 text-amber-900 ring-1 ring-amber-200">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <p className="text-sm">{t('No booking matches that code and email. Check both and try again.')}</p>
          </div>
        )}
        {status === 'error' && (
          <div role="alert" className="flex items-start gap-3 rounded-2xl bg-red-50 p-5 text-red-800 ring-1 ring-red-200">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <p className="text-sm">{errorMessage}</p>
          </div>
        )}
        {status === 'found' && receipt && (
          <div className="animate-fade-up space-y-8 rounded-3xl bg-cream p-6 text-wine-900 shadow-xl shadow-black/40 sm:p-8">
            <BookingReceiptCard receipt={receipt} />
            <BookingActions
              receipt={receipt}
              onUpdated={setReceipt}
              onTransferred={() => {
                // The old code no longer works, so the old ticket must leave the screen.
                setReceipt(null);
                setCode('');
                setStatus('idle');
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
