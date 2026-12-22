/* ============================================================
   da Cecot Food — static site generator
   Outputs plain static HTML (great for SEO) from shared templates.
   Run:  node .claude/build.js
   ============================================================ */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const BASE = 'https://www.dacecotfood.com';
// Cache-busting build version — appended to CSS/JS so browsers (esp. mobile
// Safari) always fetch the latest assets after each deploy instead of stale cache.
const VERSION = Date.now();

/* ---- editable content (CMS) ----
   Values Erika can change via /admin live here in content.json; this loader
   falls back to the current defaults per key, so an absent/empty store renders
   exactly like before. See lib/cms/schema.js for the editable fields. */
const content = require('../lib/cms/content');

/* ---- shared business data ---- */
const NAP = {
  name: content.get('businessName'),
  phone: content.get('phone'),
  phoneHref: content.phoneHref(),
  email: content.get('email'),
  street: content.get('streetDisplay'),
  city: content.get('city'),
  region: content.get('region'),
  country: 'CA',
  mapsQuery: 'Whyte Avenue and 104 Street, Edmonton, AB'
};
const MAPS_EMBED = 'https://www.google.com/maps?q=' + encodeURIComponent(NAP.mapsQuery) + '&output=embed';
const MAPS_LINK = 'https://www.google.com/maps?q=' + encodeURIComponent(NAP.mapsQuery);

/* ---- Table reservations: OpenTable (from 2026-11-03) ----
   New table bookings go to da Cecot's OpenTable page (`reservationUrl` in
   content.json, the link Erika sent). Every "Reserve a Table" button links
   there directly; reservations.html stays as a landing page with the same
   button, for search results and bookmarks.
   Bookings already taken on this site are untouched: the admin Reservations
   tab, api/send.js, the confirmation emails and cancel-reservation.html all
   keep working for them. Pasta classes still book on the Experiences pages.
   No URL means no way to book, so the build refuses to run without one. */
const RESERVATION_BOOKING_URL = content.url('reservationUrl');
if (!RESERVATION_BOOKING_URL) throw new Error('content.json reservationUrl is missing or not an http(s) URL — the Reserve buttons would go nowhere.');
const BOOK_ATTRS = `href="${RESERVATION_BOOKING_URL.replace(/&/g, '&amp;')}" target="_blank" rel="noopener"`;

const IMG = {
  hero:       content.get('heroImage') || 'images/food/homepage-hero.jpg',
  pasta:      'images/food/ravioli-butter-sage.jpg',
  food:       'images/food/cicchetti.jpg',
  greenpasta: 'images/raw-pasta/raw-pasta.jpg',
  family:     content.get('aboutImage') || 'images/general/cecot-family.jpg',
  about2:     'images/general/whatsapp-1.jpg',
  aboutHero:  'images/general/whatsapp-2.jpg',
  storefront: 'images/general/storefront-evening.jpg',
  product:    'images/food/fresh-ravioli.jpg',
  pastawine:  'images/general/erica/_MG_1100.jpg',
  wine:       'images/sauces/salsa-al-baffo.jpg',
  dining:     'images/general/photo-6.png',
  freshpasta: 'images/raw-pasta/caserecce.jpg',
  sauce:      'images/food/ragu.jpg',
  lasagna:    'images/food/bosco-romagno.jpg',
  partnerbg:  'images/general/photo-5.png',
  icon:       'images/logos/circle-logo.png',
  logo:       'images/logos/new-logo.png'
};
const OG_DEFAULT = IMG.pasta;

/* ---- navigation model ---- */
const EXPERIENCE_PAGES = [
  { slug: 'experiences',           label: 'Experiences Overview' },
  { slug: 'sunday-pasta-classes',  label: 'Pasta Classes' },
  { slug: 'private-events',        label: 'Private Events' },
  { slug: 'events',                label: 'Seasonal Events' },
];

// Top nav (Haruun, 2026-12-01): Visit Us sits under Experiences, Gift Cards
// under Reserve (now a dropdown), Our Story stays on its own. EXPERIENCE_PAGES
// stays the four experiences (build-experiences imports it); the dropdown adds
// Visit Us after them.
const EXPERIENCE_NAV = EXPERIENCE_PAGES.concat([{ slug: 'visit-us', label: 'Visit Us' }]);
const RESERVE_PAGES = [
  { slug: 'reservations', label: 'Reservations' },
  { slug: 'gift-cards',   label: 'Gift Cards' },
];

const MENU_PAGES = [
  { slug: 'menu',     label: 'Our Menu' },
  { slug: 'catering', label: 'Catering' },
];

/* ============================================================
   Template helpers
   ============================================================ */
function img(src, alt, cls, extra) {
  return `<img src="${src}" alt="${alt}"${cls ? ` class="${cls}"` : ''} loading="lazy" decoding="async"${extra || ''}>`;
}

function header(active) {
  const link = (slug, label, key) =>
    `<li><a href="${slug}.html"${active === key ? ' class="active" aria-current="page"' : ''}>${label}</a></li>`;
  const items = (list) => list.map(p =>
    `<li><a href="${p.slug}.html"${active === p.slug ? ' class="active" aria-current="page"' : ''}>${p.label}</a></li>`
  ).join('\n          ');
  const dropdown = (label, list, end) => `<li class="has-dropdown${end ? ' has-dropdown--end' : ''}">
          <button class="dropdown-toggle${list.some(p => p.slug === active) ? ' active' : ''}" aria-expanded="false" aria-haspopup="true">${label} <span class="caret">▾</span></button>
          <ul class="dropdown-menu">
          ${items(list)}
          </ul>
        </li>`;
  const announceUrl = content.url('announcementUrl');
  // A link to our own site stays in the tab; anything else opens a new one.
  const OWN_SITE = /^https?:\/\/(www\.)?dacecotfood\.com(\/|$)/i;
  const announceOwn = OWN_SITE.test(announceUrl);
  const announceHref = announceOwn ? announceUrl.replace(/^https?:\/\/(www\.)?dacecotfood\.com\/?/i, '') || 'index.html' : announceUrl;
  const announceInner = announceUrl
    ? `<a href="${announceHref}"${announceOwn ? '' : ' target="_blank" rel="noopener"'} style="color:#f9f7ef;text-decoration:underline;text-underline-offset:3px;">${content.text('announcementText')}</a>`
    : content.text('announcementText');
  // On a day the doors are shut, the standing announcement (usually "order
  // delivery tonight") is wrong, so the closure notice takes its place.
  const closedToday = CLOSED_DATES.indexOf(BUILD_TODAY) > -1;
  // An end date ("show it through December") takes the banner down by itself:
  // left out of any build after that day, and hidden by js/main.js in a page
  // built before it, from Edmonton's today, the morning after.
  const announceUntil = String(content.get('announcementUntil') || '').trim();
  const announceExpired = !!announceUntil && BUILD_TODAY > announceUntil;
  const announce = (content.bool('announcementEnabled') && String(content.get('announcementText') || '').trim() && !announceExpired)
    ? `  <div class="site-banner" id="site-announcement" role="region" aria-label="Announcement"${announceUntil ? ` data-until="${announceUntil}"` : ''}${closedToday ? ' hidden' : ''} style="background:#4a1e18;color:#f9f7ef;text-align:center;padding:9px 16px;font-size:0.9rem;line-height:1.4;font-weight:500;">${announceInner}</div>\n`
    : '';
  return `${closureBanner(closedToday)}${announce}  <header class="header">
    <nav class="nav" aria-label="Primary">
      <a href="index.html" class="logo" aria-label="da Cecot Food — home">da Cecot</a>
      <button class="nav-toggle" aria-label="Open menu" aria-expanded="false" aria-controls="primary-nav"><span></span><span></span><span></span></button>
      <div class="nav-backdrop" hidden></div>
      <ul class="nav-links" id="primary-nav">
        <li class="nav-drawer-head"><span class="nav-drawer-title">da Cecot</span><button class="nav-close" aria-label="Close menu">&times;</button></li>
        ${link('index', 'Home', 'home')}
        ${dropdown('Menu', MENU_PAGES)}
        ${dropdown('Experiences', EXPERIENCE_NAV)}
        ${link('pasta-shop', 'Pasta &amp; Market', 'pasta-shop')}
        ${link('our-story', 'Our Story', 'our-story')}
        ${dropdown('Reserve', RESERVE_PAGES, true)}
        <li class="nav-drawer-foot">
          <a class="nav-drawer-phone" href="tel:${NAP.phoneHref}">${NAP.phone}</a>
          <a class="btn btn--green nav-drawer-cta" ${BOOK_ATTRS}>Book a Reservation</a>
        </li>
      </ul>
    </nav>
  </header>`;
}

function breadcrumb(trail) {
  // trail: array of {slug,label}; last item is current (no link)
  const parts = trail.map((t, i) => {
    if (i === trail.length - 1) return `<span aria-current="page">${t.label}</span>`;
    return `<a href="${t.slug}.html">${t.label}</a>`;
  }).join(' &nbsp;&rsaquo;&nbsp; ');
  return `  <nav class="breadcrumb" aria-label="Breadcrumb">${parts}</nav>`;
}

function breadcrumbSchema(trail) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((t, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: t.label,
      item: `${BASE}/${t.slug === 'index' ? '' : t.slug + '.html'}`
    }))
  };
}

function footer() {
  const ig = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.2c3.2 0 3.6 0 4.9.1 1.2.1 1.8.3 2.2.4.6.2 1 .5 1.4.9.4.4.7.8.9 1.4.2.4.3 1 .4 2.2.1 1.3.1 1.7.1 4.9s0 3.6-.1 4.9c-.1 1.2-.3 1.8-.4 2.2-.2.6-.5 1-.9 1.4-.4.4-.8.7-1.4.9-.4.2-1 .3-2.2.4-1.3.1-1.7.1-4.9.1s-3.6 0-4.9-.1c-1.2-.1-1.8-.3-2.2-.4-.6-.2-1-.5-1.4-.9-.4-.4-.7-.8-.9-1.4-.2-.4-.3-1-.4-2.2C2.2 15.6 2.2 15.2 2.2 12s0-3.6.1-4.9c.1-1.2.3-1.8.4-2.2.2-.6.5-1 .9-1.4.4-.4.8-.7 1.4-.9.4-.2 1-.3 2.2-.4C8.4 2.2 8.8 2.2 12 2.2zm0 1.8c-3.1 0-3.5 0-4.7.1-1.1.1-1.7.2-2.1.4-.5.2-.9.4-1.3.8-.4.4-.6.8-.8 1.3-.2.4-.3 1-.4 2.1C2.6 9.9 2.6 10.3 2.6 12s0 2.1.1 3.3c.1 1.1.2 1.7.4 2.1.2.5.4.9.8 1.3.4.4.8.6 1.3.8.4.2 1 .3 2.1.4 1.2.1 1.6.1 4.7.1s3.5 0 4.7-.1c1.1-.1 1.7-.2 2.1-.4.5-.2.9-.4 1.3-.8.4-.4.6-.8.8-1.3.2-.4.3-1 .4-2.1.1-1.2.1-1.6.1-3.3s0-2.1-.1-3.3c-.1-1.1-.2-1.7-.4-2.1-.2-.5-.4-.9-.8-1.3-.4-.4-.8-.6-1.3-.8-.4-.2-1-.3-2.1-.4-1.2-.1-1.6-.1-4.7-.1zm0 3.1a4.9 4.9 0 1 1 0 9.8 4.9 4.9 0 0 1 0-9.8zm0 8.1a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zm6.2-8.3a1.15 1.15 0 1 1-2.3 0 1.15 1.15 0 0 1 2.3 0z"/></svg>`;
  const fb = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 8.5h2.5V5.2C16 5.1 14.9 5 13.7 5 11.1 5 9.3 6.6 9.3 9.5v2.3H6.5V15h2.8v8h3.4v-8h2.7l.4-3.2h-3.1V9.8c0-.9.3-1.3 1.3-1.3z"/></svg>`;
  return `  <footer class="footer">
    <div class="footer__top">
      <div class="footer__brand">
        <div class="footer__logo">da Cecot</div>
        <div class="footer__social">
          <a href="https://www.instagram.com/cecotkitchen/" target="_blank" rel="noopener" aria-label="da Cecot on Instagram">${ig}</a>
          <a href="https://www.facebook.com/" target="_blank" rel="noopener" aria-label="da Cecot on Facebook">${fb}</a>
        </div>
      </div>
      <nav class="footer__links" aria-label="Footer navigation">
        <a href="index.html">Home</a>
        <a href="menu.html">Menu</a>
        <a href="experiences.html">Experiences</a>
        <a href="pasta-shop.html">Pasta &amp; Market</a>
        <a href="our-story.html">Our Story</a>
        <a href="gift-cards.html">Gift Cards</a>
        <a href="visit-us.html">Visit Us</a>
        <a href="partnerships.html">Catering &amp; Wholesale</a>
        <a ${BOOK_ATTRS}>Reserve a Table</a>
      </nav>
      <p class="footer__contact">
        <a href="tel:${NAP.phoneHref}">${NAP.phone}</a>
        <a href="mailto:${NAP.email}">${NAP.email}</a>
      </p>
    </div>
    <div class="footer__bottom">
      <div class="footer__bottom-inner">
        <p>© 2026 da Cecot Food Inc. · Made by hand on Whyte Avenue, Edmonton.</p>
        <p class="footer__credit"><span style="white-space:nowrap;">Made By <a href="https://www.altamatic.ca" target="_blank" rel="noopener">AltaMatic</a></span></p>
      </div>
    </div>
  </footer>

  <button class="back-to-top" aria-label="Back to top">↑</button>
  <script src="js/main.js?v=${VERSION}"></script>`;
}

