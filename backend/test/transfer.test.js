// Ticket transfer and Gmail sending. The SMTP part uses a fake server and runs everywhere.
// The route part needs a real database: PG_TEST_CONN and PG_TEST_SECRET (see payments.test.js).
import assert from 'node:assert/strict';
import net from 'node:net';
import { test } from 'node:test';
import { createGmailMailer } from '../mail/gmail.js';
import { registerTransferRoutes } from '../transfers.js';
import { fakeApp, pgDb, psql } from './helpers.js';

/** A tiny SMTP server. `replies` can override the answer to a command. */
async function fakeSmtp(replies = {}) {
  const seen = { commands: [], messages: [] };
  const server = net.createServer((socket) => {
    let buffer = '';
    let data = false;
    socket.on('error', () => {});
    socket.write('220 fake ready\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk;
      if (data) {
        const end = buffer.indexOf('\r\n.\r\n');
        if (end < 0) return;
        seen.messages.push(buffer.slice(0, end));
        buffer = buffer.slice(end + 5);
        data = false;
        socket.write('250 stored\r\n');
      }
      let i;
      while (!data && (i = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, i);
        buffer = buffer.slice(i + 2);
        seen.commands.push(line);
        const verb = line.split(' ')[0];
        const normal = { EHLO: '250-fake\r\n250 AUTH PLAIN', AUTH: '235 ok', MAIL: '250 ok', RCPT: '250 ok', DATA: '354 go', QUIT: '221 bye' };
        socket.write(`${replies[verb] ?? normal[verb] ?? '500 unknown'}\r\n`);
        if (verb === 'DATA') data = true;
      }
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const mailer = createGmailMailer({
    user: 'kesh@example.com', password: 'abcd efgh ijkl mnop', timeoutMs: 2000,
    connect: () => net.connect(server.address().port, '127.0.0.1'),
  });
  return { mailer, seen, close: () => server.close() };
}

const decode = (message) => message.split(/\r\n--kesh-[0-9a-f]+(?:--)?/).slice(1, 3)
  .map((part) => Buffer.from(part.split('\r\n\r\n')[1].replace(/\s/g, ''), 'base64').toString('utf8'));

test('gmail: logs in with the app password and sends a UTF-8 message', async () => {
  const smtp = await fakeSmtp();
  await smtp.mailer.send({ to: 'friend@example.com', subject: 'Ваш билет: Концерт «Времена года» в Алматы', text: '.точка\nКод: ABC', html: '<p>Код: ABC</p>' });
  const auth = smtp.seen.commands.find((c) => c.startsWith('AUTH PLAIN '));
  assert.equal(Buffer.from(auth.slice(11), 'base64').toString(), '\0kesh@example.com\0abcdefghijklmnop');
  assert.ok(smtp.seen.commands.includes('RCPT TO:<friend@example.com>'));
  const [message] = smtp.seen.messages;
  const subject = /^Subject: (.*(?:\r\n .*)*)/m.exec(message)[1];
  const words = [...subject.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)];
  assert.equal(words.map((w) => Buffer.from(w[1], 'base64').toString()).join(''), 'Ваш билет: Концерт «Времена года» в Алматы');
  assert.ok(message.split('\r\n').every((line) => line.length <= 100));
  assert.deepEqual(decode(message), ['.точка\nКод: ABC', '<p>Код: ABC</p>']);
  smtp.close();
});

test('gmail: wrong password, refused recipient, injection and missing setup fail', async () => {
  const bad = await fakeSmtp({ AUTH: '535 5.7.8 Username and Password not accepted' });
  await assert.rejects(bad.mailer.verify(), /login failed: 535/);
  bad.close();
  const refused = await fakeSmtp({ RCPT: '550 no such user' });
  await assert.rejects(refused.mailer.send({ to: 'a@b.kz', subject: 's', text: 't', html: 'h' }), /recipient failed/);
  await assert.rejects(refused.mailer.send({ to: 'a@b.kz>\r\nRCPT TO:<x@y.kz', subject: 's', text: 't', html: 'h' }), /Invalid recipient/);
  refused.close();
  const off = createGmailMailer({});
  assert.equal(off.configured, false);
  await assert.rejects(off.verify(), /not set up/);
});

const skip = process.env.PG_TEST_CONN && process.env.PG_TEST_SECRET ? false : 'set PG_TEST_CONN and PG_TEST_SECRET to run database tests';

test('transfer: only the new holder gets the code; Gmail problems are safe', { skip }, async () => {
  const secret = process.env.PG_TEST_SECRET;
  const db = pgDb();
  const smtp = await fakeSmtp();
  let state = 'ok';
  const mailer = {
    configured: true,
    verify: async () => { if (state === 'down') throw new Error('down'); },
    send: async (m) => { if (state !== 'ok') throw new Error('send failed'); await smtp.mailer.send(m); },
  };
  const app = fakeApp();
  const { sweepEmails } = registerTransferRoutes(app, { db, clientFor: () => db, secret, mailer, siteUrl: 'https://kesh.test/', limited: (_q, _s, next) => next() });

  const tier = psql(`select t.id from ticket_tiers t where t.seating <> 'reserved' and t.price_cents > 0
    and not exists (select 1 from tier_fares f where f.tier_id = t.id)
    and tier_starts_at(t.id) > now() + interval '3 days' and t.capacity - t.sold >= 5 limit 1`);
  const stamp = Date.now();
  const paid = async (email) => {
    const { data: b } = await db.rpc('create_booking', { p_tier_id: tier, p_quantity: 1, p_customer_name: 'Sender', p_customer_email: email });
    const { data: p } = await db.rpc('create_payment', { p_code: b.booking_code, p_email: email, p_method: 'card', p_secret: secret });
    await db.rpc('confirm_payment', { p_payment_id: p.id, p_provider_ref: 'test', p_amount_kzt: p.amount_kzt, p_secret: secret });
    return b.booking_code;
  };
  const body = (code, email, to) => ({ code, email, newName: 'Даяна <b>', newEmail: to, lang: 'ru' });
  const row = (code) => JSON.parse(psql(`select to_jsonb(x) from booking_transfers x where old_code = '${code}'`) || 'null');

  // Gmail unreachable: nothing changes
  const from1 = `s1.${stamp}@example.com`;
  const code1 = await paid(from1);
  state = 'down';
  let r = await app.invoke('POST', '/api/bookings/transfer', body(code1, from1, `r1.${stamp}@example.com`));
  assert.equal(r.status, 503);
  assert.equal(row(code1), null);

  // success: the response has no new code, the email has it
  state = 'ok';
  r = await app.invoke('POST', '/api/bookings/transfer', body(code1, from1, `R1.${stamp}@Example.com`));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const t1 = row(code1);
  assert.deepEqual(r.body, { old_code: code1, customer_name: 'Даяна <b>', customer_email: `r1.${stamp}@example.com`, email_sent: true });
  assert.ok(!JSON.stringify(r.body).includes(t1.new_code));
  const [text, html] = decode(smtp.seen.messages.at(-1));
  assert.ok(text.includes(t1.new_code) && html.includes(t1.new_code) && text.includes('https://kesh.test/#/bookings'));
  assert.ok(html.includes('Даяна &#60;b&#62;'), 'name must be escaped');
  assert.ok(t1.email_sent_at);

  // send fails after the transfer: the retry job delivers it later, exactly once
  const from2 = `s2.${stamp}@example.com`;
  const code2 = await paid(from2);
  state = 'flaky';
  r = await app.invoke('POST', '/api/bookings/transfer', body(code2, from2, `r2.${stamp}@example.com`));
  assert.equal(r.status, 200);
  assert.equal(r.body.email_sent, false);
  assert.equal(row(code2).email_attempts, 1);
  state = 'ok';
  const before = smtp.seen.messages.length;
  psql(`update booking_transfers set email_next_try_at = now() where old_code = '${code2}'`);
  await sweepEmails();
  await sweepEmails();
  assert.equal(smtp.seen.messages.length, before + 1);
  assert.ok(decode(smtp.seen.messages.at(-1))[0].includes(row(code2).new_code));

  // bad input and database refusals
  r = await app.invoke('POST', '/api/bookings/transfer', body(code1, from1, 'bad<address>@x.kz'));
  assert.equal(r.status, 400);
  r = await app.invoke('POST', '/api/bookings/transfer', body(code1, from1, `r9.${stamp}@example.com`));
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'No booking matches that code and email.');
  r = await app.invoke('POST', '/api/bookings/my/transfer', { code: code1 });
  assert.equal(r.status, 401);
  smtp.close();
});
