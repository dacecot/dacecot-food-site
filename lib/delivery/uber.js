/* ============================================================
   da Cecot — Uber Direct client.

   Env (Vercel → Settings → Environment Variables). With none of them set the
   module reports "not configured", the site refuses delivery orders and the
   site manager's button says so — nothing is dispatched by accident:
     UBER_DIRECT_CLIENT_ID      Uber Direct dashboard → Developer
     UBER_DIRECT_CLIENT_SECRET
     UBER_DIRECT_CUSTOMER_ID    the organisation / customer id
     UBER_DIRECT_SANDBOX        "true" while testing: a robo-courier, no car
     UBER_DIRECT_WEBHOOK_KEY    the webhook's signing key (status updates)
     UBER_DIRECT_API_BASE_URL   optional, default https://api.uber.com
     UBER_DIRECT_AUTH_BASE_URL  optional, default https://auth.uber.com

   One delivery per order. A quote is asked for the guest's address at
   checkout (free, dispatches nothing, good for 15 minutes) and again when
   Erika taps Send courier; the delivery is created with that second quote.

   Read from developer.uber.com/docs/deliveries (API reference 2026-10-24;
   authentication and webhooks guides 2026-12-06).
   ============================================================ */
const crypto = require('crypto');

function env(k, d) { const v = process.env[k]; return v == null || String(v).trim() === '' ? d : String(v).trim(); }
function configured() { return !!(env('UBER_DIRECT_CLIENT_ID') && env('UBER_DIRECT_CLIENT_SECRET') && env('UBER_DIRECT_CUSTOMER_ID')); }
function webhookConfigured() { return !!env('UBER_DIRECT_WEBHOOK_KEY'); }
function sandbox() { return /^(1|true|yes)$/i.test(env('UBER_DIRECT_SANDBOX', '')); }
function apiBase() { return env('UBER_DIRECT_API_BASE_URL', 'https://api.uber.com').replace(/\/$/, ''); }
function authBase() { return env('UBER_DIRECT_AUTH_BASE_URL', 'https://auth.uber.com').replace(/\/$/, ''); }

/* ---------- OAuth client-credentials token, cached per process ----------
   Uber allows 100 token requests an hour and tokens last 30 days, so a warm
   function reuses its token. */
let cached = null;      // { token, expiresAt }
let inFlight = null;
async function getToken(fetchImpl) {
  const f = fetchImpl || fetch;
  if (cached && Date.now() < cached.expiresAt) return cached.token;
  if (!inFlight) {
    inFlight = (async () => {
      const form = new URLSearchParams({
        client_id: env('UBER_DIRECT_CLIENT_ID'), client_secret: env('UBER_DIRECT_CLIENT_SECRET'),
        grant_type: 'client_credentials', scope: 'eats.deliveries'
      });
      const r = await f(authBase() + '/oauth/v2/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form.toString() });
      const text = await r.text();
      let json = null; try { json = JSON.parse(text); } catch (e) {}
      if (!r.ok || !json || !json.access_token) {
        throw new Error('Uber Direct sign-in failed (' + r.status + ')' + (json && json.error ? ': ' + json.error : ''));
      }
      const ttl = Number(json.expires_in) > 0 ? Number(json.expires_in) : 3600;
      cached = { token: json.access_token, expiresAt: Date.now() + Math.min(ttl, 86400) * 1000 - 60 * 1000 };
      return cached.token;
    })().finally(() => { inFlight = null; });
  }
  return inFlight;
}
function invalidateToken() { cached = null; }

async function request(method, path, body, fetchImpl) {
  const f = fetchImpl || fetch;
  const attempt = async () => {
    const token = await getToken(f);
    const init = { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Accept: 'application/json' } };
    if (body !== undefined) init.body = JSON.stringify(body);
    return f(apiBase() + path, init);
  };
  let r = await attempt();
  if (r.status === 401) { invalidateToken(); r = await attempt(); }
  const text = await r.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch (e) {}
  if (!r.ok) {
    const msg = (json && (json.message || json.code || json.error)) || ('HTTP ' + r.status);
    const err = new Error('Uber Direct ' + method + ' ' + path.replace(/\/customers\/[^/]+/, '/customers/…') + ': ' + msg);
    err.status = r.status; err.body = json; err.code = json && (json.code || json.kind) || null;
    throw err;
  }
  return json || {};
}

