/* ============================================================
   da Cecot — tests that read the GENERATED PAGES, not the generator.

   Everything else in test/ checks a module in isolation. That is not enough
   here: the three things this suite guards (menus showing "coming soon", a
   Sunday marked fully booked, a day the restaurant is closed) are only real if
   they survive the build and land in the HTML a guest is actually served. A
   module that returns the right value into a page that never prints it is the
   exact failure this file exists to catch.

   So it runs the real build and then reads the real .html files.

   Plain node — no test framework, no dependencies. Run: npm test
   ============================================================ */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const content = require('../lib/cms/content');
const hours = require('../lib/cms/hours');
const schedule = require('../lib/classes/schedule');

let passed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; }
  catch (e) { failures.push({ name, message: e && e.message }); }
}

// Build first — the assertions below are about the artifact, so it has to exist
// and be current. Anything the build prints on failure comes straight through.
execFileSync(process.execPath, [path.join('.claude', 'build.js')], { cwd: ROOT, stdio: 'pipe' });

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const menu = read('menu.html');
const classes = read('sunday-pasta-classes.html');
const reservations = read('reservations.html');
const pastaShop = read('pasta-shop.html');

const count = (hay, needle) => hay.split(needle).length - 1;



// The JSON the pickers read, pulled back out of the page.
function embedded(html, id) {
  const m = new RegExp('<script id="' + id + '" type="application/json">([\\s\\S]*?)</script>').exec(html);
  assert.ok(m, 'no #' + id + ' block in the page — the picker has nothing to read');
  return JSON.parse(m[1]);
}

// Every date pill on a page, as raw <label>…</label> strings.
function pills(html) {
  return html.match(/<label class="date-pill[\s\S]*?<\/label>/g) || [];
}

/* ---------------------------------------------------------------
   menu.html — six named slots, menus as text with prices, PDFs real
   --------------------------------------------------------------- */
const MENU = require('../.claude/menu-data');
const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const money = (n) => '$' + (Number.isInteger(n) ? String(n) : n.toFixed(2));
const EVERY_PAGE_FOR_CLAIMS = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));
const ldBlocks = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));

// Erika's six (2026-12-01), with Coffee split out of Drinks into its own card
// (Haruun, 2026-12-01: "two cards for drinks and one for coffee").
test('the menu page shows the menus Erika named, in her order, with Coffee its own card', () => {
  const names = [...menu.matchAll(/<div class="menu-slot[^"]*">\s*<h3>([^<]+)<\/h3>/g)].map((m) => m[1]);
  assert.deepStrictEqual(names, ['Pasta Menu', 'Drinks Menu', 'Coffee Menu', 'Dessert Menu', 'Appetizer Menu', 'Food Menu', 'Holiday Menu']);
});

test('every menu PDF the page links exists, and a coming-soon menu links nothing', () => {
  const pdfs = [...menu.matchAll(/href="(menus\/[^"]+\.pdf)"/g)].map((m) => m[1]);
  assert.ok(pdfs.length >= 4, 'expected the Pasta, Appetizer, Drinks and Coffee PDFs, found ' + pdfs.length);
  pdfs.forEach((p) => assert.ok(fs.existsSync(path.join(ROOT, p)), p + ' is linked but not in /menus'));
  const soon = menu.match(/<div class="menu-slot menu-slot--soon">[\s\S]*?<\/div>/g) || [];
  assert.ok(soon.length >= 1, 'no coming-soon slot found');
  soon.forEach((s) => {
    assert.ok(!/href=/.test(s), 'a coming-soon menu links somewhere: ' + s.slice(0, 120));
    assert.ok(s.includes('>Coming soon</span>'), 'a menu with nothing to show does not say Coming soon');
  });
});

test('every price on the menu page is the price in menu-data.js', () => {
  MENU.boards.forEach((b) => {
    const m = new RegExp('<section class="section section--\\w+" id="' + b.id + '"[\\s\\S]*?</section>').exec(menu);
    assert.ok(m, 'the ' + b.name + ' is not on the page');
    const lis = m[0].match(/<li class="menu-item(?: [^"]*)?">[\s\S]*?<\/li>/g) || [];
    const items = b.sections.flatMap((s) => s.items);
    assert.strictEqual(lis.length, items.length, b.name + ': ' + items.length + ' items in the data, ' + lis.length + ' on the page');
    items.forEach((it, n) => {
      assert.ok(lis[n].includes('>' + escHtml(it.name) + '<'), b.name + ' item ' + n + ' should be ' + it.name);
      const want = (it.prices ? it.prices.map((p) => money(p.price)) : [money(it.price)]).map((v) => v.slice(1)); // printed like the PDFs, no $
      const got = [...lis[n].matchAll(/class="menu-item__price">([^<]+)</g)].map((x) => x[1]);
      assert.deepStrictEqual(got, want, it.name + ' shows ' + got.join('/') + ', data says ' + want.join('/'));
    });
  });
});

test('the schema.org Menu that search engines read carries the same items and prices', () => {
  const menus = ldBlocks(menu).filter((s) => s['@type'] === 'Menu');
  assert.strictEqual(menus.length, MENU.boards.length, 'expected one Menu block per board');
  MENU.boards.forEach((b, i) => {
    const flat = menus[i].hasMenuSection.flatMap((s) => s.hasMenuItem);
    const items = b.sections.flatMap((s) => s.items);
    assert.deepStrictEqual(flat.map((x) => x.name), items.map((x) => x.name), b.name + ' JSON-LD items differ');
    flat.forEach((x, n) => {
      const offers = [].concat(x.offers);
      const want = items[n].prices ? items[n].prices.map((p) => p.price) : [items[n].price];
      assert.deepStrictEqual(offers.map((o) => Number(o.price)), want, x.name + ' JSON-LD price differs');
      offers.forEach((o) => assert.strictEqual(o.priceCurrency, 'CAD'));
    });
  });
});

