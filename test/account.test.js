/* Guest accounts and the pasta subscription, PREVIEW (lib/account/guest.js).
   Haruun, 2026-12-07.

   What this file would catch if it broke:
     - any account action answering without a site manager session (the thing
       that keeps this a preview);
     - a sign-in link that works after 20 minutes, after tampering, or as a
       session; a site manager's cookie accepted as a guest's;
     - one guest reading or changing another guest's subscription;
     - a subscription that charges, emails, books a courier or writes an order
       (the fake network RECORDS every request, and the orders store throws);
     - upcoming orders on the wrong days, or a skipped or closed day shown as
       scheduled;
     - an amount shown that nobody gave us.

   The settings store is replaced by a Map, so nothing is written to disk or
   to a database. Nothing leaves the machine. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
execFileSync(process.execPath, [path.join('.claude', 'build.js')], { cwd: ROOT, stdio: 'pipe' });

const R = require('../lib/orders/reservations');
const hours = require('../lib/cms/hours');
const content = require('../lib/cms/content');
const auth = require('../lib/cms/auth');
const store = require('../lib/orders/store');
const priceList = require('../lib/delivery/price-list');

let passed = 0;
const failures = [];
function t(name, fn) { try { fn(); passed++; } catch (e) { failures.push({ name, message: e && e.message }); } }
async function ta(name, fn) { try { await fn(); passed++; } catch (e) { failures.push({ name, message: e && (e.stack || e.message) }); } }

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const PREVIEW = require('../lib/preview/shop-page.js');
const PUBLIC_PAGES = fs.readdirSync(ROOT).filter((f) => /\.html$/.test(f));

const saved = {};
['SESSION_SECRET', 'RESEND_API_KEY', 'DATABASE_URL', 'SITE_URL', 'UBER_DIRECT_CLIENT_ID', 'UBER_DIRECT_CLIENT_SECRET', 'UBER_DIRECT_CUSTOMER_ID',
  'SQUARE_ACCESS_TOKEN', 'SQUARE_LOCATION_ID', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'].forEach((k) => { saved[k] = process.env[k]; delete process.env[k]; });
process.env.SESSION_SECRET = 'test-secret-for-guest-accounts-000001';
process.env.RESEND_API_KEY = 're_TEST_NEVER_SENT';
process.env.SQUARE_ACCESS_TOKEN = 'sq_test'; process.env.SQUARE_LOCATION_ID = 'LOC';
process.env.UBER_DIRECT_CLIENT_ID = 'cid'; process.env.UBER_DIRECT_CLIENT_SECRET = 'sec'; process.env.UBER_DIRECT_CUSTOMER_ID = 'cus';

const guest = require('../lib/account/guest');

/* The next open Thursday and a time inside market hours. */
function nextThursday() {
  const p = R.todayISO().split('-').map(Number);
  for (let i = 1; i < 60; i++) {
    const d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + i));
    const iso = d.toISOString().slice(0, 10);
    const wins = hours.windows(content, 'market')[d.getUTCDay()] || [];
    if (d.getUTCDay() === 4 && wins.length && !hours.isClosedOn(content, iso)) return { iso, minutes: wins[0][0] + 60 };
  }
  throw new Error('no open Thursday in the next 60 days');
}
function fmtTime(m) { const h = Math.floor(m / 60), mm = m % 60; return ((h % 12) || 12) + ':' + String(mm).padStart(2, '0') + ' ' + (h < 12 ? 'AM' : 'PM'); }
const addDays = (iso, n) => { const p = iso.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10); };
const when = nextThursday();
const order = (over) => Object.assign({
  action: 'account_subscribe', cadence: 'weekly',
  items: [{ item: 'Tagliatelle', quantity: 2 }, { item: 'Rigatoni', quantity: 1 }],
  fulfillment: 'pickup', day: when.iso, time: fmtTime(when.minutes),
  name: 'Anna Rossi', phone: '780-555-0100'
}, over || {});

