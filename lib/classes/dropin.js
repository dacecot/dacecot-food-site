/* Thursday pasta drop-in ("Pasta With Erika") — which Thursdays a guest can book.

   Until 2026-12-01 the drop-in offered "the next 6 Thursdays" worked out at
   build time, with no way to skip one and no server check, so a Thursday the
   kitchen was closed (Christmas Eve) stayed bookable. Haruun, 2026-12-01: the
   drop-in runs December 3 and 10 and is off December 24, December 31
   and January 7.

   Skipped Thursdays live in `dropInBlackoutDates` (site manager, Pasta Classes
   tab, one date per line, any format R.parseDate reads). The page pills
   (.claude/build-experiences.js) and the submit check (api/send.js) both read
   fromContent(), so the form and the server cannot disagree. Unlike Sundays,
   the first Thursday of the month is NOT skipped. Date maths in UTC; "today"
   is Edmonton's, and today itself stays bookable.
   test/dropin.test.js holds it. */

const R = require('../orders/reservations');
const S = require('./schedule');

const THURSDAY = 4;
const DEFAULT_COUNT = 6;

function upcoming(opts) {
  const o = opts || {};
  const from = o.from || R.todayISO();
  const count = Number.isFinite(Number(o.count)) && Number(o.count) > 0 ? Math.floor(Number(o.count)) : DEFAULT_COUNT;
  const blocked = {};
  (Array.isArray(o.blackout) ? o.blackout : []).forEach((b) => {
    const iso = R.parseDate(b);
    if (iso) blocked[iso] = true;
  });
  const out = [];
  const dt = S.utcOf(from);
  while (dt.getUTCDay() !== THURSDAY) dt.setUTCDate(dt.getUTCDate() + 1);
  for (let i = 0; out.length < count && i < 260; i++) {
    const iso = S.isoOf(dt);
    if (!blocked[iso]) out.push({ iso, label: S.longLabel(iso), short: S.shortLabel(iso) });
    dt.setUTCDate(dt.getUTCDate() + 7);
  }
  return out;
}

function fromContent(content, o) {
  return upcoming(Object.assign({ blackout: content.list('dropInBlackoutDates') }, o || {}));
}

// Is this a drop-in Thursday a guest may book now? Compared on the ISO date.
function isBookable(dateStr, list) {
  const iso = R.parseDate(dateStr);
  return !!iso && (list || []).some((d) => d.iso === iso);
}

module.exports = { upcoming, fromContent, isBookable, DEFAULT_COUNT };
