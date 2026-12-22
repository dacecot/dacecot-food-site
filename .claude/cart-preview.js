/* ============================================================
   da Cecot — the delivery + cart PREVIEW page (Haruun, 2026-12-07).

   The Pasta & Market page as it will look with delivery and a cart, for a
   signed-in site manager only. build.js renders the page a second time in
   preview mode and hands the HTML here; this file adds the cart (header
   button, dialog, config) and rewrites the page so it can be served from
   /preview/shop by lib/cms/handlers/preview.js. The output is a JS module,
   lib/preview/shop-page.js, never a public .html page.

   Nothing in here touches the live pages: the cart's CSS is inline in the
   preview and its script (js/cart.js) is only loaded by it.
   ============================================================ */

const { CADENCES } = require('../lib/account/guest');
const PRICE_LIST = require('../lib/delivery/price-list');

/* The size picker on a priced pasta's tile (lib/delivery/price-list.js).
   js/cart.js reads it when Add to cart is pressed. */
function sizePicker(name) {
  const opts = PRICE_LIST.options(name);
  if (!opts.length) return '';
  return '<label class="tile-size"><span>Size</span><select data-cart-size aria-label="' + name + ' size">' +
    opts.map((o) => '<option value="' + o.size + '">' + o.size + ' · ' + PRICE_LIST.money(o.cents) + '</option>').join('') + '</select></label>';
}

const ACCOUNT_ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8.2" r="3.7"/><path d="M4.5 20c.9-3.6 3.9-5.6 7.5-5.6s6.6 2 7.5 5.6"/></svg>';
const CART_ICON ='<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h2.2l2.3 11.2a1 1 0 0 0 1 .8h9.3a1 1 0 0 0 1-.8L20.5 8H6.3"/><circle cx="9.5" cy="19.5" r="1.4"/><circle cx="17" cy="19.5" r="1.4"/></svg>';