/* Erika's Pasta & Market page. Two slots are filled here, never typed into
   the HTML:
   - {{MARKET_HOURS}}: the market hours day by day in two columns (Haruun,
     2026-12-01: one line was confusing). Open days first in week order, closed
     days last, four on the left — today: Mon, Tue, Thu, Fri | Sat, Sun, Wed —
     with the market note under the right column.
   - {{HOLIDAY_MENUS}}: the Christmas and New Year's menus drawn as text in
     Erika's design, from .claude/holiday-menu-data.js. */
const HOLIDAY = require('./holiday-menu-data');
function marketHoursHtml() {
  const rows = hours.displayRows(content, 'market');
  const sorted = rows.filter((r) => r[1] !== 'Closed').concat(rows.filter((r) => r[1] === 'Closed'));
  const table = (rs, cap) => '<table><caption class="sr-only">' + cap + '</caption>' + rs.map((r) => `<tr><th scope="row">${r[0]}</th><td>${r[1]}</td></tr>`).join('') + '</table>';
  const left = sorted.slice(0, 4), right = sorted.slice(4);
  return `<div class="market-hours__cols">${table(left, 'Pasta &amp; Market hours')}<div>${table(right, 'Pasta &amp; Market hours, continued')}${MARKET_NOTE ? `<p class="market-hours__note">${MARKET_NOTE}</p>` : ''}</div></div>`;
}
function holidaySheetHtml(m, page, i) {
  const e = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const of = m.pages.length > 1 ? `, page ${i + 1} of ${m.pages.length}` : '';
  return `<article class="hsheet hsheet--${m.id}" aria-label="${e(m.title)} menu${of}">
        <p class="hsheet__brand"><span>Pastificio</span><span>da Cecot</span><span>Edmonton</span></p>
        <h3 class="hsheet__title">${e(m.title)}<span class="hsheet__script">${e(page.script)}</span></h3>
        <p class="hsheet__kind">Take-home pre-order menu</p>
        <p class="hsheet__how">Finish at home following the preparation directions.</p>
        ${page.sections.map((s) => `<h4>${e(s.name)}</h4>
        <ul>${s.items.map((it) => `<li class="hsheet__item"><span class="hsheet__name">${e(it.name)}</span><span class="hsheet__price">${e(HOLIDAY.priceLabel(it))}</span>${it.desc ? `<span class="hsheet__desc">${e(it.desc)}</span>` : ''}</li>`).join('')}</ul>`).join('\n        ')}${page.groupNote ? `
        <div class="hsheet__group"><p class="hsheet__group-q">Ordering for a larger group?</p><p>Email <a href="mailto:info@dacecotfood.com">info@dacecotfood.com</a> or call <a href="tel:+18258884218">(825) 888-4218</a></p><p class="hsheet__small">Ask about larger lasagna pans and larger portions of our secondi.</p></div>` : ''}
        <footer class="hsheet__foot"><p>${m.footer.map(e).join(' &nbsp;•&nbsp; ')}</p><p><a href="mailto:info@dacecotfood.com">info@dacecotfood.com</a></p></footer>
      </article>`;
}
function holidayMenusHtml() {
  const tabs = HOLIDAY.menus.map((m, i) => `<button type="button" role="tab" id="ht-${m.id}" aria-controls="hm-${m.id}" aria-selected="${i === 0}"${i ? ' tabindex="-1"' : ''}>${m.title} menu<small>${m.footer[m.footer.length - 1].replace(/^Pickup /, 'pickup ')}</small></button>`).join('');
  return `    <div class="holiday-tabs" role="tablist" aria-label="Holiday menus" hidden>${tabs}</div>
${HOLIDAY.menus.map((m) => `    <div class="holiday-panel" id="hm-${m.id}" role="tabpanel" aria-labelledby="ht-${m.id}">
      <div class="hsheets hsheets--${m.pages.length}">
      ${m.pages.map((p, i) => holidaySheetHtml(m, p, i)).join('\n      ')}
      </div>
    </div>`).join('\n')}`;
}
/* Holiday meals, on the Menu page since 2026-12-21. */
function holidaySectionHtml() {
  const html = fs.readFileSync(path.join(ROOT, '.claude', 'holiday-section.html'), 'utf8');
  // Exactly one: a second mention (say, in the file's own comment) would take the
  // menus and leave the real slot printed on the page.
  if (html.split('{{HOLIDAY_MENUS}}').length !== 2) throw new Error('.claude/holiday-section.html must hold its {{HOLIDAY_MENUS}} slot exactly once');
  return html.replace('{{HOLIDAY_MENUS}}', () => holidayMenusHtml());
}
/* The request form offers exactly the pastas in the specialty list above it. */
function specialtyOptionsHtml(html) {
  const list = html.slice(html.indexOf('<div class="special-list'));
  const names = [...list.slice(0, list.indexOf('</div>')).matchAll(/<li><strong>([^<]+)<\/strong>/g)].map((m) => m[1]);
  if (!names.length) throw new Error('the specialty pasta list is empty');
  return names.concat('Something else').map((n) => '<option>' + n + '</option>').join('');
}
function marketContent(o) {
  const deliveryOn = DELIVERY_ON || !!(o && o.preview);
  const html = fs.readFileSync(path.join(ROOT, '.claude', 'market-content.html'), 'utf8');
  ['{{MARKET_HOURS}}', '{{SPECIALTY_OPTIONS}}'].forEach((slot) => {
    if (html.indexOf(slot) < 0) throw new Error('.claude/market-content.html lost its ' + slot + ' slot');
  });
  Object.keys(PRICE_LIST.PRICES).forEach((name) => {
    if (html.indexOf('data-order-open data-product="' + name + '">') < 0) throw new Error('price-list.js prices "' + name + '", but no pasta has that Order button');
  });
  Object.keys(MARKET_PAY).forEach((name) => {
    const btn = 'data-order-open data-product="' + name + '">';
    if (html.indexOf(btn) < 0) throw new Error('MARKET_PAY names "' + name + '", but no pasta has that Order button');
    if (!/^https:\/\/(square\.link|checkout\.square\.site)\//.test(MARKET_PAY[name])) throw new Error('MARKET_PAY "' + name + '" is not a Square link');
  });
  const card = /<article class="m-card reveal" id="delivery">[\s\S]*?<\/article>/;
  if (!card.test(html)) throw new Error('.claude/market-content.html lost its Delivery card');
  return (deliveryOn ? html.replace(card, () => (CART_LIVE || (o && o.preview) ? DELIVERY_CARD_CART : DELIVERY_CARD_ON)) : html).split('{{MARKET_HOURS}}').join(marketHoursHtml())
    .replace('{{SPECIALTY_OPTIONS}}', () => specialtyOptionsHtml(html))
    .replace(/data-order-open data-product="([^"]+)">/g, (m, name) => MARKET_PAY[name] ? 'data-order-open data-product="' + name + '" data-pay="' + MARKET_PAY[name] + '">' : m)
    .replace(/<button type="button" class="btn btn--terra btn--sm" data-order-open data-product="([^"]+)"/g, (m, name) => tilePricesHtml(name) + m);
}

/* Each priced pasta's sizes and prices on its tile, from
   lib/delivery/price-list.js (Erika, 2026-12-07; Haruun: on the public page
   and in the preview cart). Never typed into the HTML. A pasta with no price
   yet shows none. The intro offer line sits under the short shapes. */
function tilePricesHtml(name) {
  const opts = PRICE_LIST.options(name);
  if (!opts.length) return '';
  const rows = opts.filter((o) => !o.trial).map((o) => '<li><span>' + o.size + '</span><strong>' + PRICE_LIST.money(o.cents) + '</strong></li>').join('');
  const offer = opts.some((o) => o.trial) ? '<p class="tile-offer"><strong>Intro offer:</strong> ' + PRICE_LIST.TRIAL_NOTE + '</p>' : '';
  return '<ul class="tile-prices" aria-label="' + name + ' sizes and prices">' + rows + '</ul>' + offer;
}

/* Buying market pasta online again (Haruun, 2026-12-01: "make it so they can
   purchase pasta once again from the Pasta & Market"). Every plain fresh-pasta
   shape has "Order for pickup", which opens this one form; the order is
   emailed to inquiries@ (js/main.js, api/send.js).
   Payment is PER PASTA: some shapes cost more than others, so the old
   per-size links (450 g / 1 kg) are gone (Haruun, 2026-12-01). Erika is
   sending a Square link per pasta. Put each one in MARKET_PAY under the
   shape's name exactly as the tile shows it; that shape's form then opens its
   checkout after the order is sent. A shape with no link sends the order
   without payment and Erika confirms the total.
   Sizes and prices (Erika, 2026-12-07): lib/delivery/price-list.js. The tile
   lists them, the form asks for a size and shows its price, and the server
   (api/send.js) works the order total out from the list, never from what the
   browser sent. */
const MARKET_PAY = {
  // 'Tagliatelle': 'https://square.link/u/…',
};
const PASTA_PICKUP_DAYS = [4, 5, 6, 0]; // Thu, Fri, Sat, Sun
/* Delivery by Uber Direct (lib/delivery/delivery.js; Haruun, 2026-12-06).
   ONE switch: `deliveryEnabled` in the site manager. Off (the default), the
   market card reads "Coming soon" and the order form is pickup only, exactly
   as before. On, the card says how it works and the form offers Pickup or
   Delivery. The server holds the same switch, so a page built before it was
   turned off cannot place a delivery order. */
const DELIVERY_ON = content.bool('deliveryEnabled');
const DELIVERY_CARD_CART = '<article class="m-card reveal" id="delivery"><h2>Delivery</h2><p>Fresh pasta, delivered by Uber courier on Wednesdays. Order by Sunday and choose Delivery at checkout: the fee for your address shows before you pay.</p></article>';
const DELIVERY_CARD_ON = '<article class="m-card reveal" id="delivery"><h2>Delivery</h2><p>Fresh pasta, delivered by Uber courier Thursday to Sunday. Choose Delivery when you order: the fee for your address shows before you pay.</p></article>';
const DELIVERY_FORM = DELIVERY_ON ? `
          <fieldset class="fulfil" data-fulfil>
            <legend>Pickup or delivery?</legend>
            <label><input type="radio" name="fulfillment" value="pickup" checked> Pickup at the market</label>
            <label><input type="radio" name="fulfillment" value="delivery"> Delivery by Uber</label>
          </fieldset>
          <div class="fulfil__delivery" data-delivery-fields hidden>
            <div class="field"><label for="om-addr">Street address</label><input type="text" id="om-addr" name="delivery_address" autocomplete="address-line1" maxlength="120" placeholder="10123 82 Avenue NW"></div>
            <div class="form-row">
              <div class="field"><label for="om-unit">Unit or buzzer <span style="font-weight:400;opacity:0.7;">(optional)</span></label><input type="text" id="om-unit" name="delivery_unit" autocomplete="address-line2" maxlength="40"></div>
              <div class="field"><label for="om-postal">Postal code</label><input type="text" id="om-postal" name="delivery_postal" autocomplete="postal-code" maxlength="7" placeholder="T6E 4E4"></div>
            </div>
            <button type="button" class="btn btn--outline" data-delivery-check>Check the delivery fee</button>
            <p class="field__hint" data-delivery-quote aria-live="polite">Delivered by Uber courier in the Edmonton area. The fee depends on your address.</p>
          </div>` : '';
/* What the preview cart reads (js/cart.js): the same pickup hours and
   closures as the order form, and each pasta's sizes with their prices in
   cents (lib/delivery/price-list.js). No price is printed for a pasta that
   has none. */
