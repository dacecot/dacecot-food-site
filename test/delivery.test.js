/* Pasta delivery by Uber Direct (lib/delivery, api/send.js, api/admin/orders.js,
   api/uber/webhook.js). Haruun, 2026-12-06: live Uber quote for the address,
   guest pays it, Erika taps Send courier, one Square payment, and delivery
   stays shut until Square prices the pasta.

   The handlers are called for real with global.fetch replaced by a fake Uber /
   Square / Resend that RECORDS every request, so each test can assert what was
   (and was not) sent. Nothing leaves the machine. */
const assert = require('assert');
process.env.MARKET_HOLDS_FILE = require('path').join(require('os').tmpdir(), 'dacecot-holds-' + process.pid + '.json');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

const R = require('../lib/orders/reservations');
const hours = require('../lib/cms/hours');
const content = require('../lib/cms/content');
const schema = require('../lib/cms/schema');
const uber = require('../lib/delivery/uber');
const delivery = require('../lib/delivery/delivery');
const prices = require('../lib/delivery/prices');

let passed = 0;
const failures = [];
function t(name, fn) { try { fn(); passed++; } catch (e) { failures.push({ name, message: e && e.message }); } }
async function ta(name, fn) { try { await fn(); passed++; } catch (e) { failures.push({ name, message: e && (e.stack || e.message) }); } }

/* ---------- the switch ---------- */
t('site manager: one Delivery switch, OFF by default, and OFF in the live content', () => {
  const f = schema.fieldsByKey.deliveryEnabled;
  assert.ok(f && f.type === 'toggle' && f.group === 'delivery', 'deliveryEnabled toggle missing from the Delivery tab');
  assert.strictEqual(f.default, false, 'delivery must default to off');
  const live = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'content.json'), 'utf8'));
  assert.ok(live.deliveryEnabled !== true && live.deliveryEnabled !== 'true', 'content.json has delivery switched ON — it stays "Coming soon" until a real order is tested');
});

/* ---------- pure rules ---------- */
t('address: needs a numbered street and an Alberta postal code; postal is normalised', () => {
  assert.deepStrictEqual(delivery.cleanAddress({ delivery_address: ' 10123  82 Avenue NW ', delivery_postal: 't6e4e4', delivery_unit: '204' }),
    { ok: true, street: '10123 82 Avenue NW', unit: '204', postal: 'T6E 4E4' });
  assert.strictEqual(delivery.cleanAddress({ delivery_address: 'Whyte Avenue', delivery_postal: 'T6E 4E4' }).status, 400);
  assert.strictEqual(delivery.cleanAddress({ delivery_address: '10123 82 Ave', delivery_postal: '90210' }).status, 400);
  assert.strictEqual(delivery.cleanAddress({ delivery_address: '100 Queen St W', delivery_postal: 'M5H 2N2' }).status, 422);
  assert.strictEqual(delivery.cleanAddress({ delivery_address: '10123 82 <b>Ave</b>', delivery_postal: 'T6E 4E4' }).street, '10123 82 bAve/b');
});

const fakeContent = (over) => ({
  get: (k) => (over && k in over ? over[k] : content.get(k)),
  bool: (k) => (over && k in over ? over[k] === true : content.bool(k)),
  list: (k) => (over && k in over ? over[k] : content.list(k))
});
const HOURS = { marketThu: '10:00-18:00', marketWed: 'closed', marketMon: '10:00-15:00', marketSun: '10:00-18:00', firstSundayClosed: true, closedDates: ['2099-01-22 | deep cleaning'] };
t('day and time: Thursday to Sunday, in market hours, not past, not a closure', () => {
  const c = fakeContent(HOURS);
  const ok = delivery.checkWhen(c, '2099-01-15', '11:00 AM', '2099-01-10'); // a Thursday
  assert.strictEqual(ok.ok, true, JSON.stringify(ok));
  assert.strictEqual(delivery.checkWhen(c, '2099-01-14', '11:00 AM', '2099-01-10').status, 409, 'Wednesday accepted');
  assert.strictEqual(delivery.checkWhen(c, '2099-01-12', '11:00 AM', '2099-01-10').status, 409, 'Monday accepted: the market is open but sells no pasta');
  assert.strictEqual(delivery.checkWhen(c, '2099-01-15', '7:00 PM', '2099-01-10').status, 409, 'a time after the market closes accepted');
  assert.strictEqual(delivery.checkWhen(c, '2099-01-15', '', '2099-01-10').status, 400);
  assert.strictEqual(delivery.checkWhen(c, '2099-01-08', '11:00 AM', '2099-01-10').status, 400, 'a past day accepted');
  assert.strictEqual(delivery.checkWhen(c, '2099-01-22', '11:00 AM', '2099-01-10').status, 409, 'a closure day accepted');
  assert.strictEqual(delivery.checkWhen(c, '2099-02-01', '11:00 AM', '2099-01-10').status, 409, 'the first Sunday accepted while that rule is on');
});