test('no page claims a gluten-free menu (there is gluten-free pasta, not a menu)', () => {
  EVERY_PAGE_FOR_CLAIMS.forEach((f) => assert.ok(!/gluten-free menu/i.test(read(f).replace(/separate gluten-free menu/gi, '')), f + ' claims a gluten-free menu'));
});

test('the Ravioli Atelier is gone from the site', () => {
  EVERY_PAGE_FOR_CLAIMS.forEach((f) => assert.strictEqual(count(read(f), 'Atelier'), 0, f + ' still mentions the Ravioli Atelier'));
});

test('the menu FAQ Google reads is also on the page for guests', () => {
  const faq = ldBlocks(menu).find((s) => s['@type'] === 'FAQPage');
  assert.ok(faq && faq.mainEntity.length >= 4, 'menu FAQPage JSON-LD missing or thin');
  faq.mainEntity.forEach((q) => assert.ok(menu.includes('<button class="faq-q" aria-expanded="false">' + q.name + '</button>'),
    'FAQ "' + q.name + '" is in the schema but not on the page'));
  assert.strictEqual(count(menu, 'the latest menu opens instantly'), 0, 'the old FAQ answer survived');
});

test('the Holiday menu goes to the Christmas and New Year menus on Pasta & Market', () => {
  assert.ok(/<h3>Holiday Menu<\/h3>[\s\S]{0,400}href="pasta-shop\.html#holidays"/.test(menu), 'Holiday Menu does not link pasta-shop.html#holidays');
  assert.ok(/id="holidays"/.test(pastaShop), 'pasta-shop.html has no #holidays section to land on');
});

/* ---------------------------------------------------------------
   sunday-pasta-classes.html — a full Sunday is visibly sold out
   --------------------------------------------------------------- */

/* ---------------------------------------------------------------
   sunday-pasta-classes.html — the page quotes the price the till charges

   Prices live in lib/orders/submission.js and the generator interpolates them.
   These assertions are what stop someone "fixing" a price by retyping it into
   the copy, leaving the page and the recorded amount disagreeing.
   --------------------------------------------------------------- */

const PRICES = require('../lib/orders/submission');
const asMoney = (cents) => '$' + (cents / 100).toFixed(2).replace(/.00$/, '');

test('the page quotes the same prices the store records', () => {
  const sunday = asMoney(PRICES.CLASS_PRICE_CENTS);
  const drop = asMoney(PRICES.DROP_IN_PRICE_CENTS);
  assert.ok(classes.indexOf(sunday + ' per guest') > -1, 'the Sunday price (' + sunday + ') is not on the page');
  assert.ok(classes.indexOf(drop + ' per person') > -1, 'the drop-in price (' + drop + ') is not on the page');
  assert.notStrictEqual(sunday, drop, 'the two classes must not quote the same price');
});

test('the drop-in is never described as free', () => {
  // It was, for as long as it had no price. Those three phrases are the ones
  // that were on the page and in the experiences hub card.
  ['No payment needed', 'no booking fee', 'No fee, no experience'].forEach((claim) => {
    assert.strictEqual(count(classes, claim), 0, 'the classes page still says "' + claim + '"');
    assert.strictEqual(count(read('experiences.html'), claim), 0, 'the experiences page still says "' + claim + '"');
  });
});

test('the price Google is shown matches the price charged', () => {
  // The Event JSON-LD carries an offer price; a stale one is served as a
  // search result long after the page itself is right.
  const m = /"offers":{[^}]*"price":"([0-9.]+)"/.exec(classes);
  assert.ok(m, 'no offer price in the class Event schema');
  assert.strictEqual(m[1], String(PRICES.CLASS_PRICE_CENTS / 100),
    'the structured-data price disagrees with what the store charges');
});

const scheduled = schedule.fromContent(content);
const fullOnPage = scheduled.filter((d) => d.full && classes.indexOf(d.label) > -1);

test('the fully-booked Sundays configured in the CMS reached the page', () => {
  const configured = content.list('classFullDates')
    .filter((d) => scheduled.some((s) => schedule.sameDay(s.label, d) && s.full));
  assert.strictEqual(fullOnPage.length, configured.length,
    configured.length + ' Sundays are marked full in the CMS but ' + fullOnPage.length + ' render that way');
});

// Thursday drop-in (Haruun, 2026-12-01): only the dates Erika lists, nothing
// generated; Dec 3, 10, 17 now, off Dec 24 onward and through February.
test('drop-in pills are exactly the listed upcoming dates, and none Dec 24 – Feb', () => {
  const R = require('../lib/orders/reservations');
  const values = [...classes.matchAll(/name="drop_in_date" value="([^"]+)"/g)].map((m) => m[1]);
  const isos = values.map((v) => R.parseDate(v));
  const today = R.todayISO();
  const listed = [...new Set(content.list('dropInDates').map((d) => R.parseDate(d)).filter((d) => d && d >= today))].sort();
  assert.deepStrictEqual(isos, listed, 'page pills ' + JSON.stringify(isos) + ' are not the listed dates ' + JSON.stringify(listed));
  assert.ok(!isos.some((x) => x >= '2026-12-24' && x < '2027-03-01'), 'a drop-in date between Dec 24 and Feb is on the page');
  ['2026-12-03', '2026-12-10', '2026-12-17'].filter((iso) => iso >= today)
    .forEach((iso) => assert.ok(isos.includes(iso), iso + ' should be bookable but has no pill'));
  const none = /<p class="dropin-none" data-dropin-none( hidden)?>New drop-in dates are coming soon/.exec(classes);
  assert.ok(none, 'no "new drop-in dates coming soon" line on the page');
  const booking = /<div class="booking"[^>]*data-dropin-booking>/.exec(classes);
  assert.ok(booking, 'drop-in booking card not marked');
  assert.strictEqual(!!none[1], isos.length > 0, 'the coming-soon line must show exactly when there are no dates');
  assert.strictEqual(/ hidden/.test(booking[0]), isos.length === 0, 'the form must hide exactly when there are no dates');
  const js = read('js/main.js');
  assert.ok(/\[data-dropin-booking\][^]*dropBooking\.hidden = true[^]*none\.hidden = false/.test(js), 'main.js no longer swaps in the coming-soon line once every date has passed');
});

