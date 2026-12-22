/* ============================================================
   da Cecot — a cart that is really paid for (Haruun, 2026-12-21: "add real
   checkout").

   place() checks the cart like the dry run does (lib/delivery/cart.js), then,
   in this order: takes the stock, stores the order, opens ONE Square checkout
   for pasta + delivery. If a later step fails the earlier ones are undone.
   The order is the kitchen's only once Square says it is paid: onPaid(), from
   the Square webhook, keeps the stock and sends the emails and the bell.
   An unpaid checkout gives its stock back after HOLD_MINUTES by itself.

   Two modes, and they can never cross:
     live     a guest on the public page. Needs the site manager's switch
              (`cartEnabled`), Square PRODUCTION keys and the webhook key.
     preview  a signed-in site manager on a /preview page. Needs Square SANDBOX
              keys, so no real card is ever charged. Its stock is kept apart
              ('test:…'), its order is stored as type 'preview' (never listed
              in Orders & Bookings) and nobody is emailed.
   ============================================================ */
const crypto = require('crypto');
const shops = require('./shops');
const holds = require('./holds');
const catalog = require('./catalog');
const calendar = require('./calendar');

const HOLD_MINUTES = 30;
const CALL = 'call us at (825) 888-4218';
function fail(status, error) { return { ok: false, status, error }; }
function str(v) { return v == null ? '' : String(v).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim(); }
function site() { return process.env.SITE_URL || 'https://www.dacecotfood.com'; }

function deps(over) {
  over = over || {};
  return Object.assign({}, over, {
    content: over.content || require('../cms/content'),
    square: over.square || require('../orders/square'),
    store: over.store || require('../orders/store')
  });
}

/* May this checkout open, and if not, why. */
function ready(mode, shop, over) {
  const d = deps(over);
  if (mode === 'preview') {
    if (!d.square.configured() || d.square.env() !== 'sandbox') return fail(409, 'Test payments are not connected yet. They need the Square sandbox keys in the hosting settings.');
    return { ok: true };
  }
  if (!shop.path || !d.content.bool('cartEnabled') || !d.square.configured() || d.square.env() !== 'production' || !d.square.webhookConfigured()) {
    return fail(409, 'Online payment is not open yet. Please ' + CALL + ' to order.');
  }
  return { ok: true };
}

function amountText(item, n) {
  const p = catalog.preorder(item);
  if (p && p.unit === 'kg') return (n / 1000) + ' kg';
  return n + (p ? (n === 1 ? ' piece' : ' pieces') : (n === 1 ? ' portion' : ' portions'));
}
function soldOut(r) {
  return fail(409, r.left > 0
    ? 'Only ' + amountText(r.item, r.left) + ' of ' + r.item + ' left. Please lower the quantity.'
    : r.item + (catalog.preorder(r.item) ? ' is sold out for this week. Orders open again on Monday.' : ' is sold out for today.'));
}

/* An order's stock. A line whose amount cannot be told is refused rather than
   let past the limit uncounted. */
async function take(orderId, shop, lines, fulfillment, day, minutes, mode, over) {
  const d = deps(over);
  const stock = await shop.stock(d.content, lines, fulfillment, day, over);
  const unknown = stock.find((s) => !s.amount);
  if (unknown) return fail(400, 'Please choose a size for ' + unknown.item + '.');
  if (!stock.length) return { ok: true };
  if (mode === 'preview') stock.forEach((s) => { s.bucket = 'test:' + s.bucket; });
  await d.store.init();
  const r = await holds.take(orderId, stock, minutes);
  return r.ok ? r : soldOut(r);
}

/* The public cart's review step: the same gate as paying, nothing placed. */
async function reviewLive(data, over) {
  const d = deps(over);
  const shop = shops.get(str(data && data.shop) || 'market');
  if (!shop) return fail(400, 'Unknown shop.');
  const open = ready('live', shop, over);
  if (!open.ok) return open;
  if (str(data.fulfillment).toLowerCase() === 'delivery' && !d.content.bool('deliveryEnabled')) return fail(409, 'Delivery is not available yet. Please choose pickup at the market counter.');
  const r = await require('../delivery/cart').review(data, Object.assign({}, over, { shop }));
  if (r.ok) delete r.preview;
  return r;
}

