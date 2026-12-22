// Vercel Serverless Function — receives website form submissions and emails
// them via Resend (https://resend.com).
//
//   1. STORE notification  → always sent to da Cecot's own inbox (info@…).
//   2. CUSTOMER confirmation → sent back to the person who placed a pasta-shop
//      order, so they get a written "we've got your order" receipt. Best-effort:
//      if it fails the order is still recorded (the store email is what counts).
//
// Required env var (Vercel → Project → Settings → Environment Variables):
//   RESEND_API_KEY   your Resend API key (starts with "re_")
// Optional:
//   RESEND_FROM      e.g. "da Cecot <orders@dacecotfood.com>" — REQUIRED for the
//                    customer confirmation to actually deliver. Resend's test
//                    sender (onboarding@resend.dev) can only email the account
//                    owner, so customer confirmations need the dacecotfood.com
//                    domain verified in Resend and RESEND_FROM set to it.
//   RESEND_TO        where store notifications land. Defaults to info@dacecotfood.com

const TO = process.env.RESEND_TO || 'info@dacecotfood.com';
const FROM = process.env.RESEND_FROM || 'da Cecot Website <onboarding@resend.dev>';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
// Field labels that shouldn't read like database columns in a customer's inbox.
const FIELD_LABELS = {
  class_date: 'Class date',
  class_date_2: '2nd choice (backup)',
  drop_in_date: 'Drop-in date'
};
const humanize = (k) => FIELD_LABELS[k] ||
  k.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\b\w/g, (c) => c.toUpperCase());

// Fire a single email through Resend. Returns { ok, status, detail }.
async function sendEmail(key, { to, subject, html, text, replyTo }) {
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: FROM, to: [to], reply_to: replyTo, subject, html, text })
    });
    if (!r.ok) {
      const detail = await r.text();
      console.error('Resend error', r.status, detail);
      return { ok: false, status: r.status, detail };
    }
    return { ok: true };
  } catch (err) {
    console.error('Resend exception', err);
    return { ok: false, status: 0, detail: String(err && err.message || err) };
  }
}

