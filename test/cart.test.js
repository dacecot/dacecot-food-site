/* The delivery + cart PREVIEW (lib/delivery/cart.js, lib/cms/handlers/preview.js,
   .claude/cart-preview.js, js/cart.js). Haruun, 2026-12-07: one page behind
   the site manager login showing delivery with a working cart.

   What this file would catch if it broke:
     - the preview page, or its checkout, answering someone who is not signed in;
     - a preview checkout storing an order, emailing anyone, opening a Square
       checkout or booking a courier (the fake network RECORDS every request);
     - the cart, or a link to the preview, leaking into a public page;
     - a price shown that nobody gave us.

   The build is run for real and the generated files are read, like
   build-output.test.js. Nothing leaves the machine. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
execFileSync(process.execPath, [path.join('.claude', 'build.js')], { cwd: ROOT, stdio: 'pipe' });

const R = require('../lib/orders/reservations');
const hours = require('../lib/cms/hours');
const content = require('../lib/cms/content');
const uber = require('../lib/delivery/uber');
const cart = require('../lib/delivery/cart');
const priceList = require('../lib/delivery/price-list');
const auth = require('../lib/cms/auth');

let passed = 0;
const failures = [];
function t(name, fn) { try { fn(); passed++; } catch (e) { failures.push({ name, message: e && e.message }); } }
async function ta(name, fn) { try { await fn(); passed++; } catch (e) { failures.push({ name, message: e && (e.stack || e.message) }); } }

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const count = (hay, needle) => hay.split(needle).length - 1;
const PREVIEW = require('../lib/preview/shop-page.js');
const PUBLIC_PAGES = fs.readdirSync(ROOT).filter((f) => /\.html$/.test(f));

/* This cart has Rigatoni, made to order since 2026-12-21, so it is for next
   week: pickup from Thursday, delivery on the Wednesday. */
const calendar = require('../lib/market/calendar');
const made = (f) => { const d = calendar.marketDays(content, [{ item: 'Rigatoni' }], f)[0]; return { iso: d.iso, time: d.times[2] }; };

/* ---------- the cart's rules ---------- */
t('cart: the same pasta twice is one line; empty, zero, too many are refused with a sentence', () => {
  const ok = cart.parseItems([{ item: ' Tagliatelle ', size: '450 g', quantity: 2 }, { item: 'Rigatoni', size: '1 kg', quantity: '1' }, { item: 'Tagliatelle', size: '450 g', quantity: 1 }, { item: 'Tagliatelle', size: '175 g', quantity: 1 }]);
  assert.deepStrictEqual(ok, { ok: true, lines: [{ item: 'Tagliatelle', size: '450 g', quantity: 3 }, { item: 'Rigatoni', size: '1 kg', quantity: 1 }, { item: 'Tagliatelle', size: '175 g', quantity: 1 }] }, 'one line per pasta AND size');
  assert.deepStrictEqual(cart.parseItems(JSON.stringify([{ item: 'Gigli', size: '175 g', quantity: 4 }])).lines, [{ item: 'Gigli', size: '175 g', quantity: 4 }], 'a JSON string of the cart was not read');
  assert.deepStrictEqual(cart.parseItems([{ item: 'Spaghetti', quantity: 1 }]).lines, [{ item: 'Spaghetti', quantity: 1 }], 'a pasta with no price yet could not be added');
  assert.strictEqual(cart.parseItems([]).status, 400);
  assert.strictEqual(cart.parseItems('nonsense').status, 400);
  assert.strictEqual(cart.parseItems([{ item: 'Gigli', size: '175 g', quantity: 0 }]).status, 400);
  assert.strictEqual(cart.parseItems([{ item: '', quantity: 1 }]).status, 400);
  assert.strictEqual(cart.parseItems([{ item: 'Gigli', size: '175 g', quantity: 12 }, { item: 'Gigli', size: '175 g', quantity: 9 }]).status, 400, '21 of one pasta accepted');
  assert.strictEqual(cart.parseItems(Array.from({ length: 13 }, (_, i) => ({ item: 'Pasta ' + i, quantity: 1 }))).status, 400, '13 different lines accepted');
  assert.strictEqual(cart.parseItems([{ item: '<b>Gigli</b>', quantity: 1 }]).lines[0].item, 'bGigli/b', 'markup kept in a pasta name');
});

