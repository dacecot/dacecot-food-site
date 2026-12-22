/* ============================================================
   da Cecot — the three shops the cart can run: what each sells, for how much,
   on which days, and what stock an order takes.

     market  the Pasta & Market page. Can go public (site manager → Delivery →
             "Use the cart with online payment").
     home    Pasta at Home, Erika's mockup of 2026-12-08. PREVIEW ONLY.
     lunch   Lunch Delivery, Erika's mockup of 2026-12-08. PREVIEW ONLY.

   Prices are only ones Erika has given: the market list (price-list.js), the
   box "pilot prices" in her mockup email, and the two lunch pastas at their
   price on the printed menu (.claude/menu-data.js: Ragù alla Bolognese and
   Salsa al Baffo, $22). The lunch lasagna has no price, so it cannot be paid
   for. The house-made meatballs add-on has none either and is only described.
   ============================================================ */
const store = require('../orders/store');
const priceList = require('../delivery/price-list');
const catalog = require('./catalog');
const calendar = require('./calendar');

function fixed(list) {
  const by = {};
  list.forEach((p) => { by[p.name] = p; });
  const has = (n) => Object.prototype.hasOwnProperty.call(by, n);
  return {
    options: (n) => (has(n) ? [{ size: '', cents: by[n].cents, trial: false }] : []),
    cents: (n, size) => (has(n) && !size ? by[n].cents : null),
    isTrial: () => false,
    table: () => list.reduce((o, p) => { o[p.name] = [{ size: '', cents: p.cents, trial: false }]; return o; }, {})
  };
}

const BOXES = [
  { name: 'Fresh Pasta Box', cents: 5495, inside: ['2 × 450 g fresh pasta', '2 × 12 oz sauce'] },
  { name: 'Family Dinner Box', cents: 8495, inside: ['2 × 450 g fresh pasta', '2 × 8 oz sauce', '2 × 500 g lasagna'] },
  { name: 'Pastificio Box', cents: 8295, inside: ['450 g fresh pasta', '350 g ravioli', '2 × 12 oz sauce', '1 × 500 g lasagna'] }
];
// `sample` = the portion counts drawn in Erika's mockup, shown until real ones are set.
const DISHES = [
  { name: 'Rigatoni al Ragù', id: 'rigatoni', cents: 2200, sample: 4 },
  { name: 'Lasagna alla Bolognese', id: 'lasagna', cents: null, sample: 1 },
  { name: 'Caserecce al Baffo', id: 'caserecce', cents: 2200, sample: 0 }
];

/* Lunch portions for a day: the kitchen sets them once before service. In the
   settings store, not content.json, which rebuilds the site on every save. */
const portionsKey = (day) => 'lunch:' + day;
async function portions(day) {
  let saved = null;
  try { saved = JSON.parse(await store.getSetting(portionsKey(day)) || 'null'); } catch (e) { saved = null; }
  const counts = {};
  DISHES.forEach((d) => { counts[d.name] = saved && Number.isInteger(saved[d.name]) ? saved[d.name] : d.sample; });
  return { counts, sample: !saved };
}
async function setPortions(day, counts) {
  const clean = {};
  DISHES.forEach((d) => { const n = parseInt(counts && counts[d.id], 10); clean[d.name] = Number.isFinite(n) ? Math.max(0, Math.min(500, n)) : 0; });
  await store.setSetting(portionsKey(day), JSON.stringify(clean));
  return clean;
}

const SHOPS = {
  market: {
    id: 'market', path: '/pasta-shop.html', preview: '/preview/shop', prices: priceList, days: calendar.marketDays, delivery: true, pickup: true,
    /* The stock lines of an order. Always-available pasta takes none. */
    async stock(content, lines, fulfillment, day, over) {
      const bucket = fulfillment === 'delivery' ? 'delivery' : 'pickup';
      const period = calendar.week(calendar.now(over).iso).id;
      return lines.filter((l) => catalog.preorder(l.item)).map((l) => {
        const p = catalog.preorder(l.item);
        return { bucket, period, item: p.name, amount: catalog.amount(p, l.size, l.quantity), limit: catalog.limitOf(content, p, bucket) };
      });
    }
  },
  home: {
    id: 'home', path: null, preview: '/preview/pasta-at-home', prices: fixed(BOXES), days: calendar.homeDays, delivery: true, pickup: true,
    async stock() { return []; }
  },
  lunch: {
    id: 'lunch', path: null, preview: '/preview/lunch', prices: fixed(DISHES), days: calendar.lunchDays, delivery: true, pickup: false,
    async stock(content, lines, fulfillment, day) {
      const p = await portions(day);
      return lines.map((l) => ({ bucket: 'lunch', period: day, item: l.item, amount: l.quantity, limit: p.counts[l.item] || 0 }));
    }
  }
};
function get(id) { return Object.prototype.hasOwnProperty.call(SHOPS, id) ? SHOPS[id] : null; }

module.exports = { get, BOXES, DISHES, portions, setPortions };
