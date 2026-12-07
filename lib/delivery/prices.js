/* ============================================================
   da Cecot — what a market pasta costs, as the SERVER knows it.

   Empty on purpose (Haruun, 2026-12-06: delivery waits for Square retail).
   The Pasta & Market page prints no prices and the order form's own price
   field comes from the browser, so it is never used for a delivery total.
   Until Square retail fills this from Erika's Square catalogue, priceCents()
   answers null for every pasta and lib/delivery/delivery.js refuses the
   delivery order — a guest can never be sent to a checkout for a total the
   site made up.

   Square retail replaces `lookup` (setLookup) with a catalogue read.
   ============================================================ */

let lookup = () => null;

/* Unit price in cents for a pasta by its tile name, or null when unknown.
   Async, because the Square catalogue is a network read. A lookup that throws
   is an unknown price, never a guess. */
async function priceCents(item) {
  let v = null;
  try { v = await lookup(String(item == null ? '' : item).trim()); } catch (e) { v = null; }
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}
function setLookup(fn) { lookup = typeof fn === 'function' ? fn : () => null; }

module.exports = { priceCents, setLookup };