t('cart sizes: a priced pasta needs one of its sizes; one trial pack per order, short shapes only', () => {
  assert.match(cart.parseItems([{ item: 'Gigli', quantity: 1 }]).error, /choose a size for Gigli/);
  assert.strictEqual(cart.parseItems([{ item: 'Gigli', size: '250 g', quantity: 1 }]).status, 400, 'a size Erika does not sell was accepted');
  assert.strictEqual(cart.parseItems([{ item: 'Spaghetti', size: '450 g', quantity: 1 }]).status, 400, 'a size was accepted for a pasta with no price yet');
  assert.ok(cart.parseItems([{ item: 'Rigatoni', size: '175 g trial pack', quantity: 1 }]).ok);
  assert.match(cart.parseItems([{ item: 'Rigatoni', size: '175 g trial pack', quantity: 2 }]).error, /one per customer/);
  assert.match(cart.parseItems([{ item: 'Rigatoni', size: '175 g trial pack', quantity: 1 }, { item: 'Fusilli', size: '175 g trial pack', quantity: 1 }]).error, /one per customer/, 'two trial packs of different shapes were accepted');
  assert.strictEqual(cart.parseItems([{ item: 'Tagliatelle', size: '175 g trial pack', quantity: 1 }]).status, 400, 'a trial pack was accepted on a long pasta');
});

t('cart: a subtotal exists only when EVERY pasta has a price', () => {
  const prices = { cents: (n) => ({ Tagliatelle: 1200, Rigatoni: 1350 }[n] || null) };
  const all = cart.priced([{ item: 'Tagliatelle', quantity: 2 }, { item: 'Rigatoni', quantity: 1 }], prices);
  assert.strictEqual(all.subtotal_cents, 3750);
  assert.deepStrictEqual(all.lines[0], { item: 'Tagliatelle', quantity: 2, unit_cents: 1200, line_cents: 2400 });
  const some = cart.priced([{ item: 'Tagliatelle', quantity: 2 }, { item: 'Gigli', quantity: 1 }], prices);
  assert.strictEqual(some.subtotal_cents, null, 'a partial sum was offered as the subtotal');
  assert.strictEqual(some.lines[1].line_cents, null);
});

t('prices: the list is Erika\'s email of 2026-12-07, and every priced pasta has a tile', () => {
  // Her table, typed from the email, not from price-list.js.
  const ERIKA = {
    short: { names: ['Rigatoni', 'Fusilli', 'Paccheri', 'Gigli', 'Radiatori', 'Caserecce'], '175 g': '$4.95', '450 g': '$11.95', '1 kg': '$24.95' },
    long: { names: ['Tagliatelle', 'Bucatini', 'Mafalde'], '175 g': '$5.50', '450 g': '$12.95', '1 kg': '$26.95' }
  };
  const shop = read('pasta-shop.html');
  const priced = [];
  Object.values(ERIKA).forEach((g) => g.names.forEach((name) => {
    priced.push(name);
    ['175 g', '450 g', '1 kg'].forEach((s) => assert.strictEqual(priceList.money(priceList.cents(name, s)), g[s], name + ' ' + s));
    assert.strictEqual(priceList.cents(name, '175 g trial pack'), g === ERIKA.short ? 350 : null, name + ' trial pack');
    assert.ok(shop.includes('data-product="' + name + '"'), 'price-list.js prices "' + name + '", but no pasta on the page has that name');
  }));
  assert.deepStrictEqual(Object.keys(priceList.PRICES).sort(), priced.sort(), 'a pasta is priced that Erika did not price');
  ['Spaghetti', 'Gnocchi', 'Fresh Pasta Sheets', 'Ravioli Ricotta e Spinaci', 'Cappellacci'].forEach((n) => assert.deepStrictEqual(priceList.options(n), [], n + ' has a price before Erika confirmed it'));
  assert.strictEqual(priceList.cents('No such pasta'), null);
  assert.strictEqual(priceList.cents('constructor'), null, 'an inherited property was read as a price');
});