const CSS = `
.preview-bar{background:#374225;color:#f9f7ef;text-align:center;padding:9px 16px;font-size:.88rem;line-height:1.4;font-weight:500}
.cart-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;width:46px;height:46px;margin-left:auto;padding:0;border:0;border-radius:50%;background:none;color:var(--brown);cursor:pointer;-webkit-tap-highlight-color:transparent}
.cart-btn:hover{background:rgba(74,46,34,.08)}
.cart-btn:focus-visible,.cart__qty button:focus-visible,.cart__remove:focus-visible,.cart__link:focus-visible{outline:3px solid var(--gold);outline-offset:2px}
.cart-btn__count{position:absolute;top:2px;right:0;min-width:20px;height:20px;padding:0 5px;border-radius:10px;background:var(--terracotta);color:#fff;font:600 .72rem/20px var(--sans);text-align:center;box-sizing:border-box}
.cart-btn__count[hidden]{display:none}
.nav-toggle{margin-left:6px}
@media (min-width:901px){.cart-btn{order:3;margin-left:18px}.nav .nav-links{margin-left:auto}}
.cart [data-cart-step][hidden]{display:none}
.cart__empty{margin:10px 0 20px;color:var(--brown)}
.cart__lines{list-style:none;margin:14px 0 6px;padding:0}
.cart__line{display:grid;grid-template-columns:1fr auto;gap:6px 12px;align-items:center;padding:12px 0;border-bottom:1px solid rgba(74,46,34,.14);color:var(--brown)}
.cart__name{font-family:var(--serif);font-size:1.15rem;line-height:1.2}
.cart__price{font-size:.9rem;opacity:.8;grid-column:1}
.cart__line-total{font-weight:600;text-align:right}
.cart__qty{display:inline-flex;align-items:center;gap:2px;grid-column:1}
.cart__qty button{width:44px;height:44px;border:1px solid rgba(74,46,34,.3);border-radius:10px;background:#fff;color:var(--brown);font-size:1.2rem;line-height:1;cursor:pointer}
.cart__qty output{min-width:38px;text-align:center;font-weight:600}
.cart__remove{grid-column:2;justify-self:end;min-height:44px;padding:0 4px;border:0;background:none;color:var(--warm-brown);text-decoration:underline;text-underline-offset:3px;font:inherit;font-size:.9rem;cursor:pointer}
.cart__sum{margin:14px 0 18px;color:var(--brown);font-size:.98rem}
.cart__sum strong{font-family:var(--serif);font-size:1.25rem;font-weight:600}
.cart__link{display:block;width:100%;min-height:44px;margin-top:8px;border:0;background:none;color:var(--brown);text-decoration:underline;text-underline-offset:3px;font:inherit;cursor:pointer}
.cart__notice{margin:10px 0 14px;padding:12px 14px;border-radius:10px;background:rgba(63,81,46,.12);border:1px solid rgba(63,81,46,.4);color:var(--brown);font-size:.95rem}
.cart__totals{display:grid;grid-template-columns:1fr auto;gap:6px 16px;margin:14px 0;color:var(--brown)}
.cart__totals dt,.cart__totals dd{margin:0}
.cart__totals dd{text-align:right;font-weight:600}
.cart__totals .is-total{font-family:var(--serif);font-size:1.25rem;padding-top:8px;border-top:1px solid rgba(74,46,34,.2)}
.cart__when{margin:0 0 16px;color:var(--brown);font-size:.95rem}
.cart__error{margin:12px 0 0;color:#8a1c1c;font-size:.95rem}
.cart__error:empty{display:none}
.cart__added{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:210;max-width:calc(100vw - 32px);padding:11px 18px;border-radius:999px;background:var(--brown);color:var(--cream);font-size:.92rem;box-shadow:0 10px 30px rgba(0,0,0,.25)}
.cart__added[hidden]{display:none}
.acct-btn{margin-left:auto}
.acct-btn+.cart-btn{margin-left:2px}
.acct-btn__dot{position:absolute;top:8px;right:8px;width:10px;height:10px;border-radius:50%;background:var(--olive);border:2px solid var(--cream)}
.acct-btn__dot[hidden]{display:none}
@media (min-width:901px){.acct-btn{margin-left:18px}.acct-btn+.cart-btn{margin-left:2px}}
.acct [hidden]{display:none}
.acct p{color:var(--brown)}
.acct__h{font-family:var(--serif);font-size:1.2rem;font-weight:600;color:var(--brown);margin:18px 0 6px}
.acct__upcoming{list-style:none;margin:0 0 10px;padding:0}
.acct__upcoming li{display:grid;grid-template-columns:1fr auto;gap:2px 12px;align-items:center;padding:8px 0;border-bottom:1px solid rgba(74,46,34,.14);color:var(--brown)}
.acct__upcoming .is-off span{opacity:.62}
.acct__upcoming small{grid-column:1;font-size:.86rem;opacity:.85}
.acct__upcoming button{grid-row:1 / span 2;grid-column:2;min-height:44px;padding:0 6px;border:0;background:none;color:var(--warm-brown);text-decoration:underline;text-underline-offset:3px;font:inherit;font-size:.9rem;cursor:pointer}
.acct__upcoming button:focus-visible{outline:3px solid var(--gold);outline-offset:2px}
.acct .btn--outline{width:100%;margin-top:6px;color:var(--brown);border-color:var(--brown)}
.cart__sub-note{margin:-4px 0 14px}
@media (max-width:520px){.cart .order-modal__panel{padding:22px 18px}.cart .form-row{grid-template-columns:1fr;gap:0}}
`.trim();

/* The cart dialog. `config` is what js/cart.js reads: the pickup hours and
   closures the order form already uses, and each pasta's price in cents
   (lib/delivery/price-list.js: each pasta's sizes and prices, Erika 2026-12-07). */
