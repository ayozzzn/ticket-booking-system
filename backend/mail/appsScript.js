// Sends email over HTTPS through a small Google Apps Script web app that runs in your Gmail account.
// For hosts that block SMTP, for example Render free web services.
// The script itself is in google-apps-script.gs next to this file.
//
// .env:  MAIL_SCRIPT_URL=https://script.google.com/macros/s/.../exec
//        MAIL_SCRIPT_SECRET=the same secret as inside the script (20+ characters)

import { isMailAddress } from './gmail.js';

// Personal accounts: /macros/s/ID/exec. Workspace accounts add the domain: /a/macros/domain/s/ID/exec
const SCRIPT_URL = /^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/;

export function createScriptMailer({ url, secret, fetchImpl = fetch, timeoutMs = 20_000 } = {}) {
  const address = String(url ?? '').trim();
  const key = String(secret ?? '').trim();
  const configured = SCRIPT_URL.test(address) && key.length >= 20;

  async function call(body) {
    if (!configured) {
      throw new Error('Email is not set up: MAIL_SCRIPT_URL must end with /exec and MAIL_SCRIPT_SECRET needs 20+ characters.');
    }
    let response;
    try {
      // Apps Script answers a POST with a redirect to the result; fetch follows it.
      response = await fetchImpl(address, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret: key, ...body }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new Error(`Mail script is unreachable: ${err.message}`);
    }
    const result = await response.json().catch(() => null);
    if (!result) {
      throw new Error(`Mail script gave no JSON (HTTP ${response.status}). Check that the web app access is "Anyone".`);
    }
    if (result.ok !== true) throw new Error(`Mail script refused: ${result.error}`);
  }

  return {
    configured,
    /** Is the script reachable, is the secret right, is there quota left? Throws when not. */
    async verify() {
      await call({ action: 'verify' });
    },
    async send({ to, subject, text, html }) {
      if (!isMailAddress(to)) throw new Error('Invalid recipient address.');
      await call({ action: 'send', to, subject, text, html });
    },
  };
}