t('Uber payloads: addresses as JSON strings, our order id, a quote id, a robo-courier only in test mode', () => {
  const shop = { name: 'da Cecot Food', street: '8137 104 Street NW', postal: 'T6E 4E4', phone: '+18258884218', notes: 'Counter' };
  const order = { id: 'ord-1234-abcd', name: 'Anna Rossi', phone: '780-555-0100', details: { item: 'Tagliatelle', quantity: '2', delivery_address: '10123 82 Avenue NW', delivery_unit: '204', delivery_postal: 'T6E 1Z9', food_cents: 2400, notes: 'Side door' } };
  const q = uber.buildQuoteRequest(uber.dropOf(order), shop);
  assert.deepStrictEqual(JSON.parse(q.pickup_address), { street_address: ['8137 104 Street NW'], city: 'Edmonton', state: 'AB', zip_code: 'T6E 4E4', country: 'CA' });
  assert.deepStrictEqual(JSON.parse(q.dropoff_address).street_address, ['10123 82 Avenue NW', '204']);
  assert.strictEqual(q.dropoff_phone_number, '+17805550100');
  assert.ok(!('pickup_ready_dt' in q), 'a time window was sent: the courier is asked for now');
  delete process.env.UBER_DIRECT_SANDBOX;
  const live = uber.buildDeliveryRequest(order, shop, 'dqt_1');
  assert.strictEqual(live.external_id, 'ord-1234-abcd');
  assert.strictEqual(live.quote_id, 'dqt_1');
  assert.strictEqual(live.idempotency_key, 'dacecot-ord-1234-abcd-0');
  assert.ok(!live.test_specifications, 'a robo-courier was requested outside test mode');
  assert.strictEqual(live.manifest_total_value, 2400);
  assert.ok(/Unit 204/.test(live.dropoff_notes) && /Side door/.test(live.dropoff_notes));
  const again = uber.buildDeliveryRequest(Object.assign({}, order, { details: Object.assign({}, order.details, { uber_attempts: 1 }) }), shop, 'dqt_2');
  assert.strictEqual(again.idempotency_key, 'dacecot-ord-1234-abcd-1', 'a re-send after a cancelled delivery reuses the first key, so Uber would return the cancelled one');
  process.env.UBER_DIRECT_SANDBOX = 'true';
  assert.ok(uber.buildDeliveryRequest(order, shop, 'dqt_1').test_specifications, 'test mode did not ask for a robo-courier');
  delete process.env.UBER_DIRECT_SANDBOX;
});

t('webhook signature: HMAC-SHA256 of the raw body, hex; anything else is refused', () => {
  const body = '{"kind":"event.delivery_status","status":"delivered"}';
  delete process.env.UBER_DIRECT_WEBHOOK_KEY;
  assert.strictEqual(uber.verifyWebhook('abc', body), false, 'verified with no signing key set');
  process.env.UBER_DIRECT_WEBHOOK_KEY = 'whk_test';
  const good = crypto.createHmac('sha256', 'whk_test').update(body).digest('hex');
  assert.strictEqual(uber.verifyWebhook(good, body), true);
  assert.strictEqual(uber.verifyWebhook(good.toUpperCase(), body), true);
  assert.strictEqual(uber.verifyWebhook(good, body + ' '), false, 'a changed body verified');
  assert.strictEqual(uber.verifyWebhook(crypto.createHmac('sha256', 'other').update(body).digest('hex'), body), false);
  assert.strictEqual(uber.verifyWebhook('', body), false);
  delete process.env.UBER_DIRECT_WEBHOOK_KEY;
});

t('Send courier: paid delivery orders only, and never two cars at once', () => {
  const base = { type: 'order', payment_status: 'paid', details: { fulfillment: 'delivery', delivery_address: '1 A St', delivery_postal: 'T6E 1Z9' } };
  assert.strictEqual(delivery.canSend(base).ok, true);
  assert.strictEqual(delivery.canSend(Object.assign({}, base, { payment_status: 'pending' })).status, 409, 'an unpaid order could be sent');
  assert.strictEqual(delivery.canSend({ type: 'order', payment_status: 'paid', details: { pickup_day: 'x' } }).status, 400, 'a pickup order could be sent');
  const withUber = (status) => Object.assign({}, base, { details: Object.assign({}, base.details, { uber: { delivery_id: 'del_1', status } }) });
  assert.strictEqual(delivery.canSend(withUber('pickup')).status, 409, 'a second courier could be sent while one is out');
  assert.strictEqual(delivery.canSend(withUber('delivered')).status, 409);
  assert.strictEqual(delivery.canSend(withUber('canceled')).ok, true, 'cannot re-send after Uber cancelled');
  assert.strictEqual(delivery.canSend(Object.assign({}, base, { details: Object.assign({}, base.details, { cancelled: true }) })).status, 409);
});

t('status updates: a cancelled or returned delivery alerts Erika once; delivered closes the order', () => {
  const order = { name: 'Anna', type: 'order', details: { fulfillment: 'delivery', item: 'Tagliatelle', uber: { delivery_id: 'del_1', status: 'pickup' } } };
  const c = delivery.applyUpdate(order, { delivery_id: 'del_1', status: 'canceled' });
  assert.ok(c.alert && /cancelled/i.test(c.alert.title), 'no alert for a cancelled delivery');
  const again = delivery.applyUpdate(Object.assign({}, order, { details: c.details }), { delivery_id: 'del_1', status: 'canceled' });
  assert.strictEqual(again.alert, null, 'the same cancellation alerted twice');
  assert.ok(delivery.applyUpdate(order, { delivery_id: 'del_1', status: 'returned' }).alert);
  const done = delivery.applyUpdate(order, { delivery_id: 'del_1', status: 'delivered' });
  assert.strictEqual(done.alert, null);
  assert.strictEqual(done.details.fulfilled, true);
  assert.strictEqual(delivery.applyUpdate(order, { delivery_id: 'del_1', status: 'dropoff' }).details.fulfilled, undefined);
});

