import { AlertTriangle, Check, Loader2, UserRoundPlus, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import FormField from '@/components/FormField';
import { transferBooking } from '@/lib/bookingApi';
import { transferMyBooking } from '@/lib/myBookingsApi';
import type { BookingReceipt, TransferResult } from '@/types/ticketing';

import { t, useI18n } from '@/i18n';
interface TransferBookingDialogProps {
  receipt: BookingReceipt;
  /** When true the transfer goes through the signed-in account (no email needed). */
  accountMode?: boolean;
  onClose: () => void;
  /** Called when the sender closes the dialog after a successful transfer. */
  onTransferred: (result: TransferResult) => void;
}

export default function TransferBookingDialog({ receipt: liveReceipt, accountMode, onClose, onTransferred }: TransferBookingDialogProps) {
  useI18n(); // re-render when the language changes
  const [receipt] = useState(liveReceipt);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [understood, setUnderstood] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<TransferResult | null>(null);

  // The page behind changes only after the sender has read the result.
  function finish() {
    onClose();
    if (result) onTransferred(result);
  }

  useEffect(() => {
    // After success only the Done button closes the dialog, so the page behind is always updated.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting && !result) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, submitting, result]);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!understood || submitting) return;
    setError('');
    setSubmitting(true);
    try {
      const done = accountMode
        ? await transferMyBooking(receipt.booking_code, name.trim(), email.trim())
        : await transferBooking(receipt.booking_code, receipt.customer_email, name.trim(), email.trim());
      setResult(done);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('We could not transfer your booking.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div role="presentation" className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-wine-950/80 p-4 backdrop-blur-sm sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="transfer-title"
        className="animate-modal-in relative my-8 w-full max-w-md rounded-3xl bg-cream p-5 text-wine-900 shadow-2xl sm:p-6"
      >
        {result ? (
          <div className="space-y-5 text-center">
            <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-600 text-white">
              <Check className="h-8 w-8" aria-hidden="true" />
            </span>
            <div>
              <h2 id="transfer-title" className="font-display text-3xl font-bold">{t('Ticket transferred')}</h2>
              <p className="mt-2 break-words text-sm text-wine-900/75">
                {t('The booking now belongs to {name} ({email}).', { name: result.customer_name, email: result.customer_email })}
              </p>
            </div>
            <p
              className={`rounded-2xl p-4 text-left text-sm ring-1 ${result.email_sent ? 'bg-emerald-50 text-emerald-900 ring-emerald-200' : 'bg-amber-50 text-amber-900 ring-amber-200'}`}
            >
              {result.email_sent
                ? t('We emailed the ticket with the new code to {email}. Ask them to check the spam folder too.', { email: result.customer_email })
                : t('The ticket is transferred, but the email has not been sent yet. We will keep trying automatically.')}
            </p>
            <button type="button" onClick={finish} className="w-full rounded-full bg-crimson py-3 font-semibold text-cream transition hover:bg-crimson-bright">
              {t('Done')}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="flex items-start justify-between gap-4">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-crimson/10 text-crimson">
                <UserRoundPlus className="h-6 w-6" aria-hidden="true" />
              </span>
              <button type="button" onClick={onClose} disabled={submitting} aria-label={t('Close')} className="rounded-full p-2 text-wine-900/60 transition hover:bg-wine-900/10 hover:text-wine-900 disabled:opacity-40">
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <h2 id="transfer-title" className="mt-4 font-display text-3xl font-bold">{t('Transfer this ticket')}</h2>
            <p className="mt-2 text-sm text-wine-900/75">{t('Cannot go? Give this booking to another person.')}</p>
            <p className="mt-1 text-sm font-medium">{receipt.event_title}</p>

            <div className="mt-5 space-y-4">
              <FormField id="transfer-name" label={t('New holder name')} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" required />
              <FormField id="transfer-email" label={t('New holder email')} type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} autoComplete="off" required />
            </div>

            <ul className="mt-5 list-disc space-y-1 rounded-2xl bg-amber-50 py-4 pl-8 pr-4 text-sm text-amber-900 ring-1 ring-amber-200">
              <li>{t('All {n} tickets in this booking move to the new person.', { n: receipt.quantity })}</li>
              <li>{t('The old booking code will stop working.')}</li>
              <li>{t('The new code will be emailed only to the new holder. You will not see it.')}</li>
              <li>{t('After the transfer this booking cannot be cancelled or transferred again, and no refund is possible.')}</li>
            </ul>

            <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-2xl bg-white/60 p-4 text-sm ring-1 ring-wine-900/15">
              <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-red-600" />
              <span>{t('I checked the email and I understand that this cannot be undone.')}</span>
            </label>

            {error && (
              <div role="alert" className="mt-4 flex items-start gap-3 rounded-xl bg-red-50 p-4 text-sm text-red-800 ring-1 ring-red-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={!understood || submitting}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-full bg-crimson py-3 text-sm font-semibold text-cream transition hover:bg-crimson-bright disabled:cursor-not-allowed disabled:bg-wine-900/15 disabled:text-wine-900/50"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {submitting ? t('Please wait...') : t('Yes, transfer the ticket')}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
