// /api/uber/webhook — Uber Direct tells us when a delivery's status changes.
//
// Uber signs each event: HMAC-SHA256 of the RAW body, keyed by the webhook's
// signing key (UBER_DIRECT_WEBHOOK_KEY), hex, in x-uber-signature. So Vercel's
// JSON parsing is off below and the bytes are read as they arrived.
//
// Flow: verify → event.delivery_status → find our order (the delivery was
// created with external_id = our order id; falls back to Uber's delivery id) →
// store the new status on the order → a cancelled or returned delivery raises
// the bell and a push for Erika.
//
// 503 when the key is not set, 401 on a bad signature, otherwise 200 fast:
// Uber retries only on 5xx/timeouts, and the site manager's Refresh button
// reads the same status straight from Uber if an event is ever missed.
const store = require('../../lib/orders/store');
const uber = require('../../lib/delivery/uber');
const delivery = require('../../lib/delivery/delivery');

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    if (req.body != null && (typeof req.body === 'string' || Buffer.isBuffer(req.body))) {
      return resolve(Buffer.isBuffer(req.body) ? req.body.toString('utf8') : req.body);
    }
    const chunks = [];
    req.on('data', (c) => { chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const handler = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!uber.webhookConfigured()) return res.status(503).json({ error: 'Uber webhooks are not configured.' });

  const raw = await readRawBody(req);
  const sig = req.headers['x-uber-signature'] || req.headers['x-postmates-signature'];
  if (!uber.verifyWebhook(sig, raw)) return res.status(401).json({ error: 'Invalid signature.' });

  let event;
  try { event = JSON.parse(raw || '{}'); } catch (e) { event = {}; }
  if (String(event.kind || '') !== 'event.delivery_status') return res.status(200).json({ ok: true, ignored: true });

  try {
    const data = (event.data && typeof event.data === 'object') ? event.data : {};
    const deliveryId = data.id || event.delivery_id || null;
    const status = data.status || event.status || null;
    if (!deliveryId || !status) return res.status(200).json({ ok: true, ignored: true });

    await store.init();
    let order = null;
    if (data.external_id) order = await store.get(String(data.external_id)).catch(() => null);
    if (!order) {
      const rows = await store.list({ type: 'order' }).catch(() => []);
      order = rows.find((r) => r.details && r.details.uber && r.details.uber.delivery_id === deliveryId) || null;
    }
    // Only ever touch a delivery order that this very delivery belongs to.
    const mine = order && delivery.isDeliveryOrder(order) && order.details.uber && order.details.uber.delivery_id === deliveryId;
    if (!mine) return res.status(200).json({ ok: true, matched: false });

    const info = uber.summarize(Object.assign({}, data, { id: deliveryId, status: status }), order.details.uber);
    const next = delivery.applyUpdate(order, info);
    await store.update(order.id, { details: next.details });
    if (next.alert) {
      try { await require('../../lib/notify/dispatch').notify(next.alert); } catch (e) { console.error('delivery alert failed', e && e.message); }
    }
    return res.status(200).json({ ok: true, matched: true });
  } catch (err) {
    console.error('Uber webhook handler error', String(err && err.message || err));
    return res.status(200).json({ ok: true, deferred: true });
  }
};

module.exports = handler;
// Tell Vercel not to parse the body — the signature is over the exact bytes.
module.exports.config = { api: { bodyParser: false } };