function customerPath(rest) { return '/v1/customers/' + encodeURIComponent(env('UBER_DIRECT_CUSTOMER_ID')) + rest; }
async function createQuote(body, fetchImpl) { return request('POST', customerPath('/delivery_quotes'), body, fetchImpl); }
async function createDelivery(body, fetchImpl) { return request('POST', customerPath('/deliveries'), body, fetchImpl); }
async function getDelivery(id, fetchImpl) { return request('GET', customerPath('/deliveries/' + encodeURIComponent(id)), undefined, fetchImpl); }
async function cancelDelivery(id, fetchImpl) { return request('POST', customerPath('/deliveries/' + encodeURIComponent(id) + '/cancel'), {}, fetchImpl); }

/* ---------- pure payload builders (tested) ---------- */
function addressJson(street, postal, unit) {
  const lines = [String(street)];
  if (unit) lines.push(String(unit));
  return JSON.stringify({ street_address: lines, city: 'Edmonton', state: 'AB', zip_code: String(postal), country: 'CA' });
}
function phoneE164(s) {
  const digits = String(s == null ? '' : s).replace(/[^\d]/g, '');
  if (digits.length === 10) return '+1' + digits;
  if (digits.length === 11 && digits[0] === '1') return '+' + digits;
  return null;
}

/* `shop` = { name, street, postal, phone, notes } (lib/delivery/delivery.js
   reads it from the site manager). `drop` = { street, unit, postal, phone,
   valueCents }. No time windows are sent: the courier is asked for now. */
function buildQuoteRequest(drop, shop) {
  const body = {
    pickup_address: addressJson(shop.street, shop.postal),
    dropoff_address: addressJson(drop.street, drop.postal, drop.unit),
    pickup_phone_number: shop.phone,
    external_store_id: 'dacecot-market'
  };
  const phone = phoneE164(drop.phone);
  if (phone) body.dropoff_phone_number = phone;
  if (Number(drop.valueCents) > 0) body.manifest_total_value = Number(drop.valueCents);
  return body;
}

function dropOf(order) {
  const d = (order && order.details) || {};
  return { street: d.delivery_address, unit: d.delivery_unit, postal: d.delivery_postal, phone: order.phone, valueCents: d.food_cents };
}

function buildDeliveryRequest(order, shop, quoteId) {
  const d = order.details || {};
  const qty = Math.max(1, parseInt(d.quantity, 10) || 1);
  const notes = [d.delivery_unit ? 'Unit ' + d.delivery_unit : '', d.notes || ''].filter(Boolean).join('. ').slice(0, 280);
  const body = {
    pickup_name: shop.name,
    pickup_business_name: shop.name,
    pickup_address: addressJson(shop.street, shop.postal),
    pickup_phone_number: shop.phone,
    pickup_notes: shop.notes || undefined,
    dropoff_name: String(order.name || 'Customer').slice(0, 100),
    dropoff_address: addressJson(d.delivery_address, d.delivery_postal, d.delivery_unit),
    dropoff_phone_number: phoneE164(order.phone) || shop.phone,
    dropoff_notes: notes || undefined,
    manifest_items: [{ name: String(d.item || 'Pasta shop order').slice(0, 100), quantity: qty, size: 'small' }],
    manifest_reference: String(order.id).slice(0, 8).toUpperCase(),
    manifest_total_value: Math.max(0, Number(d.food_cents) || 0),
    deliverable_action: 'deliverable_action_meet_at_door',
    undeliverable_action: 'return',
    external_store_id: 'dacecot-market',
    external_id: String(order.id),
    // A second tap, or a retry after a timeout, must not book a second car.
    // The attempt number changes only after Uber cancelled the first one.
    idempotency_key: 'dacecot-' + String(order.id) + '-' + (Number(d.uber_attempts) || 0)
  };
  if (quoteId) body.quote_id = quoteId;
  if (sandbox()) body.test_specifications = { robo_courier_specification: { mode: 'auto' } };
  Object.keys(body).forEach((k) => { if (body[k] === undefined) delete body[k]; });
  return body;
}

/* What the checkout shows. Fee is in cents. */
function summarizeQuote(q) {
  q = q || {};
  const fee = Number(q.fee);
  return {
    quote_id: q.id || null,
    fee_cents: Number.isFinite(fee) && fee >= 0 ? Math.round(fee) : null,
    currency: String(q.currency || 'cad').toUpperCase(),
    minutes: Number.isFinite(Number(q.duration)) ? Math.round(Number(q.duration)) : null,
    dropoff_eta: q.dropoff_eta || null,
    expires: q.expires || null
  };
}