/* ---------- the generated pages ---------- */
t('preview page: delivery card on, a cart button, every pasta adds to the cart, none opens the old form', () => {
  assert.ok(PREVIEW.includes('<meta name="robots" content="noindex, nofollow">'), 'the preview page can be indexed');
  assert.ok(!PREVIEW.includes('Delivery is coming soon'), 'the preview still says delivery is coming soon');
  assert.ok(PREVIEW.includes('delivered by Uber courier on Wednesdays'), 'the preview has no delivery card');
  assert.strictEqual(count(PREVIEW, 'data-cart-open'), 1, 'the header needs exactly one cart button');
  assert.ok(/data-cart-open aria-label="[^"]+"/.test(PREVIEW), 'the cart button has no name for a screen reader');
  const live = count(read('pasta-shop.html'), 'data-order-open data-product=');
  assert.ok(live > 0, 'the public page has no pasta to order: the comparison below would pass on nothing');
  assert.strictEqual(count(PREVIEW, 'data-cart-add data-product='), live, 'not every pasta on the public page has an Add to cart button in the preview');
  assert.strictEqual(count(PREVIEW, 'data-order-open'), 0, 'a pasta in the preview still opens the one-pasta order form');
  assert.ok(PREVIEW.includes('value="delivery"') && PREVIEW.includes('name="delivery_address"') && PREVIEW.includes('name="delivery_postal"'), 'the checkout has no delivery choice or address');
  assert.ok(PREVIEW.includes('No order was placed, nothing was emailed and no card was charged'), 'the review step does not say it is a dry run');
});

t('preview page: no relative address (it is served from /preview/shop), and the cart script is loaded', () => {
  const rel = PREVIEW.match(/\b(?:href|src)="(?!https?:|\/|#|mailto:|tel:|data:)[^"]+"/g) || [];
  assert.deepStrictEqual(rel, [], 'relative addresses would point under /preview/');
  assert.deepStrictEqual(PREVIEW.match(/url\('(?!https?:|\/|data:)[^']+'\)/g) || [], [], 'a relative url() would point under /preview/');
  assert.ok(/<script src="\/js\/cart\.js\?v=\d+"><\/script>/.test(PREVIEW), 'js/cart.js is not loaded by the preview');
  assert.ok(fs.existsSync(path.join(ROOT, 'js', 'cart.js')), 'js/cart.js is missing');
});

t('Add to cart closes the pasta card it was pressed in (Haruun, 2026-12-07: the open card stayed over the page)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js', 'cart.js'), 'utf8');
  const at = src.indexOf("add(b.getAttribute('data-product')");
  assert.ok(at > -1, 'the Add to cart handler moved: update this test');
  const handler = src.slice(at, at + 400);
  assert.ok(handler.includes("b.closest('details')") && handler.includes('tile.open = false'), 'Add to cart no longer closes its card');
});

t('preview page: the cart is told no price that is not on the list', () => {
  const m = /<script id="cart-config" type="application\/json">([\s\S]*?)<\/script>/.exec(PREVIEW);
  assert.ok(m, 'the cart has no config to read');
  const cfg = JSON.parse(m[1]);
  assert.deepStrictEqual(cfg.prices, priceList.table());
  assert.strictEqual(cfg.trialLimit, 1);
  assert.strictEqual(cfg.mode, 'preview');
  assert.ok(!('hours' in cfg), 'the page carries its own list of days: they come from the server (cart_days), or a page built last week offers last week');
});

