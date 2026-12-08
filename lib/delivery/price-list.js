/* ============================================================
   da Cecot — what each market pasta costs, by size.

   Erika's prices, emailed 2026-12-07 (Haruun pasted them in):

     Rigatoni, Fusilli, Paccheri, Gigli, Radiatori, Caserecce
                                     175 g $4.95   450 g $11.95   1 kg $24.95
     Tagliatelle, Bucatini, Mafalde  175 g $5.50   450 g $12.95   1 kg $26.95

   Intro offer on the six short shapes: "175 g for $3.50. Limit one trial pack
   per customer." Haruun 2026-12-07: all six short shapes; the site allows ONE
   trial pack per order (guests check out without an account, so a returning
   customer cannot be recognised; Erika handles repeats herself).

   NOT priced until Erika confirms them: Spaghetti, Gnocchi, Fresh Pasta
   Sheets, Ravioli Ricotta e Spinaci, Cappellacci. A pasta with no price shows
   none and its order goes through without one; a price is never invented.

   One source: the Pasta & Market tiles, the order form, the preview cart, the
   server's order total (api/send.js) and the preview checkout
   (lib/delivery/cart.js) all read this file. The live DELIVERY order still
   reads lib/delivery/prices.js, which stays shut until Square retail (Haruun,
   2026-12-06).
   ============================================================ */

const SIZES = ['175 g', '450 g', '1 kg'];
const TRIAL = '175 g trial pack';
const TRIAL_CENTS = 350;
const TRIAL_LIMIT = 1; // per order
const TRIAL_NOTE = '175 g for $3.50. Limit one trial pack per customer.';

const SHORT = { '175 g': 495, '450 g': 1195, '1 kg': 2495 };
const LONG = { '175 g': 550, '450 g': 1295, '1 kg': 2695 };
const TRIAL_SHAPES = ['Rigatoni', 'Fusilli', 'Paccheri', 'Gigli', 'Radiatori', 'Caserecce'];

const PRICES = {};
TRIAL_SHAPES.forEach((n) => { PRICES[n] = SHORT; });
['Tagliatelle', 'Bucatini', 'Mafalde'].forEach((n) => { PRICES[n] = LONG; });

function key(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); }
function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

function hasTrial(name) { return TRIAL_SHAPES.includes(key(name)); }

/* The sizes a pasta is sold in, in order: [{ size, cents, trial }]. Empty for
   a pasta with no price yet. */
function options(name) {
  const n = key(name);
  if (!has(PRICES, n)) return [];
  const out = SIZES.filter((s) => has(PRICES[n], s)).map((s) => ({ size: s, cents: PRICES[n][s], trial: false }));
  if (hasTrial(n)) out.push({ size: TRIAL, cents: TRIAL_CENTS, trial: true });
  return out;
}

/* Unit price in cents for a pasta in a size, or null when it has none. */
function cents(name, size) {
  const s = key(size);
  const o = options(name).find((x) => x.size === s);
  return o ? o.cents : null;
}

function isTrial(size) { return key(size) === TRIAL; }
function money(c) { return '$' + (c / 100).toFixed(2); }

/* What the browser needs: { name: [{ size, cents, trial }] }. */
function table() {
  const out = {};
  Object.keys(PRICES).forEach((n) => { out[n] = options(n); });
  return out;
}

module.exports = { SIZES, TRIAL, TRIAL_CENTS, TRIAL_LIMIT, TRIAL_NOTE, TRIAL_SHAPES, PRICES, options, cents, isTrial, hasTrial, money, table };
