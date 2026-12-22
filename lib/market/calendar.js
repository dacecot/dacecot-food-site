/* ============================================================
   da Cecot — which day an order can be for. One list, made here, for every
   shop; the browser shows it and the server checks against the same list.

   Market (Erika, 2026-12-21): pre-orders close SUNDAY NIGHT and are made the
   FOLLOWING week: pickup that week Thursday to Sunday, delivery that week on
   Wednesday. Anything always available can be picked up on any market pasta
   day, or go out on any Wednesday.

   All dates are Edmonton days 'YYYY-MM-DD'.
   ============================================================ */
const R = require('../orders/reservations');
const hours = require('../cms/hours');
const catalog = require('./catalog');

const TZ = 'America/Edmonton';
const PASTA_DAYS = [4, 5, 6, 0];
const AHEAD = 21;     // how far the "always available" list looks
const STEP = 30;

function dow(iso) { return new Date(iso + 'T00:00:00Z').getUTCDay(); }
function add(iso, n) { return R.addDaysISO(iso, n); }
function now(over) {
  if (over && over.today) return { iso: over.today, minutes: over.minutes == null ? 0 : over.minutes };
  const p = {};
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).forEach((x) => { p[x.type] = x.value; });
  return { iso: R.todayISO(), minutes: Number(p.hour) * 60 + Number(p.minute) };
}
function fmt(m) {
  const h = Math.floor(m / 60), mm = m % 60;
  return ((h % 12) || 12) + ':' + String(mm).padStart(2, '0') + ' ' + (h < 12 ? 'AM' : 'PM');
}
function label(iso) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(iso + 'T12:00:00Z'));
}

/* The week being ordered now. `id` is its Monday; `cutoff` its Sunday (the
   last day to order); the kitchen makes it the week starting `makes`. */
function week(today) {
  const id = add(today, -((dow(today) + 6) % 7));
  const makes = add(id, 7);
  return { id, cutoff: add(id, 6), makes, delivery: add(makes, 2), pickup: [add(makes, 3), add(makes, 4), add(makes, 5), add(makes, 6)] };
}

function closed(content, iso) {
  return hours.isClosedOn(content, iso) || (content.bool('firstSundayClosed') && dow(iso) === 0 && Number(iso.slice(8)) <= 7);
}
function times(windows, after) {
  const out = [];
  windows.forEach((w) => { for (let t = w[0]; t <= w[1]; t += STEP) if (t > after) out.push(fmt(t)); });
  return out;
}
function marketWindows(content, iso) { return hours.windows(content, 'market')[dow(iso)] || []; }
function deliveryWindows(content) { return hours.parseDay(content.get('deliveryWednesday')) || []; }

/* [{ iso, label, times }] a market order can be for. */
function marketDays(content, items, fulfillment, over) {
  const n = now(over);
  const del = fulfillment === 'delivery';
  const toOrder = (items || []).some((l) => catalog.preorder(l.item));
  const w = week(n.iso);
  let days = [];
  if (toOrder) days = del ? [w.delivery] : w.pickup;
  // A delivery needs the day before to pack it, so never today.
  else for (let i = del ? 1 : 0; i <= AHEAD; i++) { const d = add(n.iso, i); if (del ? dow(d) === 3 : PASTA_DAYS.includes(dow(d))) days.push(d); }
  return days.filter((d) => !closed(content, d))
    .map((d) => ({ iso: d, label: label(d), times: times(del ? deliveryWindows(content) : marketWindows(content, d), d === n.iso ? n.minutes : -1) }))
    .filter((d) => d.times.length);
}

/* Pasta at Home boxes (Erika's mockup, 2026-12-08): order by Sunday, Tuesday
   delivery or free pickup, in the market's Tuesday hours. */
function homeDays(content, items, fulfillment, over) {
  const w = week(now(over).iso);
  const d = add(w.makes, 1);
  if (closed(content, d)) return [];
  const t = times(marketWindows(content, d), -1);
  return t.length ? [{ iso: d, label: label(d), times: t }] : [];
}

/* Lunch (Erika's mockup, 2026-12-08): same-day delivery in the restaurant's
   first sitting. The next lunch still open, today when there is one. */
function lunchDays(content, items, fulfillment, over) {
  const n = now(over);
  for (let i = 0; i <= 14; i++) {
    const d = add(n.iso, i);
    const wins = hours.windows(content, 'restaurant')[dow(d)] || [];
    if (!wins.length || closed(content, d) || wins[0][0] >= 14 * 60) continue;
    const t = times([wins[0]], i ? -1 : n.minutes);
    if (t.length) return [{ iso: d, label: label(d), times: t }];
  }
  return [];
}

module.exports = { week, marketDays, homeDays, lunchDays, label, now, add, dow };