const CART_PREVIEW = require('./cart-preview');
const PRICE_LIST = require('../lib/delivery/price-list');
const MARKET_CATALOG = require('../lib/market/catalog');
const PREVIEW_PAGES = require('./preview-pages');
const CART_LIVE = content.bool('cartEnabled');
function cartConfig(shopId, mode) {
  const shop = require('../lib/market/shops').get(shopId);
  const preview = mode === 'preview';
  return { shop: shopId, mode, pickup: shop.pickup, delivery: shop.delivery && (preview || DELIVERY_ON), subscribe: preview && shopId !== 'lunch',
    prices: shop.prices.table(), trialLimit: PRICE_LIST.TRIAL_LIMIT, maxQty: 20 };
}
function orderFormHtml() {
  // Fresh pasta is sold Thursday to Sunday (the page says so; Mon and Tue are
  // coffee and lunch only, marketNote), so only those days offer pickup times,
  // inside the market hours.
  const pastaHours = {};
  Object.keys(PICKUP_HOURS).forEach((d) => { pastaHours[d] = PASTA_PICKUP_DAYS.includes(Number(d)) ? PICKUP_HOURS[d] : []; });
  const pick = JSON.stringify({ hours: pastaHours, firstSundayClosed: FIRST_SUNDAY_CLOSED, closed: CLOSED_DATES });
  return `
    <div class="order-modal" data-order-modal hidden>
      <div class="order-modal__backdrop" data-order-close></div>
      <div class="order-modal__panel" role="dialog" aria-modal="true" aria-labelledby="order-modal-title">
        <button type="button" class="order-modal__close" data-order-close aria-label="Close">&times;</button>
        <span class="label" style="color:var(--terracotta);" data-order-kicker>Order for pickup</span>
        <h3 id="order-modal-title" data-order-title>Your order</h3>
        <p class="order-modal__price" data-order-price></p>
        <form data-formsubmit aria-label="Pasta order">
          <input type="text" name="_honey" style="display:none" tabindex="-1" autocomplete="off">
          <input type="hidden" name="item" data-order-product>${DELIVERY_FORM}
          <div class="field" data-order-size-field hidden>
            <label for="om-size">Size</label>
            <select id="om-size" name="size" data-order-size></select>
            <p class="field__hint" data-order-offer hidden>Intro offer: ${PRICE_LIST.TRIAL_NOTE}</p>
          </div>
          <script id="pasta-prices" type="application/json">${JSON.stringify(MARKET_CATALOG.formTable())}</script>
          <div class="form-row">
            <div class="field"><label for="om-qty">Quantity</label><input type="number" id="om-qty" name="quantity" min="1" value="1" required></div>
            <div class="field"><label for="om-pickup" data-day-label>Day of pickup</label><input type="date" id="om-pickup" name="pickup_day" required></div>
          </div>
          <div class="field">
            <label for="om-time" data-time-label>Pickup time</label>
            <select id="om-time" name="pickup_time" required disabled><option value="">Choose a pickup day first…</option></select>
            <p class="field__hint" data-pickup-note>Pickup times follow the market hours.</p>
          </div>
          <script id="pickup-hours" type="application/json">${pick}</script>
          <div class="field"><label for="om-allergies">Any allergies?</label><input type="text" id="om-allergies" name="allergies" placeholder="Nuts, dairy, none…"></div>
          <div class="field"><label for="om-notes">Notes <span style="font-weight:400;opacity:0.7;">(optional)</span></label><textarea id="om-notes" name="notes" placeholder="Anything we should know about your order."></textarea></div>
          <div class="form-row">
            <div class="field"><label for="om-name">Name</label><input type="text" id="om-name" name="name" autocomplete="name" required></div>
            <div class="field"><label for="om-phone">Phone</label><input type="tel" id="om-phone" name="phone" autocomplete="tel" required></div>
          </div>
          <div class="field"><label for="om-email">Email</label><input type="email" id="om-email" name="email" autocomplete="email" required></div>
          <button type="submit" class="btn btn--terra" style="width:100%;" data-order-submit>Send My Order</button>
          <p class="cal__pay-note" data-order-note style="display:none;">After you send this, our secure Square checkout opens so you can pay.</p>
          <div class="form-success" style="background:rgba(48,99,30,0.12); color:var(--brown); border-color:var(--deep-green);" data-order-success>Grazie! We've got your order. We'll confirm your pickup by phone or email shortly.</div>
          <div class="form-error" style="color:var(--brown);">Something went wrong — please call us at (825) 888-4218 or email inquiries@dacecotfood.com.</div>
        </form>
      </div>
    </div>`;
}

/* ---- opening hours — single source of truth (CMS-editable) ---- */
const hours = require('../lib/cms/hours');
const HOURS_SPEC = hours.jsonLdSpec(content);
// The Pasta & Market counter keeps its own hours (lib/cms/hours.js, set 'market').
const MARKET_SPEC = hours.jsonLdSpec(content, 'market');
const MARKET_SUMMARY = hours.summary(content, 'market');
const MARKET_NOTE = esc0(content.get('marketNote') || '');
function esc0(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
if (!MARKET_SUMMARY) throw new Error('Pasta & Market hours are closed every day — the market page would show no hours');
const FIRST_SUNDAY_CLOSED = content.bool('firstSundayClosed');

// Visible Hours table (homepage + Visit Us) rendered from the same data.
// Two tables (Erika, 2026-12-01): the restaurant and the Pasta & Market keep
// different days and hours, so one table would be wrong for one of them.
function hoursTable() {
  // Restaurant: a run of closed days is one row ("Mon – Wed  Closed", Haruun
  // 2026-12-01). Market: any run of days with the same hours is one row
  // ("Mon – Tue  10 AM – 3 PM", Haruun 2026-12-01: "the same way on the
  // market as well"). The Pasta & Market page's own table stays day by day.
  const rows = (set) => hours.groupedRows(content, set, { sameHours: set === 'market' })
    .map(r => `                <tr><th>${r[0]}</th><td>${r[1]}</td></tr>`).join('\n');
  return `<h4 class="visit__hours-sub" id="hours-restaurant">Restaurant</h4>
              <table>
${rows('restaurant')}
                <tr><th>Sunday Pasta Classes</th><td>5 – 9 PM</td></tr>
              </table>
              <h4 class="visit__hours-sub" id="hours-market">Pasta &amp; Market</h4>
              <table>
${rows('market')}
              </table>${MARKET_NOTE ? `
              <p class="visit__hours-note">${MARKET_NOTE}</p>` : ''}${FIRST_SUNDAY_CLOSED ? `
              <p style="margin-top:14px; opacity:0.78; font-size:0.92em;"><em>First Sunday of every month: closed.</em></p>` : ''}`;
}

/* ---- Pickup hours by weekday (0=Sun … 6=Sat), minutes-from-midnight ranges.
   Derived from the CMS hours — edit them in /admin, not here. Consumed
   client-side by the Pasta Shop order modal and the reservation time picker. */
const PICKUP_HOURS = hours.windows(content, 'market'); // collected at the market counter
/* Dates the restaurant is shut outright (lib/cms/hours.js). Embedded in the
   reservation and pickup pickers below so both refuse the day; api/send.js
   re-checks on submit, because a page left open overnight still carries
   yesterday's list. */
const CLOSED_DATES = hours.closedDates(content);
// Why each of those days is shut, where the line said so ("… | deep cleaning").
const CLOSURE_REASONS = hours.closureReasons(content);
/* Days the restaurant is open but takes no online table bookings (a buyout, a
   private event). Reservation picker ONLY — pickups run as normal and no banner
   goes up. api/send.js re-checks on submit. */
const NO_RES_DATES = hours.noReservationDates(content);
const NO_RES_REASONS = hours.noReservationReasons(content);

/* "Today", on the restaurant's clock, at the moment this build ran. Edmonton
   and not the build machine: a build that happens to run from a UTC box after
   6 PM must not close the doors a day early. */
const BUILD_TODAY = (() => {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Edmonton', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date());
  } catch (e) { return ''; }
})();

/* ---- "Closed today" notice -----------------------------------------------
   A closure already stops reservations and pickups, but only inside the two
   pickers: a guest reading the menu or the Visit Us hours sees an open
   restaurant and drives over. This is the one line on every page that says
   the doors are shut today.

   It is baked in when the build itself runs on a closed day, so it holds with
   JS off. main.js then re-checks the SAME list against Edmonton's today on
   load, which is what takes it down the next morning without a rebuild —
   nobody has to remember to remove it, and a stale "we're closed" on an open
   day costs more than the banner ever earns. */
function closureText(iso) {
  // "for deep cleaning" when the closure line gave a reason, nothing when it
  // did not — a guest reading a reason is far more forgiving than one reading
  // a locked door, and a wrong reason is worse than none.
  const why = content.esc(CLOSURE_REASONS[iso] || '');
  return 'We’re closed today (' + hours.closureLabel(iso) + ')' + (why ? ' for ' + why : '') +
    '. Online reservations and pasta-shop pickups are paused for the day — back at our regular hours.';
}

function closureBanner(closedToday) {
  const text = closedToday ? closureText(BUILD_TODAY) : '';
  return `  <div class="site-banner site-banner--closed" id="site-closure" role="region" aria-label="Closure notice"${closedToday ? '' : ' hidden'} style="background:#ad5217;color:#f9f7ef;text-align:center;padding:10px 16px;font-size:0.92rem;line-height:1.45;font-weight:600;"><span class="site-closure-text">${text}</span></div>
  <script id="site-closures" type="application/json">${JSON.stringify({ closed: CLOSED_DATES, reasons: CLOSURE_REASONS }).replace(/</g, '\\u003c')}</script>
`;
}

const POSTAL_ADDRESS = {
  '@type': 'PostalAddress',
  streetAddress: '82 Avenue (Whyte Avenue) & 104 Street',
  addressLocality: NAP.city,
  addressRegion: NAP.region,
  addressCountry: NAP.country
};

function restaurantSchema(extra) {
  return Object.assign({
    '@context': 'https://schema.org',
    '@type': 'Restaurant',
    '@id': BASE + '/#restaurant',
    name: NAP.name,
    description: 'Family-run Italian pasta bar and street food kitchen serving authentic comfort food in Edmonton, Alberta.',
    url: BASE,
    telephone: NAP.phone,
    email: NAP.email,
    image: `${BASE}/${IMG.pasta}`,
    servesCuisine: ['Italian', 'Mediterranean'],
    priceRange: '$$',
    address: POSTAL_ADDRESS,
    areaServed: ['Millwoods', 'Terwillegar', 'Chappelle', 'Heritage Valley', 'Edmonton'],
    openingHoursSpecification: HOURS_SPEC,
    // The market counter, with its own hours, so Google does not read the
    // restaurant's Monday/Tuesday closure as the market's.
    department: {
      '@type': 'Store',
      '@id': BASE + '/pasta-shop.html#market',
      name: 'da Cecot Pasta & Market',
      url: BASE + '/pasta-shop.html',
      telephone: NAP.phone,
      address: POSTAL_ADDRESS,
      openingHoursSpecification: MARKET_SPEC
    },
    acceptsReservations: 'True',
    award: 'Winner — Canadian Choice Award 2026, Italian Restaurants',
    menu: BASE + '/menu.html',
    sameAs: ['https://www.instagram.com/cecotkitchen/']
  }, extra || {});
}

function faqSchema(faqs) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map(f => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a }
    }))
  };
}

/* ---- FAQ rendering (visual, matches FAQPage schema) ---- */
function faqBlock(faqs) {
  const items = faqs.map(f => `        <div class="faq-item">
          <h3><button class="faq-q" aria-expanded="false">${f.q}</button></h3>
          <div class="faq-a"><div class="inner"><p>${f.html || f.a}</p></div></div>
        </div>`).join('\n');
  return `      <div class="faq reveal">
${items}
      </div>`;
}

/* ============================================================
   Page assembler
   ============================================================ */
function page(opts) {
  // opts: {slug,title,description,h1(unused),ogImage,active,schema:[],body}
  const url = `${BASE}/${opts.slug === 'index' ? '' : opts.slug + '.html'}`;
  const canonical = opts.slug === 'index' ? BASE + '/' : url;
  const ogRaw = opts.ogImage || OG_DEFAULT;
  const og = ogRaw.startsWith('http') ? ogRaw : `${BASE}/${ogRaw}`;
  const schemaBlocks = (opts.schema || []).map(s =>
    `  <script type="application/ld+json">${JSON.stringify(s)}</script>`
  ).join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${opts.title}</title>
  <meta name="description" content="${opts.description}">
  <link rel="canonical" href="${canonical}">
  <meta name="robots" content="index, follow">
  <meta name="theme-color" content="#4a1e18">
  <meta name="author" content="da Cecot Food Inc">

  <!-- Open Graph -->
  <meta property="og:type" content="${opts.slug === 'index' ? 'restaurant.restaurant' : 'website'}">
  <meta property="og:site_name" content="da Cecot Food Inc">
  <meta property="og:title" content="${opts.title}">
  <meta property="og:description" content="${opts.description}">
  <meta property="og:url" content="${canonical}">
  <meta property="og:image" content="${og}">
  <meta property="og:locale" content="en_CA">

  <!-- Twitter -->
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${opts.title}">
  <meta name="twitter:description" content="${opts.description}">
  <meta name="twitter:image" content="${og}">

  <link rel="icon" href="favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="favicon.svg">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="css/styles.min.css?v=${VERSION}">
${opts.head || ''}  <!-- Vercel Web Analytics (cookieless). va() queues events until the script loads. -->
  <script>window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };</script>
  <script defer src="/_vercel/insights/script.js"></script>