test('Sunday class box: "not recommended for kids", no longer "Adults only (18+)"', () => {
  assert.ok(classes.indexOf('Adults only (18+)') < 0, 'still says Adults only (18+)');
  assert.ok(/Not recommended for kids — families, <a href="mailto:inquiries@dacecotfood\.com[^"]*">ask about a Sunday lunch class<\/a>/.test(classes), 'softened kids line missing');
});

// Kids (Haruun, 2026-12-01): evening classes not recommended for kids; families
// email inquiries@ for a Sunday lunch class. Under BOTH booking intros + FAQ.
test('kids: Sunday not recommended (family lunch via inquiries@), Thursday welcome with parents', () => {
  const MAIL = 'mailto:inquiries@dacecotfood.com';
  const sunday = classes.slice(classes.indexOf('id="spc-book-h"'), classes.indexOf('data-subject="Sunday Pasta Class Booking'));
  const thursday = classes.slice(classes.indexOf('id="drop-how-h"'), classes.indexOf('data-subject="Pasta Drop-In Reservation'));
  assert.ok(sunday.length > 0 && thursday.length > 0, 'booking sections not found');
  assert.ok(/class="family-note"[^]*Sunday evening class is not recommended for kids[^]*Sunday lunch pasta class/.test(sunday), 'Sunday intro has no kids note');
  assert.ok(sunday.indexOf(MAIL) > -1, 'Sunday kids note does not link inquiries@');
  assert.ok(/Kids are welcome at the Thursday drop-in with their parents/.test(thursday), 'Thursday intro does not welcome kids');
  assert.ok(!/not recommended for kids/.test(thursday), 'Thursday drop-in still says not recommended for kids');
  const faq = ldBlocks(classes).find((b) => b['@type'] === 'FAQPage');
  assert.ok(faq, 'no FAQPage schema on the classes page');
  const kids = faq.mainEntity.find((q) => /kids/i.test(q.name));
  assert.ok(kids, 'no kids question in the FAQ schema');
  const t = kids.acceptedAnswer.text;
  assert.ok(/inquiries@dacecotfood\.com/.test(t) && /Sunday lunch/.test(t), 'FAQ kids answer lacks the family lunch class');
  assert.ok(/welcome at the Thursday drop-in with their parents/.test(t), 'FAQ kids answer does not welcome kids on Thursday');
  const ev = ldBlocks(classes).find((b) => b['@type'] === 'Event' && /Sunday/.test(b.name));
  assert.ok(ev && JSON.stringify(ev).indexOf('"startTime":"17:00"') > -1, 'Sunday class schema should start at 17:00 (the class is 5–9 PM)');
});

// What the Sunday price includes (Haruun, 2026-12-01). Protein only through
// 2026-12-31: in the built page while today is on or before that, and removed
// by main.js after it. The no-protein build is checked with a moved clock below.
const PROTEIN = 'Through December 31, 2026, a protein is included with your pasta.';
const includedChecks = (html, label, wantProtein) => {
  const faq = ldBlocks(html).find((b) => b['@type'] === 'FAQPage');
  const q = faq && faq.mainEntity.find((x) => /What is included/.test(x.name));
  assert.ok(q, label + ': no "What is included" FAQ in the schema');
  const t = q.acceptedAnswer.text;
  const price = asMoney(PRICES.CLASS_PRICE_CENTS);
  [price + ' Sunday class', 'welcome glass of prosecco', 'an apron to use', 'appetizer board shared family style', 'cooked and served to you for dinner', 'Dessert is not included.']
    .forEach((w) => assert.ok(t.indexOf(w) > -1, label + ': FAQ schema answer is missing "' + w + '"'));
  assert.strictEqual(t.indexOf(PROTEIN) > -1, wantProtein, label + ': FAQ schema protein line should be ' + (wantProtein ? 'there' : 'gone'));
  const vis = html.indexOf('>What is included in a pasta class?</button>');
  const ans = html.slice(vis, html.indexOf('</div></div>', vis));
  assert.ok(ans.indexOf('welcome glass of prosecco') > -1 && ans.indexOf('Dessert is not included.') > -1, label + ': visible answer is missing items');
  assert.strictEqual(ans.indexOf('<span data-show-until="2026-12-31">' + PROTEIN + '</span>') > -1, wantProtein, label + ': visible protein line (with its end date) should be ' + (wantProtein ? 'there' : 'gone'));
};
test('"What is included": prosecco, board, pasta dinner, no dessert; protein through Dec 31', () => {
  const R = require('../lib/orders/reservations');
  includedChecks(classes, 'today', R.todayISO() <= '2026-12-31');
  assert.ok(/\[data-show-until\][^]*today > until[^]*removeChild/.test(read('js/main.js')), 'main.js no longer removes [data-show-until] text after its day');
});

