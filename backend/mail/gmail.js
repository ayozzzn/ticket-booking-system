// Sends email through Gmail (smtp.gmail.com:465, TLS) with an "app password". No extra packages.
//
// .env:  GMAIL_USER=yourname@gmail.com
//        GMAIL_APP_PASSWORD=16 letters from Google Account > Security > App passwords
//        (needs 2-Step Verification; the normal account password does not work)
// Note: some hosts block outgoing SMTP ports on free plans, for example Render free web services.
// There, use appsScript.js instead.

import crypto from 'node:crypto';
import tls from 'node:tls';

// Stricter than the booking form on purpose: nothing that could break an SMTP command or a header.
const ADDRESS = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
export const isMailAddress = (v) => typeof v === 'string' && v.length <= 254 && ADDRESS.test(v);

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const wrap76 = (s) => s.replace(/.{76}/g, '$&\r\n');

/** RFC 2047 header text. Split by characters so a letter is never cut in half. */
function encodeHeader(text) {
  const chars = [...String(text).replace(/[\r\n]+/g, ' ')];
  const words = [];
  for (let i = 0; i < chars.length; i += 11) words.push(`=?UTF-8?B?${b64(chars.slice(i, i + 11).join(''))}?=`);
  return words.join('\r\n ');
}

export function buildMessage({ from, fromName, to, subject, text, html }) {
  const boundary = `kesh-${crypto.randomBytes(12).toString('hex')}`;
  const part = (type, body) => [
    `--${boundary}`,
    `Content-Type: ${type}; charset=UTF-8`,
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(b64(body)),
  ].join('\r\n');
  return [
    `From: ${encodeHeader(fromName)} <${from}>`,
    `To: <${to}>`,
    `Subject: ${encodeHeader(subject)}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${crypto.randomUUID()}@${from.split('@')[1]}>`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    part('text/plain', text),
    part('text/html', html),
    `--${boundary}--`,
  ].join('\r\n');
}

/**
 * One SMTP conversation: connect, log in, run `work`, quit.
 * Every body line is base64 or a header, so no line can start with "." (no dot-stuffing needed).
 */
function session({ connect, user, password, timeoutMs }, work) {
  return new Promise((resolve, reject) => {
    const socket = connect();
    let buffer = '';
    let waiting = null; // { resolve, reject } of the reply we expect
    const replies = [];
    let settled = false;

    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (err) reject(err);
      else resolve(value);
    };
    const abort = (message) => {
      const err = new Error(message);
      waiting?.reject(err);
      finish(err);
    };
    // One limit for the whole conversation, so a slow server cannot keep a web request open.
    const timer = setTimeout(() => abort('SMTP timeout'), timeoutMs);

    socket.setEncoding('utf8');
    socket.on('error', (e) => abort(`SMTP connection failed: ${e.message}`));
    socket.on('close', () => abort('SMTP connection closed'));
    socket.on('data', (chunk) => {
      buffer += chunk;
      let m;
      // A reply ends with a line "250 text"; lines "250-text" continue it.
      while ((m = /^(?:\d{3}-[^\n]*\n)*(\d{3})(?: [^\n]*)?\n/.exec(buffer))) {
        const reply = { code: Number(m[1]), text: m[0].trim() };
        buffer = buffer.slice(m[0].length);
        if (waiting) {
          const w = waiting;
          waiting = null;
          w.resolve(reply);
        } else replies.push(reply);
      }
    });

    const read = () => new Promise((res, rej) => {
      if (replies.length) res(replies.shift());
      else waiting = { resolve: res, reject: rej };
    });
    const expect = async (codes, label) => {
      const reply = await read();
      if (!codes.includes(reply.code)) throw new Error(`SMTP ${label} failed: ${reply.text}`);
    };
    const command = (line, codes, label) => {
      socket.write(`${line}\r\n`);
      return expect(codes, label);
    };

    (async () => {
      await expect([220], 'greeting');
      await command('EHLO kesh-backend', [250], 'EHLO');
      await command(`AUTH PLAIN ${b64(`\0${user}\0${password}`)}`, [235], 'login');
      const value = await work(command);
      socket.write('QUIT\r\n');
      finish(null, value);
    })().catch((err) => finish(err));
  });
}

export function createGmailMailer({ user, password, fromName = 'Kesh', connect, timeoutMs = 15_000 } = {}) {
  const address = String(user ?? '').trim();
  const secret = String(password ?? '').replace(/\s+/g, ''); // Google shows the app password in groups of 4
  const configured = isMailAddress(address) && secret.length > 0;
  const options = {
    user: address,
    password: secret,
    timeoutMs,
    connect: connect ?? (() => tls.connect({ host: 'smtp.gmail.com', port: 465, servername: 'smtp.gmail.com' })),
  };
  const requireSetup = () => {
    if (!configured) throw new Error('Email is not set up (GMAIL_USER / GMAIL_APP_PASSWORD).');
  };

  return {
    configured,
    /** Can we connect and log in right now? Throws when not. */
    async verify() {
      requireSetup();
      await session(options, async () => {});
    },
    async send({ to, subject, text, html }) {
      requireSetup();
      if (!isMailAddress(to)) throw new Error('Invalid recipient address.');
      const message = buildMessage({ from: address, fromName, to, subject, text, html });
      await session(options, async (command) => {
        await command(`MAIL FROM:<${address}>`, [250], 'sender');
        await command(`RCPT TO:<${to}>`, [250, 251], 'recipient');
        await command('DATA', [354], 'data');
        await command(`${message}\r\n.`, [250], 'message');
      });
    },
  };
}
