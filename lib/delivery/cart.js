/* ============================================================
   da Cecot — the cart preview: several pastas in one order, checked the way a
   real order would be, and then NOT placed.

   Haruun, 2026-12-07: a password-protected page showing delivery with a
   working cart, before any of it is open to guests.

   review() is a DRY RUN. It runs the same checks a real order gets (the
   pastas and quantities, the day and time against market hours and closures,
   the address, Uber's live fee for it) and answers with the lines and the
   totals. It stores nothing, emails nobody, creates no Square checkout and
   books no courier: a test from the preview page must never land in Erika's
   inbox or her orders list. An Uber quote is free and books nothing.

   Only a signed-in site manager session reaches it (api/send.js), which is
   also why it may ask Uber for a quote while `deliveryEnabled` is still off.
   ============================================================ */

const delivery = require('./delivery');
const uberLib = require('./uber');
const priceList = require('./price-list');

const MAX_LINES = 12;

function str(v) { return v == null ? '' : String(v).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim(); }
function fail(status, error) { return { ok: false, status, error }; }

/* [{ item, size, quantity }] from what the browser sent (an array, or its
   JSON). The same pasta in the same size twice is one line; every line needs
   a name and 1 to 20. A pasta sold in sizes (price-list.js) needs one of its
   sizes; a pasta with no price yet takes none. One trial pack per order
   (Haruun, 2026-12-07). */
function parseItems(raw) {
  let list = raw;
  if (typeof list === 'string') { try { list = JSON.parse(list); } catch (e) { list = null; } }
  if (!Array.isArray(list) || !list.length) return fail(400, 'Your cart is empty. Add a pasta first.');
  const byKey = new Map();
  for (const row of list) {
    const item = str(row && row.item).slice(0, 60);
    const size = str(row && row.size).slice(0, 30);
    const qty = parseInt(String(row && row.quantity == null ? '' : row && row.quantity).replace(/[^\d]/g, ''), 10) || 0;
    if (!item) return fail(400, 'One of the pastas in your cart has no name. Remove it and add it again.');
    const sizes = priceList.options(item).map((o) => o.size);
    if (sizes.length && !sizes.includes(size)) return fail(400, 'Please choose a size for ' + item + ': ' + sizes.join(', ') + '.');
    if (!sizes.length && size) return fail(400, item + ' has no sizes to choose from yet. Remove it and add it again.');
    if (qty < 1) return fail(400, 'Please choose a quantity of at least 1 for ' + item + '.');
    const k = item + '|' + size;
    const had = byKey.get(k);
    byKey.set(k, { item, size, quantity: (had ? had.quantity : 0) + qty });
  }
  if (byKey.size > MAX_LINES) return fail(400, 'That is a large order. Please call us at (825) 888-4218 and we will set it up with you.');
  const lines = [];
  let trials = 0;
  for (const l of byKey.values()) {
    const name = l.size ? l.item + ' (' + l.size + ')' : l.item;
    if (l.quantity > delivery.MAX_QTY) return fail(400, 'Please choose a quantity from 1 to ' + delivery.MAX_QTY + ' for ' + name + '. For more, call us at (825) 888-4218.');
    if (priceList.isTrial(l.size)) trials += l.quantity;
    lines.push(l.size ? l : { item: l.item, quantity: l.quantity });
  }
  if (trials > priceList.TRIAL_LIMIT) return fail(400, 'The trial pack is one per customer. Please keep one 175 g trial pack in your cart and choose a regular size for the rest.');
  return { ok: true, lines };
}

/* Lines with their prices. A subtotal exists only when EVERY line has a
   price: a partial sum would read as the total. */
function priced(lines, prices) {
  const out = lines.map((l) => {
    const unit = prices.cents(l.item, l.size);
    const out = { item: l.item, quantity: l.quantity, unit_cents: unit, line_cents: unit == null ? null : unit * l.quantity };
    if (l.size) out.size = l.size;
    return out;
  });
  const complete = out.every((l) => l.line_cents != null);
  return { lines: out, subtotal_cents: complete ? out.reduce((s, l) => s + l.line_cents, 0) : null };
}

function pickupWording(msg) {
  return String(msg)
    .replace('We deliver fresh pasta Thursday to Sunday', 'Fresh pasta is ready for pickup Thursday to Sunday')
    .replace(/delivery/g, 'pickup');
}

/* POST /api/send { action:'cart_preview', items, fulfillment, … } */
async function review(data, over) {
  over = over || {};
  data = data || {};
  const content = over.content || require('../cms/content');
  const uber = over.uber || uberLib;
  const prices = over.prices || priceList;

  const items = parseItems(data.items);
  if (!items.ok) return items;

  const isDelivery = String(data.fulfillment || '').trim().toLowerCase() === 'delivery';
  const missing = ['name', 'phone', 'email'].filter((k) => !str(data[k]));
  if (missing.length) return fail(400, 'Please fill in your ' + missing.join(', ') + '.');

  const when = delivery.checkWhen(content, data.day, data.time, over.today);
  if (!when.ok) return isDelivery ? when : fail(when.status, pickupWording(when.error));

  const p = priced(items.lines, prices);
  const out = {
    ok: true, status: 200, preview: true,
    fulfillment: isDelivery ? 'delivery' : 'pickup',
    lines: p.lines,
    subtotal_cents: p.subtotal_cents,
    subtotal: p.subtotal_cents == null ? null : delivery.money(p.subtotal_cents),
    day: str(data.day), time: str(data.time),
    fee_cents: null, fee: null, minutes: null, postal: null,
    total_cents: p.subtotal_cents,
    total: p.subtotal_cents == null ? null : delivery.money(p.subtotal_cents)
  };
  if (!isDelivery) return out;

  if (!uberLib.phoneE164(data.phone)) return fail(400, 'Please enter a 10-digit phone number. The courier may need to call you.');
  const addr = delivery.cleanAddress(data);
  if (!addr.ok) return addr;
  if (!uber.configured()) return fail(409, 'Uber is not connected on this site yet, so there is no delivery fee to show.');
  const q = await delivery.liveQuote({ uber, content }, addr, { phone: data.phone, valueCents: p.subtotal_cents || undefined });
  if (!q.ok) return q;

  out.fee_cents = q.quote.fee_cents;
  out.fee = delivery.money(q.quote.fee_cents);
  out.minutes = q.quote.minutes;
  out.postal = addr.postal;
  out.total_cents = p.subtotal_cents == null ? null : p.subtotal_cents + q.quote.fee_cents;
  out.total = out.total_cents == null ? null : delivery.money(out.total_cents);
  return out;
}

module.exports = { MAX_LINES, parseItems, priced, review };
