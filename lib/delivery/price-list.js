/* ============================================================
   da Cecot — what each market pasta costs, for the cart preview.

   EMPTY ON PURPOSE (2026-12-07). Erika has not sent a price per pasta: her
   emails hold the June Square links for 450 g and 1 kg (retired 2026-12-01,
   because shapes cost different amounts) and nothing per shape. A made-up
   price must never be shown, so until her list arrives every pasta is
   "price not set" and the cart shows no subtotal.

   When she sends it: one line per pasta, the name exactly as its tile shows
   it on the Pasta & Market page, the price in cents.

     'Tagliatelle': 1200,   // $12.00

   This feeds the PREVIEW cart only (lib/delivery/cart.js, the build). The
   live delivery order still reads lib/delivery/prices.js, which stays shut
   until Square retail (Haruun, 2026-12-06).
   ============================================================ */

const PRICES = {
};

/* Unit price in cents, or null when the pasta has no price yet. */
function cents(name) {
  const key = String(name == null ? '' : name).trim();
  if (!Object.prototype.hasOwnProperty.call(PRICES, key)) return null;
  const n = Number(PRICES[key]);
  return Number.isInteger(n) && n > 0 ? n : null;
}

module.exports = { PRICES, cents };
