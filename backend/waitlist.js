// Waitlist ("Notify me"): people leave their email on a sold-out ticket type or session.
// When a booking is cancelled or a hold expires, the database marks them, and this server emails them.
import { isMailAddress } from './mail/gmail.js';
import { waitlistEmail } from './mail/waitlistEmail.js';

const LANGS = ['ru', 'kk', 'en'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * deps = { db, secret, mailer, siteUrl, limited }
 * Returns { sweepEmails, startBackgroundJobs }.
 */
export function registerWaitlistRoutes(app, { db, secret, mailer, siteUrl, limited }) {
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

  // Anyone can join (guests too). A logged-in user is remembered by id.
  app.post('/api/waitlist', limited, wrap(async (req, res) => {
    const { tierId, email, lang } = req.body ?? {};
    const address = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (typeof tierId !== 'string' || !UUID.test(tierId)) return res.status(400).json({ error: 'Invalid ticket type' });
    if (!isMailAddress(address)) return res.status(400).json({ error: 'Please enter a valid email.' });
    if (!mailer.configured) return res.status(503).json({ error: 'We cannot send email right now. Please try again later.' });

    let userId = null;
    const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
    if (token) {
      const { data } = await db.auth.getUser(token);
      userId = data?.user?.id ?? null;
    }

    const { data, error } = await db.rpc('join_waitlist', {
      p_tier_id: tierId, p_email: address, p_lang: LANGS.includes(lang) ? lang : 'ru',
      p_user_id: userId, p_secret: secret,
    });
    if (error) {
      if (error.code === 'P0001') return res.status(400).json({ error: error.message });
      console.error('Waitlist join failed:', error.message);
      return res.status(400).json({ error: 'Request failed. Check input or permissions.' });
    }
    return res.json({ joined: true, already_waiting: Boolean(data?.already_waiting) });
  }));

  /** Send one email and remember the result. Never throws. */
  async function deliver(mail) {
    let sent = false;
    try {
      await mailer.send(waitlistEmail(mail, { siteUrl }));
      sent = true;
    } catch (err) {
      console.error('Waitlist email will be retried later:', err?.message);
    }
    const { error } = await db.rpc('record_waitlist_email', { p_waitlist_id: mail.waitlist_id, p_sent: sent, p_secret: secret });
    if (error) console.error('Could not record the waitlist email result:', error.message);
    return sent;
  }

  /** Email everyone whose tickets came back. */
  async function sweepEmails() {
    if (!mailer.configured) return;
    try {
      const { data, error } = await db.rpc('claim_waitlist_emails', { p_secret: secret });
      if (error) throw new Error(error.message);
      for (const mail of data ?? []) await deliver(mail);
    } catch (err) {
      console.error('Waitlist email job failed:', err?.message);
    }
  }

  function startBackgroundJobs(intervalMs = 60_000) {
    const timer = setInterval(sweepEmails, intervalMs);
    timer.unref?.();
    return timer;
  }

  return { sweepEmails, startBackgroundJobs };
}
