/* Which da Cecot inbox a website form lands in.

   inquiries@dacecotfood.com gets (Haruun, 2026-12-01):
     - every catering request: the catering quote form, and the Visit Us
       contact form when the guest picks "Catering" as the inquiry type
     - Visit Us messages typed Private Events, Pasta Classes or Wholesale
     - private event inquiries
     - school pasta class inquiries (the #schools form on the class page)
     - specialty pasta requests (Pasta & Market, 2026-12-21)
     - pasta classes: Sunday La Domenica bookings and the Thursday drop-in
     - Pasta Shop / online orders
     - wholesale inquiries
     - Natale da Cecot registrations (Erika, 2026-11)
   Everything else goes to the store inbox (RESEND_TO, default info@).

   Classes, orders and wholesale are matched by the same detectType() that
   files the submission in the admin, so a form cannot be filed as a class
   but mailed somewhere else.

   api/send.js uses the answer as the notification's `to` AND as the reply-to on
   the guest's confirmation, so a guest replying to their receipt reaches the
   same inbox. test/route.test.js holds the list. */

const { detectType } = require('./submission');

const INQUIRIES = 'inquiries@dacecotfood.com';
const TO_INQUIRIES = ['class', 'order', 'wholesale'];
// The Visit Us form's inquiry types that cover the same topics.
const VISIT_US_TO_INQUIRIES = ['catering', 'private events', 'pasta classes', 'wholesale'];

function inboxFor(data, fallback) {
  const d = data || {};
  const subject = String(d._subject || '').trim();
  if (subject === 'Natale da Cecot registration') return INQUIRIES;
  if (/^Catering\b/i.test(subject)) return INQUIRIES;
  if (/^Private Event\b/i.test(subject)) return INQUIRIES;
  if (/^School Pasta Inquiry\b/i.test(subject)) return INQUIRIES;
  if (/^Specialty Pasta Request\b/i.test(subject)) return INQUIRIES;
  if (VISIT_US_TO_INQUIRIES.indexOf(String(d.inquiry_type || '').trim().toLowerCase()) > -1) return INQUIRIES;
  if (TO_INQUIRIES.indexOf(detectType(subject, d)) > -1) return INQUIRIES;
  return fallback;
}

module.exports = { inboxFor, INQUIRIES };
