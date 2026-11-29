// The server mailer talking to the real Apps Script code, with Google's services faked.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { createScriptMailer } from '../mail/appsScript.js';

const SOURCE = fs.readFileSync(new URL('../mail/google-apps-script.gs', import.meta.url), 'utf8');
const SECRET = 'test-secret-0123456789-abcdef';
const URL_OK = 'https://script.google.com/macros/s/AKfycb_test-ID/exec';

function setup({ scriptSecret = SECRET, quota = 5, secret = SECRET, url = URL_OK } = {}) {
  const sent = [];
  const context = {
    MailApp: { getRemainingDailyQuota: () => quota, sendEmail: (m) => sent.push(m) },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (text) => ({ setMimeType: () => text }),
    },
  };
  vm.createContext(context);
  vm.runInContext(SOURCE.replace("const SECRET = '';", `const SECRET = '${scriptSecret}';`), context);
  const requests = [];
  const fetchImpl = async (target, options) => {
    requests.push({ target, options });
    return new Response(context.doPost({ postData: { contents: options.body } }));
  };
  return { sent, requests, mailer: createScriptMailer({ url, secret, fetchImpl }) };
}

const mail = { to: 'friend@example.com', subject: 'Ваш билет', text: 'Код: ABC', html: '<p>Код: ABC</p>' };

test('mail script: sends one email with the ticket', async () => {
  const { mailer, sent, requests } = setup();
  await mailer.verify();
  assert.equal(sent.length, 0);
  await mailer.send(mail);
  assert.equal(JSON.stringify(sent), JSON.stringify([{ to: mail.to, subject: mail.subject, body: mail.text, htmlBody: mail.html, name: 'Kesh' }]));
  assert.equal(requests[0].target, URL_OK);
});

test('mail script: wrong or empty secret, no quota and bad recipients are refused', async () => {
  for (const [options, message] of [
    [{ scriptSecret: 'another-secret-0123456789' }, /wrong secret/],
    [{ scriptSecret: '' }, /wrong secret/],
    [{ quota: 0 }, /daily email limit/],
  ]) {
    const { mailer, sent } = setup(options);
    await assert.rejects(mailer.verify(), message);
    await assert.rejects(mailer.send(mail), message);
    assert.equal(sent.length, 0);
  }
  const { mailer, sent } = setup();
  await assert.rejects(mailer.send({ ...mail, to: 'a@b.kz,c@d.kz' }), /Invalid recipient/);
  assert.equal(sent.length, 0);
});

test('mail script: bad setup, login page and network errors fail', async () => {
  for (const options of [{ url: 'https://example.com/exec' }, { url: URL_OK.replace('/exec', '/dev') }, { secret: 'short' }]) {
    const { mailer, requests } = setup(options);
    assert.equal(mailer.configured, false);
    await assert.rejects(mailer.verify(), /not set up/);
    assert.equal(requests.length, 0);
  }
  const html = createScriptMailer({ url: URL_OK, secret: SECRET, fetchImpl: async () => new Response('<html>Sign in</html>') });
  await assert.rejects(html.verify(), /Anyone/);
  const down = createScriptMailer({ url: URL_OK, secret: SECRET, fetchImpl: async () => { throw new Error('offline'); } });
  await assert.rejects(down.verify(), /unreachable: offline/);
});
