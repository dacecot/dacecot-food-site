/* Thursday pasta drop-in ("Pasta With Erika") — which dates a guest can book.

   Until 2026-12-01 the drop-in offered "the next 6 Thursdays", worked out at
   build time, with no way to cancel one and no server check. Haruun,
   2026-12-01: runs Dec 3, 10 and 17; off Dec 24, Dec 31, January and February;
   and "don't have it auto generate — wait for Erika to provide new dates".

   So nothing is generated. The drop-in runs on exactly the dates in
   `dropInDates` (site manager, Pasta Classes tab, one per line, any format
   R.parseDate reads). Past dates drop off by themselves; an empty list means
   the page shows "new dates coming soon" and has no form. The page pills
   (.claude/build-experiences.js) and the submit check (api/send.js) both read
   fromContent(), so the form and the server cannot disagree. "Today" is
   Edmonton's, and today itself stays bookable.
   test/dropin.test.js holds it. */

const R = require('../orders/reservations');
const S = require('./schedule');

// Listed dates from `from` (default Edmonton today) on, oldest first, no repeats.
function upcoming(opts) {
  const o = opts || {};
  const from = o.from || R.todayISO();
  const seen = {};
  const out = [];
  (Array.isArray(o.dates) ? o.dates : []).forEach((raw) => {
    const iso = R.parseDate(raw);
    if (!iso || iso < from || seen[iso]) return;
    seen[iso] = true;
    out.push({ iso, label: S.longLabel(iso), short: S.shortLabel(iso) });
  });
  return out.sort((a, b) => (a.iso < b.iso ? -1 : 1));
}

function fromContent(content, o) {
  return upcoming(Object.assign({ dates: content.list('dropInDates') }, o || {}));
}

// Is this a drop-in date a guest may book now? Compared on the ISO date.
function isBookable(dateStr, list) {
  const iso = R.parseDate(dateStr);
  return !!iso && (list || []).some((d) => d.iso === iso);
}

module.exports = { upcoming, fromContent, isBookable };