// Haruun, 2026-12-01: Sunday class is 5–9 PM; no recipes are handed out; the
// "closed first Sunday" wording only while that rule is switched on.
test('Sunday class: 5–9 PM everywhere, no recipe hand-out claim', () => {
  assert.ok(classes.indexOf('8:30') < 0, 'the classes page still says 8:30');
  ['api/send.js', 'lib/orders/mailer.js'].forEach((f) => assert.ok(read(f).indexOf('8:30') < 0, f + ' still tells guests the class ends at 8:30'));
  assert.ok(classes.indexOf('5:00 – 9:00 PM') > -1 && /Sunday classes \([^)]*5–9 PM\)/.test(classes), 'the classes page does not say 5–9 PM');
  assert.ok(/Sunday Pasta Classes<\/th>\s*<td>5 – 9 PM<\/td>/.test(read('visit-us.html')), 'Visit Us class row is not 5 – 9 PM');
  assert.ok(!/recipes? (to take home|you take home|handed out)|take (the )?recipes? home/i.test(classes), 'the classes page promises recipes to take home');
});
test('"closed the first Sunday" shows only when the rule is on, and never beside a first-Sunday pill', () => {
  const on = content.bool('firstSundayClosed');
  const says = /closed the first Sunday/i.test(classes);
  assert.strictEqual(says, on, 'page ' + (says ? 'says' : 'does not say') + ' closed first Sundays while the rule is ' + (on ? 'on' : 'off'));
  const R = require('../lib/orders/reservations');
  const firstSundayPill = [...classes.matchAll(/name="class_date" value="([^"]+)"/g)]
    .map((m) => R.parseDate(m[1])).some((iso) => iso && Number(iso.slice(8)) <= 7);
  assert.ok(!(says && firstSundayPill), 'the page says first Sundays are closed but offers one');
});
test('a build dated January 1, 2027 has no protein line', () => {
  const os = require('os');
  const when = Date.UTC(2027, 0, 1, 20); // 1 PM Edmonton
  const pre = path.join(os.tmpdir(), 'dacecot-clock-protein-' + process.pid + '.js');
  fs.writeFileSync(pre, 'const R=Date,T=' + when + ';global.Date=class extends R{constructor(...a){a.length?super(...a):super(T)}static now(){return T}};');
  try {
    execFileSync(process.execPath, ['-r', pre, path.join('.claude', 'build.js')], { cwd: ROOT, stdio: 'pipe' });
    includedChecks(read('sunday-pasta-classes.html'), 'Jan 1 build', false);
  } finally {
    fs.unlinkSync(pre);
    execFileSync(process.execPath, [path.join('.claude', 'build.js')], { cwd: ROOT, stdio: 'pipe' });
  }
});

test('each full Sunday renders disabled, flagged and labelled', () => {
  const all = pills(classes);
  assert.ok(all.length > 0, 'no date pills on the classes page at all');
  fullOnPage.forEach((d) => {
    const mine = all.filter((p) => p.indexOf('value="' + d.label + '"') > -1);
    assert.ok(mine.length > 0, 'no pill for ' + d.label);
    mine.forEach((p) => {
      assert.ok(p.indexOf(' disabled') > -1, d.label + ' is marked full but its pill is still selectable');
      assert.ok(p.indexOf('data-sold-out="1"') > -1, d.label + ' is missing the flag main.js looks for');
      assert.ok(p.indexOf('Fully booked') > -1, d.label + ' does not say "Fully booked" to the guest');
    });
  });
});

test('Sundays that are NOT full stay bookable', () => {
  // The control. A generator that disabled every pill would pass the test above.
  const fullLabels = fullOnPage.map((d) => d.label);
  // Truly-open pills only: neither full (sold out) nor closed (past the booking
  // cutoff). Both are legitimately disabled; the control is the rest.
  const open = pills(classes).filter((p) =>
    !fullLabels.some((l) => p.indexOf('value="' + l + '"') > -1) &&
    p.indexOf('data-closed="1"') === -1 &&
    p.indexOf('data-sold-out="1"') === -1);
  assert.ok(open.length > 0, 'every single date pill is disabled — nobody can book anything');
  open.forEach((p) => {
    assert.strictEqual(p.indexOf(' disabled'), -1, 'an open date was rendered disabled: ' + p.slice(0, 120));
  });
});

test('the "pick a date" requirement sits on a pill that can be picked', () => {
  // required on a disabled radio cannot be satisfied, so the requirement would
  // silently vanish — and a booking with no date reaches the kitchen.
  const first = pills(classes).filter((p) => p.indexOf('name="class_date"') > -1);
  const required = first.filter((p) => p.indexOf(' required') > -1);
  assert.strictEqual(required.length, 1, 'expected exactly one required 1st-choice pill, found ' + required.length);
  assert.strictEqual(required[0].indexOf(' disabled'), -1, 'the required pill is disabled');
});

/* ---------------------------------------------------------------
   Table bookings go to OpenTable (Erika, 2026-11-02)

   The URL below is copied from Erika's email, not read from content.json, so a
   wrong or emptied reservationUrl fails here instead of shipping. Every
   booking button on every page must land on it, the old in-house form must be
   gone from the Reserve page, and guests who booked here before the switch
   must still be told their booking stands.
   --------------------------------------------------------------- */

const OPENTABLE_URL = 'https://www.opentable.ca/r/da-cecot-pastificio-and-italian-comfort-food-reservations-edmonton?restref=1561456&lang=en-CA&ot_source=Restaurant%20website';
const BOOKING_LABELS = ['Reserve a Table', 'Book a Reservation', 'Reserve on OpenTable'];
const PUBLIC_PAGES = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html') && f !== 'cancel-reservation.html');

// Every <a> on a page whose text is one of the booking labels, as { href, tag }.
function bookingLinks(html) {
  const out = [];
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(html))) {
    if (BOOKING_LABELS.indexOf(m[2].trim()) === -1) continue;
    const h = /href="([^"]*)"/.exec(m[1]);
    out.push({ href: h ? h[1].replace(/&amp;/g, '&') : '', tag: m[0] });
  }
  return out;
}

