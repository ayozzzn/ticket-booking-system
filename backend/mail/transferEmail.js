// The email with the ticket that the new holder gets after a transfer.

const TEXT = {
  ru: {
    locale: 'ru-RU', subject: 'Ваш билет: {event}', hello: 'Здравствуйте, {name}!',
    intro: '{from} переоформил(а) на вас билет.', event: 'Событие', date: 'Дата', venue: 'Место', hall: 'Зал',
    type: 'Тип билета', count: 'Количество', seats: 'Места', code: 'Код брони',
    keep: 'Никому не показывайте код: по нему и вашему email открывается бронь.',
    open: 'Открыть билет на сайте: введите код и email, на который пришло это письмо.',
  },
  kk: {
    locale: 'kk-KZ', subject: 'Сіздің билетіңіз: {event}', hello: 'Сәлеметсіз бе, {name}!',
    intro: '{from} билетті сіздің атыңызға қайта рәсімдеді.', event: 'Іс-шара', date: 'Күні', venue: 'Өтетін орны', hall: 'Зал',
    type: 'Билет түрі', count: 'Саны', seats: 'Орындар', code: 'Бронь коды',
    keep: 'Кодты ешкімге көрсетпеңіз: код пен email арқылы бронь ашылады.',
    open: 'Билетті сайттан ашу: кодты және осы хат келген email-ды енгізіңіз.',
  },
  en: {
    locale: 'en-GB', subject: 'Your ticket: {event}', hello: 'Hello {name},',
    intro: '{from} transferred a ticket to you.', event: 'Event', date: 'Date', venue: 'Venue', hall: 'Hall',
    type: 'Ticket type', count: 'Quantity', seats: 'Seats', code: 'Booking code',
    keep: 'Do not share the code: together with your email it opens the booking.',
    open: 'Open the ticket on the site: enter the code and the email this message was sent to.',
  },
};
export const MAIL_LANGS = Object.keys(TEXT);

const escapeHtml = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m);

/** mail = { lang, to_name, from_name, booking_code, receipt } as returned by the database. */
export function transferEmail(mail, { siteUrl, timeZone = 'Asia/Almaty' } = {}) {
  const w = TEXT[mail.lang] ?? TEXT.ru;
  const r = mail.receipt;
  const date = new Intl.DateTimeFormat(w.locale, { dateStyle: 'long', timeStyle: 'short', timeZone })
    .format(new Date(r.event_starts_at));
  const rows = [
    [w.event, r.event_title],
    [w.date, date],
    [w.venue, [r.event_venue, r.cinema_address, r.event_city].filter(Boolean).join(', ')],
    ...(r.hall || r.format ? [[w.hall, [r.hall, r.format].filter(Boolean).join(' · ')]] : [[w.type, r.tier_name]]),
    [w.count, r.fares?.length ? r.fares.map((f) => `${f.quantity} × ${f.name}`).join(', ') : r.quantity],
    ...(r.seat_labels?.length ? [[w.seats, r.seat_labels.join(', ')]] : []),
  ];
  const link = siteUrl ? `${siteUrl.replace(/\/+$/, '')}/#/bookings` : '';
  const hello = fill(w.hello, { name: mail.to_name });
  const intro = fill(w.intro, { from: mail.from_name });

  const text = [
    hello, '', intro, '',
    `${w.code}: ${mail.booking_code}`, '',
    ...rows.map(([k, v]) => `${k}: ${v}`), '',
    w.open, ...(link ? [link] : []), '', w.keep, '', 'Kesh',
  ].join('\n');

  const html = `<!doctype html><html><body style="margin:0;background:#f4e8df;font-family:Arial,sans-serif;color:#2b0709">
<div style="max-width:480px;margin:0 auto;padding:24px">
<p style="font-size:24px;font-weight:bold;color:#9b1c2c">Kesh</p>
<p>${escapeHtml(hello)}</p><p>${escapeHtml(intro)}</p>
<div style="border:2px dashed #9b1c2c;border-radius:12px;padding:16px;text-align:center;background:#ffffff">
<div style="font-size:13px;color:#9b1c2c">${escapeHtml(w.code)}</div>
<div style="font-family:monospace;font-size:28px;font-weight:bold;letter-spacing:4px">${escapeHtml(mail.booking_code)}</div>
</div>
<table style="width:100%;border-collapse:collapse;margin-top:16px;font-size:14px">${rows.map(([k, v]) => `
<tr><td style="padding:6px 12px 6px 0;color:#6b4a4d;vertical-align:top">${escapeHtml(k)}</td><td style="padding:6px 0;font-weight:bold">${escapeHtml(v)}</td></tr>`).join('')}
</table>
<p style="font-size:14px">${escapeHtml(w.open)}${link ? `<br><a href="${escapeHtml(link)}" style="color:#9b1c2c">${escapeHtml(link)}</a>` : ''}</p>
<p style="font-size:12px;color:#6b4a4d">${escapeHtml(w.keep)}</p>
</div></body></html>`;

  return { to: mail.to_email, subject: fill(w.subject, { event: r.event_title }), text, html };
}
