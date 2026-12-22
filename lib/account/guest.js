/* ============================================================
   da Cecot — guest accounts and the pasta subscription (PREVIEW).
   Haruun, 2026-12-07: guests sign up, hold a pasta subscription and see
   their upcoming orders. Decisions that day: preview only, sign-in by email
   link (no password), Square charges the card each time, the guest picks the
   pastas, and the rhythm is weekly, every two weeks or monthly.

   PREVIEW ONLY. Every action here needs a site manager session first
   (api/send.js checks it), so no guest can reach any of it yet.

   Sign-in. The guest types an email and is sent a link that is good for 20
   minutes. The link only OPENS the preview page, with the token after the #
   (never sent to a server by the browser, never in a log); the guest then
   presses "Finish signing in". Same reason as the cancel link in
   lib/orders/guest-cancel.js: mail scanners open every link in an email.

   Storage. One row per guest in the settings table, key guest:<hash of the
   email>. No new table, so nothing to migrate for a preview. A launch moves
   this to a table of its own.

   Money. NOTHING is charged. A price comes only from
   lib/delivery/price-list.js (empty until Erika sends her prices) and the
   card step is not connected: `payment.status` is always 'not_connected'.
   No number is made up to fill the gap.
   ============================================================ */
const crypto = require('crypto');
const store = require('../orders/store');
const mailer = require('../orders/mailer');
const R = require('../orders/reservations');
const hours = require('../cms/hours');
const cart = require('../delivery/cart');
const delivery = require('../delivery/delivery');
const uberLib = require('../delivery/uber');
const priceList = require('../delivery/price-list');

const SITE = process.env.SITE_URL || 'https://www.dacecotfood.com';
const PAGE = '/preview/shop';
const COOKIE = 'dacecot_guest';
const SESSION_TTL = 30 * 24 * 60 * 60;   // seconds
const LINK_TTL = 20 * 60;                // seconds
const UPCOMING = 6;                      // orders shown ahead
const MAX_SKIPS = 26;

/* Every 4 weeks, not "the same date each month": the order stays on the
   weekday the guest chose, and the market only sells pasta Thursday to Sunday. */
const CADENCES = {
  weekly: { days: 7, label: 'Every week' },
  biweekly: { days: 14, label: 'Every two weeks' },
  monthly: { days: 28, label: 'Monthly (every 4 weeks)' }
};

function str(v) { return v == null ? '' : String(v).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim(); }
function fail(status, error) { return { ok: false, status, error }; }

/* ---------- tokens ---------- */
function b64url(buf) { return Buffer.from(buf).toString('base64').replace(/=+$/g, '').replace(/\+/g, '-').replace(/\//g, '_'); }
function unb64(s) { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Buffer.from(s, 'base64'); }
function baseSecret() { const s = process.env.SESSION_SECRET; return (s && s.length >= 16) ? s : null; }
/* A key of its own per purpose, so a site manager's session token is never a
   guest's, and a sign-in link is never a session. */
function keyFor(purpose) { return crypto.createHmac('sha256', baseSecret()).update('guest-account:' + purpose).digest(); }
function sign(payload, purpose) {
  const body = b64url(JSON.stringify(payload));
  return body + '.' + b64url(crypto.createHmac('sha256', keyFor(purpose)).update(body).digest());
}
function verify(token, purpose, now) {
  if (!baseSecret() || typeof token !== 'string' || token.length > 2000) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const want = Buffer.from(b64url(crypto.createHmac('sha256', keyFor(purpose)).update(parts[0]).digest()));
  const got = Buffer.from(parts[1]);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  let p;
  try { p = JSON.parse(unb64(parts[0]).toString('utf8')); } catch (e) { return null; }
  if (!p || typeof p.email !== 'string' || typeof p.exp !== 'number') return null;
  if ((now || Date.now()) / 1000 > p.exp) return null;
  return p;
}

function cleanEmail(v) {
  const e = String(v == null ? '' : v).trim().toLowerCase();
  return (e.length <= 254 && /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/.test(e)) ? e : null;
}
function linkToken(email, now) { return sign({ email, exp: Math.floor((now || Date.now()) / 1000) + LINK_TTL }, 'link'); }
function linkUrl(email, now) { return SITE + PAGE + '#signin=' + linkToken(email, now); }

function isProd() { return process.env.VERCEL === '1' || process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production'; }
function cookie(value, maxAge) {
  return COOKIE + '=' + encodeURIComponent(value) + '; Max-Age=' + maxAge + '; Path=/; HttpOnly' + (isProd() ? '; Secure' : '') + '; SameSite=Strict';
}
function issue(res, email, now) {
  res.setHeader('Set-Cookie', cookie(sign({ email, exp: Math.floor((now || Date.now()) / 1000) + SESSION_TTL }, 'session'), SESSION_TTL));
}
function clear(res) { res.setHeader('Set-Cookie', cookie('', 0)); }
function current(req) {
  const h = (req && req.headers && req.headers.cookie) || '';
  let raw = null;
  h.split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > -1 && p.slice(0, i).trim() === COOKIE) { try { raw = decodeURIComponent(p.slice(i + 1).trim()); } catch (e) { raw = null; } }
  });
  const s = verify(raw, 'session');
  return s ? cleanEmail(s.email) : null;
}