test('every booking button on every page goes to the OpenTable page', () => {
  let total = 0;
  PUBLIC_PAGES.forEach((f) => {
    bookingLinks(read(f)).forEach((l) => {
      total++;
      assert.strictEqual(l.href, OPENTABLE_URL, f + ' has a booking button going somewhere else: ' + l.tag);
      assert.ok(/target="_blank"/.test(l.tag) && /rel="noopener"/.test(l.tag), f + ' opens OpenTable without target/rel: ' + l.tag);
    });
  });
  // The footer and the mobile drawer alone put two on every page.
  assert.ok(total >= PUBLIC_PAGES.length * 2, 'only ' + total + ' booking buttons found across ' + PUBLIC_PAGES.length + ' pages');
});

test('the home page and the Reserve page each have their own OpenTable button', () => {
  const home = bookingLinks(read('index.html')).filter((l) => /class="btn btn--/.test(l.tag));
  const res = bookingLinks(reservations).filter((l) => /Reserve on OpenTable/.test(l.tag));
  assert.ok(home.length >= 1, 'no Reserve a Table button in the home page body');
  assert.strictEqual(res.length, 1, 'the Reserve page has no Reserve on OpenTable button');
});

test('the old in-house table form is gone from the Reserve page', () => {
  assert.strictEqual(reservations.indexOf('data-subject="Table Reservation'), -1, 'the Reserve page still posts table bookings to /api/send');
  assert.strictEqual(reservations.indexOf('name="reservation_date"'), -1, 'the Reserve page still has a reservation date field');
  assert.strictEqual(reservations.indexOf('id="service-hours"'), -1, 'the Reserve page still embeds the table time picker');
});

test('guests who already booked here are told their booking stands', () => {
  assert.ok(/Already booked with us\?<\/strong> Your reservation still stands/.test(reservations), 'no word for existing bookings on the Reserve page');
  const at = reservations.indexOf('Already booked with us?');
  assert.ok(reservations.slice(at, at + 600).indexOf('href="tel:') > -1, 'existing guests are given no number to call');
});

test('the cancel page for existing bookings is still served', () => {
  assert.ok(read('cancel-reservation.html').length > 0, 'cancel-reservation.html is empty');
  assert.ok(read('js/main.js').indexOf('Cancel a reservation (link from the confirmation email)') > -1,
    'the cancel flow the confirmation emails link to is gone from main.js');
});

/* ---------------------------------------------------------------
   pasta-shop.html — email pre-orders
   --------------------------------------------------------------- */

const closed = hours.closedDates(content);

test('the market page directs pre-orders to email and omits the retired pickup picker', () => {
  assert.ok(pastaShop.includes('mailto:inquiries@dacecotfood.com'));
  assert.ok(!pastaShop.includes('id="pickup-hours"'));
  assert.ok(!pastaShop.includes('data-order-modal'));
});

/* ---------------------------------------------------------------
   The "closed today" banner — the half of a closure a guest can SEE

   A closure blocks the two pickers, which a guest who never opens one never
   meets. The banner is the only line that says the doors are shut, so these
   assertions are about the bytes on the page, on every page, and about it
   saying so ONLY on the day it should.
   --------------------------------------------------------------- */

// "Today" on the restaurant's clock — the same question the generator asked.
const todayEdmonton = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Edmonton', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(new Date());
const shutToday = closed.indexOf(todayEdmonton) > -1;

const EVERY_PAGE = ['index.html', 'menu.html', 'visit-us.html', 'reservations.html', 'pasta-shop.html', 'sunday-pasta-classes.html', 'our-story.html'];

test('every page carries the closure list and the banner element', () => {
  EVERY_PAGE.forEach((f) => {
    const html = read(f);
    assert.deepStrictEqual(embedded(html, 'site-closures').closed, closed,
      f + ' ships a different closure list than the CMS holds');
    assert.ok(html.indexOf('id="site-closure"') > -1,
      f + ' has no banner element, so main.js has nothing to reveal tomorrow');
  });
});

test('the banner is visible exactly on a closed day, and hidden otherwise', () => {
  EVERY_PAGE.forEach((f) => {
    const html = read(f);
    const m = /<div class="site-banner site-banner--closed" id="site-closure"([\s\S]*?)>/.exec(html);
    assert.ok(m, f + ' is missing the closure banner');
    const hidden = m[1].indexOf(' hidden') > -1;
    assert.strictEqual(hidden, !shutToday,
      shutToday
        ? f + ' hides the closure notice on a day the restaurant is closed'
        : f + ' ships a visible "we are closed" banner on an open day');
  });
});

test('a closure reason reaches the page it was written for, and no other day', () => {
  const reasons = hours.closureReasons(content);
  const cfg = embedded(read('index.html'), 'site-closures');
  assert.deepStrictEqual(cfg.reasons || {}, reasons,
    'the page ships a different set of reasons than the CMS holds');
  Object.keys(cfg.reasons || {}).forEach((iso) => {
    assert.ok(closed.indexOf(iso) > -1, iso + ' has a reason but is not a closed day');
  });
  if (shutToday && reasons[todayEdmonton]) {
    assert.ok(read('index.html').indexOf('for ' + reasons[todayEdmonton] + '.') > -1,
      'today’s closure has a reason that never made it into the banner');
  }
});

test('on a closed day the banner names the day, and the announcement stands down', () => {
  if (!shutToday) {
    // Open day: the notice must carry no leftover sentence to flash on load.
    assert.ok(read('index.html').indexOf('<span class="site-closure-text"></span>') > -1,
      'the hidden banner was built with text in it — it would flash before main.js hides it');
    return;
  }
  const html = read('index.html');
  assert.ok(html.indexOf('We’re closed today (' + hours.closureLabel(todayEdmonton) + ')') > -1,
    'the banner does not name today — a guest cannot tell which day is meant');
  const ann = /<div class="site-banner" id="site-announcement"([\s\S]*?)>/.exec(html);
  if (ann) {
    assert.ok(ann[1].indexOf(' hidden') > -1,
      'the standing announcement is still showing under a "we are closed" notice');
  }
});

test('each configured closure is literally present in the pickup page', () => {
  // deepStrictEqual above compares what we parsed back; this compares the bytes
  // actually served, so an empty list can never quietly satisfy both.
  closed.forEach((iso) => {
    assert.ok(pastaShop.indexOf(iso) > -1, iso + ' is missing from pasta-shop.html');
  });
  if (!closed.length) {
    assert.ok(pastaShop.indexOf('"closed":[]') > -1, 'no closures configured, so the page should carry an empty list');
  }
});

/* ---------------------------------------------------------------
   Gift Cards page — Erika's handoff, checked against what is served.
   Expectations are written out here (not read back from lib/giftcards.js)
   wherever the page could otherwise agree with itself.
   --------------------------------------------------------------- */
const gifts = read('gift-cards.html');
const GIFT = require('../lib/giftcards');
const cardsOnPage = () => gifts.split('<article class="gift-card"').slice(1);

test('the seven ready gift cards are on the page; the two held ones are not', () => {
  const slugs = (gifts.match(/data-gift-card="([^"]+)"/g) || []).map((m) => m.slice(16, -1));
  assert.deepStrictEqual(slugs, ['gift-for-your-table', 'one-bag-fresh-pasta', 'pasta-and-sauce',
    'happy-pasta-birthday', 'pasta-for-two-anniversary', 'the-pasta-pantry', 'pasta-con-erika']);
  assert.strictEqual(gifts.indexOf('Dinner at Da Cecot'), -1, 'held until the artwork is fixed');
  assert.strictEqual(gifts.indexOf('Sunday Pasta Class'), -1, 'held until the artwork is fixed');
});

test('every way to buy goes to the one verified Square gift page', () => {
  assert.strictEqual(GIFT.SQUARE_GIFT_URL, 'https://app.squareup.com/gift/ML1Z8KZJ63H3K/order');
  const hrefs = (gifts.match(/href="https:\/\/app\.squareup\.com[^"]*"/g) || []);
  assert.ok(hrefs.length >= 4, 'flexible cards + the dialog all link to Square: ' + hrefs.length);
  hrefs.forEach((h) => assert.strictEqual(h, 'href="' + GIFT.SQUARE_GIFT_URL + '"', 'an invented Square link: ' + h));
});

test('every fixed card tells the guest the exact amount before Square', () => {
  const expected = {
    'one-bag-fresh-pasta': '$10', 'pasta-and-sauce': '$25', 'the-pasta-pantry': '$50',
    'pasta-con-erika': '$45 for one · $90 for two'
  };
  cardsOnPage().forEach((html) => {
    const slug = /data-gift-card="([^"]+)"/.exec(html)[1];
    if (!expected[slug]) {
      assert.ok(/data-gift-go/.test(html), slug + ' is flexible and should go straight to Square');
      return;
    }
    assert.ok(html.indexOf('data-gift-exact="' + expected[slug] + '"') > -1, slug + ': dialog amount wrong');
    assert.strictEqual(html.indexOf('gift-card__amount'), -1, slug + ': the separate amount box was removed (Haruun, 2026-10-02)');
  });
  assert.ok(/<dialog[^>]*data-gift-dialog/.test(gifts), 'the exact-amount dialog is missing');
});