async function place(data, mode, over) {
  const d = deps(over);
  data = data || {};
  const shop = shops.get(str(data.shop) || 'market');
  if (!shop) return fail(400, 'Unknown shop.');
  const open = ready(mode, shop, over);
  if (!open.ok) return open;
  if (!str(data.allergies)) return fail(400, 'Please tell us about any food allergies, celiac disease or dietary restrictions. Type "None" if there are none.');
  if (mode === 'live' && str(data.fulfillment).toLowerCase() === 'delivery' && !d.content.bool('deliveryEnabled')) {
    return fail(409, 'Delivery is not available yet. Please choose pickup at the market counter.');
  }

  const r = await require('../delivery/cart').review(data, Object.assign({}, over, { shop }));
  if (!r.ok) return r;
  if (r.total_cents == null) {
    const l = r.lines.find((x) => x.line_cents == null);
    return fail(409, l.item + ' has no online price yet. Please remove it from your cart to pay for the rest.');
  }

  const id = crypto.randomUUID();
  const t = await take(id, shop, r.lines, r.fulfillment, r.day, HOLD_MINUTES, mode, over);
  if (!t.ok) return t;

  const summary = r.lines.map((l) => l.item + (l.size ? ' ' + l.size : '') + ' × ' + l.quantity).join(', ');
  const isDel = r.fulfillment === 'delivery';
  const addr = isDel ? require('../delivery/delivery').cleanAddress(data) : null;
  const details = Object.assign({
    checkout: 'cart', shop: shop.id, item: summary, lines: r.lines, fulfillment: r.fulfillment,
    allergies: str(data.allergies).slice(0, 300), notes: str(data.notes).slice(0, 400),
    food_cents: r.subtotal_cents
  }, isDel
    ? { delivery_day: r.day, delivery_time: r.time, delivery_address: addr.street, delivery_unit: addr.unit || undefined, delivery_postal: addr.postal, delivery_fee_cents: r.fee_cents, delivery_quoted_at: new Date().toISOString() }
    : { pickup_day: r.day, pickup_time: r.time });

  let stored = false;
  try {
    await d.store.init();
    await d.store.record({
      id, type: mode === 'preview' ? 'preview' : 'order',
      name: str(data.name).slice(0, 80), email: str(data.email).slice(0, 160), phone: str(data.phone).slice(0, 30),
      amount_cents: r.total_cents, currency: 'CAD', payment_status: 'pending', details,
      subject: (mode === 'preview' ? 'TEST ' : '') + 'Online order: ' + summary.slice(0, 160)
    });
    stored = true;
    const link = await d.square.createOrderLink({
      referenceId: id, buyerEmail: str(data.email),
      lines: r.lines.map((l) => ({ name: l.item + (l.size ? ', ' + l.size : ''), quantity: l.quantity, cents: l.unit_cents }))
        .concat(isDel ? [{ name: 'Delivery by Uber', quantity: 1, cents: r.fee_cents }] : []),
      redirectUrl: site() + (mode === 'preview' ? shop.preview : shop.path) + '?paid=1'
    });
    if (!link || !link.url) throw new Error('Square answered without a checkout address');
    await d.store.update(id, { payment_link_url: link.url, square_order_id: link.squareOrderId || null });
    return { ok: true, status: 200, order: id, pay_url: link.url, total: r.total, preview: mode === 'preview' };
  } catch (e) {
    console.error('cart checkout failed', e && e.message);
    try { await holds.release(id); } catch (e2) { console.error('stock release failed', e2 && e2.message); }
    if (stored) {
      try { await d.store.update(id, { details: Object.assign({}, details, { cancelled: true, cancelled_at: new Date().toISOString() }) }); }
      catch (e3) { console.error('unpaid order left open', id); }
    }
    return fail(502, 'We could not open the checkout just now, and nothing was charged. Please try again in a minute, or ' + CALL + '.');
  }
}

/* The email order form (one pasta, no online payment): it takes stock too,
   for good, because nothing is waiting on a payment. */
async function takeForForm(orderId, data, over) {
  const p = catalog.preorder(data.item);
  if (!p) return { ok: true };
  const qty = parseInt(String(data.quantity == null ? '' : data.quantity).replace(/[^\d]/g, ''), 10) || 1;
  return take(orderId, shops.get('market'), [{ item: p.name, size: str(data.size), quantity: qty }], 'pickup', null, null, 'live', over);
}

