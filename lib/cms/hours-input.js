/* Reads opening hours the way a person types them, and stores them the one way
   the rest of the site reads them: "HH:MM-HH:MM, HH:MM-HH:MM" (24-hour) or
   "closed".

   Erika, 2026-12-01: she could not change her hours in the site manager. The
   field took ONLY "12:00-16:00" — "12pm-4pm", "11:30 AM - 3 PM", "12–4" and
   "12:00 - 4:00" were all refused, and the refusal sat in a toast for three
   seconds. Every format below is one a restaurant owner writes.

   Accepted:
     12pm-4pm · 11:30 AM - 3 PM · 4:30-8pm · noon-4pm · 12:00-16:00
     12-4 · 12:00 - 4:00 · 12.00-16.00 · 12–4 · 12 to 4
     ranges joined by "," ";" "&" or "and" (at most 3)
     closed / close / "" (blank = closed, as before)

   Bare times with no am/pm: an hour from 1 to 6 is afternoon (nobody opens or
   closes a restaurant at 4 in the morning, and a 24-hour typist writes 16:00),
   and a closing time that would land before its opening time moves to the
   afternoon/evening ("11-3" = 11:00-15:00, "12-9" = 12:00-21:00). One am/pm
   on the closing time carries to the opening time when that is what makes the
   range work ("4:30-8pm" = 16:30-20:00, "11:30-3pm" stays 11:30-15:00).

   Still refused, with a sentence that says how to type it: anything it cannot
   read, more than 3 ranges, and a range that closes after midnight (the pickup
   and reservation time lists stop at midnight). The admin shows the saved value
   back in the field, so a guess she did not mean is visible at once.
   test/hours-input.test.js holds all of it. */

const MAX_RANGES = 3;
const HOW = 'Type hours like "12pm-4pm, 5pm-9pm" (or "12:00-16:00, 17:00-21:00"), or "closed"';

class HoursError extends Error {}

// One clock time -> { min, mer } where mer is 'am' | 'pm' | null (not said).
function readTime(raw) {
  const t = raw.replace(/\s+/g, ' ').trim();
  if (t === 'noon' || t === 'midday') return { min: 12 * 60, mer: 'fixed' };
  if (t === 'midnight') return { min: 24 * 60, mer: 'fixed' };
  const m = /^(\d{1,2})(?:[:.h](\d{2}))?\s*(a\.?m\.?|p\.?m\.?|a|p)?$/.exec(t);
  if (!m) return null;
  let h = Number(m[1]);
  const mm = m[2] == null ? 0 : Number(m[2]);
  if (mm > 59) return null;
  const mer = m[3] ? (m[3][0] === 'a' ? 'am' : 'pm') : null;
  if (mer) {
    if (h < 1 || h > 12) return null;
    if (mer === 'pm' && h < 12) h += 12;
    if (mer === 'am' && h === 12) h = 0;
  } else if (h > 23) {
    return null;
  }
  return { min: h * 60 + mm, mer };
}

const two = (n) => String(n).padStart(2, '0');
const hhmm = (min) => two(Math.floor(min / 60)) + ':' + two(min % 60);

function readRange(raw) {
  const sides = raw.split('-').map((s) => s.trim());
  if (sides.length !== 2 || !sides[0] || !sides[1]) throw new HoursError('could not read "' + raw + '"');
  const open = readTime(sides[0]);
  const close = readTime(sides[1]);
  if (!open || !close) throw new HoursError('could not read "' + raw + '"');

  let a = open.min;
  let b = close.min;
  // Bare hours 1-6 are afternoon.
  if (!open.mer && a >= 60 && a < 7 * 60) a += 12 * 60;
  if (!close.mer && b >= 60 && b < 7 * 60) b += 12 * 60;
  // "4:30-8pm": the closing pm carries to the opening time when it fits.
  if (!open.mer && close.mer === 'pm' && a < 12 * 60 && a + 12 * 60 < b) a += 12 * 60;
  // "12-9", "12:00 - 8:00": a bare closing time before the opening one is evening.
  if (!close.mer && b <= a && b < 12 * 60) b += 12 * 60;

  if (b > 24 * 60 || (b <= a && close.mer === 'am')) throw new HoursError('"' + raw + '" closes after midnight — the latest closing time is midnight');
  if (b <= a) throw new HoursError('"' + raw + '" closes before it opens');
  if (b === 24 * 60) return { a, b, text: hhmm(a) + '-23:59' };
  return { a, b, text: hhmm(a) + '-' + hhmm(b) };
}

// Returns the stored form, or throws HoursError with a sentence for the admin.
function parseHours(value) {
  const s = String(value == null ? '' : value)
    .toLowerCase()
    .replace(/[‐-―−]/g, '-') // hyphen, en/em dash, minus
    .replace(/\s+to\s+/g, '-')
    .replace(/\s+(?:and|&)\s+|[;&]/g, ',')
    .trim();
  if (!s || /^closed?$/.test(s)) return 'closed';
  const parts = s.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length > MAX_RANGES) throw new HoursError('can have at most ' + MAX_RANGES + ' time ranges');
  const ranges = parts.map(readRange).sort((x, y) => x.a - y.a);
  for (let i = 1; i < ranges.length; i++) {
    if (ranges[i].a < ranges[i - 1].b) throw new HoursError('has two time ranges that overlap');
  }
  return ranges.map((r) => r.text).join(', ');
}

module.exports = { parseHours, HoursError, HOW };