/* ---------- storage ---------- */
function keyOf(email) { return 'guest:' + crypto.createHash('sha256').update(email).digest('hex').slice(0, 40); }
async function load(email) {
  const raw = await store.getSetting(keyOf(email));
  if (!raw) return null;
  try { const a = JSON.parse(raw); return (a && a.email === email) ? a : null; } catch (e) { return null; }
}
async function save(account) { await store.setSetting(keyOf(account.email), JSON.stringify(account)); return account; }

/* ---------- the subscription ---------- */
function addDays(iso, n) {
  const p = iso.split('-').map(Number);
  return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10);
}

/* What the guest asked for, checked like a real order: the cart, a first day
   that is a pasta day inside market hours, and an address for delivery. */
function readSubscription(data, over) {
  over = over || {};
  data = data || {};
  const content = over.content || require('../cms/content');
  const cadence = str(data.cadence).toLowerCase();
  if (!CADENCES[cadence]) return fail(400, 'Please choose how often: every week, every two weeks or monthly.');
  const shop = require('../market/shops').get(str(data.shop) || 'market');
  if (!shop || shop.id === 'lunch') return fail(400, 'This shop has no subscription.');
  const items = cart.parseItems(data.items, shop.prices);
  if (!items.ok) return items;
  const name = str(data.name).slice(0, 80), phone = str(data.phone).slice(0, 30);
  if (!name || !phone) return fail(400, 'Please fill in your name and phone.');
  const isDelivery = str(data.fulfillment).toLowerCase() === 'delivery';
  const when = cart.checkDay(shop, content, items.lines, isDelivery ? 'delivery' : 'pickup', data, over);
  if (!when.ok) return when;
  let address = null;
  if (isDelivery) {
    if (!uberLib.phoneE164(phone)) return fail(400, 'Please enter a 10-digit phone number. The courier may need to call you.');
    const a = delivery.cleanAddress(data);
    if (!a.ok) return a;
    address = { street: a.street, unit: a.unit || '', postal: a.postal };
  }
  return {
    ok: true,
    name, phone,
    subscription: {
      status: 'active',
      cadence,
      shop: shop.id,
      items: items.lines,
      fulfillment: isDelivery ? 'delivery' : 'pickup',
      start: when.iso,
      time: str(data.time),
      address,
      allergies: str(data.allergies).slice(0, 200),
      notes: str(data.notes).slice(0, 400),
      skips: []
    }
  };
}

/* The next orders, from Edmonton's today on. A skipped date and a day the
   restaurant is closed stay in the list, marked, so the guest sees why there
   is a gap; neither is ever charged or made. */
function upcoming(sub, over) {
  over = over || {};
  if (!sub || sub.status !== 'active' || !CADENCES[sub.cadence]) return [];
  const content = over.content || require('../cms/content');
  const today = over.today || R.todayISO();
  const step = CADENCES[sub.cadence].days;
  const out = [];
  let d = sub.start;
  for (let guard = 0; d < today && guard < 2000; guard++) d = addDays(d, step);
  for (let i = 0; i < UPCOMING; i++, d = addDays(d, step)) {
    const skipped = (sub.skips || []).indexOf(d) > -1;
    const closed = hours.isClosedOn(content, d);
    out.push({ date: d, time: sub.time, status: skipped ? 'skipped' : closed ? 'closed' : 'scheduled' });
  }
  return out;
}

function view(account, over) {
  over = over || {};
  const sub = account.subscription || null;
  const shop = sub && require('../market/shops').get(sub.shop || 'market');
  const prices = over.prices || (shop ? shop.prices : priceList);
  let subscription = null;
  if (sub) {
    const p = cart.priced(sub.items || [], prices);
    subscription = {
      status: sub.status,
      cadence: sub.cadence,
      cadence_label: (CADENCES[sub.cadence] || {}).label || '',
      fulfillment: sub.fulfillment,
      time: sub.time,
      address: sub.address ? { street: sub.address.street, unit: sub.address.unit, postal: sub.address.postal } : null,
      lines: p.lines,
      per_order_cents: p.subtotal_cents,
      per_order: p.subtotal_cents == null ? null : delivery.money(p.subtotal_cents),
      upcoming: upcoming(sub, over)
    };
  }
  return {
    signed_in: true,
    email: account.email,
    name: account.name || '',
    subscription,
    payment: { status: 'not_connected', note: 'Preview: no card is saved and nothing is charged.' }
  };
}