t('public pages: no cart, no cart script, no link to the preview, and the market page is unchanged', () => {
  assert.ok(PUBLIC_PAGES.length >= 15, 'found only ' + PUBLIC_PAGES.length + ' public pages');
  PUBLIC_PAGES.forEach((f) => {
    const html = read(f);
    ['data-cart', 'js/cart.js', 'preview/shop', 'preview-bar', 'cart_preview'].forEach((needle) => {
      assert.ok(!html.includes(needle), f + ' contains "' + needle + '": the preview leaked into a public page');
    });
  });
  const shop = read('pasta-shop.html');
  assert.ok(shop.includes('Delivery is coming soon'), 'the public market page no longer says delivery is coming soon');
  assert.ok(shop.includes('>Order for pickup</button>'), 'the public market page lost its Order for pickup buttons');
  assert.ok(!read('sitemap.xml').includes('preview'), 'the sitemap lists the preview');
  assert.ok(!fs.existsSync(path.join(ROOT, 'preview')), 'a public /preview folder exists');
  ['pasta-at-home', 'lunch-delivery', 'lunch'].forEach((p) => assert.ok(!fs.existsSync(path.join(ROOT, p + '.html')), p + ' is a public page'));
});

t('the new previews: noindex, every product on sale, prices only from shops.js, and what is still open is said', () => {
  const shops = require('../lib/market/shops');
  const pages = { home: require('../lib/preview/home-page.js'), lunch: require('../lib/preview/lunch-page.js') };
  Object.keys(pages).forEach((id) => {
    const html = pages[id];
    assert.ok(html.includes('content="noindex, nofollow"') && html.includes('preview-bar'), id);
    const list = id === 'home' ? shops.BOXES : shops.DISHES;
    assert.strictEqual(count(html, 'data-cart-add data-product='), list.length);
    const shown = (html.slice(html.indexOf('<div class="pv">'), html.indexOf('data-cart hidden')).match(/\$\d+\.\d\d/g) || []).sort();
    assert.deepStrictEqual(shown, list.filter((p) => p.cents).map((p) => '$' + (p.cents / 100).toFixed(2)).sort(), id + ' shows a price nobody gave');
    assert.deepStrictEqual(html.match(/\b(?:href|src)="(?!https?:|\/|#|mailto:|tel:|data:)[^"]+"/g) || [], []);
  });
  assert.ok(/Ingredients and allergens:<\/strong> to be added by the kitchen/.test(pages.home), 'the allergens gap is not said on the page');
  assert.ok(!pages.lunch.includes('value="pickup"'), 'lunch is delivery only');
});

t('public market page with the cart switch ON: priced pastas go in the cart, the rest keep their form, no accounts, no preview', () => {
  const pre = path.join(require('os').tmpdir(), 'dacecot-cart-on-' + process.pid + '.js');
  fs.writeFileSync(pre, 'const c=require(' + JSON.stringify(path.join(ROOT, 'lib', 'cms', 'content.js')) + ');const b=c.bool;c.bool=(k)=>k==="cartEnabled"?true:b(k);');
  let html;
  try { execFileSync(process.execPath, ['-r', pre, path.join('.claude', 'build.js')], { cwd: ROOT, stdio: 'pipe' }); html = read('pasta-shop.html'); }
  finally { fs.unlinkSync(pre); execFileSync(process.execPath, [path.join('.claude', 'build.js')], { cwd: ROOT, stdio: 'pipe' }); }
  const names = (re) => [...html.matchAll(re)].map((m) => m[1]).sort();
  assert.deepStrictEqual(names(/data-cart-add data-product="([^"]+)"/g), Object.keys(priceList.PRICES).sort());
  assert.deepStrictEqual(names(/data-order-open data-product="([^"]+)"/g), ['Baked Lasagne', 'Fresh Pasta Sheets', 'Spaghetti']);
  ['data-account', 'class="preview-bar"', 'Preview only', 'name="cadence" value="weekly"', '/preview/', 'value="delivery"'].forEach((n) => assert.ok(!html.includes(n), 'the public cart page contains ' + n));
  assert.ok(html.includes('data-cart-pay') && /js\/cart\.js\?v=/.test(html) && html.includes('content="index, follow"'));
  assert.ok(!read('pasta-shop.html').includes('data-cart'), 'the rebuild left the cart on the page');
});

t('vercel.json: /preview/shop is handed to the site manager auth function, and no function was added', () => {
  const v = JSON.parse(read('vercel.json'));
  assert.deepStrictEqual((v.rewrites || []).filter((r) => r.source === '/preview/shop'), [{ source: '/preview/shop', destination: '/api/admin/auth?action=preview' }]);
  ['pasta-at-home', 'lunch'].forEach((p) => assert.ok((v.rewrites || []).some((r) => r.source === '/preview/' + p && /^\/api\/admin\/auth\?action=preview&page=/.test(r.destination)), '/preview/' + p + ' goes nowhere'));
  const fns = [];
  (function walk(dir) {
    fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => {
      if (e.isDirectory()) walk(path.join(dir, e.name)); else if (/\.js$/.test(e.name)) fns.push(e.name);
    });
  })(path.join(ROOT, 'api'));
  assert.ok(fns.length <= 12, 'the Hobby plan allows 12 functions; api/ has ' + fns.length);
});