/* The slice of Uber's delivery object we keep on the order (details.uber). */
function summarize(resp, prev) {
  resp = resp || {};
  prev = prev || null;
  const c = resp.courier || null;
  return Object.assign({}, prev || {}, {
    delivery_id: resp.id || (prev && prev.delivery_id) || null,
    quote_id: resp.quote_id || (prev && prev.quote_id) || null,
    fee_cents: Number.isFinite(Number(resp.fee)) && resp.fee != null ? Number(resp.fee) : (prev && prev.fee_cents != null ? prev.fee_cents : null),
    status: resp.status || (prev && prev.status) || 'pending',
    tracking_url: resp.tracking_url || (prev && prev.tracking_url) || null,
    dropoff_eta: resp.dropoff_eta || (prev && prev.dropoff_eta) || null,
    courier: c && c.name ? { name: c.name || null, phone: c.phone_number || null, vehicle: c.vehicle_type || null } : (prev && prev.courier) || null,
    undeliverable_reason: resp.undeliverable_reason || (prev && prev.undeliverable_reason) || null,
    live_mode: resp.live_mode != null ? !!resp.live_mode : (prev ? prev.live_mode : null),
    updated_at: new Date().toISOString()
  });
}

async function quote(drop, shop, fetchImpl) {
  return summarizeQuote(await createQuote(buildQuoteRequest(drop, shop), fetchImpl));
}

/* Quote, then create, one order. Throws with a readable message. */
async function dispatchOrder(order, shop, fetchImpl) {
  const q = await createQuote(buildQuoteRequest(dropOf(order), shop), fetchImpl);
  const resp = await createDelivery(buildDeliveryRequest(order, shop, q && q.id), fetchImpl);
  const info = summarize(resp, null);
  if (info.fee_cents == null && q && Number.isFinite(Number(q.fee))) info.fee_cents = Number(q.fee);
  info.dispatched_at = new Date().toISOString();
  return info;
}

async function refreshOrder(prev, fetchImpl) {
  if (!prev || !prev.delivery_id) return prev;
  return summarize(await getDelivery(prev.delivery_id, fetchImpl), prev);
}

async function cancelOrder(prev, fetchImpl) {
  if (!prev || !prev.delivery_id) return prev;
  const resp = await cancelDelivery(prev.delivery_id, fetchImpl);
  return summarize(Object.assign({ status: 'canceled' }, resp), prev);
}

/* Webhook signature: HMAC-SHA256 of the raw body, keyed by the webhook's
   signing key, hex — in x-uber-signature (x-postmates-signature is the same
   value on delivery events). Constant-time compare. */
function verifyWebhook(signatureHeader, rawBody) {
  const key = env('UBER_DIRECT_WEBHOOK_KEY');
  if (!key || !signatureHeader) return false;
  const body = rawBody == null ? '' : (Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody));
  const expected = crypto.createHmac('sha256', key).update(body, 'utf8').digest('hex');
  const a = Buffer.from(String(signatureHeader).trim().toLowerCase());
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  try { return crypto.timingSafeEqual(a, b); } catch (e) { return false; }
}

const STATUS_LABEL = {
  pending: 'Courier booked', pickup: 'Courier on the way to the market', pickup_complete: 'Picked up',
  dropoff: 'On the way to the guest', delivered: 'Delivered', canceled: 'Cancelled by Uber', returned: 'Returned to the market'
};
function statusLabel(s) { return STATUS_LABEL[s] || (s ? String(s).replace(/_/g, ' ') : 'Courier booked'); }
const ENDED = ['delivered', 'canceled', 'returned'];
function isActive(info) { return !!(info && info.delivery_id && ENDED.indexOf(info.status) < 0); }

module.exports = {
  configured, webhookConfigured, sandbox, getToken, invalidateToken, request,
  createQuote, createDelivery, getDelivery, cancelDelivery,
  addressJson, phoneE164, buildQuoteRequest, buildDeliveryRequest, dropOf,
  summarizeQuote, summarize, quote, dispatchOrder, refreshOrder, cancelOrder,
  verifyWebhook, statusLabel, isActive, ENDED
};