function cartHtml(config) {
  const live = config.mode === 'live';
  const both = config.pickup && config.delivery;
  return `
    <div class="order-modal cart" data-cart hidden>
      <div class="order-modal__backdrop" data-cart-close></div>
      <div class="order-modal__panel" role="dialog" aria-modal="true" aria-labelledby="cart-title">
        <button type="button" class="order-modal__close" data-cart-close aria-label="Close">&times;</button>
        <span class="label" style="color:var(--terracotta);">Pasta &amp; Market</span>
        <h3 id="cart-title" data-cart-title tabindex="-1">Your cart</h3>

        <div data-cart-step="cart">
          <p class="cart__empty" data-cart-empty>Your cart is empty. Choose a pasta and tap Add to cart.</p>
          <ul class="cart__lines" data-cart-lines></ul>
          <p class="cart__sum" data-cart-sum></p>
          <button type="button" class="btn btn--terra" style="width:100%;" data-cart-checkout>Checkout</button>
          <button type="button" class="cart__link" data-cart-close>Keep shopping</button>
        </div>

        <form data-cart-step="checkout" data-cart-form aria-label="Checkout" hidden>
          <fieldset class="fulfil"${both ? '' : ' hidden'}>
            <legend>Pickup or delivery?</legend>${config.pickup ? `
            <label><input type="radio" name="fulfillment" value="pickup" checked> Pickup at the market</label>` : ''}${config.delivery ? `
            <label><input type="radio" name="fulfillment" value="delivery"${config.pickup ? '' : ' checked'}> Delivery by Uber</label>` : ''}
          </fieldset>
          <div class="fulfil__delivery" data-cart-delivery hidden>
            <div class="field"><label for="ct-addr">Street address</label><input type="text" id="ct-addr" name="delivery_address" autocomplete="address-line1" maxlength="120" placeholder="10123 82 Avenue NW"></div>
            <div class="form-row">
              <div class="field"><label for="ct-unit">Unit or buzzer <span style="font-weight:400;opacity:0.7;">(optional)</span></label><input type="text" id="ct-unit" name="delivery_unit" autocomplete="address-line2" maxlength="40"></div>
              <div class="field"><label for="ct-postal">Postal code</label><input type="text" id="ct-postal" name="delivery_postal" autocomplete="postal-code" maxlength="7" placeholder="T6E 4E4"></div>
            </div>
            <p class="field__hint">Delivered by Uber courier in the Edmonton area. The fee for your address shows on the next step, before you pay.</p>
          </div>
          <fieldset class="fulfil"${config.subscribe ? '' : ' hidden'}>
            <legend>One time, or a subscription?</legend>
            <label><input type="radio" name="cadence" value="once" checked> One time</label>
            ${!config.subscribe ? '' : Object.keys(CADENCES).map((k) => '<label><input type="radio" name="cadence" value="' + k + '"> ' + CADENCES[k].label + '</label>').join('\n            ')}
          </fieldset>
          <p class="field__hint cart__sub-note" data-cart-guest-note>Checking out as a guest: no account needed for a one-time order.</p>
          <p class="field__hint cart__sub-note" data-cart-sub-note hidden>Your order repeats on the same weekday and time, starting on the day you choose. You can skip an order, pause or cancel from your account.</p>
          <div class="form-row">
            <div class="field"><label for="ct-day" data-cart-day-label>Day of pickup</label><select id="ct-day" name="day" required disabled><option value="">Loading the days…</option></select></div>
            <div class="field">
              <label for="ct-time" data-cart-time-label>Pickup time</label>
              <select id="ct-time" name="time" required disabled><option value="">Choose a day first…</option></select>
            </div>
          </div>
          <p class="field__hint" data-cart-when-note></p>
          <div class="field"><label for="ct-allergies">Food allergies, celiac disease or other dietary restrictions</label><input type="text" id="ct-allergies" name="allergies" maxlength="300" placeholder="Type None if there are none" required></div>
          <div class="field"><label for="ct-notes">Notes <span style="font-weight:400;opacity:0.7;">(optional)</span></label><textarea id="ct-notes" name="notes" placeholder="Anything we should know about your order."></textarea></div>
          <div class="form-row">
            <div class="field"><label for="ct-name">Name</label><input type="text" id="ct-name" name="name" autocomplete="name" required></div>
            <div class="field"><label for="ct-phone">Phone</label><input type="tel" id="ct-phone" name="phone" autocomplete="tel" required></div>
          </div>
          <div class="field"><label for="ct-email">Email</label><input type="email" id="ct-email" name="email" autocomplete="email" required></div>
          <button type="submit" class="btn btn--terra" style="width:100%;" data-cart-review>Review my order</button>
          <p class="cart__error" data-cart-error role="alert"></p>
          <button type="button" class="cart__link" data-cart-back>Back to the cart</button>
        </form>

        <div data-cart-step="review" hidden>
          ${live ? '' : '<p class="cart__notice"><strong>Preview only.</strong> No order was placed, nothing was emailed and no card was charged. The button below opens Square in test mode, which takes test cards only.</p>'}
          <ul class="cart__lines" data-review-lines></ul>
          <dl class="cart__totals" data-review-totals></dl>
          <p class="cart__when" data-review-when></p>
          <button type="button" class="btn btn--terra" style="width:100%;" data-cart-pay>Pay with Square</button>
          <p class="cart__error" data-cart-pay-error role="alert"></p>
          <button type="button" class="cart__link" data-cart-back>Back to the cart</button>
        </div>
      </div>
    </div>
${live ? '' : `    <div class="order-modal cart acct" data-account hidden>
      <div class="order-modal__backdrop" data-account-close></div>
      <div class="order-modal__panel" role="dialog" aria-modal="true" aria-labelledby="acct-title">
        <button type="button" class="order-modal__close" data-account-close aria-label="Close">&times;</button>
        <span class="label" style="color:var(--terracotta);">Pasta &amp; Market</span>
        <h3 id="acct-title" data-account-title tabindex="-1">Your account</h3>

        <div data-acct-step="signin">
          <p>Sign in or sign up with your email. We send you a link, so there is no password to remember.</p>
          <form data-acct-form novalidate>
            <div class="field"><label for="ac-email">Email</label><input type="email" id="ac-email" name="email" autocomplete="email" required></div>
            <button type="submit" class="btn btn--terra" style="width:100%;" data-acct-send>Email me a sign-in link</button>
            <p class="cart__error" data-acct-error role="alert"></p>
          </form>
        </div>

        <div data-acct-step="sent" hidden>
          <p class="cart__notice" data-acct-sent></p>
          <button type="button" class="cart__link" data-acct-again>Use a different email</button>
        </div>

        <div data-acct-step="finish" hidden>
          <p>You opened your sign-in link. Press the button to finish.</p>
          <button type="button" class="btn btn--terra" style="width:100%;" data-acct-finish>Finish signing in</button>
          <p class="cart__error" data-acct-finish-error role="alert"></p>
        </div>

        <div data-acct-step="home" hidden>
          <p class="cart__when" data-acct-who></p>
          <p class="cart__notice"><strong>Preview only.</strong> No card is saved, nothing is charged and no order is made.</p>
          <p data-acct-none>You have no subscription yet. Add pasta to your cart, then choose how often at checkout.</p>
          <div data-acct-sub hidden>
            <h4 class="acct__h">Your subscription</h4>
            <p class="cart__when" data-acct-summary></p>
            <ul class="cart__lines" data-acct-lines></ul>
            <h4 class="acct__h" data-acct-upcoming-h>Upcoming orders</h4>
            <ul class="acct__upcoming" data-acct-upcoming></ul>
            <p class="cart__error" data-acct-home-error role="alert"></p>
            <button type="button" class="btn btn--outline" data-acct-pause>Pause subscription</button>
            <button type="button" class="cart__link" data-acct-cancel>Cancel subscription</button>
          </div>
          <button type="button" class="cart__link" data-acct-signout>Sign out</button>
        </div>
      </div>
    </div>
`}    <p class="cart__added" data-cart-added role="status" hidden></p>
    <script id="cart-config" type="application/json">${JSON.stringify(config).replace(/</g, '\\u003c')}</script>`;
}