/* ---------- the actions (POST /api/send { action: 'account_…' }) ---------- */
const ACTIONS = ['account_link', 'account_verify', 'account_me', 'account_signout', 'account_subscribe', 'account_change'];
function handles(action) { return ACTIONS.indexOf(action) > -1; }

async function handle(req, res, data, over) {
  over = over || {};
  const action = data && data.action;
  const send = (status, body) => res.status(status).json(body);
  const no = (f) => send(f.status, { success: false, error: f.error });
  if (!baseSecret()) return send(503, { success: false, error: 'Accounts are not set up on this site yet.' });

  if (action === 'account_link') {
    const email = cleanEmail(data.email);
    if (!email) return send(400, { success: false, error: 'Please enter a valid email address.' });
    const html = mailer.wrap(
      '<p style="font-size:15px;line-height:1.6;color:#333;margin:0 0 6px">Here is your sign-in link for your da Cecot account.</p>' +
      '<table role="presentation" style="margin:20px 0 8px"><tr><td style="border-radius:8px;background:' + mailer.BRAND.terracotta + '">' +
      '<a href="' + mailer.esc(linkUrl(email)) + '" style="display:inline-block;padding:13px 26px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:700;color:#fff;text-decoration:none;border-radius:8px">Sign in to da Cecot</a>' +
      '</td></tr></table>' +
      '<p style="font-size:13px;line-height:1.6;color:#666;margin:14px 0 0">The link works for 20 minutes. If you did not ask for it, you can ignore this email.</p>');
    const r = await mailer.deliver(email, 'Your da Cecot sign-in link', html);
    if (!r || !r.ok) return send(502, { success: false, error: 'We could not send the email just now. Please try again in a minute.' });
    return send(200, { success: true, sent: true });
  }

  if (action === 'account_verify') {
    const t = verify(String(data.token || ''), 'link');
    const email = t && cleanEmail(t.email);
    if (!email) return send(400, { success: false, error: 'That sign-in link has expired or is not valid. Ask for a new one.' });
    let account = await load(email);
    if (!account) account = await save({ email, name: '', phone: '', created_at: new Date().toISOString(), subscription: null });
    issue(res, email);
    return send(200, Object.assign({ success: true }, view(account, over)));
  }

  if (action === 'account_signout') { clear(res); return send(200, { success: true, signed_in: false }); }

  const email = current(req);
  if (action === 'account_me') {
    if (!email) return send(200, { success: true, signed_in: false });
    const account = await load(email);
    if (!account) { clear(res); return send(200, { success: true, signed_in: false }); }
    return send(200, Object.assign({ success: true }, view(account, over)));
  }

  if (!email) return send(401, { success: false, error: 'Sign in to your account first.' });
  const account = await load(email);
  if (!account) { clear(res); return send(401, { success: false, error: 'Sign in to your account first.' }); }

  if (action === 'account_subscribe') {
    const s = readSubscription(data, over);
    if (!s.ok) return no(s);
    account.name = s.name; account.phone = s.phone;
    account.subscription = Object.assign(s.subscription, { updated_at: new Date().toISOString() });
    await save(account);
    return send(200, Object.assign({ success: true }, view(account, over)));
  }

  if (action === 'account_change') {
    const sub = account.subscription;
    const what = str(data.change).toLowerCase();
    if (!sub || sub.status === 'cancelled') return send(409, { success: false, error: 'You have no subscription to change.' });
    if (what === 'pause') sub.status = 'paused';
    else if (what === 'resume') sub.status = 'active';
    else if (what === 'cancel') sub.status = 'cancelled';
    else if (what === 'skip' || what === 'unskip') {
      const date = R.parseDate(data.date);
      const listed = upcoming(Object.assign({}, sub, { status: 'active' }), over).some((u) => u.date === date);
      if (!date || !listed) return send(400, { success: false, error: 'That date is not one of your upcoming orders.' });
      const skips = (sub.skips || []).filter((d) => d !== date && d >= (over.today || R.todayISO()));
      if (what === 'skip') skips.push(date);
      if (skips.length > MAX_SKIPS) return send(400, { success: false, error: 'That is a lot of skipped orders. Pause the subscription instead.' });
      sub.skips = skips.sort();
    } else return send(400, { success: false, error: 'Unknown change.' });
    sub.updated_at = new Date().toISOString();
    await save(account);
    return send(200, Object.assign({ success: true }, view(account, over)));
  }

  return send(400, { success: false, error: 'Unknown action.' });
}

module.exports = {
  COOKIE, CADENCES, LINK_TTL, UPCOMING, handles, handle,
  cleanEmail, linkToken, linkUrl, verify, current, issue, readSubscription, upcoming, view, keyOf
};
