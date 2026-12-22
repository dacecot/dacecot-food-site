/* ============================================================
   da Cecot — the stock an order has taken.

   One row per order line, in market_holds (lib/orders/schema.sql):
     bucket  'pickup' | 'delivery' | 'lunch' (a preview's are 'test:…', so a
             test order never moves a bar a guest sees)
     period  the order week's Monday, or the lunch day
     amount  grams, or pieces / portions
     status  'held' until expires_at while the guest pays; 'kept' once it is
             paid (or needs no online payment); 'released' when cancelled

   What is left is worked out from the rows every time. Nothing is reset on
   Sunday: a new week is a new period, so its bars start full by themselves.

   take() is the only way in, and it is all or nothing under one database lock:
   two guests asking for the last kilo at the same moment cannot both get it.
   ============================================================ */
const fs = require('fs');
const path = require('path');
const store = require('../orders/store');

const FILE = process.env.MARKET_HOLDS_FILE || path.join(__dirname, '..', '..', '.data', 'holds.json');
const LOCK = 20261221;
const LIVE = "(status = 'kept' OR (status = 'held' AND expires_at > now()))";

/* lines: [{ bucket, period, item, amount, limit }] → { ok } or { ok:false, item, left } */
function check(lines, usedOf) {
  const need = new Map();
  for (const l of lines) {
    const k = l.bucket + '|' + l.period + '|' + l.item;
    const had = need.get(k) || Object.assign({}, l, { amount: 0 });
    had.amount += l.amount; need.set(k, had);
  }
  for (const l of need.values()) {
    const left = Math.max(0, l.limit - usedOf(l));
    if (l.amount > left) return { ok: false, item: l.item, left };
  }
  return { ok: true };
}

const pg = {
  async take(orderId, lines, minutes) {
    const c = await store.pool().connect();
    try {
      await c.query('BEGIN');
      await c.query('SELECT pg_advisory_xact_lock($1)', [LOCK]);
      const used = new Map();
      for (const l of lines) {
        const k = l.bucket + '|' + l.period + '|' + l.item;
        if (used.has(k)) continue;
        const r = await c.query('SELECT COALESCE(SUM(amount), 0) AS n FROM market_holds WHERE bucket = $1 AND period = $2 AND item = $3 AND ' + LIVE, [l.bucket, l.period, l.item]);
        used.set(k, Number(r.rows[0].n));
      }
      const out = check(lines, (l) => used.get(l.bucket + '|' + l.period + '|' + l.item));
      if (!out.ok) { await c.query('ROLLBACK'); return out; }
      for (const l of lines) {
        await c.query("INSERT INTO market_holds (order_id, bucket, period, item, amount, status, expires_at) VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $7::int IS NULL THEN NULL ELSE now() + make_interval(mins => $7::int) END)",
          [orderId, l.bucket, l.period, l.item, l.amount, minutes == null ? 'kept' : 'held', minutes == null ? null : minutes]);
      }
      await c.query('COMMIT');
      return out;
    } catch (e) {
      try { await c.query('ROLLBACK'); } catch (e2) { /* the connection is gone */ }
      throw e;
    } finally { c.release(); }
  },
  async used(bucket, period) {
    const r = await store.pool().query('SELECT item, SUM(amount) AS n FROM market_holds WHERE bucket = $1 AND period = $2 AND ' + LIVE + ' GROUP BY item', [bucket, period]);
    const out = {}; r.rows.forEach((x) => { out[x.item] = Number(x.n); }); return out;
  },
  async keep(orderId) {
    const r = await store.pool().query("UPDATE market_holds SET status = 'kept', expires_at = NULL WHERE order_id = $1 RETURNING bucket, period, item, amount", [orderId]);
    return r.rows.map((x) => Object.assign(x, { amount: Number(x.amount) }));
  },
  async release(orderId) { await store.pool().query("UPDATE market_holds SET status = 'released' WHERE order_id = $1", [orderId]); }
};

function readAll() { try { const v = JSON.parse(fs.readFileSync(FILE, 'utf8')); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
function writeAll(v) { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(v, null, 1) + '\n'); }
function live(r) { return r.status === 'kept' || (r.status === 'held' && r.expires_at > Date.now()); }
const local = {
  async take(orderId, lines, minutes) {
    const all = readAll();
    const out = check(lines, (l) => all.filter((r) => live(r) && r.bucket === l.bucket && r.period === l.period && r.item === l.item).reduce((s, r) => s + r.amount, 0));
    if (!out.ok) return out;
    lines.forEach((l) => all.push({ order_id: orderId, bucket: l.bucket, period: l.period, item: l.item, amount: l.amount, status: minutes == null ? 'kept' : 'held', expires_at: minutes == null ? null : Date.now() + minutes * 60000 }));
    writeAll(all);
    return out;
  },
  async used(bucket, period) {
    const out = {};
    readAll().filter((r) => live(r) && r.bucket === bucket && r.period === period).forEach((r) => { out[r.item] = (out[r.item] || 0) + r.amount; });
    return out;
  },
  async keep(orderId) {
    const all = readAll(), mine = all.filter((r) => r.order_id === orderId);
    mine.forEach((r) => { r.status = 'kept'; r.expires_at = null; });
    writeAll(all);
    return mine.map((r) => ({ bucket: r.bucket, period: r.period, item: r.item, amount: r.amount }));
  },
  async release(orderId) { const all = readAll(); all.forEach((r) => { if (r.order_id === orderId) r.status = 'released'; }); writeAll(all); }
};
function impl() { return store.backend() === 'postgres' ? pg : local; }

module.exports = {
  FILE,
  take: (...a) => impl().take(...a),
  used: (...a) => impl().used(...a),
  keep: (...a) => impl().keep(...a),
  release: (...a) => impl().release(...a)
};