function must(html, needle, what) {
  if (html.indexOf(needle) < 0) throw new Error('cart preview: the page lost ' + what);
  return html;
}

const CART_BTN = '<button type="button" class="cart-btn" data-cart-open aria-label="Open your cart">' + CART_ICON +
  '<span class="cart-btn__count" data-cart-count hidden>0</span></button>\n      ';

/* The PUBLIC Pasta & Market page with the cart switched on (site manager →
   Delivery → "Use the cart with online payment"). Only pastas with a price go
   in the cart; the others keep their order form. No accounts, no subscription. */
function toLive(html, version) {
  must(html, '<button class="nav-toggle"', 'its menu button');
  const out = html
    .replace(/<button type="button" class="btn btn--terra btn--sm" data-order-open data-product="([^"]+)"( data-pay="[^"]*")?>Order for pickup<\/button>/g,
      (m, name) => (PRICE_LIST.options(name).length ? sizePicker(name) + '<button type="button" class="btn btn--terra btn--sm" data-cart-add data-product="' + name + '">Add to cart</button>' : m))
    .replace('<button class="nav-toggle"', () => CART_BTN + '<button class="nav-toggle"')
    .replace('</head>', () => '  <style>' + CSS + '</style>\n</head>')
    .replace(/(<script src="js\/main\.js\?v=[^"]*"><\/script>)/, '$1\n  <script src="js/cart.js?v=' + version + '"></script>');
  return must(out, 'data-cart-add', 'every Add to cart button');
}

