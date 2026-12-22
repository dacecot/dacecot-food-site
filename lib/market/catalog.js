/* ============================================================
   da Cecot — what the market makes to order, and how much of it.
   Meeting with Erika, 2026-12-21; limits confirmed by Haruun the same day:
   5 kg for every pre-order shape, 10 pieces of lasagne.

   Two kinds of market pasta:
     - ALWAYS: on the shelf every market day, no weekly limit.
     - PREORDER: made only against orders. Orders close Sunday night, the
       kitchen makes them the following week, and each has a weekly limit.
   Each pre-order item has TWO limits, kept apart: one for pickup at the
   market, one for the Wednesday delivery.

   Gnocchi, Ravioli Ricotta e Spinaci and Cappellacci are in neither list:
   they are not ordered online, and Erika has not confirmed their prices or
   whether they are counted in kilos or portions.

   The limits are fields in the site manager (lib/cms/schema.js, "Weekly pasta
   limits"), built from this list, so the two cannot disagree.
   ============================================================ */
const priceList = require('../delivery/price-list');

const ALWAYS = ['Tagliatelle', 'Caserecce', 'Radiatori', 'Fresh Pasta Sheets'];
const PREORDER = [
  { name: 'Spaghetti', id: 'Spaghetti', unit: 'kg', limit: 5 },
  { name: 'Bucatini', id: 'Bucatini', unit: 'kg', limit: 5 },
  { name: 'Mafalde', id: 'Mafalde', unit: 'kg', limit: 5 },
  { name: 'Rigatoni', id: 'Rigatoni', unit: 'kg', limit: 5 },
  { name: 'Fusilli', id: 'Fusilli', unit: 'kg', limit: 5 },
  { name: 'Paccheri', id: 'Paccheri', unit: 'kg', limit: 5 },
  { name: 'Gigli', id: 'Gigli', unit: 'kg', limit: 5 },
  { name: 'Baked Lasagne', id: 'Lasagne', unit: 'piece', limit: 10 }
];
const BUCKETS = ['pickup', 'delivery'];
const GRAMS = { '175 g': 175, '450 g': 450, '1 kg': 1000 };
GRAMS[priceList.TRIAL] = 175;

function key(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); }
function preorder(name) { return PREORDER.find((p) => p.name === key(name)) || null; }
function limitKey(p, bucket) { return (bucket === 'delivery' ? 'deliveryLimit' : 'marketLimit') + p.id; }

/* The weekly limit in the unit it is counted in: grams, or pieces. */
function limitOf(content, p, bucket) {
  const n = content.num(limitKey(p, bucket));
  const v = Number.isFinite(n) && n > 0 ? n : 0;
  return p.unit === 'kg' ? Math.round(v * 1000) : Math.floor(v);
}

/* The sizes the one-pasta order form offers. Spaghetti has no price yet, but
   its limit is in kilos, so its order must still say how much: the usual
   sizes, each with no price (cents null). */
function formOptions(name) {
  const priced = priceList.options(name);
  if (priced.length) return priced;
  const p = preorder(name);
  return p && p.unit === 'kg' ? priceList.SIZES.map((size) => ({ size, cents: null, trial: false })) : [];
}
function formTable() {
  const out = {};
  ALWAYS.concat(PREORDER.map((p) => p.name)).forEach((n) => { const o = formOptions(n); if (o.length) out[n] = o; });
  return out;
}

/* How much of its limit an order line uses, or null when it cannot be told
   (a kilo item with no size). */
function amount(p, size, quantity) {
  if (p.unit === 'piece') return quantity;
  const g = GRAMS[key(size)];
  return g ? g * quantity : null;
}

module.exports = { ALWAYS, PREORDER, BUCKETS, preorder, limitKey, limitOf, formOptions, formTable, amount, key };