/* Square says the order is paid (api/square/webhook.js, once per order). */
async function onPaid(order, over) {
  over = over || {};
  const d = deps(over);
  const det = (order && order.details) || {};
  if (det.checkout !== 'cart') return { handled: false };
  const rows = await holds.keep(order.id);
  if (order.type === 'preview') return { handled: true, preview: true };

  // Paid after its hold ran out, and somebody else took the stock meanwhile.
  const past = [];
  for (const r of rows) {
    const p = catalog.preorder(r.item);
    if (!p) continue;
    const used = (await holds.used(r.bucket, r.period))[r.item] || 0;
    if (used > catalog.limitOf(d.content, p, r.bucket)) past.push(r.item);
  }

  const notify = over.notify || ((n) => require('../notify/dispatch').notify(n));
  const tell = async (title, body) => { try { await notify({ kind: 'order', title, body, link: 'orders' }); } catch (e) { console.error('notify failed', e && e.message); } };
  const mailer = over.mailer || require('../orders/mailer');
  const del = det.fulfillment === 'delivery';
  const when = calendar.label(del ? det.delivery_day : det.pickup_day) + ' at ' + (del ? det.delivery_time : det.pickup_time);
  await tell('Paid pasta order', [order.name, det.item, (del ? 'Delivery ' : 'Pickup ') + when].filter(Boolean).join(' · '));
  if (past.length) await tell('Over the weekly limit', (order.name || 'A guest') + ' paid late for ' + past.join(', ') + ', and it is now over this week’s limit. Make extra, or refund in Square.');

  const money = require('../delivery/delivery').money;
  const row = (k, v) => (v ? '<tr><td style="padding:5px 16px 5px 0;font-weight:600;vertical-align:top;white-space:nowrap">' + k + '</td><td style="padding:5px 0;vertical-align:top">' + mailer.esc(v) + '</td></tr>' : '');
  const table = '<table style="font-size:14px;line-height:1.5;border-collapse:collapse;margin:14px 0 0">' +
    (det.lines || []).map((l) => row(l.quantity + ' ×', l.item + (l.size ? ', ' + l.size : '') + ' · ' + money(l.line_cents))).join('') +
    row(del ? 'Delivery' : 'Pickup', when) +
    row('Address', del ? [det.delivery_unit, det.delivery_address, det.delivery_postal].filter(Boolean).join(', ') : '') +
    row('Delivery fee', del ? money(det.delivery_fee_cents) : '') +
    row('Paid', money(order.amount_cents)) + row('Allergies', det.allergies) + row('Notes', det.notes) + '</table>';
  const para = (t) => '<p style="font-size:15px;line-height:1.6;color:#333;margin:0 0 6px">' + t + '</p>';
  const inbox = require('../orders/route').INQUIRIES;
  await mailer.deliver(inbox, 'Paid order: ' + str(det.item).slice(0, 120),
    mailer.wrap(para('A paid order from the website, from ' + mailer.esc(order.name || 'a guest') + ' (' + mailer.esc(order.phone || 'no phone') + ').') + table), order.email || undefined);
  if (order.email) {
    const first = String(order.name || '').split(/\s+/)[0] || 'there';
    await mailer.deliver(order.email, 'Your order is confirmed | da Cecot Food',
      mailer.wrap(para('Grazie, ' + mailer.esc(first) + '! Your payment went through and the kitchen has your order.') + table +
        '<p style="font-size:14px;color:#555;margin:16px 0 0">Questions? Reply to this email or call us at (825) 888-4218.</p>'), inbox);
  }
  return { handled: true, over: past };
}

/* What is left this week, for the bars on the page. */
async function stockNow(mode, over) {
  const d = deps(over);
  const w = calendar.week(calendar.now(over).iso);
  await d.store.init();
  const items = {};
  for (const b of catalog.BUCKETS) {
    const used = await holds.used((mode === 'preview' ? 'test:' : '') + b, w.id);
    catalog.PREORDER.forEach((p) => {
      const limit = catalog.limitOf(d.content, p, b);
      items[p.name] = items[p.name] || { unit: p.unit };
      items[p.name][b] = { limit, left: Math.max(0, limit - (used[p.name] || 0)) };
    });
  }
  return {
    cutoff: w.cutoff, cutoff_label: calendar.label(w.cutoff),
    pickup: calendar.marketDays(d.content, [{ item: catalog.PREORDER[0].name }], 'pickup', over).map((x) => x.iso),
    items
  };
}

/* The same for the next lunch. Preview only. */
async function lunchNow(over) {
  const d = deps(over);
  const day = calendar.lunchDays(d.content, [], 'delivery', over)[0];
  if (!day) return { day: null, dishes: [] };
  await d.store.init();
  const p = await shops.portions(day.iso);
  const used = await holds.used('test:lunch', day.iso);
  return {
    day: day.iso, label: day.label, sample: p.sample,
    dishes: shops.DISHES.map((x) => ({ name: x.name, id: x.id, set: p.counts[x.name], left: Math.max(0, p.counts[x.name] - (used[x.name] || 0)) }))
  };
}

module.exports = { HOLD_MINUTES, ready, reviewLive, place, takeForForm, onPaid, stockNow, lunchNow };
