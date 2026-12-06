import { FileDown } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import QrCode from '@/components/payment/QrCode';
import { formatEventDate, formatEventTime, formatKzt, formatPrice } from '@/lib/format';
import { describeFares, sessionLabel } from '@/lib/sessions';
import type { BookingReceipt } from '@/types/ticketing';

import { t, useI18n } from '@/i18n';

/**
 * "Download PDF": prints only the ticket, and the customer picks "Save as PDF" in the print window.
 * The ticket is hidden on screen; the print rules are in index.css (.print-ticket).
 */
export default function TicketPdfButton({ receipt }: { receipt: BookingReceipt }) {
  useI18n(); // re-render when the language changes
  const [requests, setRequests] = useState(0); // how many times the button was pressed

  useEffect(() => {
    if (requests === 0) return;
    const pageTitle = document.title;
    const restore = () => {
      document.title = pageTitle;
    };
    // Runs after the ticket is on the page. The browser suggests the page title as the file name.
    const timer = window.setTimeout(() => {
      document.title = `Kesh-${receipt.booking_code}`;
      window.addEventListener('afterprint', restore, { once: true });
      window.print();
    }, 100);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('afterprint', restore);
      restore();
    };
  }, [requests, receipt.booking_code]);

  return (
    <div className="text-center">
      <button
        type="button"
        onClick={() => setRequests((n) => n + 1)}
        className="flex w-full items-center justify-center gap-2 rounded-full border border-crimson/40 bg-white py-3 text-sm font-semibold text-crimson transition hover:bg-crimson hover:text-cream focus:outline-none focus-visible:ring-4 focus-visible:ring-crimson/30"
      >
        <FileDown className="h-4 w-4" aria-hidden="true" />
        {t('Download PDF')}
      </button>
      <p className="mt-2 text-xs text-wine-900/60">{t('In the window that opens, choose “Save as PDF”.')}</p>
      {requests > 0 && createPortal(<PrintableTicket receipt={receipt} />, document.body)}
    </div>
  );
}

/** The page that goes into the PDF. No email on it: code + email together open the booking. */
function PrintableTicket({ receipt }: { receipt: BookingReceipt }) {
  const seats = receipt.seat_labels ?? [];
  const rows: { label: string; value: string }[] = [
    {
      label: t('Date'),
      value: `${formatEventDate(receipt.event_starts_at)}, ${formatEventTime(receipt.event_starts_at)}`,
    },
    {
      label: t('Venue'),
      value: [receipt.event_venue, receipt.cinema_address, receipt.event_city].filter(Boolean).join(', '),
    },
    receipt.hall || receipt.format
      ? { label: t('Session'), value: sessionLabel(receipt) }
      : { label: t('Ticket type'), value: t(receipt.tier_name) },
    { label: t('Tickets'), value: describeFares(receipt) ?? String(receipt.quantity) },
    ...(seats.length > 0 ? [{ label: t('Seats'), value: seats.join(', ') }] : []),
    { label: t('Total'), value: receipt.total_kzt ? formatKzt(receipt.total_kzt) : formatPrice(receipt.total_cents) },
    { label: t('Name'), value: receipt.customer_name },
  ];

  return (
    <div className="print-ticket">
      <div className="mx-auto max-w-xl overflow-hidden rounded-2xl border-2 border-crimson bg-white text-wine-900">
        <div className="bg-crimson px-6 py-5 text-cream">
          <p className="text-xs uppercase tracking-[0.25em]">{t('Kesh · admit {quantity}', { quantity: receipt.quantity })}</p>
          <h1 className="mt-2 break-words text-3xl font-extrabold leading-tight">{receipt.event_title}</h1>
        </div>

        <dl className="px-6 py-3">
          {rows.map((row) => (
            <div key={row.label} className="flex items-start justify-between gap-6 border-b border-wine-900/10 py-2.5 text-sm last:border-b-0">
              <dt className="shrink-0 text-wine-900/60">{row.label}</dt>
              <dd className="break-words text-right font-semibold">{row.value}</dd>
            </div>
          ))}
        </dl>

        <div className="border-t-2 border-dashed border-crimson/50 px-6 py-6 text-center">
          <div className="mx-auto w-44">
            <QrCode text={`KESH:${receipt.booking_code}`} size={176} label={t('Entry QR code')} />
          </div>
          <p className="mt-3 text-xs uppercase tracking-[0.2em] text-wine-900/60">{t('Booking code')}</p>
          <p className="mt-1 font-mono text-2xl font-bold tracking-[0.25em]">{receipt.booking_code}</p>
          <p className="mt-3 text-sm">{t('Show at the entrance')}</p>
          <p className="mt-1 text-xs text-wine-900/60">{t('Do not share this ticket: the booking code is your entry pass.')}</p>
        </div>
      </div>
    </div>
  );
}