${schemaBlocks}
</head>
<body>

${header(opts.active)}

  <main id="main">
${opts.body}
  </main>

${footer()}
</body>
</html>
`;
}

/* ============================================================
   CTA helper
   ============================================================ */
function cta(href, text, variant) {
  return `<div class="btn-wrap"><a href="${href}" class="btn btn--${variant || 'green'}">${text}</a></div>`;
}

/* ============================================================
   PAGE CONTENT
   ============================================================ */
const pages = [];

/* ---------- HOME ---------- */
pages.push(page({
  slug: 'index',
  active: 'home',
  title: 'da Cecot Food | Italian Comfort Food in Edmonton',
  description: 'Family-run Italian pasta bar & street food in Edmonton. Fresh handmade pasta, slow-cooked sauces, dine in or take out. Explore the menu & book a table.',
  ogImage: IMG.hero,
  schema: [restaurantSchema({ aggregateRating: { '@type': 'AggregateRating', ratingValue: '4.8', reviewCount: '127' } })],
  body: `    <section class="hero hero--home hero--parallax" style="background-image:url('${IMG.hero}');">
      <div class="hero__inner reveal">
        <span class="label">da Cecot · On Whyte Avenue, Edmonton</span>
        <h1 class="hero__brand">${content.text('heroHeading')}</h1>
        <p class="hero__tag">${content.text('heroTag')}</p>
        <div class="btn-group">
          <a ${BOOK_ATTRS} class="btn btn--green">Reserve a Table</a>
          <a href="experiences.html" class="btn btn--brown">Explore Experiences</a>
          <a href="pasta-shop.html" class="btn btn--terra">Order Fresh Pasta</a>
        </div>
      </div>
      <a class="hero__scroll" href="#kitchen" aria-label="Scroll to content"><span></span></a>
    </section>

    <section id="kitchen" class="section section--cream" aria-labelledby="kitchen-h">
      <div class="container">
        <div class="two-col menu-row reveal">
          <figure class="menu-photo zoom">${img('images/food/italian-kitchen.jpg', 'The da Cecot team making fresh pasta in their warm Italian kitchen, Edmonton')}</figure>
          <div class="menu-copy">
            <span class="label" style="color:var(--terracotta);">Our Italian Kitchen</span>
            <h2 id="kitchen-h">A warm Italian home, where pasta is made by hand.</h2>
            <p>da Cecot is an Italian family kitchen built on a love of hospitality, tradition, and good food shared with others. Inspired by our family's roots in Friuli Venezia Giulia, everything we serve is made with care and meant to be shared.</p>
            <p>Join a pasta class, gather around our family table, or celebrate a special occasion. At da Cecot, food is only the beginning.</p>
            <div class="btn-group">
              <a href="our-story.html" class="btn btn--terra">Our Story</a>
              <a href="experiences.html" class="btn btn--brown">Explore Experiences</a>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="section section--olive" id="pasta-market" aria-labelledby="take-h">
      <div class="container">
        <div class="text-center narrow reveal" style="margin-bottom:54px;">
          <span class="label" style="color:var(--terracotta);">Il Mercato dei Ricordi</span>
          <h2 id="take-h">Pasta &amp; Market</h2>
          <p>Fresh pasta from our pastificio, house-made sauces, and Italian pantry favourites that remind us of home.</p><p><strong>${MARKET_SUMMARY}</strong>${MARKET_NOTE ? `<br>${MARKET_NOTE}` : ''}</p>
        </div>
        <div class="offer-grid reveal" data-stagger>
          <a class="offer-card" href="pasta-shop.html">
            <div class="offer-card__img zoom"><img src="images/general/erica/days-rolling.jpg" alt="Erika rolling fresh pasta by hand at da Cecot, Edmonton" loading="lazy" decoding="async"></div>
            <div class="offer-card__body"><h3>Fresh Pasta</h3><p>Long and short shapes, packed in 250 g portions to cook at home.</p></div>
          </a>
          <a class="offer-card" href="pasta-shop.html">
            <div class="offer-card__img zoom"><img src="images/food/fresh-ravioli.jpg" alt="Handmade ravioli with rotating seasonal fillings from da Cecot, Edmonton" loading="lazy" decoding="async"></div>
            <div class="offer-card__body"><h3>Ravioli</h3><p>Handmade in small batches with rotating seasonal fillings.</p></div>
          </a>
          <a class="offer-card" href="pasta-shop.html">
            <div class="offer-card__img zoom"><img src="images/sauces/sauce-plase.jpg" alt="Small-batch house sauce from da Cecot, Edmonton" loading="lazy" decoding="async"></div>
            <div class="offer-card__body"><h3>House Sauces</h3><p>House-made sauces in 8 oz containers, sold separately.</p></div>
          </a>
          <a class="offer-card" href="pasta-shop.html">
            <div class="offer-card__img zoom"><img src="images/raw-pasta/raw-pasta.jpg" alt="Da Cecot fresh pasta" loading="lazy" decoding="async"></div>
            <div class="offer-card__body"><h3>The Bottega Shelf</h3><p>A rotating selection of taralli, Italian jams, olive oil, and other pantry favourites.</p></div>
          </a>
        </div>
        <div class="btn-group" style="justify-content:center; margin-top:32px;">
          <a href="pasta-shop.html" class="btn btn--terra">Explore Pasta &amp; Market</a>
          <a href="catering.html" class="btn btn--brown">Catering &amp; Wholesale</a>
        </div>
      </div>
    </section>

    <section class="section section--cream" aria-labelledby="reviews-h">
      <div class="container">
        <div class="text-center narrow reveal" style="margin-bottom:54px;">
          <span class="label" style="color:var(--warm-brown);">Loved in the Neighbourhood</span>
          <h2 id="reviews-h">What our guests are saying.</h2>
          <div class="rating">
            <span class="rating__stars" aria-hidden="true">★★★★★</span>
            <span class="rating__score"><strong>4.8</strong> out of 5</span>
            <span class="rating__src">Based on Google reviews</span>
          </div>
        </div>
        <div class="review-grid reveal" data-stagger>
          <figure class="review-card">
            <div class="review-card__stars" aria-hidden="true">★★★★★</div>
            <blockquote>"The most authentic pasta in Edmonton, hands down. You can taste that everything is made fresh and with love. The Caserecce with bolognese is unreal."</blockquote>
            <figcaption>— Marco R.</figcaption>
          </figure>
          <figure class="review-card">
            <div class="review-card__stars" aria-hidden="true">★★★★★</div>
            <blockquote>"A hidden gem on Whyte Ave. The family makes you feel like you've been coming for years. We did the pasta class and it was the highlight of our month."</blockquote>
            <figcaption>— Janelle T.</figcaption>
          </figure>
          <figure class="review-card">
            <div class="review-card__stars" aria-hidden="true">★★★★★</div>
            <blockquote>"Cozy, welcoming, and the food is incredible. The tiramisu is the best I've had outside of Italy. We'll be back every week."</blockquote>
            <figcaption>— Daniel & Sofia</figcaption>
          </figure>
        </div>
        <div class="btn-wrap text-center"><a href="https://www.google.com/maps?q=da+Cecot+Food,+Edmonton" target="_blank" rel="noopener" class="btn btn--green">Read More on Google</a></div>
      </div>
    </section>

    <section class="section section--brown" id="visit" aria-labelledby="visit-h">
      <div class="container">
        <div class="visit reveal">
          <div class="visit__info">
            <span class="label">Located on Whyte Ave</span>
            <h2 id="visit-h">Visit us in Edmonton.</h2>
            <p>You'll find da Cecot on Whyte Avenue (82 Ave) at 104 Street — in the heart of Old Strathcona. Come dine in, grab takeout, or join us for a weekend experience.</p>
            <ul class="visit__list">
              <li><span>Address</span><a href="${MAPS_LINK}" target="_blank" rel="noopener">Whyte Ave (82 Ave) &amp; 104 Street, Edmonton, AB</a></li>
              <li><span>Phone</span><a href="tel:${NAP.phoneHref}">${NAP.phone}</a></li>
              <li><span>Email</span><a href="mailto:${NAP.email}">${NAP.email}</a></li>
            </ul>
            <div class="visit__hours">
              <h3>Hours</h3>
              ${hoursTable()}
            </div>
            <div class="btn-group">
              <a ${BOOK_ATTRS} class="btn btn--terra">Reserve a Table</a>
              <a href="${MAPS_LINK}" target="_blank" rel="noopener" class="btn btn--ghost">Get Directions</a>
            </div>
          </div>
          <figure class="visit__map zoom" style="margin:0;">
            <img src="${IMG.storefront}" alt="The da Cecot storefront on Whyte Avenue at night — warm lights, guests dining inside" loading="lazy" decoding="async" style="width:100%; height:100%; object-fit:cover; border-radius:10px;">
          </figure>
        </div>
      </div>
    </section>`
}));

/* ---------- MENU ---------- */
/* Menu slots, named the way Erika asked (2026-12-01): Pasta, Drinks, Coffee,
   Monthly Specialty, Appetizer, Food. Coffee split out of Drinks (Haruun, same
   day); the Dessert card is gone for now and the Monthly Specialty Menu (was
   "Holiday Menu") sits in its place (Haruun, same day) — desserts are on the
   Food menu. A slot with `board` is printed on this page as text with prices
   (from .claude/menu-data.js, which also feeds the schema.org Menu JSON-LD) and
   offers its PDF from /menus. A slot with `href` links elsewhere. A slot with
   neither reads "Coming soon" and links nothing. The specialty slot comes from
   lib/cms/specialty.js: the PDF Erika uploads in the site manager.
   To bring a new menu online: add its board to menu-data.js, drop the PDF
   in /menus, point the slot at it. test/build-output.test.js checks every PDF
   linked exists, every price on the page matches the data, and that a
   coming-soon slot links nothing. */
const MENU = require('./menu-data');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const money = (n) => '$' + (Number.isInteger(n) ? String(n) : n.toFixed(2));
const SPECIALTY = require('../lib/cms/specialty');
const menuSlots = [
  { name: 'Pasta Menu', d: 'Fresh pasta with your choice of sauce, Ravioli della Casa, Sunday specials and lunch combos.', board: MENU.pasta },
  { name: 'Drinks Menu', d: 'Spritzes, Italian wine by the glass or bottle, grappa and digestivi.', board: MENU.drinks },
  { name: 'Coffee Menu', d: 'Espresso, cappuccino, Italian hot chocolate and affogato, plus a moka pot to share.', board: MENU.coffee },
  { name: 'Monthly Specialty Menu', windows: SPECIALTY.windows(content.get, BUILD_TODAY) },
  { name: 'Appetizer Menu', d: 'Venetian cicchetti, a Friulian charcuterie board and burrata to share.', board: MENU.appetizers },
  { name: 'Food Menu', d: 'Secondi, 12-inch pizza, sides and salads, desserts, gelato and coppe.', board: MENU.food }
];
// Still linking the holiday menus on the day of the build? The FAQ line about
// them carries its own end date (data-show-until), so a page built in December
// drops it on Jan 1 and the JSON-LD names the date it stops being true.
const MENU_SPECIAL_DEC = SPECIALTY.slot(content.get, BUILD_TODAY).key === 'holiday';
MENU.boards.forEach((b) => {
  if (!fs.existsSync(path.join(ROOT, b.pdf))) throw new Error('menu page links ' + b.pdf + ' but the file is missing');
});

const priceOf = (board, section, item) =>
  board.sections.find((s) => s.name === section).items.find((i) => i.name === item).price;
const sauces = MENU.pasta.sections[0].items.filter((i) => !i.name.startsWith('+'));
const PASTA_FROM = Math.min(...sauces.map((i) => i.price));
const PASTA_TO = Math.max(...sauces.map((i) => i.price));
const WINE_FROM = Math.min(...MENU.drinks.sections.filter((s) => /wine/i.test(s.name))
  .flatMap((s) => s.items).flatMap((i) => i.prices || []).filter((p) => p.size === '5 oz').map((p) => p.price));
const slotNames = (pred) => menuSlots.filter(pred).map((m) => m.name.replace(' Menu', '')).join(', ').replace(/, ([^,]*)$/, ' and $1');

const SPECIAL_DEC_A = ' — through December 31, 2026, our Christmas and New Year’s take-home menus';
const menuFaqs = [
  { q: 'Where can I see the current da Cecot menus?', a: `Right on our menu page. The ${slotNames((m) => m.board)} menus are listed there in full with prices, and each one has a PDF to download. There is also a specialty menu that changes every month${MENU_SPECIAL_DEC ? SPECIAL_DEC_A : ''}. Menus change with the seasons and our handmade production.`,
    html: `Right on our menu page. The ${slotNames((m) => m.board)} menus are listed there in full with prices, and each one has a PDF to download. There is also a specialty menu that changes every month${MENU_SPECIAL_DEC ? '<span data-show-until="' + SPECIALTY.HOLIDAY_UNTIL + '">' + SPECIAL_DEC_A + '</span>' : ''}. Menus change with the seasons and our handmade production.` },
  { q: 'How much does pasta cost at da Cecot?', a: `Fresh pasta with your choice of sauce is ${money(PASTA_FROM)} to ${money(PASTA_TO)}: Plasé tomato sauce is ${money(priceOf(MENU.pasta, 'Choose your sauce', 'Plasé'))}, and the Roman classics (Amatriciana, Carbonara and Gricia) are ${money(priceOf(MENU.pasta, 'Choose your sauce', 'Carbonara'))}. At lunch, from 11:30 AM to 3 PM, pasta with a side is ${money(priceOf(MENU.pasta, 'Lunch', 'Pasta + Side'))}, or ${money(priceOf(MENU.pasta, 'Lunch', 'Pasta + Side + Protein'))} with a protein.` },
  { q: 'What is Ravioli della Casa?', a: `Seven large handmade ravioli, with a filling that changes — ask your server for today’s. Choose butter and sage or Plasé (${money(priceOf(MENU.pasta, 'Ravioli della Casa', 'Butter and Sage'))}), Salsa al Baffo or stracciatella and pesto (${money(priceOf(MENU.pasta, 'Ravioli della Casa', 'Salsa al Baffo'))}), or Ragù alla Bolognese (${money(priceOf(MENU.pasta, 'Ravioli della Casa', 'Ragù alla Bolognese'))}).` },
  { q: 'What wine does da Cecot pour?', a: `Italian wine from Friuli-Venezia Giulia and the Veneto — Pinot Grigio, Prosecco, Merlot, Cabernet Sauvignon and Schioppettino — by the 5 oz glass from ${money(WINE_FROM)}, by the 9 oz glass, the 500 mL carafe or the bottle. Spritzes are ${money(priceOf(MENU.drinks, 'Aperitif', 'Padova Spritz'))} and come with chips.` },
  { q: 'Can you accommodate dietary restrictions?', a: 'Yes. We do not have a separate gluten-free menu, but we make gluten-free pasta, and vegan pasta options too. If you need gluten-free, please say so in the notes when you reserve a table or place an order, and call us at (825) 888-4218 with any questions about ingredients or allergens.' }
];

/* schema.org Menu: what search engines and AI assistants read. Same data as the boards. */
const offer = (price, name) => Object.assign({ '@type': 'Offer', price: price.toFixed(2), priceCurrency: 'CAD' }, name ? { name } : {});
const menuSchema = (b) => ({
  '@context': 'https://schema.org',
  '@type': 'Menu',
  name: 'da Cecot ' + b.name,
  url: `${BASE}/menu.html#${b.id}`,
  inLanguage: 'en-CA',
  hasMenuSection: b.sections.map((s) => Object.assign({ '@type': 'MenuSection', name: s.name }, s.note ? { description: s.note } : {}, {
    hasMenuItem: s.items.map((i) => Object.assign({ '@type': 'MenuItem', name: i.name }, i.d ? { description: i.d } : {}, {
      offers: i.prices ? i.prices.map((p) => offer(p.price, p.size)) : offer(i.price)
    }))
  }))
});