test('Pasta con Erika is the drop-in price, not a retyped number', () => {
  assert.strictEqual(PRICES.DROP_IN_PRICE_CENTS, 4500, 'if the drop-in price changes, the gift card must follow it');
  assert.ok(gifts.indexOf('$45 per guest') > -1);
});

test('no per-package pasta price on the gift card page (Haruun, 2026-10-02)', () => {
  assert.strictEqual(gifts.indexOf('9.95'), -1, 'a shop price in gift-card copy goes stale the day the price changes');
});

test('every card has real alt text and an image that exists', () => {
  cardsOnPage().forEach((html) => {
    const img = /<img src="([^"]+)"[^>]*alt="([^"]*)"/.exec(html);
    assert.ok(img, 'card without an image');
    assert.ok(img[2].length > 20, 'alt text too thin: ' + img[2]);
    assert.ok(fs.existsSync(path.join(ROOT, img[1])), 'image missing on disk: ' + img[1]);
  });
});

test('Gift Cards is in the nav and footer of every page, and in the sitemap', () => {
  ['index.html', 'menu.html', 'reservations.html', 'visit-us.html', 'gift-cards.html'].forEach((f) => {
    assert.ok(count(read(f), 'href="gift-cards.html"') >= 2, f + ' is missing the nav or footer link');
  });
  assert.ok(read('sitemap.xml').indexOf('/gift-cards.html') > -1);
});

test('analytics loads on public pages but never on the cancel page', () => {
  assert.ok(read('index.html').indexOf('/_vercel/insights/script.js') > -1);
  assert.ok(gifts.indexOf('/_vercel/insights/script.js') > -1);
  assert.strictEqual(read('cancel-reservation.html').indexOf('insights'), -1,
    'the cancel page address carries a booking id and signature — it must not be reported anywhere');
});

/* ---------------------------------------------------------------
   js/main.js — a refused booking tells the guest WHY (2026-10-15)

   A guest asked for 5 seats on a Sunday with 4 left. api/send.js answered
   409 with "Only 4 seats left for that class — please lower your guest count",
   and the page threw that away and showed "Something went wrong — email us".
   She emailed. These read the served script rather than drive a browser (the
   repo has no DOM harness), so they pin the two lines that matter: the reply's
   `error` reaches the .form-error element, and a date pill already in the past
   (the pages are built at push time and go stale) is taken off the form against
   Edmonton's date, not the visitor's.
   --------------------------------------------------------------- */

