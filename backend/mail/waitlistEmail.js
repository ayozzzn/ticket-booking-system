// The email for people on the waitlist: tickets for a sold-out event or session are back.

const TEXT = {
  ru: {
    locale: 'ru-RU', subject: 'Билеты снова в продаже: {event}', hello: 'Здравствуйте!',
    intro: 'Вы просили сообщить, когда появятся билеты. Они снова в продаже: кто-то отменил бронь или не успел оплатить.', hall: 'Зал',
    left: 'Осталось билетов: {n}. Кто первый оплатит, тот и получит.',
    event: 'Событие', date: 'Дата', venue: 'Место', type: 'Тип билета', session: 'Сеанс',
    button: 'Купить билеты', why: 'Мы пишем один раз: вы больше не в листе ожидания по этому событию.',
  },
  kk: {
    locale: 'kk-KZ', subject: 'Билеттер қайта сатылымда: {event}', hello: 'Сәлеметсіз бе!',
    intro: 'Билеттер пайда болғанда хабарлауды сұрадыңыз. Олар қайта сатылымда: біреу броньды жойды немесе уақытында төлемеді.', hall: 'Зал',
    left: 'Қалған билеттер: {n}. Кім бірінші төлесе, сол алады.',
    event: 'Іс-шара', date: 'Күні', venue: 'Өтетін орны', type: 'Билет түрі', session: 'Сеанс',
    button: 'Билет сатып алу', why: 'Біз бір рет жазамыз: сіз енді бұл іс-шараның күту тізімінде жоқсыз.',
  },
  en: {
    locale: 'en-GB', subject: 'Tickets are back: {event}', hello: 'Hello,',
    intro: 'You asked us to tell you when tickets come back. They are on sale again: someone cancelled or did not pay in time.', hall: 'Hall',
    left: 'Tickets left: {n}. First to pay gets them.',
    event: 'Event', date: 'Date', venue: 'Venue', type: 'Ticket type', session: 'Session',
    button: 'Buy tickets', why: 'We write only once: you are no longer on the waitlist for this event.',
  },
};

const escapeHtml = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m);

/** "3" or "Hall 3" -> "Зал 3" in the email language. */
const hallLabel = (hall, word) => (hall ? String(hall).replace(/^(hall\s*)?(\d+)$/i, `${word} $2`) : '');

/** mail = one item from claim_waitlist_emails. */
export function waitlistEmail(mail, { siteUrl, timeZone = 'Asia/Almaty' } = {}) {
  const w = TEXT[mail.lang] ?? TEXT.ru;
  const date = new Intl.DateTimeFormat(w.locale, { dateStyle: 'long', timeStyle: 'short', timeZone })
    .format(new Date(mail.event_starts_at));
  const rows = [
    [w.event, mail.event_title],
    [w.date, date],
    [w.venue, [mail.event_venue, mail.event_address, mail.event_city].filter(Boolean).join(', ')],
    mail.is_session
      ? [w.session, [hallLabel(mail.hall, w.hall), mail.format].filter(Boolean).join(' · ') || date]
      : [w.type, mail.tier_name],
  ];
  const link = siteUrl ? `${siteUrl.replace(/\/+$/, '')}/#/events/${encodeURIComponent(mail.event_id)}` : '';
  const left = fill(w.left, { n: mail.tickets_left });

  const text = [
    w.hello, '', w.intro, left, '',
    ...rows.map(([k, v]) => `${k}: ${v}`), '',
    ...(link ? [`${w.button}: ${link}`, ''] : []),
    w.why, '', 'Kesh',
  ].join('\n');

  const html = `<!doctype html><html><body style="margin:0;background:#f4e8df;font-family:Arial,sans-serif;color:#2b0709">
<div style="max-width:480px;margin:0 auto;padding:24px">
<p style="font-size:24px;font-weight:bold;color:#9b1c2c">Kesh</p>
<p>${escapeHtml(w.hello)}</p><p>${escapeHtml(w.intro)}</p>
<p style="font-weight:bold">${escapeHtml(left)}</p>
<table style="width:100%;border-collapse:collapse;margin-top:8px;font-size:14px;background:#ffffff;border-radius:12px">${rows.map(([k, v]) => `
<tr><td style="padding:8px 12px;color:#6b4a4d;vertical-align:top">${escapeHtml(k)}</td><td style="padding:8px 12px;font-weight:bold">${escapeHtml(v)}</td></tr>`).join('')}
</table>
${link ? `<p style="text-align:center;margin:24px 0"><a href="${escapeHtml(link)}" style="display:inline-block;background:#9b1c2c;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 24px;border-radius:999px">${escapeHtml(w.button)}</a></p>` : ''}
<p style="font-size:12px;color:#6b4a4d">${escapeHtml(w.why)}</p>
</div></body></html>`;

  return { to: mail.to_email, subject: fill(w.subject, { event: mail.event_title }), text, html };
}