/* The menu sheets copy the look of Erika's PDFs (Haruun, 2026-12-01): each
   menu in its PDF's colour, "Pastificio · da Cecot · Edmonton" across the top,
   the big condensed title with "Menu" in script, prices without the $ sign,
   wine in size columns with a dash where a size isn't sold, and "Pasta, People
   and Community" signed at the foot. The PDF fonts (Bauer Bodoni Condensed,
   Neue Montreal, Respondent) are print licences, so the page uses the free
   look-alikes Noto Serif Display (condensed), Inter and Sacramento, loaded on
   this page only (MENU_FONTS). */
const menuNum = (n) => Number.isInteger(n) ? String(n) : n.toFixed(2);
const MENU_SCRIPT_TEXT = encodeURIComponent('Menu Pasta, People and Community da Cecot 12"');
const MENU_FONTS = `  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Serif+Display:wdth,wght@62.5..100,600..800&display=swap">
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Sacramento&display=swap&text=${MENU_SCRIPT_TEXT}">
`;
const menuItemHtml = (i, sizes) => {
  const addon = i.name.startsWith('+');
  const cells = sizes && i.prices ? `<span class="menu-item__sizes">${sizes.map((sz) => {
    const p = i.prices.find((x) => x.size === sz);
    return p ? `<span><span class="sr-only">${esc(sz)} </span><span class="menu-item__price">${menuNum(p.price)}</span></span>`
      : `<span class="menu-item__none" aria-hidden="true">–</span>`;
  }).join('')}</span>` : '';
  return `                <li class="menu-item${addon ? ' menu-item--addon' : ''}">
                  <span class="menu-item__name">${esc(i.name)}</span>${i.price != null ? `<span class="menu-item__price">${menuNum(i.price)}</span>` : ''}${cells}${i.d && !addon ? `
                  <p class="menu-item__d">${esc(i.d)}</p>` : ''}
                </li>`;
};
const menuSecHtml = (s) => {
  const sizes = s.items.some((i) => i.prices) ? MENU.WINE_SIZES : null;
  return `            <div class="menu-sec">
              <h3>${s.head ? `${esc(s.head)} <span class="menu-script">${esc(s.script)}</span>` : esc(s.name)}</h3>${s.note ? `
              <p class="menu-sec__note">${esc(s.note)}</p>` : ''}${sizes ? `
              <p class="menu-sec__sizes" aria-hidden="true"><span class="menu-item__sizes">${sizes.map((z) => `<span>${esc(z)}</span>`).join('')}</span></p>` : ''}
              <ul class="menu-items${s.cols === 2 ? ' menu-items--2' : ''}">
${s.items.map((i) => menuItemHtml(i, sizes)).join('\n')}
              </ul>
            </div>`;
};
const menuBoardHtml = (b, tone) => {
  const body = b.split
    ? `<div class="menu-sheet__col">\n${b.sections.slice(0, b.split).map(menuSecHtml).join('\n')}\n          </div>\n          <div class="menu-sheet__col">\n${b.sections.slice(b.split).map(menuSecHtml).join('\n')}\n          </div>`
    : b.sections.map(menuSecHtml).join('\n');
  return `    <section class="section section--${tone}" id="${b.id}" aria-labelledby="${b.id}-h">
      <div class="container">
        <article class="menu-sheet menu-sheet--${b.id}${b.narrow ? ' menu-sheet--narrow' : ''} reveal">
          <p class="menu-sheet__top" aria-hidden="true"><span>Pastificio</span><span>da Cecot</span><span>Edmonton</span></p>
          <h2 class="menu-sheet__title" id="${b.id}-h"><span class="menu-sheet__word">${esc(b.title)}</span> <span class="menu-script menu-sheet__script">Menu</span></h2>
          <div class="menu-sheet__body${b.split ? ' menu-sheet__body--split' : ''}">
${body}
          </div>
          <p class="menu-script menu-sheet__sign" aria-hidden="true">Pasta, People and Community</p>
        </article>
        <p class="menu-sheet__dl"><a href="${b.pdf}" class="btn btn--outline" target="_blank" rel="noopener">Download the ${esc(b.name)} (PDF)</a></p>
      </div>
    </section>`;
};

pages.push(page({
  slug: 'menu',
  active: 'menu',
  title: 'Menu & Prices | da Cecot Fresh Pasta, Whyte Ave Edmonton',
  description: `da Cecot menus with prices: fresh pasta from ${money(PASTA_FROM)}, Ravioli della Casa, Venetian cicchetti, Italian wine and espresso on Whyte Avenue, Edmonton.`,
  ogImage: IMG.pasta,
  head: MENU_FONTS,
  schema: [
    breadcrumbSchema([{ slug: 'index', label: 'Home' }, { slug: 'menu', label: 'Menu' }]),
    faqSchema(menuFaqs)
  ].concat(MENU.boards.map(menuSchema)),
  body: `${breadcrumb([{ slug: 'index', label: 'Home' }, { slug: 'menu', label: 'Menu' }])}

    <section class="hero hero--page hero--dark hero--parallax" style="background-image:url('images/food/menu-hero.jpg');" aria-labelledby="menu-h1">
      <div class="hero__inner reveal">
        <span class="label">Eat With Us</span>
        <h1 id="menu-h1">Our Menu</h1>
        <p>Fresh pasta, handmade ravioli, Venetian cicchetti, Italian wine and espresso on Whyte Avenue.</p>
      </div>
    </section>

    <section class="section section--cream" aria-labelledby="choose-menu-h">
      <div class="container">
        <div class="text-center narrow reveal" style="margin-bottom:16px;">
          <span class="label" style="color:var(--terracotta);">Choose a Menu</span>
          <h2 id="choose-menu-h">Choose a menu.</h2>
          <p>Our menus change with the seasons, our handmade production, and the ingredients available in our kitchen. Every menu with prices is below, and each one downloads as a PDF.</p>
        </div>
        <div class="menu-promo__track menu-promo__track--lg reveal" aria-hidden="true" style="margin-bottom:38px;">
          <img class="menu-promo__bike" src="images/general/bike-logo.png" alt="" loading="lazy" decoding="async">
        </div>
        <div class="info-grid info-grid--compact reveal" data-stagger style="text-align:center;">
${menuSlots.map((m) => `          <div class="menu-slot">
            <h3>${m.name}</h3>
${m.board
  ? `            <p style="flex:1;">${m.d}</p>
            <a href="#${m.board.id}" class="btn btn--terra">See the ${m.name}</a>`
  : m.windows.map((w, i) => `            <div class="menu-slot__v${w.soon ? ' menu-slot__v--soon' : ''}" data-window="${w.key}"${w.from ? ` data-show-from="${w.from}"` : ''}${w.until ? ` data-show-until="${w.until}"` : ''}${i ? ' hidden' : ''}>
              <p style="flex:1;">${w.d}</p>
              ${w.href
                ? `<a href="${w.href}" class="btn btn--terra"${w.newTab ? ' target="_blank" rel="noopener"' : ''}>${w.cta}</a>`
                : `<span class="btn btn--outline" aria-disabled="true">Coming soon</span>`}
            </div>`).join('\n')}
          </div>`).join('\n')}
        </div>
        <p class="text-center reveal" style="margin-top:30px; opacity:0.7; font-size:0.9rem;">Want to know what is on today? Call us at <a href="tel:${NAP.phoneHref}" style="color:var(--terracotta); font-weight:600;">${NAP.phone}</a> — we are happy to talk you through the kitchen.</p>
      </div>
    </section>

${BUILD_TODAY <= SPECIALTY.HOLIDAY_UNTIL ? holidaySectionHtml() : ''}

${menuBoardHtml(MENU.pasta, 'linen')}

${menuBoardHtml(MENU.food, 'cream')}

${menuBoardHtml(MENU.appetizers, 'linen')}

${menuBoardHtml(MENU.drinks, 'cream')}

${menuBoardHtml(MENU.coffee, 'linen')}

    <section class="section section--linen" aria-labelledby="dishes-gallery-h">
      <div class="container">
        <div class="text-center narrow reveal" style="margin-bottom:50px;">
          <span class="label" style="color:var(--terracotta);">From Our Kitchen</span>
          <h2 id="dishes-gallery-h">A taste of what's waiting.</h2>
        </div>
        <div class="gallery gallery--4 reveal">
          <figure class="zoom"><img src="images/food/taste-1.jpg" alt="Handmade pasta dish at da Cecot, Edmonton" loading="lazy" decoding="async"></figure>
          <figure class="zoom"><img src="images/food/taste-2.jpg" alt="Italian drinks at da Cecot, Edmonton" loading="lazy" decoding="async"></figure>
          <figure class="zoom"><img src="images/food/taste-3.jpg" alt="Fresh pasta being finished at da Cecot, Edmonton" loading="lazy" decoding="async"></figure>
          <figure class="zoom"><img src="images/food/taste-4.jpg" alt="Ragù pasta dish at da Cecot, Edmonton" loading="lazy" decoding="async"></figure>
        </div>
      </div>
    </section>

    <section class="section section--cream" aria-labelledby="menu-faq-h">
      <div class="container">
        <div class="text-center reveal" style="margin-bottom:40px;"><h2 id="menu-faq-h">Menu FAQ</h2></div>
${faqBlock(menuFaqs)}
      </div>
    </section>

    <section class="section section--linen" aria-labelledby="menu-cta-h">
      <div class="container text-center narrow reveal">
        <span class="label" style="color:var(--terracotta);">Save Your Spot</span>
        <h2 id="menu-cta-h">Come hungry. Leave family.</h2>
        <p>Join us for handmade pasta, warm hospitality, and a table that feels like home.</p>
        <div class="btn-group" style="justify-content:center;">
          <a ${BOOK_ATTRS} class="btn btn--green">Reserve a Table</a>
          <a href="visit-us.html" class="btn btn--outline">Visit Us</a>
        </div>
      </div>
    </section>`
}));