/* ---------- the handlers, for real ---------- */
function nextThursday() {
  let iso = R.addDaysISO(R.todayISO(), 1);
  for (let i = 0; i < 60; i++, iso = R.addDaysISO(iso, 1)) {
    const p = iso.split('-').map(Number);
    if (new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay() !== 4) continue;
    const w = hours.windows(content, 'market')[4] || [];
    if (w.length && !hours.isClosedOn(content, iso)) return { iso, minutes: w[0][0] + 60 };
  }
  throw new Error('no open Thursday in the next 60 days');
}
function fmtTime(m) { const h = Math.floor(m / 60), mm = m % 60; return ((h % 12) || 12) + ':' + String(mm).padStart(2, '0') + ' ' + (h < 12 ? 'AM' : 'PM'); }

async function handlerTests() {
  const STORE = path.join(__dirname, '../.data/submissions.json');
  let snapshot = null;
  try { snapshot = fs.readFileSync(STORE, 'utf8'); } catch (e) { /* none */ }
  fs.mkdirSync(path.dirname(STORE), { recursive: true });
  const wipe = () => fs.writeFileSync(STORE, '[]');
  const stored = () => JSON.parse(fs.readFileSync(STORE, 'utf8'));
  wipe();

  const saved = {};
  ['RESEND_API_KEY', 'RESEND_FROM', 'RESEND_TO', 'DATABASE_URL', 'UBER_DIRECT_CLIENT_ID', 'UBER_DIRECT_CLIENT_SECRET', 'UBER_DIRECT_CUSTOMER_ID',
    'UBER_DIRECT_SANDBOX', 'UBER_DIRECT_WEBHOOK_KEY', 'SQUARE_ACCESS_TOKEN', 'SQUARE_LOCATION_ID', 'SQUARE_ENV'].forEach((k) => { saved[k] = process.env[k]; delete process.env[k]; });
  process.env.RESEND_API_KEY = 're_TEST_NEVER_SENT';
  process.env.RESEND_FROM = 'da Cecot <test@local.invalid>';
  process.env.RESEND_TO = 'store@local.invalid';
  const uberOn = () => { process.env.UBER_DIRECT_CLIENT_ID = 'cid'; process.env.UBER_DIRECT_CLIENT_SECRET = 'sec'; process.env.UBER_DIRECT_CUSTOMER_ID = 'cus_test'; };
  const squareOn = () => { process.env.SQUARE_ACCESS_TOKEN = 'sq_test'; process.env.SQUARE_LOCATION_ID = 'LOC'; };

  /* Fake network. `calls` is the evidence. */
  let calls = [];
  let quoteStatus = 200, quoteFee = 950, deliveryStatus = 'pending';
  const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body), json: async () => body });
  const realFetch = global.fetch;
  global.fetch = async (url, init) => {
    url = String(url);
    const body = init && init.body ? (String(init.body)[0] === '{' ? JSON.parse(init.body) : String(init.body)) : null;
    calls.push({ url, method: (init && init.method) || 'GET', body });
    if (url.includes('auth.uber.com/oauth/v2/token')) return reply(200, { access_token: 'tok', expires_in: 2592000 });
    if (url.endsWith('/delivery_quotes')) return quoteStatus === 200 ? reply(200, { id: 'dqt_test', fee: quoteFee, currency: 'cad', duration: 38 }) : reply(quoteStatus, { code: 'address_undeliverable', message: 'The specified location is not in a deliverable area.' });
    if (/\/deliveries$/.test(url)) return reply(200, { id: 'del_test', quote_id: body.quote_id, fee: 1010, status: 'pending', tracking_url: 'https://www.ubereats.com/orders/track-test', live_mode: false });
    if (/\/deliveries\/del_test\/cancel$/.test(url)) return reply(200, { id: 'del_test', status: 'canceled' });
    if (/\/deliveries\/del_test$/.test(url)) return reply(200, { id: 'del_test', status: deliveryStatus, courier: { name: 'Sam', vehicle_type: 'car' } });
    if (url.includes('squareup') && url.includes('/payment-links')) return reply(200, { payment_link: { id: 'pl_1', url: 'https://sandbox.square.link/u/TESTLINK', order_id: 'sqord_1' } });
    if (url.includes('api.resend.com')) return reply(200, { id: 'mail' });
    return reply(404, {});
  };
  const sent = (frag) => calls.filter((c) => c.url.includes(frag));

  const realBool = content.bool;
  let switchOn = false;
  content.bool = (k) => (k === 'deliveryEnabled' ? switchOn : realBool(k));
  prices.setLookup(() => null);
  uber.invalidateToken();

  const send = require('../api/send.js');
  const call = async (handler, req) => {
    const r = { _s: 0, _j: null };
    r.status = (c) => { r._s = c; return r; };
    r.json = (j) => { r._j = j; return r; };
    r.setHeader = () => {};
    r.end = () => {};
    await handler(Object.assign({ method: 'POST', headers: {}, url: '/x' }, req), r);
    return r;
  };
  const when = nextThursday();
  const order = (over) => Object.assign({
    _subject: 'Pasta Shop Order: Tagliatelle', item: 'Tagliatelle', quantity: '2', fulfillment: 'delivery',
    delivery_day: when.iso, delivery_time: fmtTime(when.minutes),
    delivery_address: '10123 82 Avenue NW', delivery_unit: '204', delivery_postal: 't6e 1z9',
    name: 'Anna Rossi', phone: '780-555-0100', email: 'anna@example.invalid', allergies: 'none'
  }, over || {});
  const fresh = () => { calls = []; wipe(); quoteStatus = 200; quoteFee = 950; };

  try {
    await ta('switch OFF: a delivery order is refused, nothing stored, Uber and Square never called', async () => {
      fresh(); switchOn = false; uberOn(); squareOn(); prices.setLookup(() => 1200);
      const r = await call(send, { body: order() });
      assert.strictEqual(r._s, 409, JSON.stringify(r._j));
      assert.strictEqual(r._j.error, delivery.NOT_YET);
      assert.strictEqual(stored().length, 0, 'the refused order was stored');
      assert.strictEqual(calls.length, 0, 'something was called: ' + calls.map((c) => c.url).join(', '));
      const q = await call(send, { body: { action: 'delivery_quote', delivery_address: '10123 82 Avenue NW', delivery_postal: 'T6E 1Z9' } });
      assert.strictEqual(q._s, 409);
      assert.strictEqual(sent('uber.com').length, 0, 'a quote was asked from Uber while delivery is off');
    });

    await ta('switch ON, Uber keys missing: refused, nothing stored', async () => {
      fresh(); switchOn = true; delete process.env.UBER_DIRECT_CLIENT_ID; squareOn(); prices.setLookup(() => 1200);
      const r = await call(send, { body: order() });
      assert.strictEqual(r._s, 409, JSON.stringify(r._j));
      assert.strictEqual(stored().length, 0);
    });

    await ta('switch ON, no Square price for the pasta (today\'s state): refused before any checkout — even with a price typed in by the browser', async () => {
      fresh(); switchOn = true; uberOn(); squareOn(); prices.setLookup(() => null);
      const r = await call(send, { body: order({ price: '$12.00', food_cents: 2400 }) });
      assert.strictEqual(r._s, 409, JSON.stringify(r._j));
      assert.strictEqual(r._j.error, delivery.NOT_YET);
      assert.strictEqual(sent('squareup').length, 0, 'a Square checkout was made for a price the server does not know');
      assert.strictEqual(stored().length, 0);
    });

    await ta('fee check: Uber\'s quote for the address, and it books nothing', async () => {
      fresh(); switchOn = true; uberOn();
      const q = await call(send, { body: { action: 'delivery_quote', delivery_address: '10123 82 Avenue NW', delivery_postal: 't6e1z9' } });
      assert.strictEqual(q._s, 200, JSON.stringify(q._j));
      assert.deepStrictEqual([q._j.fee, q._j.fee_cents, q._j.minutes, q._j.postal], ['$9.50', 950, 38, 'T6E 1Z9']);
      assert.strictEqual(sent('/delivery_quotes').length, 1);
      assert.strictEqual(calls.filter((c) => /\/deliveries(\/|$)/.test(c.url)).length, 0, 'a fee check created a delivery');
      assert.strictEqual(stored().length, 0);
    });

    await ta('the full order: server price + Uber\'s fee in ONE Square checkout; the browser\'s numbers are ignored', async () => {
      fresh(); switchOn = true; uberOn(); squareOn(); prices.setLookup((name) => (name === 'Tagliatelle' ? 1200 : null));
      const r = await call(send, { body: order({ price: '$0.01', delivery_fee_cents: 1, delivery_fee: '$0.01', order_total: '$0.02', pay_link: 'https://square.link/u/ATTACKER', uber: { delivery_id: 'x' } }) });
      assert.strictEqual(r._s, 200, JSON.stringify(r._j));
      assert.strictEqual(r._j.pay_url, 'https://sandbox.square.link/u/TESTLINK');
      assert.strictEqual(r._j.total, '$33.50');
      const sq = sent('/payment-links');
      assert.strictEqual(sq.length, 1, 'expected exactly one Square checkout');
      assert.strictEqual(sq[0].body.quick_pay.price_money.amount, 2 * 1200 + 950, 'Square was asked for the wrong total');
      assert.strictEqual(calls.filter((c) => /\/deliveries$/.test(c.url)).length, 0, 'placing the order booked a courier');
      const rows = stored();
      assert.strictEqual(rows.length, 1);
      const o = rows[0];
      assert.strictEqual(o.type, 'order');
      assert.strictEqual(o.amount_cents, 3350);
      assert.strictEqual(o.payment_status, 'pending');
      assert.strictEqual(o.payment_link_url, 'https://sandbox.square.link/u/TESTLINK');
      assert.strictEqual(o.square_order_id, 'sqord_1', 'Square\'s paid notice could not find this order');
      assert.strictEqual(o.details.fulfillment, 'delivery');
      assert.strictEqual(o.details.delivery_fee_cents, 950);
      assert.strictEqual(o.details.food_cents, 2400);
      assert.strictEqual(o.details.delivery_postal, 'T6E 1Z9');
      assert.strictEqual(o.details.uber, undefined, 'the browser planted a courier record');
      assert.strictEqual(o.details.pickup_day, undefined);
      const mails = sent('api.resend.com');
      assert.ok(mails.some((m) => m.body.to[0] === 'anna@example.invalid' && m.body.html.includes('https://sandbox.square.link/u/TESTLINK') && m.body.html.includes('$33.50')), 'the guest email lacks the checkout link or the total');
      assert.ok(!mails.some((m) => m.body.html.includes('ATTACKER')), 'a browser-supplied pay link reached an email');
    });

    await ta('an address Uber will not drive to: refused with the reason, no checkout, nothing stored', async () => {
      fresh(); switchOn = true; uberOn(); squareOn(); prices.setLookup(() => 1200); quoteStatus = 400;
      const r = await call(send, { body: order() });
      assert.strictEqual(r._s, 422, JSON.stringify(r._j));
      assert.ok(/Uber cannot deliver to that address/.test(r._j.error), r._j.error);
      assert.strictEqual(sent('squareup').length, 0);
      assert.strictEqual(stored().length, 0);
    });

    await ta('a Wednesday, or a time outside market hours: refused', async () => {
      fresh(); switchOn = true; uberOn(); squareOn(); prices.setLookup(() => 1200);
      const wed = await call(send, { body: order({ delivery_day: R.addDaysISO(when.iso, -1) }) });
      assert.ok(wed._s === 409 || wed._s === 400, 'Wednesday delivery accepted: ' + JSON.stringify(wed._j));
      const late = await call(send, { body: order({ delivery_time: '11:30 PM' }) });
      assert.strictEqual(late._s, 409, JSON.stringify(late._j));
      assert.strictEqual(stored().length, 0);
    });

    await ta('pickup is untouched: a pickup order still goes through, with no delivery fields and no Uber or Square call', async () => {
      fresh(); switchOn = true; uberOn(); squareOn(); prices.setLookup(() => 1200);
      const r = await call(send, { body: order({ fulfillment: 'pickup', size: '450 g', pickup_day: when.iso, pickup_time: fmtTime(when.minutes), delivery_day: undefined, delivery_time: undefined }) });
      assert.strictEqual(r._s, 200, JSON.stringify(r._j));
      assert.strictEqual(r._j.pay_url, undefined);
      const o = stored()[0];
      assert.strictEqual(o.details.fulfillment, undefined);
      assert.strictEqual(o.details.delivery_address, undefined, 'a pickup order kept an address');
      assert.strictEqual(o.details.pickup_day, when.iso);
      assert.strictEqual(sent('uber.com').length + sent('squareup').length, 0);
    });

    /* Erika's prices (2026-12-07): the server prices a pickup order from
       lib/delivery/price-list.js by pasta and size; the browser's price is
       never used. */
    // Rigatoni and Spaghetti are made to order since 2026-12-21: next week only.
    const nextWeek = require('../lib/market/calendar').marketDays(content, [{ item: 'Rigatoni' }], 'pickup')[0].iso;
    const pickupOrder = (over) => order(Object.assign({ fulfillment: 'pickup', pickup_day: when.iso, pickup_time: fmtTime(when.minutes), delivery_day: undefined, delivery_time: undefined }, over));
    await ta('pickup prices: 2 × Tagliatelle 450 g = $25.90 from Erika\'s list, whatever price the browser sent', async () => {
      fresh(); switchOn = false;
      const r = await call(send, { body: pickupOrder({ size: '450 g', quantity: '2', price: '$0.01' }) });
      assert.strictEqual(r._s, 200, JSON.stringify(r._j));
      const o = stored()[0];
      assert.strictEqual(o.details.size, '450 g');
      assert.strictEqual(o.amount_cents, 2590, 'Tagliatelle 450 g is $12.95 on Erika\'s list');
    });
    await ta('pickup prices: Rigatoni 1 kg = $24.95; the trial pack is $3.50', async () => {
      fresh(); switchOn = false;
      let r = await call(send, { body: pickupOrder({ _subject: 'Pasta Shop Order: Rigatoni', item: 'Rigatoni', size: '1 kg', quantity: '1', pickup_day: nextWeek }) });
      assert.strictEqual(r._s, 200, JSON.stringify(r._j));
      assert.strictEqual(stored()[0].amount_cents, 2495);
      fresh();
      r = await call(send, { body: pickupOrder({ _subject: 'Pasta Shop Order: Rigatoni', item: 'Rigatoni', size: '175 g trial pack', quantity: '1', pickup_day: nextWeek }) });
      assert.strictEqual(r._s, 200, JSON.stringify(r._j));
      assert.strictEqual(stored()[0].amount_cents, 350);
    });
    await ta('pickup prices refused: no size, a size not sold, two trial packs, a trial pack on a long pasta', async () => {
      fresh(); switchOn = false;
      const bad = async (over, re) => {
        const r = await call(send, { body: pickupOrder(over) });
        assert.strictEqual(r._s, 400, JSON.stringify(over) + ' → ' + JSON.stringify(r._j));
        assert.ok(re.test(r._j.error), r._j.error);
      };
      await bad({ size: '' }, /choose a size for Tagliatelle/);
      await bad({ size: '250 g' }, /choose a size/);
      await bad({ item: 'Rigatoni', size: '175 g trial pack', quantity: '2' }, /one per customer/);
      await bad({ size: '175 g trial pack' }, /choose a size/);
      assert.strictEqual(stored().length, 0, 'a refused order was stored');
    });
    await ta('pickup prices: a pasta Erika has not priced (Spaghetti) goes through with a size and no price', async () => {
      fresh(); switchOn = false;
      const r = await call(send, { body: pickupOrder({ _subject: 'Pasta Shop Order: Spaghetti', item: 'Spaghetti', size: '450 g', price: '$9.99', pickup_day: nextWeek }) });
      assert.strictEqual(r._s, 200, JSON.stringify(r._j));
      const o = stored()[0];
      assert.ok(o.amount_cents == null, 'an amount was made up for an unpriced pasta: ' + o.amount_cents);
      assert.strictEqual(o.details.size, '450 g', 'the kitchen cannot tell how much to make');
    });

    /* ----- site manager: Send courier ----- */
    const auth = require('../lib/cms/auth');
    const realAuth = auth.requireAuth;
    auth.requireAuth = () => ({ email: 'erika@test' });
    const admin = require('../api/admin/orders.js');
    const store = require('../lib/orders/store');
    try {
      await ta('Send courier: refused while unpaid; once paid it quotes, books ONE delivery with that quote, emails the tracking link; a second tap is refused', async () => {
        fresh(); switchOn = true; uberOn(); squareOn(); prices.setLookup(() => 1200);
        await call(send, { body: order() });
        const id = stored()[0].id;
        calls = [];
        const early = await call(admin, { body: { id, action: 'send_courier' } });
        assert.strictEqual(early._s, 409, JSON.stringify(early._j));
        assert.strictEqual(calls.filter((c) => /\/deliveries$/.test(c.url)).length, 0, 'a courier was booked for an unpaid order');
        await store.markPaid(id, { paidAt: new Date().toISOString() });
        const go = await call(admin, { body: { id, action: 'send_courier' } });
        assert.strictEqual(go._s, 200, JSON.stringify(go._j));
        const made = calls.filter((c) => /\/deliveries$/.test(c.url));
        assert.strictEqual(made.length, 1);
        assert.strictEqual(made[0].body.quote_id, 'dqt_test');
        assert.strictEqual(made[0].body.external_id, id);
        assert.strictEqual(made[0].body.dropoff_phone_number, '+17805550100');
        assert.strictEqual(JSON.parse(made[0].body.dropoff_address).zip_code, 'T6E 1Z9');
        const o = stored()[0];
        assert.strictEqual(o.details.uber.delivery_id, 'del_test');
        assert.strictEqual(o.details.uber.fee_cents, 1010, 'what Uber charged is not on the order');
        assert.strictEqual(o.details.delivery_fee_cents, 950, 'what the guest paid was overwritten');
        assert.ok(sent('api.resend.com').some((m) => m.body.to[0] === 'anna@example.invalid' && m.body.html.includes('track-test')), 'the guest was not emailed the tracking link');
        calls = [];
        const twice = await call(admin, { body: { id, action: 'send_courier' } });
        assert.strictEqual(twice._s, 409, JSON.stringify(twice._j));
        assert.strictEqual(calls.filter((c) => /\/deliveries$/.test(c.url)).length, 0, 'a second courier was booked');
      });

      await ta('Refresh status reads Uber; Cancel courier calls it off', async () => {
        const id = stored()[0].id;
        deliveryStatus = 'pickup';
        const r = await call(admin, { body: { id, action: 'refresh_delivery' } });
        assert.strictEqual(r._s, 200, JSON.stringify(r._j));
        assert.strictEqual(stored()[0].details.uber.status, 'pickup');
        assert.strictEqual(stored()[0].details.uber.courier.name, 'Sam');
        calls = [];
        const c = await call(admin, { body: { id, action: 'cancel_courier' } });
        assert.strictEqual(c._s, 200, JSON.stringify(c._j));
        assert.strictEqual(sent('/deliveries/del_test/cancel').length, 1);
        assert.strictEqual(stored()[0].details.uber.status, 'canceled');
      });

      await ta('Send courier is refused on a pickup order', async () => {
        fresh(); switchOn = true; uberOn();
        await call(send, { body: order({ fulfillment: 'pickup', size: '450 g', pickup_day: when.iso, pickup_time: fmtTime(when.minutes) }) });
        const id = stored()[0].id;
        await store.markPaid(id, { paidAt: new Date().toISOString() });
        calls = [];
        const r = await call(admin, { body: { id, action: 'send_courier' } });
        assert.strictEqual(r._s, 400, JSON.stringify(r._j));
        assert.strictEqual(sent('uber.com').length, 0);
      });

      /* ----- site manager: an Uber Erika orders for a customer (Haruun, 2026-12-07) ----- */
      const pickup = () => order({ fulfillment: 'pickup', size: '450 g', pickup_day: when.iso, pickup_time: fmtTime(when.minutes) });
      const to = { delivery_address: '9909 102 Street NW', delivery_unit: '', delivery_postal: 't5k 2j5' };
      const booked = () => calls.filter((c) => /\/deliveries$/.test(c.url));

      await ta('Send by Uber, the price: Uber\'s live quote for the address Erika typed; books nothing, changes nothing, emails nobody', async () => {
        fresh(); switchOn = false; uberOn();
        await call(send, { body: pickup() });
        const id = stored()[0].id;
        const before = JSON.stringify(stored());
        calls = [];
        const q = await call(admin, { body: Object.assign({ id, action: 'uber_quote' }, to) });
        assert.strictEqual(q._s, 200, JSON.stringify(q._j));
        assert.strictEqual(q._j.quote.fee_cents, 950);
        assert.strictEqual(q._j.quote.address.postal, 'T5K 2J5');
        assert.strictEqual(sent('/delivery_quotes').length, 1);
        assert.strictEqual(booked().length, 0, 'asking the price booked a courier');
        assert.strictEqual(sent('api.resend.com').length, 0, 'asking the price sent an email');
        assert.strictEqual(JSON.stringify(stored()), before, 'asking the price changed the order');
        const bad = await call(admin, { body: { id, action: 'uber_quote', delivery_address: '9909 102 Street NW', delivery_postal: 'M5V 2T6' } });
        assert.ok(bad._s >= 400, 'a postal code outside Alberta was quoted');
        assert.ok(!/pickup/i.test(bad._j.error), 'Erika was told to "choose pickup": ' + bad._j.error);
      });

      await ta('Send by Uber on a pickup pasta order (unpaid, switch OFF): ONE courier, Uber\'s fee added to the order total, guest emailed; a second tap is refused', async () => {
        fresh(); switchOn = false; uberOn();
        await call(send, { body: pickup() });
        const id = stored()[0].id;
        await store.update(id, { amount_cents: 2400 });
        calls = [];
        const go = await call(admin, { body: Object.assign({ id, action: 'arrange_delivery' }, to) });
        assert.strictEqual(go._s, 200, JSON.stringify(go._j));
        assert.strictEqual(booked().length, 1);
        assert.strictEqual(booked()[0].body.external_id, id);
        assert.strictEqual(JSON.parse(booked()[0].body.dropoff_address).zip_code, 'T5K 2J5');
        const o = stored()[0];
        assert.strictEqual(o.details.staff_delivery, true);
        assert.strictEqual(o.details.fulfillment, 'delivery');
        assert.strictEqual(o.details.fulfillment_was, 'pickup');
        assert.strictEqual(o.details.delivery_fee_cents, 1010, 'the fee on the order is not what Uber charged');
        assert.strictEqual(o.details.food_cents, 2400);
        assert.strictEqual(o.amount_cents, 3410, 'the order total is not food + Uber\'s fee');
        assert.ok(/\$10\.10 delivery added/.test(go._j.emailed), go._j.emailed);
        assert.ok(sent('api.resend.com').some((m) => m.body.to[0] === 'anna@example.invalid' && m.body.html.includes('track-test')), 'the guest was not emailed the tracking link');
        assert.strictEqual(sent('squareup').length, 0, 'the site tried to charge the customer');
        calls = [];
        const twice = await call(admin, { body: Object.assign({ id, action: 'arrange_delivery' }, to) });
        assert.strictEqual(twice._s, 409, JSON.stringify(twice._j));
        assert.strictEqual(booked().length, 0, 'a second courier was booked');
        assert.strictEqual(stored()[0].amount_cents, 3410, 'the fee was added twice');
      });

      await ta('Send by Uber: cancelling the courier takes the fee back off; sending again adds it once, with a new Uber key', async () => {
        const id = stored()[0].id;
        const c = await call(admin, { body: { id, action: 'cancel_courier' } });
        assert.strictEqual(c._s, 200, JSON.stringify(c._j));
        assert.strictEqual(stored()[0].amount_cents, 2400, 'the fee stayed on the order after the courier was cancelled');
        assert.strictEqual(stored()[0].details.delivery_fee_cents, null);
        calls = [];
        const again = await call(admin, { body: Object.assign({ id, action: 'arrange_delivery' }, to) });
        assert.strictEqual(again._s, 200, JSON.stringify(again._j));
        assert.strictEqual(booked().length, 1);
        assert.strictEqual(booked()[0].body.idempotency_key, 'dacecot-' + id + '-1', 'the cancelled delivery\'s key was reused, so Uber would return the cancelled one');
        assert.strictEqual(stored()[0].amount_cents, 3410, 'the second fee was stacked on the first');
      });

      await ta('Send by Uber on a catering inquiry: the real form\'s subject is eligible; no food amount, so the fee is recorded and no total is invented', async () => {
        fresh(); uberOn();
        const html = fs.readFileSync(path.join(__dirname, '../catering.html'), 'utf8');
        const subject = (html.match(/data-subject="([^"]+)"/) || [])[1];
        assert.ok(subject, 'no subject on the catering form');
        await call(send, { body: { _subject: subject, name: 'Marco Bianchi', email: 'marco@example.invalid', phone: '780-555-0111', guest_count: '40', event_date: '2099-01-10', notes: 'Office lunch' } });
        const row = stored()[0];
        assert.strictEqual(row.type, 'contact');
        const list = await call(admin, { method: 'GET', url: '/api/admin/orders' });
        assert.strictEqual(list._j.orders.find((x) => x.id === row.id).uber_ok, true, 'the catering inquiry does not offer Send by Uber');
        calls = [];
        const go = await call(admin, { body: Object.assign({ id: row.id, action: 'arrange_delivery' }, to) });
        assert.strictEqual(go._s, 200, JSON.stringify(go._j));
        assert.strictEqual(booked().length, 1);
        const o = stored()[0];
        assert.strictEqual(o.details.delivery_fee_cents, 1010);
        assert.ok(o.amount_cents == null, 'a total was made up for an order with no food amount: ' + o.amount_cents);
        const mail = sent('api.resend.com').find((m) => m.body.to[0] === 'marco@example.invalid');
        assert.ok(mail && !/fresh pasta/i.test(mail.body.html), 'the catering guest was told their "fresh pasta" is on the way');
      });

      await ta('Send by Uber is refused: a general message, a class booking, a guest\'s own delivery order, a cancelled order, and with Uber not connected', async () => {
        fresh(); switchOn = true; uberOn(); squareOn(); prices.setLookup(() => 1200);
        await call(send, { body: { _subject: 'Message from the website', name: 'Lia', email: 'lia@example.invalid', message: 'Hello' } });
        const general = stored()[0];
        assert.strictEqual(general.type, 'contact');
        await call(send, { body: order() });
        const guestDelivery = stored().find((x) => x.type === 'order');
        await call(send, { body: pickup() });
        const cancelled = stored().find((x) => x.type === 'order' && x.id !== guestDelivery.id);
        await store.update(cancelled.id, { details: Object.assign({}, cancelled.details, { cancelled: true }) });
        calls = [];
        const g = await call(admin, { body: Object.assign({ id: general.id, action: 'arrange_delivery' }, to) });
        assert.strictEqual(g._s, 400, JSON.stringify(g._j));
        const d = await call(admin, { body: Object.assign({ id: guestDelivery.id, action: 'arrange_delivery' }, to) });
        assert.strictEqual(d._s, 409, JSON.stringify(d._j));
        const x = await call(admin, { body: Object.assign({ id: cancelled.id, action: 'arrange_delivery' }, to) });
        assert.strictEqual(x._s, 409, JSON.stringify(x._j));
        assert.strictEqual(delivery.canArrange({ type: 'class', details: {} }).status, 400);
        assert.strictEqual(delivery.canArrange({ type: 'reservation', details: {} }).status, 400);
        fresh(); switchOn = false; delete process.env.UBER_DIRECT_CLIENT_ID;
        await call(send, { body: pickup() });
        const off = await call(admin, { body: Object.assign({ id: stored()[0].id, action: 'arrange_delivery' }, to) });
        assert.strictEqual(off._s, 409, JSON.stringify(off._j));
        assert.strictEqual(sent('uber.com').length, 0, 'Uber was called for a refused request');
        assert.strictEqual(stored()[0].details.staff_delivery, undefined);
      });
    } finally { auth.requireAuth = realAuth; }

    await ta('Send by Uber needs the site manager session: without one, 401 and Uber is never called', async () => {
      fresh(); switchOn = false; uberOn();
      await call(send, { body: order({ fulfillment: 'pickup', size: '450 g', pickup_day: when.iso, pickup_time: fmtTime(when.minutes) }) });
      const id = stored()[0].id;
      calls = [];
      for (const action of ['uber_quote', 'arrange_delivery']) {
        const r = await call(admin, { body: { id, action, delivery_address: '9909 102 Street NW', delivery_postal: 'T5K 2J5' } });
        assert.strictEqual(r._s, 401, action + ' answered ' + r._s);
      }
      assert.strictEqual(sent('uber.com').length, 0);
    });

    /* ----- Uber's webhook ----- */
    const dispatch = require('../lib/notify/dispatch');
    const realNotify = dispatch.notify;
    let alerts = [];
    dispatch.notify = async (n) => { alerts.push(n); };
    const hook = require('../api/uber/webhook.js');
    const signed = (obj, key) => { const raw = JSON.stringify(obj); return { body: raw, headers: { 'x-uber-signature': crypto.createHmac('sha256', key).update(raw).digest('hex') } }; };
    try {
      await ta('webhook: a signed "canceled" event updates the order and alerts Erika; unsigned, wrong-key and foreign events change nothing', async () => {
        fresh(); switchOn = true; uberOn(); squareOn(); prices.setLookup(() => 1200);
        await call(send, { body: order() });
        const id = stored()[0].id;
        await store.update(id, { payment_status: 'paid', details: Object.assign({}, stored()[0].details, { uber: { delivery_id: 'del_test', status: 'pickup' } }) });
        alerts = []; // the new-order bell from placing it is not what this counts
        const ev = { kind: 'event.delivery_status', delivery_id: 'del_test', status: 'canceled', data: { id: 'del_test', status: 'canceled', external_id: id } };

        delete process.env.UBER_DIRECT_WEBHOOK_KEY;
        assert.strictEqual((await call(hook, signed(ev, 'whk_test')))._s, 503);
        process.env.UBER_DIRECT_WEBHOOK_KEY = 'whk_test';
        assert.strictEqual((await call(hook, signed(ev, 'wrong-key')))._s, 401);
        assert.strictEqual((await call(hook, { body: JSON.stringify(ev), headers: {} }))._s, 401);
        const other = Object.assign({}, ev, { delivery_id: 'del_other', data: { id: 'del_other', status: 'canceled', external_id: id } });
        const o1 = await call(hook, signed(other, 'whk_test'));
        assert.strictEqual(o1._j.matched, false, 'an event for a different delivery matched this order');
        assert.strictEqual(stored()[0].details.uber.status, 'pickup', 'a refused event changed the order');
        assert.strictEqual(alerts.length, 0);

        const ok = await call(hook, signed(ev, 'whk_test'));
        assert.strictEqual(ok._s, 200);
        assert.strictEqual(ok._j.matched, true, JSON.stringify(ok._j));
        assert.strictEqual(stored()[0].details.uber.status, 'canceled');
        assert.strictEqual(alerts.length, 1);
        assert.ok(/cancelled/i.test(alerts[0].title));
      });
    } finally { dispatch.notify = realNotify; }
  } finally {
    content.bool = realBool;
    prices.setLookup(null);
    global.fetch = realFetch;
    Object.keys(saved).forEach((k) => { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; });
    if (snapshot === null) fs.rmSync(STORE, { force: true });
    else fs.writeFileSync(STORE, snapshot);
  }
}

(async () => {
  await ta('prices: nothing has a price until Square retail supplies one (so delivery cannot open early)', async () => {
    assert.strictEqual(await prices.priceCents('Tagliatelle'), null);
    prices.setLookup(() => { throw new Error('catalogue down'); });
    assert.strictEqual(await prices.priceCents('Tagliatelle'), null, 'a failed lookup produced a price');
    prices.setLookup(() => 12.5);
    assert.strictEqual(await prices.priceCents('Tagliatelle'), null, 'a non-integer price was accepted');
    prices.setLookup(null);
  });
  await handlerTests();
  if (failures.length) {
    console.error(failures.length + ' FAILED, ' + passed + ' passed');
    failures.forEach((f) => console.error('  ✗ ' + f.name + '\n      ' + f.message));
    process.exit(1);
  }
  console.log('✓ ' + passed + ' delivery tests passed');
})();
