/* The weekly market (lib/market/, 2026-12-21): Sunday cut-off, weekly limits,
   the real checkout and the Square webhook that confirms it.

   What this file would catch if it broke:
     - two guests both getting the last kilo, or a week's bar not starting full;
     - an order let in after the Sunday cut-off for that week, or for a day the
       kitchen is not making it;
     - a guest charged a total the server did not work out;
     - a preview reaching real cards, Erika's inbox, her orders or the live bars;
     - a guest reaching checkout while the switch is off;
     - stock lost when Square is down, or kept by an order that was cancelled.

   The network is faked and every request is recorded. The store and the holds
   are the real local (file) backends, moved aside first and put back after. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ENV = ['DATABASE_URL', 'SESSION_SECRET', 'RESEND_API_KEY', 'SQUARE_ACCESS_TOKEN', 'SQUARE_LOCATION_ID', 'SQUARE_ENV', 'SQUARE_WEBHOOK_SIGNATURE_KEY', 'SQUARE_WEBHOOK_URL',
  'UBER_DIRECT_CLIENT_ID', 'UBER_DIRECT_CLIENT_SECRET', 'UBER_DIRECT_CUSTOMER_ID', 'UBER_DIRECT_SANDBOX', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'SITE_URL'];
const savedEnv = {}; ENV.forEach((k) => { savedEnv[k] = process.env[k]; delete process.env[k]; });

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, '.data'), ASIDE = path.join(ROOT, '.data-aside-' + process.pid);
if (fs.existsSync(DATA)) fs.renameSync(DATA, ASIDE);

const content = require('../lib/cms/content');
const store = require('../lib/orders/store');
const calendar = require('../lib/market/calendar');
const catalog = require('../lib/market/catalog');
const holds = require('../lib/market/holds');
const checkout = require('../lib/market/checkout');
const shops = require('../lib/market/shops');
const auth = require('../lib/cms/auth');

let passed = 0; const failures = [];
async function t(name, fn) { try { await fn(); passed++; } catch (e) { failures.push(name + '\n      ' + (e && (e.stack || e.message))); } }

const MON = '2027-02-01', SUN = '2027-02-07';   // one order week, no closures in it
const iso = (l) => l.map((d) => d.iso);

(async () => {
  const realFetch = global.fetch, realBool = content.bool, realNum = content.num;
  let calls = [], squareUp = true;
  const reply = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
  global.fetch = async (url, init) => {
    url = String(url);
    const body = init && init.body ? (() => { try { return JSON.parse(init.body); } catch (e) { return String(init.body); } })() : null;
    calls.push({ url, body });
    if (url.includes('/payment-links')) return squareUp ? reply(200, { payment_link: { id: 'PL', url: 'https://square.link/u/test', order_id: 'SQ-' + calls.length } }) : reply(500, { errors: [{ detail: 'down' }] });
    if (url.includes('oauth')) return reply(200, { access_token: 'tok', expires_in: 9999 });
    if (url.endsWith('/delivery_quotes')) return reply(200, { id: 'q', fee: 950, currency: 'cad', duration: 30 });
    return reply(200, { id: 'ok' });
  };
  const to = (frag) => calls.filter((c) => c.url.includes(frag));
  const flags = { cartEnabled: false, deliveryEnabled: false };
  content.bool = (k) => (k in flags ? flags[k] : realBool(k));

  const production = () => { process.env.SQUARE_ACCESS_TOKEN = 'x'; process.env.SQUARE_LOCATION_ID = 'LOC'; process.env.SQUARE_ENV = 'production'; process.env.SQUARE_WEBHOOK_SIGNATURE_KEY = 'whk'; };
  const sandbox = () => { production(); process.env.SQUARE_ENV = 'sandbox'; };
  const uberOn = () => { process.env.UBER_DIRECT_CLIENT_ID = 'a'; process.env.UBER_DIRECT_CLIENT_SECRET = 'b'; process.env.UBER_DIRECT_CUSTOMER_ID = 'c'; process.env.UBER_DIRECT_SANDBOX = 'true'; };
  const wipe = () => { fs.rmSync(DATA, { recursive: true, force: true }); calls = []; squareUp = true; };
  const person = { name: 'Anna Rossi', phone: '780-555-0100', email: 'anna@example.invalid', allergies: 'None' };
  const cartOf = (over) => Object.assign({ items: [{ item: 'Bucatini', size: '1 kg', quantity: 2 }], fulfillment: 'pickup', day: '2027-02-11', time: '11:00 AM' }, person, over || {});
  const today = { today: MON };
  const left = async (item, bucket, mode, over) => (await checkout.stockNow(mode || 'live', over || today)).items[item][bucket || 'pickup'].left;

  try {
    /* ---------- the week ---------- */
    await t('Sunday is the last day to order for the next week; Monday starts a new one', () => {
      const want = ['2027-02-11', '2027-02-12', '2027-02-13', '2027-02-14'];
      [MON, '2027-02-04', SUN].forEach((d) => assert.deepStrictEqual(iso(calendar.marketDays(content, [{ item: 'Bucatini' }], 'pickup', { today: d })), want, 'ordered ' + d));
      assert.deepStrictEqual(iso(calendar.marketDays(content, [{ item: 'Bucatini' }], 'pickup', { today: '2027-02-08' })), ['2027-02-18', '2027-02-19', '2027-02-20', '2027-02-21'], 'a Monday order went into the week already being made');
      assert.deepStrictEqual(iso(calendar.marketDays(content, [{ item: 'Bucatini' }], 'delivery', { today: SUN })), ['2027-02-10'], 'delivery is not the Wednesday of the week it is made');
    });
    await t('always-available pasta: any pasta day from today, or any later Wednesday; one made-to-order pasta moves the whole cart to next week', () => {
      const tag = [{ item: 'Tagliatelle' }];
      assert.strictEqual(calendar.marketDays(content, tag, 'pickup', { today: '2027-02-04', minutes: 600 })[0].iso, '2027-02-04');
      calendar.marketDays(content, tag, 'delivery', { today: '2027-02-03' }).forEach((d) => { assert.strictEqual(calendar.dow(d.iso), 3); assert.notStrictEqual(d.iso, '2027-02-03', 'same-day delivery offered'); });
      assert.strictEqual(calendar.marketDays(content, tag.concat({ item: 'Gigli' }), 'pickup', { today: '2027-02-04' })[0].iso, '2027-02-11');
      const late = calendar.marketDays(content, tag, 'pickup', { today: '2027-02-04', minutes: 17 * 60 })[0];
      assert.ok(!late.times.includes('5:00 PM') && late.times.includes('5:30 PM'), 'a time already gone today is offered: ' + late.times);
    });
    await t('a closed day is never offered', () => {
      const shut = Object.assign({}, content, { get: (k) => (k === 'closedDates' ? ['2027-02-12'] : content.get(k)), list: (k) => (k === 'closedDates' ? ['2027-02-12'] : content.list(k)) });
      assert.ok(!iso(calendar.marketDays(shut, [{ item: 'Bucatini' }], 'pickup', today)).includes('2027-02-12'));
    });

    /* ---------- the limits ---------- */
    await t('the limits are the ones agreed on 2026-12-21: 5 kg a shape, 10 lasagne, pickup and delivery apart', async () => {
      const s = await checkout.stockNow('live', today);
      assert.deepStrictEqual(Object.keys(s.items), ['Spaghetti', 'Bucatini', 'Mafalde', 'Rigatoni', 'Fusilli', 'Paccheri', 'Gigli', 'Baked Lasagne']);
      Object.keys(s.items).forEach((n) => ['pickup', 'delivery'].forEach((b) => assert.strictEqual(s.items[n][b].limit, n === 'Baked Lasagne' ? 10 : 5000, n + ' ' + b)));
      catalog.ALWAYS.forEach((n) => assert.ok(!s.items[n], n + ' is always available but has a limit'));
      assert.strictEqual(s.cutoff, SUN);
    });
    await t('the last kilo is sold once, whoever asks first, and a refused order takes nothing', async () => {
      wipe();
      const line = (g) => [{ bucket: 'pickup', period: MON, item: 'Gigli', amount: g, limit: 5000 }];
      assert.ok((await holds.take('a', line(4000), 30)).ok);
      const both = await Promise.all([holds.take('b', line(1000), 30), holds.take('c', line(1000), 30)]);
      assert.strictEqual(both.filter((r) => r.ok).length, 1, 'the last kilo was sold ' + both.filter((r) => r.ok).length + ' times');
      const two = await holds.take('d', [{ bucket: 'pickup', period: MON, item: 'Fusilli', amount: 450, limit: 5000 }].concat(line(175)), 30);
      assert.deepStrictEqual(two, { ok: false, item: 'Gigli', left: 0 });
      assert.strictEqual((await holds.used('pickup', MON)).Fusilli, undefined, 'a refused order kept part of its stock');
      assert.strictEqual((await holds.take('e', line(3000).concat(line(3000)).map((l) => Object.assign(l, { period: 'other' })), 30)).ok, false, 'two sizes of one pasta were not added together');
    });
    await t('a new week starts full, and pickup and delivery do not share a limit', async () => {
      wipe();
      await holds.take('a', [{ bucket: 'pickup', period: MON, item: 'Gigli', amount: 5000, limit: 5000 }], null);
      assert.strictEqual(await left('Gigli'), 0);
      assert.strictEqual(await left('Gigli', 'delivery'), 5000);
      assert.strictEqual(await left('Gigli', 'pickup', 'live', { today: '2027-02-08' }), 5000, 'the bar did not reset after Sunday');
    });
    await t('an unpaid hold gives its stock back when it runs out', async () => {
      wipe();
      await holds.take('a', [{ bucket: 'pickup', period: MON, item: 'Gigli', amount: 5000, limit: 5000 }], 30);
      assert.strictEqual(await left('Gigli'), 0);
      const now = Date.now; Date.now = () => now() + 31 * 60000;
      try { assert.strictEqual(await left('Gigli'), 5000); } finally { Date.now = now; }
    });

    /* ---------- the live checkout ---------- */
    await t('checkout is shut unless the switch, production Square AND its webhook are all there', async () => {
      wipe(); production();
      assert.strictEqual((await checkout.place(cartOf(), 'live', today)).status, 409, 'open with the switch off');
      flags.cartEnabled = true; sandbox();
      assert.strictEqual((await checkout.place(cartOf(), 'live', today)).status, 409, 'a guest would pay with Square in test mode');
      production(); delete process.env.SQUARE_WEBHOOK_SIGNATURE_KEY;
      assert.strictEqual((await checkout.place(cartOf(), 'live', today)).status, 409, 'open with no way to learn that a guest paid');
      production();
      for (const shop of ['home', 'lunch']) assert.strictEqual((await checkout.place(cartOf({ shop }), 'live', today)).status, 409, shop + ' is a preview but sells to guests');
      assert.deepStrictEqual(calls, []);
      assert.deepStrictEqual(await store.list({}), []);
    });
    await t('a live order: stock taken, order stored, one Square checkout for the server\'s total, nobody emailed yet', async () => {
      wipe();
      const r = await checkout.place(cartOf({ items: [{ item: 'Bucatini', size: '1 kg', quantity: 2 }, { item: 'Tagliatelle', size: '450 g', quantity: 1 }], total_cents: 1, price: '$0.01' }), 'live', today);
      assert.ok(r.ok, JSON.stringify(r));
      assert.strictEqual(r.total, '$66.85');   // 2 × 26.95 + 12.95
      const link = to('/payment-links');
      assert.strictEqual(link.length, 1);
      assert.ok(link[0].url.startsWith('https://connect.squareup.com/'));
      assert.deepStrictEqual(link[0].body.order.line_items.map((l) => [l.name, l.quantity, l.base_price_money.amount, l.base_price_money.currency]), [['Bucatini, 1 kg', '2', 2695, 'CAD'], ['Tagliatelle, 450 g', '1', 1295, 'CAD']]);
      assert.strictEqual(link[0].body.order.reference_id, r.order);
      const [o] = await store.list({});
      assert.strictEqual(o.type, 'order'); assert.strictEqual(o.payment_status, 'pending'); assert.strictEqual(o.amount_cents, 6685);
      assert.strictEqual(o.details.allergies, 'None');
      assert.strictEqual(await left('Bucatini'), 3000);
      assert.strictEqual(to('resend').length, 0, 'an unpaid order was emailed as if it were real');
    });
    await t('past the limit is refused with what is left; Square is not opened', async () => {
      calls = [];
      const r = await checkout.place(cartOf({ items: [{ item: 'Bucatini', size: '1 kg', quantity: 4 }] }), 'live', today);
      assert.strictEqual(r.status, 409); assert.match(r.error, /Only 3 kg of Bucatini left/);
      assert.deepStrictEqual(calls, []);
    });
    await t('the server refuses: this week\'s Thursday, no allergy answer, an unpriced pasta, delivery while it is off', async () => {
      const bad = async (over, re) => { const r = await checkout.place(cartOf(over), 'live', today); assert.ok(!r.ok && re.test(r.error), JSON.stringify(over) + ' → ' + JSON.stringify(r)); };
      await bad({ day: '2027-02-04' }, /choose one of these pickup days/);
      await bad({ time: '3:17 AM' }, /times shown/);
      await bad({ allergies: ' ' }, /allergies/);
      await bad({ items: [{ item: 'Spaghetti', quantity: 1 }] }, /no online price yet/);
      await bad({ fulfillment: 'delivery', day: '2027-02-10' }, /Delivery is not available yet/);
    });
    await t('Square down: nothing charged, the stock goes back and the order is closed', async () => {
      wipe(); squareUp = false;
      const r = await checkout.place(cartOf(), 'live', today);
      assert.strictEqual(r.status, 502); assert.match(r.error, /nothing was charged/);
      assert.strictEqual(await left('Bucatini'), 5000, 'stock lost to an order that could never be paid');
      assert.strictEqual((await store.list({}))[0].details.cancelled, true);
    });
    await t('delivery: Wednesday, its own limit, Uber\'s fee as a line on the same checkout', async () => {
      wipe(); flags.deliveryEnabled = true; uberOn();
      const r = await checkout.place(cartOf({ fulfillment: 'delivery', day: '2027-02-10', delivery_address: '10123 82 Avenue NW', delivery_postal: 'T6E 1Z9' }), 'live', today);
      flags.deliveryEnabled = false;
      assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.total, '$63.40');
      assert.deepStrictEqual(to('/payment-links')[0].body.order.line_items.map((l) => l.base_price_money.amount), [2695, 950]);
      assert.strictEqual(await left('Bucatini', 'delivery'), 3000); assert.strictEqual(await left('Bucatini'), 5000);
      assert.strictEqual(calls.filter((c) => /\/deliveries(\/|$)/.test(c.url)).length, 0, 'a courier was booked before the order was packed');
    });

    /* ---------- the webhook ---------- */
    const webhook = require('../api/square/webhook.js');
    const mkRes = () => { const r = { h: {} }; r.status = (c) => { r.s = c; return r; }; r.json = (j) => { r.j = j; return r; }; r.setHeader = (k, v) => { r.h[k.toLowerCase()] = v; }; return r; };
    const paid = async (id) => {
      process.env.SQUARE_WEBHOOK_URL = 'https://x.test/hook';
      const raw = JSON.stringify({ type: 'payment.updated', data: { object: { payment: { id: 'PAY', status: 'COMPLETED', note: id } } } });
      const sig = crypto.createHmac('sha256', process.env.SQUARE_WEBHOOK_SIGNATURE_KEY).update('https://x.test/hook' + raw).digest('base64');
      const r = mkRes(); await webhook({ method: 'POST', headers: { 'x-square-hmacsha256-signature': sig }, body: raw }, r); return r;
    };
    await t('paid: the order is marked, the stock kept for good, Erika and the guest emailed once even if Square repeats itself', async () => {
      wipe(); process.env.RESEND_API_KEY = 're_TEST';
      const r = await checkout.place(cartOf({ notes: 'ring the bell' }), 'live', today);
      calls = [];
      assert.strictEqual((await paid(r.order)).s, 200);
      await paid(r.order);
      assert.strictEqual((await store.get(r.order)).payment_status, 'paid');
      assert.deepStrictEqual(to('resend').map((c) => c.body.to[0]).sort(), ['anna@example.invalid', 'inquiries@dacecotfood.com']);
      const mail = to('resend')[0].body.html;
      ['Bucatini, 1 kg', '$53.90', 'Thursday, February 11 at 11:00 AM', 'ring the bell'].forEach((x) => assert.ok(mail.includes(x), 'the order email does not say "' + x + '"'));
      const now = Date.now; Date.now = () => now() + 24 * 3600000;
      try { assert.strictEqual(await left('Bucatini'), 3000, 'a paid order gave its stock back'); } finally { Date.now = now; }
    });
    await t('an order paid after its hold ran out, with the pasta gone: still confirmed, and Erika is told she is over', async () => {
      wipe();
      const r = await checkout.place(cartOf({ items: [{ item: 'Bucatini', size: '1 kg', quantity: 5 }] }), 'live', today);
      const file = JSON.parse(fs.readFileSync(holds.FILE, 'utf8')); file.forEach((h) => { h.expires_at = 1; }); fs.writeFileSync(holds.FILE, JSON.stringify(file));
      assert.ok((await checkout.place(cartOf(), 'live', today)).ok, 'the stock was not given back');
      const bells = [];
      const out = await checkout.onPaid(await store.get(r.order), { notify: async (n) => { bells.push(n.title); } });
      assert.deepStrictEqual(out.over, ['Bucatini']);
      assert.deepStrictEqual(bells, ['Paid pasta order', 'Over the weekly limit']);
    });

    /* ---------- through the public handler ---------- */
    const send = require('../api/send.js');
    const post = async (body, cookie) => { const r = mkRes(); await send({ method: 'POST', headers: cookie ? { cookie } : {}, url: '/api/send', body }, r); return r; };
    process.env.SESSION_SECRET = 'test-secret-for-the-market-0001';
    const c = mkRes(); auth.issueSession(c); const manager = String(c.h['set-cookie']).split(';')[0];
    const nextWeek = calendar.marketDays(content, [{ item: 'Bucatini' }], 'pickup')[0];

    await t('preview: a manager only, Square sandbox only, and never in Erika\'s orders, inbox or live bars', async () => {
      wipe(); flags.cartEnabled = false;
      const body = Object.assign(cartOf({ day: nextWeek.iso, time: nextWeek.times[0] }), { action: 'cart_checkout', preview: true });
      assert.strictEqual((await post(body)).s, 401, 'anyone can reach the preview checkout');
      production();
      assert.strictEqual((await post(body, manager)).s, 409, 'the preview charged a real card');
      sandbox();
      const r = await post(body, manager);
      assert.strictEqual(r.s, 200, JSON.stringify(r.j));
      assert.ok(to('/payment-links').every((x) => x.url.startsWith('https://connect.squareupsandbox.com/')));
      const [o] = await store.list({});
      assert.strictEqual(o.type, 'preview'); assert.match(o.subject, /^TEST /);
      const now = {};
      assert.strictEqual(await left('Bucatini', 'pickup', 'live', now), 5000, 'a test order moved the live bar');
      assert.strictEqual(await left('Bucatini', 'pickup', 'preview', now), 3000);
      calls = []; await paid(o.id);
      assert.strictEqual(to('resend').length, 0, 'a test order was emailed');
      const list = mkRes();
      await require('../api/admin/orders.js')({ method: 'GET', headers: { cookie: manager }, url: '/api/admin/orders', query: {} }, list);
      assert.strictEqual(list.s, 200, JSON.stringify(list.j)); assert.strictEqual(list.j.count, 0, 'a test order is in Orders & Bookings');
    });
    await t('Lunch: the last portion is sold once, and it is sold out until the kitchen sets more', async () => {
      wipe(); sandbox(); uberOn();
      assert.strictEqual((await post({ action: 'lunch_set', portions: { rigatoni: 99 } })).s, 401, 'anyone can set the portions');
      let s = (await post({ action: 'lunch_set', portions: { rigatoni: 1, lasagna: 0, caserecce: 5 } }, manager)).j;
      assert.deepStrictEqual(s.dishes.map((d) => d.left), [1, 0, 5]);
      const day = calendar.lunchDays(content)[0];
      const order = () => post(Object.assign({}, person, { action: 'cart_checkout', preview: true, shop: 'lunch', items: [{ item: 'Rigatoni al Ragù', quantity: 1 }], fulfillment: 'delivery', day: day.iso, time: day.times[0], delivery_address: '10123 82 Avenue NW', delivery_postal: 'T6E 1Z9' }), manager);
      const both = [await order(), await order()];
      assert.deepStrictEqual(both.map((r) => r.s), [200, 409], JSON.stringify(both.map((r) => r.j)));
      assert.match(both[1].j.error, /sold out for today/);
      s = (await post({ action: 'lunch_stock' }, manager)).j;
      assert.strictEqual(s.dishes[0].left, 0);
    });
    await t('Pasta at Home: a box at Erika\'s pilot price, on the Tuesday after the Sunday cut-off', async () => {
      const d = calendar.homeDays(content, [], 'pickup', { today: SUN });
      assert.deepStrictEqual(iso(d), ['2027-02-09']);
      const r = await checkout.place(cartOf({ shop: 'home', items: [{ item: 'Family Dinner Box', quantity: 1 }], day: '2027-02-09', time: d[0].times[0] }), 'preview', { today: SUN });
      assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.total, '$84.95');
      assert.deepStrictEqual(shops.BOXES.map((b) => b.cents), [5495, 8495, 8295]);
    });

    await t('the email order form: takes stock for good, refuses past the limit and this week, and a cancelled order gives it back', async () => {
      wipe(); process.env.RESEND_API_KEY = 're_TEST';
      const form = (over) => Object.assign({ _subject: 'Pasta Shop Order: Baked Lasagne', item: 'Baked Lasagne', quantity: '7', pickup_day: nextWeek.iso, pickup_time: nextWeek.times[0] }, person, over || {});
      assert.strictEqual((await post(form())).s, 200);
      assert.strictEqual(await left('Baked Lasagne', 'pickup', 'live', {}), 3);
      const no = await post(form({ quantity: '4' }));
      assert.strictEqual(no.s, 409); assert.match(no.j.error, /Only 3 pieces of Baked Lasagne left/);
      assert.strictEqual((await post(form({ quantity: '1', pickup_day: calendar.add(nextWeek.iso, -7) }))).s, 409, 'made-to-order pasta sold for a day before it is made');
      assert.match((await post(form({ item: 'Spaghetti', _subject: 'Pasta Shop Order: Spaghetti', quantity: '1' }))).j.error, /choose a size/i);
      assert.strictEqual((await post(form({ item: 'Spaghetti', size: '450 g', _subject: 'Pasta Shop Order: Spaghetti', quantity: '2' }))).s, 200);
      assert.strictEqual(await left('Spaghetti', 'pickup', 'live', {}), 4100);
      const las = (await store.list({})).find((o) => o.details.item === 'Baked Lasagne');
      await holds.release(las.id);
      assert.strictEqual(await left('Baked Lasagne', 'pickup', 'live', {}), 10, 'the hold is not filed under the order\'s own id, so cancelling it frees nothing');
    });
    await t('the cart in the browser finds the price of everything the previews sell, sizes or none', async () => {
      // The lookup lines of js/cart.js itself, run on the prices the pages ship.
      const src = fs.readFileSync(path.join(ROOT, 'js', 'cart.js'), 'utf8');
      const fns = ['sizes', 'opt', 'price'].map((n) => { const m = new RegExp('^  function ' + n + '\\(.*$', 'm').exec(src); assert.ok(m, 'js/cart.js lost ' + n + '()'); return m[0]; }).join('\n');
      ['market', 'home', 'lunch'].forEach((id) => {
        const table = JSON.parse(JSON.stringify(shops.get(id).prices.table()));
        const price = new Function('PRICES', fns + '\nreturn price;')(table);
        assert.ok(Object.keys(table).length, id + ' sells nothing');
        Object.keys(table).forEach((name) => table[name].forEach((o) => {
          assert.strictEqual(price(name, o.size), o.cents, id + ': ' + name + ' ' + o.size);
          if (!o.size) assert.strictEqual(price(name, undefined), o.cents, id + ': ' + name + ' has no price in the cart');   // as the cart keeps it
        }));
      });
    });
    await t('specialty request: to inquiries@, with the pasta, and at most 300 words', async () => {
      calls = [];
      const ask = (over) => post(Object.assign({ _subject: 'Specialty Pasta Request — da Cecot', name: 'Anna', phone: '780-555-0100', pasta_type: 'Trofie', notes: 'For six.' }, over || {}));
      assert.strictEqual((await ask()).s, 200);
      assert.deepStrictEqual(to('resend').map((x) => x.body.to), [['inquiries@dacecotfood.com']]);
      assert.ok(to('resend')[0].body.html.includes('Trofie'));
      assert.strictEqual((await store.list({}))[0].details.pasta_type, 'Trofie');
      assert.strictEqual((await ask({ phone: '' })).s, 400); assert.strictEqual((await ask({ pasta_type: '' })).s, 400);
      assert.strictEqual((await ask({ notes: 'word '.repeat(300) })).s, 200);
      assert.strictEqual((await ask({ notes: 'word '.repeat(301) })).s, 400);
    });
  } finally {
    global.fetch = realFetch; content.bool = realBool; content.num = realNum;
    fs.rmSync(DATA, { recursive: true, force: true });
    if (fs.existsSync(ASIDE)) fs.renameSync(ASIDE, DATA);
    ENV.forEach((k) => { if (savedEnv[k] == null) delete process.env[k]; else process.env[k] = savedEnv[k]; });
  }
  if (failures.length) { failures.forEach((f) => console.error('  ✗ ' + f)); console.error('\n✗ ' + failures.length + ' market test(s) failed, ' + passed + ' passed'); process.exit(1); }
  console.log('✓ ' + passed + ' market tests passed');
})();