const mainJs = read('js/main.js');
const submitHandler = (() => {
  const at = mainJs.indexOf("form[data-formsubmit]");
  const end = mainJs.indexOf("/* ----", at + 1);
  return mainJs.slice(at, end > -1 ? end : at + 4000);
})();

test('the submit handler puts the server\'s refusal reason in front of the guest', () => {
  assert.ok(submitHandler.indexOf('r.error') > -1,
    'the refused reply\'s `error` is never read — the guest gets the generic line whatever the server said');
  assert.ok(/errorEl\.textContent\s*=/.test(submitHandler),
    'nothing writes into .form-error, so the built-in "Something went wrong" is all a guest can ever see');
});

test('the generic error text is kept as the fallback, not deleted', () => {
  assert.ok(submitHandler.indexOf('dataset.generic') > -1,
    'no fallback kept: a network failure (no reply, no reason) would show an empty error box');
  assert.ok(classes.indexOf('Something went wrong — please call us at (825) 888-4218') > -1,
    'the built page lost its fallback error text');
});

test('past date pills are removed on load, judged by Edmonton\'s date', () => {
  const at = mainJs.indexOf('drop the ones already in the past');
  assert.ok(at > -1, 'no past-pill pass: a page built last week still offers last Sunday as bookable');
  const block = mainJs.slice(at, mainJs.indexOf('live availability ticker', at));
  assert.ok(block.indexOf("timeZone: 'America/Edmonton'") > -1, 'past pills judged by the visitor\'s clock, not the restaurant\'s');
  ['class_date', 'class_date_2', 'drop_in_date'].forEach((name) => {
    assert.ok(block.indexOf("'" + name + "'") > -1, 'the ' + name + ' pills are never checked');
  });
  assert.ok(block.indexOf('required = true') > -1,
    'if the required pill is the one removed, nothing enforces "pick a date" any more');
});

test('Pasta & Market pages use the site fonts, not their own', () => {
  ['pasta-shop.html', 'short-pasta.html', 'long-pasta.html', 'filled-pasta.html'].forEach((f) => {
    const html = read(f);
    assert.ok(html.indexOf('data:font/') === -1,
      f + ' embeds its own font files: duplicate copies of Inter/Playfair the site already loads, hundreds of KB per visit');
    assert.ok(!/@font-face/.test(html), f + ' declares its own @font-face, so its type drifts from the rest of the site');
    assert.ok(!/font-family:\s*Georgia/.test(html) && !/"Playfair Display",Georgia/.test(html),
      f + ' sets headings in a hard-coded font instead of var(--serif), the site heading font');
  });
});

