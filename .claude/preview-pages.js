/* ============================================================
   da Cecot — Pasta at Home and Lunch Delivery, from the two mockups Erika
   emailed on 2026-12-08 (Haruun, 2026-12-21: build both, with real checkout).

   PREVIEW ONLY: build.js hands these to cart-preview.js, which writes them as
   JS modules served behind the site manager login. They are never public .html
   files. The words are Erika's. What they sell and for how much is in
   lib/market/shops.js; nothing here types a price.

   Open with Erika, and said so on the page: this week's ingredients and
   allergens, the meatballs price, the lunch lasagna price.
   ============================================================ */
const shops = require('../lib/market/shops');
const money = (c) => '$' + (c / 100).toFixed(2);
const e = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const CSS = `
.pv .section{padding:clamp(38px,5vw,64px) 0}
.pv .hero--page{min-height:0;padding:84px 24px 60px}
.pv .label{text-transform:none;letter-spacing:.4px;font-size:.92rem}
.pv-rhythm{background:var(--terracotta);color:#fff;text-align:center;padding:13px 24px;font-size:.98rem;font-weight:500}
.pv-cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:22px;margin-top:28px}
.pv-card{display:flex;flex-direction:column;background:#fbf8f2;border:1px solid rgba(74,46,34,.14);border-radius:12px;box-shadow:0 14px 40px rgba(74,46,34,.12);padding:26px 26px 24px;color:var(--brown)}
.pv-card h3{margin:0 0 4px}
.pv-card__price{font-family:var(--serif);font-size:1.5rem;font-weight:600;margin:0 0 12px}
.pv-card ul{list-style:none;margin:0 0 18px;padding:0}
.pv-card li{padding:7px 0;border-bottom:1px solid rgba(74,46,34,.14)}
.pv-card .btn{margin-top:auto}
.pv-card .btn[disabled]{opacity:.55;cursor:not-allowed}
.pv-left{margin:0 0 16px;font-weight:600;color:var(--olive)}
.pv-left.is-out{color:#8a1c1c}
.pv-note{max-width:720px;margin:26px auto 0;text-align:center;font-size:.98rem}
.pv-pair{display:grid;grid-template-columns:1fr 1fr;gap:22px}
.pv-kitchen{max-width:720px;margin:0 auto;background:#fff;border:1px dashed rgba(74,46,34,.4);border-radius:12px;padding:22px 24px;color:var(--brown)}
.pv-kitchen h2{font-size:1.4rem;margin:0 0 6px}
.pv-kitchen__row{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin:14px 0}
.pv-kitchen input{width:100%;min-height:44px;padding:0 10px;border:1px solid rgba(74,46,34,.3);border-radius:8px;font:inherit;color:inherit;background:#fff}
.pv-kitchen label{display:block;font-weight:600;font-size:.9rem;margin-bottom:4px}
@media(max-width:900px){.pv-cards{grid-template-columns:minmax(0,560px);justify-content:center}}
@media(max-width:700px){.pv-pair,.pv-kitchen__row{grid-template-columns:1fr}.pv .hero--page{padding:64px 20px 46px}}
`.trim();

const add = (name, text) => `<button type="button" class="btn btn--terra" data-cart-add data-product="${e(name)}">${text}</button>`;

const home = {
  slug: 'pasta-at-home', shop: 'home', title: 'Pasta at Home | da Cecot',
  body: `<style>${CSS}</style>
<div class="pv">
<section class="hero hero--page hero--dark" style="background-image:url('images/market/pasta-market-products.webp');" aria-labelledby="home-h1">
  <div class="hero__inner reveal">
    <span class="label">Pasta at Home</span>
    <h1 id="home-h1">Make it a fresh pasta night.</h1>
    <p>Fresh pasta and house-made sauces from our Whyte Ave pastificio. Try a box once or make it part of your week.</p>
    <div class="btn-group"><a class="btn btn--terra" href="#boxes">Choose your pasta box</a></div>
  </div>
</section>
<div class="pv-rhythm">New menu Friday · Order or skip by Sunday · Tuesday delivery or free pickup</div>

<section class="section section--cream" id="boxes" aria-labelledby="boxes-h">
  <div class="container">
    <div class="text-center narrow reveal"><h2 id="boxes-h">Choose your pasta box</h2></div>
    <div class="pv-cards reveal">
${shops.BOXES.map((b) => `      <article class="pv-card"><h3>${e(b.name)}</h3><p class="pv-card__price">${money(b.cents)}</p><ul>${b.inside.map((x) => '<li>' + e(x) + '</li>').join('')}</ul>${add(b.name, 'Add to cart')}</article>`).join('\n')}
    </div>
    <p class="pv-note">Add house-made meatballs to any box (price to come). Tuesday pickup is free. Tuesday delivery by Uber Direct is quoted by address before payment.</p>
  </div>
</section>

<section class="section section--linen" aria-labelledby="week-h">
  <div class="container pv-pair">
    <article class="pv-card reveal"><h2 id="week-h">This week’s menu</h2><p>Sample pairings:</p><ul><li>Rigatoni with beef ragù</li><li>Tagliatelle with Plasé</li><li>Ricotta and spinach ravioli with tomato and basil</li></ul>
      <p><strong>Ingredients and allergens:</strong> to be added by the kitchen for each week’s items.</p></article>
    <article class="pv-card reveal"><h2>Sample Thursdays are back!</h2><p>We’re bringing back a favourite from Chappelle. Reserve a free 100 g fresh pasta sample for Thursday pickup at our Whyte Ave shop. One per household.</p>
      <button type="button" class="btn btn--outline" disabled style="color:var(--brown);border-color:var(--brown);">Reserve my Thursday sample</button>
      <p style="margin-top:10px;font-size:.9rem;">Layout only: this button is not connected yet.</p></article>
  </div>
</section>
</div>`
};

