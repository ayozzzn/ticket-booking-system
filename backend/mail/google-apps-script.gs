// Kesh: sends ticket emails from your Gmail. Paste this whole file into https://script.google.com
//
// Put your own secret between the quotes on the next line (20+ characters).
// The same value goes to MAIL_SCRIPT_SECRET on the server. Never commit the filled-in line to git.
const SECRET = '';

// Run this once by hand in the editor: Google asks for permission to send email.
function authorize() {
  Logger.log('Emails left today: ' + MailApp.getRemainingDailyQuota());
}

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    if (SECRET.length < 20 || data.secret !== SECRET) return reply({ ok: false, error: 'wrong secret' });
    if (data.action !== 'verify' && data.action !== 'send') return reply({ ok: false, error: 'unknown action' });
    if (MailApp.getRemainingDailyQuota() < 1) return reply({ ok: false, error: 'daily email limit reached' });
    if (data.action === 'send') {
      // exactly one recipient
      if (typeof data.to !== 'string' || !/^[^\s,;<>]+@[^\s,;<>]+$/.test(data.to)) {
        return reply({ ok: false, error: 'bad recipient' });
      }
      MailApp.sendEmail({ to: data.to, subject: data.subject, body: data.text, htmlBody: data.html, name: 'Kesh' });
    }
    return reply({ ok: true });
  } catch (err) {
    return reply({ ok: false, error: String((err && err.message) || err) });
  }
}

function reply(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}