test('Pasta & Market page is built from the site design, with its photos as files', () => {
  const html = read('pasta-shop.html');
  assert.ok(html.indexOf('data:image/') === -1,
    'pasta-shop.html inlines photos as base64: the page weighed 1.7 MB and could not be cached or lazy-loaded');
  assert.ok(Buffer.byteLength(html) < 150 * 1024,
    'pasta-shop.html is ' + Math.round(Buffer.byteLength(html) / 1024) + ' KB; most pages are 11-30 KB');
  assert.ok(/<section class="hero hero--page hero--dark"[^>]*aria-labelledby="market-h1"/.test(html),
    'pasta-shop.html does not open with the site page hero (hero--page hero--dark) like the other pages');
  assert.ok(!/class="market-top"/.test(html), 'pasta-shop.html still carries its own duplicate brand bar under the site header');
  assert.ok(!/--olive:#434829|--cream:#FAF3E3|--brick:/i.test(html),
    'pasta-shop.html redefines the site palette with its own colours');
  assert.ok((html.match(/class="btn btn--/g) || []).length >= 8, 'pasta-shop.html buttons are not the site .btn pills');
  const srcs = [...html.matchAll(/(?:src="|url\(')(images\/market\/[^"')]+)/g)].map((m) => m[1]);
  assert.ok(srcs.length >= 20, 'expected the market photos as images/market files, found ' + srcs.length);
  srcs.forEach((s) => assert.ok(fs.existsSync(path.join(ROOT, s)), s + ' is referenced but missing'));
});

/* ---------------------------------------------------------------
   Announcement banner (the December Pasta & Market banner). Checked against
   content.json as Erika's admin leaves it, so turning it off never fails here;
   while it has an end date, a build dated after that day must leave it out.
   --------------------------------------------------------------- */
const announceOn = content.bool('announcementEnabled') && String(content.get('announcementText') || '').trim();
const announceUntil = String(content.get('announcementUntil') || '').trim();

test('the announcement banner is on every page, and an own-site link stays in the tab', () => {
  if (!announceOn) return;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Edmonton', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  if (announceUntil && today > announceUntil) return;
  EVERY_PAGE.forEach((f) => {
    const m = /<div class="site-banner" id="site-announcement"[^>]*>([\s\S]*?)<\/div>/.exec(read(f));
    assert.ok(m, f + ' has no announcement banner although it is switched on');
    if (announceUntil) assert.ok(m[0].includes('data-until="' + announceUntil + '"'), f + ': banner lost its end date, so main.js cannot take it down');
    const a = /<a href="([^"]+)"([^>]*)>/.exec(m[1]);
    if (a && !/^https?:/i.test(a[1])) {
      assert.ok(fs.existsSync(path.join(ROOT, a[1].split('#')[0])), f + ': banner links ' + a[1] + ', which does not exist');
      assert.ok(!/target=/.test(a[2]), f + ': a link to our own page opens a new tab');
    }
  });
});

test('a build dated after the banner end date leaves the banner out', () => {
  if (!announceOn || !announceUntil) return;
  const [y, mo, d] = announceUntil.split('-').map(Number);
  const os = require('os');
  // Build the site with the clock set to 1 PM Edmonton on a given day.
  const builtOn = (dayOffset) => {
    const when = Date.UTC(y, mo - 1, d + dayOffset, 20);
    const pre = path.join(os.tmpdir(), 'dacecot-clock-' + process.pid + '.js');
    fs.writeFileSync(pre, 'const R=Date,T=' + when + ';global.Date=class extends R{constructor(...a){a.length?super(...a):super(T)}static now(){return T}};');
    try {
      execFileSync(process.execPath, ['-r', pre, path.join('.claude', 'build.js')], { cwd: ROOT, stdio: 'pipe' });
      return read('index.html');
    } finally { fs.unlinkSync(pre); }
  };
  try {
    assert.ok(/id="site-announcement"/.test(builtOn(0)), 'a build ON the last day already dropped the banner');
    assert.ok(!/id="site-announcement"/.test(builtOn(1)), 'a build the day after ' + announceUntil + ' still shows the banner');
  } finally {
    // Put the real, today-dated pages back.
    execFileSync(process.execPath, [path.join('.claude', 'build.js')], { cwd: ROOT, stdio: 'pipe' });
  }
});

/* ---------------------------------------------------------------
   Restaurant hours and Pasta & Market hours are two sets (Erika, 2026-12-01).
   The market opens Mon/Tue when the restaurant is shut, and the restaurant
   serves dinner after the market closes, so the failure to catch is one set
   shown (or sent to Google) under the other's name. Expected values come from
   content.json, so Erika's own edits in /admin keep this green.
   --------------------------------------------------------------- */
const RAW = JSON.parse(read('content.json'));
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const expectRows = (prefix) => [1, 2, 3, 4, 5, 6, 0].map((dow) => {
  const w = hours.parseDay(RAW[prefix + DAYS[dow]] != null ? RAW[prefix + DAYS[dow]] : require('../lib/cms/schema').defaults[prefix + DAYS[dow]]);
  return DAYS[dow] + ' ' + (w.length ? w.map(hours.fmtRange).join(' · ') : 'Closed');
});
const tableAfter = (html, id) => {
  const at = html.indexOf('id="' + id + '"');
  assert.ok(at > -1, 'no #' + id + ' heading');
  const t = html.slice(html.indexOf('<table>', at), html.indexOf('</table>', at));
  return [...t.matchAll(/<tr><th>([^<]+)<\/th><td>([^<]+)<\/td><\/tr>/g)].map((m) => m[1] + ' ' + m[2]).filter((r) => !/Pasta Classes/.test(r));
};

test('the two sets really differ in content.json (otherwise the tests below prove nothing)', () => {
  assert.notDeepStrictEqual(expectRows('hours'), expectRows('market'));
});

['index.html', 'visit-us.html'].forEach((page) => {
  test(page + ' shows the restaurant and the Pasta & Market hours in their own tables', () => {
    const html = read(page);
    assert.deepStrictEqual(tableAfter(html, 'hours-restaurant'), expectRows('hours'));
    assert.deepStrictEqual(tableAfter(html, 'hours-market'), expectRows('market'));
  });
});

test('Google gets the restaurant hours on the Restaurant and the market hours on its Store department', () => {
  const spec = (prefix) => [0, 1, 2, 3, 4, 5, 6].flatMap((dow) => hours.parseDay(RAW[prefix + DAYS[dow]] != null ? RAW[prefix + DAYS[dow]] : require('../lib/cms/schema').defaults[prefix + DAYS[dow]])
    .map((w) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: [['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dow]], opens: String(Math.floor(w[0] / 60)).padStart(2, '0') + ':' + String(w[0] % 60).padStart(2, '0'), closes: String(Math.floor(w[1] / 60)).padStart(2, '0') + ':' + String(w[1] % 60).padStart(2, '0') })));
  ['index.html', 'visit-us.html'].forEach((page) => {
    const r = ldBlocks(read(page)).flatMap((b) => b['@graph'] || [b]).find((b) => [].concat(b['@type']).includes('Restaurant'));
    assert.ok(r, page + ' has no Restaurant JSON-LD');
    assert.deepStrictEqual(r.openingHoursSpecification, spec('hours'), page + ': Restaurant hours');
    assert.ok(r.department && r.department['@type'] === 'Store', page + ': no Pasta & Market department');
    assert.deepStrictEqual(r.department.openingHoursSpecification, spec('market'), page + ': market hours');
  });
});

test('the homepage and the Pasta & Market page print the market hours from the data, not old typed text', () => {
  const summary = hours.summary(content, 'market');
  assert.ok(summary.length > 10);
  assert.ok(read('index.html').includes('<strong>' + summary + '</strong>'), 'homepage market block');
  const shop = read('pasta-shop.html');
  assert.ok(/<p class="market-hours">([^<]*)<\/p>/.exec(shop)[1].startsWith(summary), 'Pasta & Market hero line');
  assert.ok(!shop.includes('{{MARKET_HOURS}}'), 'unfilled slot');
  ['index.html', 'pasta-shop.html', 'visit-us.html'].forEach((p) => {
    assert.ok(!/Thursday–Sunday from 10 am|Thursday–Sunday, 10 am–6 pm|Available 10 am to 6 pm/.test(read(p)), p + ' still prints the old market hours');
  });
});

if (failures.length) {
  console.error('\n' + failures.length + ' FAILED, ' + passed + ' passed\n');
  failures.forEach((f) => console.error('  ✗ ' + f.name + '\n      ' + f.message));
  process.exit(1);
}
console.log('✓ ' + passed + ' build-output tests passed');