/* Erika, 2026-12-08: both new pages sit in a Pasta & Market dropdown and as
   buttons near the top of the market page. On the previews only, for now. */
const PREVIEW_NAV = [['/preview/shop', 'Pasta & Market'], ['/preview/pasta-at-home', 'Pasta at Home'], ['/preview/lunch', 'Lunch Delivery']];
function previewNav(html) {
  const link = /<li><a href="pasta-shop\.html"( class="active" aria-current="page")?>Pasta &amp; Market<\/a><\/li>/;
  if (!link.test(html)) throw new Error('cart preview: the page lost its Pasta & Market link');
  return html.replace(link, () => '<li class="has-dropdown"><button class="dropdown-toggle active" aria-expanded="false" aria-haspopup="true">Pasta &amp; Market <span class="caret">▾</span></button><ul class="dropdown-menu">' +
    PREVIEW_NAV.map((p) => '<li><a href="' + p[0] + '">' + p[1].replace('&', '&amp;') + '</a></li>').join('') + '</ul></li>')
    .replace('<a class="btn btn--outline" href="#specialty">Pre-order for pickup</a></div>', '<a class="btn btn--outline" href="/preview/pasta-at-home">Pasta at Home</a><a class="btn btn--outline" href="/preview/lunch">Lunch Delivery</a></div>');
}

/* The preview page, ready to be served from /preview/shop. `html` is the
   Pasta & Market page rendered in preview mode (delivery card on, the cart
   dialog in place of the single-pasta order form). */
function toPreview(html, version) {
  must(html, '<meta name="robots" content="index, follow">', 'its robots tag');
  must(html, '<button class="nav-toggle"', 'its menu button');
  must(html, '</head>', 'its head');
  must(html, '<body>', 'its body tag');
  must(html, 'js/main.js?v=', 'its main script');

  let out = previewNav(html)
    .replace('<meta name="robots" content="index, follow">', '<meta name="robots" content="noindex, nofollow">')
    // Every pasta's button adds to the cart instead of opening the one-pasta form.
    .replace(/data-order-open data-product="([^"]+)"( data-pay="[^"]*")?>Order for pickup<\/button>/g,
      (m, name) => 'data-cart-add data-product="' + name + '">Add to cart</button>')
    .replace('<html lang="en">', '<html lang="en" data-preview>')
    .replace(/<button type="button" class="btn btn--terra btn--sm" data-cart-add data-product="([^"]+)"/g, (m, name) => sizePicker(name) + m)
    .replace('<button class="nav-toggle"',
      '<button type="button" class="cart-btn acct-btn" data-account-open aria-label="Your account">' + ACCOUNT_ICON +
      '<span class="acct-btn__dot" data-account-dot hidden></span></button>\n      ' +
      CART_BTN + '<button class="nav-toggle"')
    .replace('</head>', '  <style>' + CSS + '</style>\n</head>')
    .replace('<body>', '<body>\n  <div class="preview-bar" role="note">Preview: delivery, the cart and guest accounts, as guests will see them. Only you can open this page. Payments here are Square test payments, and no order is sent.</div>')
    .replace(/(<script src="js\/main\.js\?v=[^"]*"><\/script>)/, '$1\n  <script src="js/cart.js?v=' + version + '"></script>');

  if (out.indexOf('data-order-open') > -1) throw new Error('cart preview: a pasta still opens the one-pasta order form');
  if (out.indexOf('data-cart-add') < 0) throw new Error('cart preview: no pasta has an Add to cart button');

  // Served from /preview/shop, so a relative address would point under
  // /preview/. Root every relative href, src and url(); in-page #links stay.
  out = out
    .replace(/\b(href|src)="(?!https?:|\/|#|mailto:|tel:|data:)([^"]+)"/g, '$1="/$2"')
    .replace(/url\('(?!https?:|\/|data:)([^']+)'\)/g, "url('/$1')");
  return out;
}

module.exports = { cartHtml, toPreview, toLive, CSS };