/* ---------- ABOUT ---------- */
pages.push(page({
  slug: 'our-story',
  active: 'our-story',
  title: 'Our Story | da Cecot, Family-Run Italian Kitchen, Edmonton',
  description: "Meet the Cecot family — a Nigerian-Italian family who brought their pasta traditions to Whyte Avenue, Edmonton in 2021. Our roots, our journey & our community.",
  ogImage: IMG.family,
  schema: [
    breadcrumbSchema([{ slug: 'index', label: 'Home' }, { slug: 'our-story', label: 'Our Story' }]),
    { '@context': 'https://schema.org', '@type': 'AboutPage', name: 'Our Story — da Cecot Food', url: BASE + '/our-story.html', about: restaurantSchema() }
  ],
  body: `${breadcrumb([{ slug: 'index', label: 'Home' }, { slug: 'our-story', label: 'Our Story' }])}

    <section class="hero hero--page hero--dark hero--slideshow" aria-labelledby="story-h1">
      <div class="hero__slides" aria-hidden="true">
        <div class="hero__slide" style="background-image:url('images/general/heritage/childhood-dinner.jpg');"></div>
        <div class="hero__slide" style="background-image:url('images/general/heritage/erika-diego-celebration.jpg');"></div>
      </div>
      <div class="hero__inner reveal">
        <span class="label">Our Story</span>
        <h1 id="story-h1">From our family to yours.</h1>
        <p>da Cecot is the story of two cultures, one family, and a shared belief that food brings people together. From Friuli Venezia Giulia to Edmonton, we welcome guests the same way we would welcome them into our home.</p>
      </div>
    </section>

    <div class="values-bar">
      <div class="inner reveal">
        <span class="val">Community</span>
        <span class="val-sep" aria-hidden="true"></span>
        <span class="val">Tradition</span>
        <span class="val-sep" aria-hidden="true"></span>
        <span class="val">Sustainability</span>
      </div>
    </div>

    <section class="section section--cream" aria-labelledby="family-h">
      <div class="container">
        <div class="two-col reveal">
          ${img(IMG.family, 'The Cecot family, founders of da Cecot Food in Edmonton', 'circle-img')}
          <div>
            <span class="label" style="color:var(--terracotta);">Meet the Family</span>
            <h2 id="family-h">Ciao! We are the Cecot family.</h2>
            <p>da Cecot began with a simple dream: to create a place where people feel at home.</p>
            <p>After spending our lives in Italy, we moved to Canada in 2021 carrying our recipes, traditions, and memories with us. What started around our family table became a small pasta kitchen, and eventually a restaurant on Whyte Avenue.</p>
            <p>Today, we make fresh pasta by hand, share the traditions of Friuli Venezia Giulia, and welcome guests the same way we would welcome friends into our home.</p>
            <p class="signature">— Diego, Erika, Giovanni &amp; Ennio</p>
            ${cta('visit-us.html', 'Come Visit Us', 'green')}
          </div>
        </div>
      </div>
    </section>

    <section class="section section--linen" aria-labelledby="notebook-h">
      <div class="container"><div class="two-col menu-row reveal">
        <div class="note-slider" data-note-slider style="align-self:start;">
          <div class="note-slider__track" data-note-track>
            <figure><img src="images/general/heritage/notebook-recipe-2.jpg" alt="A page from Erika&#39;s handwritten recipe notebook" loading="lazy" decoding="async"></figure>
            <figure><img src="images/general/heritage/notebook-pan-di-spagna.jpg" alt="Pan di Spagna recipe in Erika&#39;s notebook" loading="lazy" decoding="async"></figure>
            <figure><img src="images/general/heritage/notebook-torta-paradiso.jpg" alt="Torta Paradiso recipe in Erika&#39;s notebook" loading="lazy" decoding="async"></figure>
          </div>
          <div class="note-slider__dots" data-note-dots role="tablist" aria-label="Notebook pages"></div>
        </div>
        <div class="menu-copy">
          <span class="label" style="color:var(--terracotta);">A Notebook Full of Memories</span>
          <h2 id="notebook-h">A notebook full of memories.</h2>
          <p>For as long as I can remember, food has been part of my story.</p>
          <p>This notebook has been with me since I was eight years old. It began with the encouragement of my godmothers, Aurelia and Nina, who helped me start filling its pages with recipes, ideas, and memories.</p>
          <p>As I grew, so did the notebook. Over the years, it became a collection of reflections, family traditions, and dishes inspired by the people, places, and experiences that shaped me — from family meals in Plasencis and the villages of Friuli Venezia Giulia to the food we prepare today at da Cecot.</p>
          <p>Many of the ideas behind our kitchen were written down long before da Cecot existed. These pages remind us where we come from, the people who inspired us, and the importance of gathering around a table to share food, stories, and time together.</p>
          <p>Today, that same spirit continues at da Cecot.</p>
          <p class="signature">— Erika</p>
          <p style="margin-top:8px; opacity:0.75; font-size:0.85em;"><em>Original recipe notebook, started at age 8.</em></p>
        </div>
      </div></div>
    </section>

    <section class="section section--brown" aria-labelledby="community-h">
      <div class="container"><div class="two-col menu-row reveal">
        <figure class="menu-photo zoom">${img('images/general/restaurant-interior.jpg', 'Guests gathered inside the da Cecot dining room on Whyte Avenue, Edmonton')}</figure>
        <div class="menu-copy">
          <span class="label">Community</span>
          <h2 id="community-h">A table for everyone.</h2>
          <p>We believe food is a right, not a luxury. We keep our menu affordable and welcoming, create meaningful work for our team, and open our space for classes, gatherings, and pop-ups. When you walk through our doors, you're not just a customer — you're family.</p>
          <p>As we grow, we hope to create meaningful employment and learning opportunities for people of all abilities while preserving the traditions of handmade pasta for future generations.</p>
        </div>
      </div></div>
    </section>

    <section class="section section--linen" aria-labelledby="behind-h">
      <div class="container">
        <div class="text-center narrow reveal" style="margin-bottom:48px;">
          <span class="label" style="color:var(--terracotta);">Behind the Scenes</span>
          <h2 id="behind-h">Days at da Cecot.</h2>
          <p>A glimpse into the people and moments that make up our kitchen on Whyte Avenue.</p>
        </div>
        <div class="gallery gallery--4 reveal">
          <figure class="zoom"><img src="images/general/erica/days-rolling.jpg" alt="Rolling fresh pasta by hand at da Cecot, Edmonton" loading="lazy" decoding="async"></figure>
          <figure class="zoom"><img src="images/general/whatsapp-2.jpg" alt="The da Cecot team at work in Edmonton" loading="lazy" decoding="async"></figure>
          <figure class="zoom"><img src="images/general/erica/days-table.jpg" alt="Guests gathered around the table during a pasta evening at da Cecot, Edmonton" loading="lazy" decoding="async"></figure>
          <figure class="zoom"><img src="images/general/cut-img-2360.jpg" alt="Friends gathered around the table at a da Cecot class, Edmonton" loading="lazy" decoding="async"></figure>
        </div>
      </div>
    </section>

    <section class="section section--cream" aria-labelledby="join-h">
      <div class="container text-center narrow reveal">
        <span class="label" style="color:var(--terracotta);">Join the Family</span>
        <h2 id="join-h">Pull up a chair.</h2>
        <p>Come share a meal, learn to make pasta, or simply say hello. There will always be a place for you at our table.</p>
        <div class="btn-group" style="justify-content:center;">
          <a ${BOOK_ATTRS} class="btn btn--green">Reserve a Table</a>
          <a href="visit-us.html" class="btn btn--outline">Visit Us</a>
        </div>
      </div>
    </section>`
}));

/* ---------- RESERVATIONS ---------- */
// Table reservations are taken on OpenTable (see RESERVATION_BOOKING_URL).
// This page is the landing spot for search results and bookmarks: one button
// out, plus a word for guests who booked here before the switch.
pages.push(page({
  slug: 'reservations',
  active: 'reservations',
  title: 'Reservations | Book a Table at da Cecot, Edmonton',
  description: 'Reserve a table at da Cecot in Edmonton — lunch, dinner, or Sunday family lunch on Whyte Avenue. Book online with OpenTable. For pasta classes & special experiences see the Experiences page.',
  ogImage: IMG.dining,
  schema: [
    breadcrumbSchema([{ slug: 'index', label: 'Home' }, { slug: 'reservations', label: 'Reservations' }]),
    restaurantSchema({ acceptsReservations: 'True' })
  ],
  body: `${breadcrumb([{ slug: 'index', label: 'Home' }, { slug: 'reservations', label: 'Reservations' }])}

    <section class="section section--cream" style="padding-top:40px;" aria-labelledby="res-h1">
      <div class="container text-center narrow reveal">
        <h1 id="res-h1">Reserve a Table</h1>
        <p class="lead" style="margin-top:18px;">Book your table at da Cecot for lunch, dinner, or Sunday family lunch. For pasta classes, private dinners, and special experiences, please visit our <a href="experiences.html" style="color:var(--terracotta); font-weight:600;">Experiences page</a>.</p>
      </div>
      <div class="container narrow reveal" style="padding-top:10px;">
        <div class="booking" data-opentable style="text-align:center;">
          <h2 style="margin-top:0;">Book your table on OpenTable</h2>
          <p>Pick your date, time and party size on OpenTable and you will get your confirmation straight away.</p>
          <p style="margin-top:22px;"><a class="btn btn--green" ${BOOK_ATTRS}>Reserve on OpenTable</a></p>
          <p style="opacity:0.85; margin-top:18px; font-size:0.95em;"><strong>Already booked with us?</strong> Your reservation still stands. To cancel, use the link in your confirmation email, or call <a href="tel:${NAP.phoneHref}" style="color:var(--terracotta); font-weight:600;">${NAP.phone}</a>.</p>
        </div>
        <p class="text-center" style="margin-top:26px; opacity:0.85;">Prefer to call? <a href="tel:${NAP.phoneHref}" style="color:var(--terracotta); font-weight:600;">${NAP.phone}</a> &nbsp;&middot;&nbsp; <a href="mailto:${NAP.email}" style="color:var(--terracotta); font-weight:600;">${NAP.email}</a></p>
      </div>
      <div class="container narrow text-center reveal" style="padding-top:14px; padding-bottom:60px;">
        <p style="opacity:0.78; font-size:0.95em;"><em>For groups larger than 6 guests, private events, catering, or pasta classes, please <a href="visit-us.html" style="color:var(--terracotta);">contact us directly</a> or visit the <a href="experiences.html" style="color:var(--terracotta);">Experiences page</a>.</em></p>
      </div>
    </section>`
}));

