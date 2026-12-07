/* ============================================================
   da Cecot — pasta delivery by Uber Direct: the rules.

   The plan Erika has (report of 2026-12-01, page 2) and Haruun's calls of
   2026-12-06:
     - The guest pays Uber's quoted fee for their address.
     - Erika taps Send courier when the order is packed; nothing books a car
       on its own.
     - Thursday to Sunday, in market hours, wherever Uber delivers.
     - One payment for pasta + delivery, in Square's own checkout. Until the
       site knows a pasta's price from Square (lib/delivery/prices.js) a
       delivery order is refused, so delivery cannot open ahead of that.
     - One switch (`deliveryEnabled`, site manager → Delivery) turns it all
       off again: the page says "Coming soon" and the server refuses.

   Everything a guest could tamper with is decided here, on the server: the
   fee comes from a fresh Uber quote, the pasta price from prices.js, the day
   from the market hours. The browser's numbers are never used.
   ============================================================ */

const R = require('../orders/reservations');
const hours = require('../cms/hours');
const uberLib = require('./uber');
const pricesLib = require('./prices');

const DAYS = [4, 5, 6, 0];            // Thu, Fri, Sat, Sun — like pickup
const MAX_QTY = 20;
const NOT_YET = 'Delivery is not available yet. Please choose pickup at the market counter.';

function str(v) { return v == null ? '' : String(v).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim(); }
function money(cents) { return '$' + (Number(cents) / 100).toFixed(2); }
function fail(status, error) { return { ok: false, status, error }; }

function enabled(content) { return content.bool('deliveryEnabled'); }

/* Where the courier collects. From the site manager, so a move or a typo is
   Erika's to fix without a code change. */
function shop(content) {
  return {
    name: 'da Cecot Food',
    street: str(content.get('deliveryPickupStreet')),
    postal: str(content.get('deliveryPickupPostal')),
    phone: uberLib.phoneE164(content.get('phone')) || '+18258884218',
    notes: str(content.get('deliveryPickupNotes'))
  };
}

/* { street, unit, postal } or a refusal. Alberta postal codes start with T;
   whether Uber actually drives there is Uber's answer, from the quote. */
function cleanAddress(data) {
  const street = str(data && data.delivery_address).slice(0, 120);
  const unit = str(data && data.delivery_unit).slice(0, 40);
  const raw = str(data && data.delivery_postal).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (street.length < 5 || !/\d/.test(street) || !/[a-z]/i.test(street)) return fail(400, 'Please enter your street address, with the house or building number.');
  if (!/^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(raw)) return fail(400, 'Please enter your postal code, like T6E 4E4.');
  if (raw[0] !== 'T') return fail(422, 'We deliver in the Edmonton area only. You can still choose pickup.');
  return { ok: true, street, unit, postal: raw.slice(0, 3) + ' ' + raw.slice(3) };
}

/* The requested day and time must be a pasta day, inside market hours, not a
   closure and not in the past. `today` is Edmonton's date. */
function checkWhen(content, dayStr, timeStr, today) {
  const iso = R.parseDate(dayStr);
  if (!iso) return fail(400, 'Please choose a delivery day.');
  if (iso < (today || R.todayISO())) return fail(400, 'That day has passed. Please choose another delivery day.');
  const p = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  const dow = dt.getUTCDay();
  const wins = DAYS.indexOf(dow) > -1 ? (hours.windows(content, 'market')[dow] || []) : [];
  const firstSunday = content.bool('firstSundayClosed') && dow === 0 && dt.getUTCDate() <= 7;
  if (!wins.length || firstSunday) return fail(409, 'We deliver fresh pasta Thursday to Sunday. Please choose one of those days.');
  if (hours.isClosedOn(content, iso)) return fail(409, 'We are closed that day. Please choose another delivery day.');
  const min = R.parseTime(timeStr);
  if (min == null) return fail(400, 'Please choose a delivery time.');
  if (!wins.some((w) => min >= w[0] && min <= w[1])) return fail(409, 'That time is outside market hours. Please choose one of the times shown.');
  return { ok: true, iso, minutes: min };
}

function deps(over) {
  over = over || {};
  return {
    content: over.content || require('../cms/content'),
    uber: over.uber || uberLib,
    square: over.square || require('../orders/square'),
    prices: over.prices || pricesLib,
    today: over.today
  };
}

/* Uber's own answer for an address. 4xx = it will not drive there (or cannot
   read the address); anything else is our side or theirs being down. */
async function liveQuote(d, addr, extra) {
  try {
    const q = await d.uber.quote(Object.assign({ street: addr.street, unit: addr.unit, postal: addr.postal }, extra || {}), shop(d.content));
    if (q.fee_cents == null) return fail(502, 'We could not get a delivery price just now. Please try again in a minute, or choose pickup.');
    return { ok: true, quote: q };
  } catch (e) {
    console.error('uber quote failed', e && e.message);
    if (e && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 403 && e.status !== 429) {
      return fail(422, 'Uber cannot deliver to that address. Please check it, or choose pickup at the market counter.');
    }
    return fail(502, 'We could not get a delivery price just now. Please try again in a minute, or choose pickup.');
  }
}

/* POST /api/send { action:'delivery_quote', delivery_address, delivery_postal }
   → the fee and the drive time for that address. Free, books nothing. */