// Build and dispatch the admin notification (bell + push) for a captured
// submission. Deep-links (`link`) match the admin's own view names.
async function notifyNewSubmission(rec) {
  if (!rec) return;
  const dispatch = require('../lib/notify/dispatch');
  const d = rec.details || {};
  const name = rec.name || 'A guest';
  const join = (parts) => parts.filter(Boolean).join(' · ');
  let kind = 'inquiry', title = 'New inquiry', body = name, link = 'orders';
  if (rec.type === 'reservation') {
    const pending = d.approval_status === 'pending';
    kind = pending ? 'reservation_request' : 'reservation';
    title = pending ? 'Table request — needs your approval' : 'New reservation';
    body = join([name, d.party_size, join([d.reservation_date, d.reservation_time])]);
    link = pending ? 'reservations:requests' : 'reservations';
  } else if (rec.type === 'class') {
    kind = 'class'; title = 'New class booking';
    body = join([name, d.guests, d.class_date]); link = 'classes';
  } else if (rec.type === 'order') {
    kind = 'order'; title = 'New pasta-shop order';
    body = join([name, d.item, d.quantity ? '× ' + d.quantity : '', d.fulfillment === 'delivery' ? 'Delivery ' + (d.delivery_day || '') : d.pickup_day]); link = 'orders';
  } else if (rec.type === 'wholesale') {
    kind = 'wholesale'; title = 'New wholesale enquiry'; body = name; link = 'orders';
  }
  await dispatch.notify({ kind: kind, title: title, body: body, link: link });
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  /* A guest cancelling their own table from the confirmation email. Routed
     through this handler because the Hobby plan caps serverless functions and
     this is the guest-facing one. Handled before the email check: the booking
     is cancelled whether or not mail can go out. */
  let pre = req.body;
  if (typeof pre === 'string') { try { pre = JSON.parse(pre); } catch (e) { pre = null; } }
  /* Site analytics beacon (lib/analytics.js). Always answers 204 — a page view
     must never surface an error to a guest. A loose per-IP cap stops one
     script from flooding the table. */
  if (pre && pre.action === 'track') {
    try {
      const rl = require('../lib/cms/ratelimit');
      const lim = await rl.hit('track:' + rl.clientIp(req), { limit: 240, windowSec: 600 });
      if (lim.ok) await require('../lib/analytics').track(pre, req);
    } catch (e) { console.error('track failed', e && e.message); }
    res.statusCode = 204;
    return res.end ? res.end() : res.status(204).json({});
  }

  if (pre && (pre.action === 'cancel_lookup' || pre.action === 'cancel_confirm')) {
    try {
      const out = await require('../lib/orders/guest-cancel').handle(pre);
      return res.status(out.status).json(out.body);
    } catch (e) {
      console.error('guest cancel failed', e && e.stack || e);
      return res.status(500).json({ ok: false, error: 'Something went wrong on our side. Please call us at (825) 888-4218 to cancel.' });
    }
  }

  /* Delivery fee for an address (Pasta & Market order form). Asks Uber for a
     quote: free, books nothing. Lives in this handler for the same reason as
     the cancel link. Capped per visitor, because each call is a call to Uber. */
  if (pre && pre.action === 'delivery_quote') {
    try {
      const rl = require('../lib/cms/ratelimit');
      const lim = await rl.hit('dquote:' + rl.clientIp(req), { limit: 12, windowSec: 600 });
      if (!lim.ok) return res.status(429).json({ success: false, error: 'Too many tries. Please wait a few minutes, or call us at (825) 888-4218.' });
      const out = await require('../lib/delivery/delivery').quoteFor(pre);
      if (!out.ok) return res.status(out.status).json({ success: false, error: out.error });
      return res.status(200).json({ success: true, fee_cents: out.fee_cents, fee: out.fee, minutes: out.minutes, postal: out.postal });
    } catch (e) {
      console.error('delivery quote failed', e && e.stack || e);
      return res.status(502).json({ success: false, error: 'We could not get a delivery price just now. Please try again in a minute, or choose pickup.' });
    }
  }

  /* The weekly market (lib/market/, 2026-12-21).
       market_stock  what is left of each pre-order pasta (the bars). Public.
       cart_days     the days and times an order can be for. Public.
       cart_review   the public cart's order, checked, with the total. Places nothing.
       cart_checkout the real checkout: stock, order, Square. Public only when
                     the site manager's cart switch is on; a preview page pays
                     with Square's sandbox and needs a session.
       lunch_stock / lunch_set  the Lunch Delivery preview. Session only. */
  if (pre && ['market_stock', 'cart_days', 'cart_review', 'cart_checkout', 'lunch_stock', 'lunch_set'].indexOf(pre.action) > -1) {
    const checkout = require('../lib/market/checkout');
    const preview = pre.preview === true || /^lunch_/.test(pre.action);
    if (preview && !require('../lib/cms/auth').getSession(req)) {
      return res.status(401).json({ success: false, error: 'Sign in to the site manager to use the preview.' });
    }
    try {
      const rl = require('../lib/cms/ratelimit');
      const pay = pre.action === 'cart_checkout' || pre.action === 'cart_review';
      const lim = await rl.hit((pay ? 'pay:' : 'market:') + rl.clientIp(req), pay ? { limit: 20, windowSec: 600 } : { limit: 240, windowSec: 600 });
      if (!lim.ok) return res.status(429).json({ success: false, error: 'Too many tries. Please wait a few minutes, or call us at (825) 888-4218.' });
      res.setHeader('Cache-Control', 'no-store');
      if (pre.action === 'market_stock') return res.status(200).json(Object.assign({ success: true }, await checkout.stockNow(preview ? 'preview' : 'live')));
      if (pre.action === 'lunch_set') {
        const day = (await checkout.lunchNow()).day;
        if (!day) return res.status(409).json({ success: false, error: 'There is no lunch in the next two weeks.' });
        await require('../lib/market/shops').setPortions(day, pre.portions || {});
      }
      if (/^lunch_/.test(pre.action)) return res.status(200).json(Object.assign({ success: true }, await checkout.lunchNow()));
      const out = pre.action === 'cart_days' ? require('../lib/delivery/cart').daysFor(pre)
        : pre.action === 'cart_review' ? await checkout.reviewLive(pre)
          : await checkout.place(pre, preview ? 'preview' : 'live');
      if (!out.ok) return res.status(out.status).json({ success: false, error: out.error });
      delete out.ok; delete out.status;
      return res.status(200).json(Object.assign({ success: true }, out));
    } catch (e) {
      console.error('market action failed', pre.action, e && e.stack || e);
      return res.status(502).json({ success: false, error: 'Something went wrong on our side, and nothing was charged. Please try again in a minute, or call us at (825) 888-4218.' });
    }
  }

  /* The cart preview (lib/delivery/cart.js; Haruun, 2026-12-07). A DRY RUN for
     a signed-in site manager only: it checks the order and answers with the
     lines, Uber's fee and the totals. Returned here, before anything below
     can store a record, send an email or open a checkout. */
  if (pre && pre.action === 'cart_preview') {
    if (!require('../lib/cms/auth').getSession(req)) {
      return res.status(401).json({ success: false, error: 'Sign in to the site manager to use the preview.' });
    }
    try {
      const rl = require('../lib/cms/ratelimit');
      const lim = await rl.hit('cartprev:' + rl.clientIp(req), { limit: 40, windowSec: 600 });
      if (!lim.ok) return res.status(429).json({ success: false, error: 'Too many tries. Please wait a few minutes.' });
      const out = await require('../lib/delivery/cart').review(pre);
      if (!out.ok) return res.status(out.status).json({ success: false, error: out.error });
      delete out.ok; delete out.status;
      return res.status(200).json(Object.assign({ success: true }, out));
    } catch (e) {
      console.error('cart preview failed', e && e.stack || e);
      return res.status(502).json({ success: false, error: 'The preview could not check that order just now. Please try again in a minute.' });
    }
  }

  /* Guest accounts and the pasta subscription (lib/account/guest.js; Haruun,
     2026-12-07). PREVIEW ONLY: a site manager session is needed before any of
     it answers, so no guest can reach it. Nothing here charges a card. */
  if (pre && require('../lib/account/guest').handles(pre.action)) {
    if (!require('../lib/cms/auth').getSession(req)) {
      return res.status(401).json({ success: false, error: 'Sign in to the site manager to use the preview.' });
    }
    try {
      const rl = require('../lib/cms/ratelimit');
      const mail = pre.action === 'account_link';
      const lim = await rl.hit((mail ? 'acctlink:' : 'acct:') + rl.clientIp(req), mail ? { limit: 5, windowSec: 600 } : { limit: 120, windowSec: 600 });
      if (!lim.ok) return res.status(429).json({ success: false, error: 'Too many tries. Please wait a few minutes.' });
      return await require('../lib/account/guest').handle(req, res, pre);
    } catch (e) {
      console.error('guest account failed', e && e.stack || e);
      return res.status(502).json({ success: false, error: 'Your account could not be reached just now. Please try again in a minute.' });
    }
  }

  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.error('RESEND_API_KEY is not set');
    return res.status(500).json({ success: false, error: 'Email is not configured yet.' });
  }

  let data = req.body;
  if (typeof data === 'string') { try { data = JSON.parse(data); } catch (e) { data = {}; } }
  if (!data || typeof data !== 'object') data = {};

  // Honeypot — silently accept so bots think they succeeded and don't retry.
  if (data._honey) return res.status(200).json({ success: true });

  // One-off closures (CMS "Days we are closed"). The doors are shut, so neither
  // a table nor a pasta-shop pickup can happen that day. Re-checked here because
  // the pages embed the closure list at BUILD time — a tab left open overnight,
  // or a hand-made POST, still carries the old list.
  try {
    const content = require('../lib/cms/content');
    const hours = require('../lib/cms/hours');
    const R = require('../lib/orders/reservations');
    const when = data.reservation_date || data.pickup_day || data.delivery_day;
    if (when && hours.isClosedOn(content, when)) {
      const phone = String(content.get('phone') || '').trim();
      // Same reason the banner gives, so the page and the refusal cannot tell
      // a guest two different stories about the same day.
      const why = hours.closureReason(content, when);
      return res.status(409).json({
        success: false,
        error: 'We’re closed on ' + hours.closureLabel(R.parseDate(when)) + (why ? ' for ' + why : '') + ' — please choose another day' +
          (phone ? ', or call us at ' + phone + ' and we’ll help you find a time.' : '.')
      });
    }
  } catch (e) { console.error('closure check failed (allowing through)', e && e.message); }

  // Days with no online reservations (CMS). Open for business, so ONLY a table
  // booking is turned away — a pickup on the same day goes through. Re-checked
  // here for the same reason as a closure: the page embeds the list at build.
  if (data.reservation_date) {
    try {
      const content = require('../lib/cms/content');
      const hours = require('../lib/cms/hours');
      const R = require('../lib/orders/reservations');
      if (hours.isNoReservationOn(content, data.reservation_date)) {
        const phone = String(content.get('phone') || '').trim();
        const why = hours.noReservationReason(content, data.reservation_date);
        return res.status(409).json({
          success: false,
          error: 'We’re not taking online reservations on ' + hours.closureLabel(R.parseDate(data.reservation_date)) +
            (why ? ' (' + why + ')' : '') + ' — please choose another day' +
            (phone ? ', or call us at ' + phone + '.' : '.')
        });
      }
    } catch (e) { console.error('no-reservation-day check failed (allowing through)', e && e.message); }
  }

  // Table reservations require name, phone and email — enforce server-side too
  // (the form marks them required, but the API must not trust the client).
  if (/table reservation/i.test(String(data._subject || '')) || data.reservation_date) {
    const missing = ['name', 'phone', 'email', 'allergies'].filter((k) => !String(data[k] == null ? '' : data[k]).trim());
    if (missing.length) return res.status(400).json({ success: false, error: 'Please fill in your ' + missing.map((k) => k === 'allergies' ? 'allergies/dietary restrictions (type "None" if none)' : k).join(', ') + '.' });

    // Capacity guard: the dining room can only hold what the floor plan holds.
    // Sum the party sizes of active reservations within a 2-hour window of the
    // requested time; refuse when adding this party would exceed total seats.
    // Fails open if the floor plan is empty or the check errors (never blocks
    // real guests because of an infra hiccup — Erika confirms every booking).
    try {
      const tablesLib = require('../lib/orders/tables');
      const ordersStore = require('../lib/orders/store');
      const content = require('../lib/cms/content');
      const capacity = require('../lib/orders/capacity');
      const R = require('../lib/orders/reservations');
      const tbls = await tablesLib.list();
      const total = capacity.totalSeats(tbls, content);
      if (total > 0) {
        await ordersStore.init();
        const reqDate = R.parseDate(data.reservation_date);
        const reqTime = R.parseTime(data.reservation_time);
        const party = parseInt(String(data.party_size || '').replace(/[^\d]/g, ''), 10) || 1;
        if (reqDate) {
          // One shared pool: overlapping reservations AND a Sunday class both
          // draw down the room's seats for the requested window.
          const list = await ordersStore.list({});
          const left = capacity.reservationSeatsLeft({ list, tables: tbls, content, dateISO: reqDate, timeMin: reqTime });
          if (party > left) {
            return res.status(409).json({
              success: false,
              error: 'We’re fully booked around that time — please try a different time or day, or call us at (825) 888-4218 and we’ll do our best to fit you in.'
            });
          }
        }
      }
    } catch (e) { console.error('reservation capacity check failed (allowing through)', e && e.message); }
  }

  /* Reservations paused. Erika flips this in the site manager when the kitchen
     is buried; it clears itself when the timer runs out. Only TABLE bookings —
     pickups and pasta classes are a different queue and keep running. Checked
     server-side because the page learns about a pause from /api/status at load,
     so a tab opened before she pressed pause knows nothing about it. */
  if (/table reservation/i.test(String(data._subject || '')) || data.reservation_date) {
    try {
      const pause = require('../lib/orders/pause');
      const st = await pause.status();
      if (st.paused) {
        const content = require('../lib/cms/content');
        const phone = String(content.get('phone') || '').trim();
        return res.status(409).json({
          success: false,
          error: 'We have paused online reservations for a moment while the kitchen catches up' +
            (phone ? ' — please call us at ' + phone + ' and we will do our best to fit you in.' : '. Please try again shortly.')
        });
      }
    } catch (e) { console.error('reservation pause check failed (allowing through)', e && e.message); }
  }

  // Sunday pasta classes: the dates are generated weekly, so a booking must name
  // a Sunday that is actually on the schedule right now. A stale page left open
  // overnight (or a hand-crafted POST) must not book a class that has passed or
  // been blacked out. The 2nd choice is optional but held to the same rule, and
  // must be a DIFFERENT Sunday — a backup equal to the 1st choice is no backup.
  if (/class booking/i.test(String(data._subject || '')) && data.class_date) {
    try {
      const content = require('../lib/cms/content');
      const schedule = require('../lib/classes/schedule');
      const list = schedule.fromContent(content);
      if (!schedule.isBookable(data.class_date, list)) {
        return res.status(409).json({
          success: false,
          error: schedule.isFull(data.class_date, list)
            ? 'That class is fully booked — please choose another Sunday.'
            : schedule.isClosed(data.class_date, list)
              ? 'Booking has closed for that Sunday — classes close a few days before. Please choose a later Sunday.'
              : 'That class date is no longer available — please refresh the page and pick one of the upcoming Sundays.'
        });
      }
      if (String(data.class_date_2 || '').trim()) {
        if (!schedule.isBookable(data.class_date_2, list)) {
          return res.status(409).json({
            success: false,
            error: schedule.isFull(data.class_date_2, list)
              ? 'Your 2nd-choice Sunday is fully booked — please pick another one (or leave it blank).'
              : schedule.isClosed(data.class_date_2, list)
                ? 'Booking has closed for your 2nd-choice Sunday — please pick a later one (or leave it blank).'
                : 'Your 2nd-choice date is no longer available — please refresh the page and pick another Sunday (or leave it blank).'
          });
        }
        if (schedule.sameDay(data.class_date, data.class_date_2)) {
          return res.status(400).json({
            success: false,
            error: 'Please pick a different Sunday for your 2nd choice — it is your backup if the first class can’t run.'
          });
        }
      }
    } catch (e) { console.error('class schedule check failed (allowing through)', e && e.message); }
  }

  // Thursday drop-in: the date must be one the form offers right now — one of
  // the dates Erika listed, not past (lib/classes/dropin.js, the same list the
  // page pills come from). Catches a page left open from before a date was
  // removed. A drop-in form with no date at all (every listed date has passed)
  // is refused too. Fails open like the other guards.
  if (/pasta drop-in reservation/i.test(String(data._subject || '')) && !String(data.drop_in_date || '').trim()) {
    return res.status(400).json({
      success: false,
      error: 'Please pick a drop-in date. If none are showing, new dates are coming soon — call or email us and we will let you know.'
    });
  }
  if (String(data.drop_in_date || '').trim()) {
    try {
      const content = require('../lib/cms/content');
      const dropin = require('../lib/classes/dropin');
      if (!dropin.isBookable(data.drop_in_date, dropin.fromContent(content))) {
        return res.status(409).json({
          success: false,
          error: 'The drop-in is not running that day — please refresh the page and pick one of the dates shown.'
        });
      }
    } catch (e) { console.error('drop-in date check failed (allowing through)', e && e.message); }
  }

  // Sunday pasta classes have a hard capacity — reject bookings that would
  // overfill the class (the page shows live availability, but never trust it).
  // Capped by BOTH the teaching cap (classMax) and the physical room: a class
  // guest and a reservation share one seat (lib/orders/capacity.js).
  if (/class booking/i.test(String(data._subject || '')) && data.class_date) {
    try {
      const ordersStore = require('../lib/orders/store');
      const tablesLib = require('../lib/orders/tables');
      const content = require('../lib/cms/content');
      const capacity = require('../lib/orders/capacity');
      const R = require('../lib/orders/reservations');
      await ordersStore.init();
      let max = 12;
      try { const n = Number(content.get('classMax')); if (Number.isFinite(n) && n > 0) max = n; } catch (e) {}
      const requested = parseInt(String(data.guests || '').replace(/[^\d]/g, ''), 10) || 1;
      let tbls = []; try { tbls = await tablesLib.list(); } catch (e) {}
      const list = await ordersStore.list({});
      const left = capacity.classSeatsLeft({ list, tables: tbls, content, dateISO: R.parseDate(data.class_date), classMax: max });
      if (requested > left) {
        return res.status(409).json({
          success: false,
          error: left === 0
            ? 'That class is now fully booked — please choose another Sunday.'
            : 'Only ' + left + ' seat' + (left === 1 ? '' : 's') + ' left for that class — please lower your guest count or pick another Sunday.'
        });
      }
    } catch (e) { console.error('class capacity check failed (allowing through)', e && e.message); }
  }

  /* Pasta delivery (lib/delivery/delivery.js). Every number is the server's:
     whatever the browser sent for a fee, a total or a price is dropped first.
     A delivery order is checked, quoted by Uber and given ONE Square checkout
     before it is stored; anything short of that is refused with the reason. */
  ['delivery_fee', 'order_total', 'food_cents', 'delivery_fee_cents', 'pay_url', 'uber'].forEach((k) => { delete data[k]; });
  let delivery = null;
  if (String(data.fulfillment || '').trim().toLowerCase() === 'delivery') {
    try {
      delivery = await require('../lib/delivery/delivery').prepare(data);
    } catch (e) {
      console.error('delivery prepare failed', e && e.stack || e);
      delivery = { ok: false, status: 502, error: 'We could not set up delivery just now. Please try again in a minute, or choose pickup.' };
    }
    if (!delivery.ok) return res.status(delivery.status).json({ success: false, error: delivery.error });
    data.fulfillment = 'delivery';
    data.delivery_address = delivery.details.delivery_address;
    data.delivery_postal = delivery.details.delivery_postal;
    data.delivery_fee = delivery.fee;
    data.order_total = delivery.total;
    delete data.pay_link; delete data.price; delete data.pickup_day; delete data.pickup_time;
  } else {
    ['fulfillment', 'delivery_address', 'delivery_unit', 'delivery_postal', 'delivery_day', 'delivery_time'].forEach((k) => { delete data[k]; });
    /* A pickup order's price comes from Erika's list (lib/delivery/price-list.js,
       2026-12-07), by pasta and size, never from the browser. A pasta sold in
       sizes needs one; the trial pack is one per order. A pasta with no price
       yet goes through without one and Erika confirms the total. */
    if (data.item != null) {
      const priceList = require('../lib/delivery/price-list');
      delete data.price;
      const opts = priceList.options(data.item);
      if (opts.length) {
        const size = String(data.size == null ? '' : data.size).trim();
        const o = opts.find((x) => x.size === size);
        if (!o) return res.status(400).json({ success: false, error: 'Please choose a size for ' + String(data.item).trim() + '.' });
        const qty = parseInt(String(data.quantity == null ? '' : data.quantity).replace(/[^\d]/g, ''), 10) || 1;
        if (o.trial && qty > priceList.TRIAL_LIMIT) return res.status(400).json({ success: false, error: 'The trial pack is one per customer. Please order one, or choose a regular size for more.' });
        data.size = o.size;
        data.price = priceList.money(o.cents);
      } else if (require('../lib/market/catalog').formOptions(data.item).some((x) => x.size === String(data.size || '').trim())) {
        data.size = String(data.size).trim();   // a size with no price yet (Spaghetti)
      } else {
        delete data.size;
      }
    }
  }

  /* A pasta made to order (lib/market/catalog.js): it is for next week's
     market days only, and it takes its share of the weekly limit. The limit
     check fails open like the other guards: Erika confirms every one of these
     orders by hand, so a database hiccup must not turn a guest away. */
  const preorderId = require('crypto').randomUUID();
  if (!delivery && data.item != null && require('../lib/market/catalog').preorder(data.item)) {
    const cal = require('../lib/market/calendar');
    const days = cal.marketDays(require('../lib/cms/content'), [{ item: data.item }], 'pickup');
    if (!days.some((d) => d.iso === String(data.pickup_day || '').trim())) {
      return res.status(409).json({ success: false, error: String(data.item).trim() + ' is made to order. Orders placed by Sunday are ready the following week' + (days.length ? ': ' + days.map((d) => d.label).join('; ') + '.' : '.') });
    }
    let stock = { ok: true };
    try { stock = await require('../lib/market/checkout').takeForForm(preorderId, data); }
    catch (e) { console.error('weekly limit check failed (allowing through)', e && e.message); }
    if (!stock.ok) return res.status(stock.status).json({ success: false, error: stock.error });
  }

  /* Specialty pasta request (2026-12-21): a phone number, a pasta from the
     list and up to 300 words. */
  if (/^Specialty Pasta Request/i.test(String(data._subject || ''))) {
    const missing = [['name', 'name'], ['phone', 'phone number'], ['pasta_type', 'pasta']].filter((k) => !String(data[k[0]] == null ? '' : data[k[0]]).trim()).map((k) => k[1]);
    if (missing.length) return res.status(400).json({ success: false, error: 'Please fill in your ' + missing.join(', ') + '.' });
    if (String(data.notes || '').trim().split(/\s+/).length > 300) return res.status(400).json({ success: false, error: 'Please keep your notes to 300 words.' });
  }

  // A delivery order that is not on record cannot be paid for or sent, so for
  // delivery the capture is NOT best-effort: no record, no order.
  if (delivery) {
    try {
      const ordersStore = require('../lib/orders/store');
      const { normalize } = require('../lib/orders/submission');
      await ordersStore.init();
      const rec0 = await ordersStore.record(normalize(data));
      await ordersStore.update(rec0.id, {
        amount_cents: delivery.amount_cents,
        payment_status: 'pending',
        payment_link_url: delivery.pay_url,
        square_order_id: delivery.square_order_id,
        details: Object.assign({}, rec0.details, delivery.details)
      });
      delivery.recorded = rec0;
    } catch (e) {
      console.error('delivery order capture failed', e && e.stack || e);
      return res.status(502).json({ success: false, error: 'We could not save your order just now, and nothing was charged. Please try again in a minute, or call us at (825) 888-4218.' });
    }
  }

  // Capture the submission to the orders store (best-effort, never blocks email).
  let submissionId = null;
  if (delivery) {
    submissionId = delivery.recorded.id;
    try { await notifyNewSubmission(delivery.recorded); } catch (e) { console.error('notify failed (non-blocking)', e && e.message); }
  } else try {
    const ordersStore = require('../lib/orders/store');
    const { normalize } = require('../lib/orders/submission');
    await ordersStore.init();
    const rec = await ordersStore.record(Object.assign(normalize(data), { id: preorderId }));
    submissionId = rec && rec.id;
    // Raise a notification for Erika's bell (+ push, when enabled). Best-effort.
    try { await notifyNewSubmission(rec); } catch (e) { console.error('notify failed (non-blocking)', e && e.message); }
  } catch (e) { console.error('order capture failed (non-blocking)', e && e.message); }

  const subject = String(data._subject || 'New message — da Cecot Food').slice(0, 200);
  // Natale registrations and every catering request go to inquiries@ (lib/orders/route.js).
  const recipient = require('../lib/orders/route').inboxFor(data, TO);
  const formName = subject.replace(/\s*[—–-]\s*da Cecot.*$/i, '').trim() || 'website enquiry';

  // ---- Build the STORE notification (unchanged behaviour) ----
  const all = Object.keys(data).filter((k) => k !== '_subject' && k !== '_honey' && k !== 'pay_link');
  const top = ['name', 'email', 'phone'];
  const last = ['notes', 'message'];
  const ordered = top.filter((k) => all.indexOf(k) > -1)
    .concat(all.filter((k) => top.indexOf(k) < 0 && last.indexOf(k) < 0))
    .concat(last.filter((k) => all.indexOf(k) > -1));
  const fields = ordered.map((k) => [k, data[k]])
    .filter((e) => String(e[1] == null ? '' : e[1]).trim() !== '');

  const customerName = (typeof data.name === 'string' && data.name.trim()) ? data.name.trim() : 'the customer';

  const rows = fields.map((e) =>
    '<tr>' +
      '<td style="padding:7px 18px 7px 0;font-weight:600;color:#3F512E;white-space:nowrap;vertical-align:top">' + esc(humanize(e[0])) + '</td>' +
      '<td style="padding:7px 0;color:#2b2b2b;vertical-align:top">' + esc(e[1]).replace(/\n/g, '<br>') + '</td>' +
    '</tr>'
  ).join('');
  const storeHtml =
    '<div style="font-family:Arial,Helvetica,sans-serif;color:#2b2b2b;max-width:560px;margin:0 auto">' +
      '<p style="font-size:15px;margin:0">You have a new <strong>' + esc(formName) + '</strong> from the website:</p>' +
      '<table style="font-size:14px;line-height:1.5;border-collapse:collapse;margin:14px 0 0">' + rows + '</table>' +
      '<p style="font-size:13px;color:#555;margin:22px 0 0">Just reply to this email to get back to ' + esc(customerName) + ' directly.</p>' +
      '<p style="font-size:12px;color:#999;margin:6px 0 0">Sent from dacecotfood.com</p>' +
    '</div>';
  const labelWidth = fields.reduce((m, e) => Math.max(m, humanize(e[0]).length), 0);
  const padLabel = (s) => { while (s.length < labelWidth) { s += ' '; } return s; };
  const storeText = 'You have a new ' + formName + ' from the website:\n\n' +
    fields.map((e) => padLabel(humanize(e[0])) + '   ' + String(e[1]).replace(/\n/g, ' ')).join('\n') +
    '\n\nJust reply to this email to get back to ' + customerName + ' directly.';

  const customerEmail = (typeof data.email === 'string' && /.+@.+\..+/.test(data.email.trim())) ? data.email.trim() : null;

  // ---- Send the store notification (this is the critical one) ----
  const storeRes = await sendEmail(key, {
    to: recipient,
    subject,
    html: storeHtml,
    text: storeText,
    replyTo: customerEmail || undefined
  });
  if (!storeRes.ok) {
    return res.status(502).json({
      success: false, error: 'Send failed',
      resendStatus: storeRes.status, resendDetail: storeRes.detail,
      attemptedFrom: FROM, attemptedTo: TO
    });
  }

  // ---- Send the CUSTOMER confirmation (best-effort) ----
  // Any submission that carries the customer's email gets a friendly confirmation.
  // Orders (pasta shop) get an order-style receipt; other forms get a generic
  // "we received your message" note. Never blocks the success response.
  let customerConfirmation = 'skipped';
  // Classify: a table reservation, a pasta-shop order, a class/drop-in booking,
  // or a general enquiry.
  const isReservation = /table reservation/i.test(subject) || data.reservation_date;
  const isClass = /class booking|drop-in|drop in/i.test(subject) || data.class_date || data.drop_in_date;
  const isOrder = /pasta shop order/i.test(subject) || data.item || data.pickup_day || data.quantity || !!delivery;
  if (customerEmail) {
    const firstName = customerName === 'the customer' ? 'there' : customerName.split(/\s+/)[0];

    /* A Sunday class booking carries TWO dates, and the difference matters: one
       is the class they're in, the other only applies if that class can't run.
       Those get their own panel below, so keep them out of the generic rows. */
    const classFirst = String(data.class_date == null ? '' : data.class_date).trim();
    const classSecond = String(data.class_date_2 == null ? '' : data.class_date_2).trim();
    const showClassDates = isClass && !!classFirst && !data.drop_in_date;

    // Detail rows shown back to the customer — order, booking AND reservation fields.
    const detailKeys = ['item', 'size', 'quantity', 'class_date', 'class_date_2', 'drop_in_date', 'reservation_date', 'reservation_time', 'party_size', 'guests', 'pasta_type', 'pickup_day', 'pickup_time', 'delivery_day', 'delivery_time', 'delivery_address', 'delivery_unit', 'delivery_postal', 'delivery_fee', 'order_total', 'allergies', 'notes'];
    const detailRows = detailKeys
      .filter((k) => !(showClassDates && (k === 'class_date' || k === 'class_date_2')))
      .filter((k) => String(data[k] == null ? '' : data[k]).trim() !== '')
      .map((k) =>
        '<tr>' +
          '<td style="padding:6px 18px 6px 0;font-weight:600;color:#3F512E;white-space:nowrap;vertical-align:top">' + esc(humanize(k)) + '</td>' +
          '<td style="padding:6px 0;color:#2b2b2b;vertical-align:top">' + esc(data[k]).replace(/\n/g, '<br>') + '</td>' +
        '</tr>'
      ).join('');

    // A "complete your payment" button when the front-end passed a Square link.
    // A delivery order's checkout was made by the server a moment ago (Square's
    // own URL, sandbox included), so it is used as is.
    const payLink = delivery ? delivery.pay_url
      : (typeof data.pay_link === 'string' && /^https:\/\/(square\.link|checkout\.square)/i.test(data.pay_link.trim())) ? data.pay_link.trim() : '';
    const payButton = payLink
      ? '<p style="margin:0 0 18px"><a href="' + esc(payLink) + '" style="display:inline-block;background:#ad5217;color:#fff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:8px">Complete your payment</a></p>'
      : '';
    const payLine = payLink ? ('\nComplete your payment: ' + payLink + '\n') : '';

    // The class dates panel itself (fields computed above, before detailRows).
    let classPanel = '', classText = '';
    if (showClassDates) {
      const backupHtml = classSecond
        ? '<p style="margin:14px 0 0;font-size:12px;font-weight:700;color:#3F512E;text-transform:uppercase;letter-spacing:1px">Backup date — your 2nd choice</p>' +
          '<p style="margin:3px 0 0;font-size:16px;color:#2b2b2b">' + esc(classSecond) + '</p>' +
          '<p style="margin:6px 0 0;font-size:13px;line-height:1.55;color:#555">Our classes are small. If the class on your 1st choice can\'t run, we\'ll move you to this date and email you — nothing for you to do.</p>'
        : '<p style="margin:14px 0 0;font-size:12px;font-weight:700;color:#3F512E;text-transform:uppercase;letter-spacing:1px">Backup date</p>' +
          '<p style="margin:3px 0 0;font-size:15px;color:#555">You didn\'t pick a 2nd choice.</p>' +
          '<p style="margin:6px 0 0;font-size:13px;line-height:1.55;color:#555">If the class on your date can\'t run, we\'ll email you a link to pick another Sunday.</p>';
      classPanel =
        '<table role="presentation" width="100%" style="border-collapse:collapse;margin:0 0 16px">' +
          '<tr><td style="background:#f9f7ef;border:1px solid #e7e0cf;border-left:4px solid #ad5217;border-radius:8px;padding:16px 18px">' +
            '<p style="margin:0;font-size:12px;font-weight:700;color:#3F512E;text-transform:uppercase;letter-spacing:1px">You\'re booked in for</p>' +
            '<p style="margin:3px 0 0;font-size:18px;font-weight:700;color:#4a1e18">' + esc(classFirst) + '</p>' +
            '<p style="margin:3px 0 0;font-size:13px;color:#555">5:00 – 9:00 PM</p>' +
            backupHtml +
          '</td></tr>' +
        '</table>';
      classText =
        '\nYou\'re booked in for: ' + classFirst + ' (5:00-9:00 PM)\n' +
        (classSecond
          ? 'Backup date (your 2nd choice): ' + classSecond +
            '\nIf the class on your 1st choice cannot run, we will move you to this date and email you.\n'
          : 'Backup date: none chosen. If the class on your date cannot run, we will email you a link to pick another Sunday.\n');
    }

    let intro, closing, subjectLine;
    if (isReservation) {
      subjectLine = 'Your table is confirmed — da Cecot Food';
      intro = 'Grazie, ' + esc(firstName) + '! Your table at da Cecot is confirmed — this email is your confirmation, and your details are below. We look forward to hosting you!';
      closing = 'Need to change or cancel? Just reply to this email or call us at (825) 888-4218. A presto!';
    } else if (isClass) {
      subjectLine = showClassDates
        ? 'Your pasta class — ' + classFirst + ' | da Cecot Food'
        : 'Your class booking — da Cecot Food';
      intro = 'Grazie, ' + esc(firstName) + '! We\'ve got your pasta class booking' +
        (showClassDates
          ? (classSecond ? ' — here are both the dates you chose.' : ' — your class date is below.')
          : ' — the details are below.') +
        ' We look forward to making pasta with you!';
      closing = (payLink ? 'Please complete your payment securely with the button above (Square) to confirm your spot. ' : 'We\'ll confirm your spot by phone or email shortly. ') + 'Questions? Just reply to this email or call us at (825) 888-4218.';
    } else if (delivery) {
      subjectLine = 'We\'ve received your delivery order — da Cecot Food';
      intro = 'Grazie, ' + esc(firstName) + '! We\'ve received your pasta-shop order for delivery. Your total, with Uber\'s delivery fee for your address, is ' + esc(delivery.total) + '.';
      closing = 'Please complete your payment with the button above (Square) to confirm your order. When it is packed we send an Uber courier, and you get an email with a link to follow it. Questions? Just reply to this email or call us at (825) 888-4218.';
    } else if (isOrder) {
      subjectLine = 'We\'ve received your order — da Cecot Food';
      intro = 'Grazie, ' + esc(firstName) + '! We\'ve received your pasta-shop order and the kitchen has it. We\'ll confirm your pickup time and total by phone or email shortly.';
      closing = (payLink ? 'You can complete your payment securely with the button above (Square) any time. ' : 'If you paid online, your payment was handled securely by Square and you\'ll have a Square receipt too. ') + 'Questions? Just reply to this email or call us at (825) 888-4218.';
    } else {
      subjectLine = 'Thanks for reaching out — da Cecot Food';
      intro = 'Grazie, ' + esc(firstName) + '! We\'ve received your message and someone from the da Cecot family will get back to you shortly.';
      closing = 'Questions in the meantime? Just reply to this email or call us at (825) 888-4218.';
    }

    let custHtml, custText;
    if (isReservation) {
      // Structured confirmation (mirrors the layout guests knew from Wix):
      // Reservation details / Restaurant info / Guest details.
      const niceDate = (() => {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(data.reservation_date || '').trim());
        if (!m) return String(data.reservation_date || '');
        const MO = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        return MO[+m[2] - 1] + ' ' + (+m[3]) + ', ' + m[1];
      })();
      const secHead = (t) => '<p style="font-size:14px;font-weight:700;color:#4a1e18;margin:18px 0 6px">' + t + '</p>';
      const line = (l, v) => v ? '<p style="font-size:14px;line-height:1.55;margin:0"><span style="color:#6b6157">' + l + ':</span> ' + esc(v) + '</p>' : '';
      const ADDR = '8137 104 Street NW, Edmonton, AB T6E 4E4, Canada';
      // Parties above 5 wait for Erika's approval — their email says so.
      const bigParty = (parseInt(String(data.party_size || '').replace(/[^\d]/g, ''), 10) || 1) > 5;
      const headline = bigParty ? 'We’ve received your table request' : 'Your reservation is confirmed';
      const opening = bigParty
        ? 'Thank you for booking with us! For larger tables we double-check the room first — we’ll confirm your reservation shortly by email.'
        : 'Thank you for booking with us — this email is your confirmation. Please let us know about any changes.';
      subjectLine = bigParty ? 'We’ve received your table request — da Cecot Food' : subjectLine;
      /* Self-serve cancel. Null when the booking was not stored or the link
         cannot be signed — then the email keeps only the reply-or-call line. */
      const cancelLink = submissionId ? require('../lib/orders/guest-cancel').cancelUrl(submissionId) : null;
      const cancelHours = require('../lib/orders/guest-cancel').CUTOFF_HOURS;
      const cancelHtml = cancelLink
        ? '<p style="font-size:14px;line-height:1.6;color:#555;margin:20px 0 10px">Can’t make it? You can cancel online up to ' + cancelHours + ' hours before your reservation:</p>' +
          '<table role="presentation" style="margin:0 0 6px"><tr><td style="border-radius:8px;background:#4a1e18">' +
          '<a href="' + esc(cancelLink) + '" style="display:inline-block;padding:12px 24px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:700;color:#fff;text-decoration:none;border-radius:8px">Cancel my reservation</a>' +
          '</td></tr></table>'
        : '';
      const cancelText = cancelLink
        ? '\n\nCan’t make it? Cancel online up to ' + cancelHours + ' hours before your reservation:\n' + cancelLink
        : '';
      custHtml =
        '<div style="font-family:Arial,Helvetica,sans-serif;color:#2b2b2b;max-width:560px;margin:0 auto">' +
          '<h2 style="font-family:Georgia,\'Times New Roman\',serif;color:#4a1e18;font-size:22px;margin:0 0 4px">da Cecot Food</h2>' +
          '<p style="font-size:17px;font-weight:700;margin:0 0 14px">' + headline + '</p>' +
          '<p style="font-size:15px;line-height:1.6;margin:0">Hi ' + esc(firstName) + ',</p>' +
          '<p style="font-size:15px;line-height:1.6;margin:8px 0 0">' + opening + '</p>' +
          secHead('Reservation details') +
          line('Date', niceDate) +
          line('Time', data.reservation_time) +
          line('Party size', data.party_size) +
          line('Dietary restrictions', data.allergies) +
          (String(data.notes || '').trim() ? line('Notes', data.notes) : '') +
          secHead('Restaurant info') +
          '<p style="font-size:14px;line-height:1.55;margin:0">Da Cecot Food Inc<br>' + ADDR + '<br><a href="tel:+18258884218" style="color:#ad5217">+1 825-888-4218</a></p>' +
          secHead('Guest details') +
          line('Name', data.name) +
          line('Phone', data.phone) +
          line('Email', data.email) +
          cancelHtml +
          '<p style="font-size:14px;line-height:1.6;color:#555;margin:20px 0 18px">' +
            (cancelLink ? 'Need to change your booking, or it’s less than ' + cancelHours + ' hours away? Just reply to this email or call us at (825) 888-4218. A presto!' : 'Need to change or cancel? Just reply to this email or call us at (825) 888-4218. A presto!') +
          '</p>' +
          '<p style="font-size:12px;color:#999;margin:0">da Cecot Food Inc · Whyte Avenue, Edmonton · dacecotfood.com</p>' +
        '</div>';
      custText = headline + '\n\nHi ' + firstName + ',\n' + opening + '\n\n' +
        'Reservation details:\nDate: ' + niceDate + '\nTime: ' + (data.reservation_time || '') + '\nParty size: ' + (data.party_size || '') + '\nDietary restrictions: ' + (data.allergies || '') +
        (String(data.notes || '').trim() ? '\nNotes: ' + data.notes : '') +
        '\n\nRestaurant info:\nDa Cecot Food Inc\n' + ADDR + '\n+1 825-888-4218' +
        '\n\nGuest details:\nName: ' + (data.name || '') + '\nPhone: ' + (data.phone || '') + '\nEmail: ' + (data.email || '') +
        cancelText +
        (cancelLink ? '\n\nNeed to change your booking? Reply to this email or call (825) 888-4218. A presto!' : '\n\nNeed to change or cancel? Reply to this email or call (825) 888-4218. A presto!');
    } else {
      /* Explicit cream ground + white card, matching lib/orders/mailer.js. The
         body used to set only a text colour, so a dark-mode mail client left
         dark text on its own dark background — nearly unreadable. */
      custHtml =
        '<div style="background:#f9f7ef;padding:24px 0;font-family:Arial,Helvetica,sans-serif">' +
        '<div style="font-family:Arial,Helvetica,sans-serif;color:#2b2b2b;max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e7e0cf;border-radius:12px;padding:26px 28px">' +
          '<h2 style="font-family:Georgia,\'Times New Roman\',serif;color:#4a1e18;font-size:22px;margin:0 0 12px">da Cecot Food</h2>' +
          '<p style="font-size:15px;line-height:1.6;margin:0 0 14px">' + intro + '</p>' +
          classPanel +
          (detailRows ? '<table style="font-size:14px;line-height:1.5;border-collapse:collapse;margin:0 0 16px;background:#f9f7ef;border-radius:8px;padding:4px">' + detailRows + '</table>' : '') +
          payButton +
          '<p style="font-size:14px;line-height:1.6;color:#555;margin:0 0 18px">' + closing + '</p>' +
          '<p style="font-size:12px;color:#999;margin:0">da Cecot Food Inc · Whyte Avenue, Edmonton · dacecotfood.com</p>' +
        '</div></div>';
      custText = intro.replace(/&#39;/g, "'") + '\n' + classText + '\n' +
        detailKeys.filter((k) => !(showClassDates && (k === 'class_date' || k === 'class_date_2')))
          .filter((k) => String(data[k] == null ? '' : data[k]).trim() !== '')
          .map((k) => humanize(k) + ': ' + String(data[k]).replace(/\n/g, ' ')).join('\n') +
        payLine +
        '\n\n' + closing.replace(/&#39;/g, "'") + '\n\nda Cecot Food Inc · Whyte Avenue, Edmonton';
    }

    const custRes = await sendEmail(key, {
      to: customerEmail,
      subject: subjectLine,
      html: custHtml,
      text: custText,
      replyTo: recipient
    });
    customerConfirmation = custRes.ok ? 'sent' : ('failed:' + custRes.status);
  }

  return res.status(200).json(delivery
    ? { success: true, customerConfirmation, pay_url: delivery.pay_url, total: delivery.total, delivery_fee: delivery.fee }
    : { success: true, customerConfirmation });
};