/* ---------- VISIT US (replaces Contact) ---------- */
pages.push(page({
  slug: 'visit-us',
  active: 'visit-us',
  title: 'Visit da Cecot | Whyte Ave & 104 St, Edmonton',
  description: 'Visit da Cecot on Whyte Avenue (82 Ave) at 104 Street, Edmonton. Hours, directions, map, and contact. Reserve a table or come say ciao.',
  ogImage: IMG.dining,
  schema: [
    breadcrumbSchema([{ slug: 'index', label: 'Home' }, { slug: 'visit-us', label: 'Visit Us' }]),
    restaurantSchema({ '@type': ['Restaurant', 'LocalBusiness'], hasMap: MAPS_LINK })
  ],
  body: `${breadcrumb([{ slug: 'index', label: 'Home' }, { slug: 'visit-us', label: 'Visit Us' }])}

    <section class="hero hero--page hero--dark hero--parallax" style="background-image:url('${IMG.storefront}');" aria-labelledby="visit-h1">
      <div class="hero__inner reveal">
        <span class="label">Find Us</span>
        <h1 id="visit-h1">Visit our family kitchen on Whyte Avenue.</h1>
        <p>Fresh pasta, Italian hospitality, pasta classes, and seasonal experiences in the heart of Old Strathcona.</p>
      </div>
    </section>

    <section class="section section--cream" aria-labelledby="visit-intro-h">
      <div class="container narrow text-center reveal">
        <p class="lead" id="visit-intro-h">da Cecot is a family-owned Italian pastificio and restaurant bringing handmade pasta, regional Italian traditions, and community experiences to Whyte Avenue.</p>
      </div>
    </section>

    <section class="section section--brown" aria-labelledby="visit-h">
      <div class="container">
        <div class="visit reveal">
          <div class="visit__info">
            <span class="label">Located on Whyte Ave</span>
            <h2 id="visit-h">Come say ciao.</h2>
            <p>Located in the heart of Old Strathcona, da Cecot is a family-run Italian kitchen specializing in fresh pasta, ravioli, espresso, and community experiences.</p>
            <p>Join us for lunch, dinner, pasta classes, or take fresh pasta home.</p>
            <ul class="visit__list">
              <li><span>Address</span><a href="${MAPS_LINK}" target="_blank" rel="noopener">Whyte Ave (82 Ave) &amp; 104 Street, Edmonton, AB</a></li>
              <li><span>Phone</span><a href="tel:${NAP.phoneHref}">${NAP.phone}</a></li>
              <li><span>Email</span><a href="mailto:${NAP.email}">${NAP.email}</a></li>
            </ul>
            <div class="visit__hours">
              <h3>Hours</h3>
              ${hoursTable()}
            </div>
            <div class="btn-group">
              <a ${BOOK_ATTRS} class="btn btn--green">Reserve a Table</a>
              <a href="${MAPS_LINK}" target="_blank" rel="noopener" class="btn btn--outline">Get Directions</a>
            </div>
          </div>
          <div class="visit__map">
            <iframe src="${MAPS_EMBED}" loading="lazy" referrerpolicy="no-referrer-when-downgrade" title="Map showing da Cecot Food on Whyte Avenue at 104 Street, Edmonton, AB"></iframe>
          </div>
        </div>

        <div class="reveal" style="margin-top:40px; max-width:680px;">
          <h3 style="color:var(--cream);">Parking</h3>
          <p style="color:var(--cream); opacity:0.92;">Free street parking is available nearby. Additional public parking lots are located throughout Old Strathcona within a short walking distance of the restaurant.</p>
        </div>
      </div>
    </section>

    <section class="section section--linen" aria-labelledby="why-visit-h">
      <div class="container">
        <div class="text-center narrow reveal" style="margin-bottom:48px;">
          <span class="label" style="color:var(--terracotta);">Reasons to Visit</span>
          <h2 id="why-visit-h">Why visit da Cecot?</h2>
        </div>
        <div class="info-grid reveal" data-stagger>
          <div>
            <h3>Fresh Pasta Daily</h3>
            <p>Made fresh in-house every day.</p>
          </div>
          <div>
            <h3>Pasta Classes</h3>
            <p>Learn traditional pasta making with Erika.</p>
          </div>
          <div>
            <h3>Ravioli</h3>
            <p>Seasonal handmade ravioli inspired by regional Italian traditions.</p>
          </div>
          <div>
            <h3>Private Events</h3>
            <p>Celebrate birthdays, anniversaries, and special occasions around our family table.</p>
          </div>
        </div>
      </div>
    </section>

    <section class="section section--cream" id="message-us" aria-labelledby="msg-h">
      <div class="container">
        <div class="text-center narrow reveal" style="margin-bottom:40px;">
          <span class="label" style="color:var(--terracotta);">Say Hello</span>
          <h2 id="msg-h">Send us a message.</h2>
          <p>Questions about the menu, dietary options, wholesale, or private events? We'd love to hear from you.</p>
        </div>
        <form class="form reveal" data-formsubmit data-inquiry-form data-subject="New Message — da Cecot Website" aria-label="Contact form" style="max-width:680px;">
          <input type="text" name="_honey" style="display:none" tabindex="-1" autocomplete="off">
          <div class="form-row">
            <div class="field"><label for="fname">First Name *</label><input type="text" id="fname" name="firstName" required></div>
            <div class="field"><label for="lname">Last Name *</label><input type="text" id="lname" name="lastName" required></div>
          </div>
          <div class="form-row">
            <div class="field"><label for="phone">Phone *</label><input type="tel" id="phone" name="phone" required></div>
            <div class="field"><label for="email">Email *</label><input type="email" id="email" name="email" required></div>
          </div>
          <div class="field">
            <label for="inquiry-type">Inquiry Type *</label>
            <select id="inquiry-type" name="inquiry_type" required>
              <option value="">Select an inquiry type…</option>
              <option>Reservation Question</option>
              <option>Pasta Classes</option>
              <option>Private Events</option>
              <option>Catering</option>
              <option>Wholesale</option>
              <option>General Inquiry</option>
            </select>
          </div>
          <div class="field"><label for="message">Message *</label><textarea id="message" name="message" placeholder="What are you inquiring about?" required></textarea></div>
          <div class="text-center"><button type="submit" class="btn btn--terra">Send Message</button></div>
          <div class="form-success">Thanks for reaching out! We will get back to you as soon as possible.</div>
          <div class="form-error">Something went wrong — please email us directly at info@dacecotfood.com.</div>
        </form>
      </div>
    </section>`
}));

const marketStyles = `<style>
.market-content{--paper:#faf3e3;--olive:#414628;--gold:#eac36a;--ink:#30271d;--red:#883b27;--rule:#cec2a9;background:var(--paper);color:var(--ink);line-height:1.55}
.market-content h1,.market-content h2,.market-content h3{font-family:var(--serif);font-weight:500;line-height:1.08;margin:0;color:inherit}
.market-content h1{font-size:clamp(3rem,7vw,6rem);font-weight:600;margin:.2em 0}.market-content h2{font-size:clamp(2rem,4.5vw,3.4rem)}.market-content h3{font-size:1.5rem}
.market-content p{margin:.6em 0}.market-hero{display:grid;grid-template-columns:1fr 1fr;background:var(--olive);color:var(--paper)}
.market-content .intro{padding:clamp(28px,6vw,90px)}.market-content .photo{min-height:280px;display:block;width:100%;height:100%;object-fit:cover;object-position:center}
.market-content .eyebrow,.market-content .size{font-size:.85rem;font-weight:600}.market-content .hours{margin-top:18px;padding-top:14px;border-top:1px solid #a19f7a}
.market-content .actions{display:flex;gap:12px;flex-wrap:wrap;margin-top:20px}.market-button{display:inline-block;padding:.7em .9em;background:var(--gold);color:var(--ink);font-weight:600}
.market-button.secondary{background:transparent;border:1px solid currentColor;color:inherit}.market-content .strip{padding:12px 6%;background:var(--red);color:var(--paper);display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px}
.market-section{max-width:1200px;margin:auto;padding:clamp(32px,6vw,70px) 6%}.market-content .grid,.market-content .orders,.market-content .pantry{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:25px;margin-top:23px}
.market-content .pantry{grid-template-columns:repeat(3,minmax(0,1fr))}.market-content .item{border-top:1px solid var(--rule);padding:16px 0}.market-content .item img{display:block;width:100%;height:210px;object-fit:cover;margin-bottom:12px}
.market-content .item figure{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0}.market-content .order{background:#efe5cf}.market-content .preorder{background:var(--paper)}.market-content .preorder .market-button{margin-top:15px}.market-content .contact{background:var(--olive);color:var(--paper)}
@media(max-width:680px){.market-hero,.market-content .grid,.market-content .orders,.market-content .pantry{grid-template-columns:1fr}.market-content .photo{min-height:210px}.market-content .item img{height:175px}}
.market-catalogue-links{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin:22px 0}
.market-catalogue-links a{display:block;color:var(--ink);text-decoration:none}
.market-catalogue-links a:hover,.market-catalogue-links a:focus-visible{text-decoration:underline}
.market-catalogue-links img{display:block;width:100%;aspect-ratio:3/4;object-fit:cover;margin-bottom:9px}
.market-catalogue-links span{font-family:var(--serif);font-size:clamp(1.15rem,2.4vw,1.8rem)}
.market-catalogue-photo{width:100%;max-height:420px;object-fit:cover}
@media(max-width:620px){.market-catalogue-links{grid-template-columns:1fr}.market-catalogue-links img{aspect-ratio:4/3;object-position:center}}

.market-hero{align-items:center;padding:clamp(18px,3vw,44px);gap:clamp(14px,3vw,40px)}
.market-content .intro{padding:clamp(14px,4vw,48px)}
.market-content .photo{width:100%;height:clamp(340px,53vw,650px);object-fit:contain;background:#344027;border-radius:5px}
.dough-guide{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin:20px 0 9px}
.dough-guide article{border:1px solid var(--rule);padding:17px;background:#fffaf0}
.market-content .dough-guide h2{font-size:clamp(1.35rem,2.6vw,2rem)}
.catalogue-heading{display:grid;grid-template-columns:1.25fr 1fr;align-items:center;gap:26px;margin-bottom:24px}
.catalogue-heading .market-catalogue-photo{max-height:225px;border-radius:5px}
.pasta-shape-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:13px;margin:16px 0 34px}
.pasta-shape{border:1px solid var(--rule);background:#fffaf0;overflow:hidden}
.pasta-shape div:last-child{padding:13px}
.pasta-shape p{font-size:.9rem}
.pasta-shape-art{aspect-ratio:4/3;background-color:#f7efdf;background-repeat:no-repeat}
.pasta-shape-art.short{background-image:url('images/market/short-shape-art.webp');background-size:400% 200%}
.pasta-shape-art.long,.pasta-shape-art.filled{background-image:url('images/market/long-filled-shape-art.webp');background-size:300% 300%}
.catalogue-group h2{font-size:clamp(1.55rem,3vw,2.45rem)}
@media(max-width:680px){.dough-guide,.catalogue-heading{grid-template-columns:1fr}.market-content .photo{height:auto;max-height:560px}.market-content .intro{padding:18px 5px}.pasta-shape-grid{grid-template-columns:repeat(auto-fit,minmax(135px,1fr))}}
</style>`;

const pastaDoughGuide = `
<div class="dough-guide" aria-label="Fresh pasta dough ingredients">
  <article><h2 lang="it">Pasta fresca all’uovo</h2><p><strong>Fresh egg pasta</strong></p><p>Soft wheat flour, durum wheat semolina, and eggs.</p></article>
  <article><h2 lang="it">Pasta fresca senza uova</h2><p><strong>Fresh egg-free pasta</strong></p><p>Durum wheat semolina and water.</p></article>
</div>
<p><strong>No additives in either dough.</strong> Both doughs contain wheat. Ask us which dough we’re using for a particular shape.</p>`;

/* ---------- PASTA SHOP ----------
   Rendered twice: the public page, and (o.preview) the delivery + cart
   preview that only a signed-in site manager is served (cart-preview.js). */