(async () => {
  const saved = {};
  ['SESSION_SECRET', 'RESEND_API_KEY', 'DATABASE_URL', 'UBER_DIRECT_CLIENT_ID', 'UBER_DIRECT_CLIENT_SECRET', 'UBER_DIRECT_CUSTOMER_ID',
    'UBER_DIRECT_SANDBOX', 'SQUARE_ACCESS_TOKEN', 'SQUARE_LOCATION_ID', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'].forEach((k) => { saved[k] = process.env[k]; delete process.env[k]; });
  process.env.SESSION_SECRET = 'test-secret-for-the-cart-preview-0001';
  process.env.RESEND_API_KEY = 're_TEST_NEVER_SENT';
  process.env.SQUARE_ACCESS_TOKEN = 'sq_test'; process.env.SQUARE_LOCATION_ID = 'LOC';
  process.env.UBER_DIRECT_SANDBOX = 'true';
  const uberOn = () => { process.env.UBER_DIRECT_CLIENT_ID = 'cid'; process.env.UBER_DIRECT_CLIENT_SECRET = 'sec'; process.env.UBER_DIRECT_CUSTOMER_ID = 'cus_test'; };
  const uberOff = () => { delete process.env.UBER_DIRECT_CLIENT_ID; delete process.env.UBER_DIRECT_CLIENT_SECRET; delete process.env.UBER_DIRECT_CUSTOMER_ID; };

  /* Fake network. `calls` is the evidence of what was (and was not) sent. */
  let calls = [];
  let quoteStatus = 200;
  const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body), json: async () => body });
  const realFetch = global.fetch;
  global.fetch = async (url, init) => {
    url = String(url);
    calls.push({ url, method: (init && init.method) || 'GET' });
    if (url.includes('auth.uber.com/oauth/v2/token')) return reply(200, { access_token: 'tok', expires_in: 2592000 });
    if (url.endsWith('/delivery_quotes')) return quoteStatus === 200 ? reply(200, { id: 'dqt_test', fee: 950, currency: 'cad', duration: 38 }) : reply(quoteStatus, { code: 'address_undeliverable', message: 'Not deliverable.' });
    return reply(200, {});
  };
  const sent = (frag) => calls.filter((c) => c.url.includes(frag));

  /* The orders store must never be touched by a preview. */
  const store = require('../lib/orders/store');
  const realRecord = store.record, realInit = store.init;
  let storeTouched = 0;
  store.record = async () => { storeTouched++; throw new Error('a preview wrote to the orders store'); };
  store.init = async () => { storeTouched++; };

  const realBool = content.bool;
  content.bool = (k) => (k === 'deliveryEnabled' ? false : realBool(k));   // the live switch stays OFF throughout
  uber.invalidateToken();

  const mkRes = () => {
    const r = { _s: 0, _j: null, _body: null, _h: {} };
    r.status = (c) => { r._s = c; r.statusCode = c; return r; };
    r.json = (j) => { r._j = j; return r; };
    r.setHeader = (k, v) => { r._h[k.toLowerCase()] = v; };
    r.end = (b) => { r._body = b == null ? '' : String(b); if (!r._s) r._s = r.statusCode || 200; };
    return r;
  };
  const call = async (handler, req) => { const r = mkRes(); await handler(Object.assign({ method: 'POST', headers: {}, url: '/x' }, req), r); return r; };
  const cookieFor = (extra) => {
    const r = mkRes();
    auth.issueSession(r, extra);
    return String(r._h['set-cookie']).split(';')[0];
  };
  const signedIn = { cookie: cookieFor() };

  const send = require('../api/send.js');
  const authFn = require('../api/admin/auth.js');
  const when = made('pickup'), wed = made('delivery');
  const order = (over) => Object.assign({
    action: 'cart_preview',
    items: [{ item: 'Tagliatelle', size: '450 g', quantity: 2 }, { item: 'Rigatoni', size: '175 g', quantity: 1 }],
    fulfillment: 'delivery', day: wed.iso, time: wed.time,
    delivery_address: '10123 82 Avenue NW', delivery_unit: '204', delivery_postal: 't6e 1z9',
    name: 'Anna Rossi', phone: '780-555-0100', email: 'anna@example.invalid'
  }, over || {});

  try {
    /* ---------- who may see the page ---------- */
    await ta('preview page: without a session the visitor gets a sign-in form and NOTHING of the page', async () => {
      for (const req of [
        { method: 'GET', url: '/api/admin/auth?action=preview' },
        { method: 'GET', url: '/preview/shop' },
        { method: 'GET', url: '/api/admin/auth', query: { action: 'preview' } },
        { method: 'GET', url: '/preview/shop', headers: { cookie: 'dacecot_admin=not.a.token' } },
        { method: 'GET', url: '/preview/shop', headers: { cookie: signedIn.cookie.slice(0, -3) + 'abc' } }
      ]) {
        const r = await call(authFn, req);
        assert.strictEqual(r._s, 401, req.url + ' answered ' + r._s + ' to a visitor who is not signed in');
        assert.ok(r._body.includes('type="password"'), 'no sign-in form');
        ['data-cart', 'Tagliatelle', 'Add to cart', 'cart-config'].forEach((n) => assert.ok(!r._body.includes(n), 'the signed-out page shows "' + n + '"'));
        assert.strictEqual(r._h['cache-control'], 'no-store');
        assert.ok(/noindex/.test(r._h['x-robots-tag'] || ''), 'no noindex header');
      }
    });

    await ta('preview page: a signed-in site manager gets the page, by any of the three ways the route can arrive', async () => {
      for (const req of [
        { method: 'GET', url: '/api/admin/auth?action=preview', headers: signedIn },
        { method: 'GET', url: '/preview/shop', headers: signedIn },
        { method: 'GET', url: '/api/admin/auth', query: { action: 'preview' }, headers: signedIn }
      ]) {
        const r = await call(authFn, req);
        assert.strictEqual(r._s, 200, JSON.stringify(req.url) + ' answered ' + r._s);
        assert.strictEqual(r._body, PREVIEW, 'the page served is not the page the build made');
        assert.ok(/text\/html/.test(r._h['content-type'] || ''));
        assert.strictEqual(r._h['cache-control'], 'no-store');
      }
      for (const [url, file] of [['/preview/pasta-at-home', 'home-page'], ['/api/admin/auth?action=preview&page=home', 'home-page'], ['/preview/lunch', 'lunch-page'], ['/api/admin/auth?action=preview&page=lunch', 'lunch-page']]) {
        const signedOut = await call(authFn, { method: 'GET', url });
        assert.strictEqual(signedOut._s, 401, url + ' opens without a login');
        const r = await call(authFn, { method: 'GET', url, headers: signedIn });
        assert.ok(r._body === require('../lib/preview/' + file + '.js'), url + ' served another page');
      }
      const post = await call(authFn, { method: 'POST', url: '/preview/shop', headers: signedIn });
      assert.strictEqual(post._s, 405);
    });

    await ta('preview page: an expired session is signed out', async () => {
      const realNow = Date.now;
      const cookie = cookieFor();
      Date.now = () => realNow() + (auth.SESSION_TTL + 60) * 1000;
      try {
        const r = await call(authFn, { method: 'GET', url: '/preview/shop', headers: { cookie } });
        assert.strictEqual(r._s, 401);
      } finally { Date.now = realNow; }
    });

    /* ---------- the dry-run checkout ---------- */
    await ta('checkout: refused without a session, and nothing is asked of Uber', async () => {
      uberOn(); calls = [];
      const r = await call(send, { body: order() });
      assert.strictEqual(r._s, 401, JSON.stringify(r._j));
      assert.strictEqual(r._j.success, false);
      assert.deepStrictEqual(calls, [], 'a signed-out request reached the network');
    });

    await ta('checkout, delivery: Uber is asked for ONE quote; nothing is stored, emailed, charged or dispatched', async () => {
      uberOn(); uber.invalidateToken(); calls = []; storeTouched = 0; quoteStatus = 200;
      const r = await call(send, { body: order(), headers: signedIn });
      assert.strictEqual(r._s, 200, JSON.stringify(r._j));
      assert.strictEqual(r._j.success, true);
      assert.strictEqual(r._j.preview, true);
      assert.strictEqual(r._j.fulfillment, 'delivery');
      assert.strictEqual(r._j.fee, '$9.50');
      assert.strictEqual(r._j.fee_cents, 950);
      assert.strictEqual(r._j.minutes, 38);
      assert.strictEqual(r._j.postal, 'T6E 1Z9');
      assert.deepStrictEqual(r._j.lines.map((l) => [l.item, l.quantity]), [['Tagliatelle', 2], ['Rigatoni', 1]]);
      assert.strictEqual(sent('/delivery_quotes').length, 1, 'expected exactly one Uber quote');
      assert.strictEqual(calls.filter((c) => /\/deliveries(\/|$)/.test(c.url)).length, 0, 'a courier was booked from the preview');
      assert.strictEqual(sent('resend').length, 0, 'the preview sent an email');
      assert.strictEqual(sent('square').length, 0, 'the preview opened a Square checkout');
      assert.strictEqual(storeTouched, 0, 'the preview touched the orders store');
      assert.ok(!('pay_url' in r._j), 'the preview answered with a checkout link');
    });

    await ta('checkout: Erika\'s prices — 2 × Tagliatelle 450 g + Rigatoni 175 g = $30.85, plus Uber\'s $9.50', async () => {
      const r = await call(send, { body: order(), headers: signedIn });
      assert.strictEqual(r._j.subtotal, '$30.85', JSON.stringify(r._j));
      assert.strictEqual(r._j.total, '$40.35');
      assert.deepStrictEqual(r._j.lines.map((l) => [l.item, l.size, l.unit_cents]), [['Tagliatelle', '450 g', 1295], ['Rigatoni', '175 g', 495]]);
    });

    await ta('checkout: with a pasta that has no price yet there is NO pasta total, only Uber\'s fee', async () => {
      const r = await call(send, { body: order({ items: [{ item: 'Spaghetti', quantity: 2 }, { item: 'Rigatoni', size: '175 g', quantity: 1 }] }), headers: signedIn });
      assert.strictEqual(r._j.success, true, JSON.stringify(r._j));
      assert.strictEqual(r._j.subtotal, null);
      assert.strictEqual(r._j.total, null, 'a total was shown without a pasta price');
      assert.strictEqual(r._j.lines[0].unit_cents, null, 'Spaghetti was given a price');
    });

    await ta('checkout: with prices, the total is pasta + Uber\'s fee, worked out on the server', async () => {
      uber.invalidateToken();
      const prices = { cents: (n) => ({ Tagliatelle: 1200, Rigatoni: 1350 }[n] || null) };
      const out = await cart.review(order(), { prices });
      assert.strictEqual(out.ok, true, JSON.stringify(out));
      assert.strictEqual(out.subtotal, '$37.50');
      assert.strictEqual(out.total, '$47.00');
      const tampered = await cart.review(order({ subtotal_cents: 1, total: '$0.01', fee_cents: 0 }), { prices });
      assert.strictEqual(tampered.total, '$47.00', 'a total sent by the browser was used');
    });

    await ta('checkout, pickup: no address needed and Uber is not asked', async () => {
      calls = []; storeTouched = 0;
      const r = await call(send, { body: order({ fulfillment: 'pickup', day: when.iso, time: when.time, delivery_address: '', delivery_postal: '' }), headers: signedIn });
      assert.strictEqual(r._s, 200, JSON.stringify(r._j));
      assert.strictEqual(r._j.fulfillment, 'pickup');
      assert.strictEqual(r._j.fee, null);
      assert.deepStrictEqual(calls, [], 'a pickup preview reached the network');
      assert.strictEqual(storeTouched, 0);
    });

    await ta('checkout: the day, the address and the cart are checked like a real order', async () => {
      const bad = async (over, status, word) => {
        const r = await call(send, { body: order(over), headers: signedIn });
        assert.strictEqual(r._s, status, JSON.stringify(over) + ' → ' + r._s + ' ' + JSON.stringify(r._j));
        assert.ok(new RegExp(word, 'i').test(r._j.error), 'refusal does not say why: ' + r._j.error);
      };
      const monday = calendar.add(wed.iso, -2);
      await bad({ day: monday }, 409, 'one of these delivery days: Wednesday');
      await bad({ day: monday, fulfillment: 'pickup' }, 409, 'one of these pickup days: Thursday');
      await bad({ day: '2020-01-02' }, 409, 'one of these');
      await bad({ time: '11:00 PM' }, 409, 'times shown');
      await bad({ delivery_postal: 'M5H 2N2' }, 422, 'Edmonton');
      await bad({ delivery_address: 'Whyte Avenue' }, 400, 'street address');
      await bad({ items: [] }, 400, 'empty');
      await bad({ name: '' }, 400, 'name');
      await bad({ phone: '555' }, 400, 'phone');
    });

    await ta('checkout: an address Uber will not drive to is refused with the reason', async () => {
      uber.invalidateToken(); quoteStatus = 400;
      const r = await call(send, { body: order(), headers: signedIn });
      quoteStatus = 200;
      assert.strictEqual(r._s, 422, JSON.stringify(r._j));
      assert.ok(/cannot deliver to that address/i.test(r._j.error));
    });

    await ta('checkout: with Uber not connected the preview says so instead of inventing a fee', async () => {
      uberOff(); calls = [];
      const r = await call(send, { body: order(), headers: signedIn });
      assert.strictEqual(r._s, 409, JSON.stringify(r._j));
      assert.ok(/not connected/i.test(r._j.error));
      assert.deepStrictEqual(calls, []);
    });

    await ta('the public delivery fee check still refuses while the Delivery switch is off', async () => {
      uberOn(); calls = [];
      const r = await call(send, { body: { action: 'delivery_quote', delivery_address: '10123 82 Avenue NW', delivery_postal: 'T6E 1Z9' }, headers: signedIn });
      assert.strictEqual(r._s, 409, 'the preview opened the public delivery quote: ' + JSON.stringify(r._j));
      assert.deepStrictEqual(calls, []);
    });
  } finally {
    global.fetch = realFetch;
    store.record = realRecord; store.init = realInit;
    content.bool = realBool;
    Object.keys(saved).forEach((k) => { if (saved[k] == null) delete process.env[k]; else process.env[k] = saved[k]; });
  }

  if (failures.length) {
    failures.forEach((f) => console.error('  ✗ ' + f.name + '\n      ' + f.message));
    console.error('\n✗ ' + failures.length + ' cart-preview test(s) failed, ' + passed + ' passed');
    process.exit(1);
  }
  console.log('✓ ' + passed + ' cart-preview tests passed');
})();
