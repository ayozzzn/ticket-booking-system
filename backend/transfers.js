// Ticket transfer: the database moves the booking, this server emails the new code to the new holder.
// The new code never goes back to the sender.
import { isMailAddress } from './mail/gmail.js';
import { MAIL_LANGS, transferEmail } from './mail/transferEmail.js';

const isText = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const NOT_SENDING = 'We cannot send email right now, so the ticket was not transferred. Please try again later.';

/**
 * deps = { db, clientFor, secret, mailer, siteUrl, limited }
 * Returns { sweepEmails, startBackgroundJobs }.
 */
export function registerTransferRoutes(app, { db, clientFor, secret, mailer, siteUrl, limited }) {
  /** Send one email and remember the result. Never throws. Returns true when Gmail accepted it. */
  async function deliver(mail) {
    let sent = false;
    try {
      await mailer.send(transferEmail(mail, { siteUrl }));
      sent = true;
    } catch (err) {
      console.error('Ticket email will be retried later:', err?.message);
    }
    const { error } = await db.rpc('record_transfer_email', { p_transfer_id: mail.transfer_id, p_sent: sent, p_secret: secret });
    if (error) console.error('Could not record the email result:', error.message);
    return sent;
  }

  async function transfer(res, client, fn, args, body) {
    const { newName, newEmail, lang } = body;
    const email = typeof newEmail === 'string' ? newEmail.trim().toLowerCase() : '';
    if (!isText(newName, 120) || !isMailAddress(email)) return res.status(400).json({ error: 'Invalid transfer input' });
    // A transfer cannot be undone and only the email carries the new code: check Gmail first.
    try {
      await mailer.verify();
    } catch (err) {
      console.error('Email check failed:', err?.message);
      return res.status(503).json({ error: NOT_SENDING });
    }
    const { data, error } = await client.rpc(fn, {
      ...args, p_new_name: newName.trim(), p_new_email: email,
      p_lang: MAIL_LANGS.includes(lang) ? lang : 'ru', p_secret: secret,
    });
    if (error) {
      if (error.code === 'P0001') return res.status(400).json({ error: error.message });
      console.error('Transfer failed:', error.message);
      return res.status(400).json({ error: 'Request failed. Check input or permissions.' });
    }
    const sent = await deliver(data);
    // Only these fields: no new code, no receipt.
    return res.json({ old_code: data.old_code, customer_name: data.to_name, customer_email: data.to_email, email_sent: sent });
  }

  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

  // Guest: booking code + email prove ownership.
  app.post('/api/bookings/transfer', limited, wrap(async (req, res) => {
    const body = req.body ?? {};
    if (!isText(body.code, 60) || !isText(body.email, 254)) return res.status(400).json({ error: 'Invalid transfer input' });
    return transfer(res, db, 'transfer_booking', { p_code: body.code, p_email: body.email }, body);
  }));

  // Signed-in owner.
  app.post('/api/bookings/my/transfer', limited, wrap(async (req, res) => {
    const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
    if (!token) return res.status(401).json({ error: 'Please log in first.' });
    const { data: userData, error } = await db.auth.getUser(token);
    if (error || !userData?.user) return res.status(401).json({ error: 'Invalid session' });
    const body = req.body ?? {};
    if (!isText(body.code, 60)) return res.status(400).json({ error: 'Invalid transfer input' });
    return transfer(res, clientFor(token), 'transfer_my_booking', { p_code: body.code }, body);
  }));

  /** Send the emails that failed before. */
  async function sweepEmails() {
    if (!mailer.configured) return;
    try {
      const { data, error } = await db.rpc('claim_transfer_emails', { p_secret: secret });
      if (error) throw new Error(error.message);
      for (const mail of data ?? []) await deliver(mail);
    } catch (err) {
      console.error('Ticket email job failed:', err?.message);
    }
  }

  function startBackgroundJobs(intervalMs = 60_000) {
    const timer = setInterval(sweepEmails, intervalMs);
    timer.unref?.();
    return timer;
  }

  return { sweepEmails, startBackgroundJobs };
}
