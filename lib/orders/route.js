/* Which da Cecot inbox a website form lands in.

   Everything goes to the store inbox (RESEND_TO, default info@) EXCEPT:
     - Natale da Cecot registrations          (Erika, 2026-11)
     - every catering request (Haruun, 2026-12-01): the catering quote form on
       catering.html, and the Visit Us contact form when the guest picks
       "Catering" as the inquiry type.
   Those go to inquiries@dacecotfood.com.

   api/send.js uses the answer as the notification's `to` AND as the reply-to on
   the guest's confirmation, so a guest replying to their receipt reaches the
   same inbox. test/route.test.js holds the list. */

const INQUIRIES = 'inquiries@dacecotfood.com';

function inboxFor(data, fallback) {
  const d = data || {};
  const subject = String(d._subject || '').trim();
  if (subject === 'Natale da Cecot registration') return INQUIRIES;
  if (/^Catering\b/i.test(subject)) return INQUIRIES;
  if (String(d.inquiry_type || '').trim().toLowerCase() === 'catering') return INQUIRIES;
  return fallback;
}

module.exports = { inboxFor, INQUIRIES };
