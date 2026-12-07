import { AlertTriangle, BellRing, Check, Loader2, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import FormField from '@/components/FormField';
import { useSession } from '@/hooks/useSession';
import { joinWaitlist, type WaitlistResult } from '@/lib/waitlistApi';

import { t, useI18n } from '@/i18n';

interface NotifyMeButtonProps {
  tierId: string;
  /** Event title, shown in the dialog. */
  title: string;
  /** Ticket type or session, e.g. "VIP" or "Kinopark 7 · 19:30 · Hall 3". */
  detail?: string;
  /** 'button' = pill like the Buy button; 'link' = small text under a session chip. */
  variant?: 'button' | 'link';
}

/** "Notify me" for a sold-out ticket type or session: leaves an email on the waitlist. */
export default function NotifyMeButton({ tierId, title, detail, variant = 'button' }: NotifyMeButtonProps) {
  useI18n(); // re-render when the language changes
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={variant === 'link'
          ? 'mt-1.5 flex items-center gap-1 text-xs font-semibold text-crimson underline-offset-2 hover:underline'
          : 'flex items-center gap-2 rounded-full bg-white px-5 py-2 text-sm font-semibold text-crimson ring-2 ring-crimson transition hover:-translate-y-0.5 hover:bg-crimson hover:text-cream'}
      >
        <BellRing className={variant === 'link' ? 'h-3.5 w-3.5' : 'h-4 w-4'} aria-hidden="true" />
        {t('Notify me')}
      </button>
      {open && <NotifyMeDialog tierId={tierId} title={title} detail={detail} onClose={() => setOpen(false)} />}
    </>
  );
}

function NotifyMeDialog({ tierId, title, detail, onClose }: { tierId: string; title: string; detail?: string; onClose: () => void }) {
  useI18n();
  const { session } = useSession();
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<WaitlistResult | null>(null);

  // Logged-in users get their email filled in.
  const accountEmail = session?.user?.email ?? '';
  useEffect(() => {
    if (accountEmail) setEmail((current) => current || accountEmail);
  }, [accountEmail]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, submitting]);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setSubmitting(true);
    try {
      setResult(await joinWaitlist(tierId, email.trim()));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Something went wrong. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div role="presentation" className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-wine-950/80 p-4 backdrop-blur-sm sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="notify-title"
        className="animate-modal-in relative my-8 w-full max-w-md rounded-3xl bg-cream p-5 text-left text-wine-900 shadow-2xl sm:p-6"
      >
        {result ? (
          <div className="space-y-5 text-center">
            <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-600 text-white">
              <Check className="h-8 w-8" aria-hidden="true" />
            </span>
            <div>
              <h2 id="notify-title" className="font-display text-3xl font-bold">
                {result.already_waiting ? t('You are already on the list') : t('You are on the list')}
              </h2>
              <p className="mt-2 break-words text-sm text-wine-900/75">
                {t('We will email {email} once if tickets come back. Buy fast: the first to pay gets them.', { email: email.trim().toLowerCase() })}
              </p>
            </div>
            <button type="button" onClick={onClose} className="w-full rounded-full bg-crimson py-3 font-semibold text-cream transition hover:bg-crimson-bright">
              {t('Done')}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="flex items-start justify-between gap-4">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-crimson/10 text-crimson">
                <BellRing className="h-6 w-6" aria-hidden="true" />
              </span>
              <button type="button" onClick={onClose} disabled={submitting} aria-label={t('Close')} className="rounded-full p-2 text-wine-900/60 transition hover:bg-wine-900/10 hover:text-wine-900 disabled:opacity-40">
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <h2 id="notify-title" className="mt-4 font-display text-3xl font-bold">{t('Tell me when tickets are back')}</h2>
            <p className="mt-2 text-sm text-wine-900/75">
              {t('Sold out now, but tickets often come back when someone cancels or does not pay in time. We will send you one email.')}
            </p>
            <p className="mt-3 text-sm font-semibold">{title}</p>
            {detail && <p className="text-sm text-wine-900/70">{detail}</p>}

            <div className="mt-5">
              <FormField id={`notify-email-${tierId}`} label={t('Email')} type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} autoComplete="email" required />
            </div>

            {error && (
              <div role="alert" className="mt-4 flex items-start gap-3 rounded-xl bg-red-50 p-4 text-sm text-red-800 ring-1 ring-red-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-full bg-crimson py-3 text-sm font-semibold text-cream transition hover:bg-crimson-bright disabled:cursor-not-allowed disabled:bg-wine-900/15 disabled:text-wine-900/50"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {submitting ? t('Please wait...') : t('Notify me')}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
