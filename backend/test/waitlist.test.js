// Waitlist ("Notify me"). The email part runs everywhere.
// The route part needs a real database: PG_TEST_CONN and PG_TEST_SECRET (see payments.test.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { waitlistEmail } from '../mail/waitlistEmail.js';
import { registerWaitlistRoutes } from '../waitlist.js';
import { fakeApp, pgDb, psql } from './helpers.js';

const MAIL = {
  waitlist_id: '00000000-0000-4000-8000-000000000001', lang: 'ru', to_email: 'fan@example.com',
  event_id: '20000000-0000-4000-8000-000000000001', event_title: 'Концерт <b>Dimash</b>',
  event_starts_at: '2026-12-20T14:00:00Z', event_venue: 'Halyk Arena', event_address: null, event_city: 'Almaty',
  tier_name: 'VIP', hall: null, format: null, is_session: false, tickets_left: 2,
};

test('waitlist email: three languages, link to the event, HTML is escaped', () => {
  const ru = waitlistEmail(MAIL, { siteUrl: 'https://kesh.test/' });
  assert.equal(ru.to, 'fan@example.com');
  assert.equal(ru.subject, 'Билеты снова в продаже: Концерт <b>Dimash</b>');
  assert.match(ru.text, /Осталось билетов: 2/);
  assert.match(ru.text, /https:\/\/kesh\.test\/#\/events\/20000000-0000-4000-8000-000000000001/);
  assert.match(ru.html, /Концерт &#60;b&#62;Dimash&#60;\/b&#62;/);
  assert.doesNotMatch(ru.html, /<b>Dimash/);
  assert.match(waitlistEmail({ ...MAIL, lang: 'kk' }).subject, /^Билеттер қайта сатылымда/);
  assert.match(waitlistEmail({ ...MAIL, lang: 'en' }).subject, /^Tickets are back/);
  const session = waitlistEmail({ ...MAIL, lang: 'en', is_session: true, hall: 'Hall 3', format: 'IMAX' });
  assert.match(session.text, /Session: Hall 3 · IMAX/);
});

const skip = process.env.PG_TEST_CONN && process.env.PG_TEST_SECRET ? false : 'set PG_TEST_CONN and PG_TEST_SECRET to run database tests';

test('waitlist: join a sold-out ticket type, get one email when a hold expires', { skip }, async () => {
  const secret = process.env.PG_TEST_SECRET;
  const db = pgDb();
  const sent = [];
  let state = 'ok';
  const mailer = {
    configured: true,
    send: async (m) => { if (state !== 'ok') throw new Error('send failed'); sent.push(m); },
  };
  const app = fakeApp();
  const pass = (_q, _s, next) => next();
  const { sweepEmails } = registerWaitlistRoutes(app, { db, secret, mailer, siteUrl: 'https://kesh.test/', limited: pass });

  const tier = psql(`select t.id from ticket_tiers t where t.seating <> 'reserved'
    and not exists (select 1 from tier_fares f where f.tier_id = t.id)
    and tier_starts_at(t.id) > now() + interval '3 days' and t.capacity - t.sold >= 1 limit 1`);
  const capacity = psql(`select capacity from ticket_tiers where id = '${tier}'`);
  const stamp = Date.now();
  const fan = `fan.${stamp}@example.com`;
  psql(`update ticket_tiers set capacity = sold + 1 where id = '${tier}'`);
  let bookingId;
  try {
    // tickets on sale: joining is refused
    let r = await app.invoke('POST', '/api/waitlist', { tierId: tier, email: fan, lang: 'en' });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'Tickets are available now. You can buy them right away.');

    const { data: b } = await db.rpc('create_booking', { p_tier_id: tier, p_quantity: 1, p_customer_name: 'Last Buyer', p_customer_email: `buyer.${stamp}@example.com` });
    bookingId = psql(`select id from bookings where booking_code = '${b.booking_code}'`);

    // bad input
    r = await app.invoke('POST', '/api/waitlist', { tierId: 'not-a-uuid', email: fan });
    assert.equal(r.status, 400);
    r = await app.invoke('POST', '/api/waitlist', { tierId: tier, email: 'bad<address>@x.kz' });
    assert.deepEqual([r.status, r.body.error], [400, 'Please enter a valid email.']);

    // sold out: join, join again
    r = await app.invoke('POST', '/api/waitlist', { tierId: tier, email: ` ${fan.toUpperCase()} `, lang: 'en' });
    assert.deepEqual([r.status, r.body], [200, { joined: true, already_waiting: false }]);
    r = await app.invoke('POST', '/api/waitlist', { tierId: tier, email: fan, lang: 'en' });
    assert.deepEqual(r.body, { joined: true, already_waiting: true });

    // still sold out: nothing is sent
    await sweepEmails();
    assert.equal(sent.filter((m) => m.to === fan).length, 0);

    // the hold expires; the first send fails, the retry works, and only once
    psql(`update bookings set hold_expires_at = now() - interval '1 minute' where id = '${bookingId}'`);
    state = 'down';
    await sweepEmails();
    assert.equal(psql(`select email_attempts from waitlist where email = '${fan}'`), '1');
    state = 'ok';
    psql(`update waitlist set email_next_try_at = now() where email = '${fan}'`);
    await sweepEmails();
    await sweepEmails();
    const mine = sent.filter((m) => m.to === fan);
    assert.equal(mine.length, 1);
    assert.match(mine[0].subject, /^Tickets are back: /);
    assert.match(mine[0].text, new RegExp(`https://kesh\\.test/#/events/`));
    assert.notEqual(psql(`select email_sent_at from waitlist where email = '${fan}'`), '');

    // no email service: joining is refused before touching the database
    const off = fakeApp();
    registerWaitlistRoutes(off, { db, secret, mailer: { configured: false }, siteUrl: '', limited: pass });
    r = await off.invoke('POST', '/api/waitlist', { tierId: tier, email: fan });
    assert.equal(r.status, 503);
  } finally {
    psql(`delete from waitlist where email = '${fan}'`);
    if (bookingId) psql(`delete from bookings where id = '${bookingId}'`);
    psql(`update ticket_tiers set capacity = ${capacity} where id = '${tier}'`);
  }
});