const lunch = {
  slug: 'lunch-delivery', shop: 'lunch', title: 'Lunch Delivery | da Cecot',
  body: `<style>${CSS}</style>
<div class="pv">
<section class="hero hero--page hero--dark" style="background-image:url('images/food/menu-hero.jpg');" aria-labelledby="lunch-h1">
  <div class="hero__inner reveal">
    <span class="label">Da Cecot · Pasta &amp; Market</span>
    <h1 id="lunch-h1">Lunch Delivery</h1>
    <p>Fresh from our kitchen on Whyte Ave. We make lunch in small batches and set aside a limited number of portions for delivery.</p>
  </div>
</section>
<div class="pv-rhythm">Order with Da Cecot · Delivered by Uber Direct</div>

<section class="section section--cream" aria-labelledby="dishes-h">
  <div class="container">
    <div class="text-center narrow reveal"><span class="label" style="color:var(--terracotta);" data-lunch-day>Next lunch</span><h2 id="dishes-h">The lunch menu</h2></div>
    <div class="pv-cards reveal">
${shops.DISHES.map((d) => `      <article class="pv-card" data-lunch-dish="${e(d.name)}"><h3>${e(d.name)}</h3><p class="pv-card__price">${d.cents == null ? 'Price to come' : money(d.cents)}</p><p class="pv-left" data-lunch-left role="status"></p>${add(d.name, 'Add to cart')}</article>`).join('\n')}
    </div>
    <p class="pv-note">We cook in small batches so we can serve fresh food, waste less, and give our kitchen the time to make every dish with care.</p>
  </div>
</section>

<section class="section section--linen" aria-labelledby="kitchen-h">
  <div class="container">
    <form class="pv-kitchen" data-lunch-set>
      <h2 id="kitchen-h">Kitchen: set the portions</h2>
      <p>Only the restaurant would see this part. Set each dish once before service. The count above goes down as orders are placed, and the last portion can only be sold once.</p>
      <div class="pv-kitchen__row">
${shops.DISHES.map((d) => `        <div><label for="ln-${d.id}">${e(d.name)}</label><input id="ln-${d.id}" name="${d.id}" type="number" min="0" max="500" inputmode="numeric" required></div>`).join('\n')}
      </div>
      <button type="submit" class="btn btn--terra">Save portions</button>
      <p role="status" data-lunch-saved style="margin-top:10px;"></p>
    </form>
  </div>
</section>
</div>
<script>
(function () {
  var form = document.querySelector('[data-lunch-set]'), saved = document.querySelector('[data-lunch-saved]');
  function api(body) {
    return fetch('/api/send', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) }).then(function (r) { return r.json(); });
  }
  function draw(r) {
    if (!r || r.success !== true) { saved.textContent = (r && r.error) || 'The portions could not be read. Please reload.'; return false; }
    document.querySelector('[data-lunch-day]').textContent = r.day ? r.label + (r.sample ? ' · sample numbers from the mockup' : '') : 'No lunch in the next two weeks';
    r.dishes.forEach(function (d) {
      var card = document.querySelector('[data-lunch-dish="' + d.name + '"]'), t = card.querySelector('[data-lunch-left]'), b = card.querySelector('button');
      t.textContent = d.left > 0 ? d.left + (d.left === 1 ? ' portion left' : ' portions left') : 'Sold out for today';
      t.classList.toggle('is-out', d.left <= 0);
      b.disabled = d.left <= 0;
      if (document.activeElement !== form.elements[d.id]) form.elements[d.id].value = d.set;
    });
    return true;
  }
  function load() { api({ action: 'lunch_stock' }).then(draw).catch(function () { draw(null); }); }
  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var portions = {};
    new FormData(form).forEach(function (v, k) { portions[k] = v; });
    api({ action: 'lunch_set', portions: portions }).then(function (r) { if (draw(r)) saved.textContent = 'Saved.'; }).catch(function () { draw(null); });
  });
  load();
  setInterval(function () { if (!document.hidden) load(); }, 20000);
})();
</script>`
};

module.exports = { home, lunch };