const withMarketJs = (html) => html.replace(/(<script src="js\/main\.js\?v=[^"]*"><\/script>)/, '$1\n  <script src="js/market.js?v=' + VERSION + '"></script>');
const shopPage = (o) => withMarketJs(page({
  slug: 'pasta-shop',
  active: 'pasta-shop',
  title: 'Pasta & Market | Il Mercato dei Ricordi — da Cecot, Edmonton',
  description: 'Shop fresh pasta, house sauces and Italian pantry favourites at Da Cecot on Whyte Avenue in Edmonton.',
  ogImage: IMG.product,
  schema: [
    breadcrumbSchema([{ slug: 'index', label: 'Home' }, { slug: 'pasta-shop', label: 'Pasta & Market' }])
  ],
  body: `${breadcrumb([{ slug: 'index', label: 'Home' }, { slug: 'pasta-shop', label: 'Pasta & Market' }])}

${marketContent(o)}
${o && o.preview ? CART_PREVIEW.cartHtml(cartConfig('market', 'preview')) : orderFormHtml() + (CART_LIVE ? CART_PREVIEW.cartHtml(cartConfig('market', 'live')) : '')}
    <section class="section section--olive" id="wholesale" aria-labelledby="shop-wholesale-h">
      <div class="container">
        <div class="text-center narrow reveal" style="margin-bottom:40px;">
          <span class="label">For Professional Kitchens</span>
          <h2 id="shop-wholesale-h">Wholesale &amp; restaurant supply.</h2>
          <p>Fresh pasta made for professional kitchens — fresh pasta, ravioli, cannelloni, lasagna sheets, and seasonal or custom filled pasta. Available for restaurants, cafés, caterers, and hospitality businesses throughout Edmonton.</p>
        </div>
        <form class="form reveal" data-formsubmit data-subject="Wholesale Inquiry — da Cecot Pasta Shop" aria-label="Wholesale information request" style="max-width:680px; margin:0 auto;">
          <input type="text" name="_honey" style="display:none" tabindex="-1" autocomplete="off">
          <div class="form-row">
            <div class="field"><label for="ws-business">Business Name *</label><input type="text" id="ws-business" name="business_name" required></div>
            <div class="field"><label for="ws-contact">Contact Name *</label><input type="text" id="ws-contact" name="contact_name" required></div>
          </div>
          <div class="form-row">
            <div class="field"><label for="ws-email">Email *</label><input type="email" id="ws-email" name="email" required></div>
            <div class="field"><label for="ws-phone">Phone Number *</label><input type="tel" id="ws-phone" name="phone" required></div>
          </div>
          <div class="form-row">
            <div class="field">
              <label for="ws-interest">Product Interest *</label>
              <select id="ws-interest" name="product_interest" required>
                <option value="">Select a product…</option>
                <option>Fresh Pasta</option>
                <option>Ravioli</option>
                <option>Cannelloni</option>
                <option>Lasagna Sheets</option>
                <option>Seasonal / Custom Filled Pasta</option>
                <option>Multiple Products</option>
              </select>
            </div>
            <div class="field">
              <label for="ws-volume">Estimated Weekly Volume *</label>
              <select id="ws-volume" name="weekly_volume" required>
                <option value="">Select a range…</option>
                <option>Under 10 kg</option>
                <option>10–25 kg</option>
                <option>25–50 kg</option>
                <option>50+ kg</option>
                <option>Not sure yet</option>
              </select>
            </div>
          </div>
          <div class="text-center"><button type="submit" class="btn btn--terra">Request Wholesale Information</button></div>
          <div class="form-success">Grazie! We'll be in touch within one business day to talk products, volume, and pricing.</div>
          <div class="form-error">Something went wrong — please email us at info@dacecotfood.com.</div>
        </form>
      </div>
    </section>

    <section class="fullbleed hero--parallax" style="background-image:url('${IMG.freshpasta}');" aria-label="Fresh handmade pasta at da Cecot, Edmonton">
      <div class="fullbleed__inner reveal">
        <p class="fullbleed__quote">"The same pasta we serve — now in your kitchen."</p>
        <div class="btn-wrap"><a ${BOOK_ATTRS} class="btn btn--green">Reserve a Table</a></div>
      </div>
    </section>

`
}));
pages.push(CART_LIVE ? CART_PREVIEW.toLive(shopPage(), VERSION) : shopPage());

/* The delivery + cart preview (Haruun, 2026-12-07): the same page with the
   delivery card on and a cart in place of the one-pasta form. Written as a
   module for lib/cms/handlers/preview.js to serve behind the site manager
   login, never as a public .html page. */
fs.mkdirSync(path.join(ROOT, 'lib', 'preview'), { recursive: true });
/* Pasta at Home and Lunch Delivery (preview-pages.js), the same way. */
[[PREVIEW_PAGES.home, 'home-page.js'], [PREVIEW_PAGES.lunch, 'lunch-page.js']].forEach(([p, file]) => {
  const html = page({ slug: p.slug, active: 'pasta-shop', title: p.title, description: p.title, body: p.body + CART_PREVIEW.cartHtml(cartConfig(p.shop, 'preview')) });
  fs.writeFileSync(path.join(ROOT, 'lib', 'preview', file),
    '/* GENERATED by .claude/build.js from .claude/preview-pages.js. Do not edit. */\nmodule.exports = ' + JSON.stringify(CART_PREVIEW.toPreview(html, VERSION)) + ';\n', 'utf8');
});
fs.writeFileSync(path.join(ROOT, 'lib', 'preview', 'shop-page.js'),
  ['/* GENERATED by .claude/build.js. Do not edit: the delivery + cart preview page. */',
    'module.exports = ' + JSON.stringify(CART_PREVIEW.toPreview(shopPage({ preview: true }), VERSION)) + ';',
    ''].join(String.fromCharCode(10)), 'utf8');

const marketCatalogues = [
  {
    slug: 'long-pasta', art: 'long', title: 'Long Pasta',
    photo: 'images/raw-pasta/tagliatelle.jpg', size: 'Fresh pasta · 250 g packs',
    groups: [
      ['Market selection', [
        ['Tagliatelle', 'Flat ribbons for ragù and hearty sauces.', 0],
        ['Spaghetti', 'Slender strands that pair well with tomato sauce.', 1],
        ['Bucatini', 'Thicker strands with a hollow centre.', 2]
      ]],
      ['Hand-cut · Pre-order', [['Pappardelle', 'Wide ribbons cut by hand.', 3]]]
    ]
  },
  {
    slug: 'short-pasta', art: 'short', title: 'Short Pasta',
    photo: 'images/raw-pasta/caserecce.jpg', size: 'Fresh pasta · 250 g packs',
    groups: [
      ['Market selection', [
        ['Rigatoni', 'Ridged tubes for chunky sauces.', 0],
        ['Radiatori', 'Ruffled ridges that catch sauce.', 1],
        ['Caserecce', 'Short folds with a groove down the middle.', 2],
        ['Fusilli', 'Spirals that hold sauce between the turns.', 3]
      ]],
      ['Specialty shapes · Pre-order', [
        ['Orecchiette', 'Small cups shaped like ears.', 4],
        ['Garganelli', 'Ridged tubes rolled on the diagonal.', 5],
        ['Busiate', 'Long corkscrews that pair well with pesto.', 6],
        ['Trofie', 'Slender twists with tapered ends.', 7]
      ]]
    ]
  },
  {
    slug: 'filled-pasta', art: 'filled', title: 'Ravioli &amp; Filled Pasta',
    photo: 'images/food/fresh-ravioli.jpg', size: 'Sold by the portion',
    groups: [
      ['Rotating market selection', [
        ['Balanzoni', 'Ricotta and spinach filling.', 4],
        ['Cappellacci', 'Hat-shaped pasta with pumpkin filling.', 5]
      ]],
      ['By pre-order', [
        ['Traditional tortellini', '150 g portion. Meat filling contains pork.', 6],
        ['Agnolotti del Plin', 'Small filled pasta with a pinched seam. Ask about the filling.', 7],
        ['Culurgiones', 'Braided filled pasta. Ask about the filling.', 8]
      ]]
    ]
  }
];

function pastaShapeCards(catalogue, shapes) {
  const columns = catalogue.art === 'short' ? 4 : 3;
  const rows = catalogue.art === 'short' ? 2 : 3;
  return shapes.map(([name, description, position]) => {
    const x = (position % columns) * 100 / (columns - 1);
    const y = Math.floor(position / columns) * 100 / (rows - 1);
    return `<article class="pasta-shape">
      <div class="pasta-shape-art ${catalogue.art}" aria-hidden="true" style="background-position:${x}% ${y}%"></div>
      <div><h3>${name}</h3><p>${description}</p></div>
    </article>`;
  }).join('');
}

for (const catalogue of marketCatalogues) {
  const groups = catalogue.groups.map(([title, shapes]) =>
    `<section class="catalogue-group"><h2>${title}</h2><div class="pasta-shape-grid">${pastaShapeCards(catalogue, shapes)}</div></section>`).join('');
  pages.push(page({
    slug: catalogue.slug,
    active: 'pasta-shop',
    title: `${catalogue.title} | Da Cecot Pasta &amp; Market`,
    description: 'Explore fresh pasta from Da Cecot’s pastificio on Whyte Avenue in Edmonton.',
    ogImage: catalogue.photo,
    body: `${marketStyles}
<div class="market-content"><section class="market-section">
<p><a href="pasta-shop.html#shop">← Back to Our Pasta Shapes</a></p>
<div class="catalogue-heading"><div><h1>${catalogue.title}</h1><p class="size">${catalogue.size}</p></div>
<img class="market-catalogue-photo" src="${catalogue.photo}" alt="Fresh pasta from Da Cecot"></div>
${pastaDoughGuide}
${groups}
<a class="market-button" href="mailto:inquiries@dacecotfood.com?subject=Pasta%20Market%20Inquiry">Ask about availability</a>
</section></div>`
  }));
}

/* ---------- PARTNERSHIPS ---------- */
pages.push(page({
  slug: 'partnerships',
  active: 'partnerships',
  title: 'Wholesale & Retail Pasta Partnerships | da Cecot, Edmonton',
  description: "Bring da Cecot's handcrafted pasta, sauces & lasagna to your menu or shelves. Wholesale & retail partnerships for Edmonton restaurants, hotels & retailers.",
  ogImage: IMG.freshpasta,
  schema: [
    breadcrumbSchema([{ slug: 'index', label: 'Home' }, { slug: 'partnerships', label: 'Partnerships' }])
  ],
  body: `${breadcrumb([{ slug: 'index', label: 'Home' }, { slug: 'partnerships', label: 'Wholesale & Retail Partnerships' }])}

    <section class="hero hero--page hero--dark hero--parallax" style="background-image:url('${IMG.partnerbg}');" aria-labelledby="part-h1">
      <div class="hero__inner reveal">
        <span class="label">Wholesale &amp; Retail Partnerships</span>
        <h1 id="part-h1">Handcrafted pasta, ready for your menu and your shelves.</h1>
      </div>
    </section>

    <section class="section section--olive" aria-labelledby="part-intro-h">
      <div class="container text-center narrow reveal">
        <h2 id="part-intro-h" class="sr-only">Wholesale &amp; retail overview</h2>
        <p class="lead">Our wholesale and retail program brings the same fresh, handmade pasta we serve every day to restaurants, hotels, and retailers across the Edmonton region. Real ingredients, authentic craft, and the flexibility to fit your kitchen or your storefront.</p>
      </div>
    </section>

    <section class="section section--cream" aria-labelledby="offer-h">
      <div class="container">
        <div class="text-center reveal" style="margin-bottom:56px;"><h2 id="offer-h">What We Offer</h2></div>
        <div class="feature-grid reveal">
          <article class="feature-card">
            ${img(IMG.freshpasta, 'Fresh handmade wholesale pasta from da Cecot')}
            <h3>Fresh Pasta*</h3>
            <p>Egg-based, vegan, and gluten-free options — all made by hand with the texture and bite that sets fresh pasta apart.</p>
          </article>
          <article class="feature-card">
            ${img(IMG.sauce, 'Fresh Italian sauces made with local ingredients')}
            <h3>Sauces</h3>
            <p>Our signature Italian classics, slow-cooked with fresh local ingredients and ready to elevate any plate.</p>
          </article>
          <article class="feature-card">
            ${img(IMG.lasagna, 'Heat-and-serve lasagna trays from da Cecot')}
            <h3>Lasagna Trays</h3>
            <p>Layered by hand in multiple flavours — simple to heat and serve, perfect for kitchens and retail freezers alike.</p>
          </article>
        </div>
        <p class="text-center" style="margin-top:40px; font-size:0.9rem; opacity:0.75;">*Restaurant Pastas are designed and produced to professional kitchen standards.</p>
      </div>
    </section>

    <section class="section section--olive" aria-labelledby="why-h">
      <div class="container text-center narrow reveal">
        <h2 id="why-h">Why Partner With Us?</h2>
        <p style="font-family:var(--serif); font-style:italic; color:var(--gold); font-size:1.2rem; margin:24px 0;">Authentic craft &nbsp;·&nbsp; Local ingredients &nbsp;·&nbsp; Flexible options &nbsp;·&nbsp; Reliable supply</p>
        <p>For us, pasta is a craft — an art passed down and perfected. We bring deep knowledge, genuine dedication, and a commitment to quality to every order. When you partner with da Cecot, you're offering your customers something truly handmade.</p>
      </div>
    </section>

    <section class="section section--cream" aria-labelledby="part-cta-h">
      <div class="container text-center narrow reveal">
        <h2 id="part-cta-h" class="sr-only">Inquire about partnership</h2>
        <p class="lead">Ready to talk? Reach out for wholesale pricing, to request samples, or to start a partnership. We'd love to find the right fit for your business.</p>
        ${cta('visit-us.html', 'Inquire', 'terra')}
      </div>
    </section>`
}));

module.exports = { pages, page, breadcrumb, breadcrumbSchema, faqBlock, faqSchema, cta, img, restaurantSchema, IMG, BASE, EXPERIENCE_PAGES, ROOT, fs, path };

/* the experiences pages are appended from build-experiences.js to keep files readable */
require('./build-experiences.js');