async function quoteFor(data, over) {
  const d = deps(over);
  if (!enabled(d.content) || !d.uber.configured()) return fail(409, NOT_YET);
  const addr = cleanAddress(data);
  if (!addr.ok) return addr;
  const q = await liveQuote(d, addr);
  if (!q.ok) return q;
  return {
    ok: true, status: 200,
    fee_cents: q.quote.fee_cents, fee: money(q.quote.fee_cents),
    minutes: q.quote.minutes, postal: addr.postal
  };
}

/* A delivery order, checked end to end before anything is stored or charged.
   On success: the server-owned details, the total, and ONE Square checkout
   for pasta + delivery. */
async function prepare(data, over) {
  const d = deps(over);
  data = data || {};
  if (!enabled(d.content) || !d.uber.configured()) return fail(409, NOT_YET);

  const missing = ['name', 'phone', 'email'].filter((k) => !str(data[k]));
  if (missing.length) return fail(400, 'Please fill in your ' + missing.join(', ') + '.');
  if (!uberLib.phoneE164(data.phone)) return fail(400, 'Please enter a 10-digit phone number. The courier may need to call you.');
  const addr = cleanAddress(data);
  if (!addr.ok) return addr;
  const when = checkWhen(d.content, data.delivery_day, data.delivery_time, d.today);
  if (!when.ok) return when;

  const item = str(data.item);
  const qty = parseInt(String(data.quantity == null ? '' : data.quantity).replace(/[^\d]/g, ''), 10) || 0;
  if (!item) return fail(400, 'Please choose a pasta.');
  if (qty < 1 || qty > MAX_QTY) return fail(400, 'Please choose a quantity from 1 to ' + MAX_QTY + '. For more, call us at (825) 888-4218.');

  // One payment, for a total the server worked out. No known price, no order.
  const unit = await d.prices.priceCents(item);
  if (unit == null || !d.square.configured()) return fail(409, NOT_YET);
  const food = unit * qty;

  const q = await liveQuote(d, addr, { phone: data.phone, valueCents: food });
  if (!q.ok) return q;
  const fee = q.quote.fee_cents;
  const total = food + fee;

  let link;
  try {
    link = await d.square.createPaymentLink({
      name: (item + ' × ' + qty + ', delivered').slice(0, 255),
      amountCents: total,
      buyerEmail: str(data.email),
      redirectUrl: (process.env.SITE_URL || 'https://www.dacecotfood.com') + '/pasta-shop.html?paid=1'
    });
  } catch (e) {
    console.error('delivery checkout failed', e && e.message);
    link = null;
  }
  if (!link || !link.url) return fail(502, 'We could not open the checkout just now. Please try again in a minute, or call us at (825) 888-4218.');

  return {
    ok: true,
    amount_cents: total,
    pay_url: link.url,
    square_order_id: link.squareOrderId || null,
    fee: money(fee), total: money(total),
    details: {
      fulfillment: 'delivery',
      delivery_address: addr.street,
      delivery_unit: addr.unit || undefined,
      delivery_postal: addr.postal,
      delivery_day: str(data.delivery_day),
      delivery_time: str(data.delivery_time),
      food_cents: food,
      delivery_fee_cents: fee,
      delivery_quoted_at: new Date().toISOString()
    }
  };
}

function isDeliveryOrder(o) {
  return !!(o && o.type === 'order' && o.details && o.details.fulfillment === 'delivery');
}

/* May Erika send a courier for this order right now? */
function canSend(o) {
  if (!isDeliveryOrder(o)) return fail(400, 'This is not a delivery order.');
  const d = o.details;
  if (d.cancelled) return fail(409, 'This order was cancelled.');
  if (o.payment_status !== 'paid') return fail(409, 'This order is not paid yet. Send the courier once the payment shows as paid.');
  if (uberLib.isActive(d.uber)) return fail(409, 'A courier is already booked for this order.');
  if (d.uber && d.uber.status === 'delivered') return fail(409, 'This order was already delivered.');
  if (!d.delivery_address || !d.delivery_postal) return fail(409, 'This order has no delivery address.');
  return { ok: true };
}

/* Fold Uber's latest word into the order. Says when Erika must be told (a
   cancelled or returned delivery) and when the order is simply done. */
function applyUpdate(order, info) {
  const before = order.details && order.details.uber;
  const was = before && before.status;
  const details = Object.assign({}, order.details, { uber: info });
  let alert = null;
  if (info && info.status !== was && (info.status === 'canceled' || info.status === 'returned')) {
    const who = (order.name || 'A guest') + (order.details.item ? ' · ' + order.details.item : '');
    alert = info.status === 'canceled'
      ? { kind: 'delivery', title: 'Uber cancelled a delivery', body: who + '. Open the order to send another courier.', link: 'orders' }
      : { kind: 'delivery', title: 'A delivery is coming back', body: who + '. The courier could not hand it over.', link: 'orders' };
  }
  if (info && info.status === 'delivered' && !details.fulfilled) {
    details.fulfilled = true;
    details.fulfilled_at = new Date().toISOString();
  }
  return { details, alert, changed: !before || was !== info.status };
}

module.exports = {
  DAYS, MAX_QTY, NOT_YET, enabled, shop, cleanAddress, checkWhen, liveQuote, quoteFor, prepare,
  isDeliveryOrder, canSend, applyUpdate, money
};