/* ---------- sign-in links and sessions ---------- */
t('sign-in link: good for 20 minutes, for sign-in only, and not after tampering', () => {
  const now = Date.now();
  const token = guest.linkToken('anna@example.invalid', now);
  assert.strictEqual(guest.verify(token, 'link', now).email, 'anna@example.invalid');
  assert.ok(guest.verify(token, 'link', now + (guest.LINK_TTL - 5) * 1000), 'the link stopped working before 20 minutes');
  assert.strictEqual(guest.verify(token, 'link', now + (guest.LINK_TTL + 5) * 1000), null, 'the link still works after 20 minutes');
  assert.strictEqual(guest.verify(token, 'session', now), null, 'a sign-in link was accepted as a session');
  const forged = Buffer.from(JSON.stringify({ email: 'someone-else@example.invalid', exp: Math.floor(now / 1000) + 600 })).toString('base64url') + '.' + token.split('.')[1];
  assert.strictEqual(guest.verify(forged, 'link', now), null, 'a link with another email swapped in was accepted');
  assert.strictEqual(guest.verify('', 'link'), null);
  assert.strictEqual(guest.verify('a.b.c', 'link'), null);
  assert.ok(/^https:\/\/www\.dacecotfood\.com\/preview\/shop#signin=[\w.-]+$/.test(guest.linkUrl('anna@example.invalid')), 'the link does not open the preview page with the token after the #: ' + guest.linkUrl('anna@example.invalid'));
});

t('sign-in: a site manager cookie is not a guest session, and a made-up cookie is nobody', () => {
  const r = { setHeader(k, v) { this.v = v; } };
  auth.issueSession(r);
  const adminToken = String(r.v).split(';')[0].split('=')[1];
  assert.strictEqual(guest.current({ headers: { cookie: guest.COOKIE + '=' + adminToken } }), null, 'the site manager token signed a guest in');
  assert.strictEqual(guest.current({ headers: { cookie: guest.COOKIE + '=abc.def' } }), null);
  assert.strictEqual(guest.current({ headers: {} }), null);
});

t('email: only a real-looking address is accepted, and it is lower-cased', () => {
  assert.strictEqual(guest.cleanEmail('  Anna@Example.Invalid '), 'anna@example.invalid');
  ['', 'anna', 'anna@', '@x.ca', 'a b@x.ca', 'a@x', 'a@x.ca,b@y.ca', '<a@x.ca>', 'a@x.ca\nBcc: z@y.ca'].forEach((bad) => assert.strictEqual(guest.cleanEmail(bad), null, JSON.stringify(bad) + ' was accepted'));
});

/* ---------- the subscription's rules ---------- */
t('subscription: checked like a real order (rhythm, cart, day, address)', () => {
  const ok = guest.readSubscription(order());
  assert.strictEqual(ok.ok, true, JSON.stringify(ok));
  assert.deepStrictEqual(ok.subscription.items, [{ item: 'Tagliatelle', quantity: 2 }, { item: 'Rigatoni', quantity: 1 }]);
  assert.strictEqual(ok.subscription.start, when.iso);
  assert.strictEqual(ok.subscription.address, null);
  const bad = (over, status, word) => {
    const r = guest.readSubscription(order(over));
    assert.strictEqual(r.ok, false, JSON.stringify(over) + ' was accepted');
    assert.strictEqual(r.status, status, JSON.stringify(over) + ' → ' + r.status + ' ' + r.error);
    assert.ok(new RegExp(word, 'i').test(r.error), 'refusal does not say why: ' + r.error);
  };
  bad({ cadence: 'daily' }, 400, 'how often');
  bad({ cadence: '' }, 400, 'how often');
  bad({ items: [] }, 400, 'empty');
  bad({ name: '' }, 400, 'name');
  bad({ day: addDays(when.iso, 4) }, 409, 'pickup Thursday to Sunday');
  bad({ day: '2020-01-02' }, 400, 'passed');
  bad({ time: '11:00 PM' }, 409, 'market hours');
  bad({ fulfillment: 'delivery' }, 400, 'street address');
  bad({ fulfillment: 'delivery', delivery_address: '10123 82 Avenue NW', delivery_postal: 'M5H 2N2' }, 422, 'Edmonton');
  const del = guest.readSubscription(order({ fulfillment: 'delivery', delivery_address: '10123 82 Avenue NW', delivery_postal: 't6e1z9' }));
  assert.deepStrictEqual(del.subscription.address, { street: '10123 82 Avenue NW', unit: '', postal: 'T6E 1Z9' });
});

t('upcoming orders: every 7, 14 or 28 days on the chosen weekday, from today on', () => {
  const base = { status: 'active', start: '2027-03-04', time: '11:00 AM', skips: [] };   // a Thursday
  const dates = (cadence, today) => guest.upcoming(Object.assign({}, base, { cadence }), { today, content }).map((u) => u.date);
  assert.deepStrictEqual(dates('weekly', '2027-03-01'), ['2027-03-04', '2027-03-11', '2027-03-18', '2027-03-25', '2027-04-01', '2027-04-08']);
  assert.deepStrictEqual(dates('biweekly', '2027-03-01').slice(0, 3), ['2027-03-04', '2027-03-18', '2027-04-01']);
  assert.deepStrictEqual(dates('monthly', '2027-03-01').slice(0, 3), ['2027-03-04', '2027-04-01', '2027-04-29']);
  assert.deepStrictEqual(dates('weekly', '2027-03-05').slice(0, 2), ['2027-03-11', '2027-03-18'], 'an order in the past is listed as upcoming');
  assert.deepStrictEqual(dates('biweekly', '2027-03-05').slice(0, 2), ['2027-03-18', '2027-04-01'], 'the two-week rhythm drifted off its own dates');
  assert.strictEqual(dates('weekly', '2027-03-04')[0], '2027-03-04', 'today\'s order is missing');
  dates('weekly', '2027-03-01').forEach((d) => assert.strictEqual(new Date(d + 'T00:00:00Z').getUTCDay(), 4, d + ' is not a Thursday'));
  assert.strictEqual(guest.upcoming(Object.assign({}, base, { cadence: 'weekly' }), { today: '2027-03-01', content }).length, guest.UPCOMING);
});

t('upcoming orders: a skipped day and a closed day are marked, never "scheduled"; paused and cancelled show none', () => {
  const sub = { status: 'active', cadence: 'weekly', start: '2027-03-04', time: '11:00 AM', skips: ['2027-03-11'] };
  const closedContent = Object.create(content);
  closedContent.list = (k) => (k === 'closedDates' ? ['2027-03-18 | deep cleaning'] : content.list(k));
  const up = guest.upcoming(sub, { today: '2027-03-01', content: closedContent });
  const by = Object.fromEntries(up.map((u) => [u.date, u.status]));
  assert.strictEqual(by['2027-03-04'], 'scheduled');
  assert.strictEqual(by['2027-03-11'], 'skipped');
  assert.strictEqual(by['2027-03-18'], 'closed', 'an order is shown as scheduled on a day the restaurant is closed');
  assert.deepStrictEqual(guest.upcoming(Object.assign({}, sub, { status: 'paused' }), { today: '2027-03-01' }), []);
  assert.deepStrictEqual(guest.upcoming(Object.assign({}, sub, { status: 'cancelled' }), { today: '2027-03-01' }), []);
});

/* ---------- the pages ---------- */
t('preview page: an account button, the sign-in form, and every rhythm at checkout', () => {
  assert.strictEqual(PREVIEW.split('data-account-open').length - 1, 1, 'the header needs exactly one account button');
  assert.ok(/data-account-open aria-label="[^"]+"/.test(PREVIEW), 'the account button has no name for a screen reader');
  assert.ok(PREVIEW.includes('data-acct-form') && PREVIEW.includes('id="ac-email"'), 'no sign-in form');
  assert.ok(!/type="password"/.test(PREVIEW), 'the guest sign-in asks for a password');
  assert.ok(PREVIEW.includes('name="cadence" value="once" checked'), 'One time is not the default');
  Object.keys(guest.CADENCES).forEach((k) => assert.ok(PREVIEW.includes('name="cadence" value="' + k + '"> ' + guest.CADENCES[k].label), 'checkout does not offer ' + k));
  assert.deepStrictEqual(Object.keys(guest.CADENCES), ['weekly', 'biweekly', 'monthly']);
  assert.ok(PREVIEW.includes('No card is saved, nothing is charged and no order is made'), 'the account does not say it is a preview');
});

t('public pages: no account, no subscription, no sign-in', () => {
  assert.ok(PUBLIC_PAGES.length >= 15);
  PUBLIC_PAGES.forEach((f) => {
    const html = read(f);
    ['data-account', 'data-acct', 'name="cadence"', 'account_link', 'account_subscribe'].forEach((n) => assert.ok(!html.includes(n), f + ' contains "' + n + '": the preview leaked into a public page'));
  });
  assert.ok(!read('js/main.js').includes('account_'), 'js/main.js (loaded by every page) talks to the account actions');
});

(async () => {
  /* Fake network; `calls` is the evidence of what was (and was not) sent. */
  let calls = [];
  let resendStatus = 200;
  const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body), json: async () => body });
  const realFetch = global.fetch;
  global.fetch = async (url, init) => {
    url = String(url);
    calls.push({ url, method: (init && init.method) || 'GET', body: init && init.body ? String(init.body) : '' });
    if (url.includes('api.resend.com')) return reply(resendStatus, { id: 'em_test' });
    return reply(200, {});
  };

  /* Settings in memory; the orders table must never be touched. */
  const mem = new Map();
  const real = { getSetting: store.getSetting, setSetting: store.setSetting, record: store.record, init: store.init };
  let ordersTouched = 0;
  store.getSetting = async (k) => (mem.has(k) ? mem.get(k) : null);
  store.setSetting = async (k, v) => { if (v == null) mem.delete(k); else mem.set(k, String(v)); return v; };
  store.record = async () => { ordersTouched++; throw new Error('the account wrote an order'); };
  store.init = async () => { ordersTouched++; };

  const mkRes = () => {
    const r = { _s: 0, _j: null, _h: {} };
    r.status = (c) => { r._s = c; return r; };
    r.json = (j) => { r._j = j; return r; };
    r.setHeader = (k, v) => { r._h[k.toLowerCase()] = v; };
    r.end = () => {};
    return r;
  };
  const send = require('../api/send.js');
  const adminCookie = (() => { const r = mkRes(); auth.issueSession(r); return String(r._h['set-cookie']).split(';')[0]; })();
  /* Each test is its own visitor, so the limit on sign-in emails (5 in 10
     minutes per visitor) is tested on purpose below, not tripped by accident. */
  let visitor = 0;
  const call = async (body, cookies) => {
    const r = mkRes();
    await send({ method: 'POST', url: '/api/send', headers: { cookie: (cookies || []).join('; '), 'x-forwarded-for': '203.0.113.' + visitor }, body }, r);
    return r;
  };
  /* Sign a guest in the way the page does: ask for a link, read it out of the
     email that was "sent", press Finish. Returns the guest's cookie. */
  const signIn = async (email) => {
    calls = [];
    const a = await call({ action: 'account_link', email }, [adminCookie]);
    assert.strictEqual(a._s, 200, JSON.stringify(a._j));
    const mail = JSON.parse(calls.filter((c) => c.url.includes('api.resend.com'))[0].body);
    const token = /#signin=([\w.-]+)/.exec(mail.html)[1];
    const v = await call({ action: 'account_verify', token }, [adminCookie]);
    assert.strictEqual(v._s, 200, JSON.stringify(v._j));
    return { cookie: String(v._h['set-cookie']).split(';')[0], setCookie: String(v._h['set-cookie']), view: v._j, mail };
  };

  try {
    visitor++;
    await ta('preview only: without a site manager session every account action is refused, and nothing happens', async () => {
      const g = await signIn('anna@example.invalid');
      calls = []; const before = mem.size;
      for (const body of [
        { action: 'account_link', email: 'anna@example.invalid' },
        { action: 'account_verify', token: guest.linkToken('anna@example.invalid') },
        { action: 'account_me' }, { action: 'account_signout' }, order(),
        { action: 'account_change', change: 'cancel' }
      ]) {
        const r = await call(body, [g.cookie]);          // a guest cookie alone is not enough
        assert.strictEqual(r._s, 401, body.action + ' answered ' + r._s + ' with no site manager session');
        assert.strictEqual(r._j.success, false);
        assert.ok(!r._h['set-cookie'], body.action + ' set a cookie with no site manager session');
      }
      assert.deepStrictEqual(calls, [], 'a refused request reached the network');
      assert.strictEqual(mem.size, before, 'a refused request changed what is stored');
      mem.clear();
    });

    visitor++;
    await ta('sign-in: one email, to the address typed, carrying a link to the preview page', async () => {
      calls = [];
      const r = await call({ action: 'account_link', email: ' Anna@Example.invalid ' }, [adminCookie]);
      assert.strictEqual(r._s, 200, JSON.stringify(r._j));
      assert.strictEqual(calls.length, 1, 'expected exactly one request (the email)');
      const mail = JSON.parse(calls[0].body);
      assert.deepStrictEqual(mail.to, ['anna@example.invalid']);
      assert.ok(/sign-in link/i.test(mail.subject));
      assert.ok(/href="https:\/\/www\.dacecotfood\.com\/preview\/shop#signin=[\w.-]+"/.test(mail.html), 'the email has no sign-in link to the preview page');
      assert.ok(!r._h['set-cookie'], 'asking for a link signed the guest in');
      assert.strictEqual(mem.size, 0, 'asking for a link created an account');
    });

    visitor++;
    await ta('sign-in: a bad email sends nothing; a failed send is reported, not hidden', async () => {
      calls = [];
      const bad = await call({ action: 'account_link', email: 'not-an-email' }, [adminCookie]);
      assert.strictEqual(bad._s, 400);
      assert.deepStrictEqual(calls, []);
      resendStatus = 500;
      const down = await call({ action: 'account_link', email: 'anna@example.invalid' }, [adminCookie]);
      resendStatus = 200;
      assert.strictEqual(down._s, 502, JSON.stringify(down._j));
      assert.ok(/could not send/i.test(down._j.error));
    });

    visitor++;
    await ta('sign-in: Finish sets an HttpOnly cookie for that guest; an expired or forged link does not', async () => {
      const g = await signIn('anna@example.invalid');
      assert.ok(/HttpOnly/.test(g.setCookie) && /SameSite=Strict/.test(g.setCookie) && /Path=\//.test(g.setCookie), g.setCookie);
      assert.strictEqual(g.view.signed_in, true);
      assert.strictEqual(g.view.email, 'anna@example.invalid');
      assert.strictEqual(g.view.subscription, null);
      const me = await call({ action: 'account_me' }, [adminCookie, g.cookie]);
      assert.strictEqual(me._j.email, 'anna@example.invalid');
      const nobody = await call({ action: 'account_me' }, [adminCookie]);
      assert.deepStrictEqual(nobody._j, { success: true, signed_in: false });
      const old = guest.linkToken('anna@example.invalid', Date.now() - (guest.LINK_TTL + 60) * 1000);
      for (const token of [old, 'x.y', '', guest.linkToken('anna@example.invalid') + 'x']) {
        const r = await call({ action: 'account_verify', token }, [adminCookie]);
        assert.strictEqual(r._s, 400, 'token ' + JSON.stringify(token.slice(0, 12)) + ' answered ' + r._s);
        assert.ok(!r._h['set-cookie'], 'a bad link set a cookie');
      }
      mem.clear();
    });

    visitor++;
    await ta('subscription: needs the guest signed in', async () => {
      const r = await call(order(), [adminCookie]);
      assert.strictEqual(r._s, 401, JSON.stringify(r._j));
      assert.ok(/sign in/i.test(r._j.error));
      assert.strictEqual(mem.size, 0);
    });

    visitor++;
    await ta('subscription: saved with its upcoming orders; nothing is charged, emailed, dispatched or written as an order', async () => {
      const g = await signIn('anna@example.invalid');
      calls = []; ordersTouched = 0;
      const r = await call(order({ cadence: 'biweekly' }), [adminCookie, g.cookie]);
      assert.strictEqual(r._s, 200, JSON.stringify(r._j));
      const s = r._j.subscription;
      assert.strictEqual(s.status, 'active');
      assert.strictEqual(s.cadence_label, 'Every two weeks');
      assert.deepStrictEqual(s.lines.map((l) => [l.item, l.quantity]), [['Tagliatelle', 2], ['Rigatoni', 1]]);
      assert.strictEqual(s.upcoming.length, guest.UPCOMING);
      assert.strictEqual(s.upcoming[0].date, when.iso);
      assert.strictEqual(s.upcoming[1].date, addDays(when.iso, 14));
      assert.deepStrictEqual(calls, [], 'starting a subscription reached the network (email, Square or Uber)');
      assert.strictEqual(ordersTouched, 0, 'starting a subscription wrote to the orders table');
      assert.strictEqual(r._j.payment.status, 'not_connected', 'the preview claims a card is connected');
      assert.deepStrictEqual(priceList.PRICES, {}, 'price-list.js now has prices: update the amounts this test expects');
      assert.strictEqual(s.per_order, null, 'an amount was shown with no price on the list');
      s.lines.forEach((l) => assert.strictEqual(l.line_cents, null));
      const again = await call({ action: 'account_me' }, [adminCookie, g.cookie]);
      assert.deepStrictEqual(again._j.subscription, s, 'the subscription read back is not the one saved');
    });

    visitor++;
    await ta('subscription: a refused one changes nothing', async () => {
      const g = { cookie: (await signIn('anna@example.invalid')).cookie };
      const before = JSON.stringify([...mem]);
      const r = await call(order({ day: addDays(when.iso, 4) }), [adminCookie, g.cookie]);
      assert.strictEqual(r._s, 409);
      assert.strictEqual(JSON.stringify([...mem]), before);
    });

    visitor++;
    await ta('upcoming orders: skip, undo, pause, resume and cancel do what they say', async () => {
      const g = { cookie: (await signIn('anna@example.invalid')).cookie };
      await call(order({ cadence: 'weekly' }), [adminCookie, g.cookie]);
      const change = (body) => call(Object.assign({ action: 'account_change' }, body), [adminCookie, g.cookie]);
      const second = addDays(when.iso, 7);
      let r = await change({ change: 'skip', date: second });
      assert.strictEqual(r._s, 200, JSON.stringify(r._j));
      assert.strictEqual(r._j.subscription.upcoming.find((u) => u.date === second).status, 'skipped');
      assert.strictEqual(r._j.subscription.upcoming.find((u) => u.date === when.iso).status, 'scheduled');
      r = await change({ change: 'skip', date: addDays(when.iso, 3) });
      assert.strictEqual(r._s, 400, 'a date that is not one of the orders was skipped');
      r = await change({ change: 'unskip', date: second });
      assert.strictEqual(r._j.subscription.upcoming.find((u) => u.date === second).status, 'scheduled');
      r = await change({ change: 'pause' });
      assert.strictEqual(r._j.subscription.status, 'paused');
      assert.deepStrictEqual(r._j.subscription.upcoming, [], 'a paused subscription still lists orders');
      r = await change({ change: 'resume' });
      assert.strictEqual(r._j.subscription.upcoming.length, guest.UPCOMING);
      r = await change({ change: 'explode' });
      assert.strictEqual(r._s, 400);
      r = await change({ change: 'cancel' });
      assert.strictEqual(r._j.subscription.status, 'cancelled');
      assert.deepStrictEqual(r._j.subscription.upcoming, []);
      r = await change({ change: 'resume' });
      assert.strictEqual(r._s, 409, 'a cancelled subscription was brought back');
    });

    visitor++;
    await ta('privacy: one guest never sees or changes another guest\'s subscription', async () => {
      mem.clear();
      const anna = { cookie: (await signIn('anna@example.invalid')).cookie };
      const bruno = { cookie: (await signIn('bruno@example.invalid')).cookie };
      await call(order(), [adminCookie, anna.cookie]);
      const b = await call({ action: 'account_me' }, [adminCookie, bruno.cookie]);
      assert.strictEqual(b._j.email, 'bruno@example.invalid');
      assert.strictEqual(b._j.subscription, null, 'Bruno can see Anna\'s subscription');
      const x = await call({ action: 'account_change', change: 'cancel' }, [adminCookie, bruno.cookie]);
      assert.strictEqual(x._s, 409);
      const a = await call({ action: 'account_me' }, [adminCookie, anna.cookie]);
      assert.strictEqual(a._j.subscription.status, 'active', 'Bruno cancelled Anna\'s subscription');
      assert.notStrictEqual(guest.keyOf('anna@example.invalid'), guest.keyOf('bruno@example.invalid'));
    });

    visitor++;
    await ta('sign-in emails are capped: the 6th link in 10 minutes from one visitor is refused and not sent', async () => {
      calls = [];
      for (let i = 0; i < 5; i++) assert.strictEqual((await call({ action: 'account_link', email: 'anna@example.invalid' }, [adminCookie]))._s, 200, 'link ' + (i + 1) + ' was refused');
      const sixth = await call({ action: 'account_link', email: 'anna@example.invalid' }, [adminCookie]);
      assert.strictEqual(sixth._s, 429, 'a 6th sign-in email was sent');
      assert.strictEqual(calls.length, 5, 'expected 5 emails, saw ' + calls.length);
    });

    visitor++;
    await ta('guest checkout: a one-time order needs no account, creates none, and sets no guest cookie', async () => {
      mem.clear(); calls = []; ordersTouched = 0;
      const body = Object.assign(order(), { action: 'cart_preview', email: 'guest@example.invalid' });
      delete body.cadence;
      const r = await call(body, [adminCookie]);          // no guest cookie at all
      assert.strictEqual(r._s, 200, 'a one-time order was refused without an account: ' + JSON.stringify(r._j));
      assert.strictEqual(r._j.success, true);
      assert.deepStrictEqual(r._j.lines.map((l) => [l.item, l.quantity]), [['Tagliatelle', 2], ['Rigatoni', 1]]);
      assert.strictEqual(mem.size, 0, 'a guest checkout created an account');
      assert.ok(!r._h['set-cookie'], 'a guest checkout signed someone in');
      const sub = await call(order(), [adminCookie]);
      assert.strictEqual(sub._s, 401, 'a subscription was started without an account');
      assert.ok(PREVIEW.includes('data-cart-guest-note>Checking out as a guest: no account needed for a one-time order.'), 'the checkout does not say an account is not needed');
      const js = read('js/cart.js');
      assert.ok(js.includes("var sub = cadence() !== 'once';") && js.includes('if (sub && !account.signed_in)'), 'the cart no longer asks for an account only when the order is a subscription');
    });

    visitor++;
    await ta('sign out: the cookie is cleared', async () => {
      const g = await signIn('anna@example.invalid');
      const r = await call({ action: 'account_signout' }, [adminCookie, g.cookie]);
      assert.ok(/Max-Age=0/.test(String(r._h['set-cookie'])), 'sign out did not clear the cookie');
      assert.strictEqual(r._j.signed_in, false);
    });
  } finally {
    global.fetch = realFetch;
    Object.assign(store, real);
    Object.keys(saved).forEach((k) => { if (saved[k] == null) delete process.env[k]; else process.env[k] = saved[k]; });
  }

  if (failures.length) {
    failures.forEach((f) => console.error('  ✗ ' + f.name + '\n      ' + f.message));
    console.error('\n✗ ' + failures.length + ' account test(s) failed, ' + passed + ' passed');
    process.exit(1);
  }
  console.log('✓ ' + passed + ' account tests passed');
})();
