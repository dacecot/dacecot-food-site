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
const RAW_CONTENT = JSON.parse(read('content.json'));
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

// Erika's slots (2026-12-01), with Coffee split out of Drinks into its own card
// (Haruun, 2026-12-01: "two cards for drinks and one for coffee"). Dessert is
// gone for now and the Monthly Specialty Menu (was "Holiday Menu") took its place.
test('the menu page shows the menus Erika named, in her order, with Coffee its own card', () => {
  const names = [...menu.matchAll(/<div class="menu-slot[^"]*">\s*<h3>([^<]+)<\/h3>/g)].map((m) => m[1]);
  assert.deepStrictEqual(names, ['Pasta Menu', 'Drinks Menu', 'Coffee Menu', 'Monthly Specialty Menu', 'Appetizer Menu', 'Food Menu']);
});

test('every menu PDF the page links exists, and a coming-soon menu links nothing', () => {
  const pdfs = [...menu.matchAll(/href="(menus\/[^"]+\.pdf)"/g)].map((m) => m[1]);
  MENU.boards.forEach((b) => assert.ok(pdfs.includes(b.pdf), 'the ' + b.name + ' PDF (' + b.pdf + ') is not linked'));
  assert.ok(pdfs.includes('menus/food-menu.pdf'), 'the Food menu PDF is not linked');
  pdfs.forEach((p) => assert.ok(fs.existsSync(path.join(ROOT, p)), p + ' is linked but not in /menus'));
  // Nothing is coming soon in December (the specialty slot shows the holiday
  // menus); from January with no upload it is: test/specialty.test.js covers that.
  const soon = menu.match(/<div class="menu-slot__v menu-slot__v--soon"[\s\S]*?<\/div>/g) || [];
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

/* The page only rebuilds on a push or a save, so a card built in December
   must still change on Jan 1 by itself (audit 2026-12-01: it did not). Run the
   REAL main.js date code over the card's windows on a few days and check the
   one left showing is what lib/cms/specialty.js says that day should show. */
const SPECIALTY = require('../lib/cms/specialty');
const BUILD_DAY = require('../lib/orders/reservations').todayISO();
function specialtyCardOn(day) {
  const card = /<h3>Monthly Specialty Menu<\/h3>([\s\S]*?)\n          <\/div>/.exec(menu)[1];
  const els = [...card.matchAll(/<div class="menu-slot__v[^"]*"([^>]*)>([\s\S]*?)<\/div>/g)].map((m) => {
    const attr = (n) => (new RegExp(n + '="([^"]*)"').exec(m[1]) || [])[1] || null;
    const el = { body: m[2], hidden: / hidden(?=\s|$)/.test(m[1]), removed: false, getAttribute: attr };
    el.parentNode = { removeChild: () => { el.removed = true; } };
    return el;
  });
  const js = read('js/main.js');
  const from = js.indexOf("[].slice.call(document.querySelectorAll('[data-show-until]'))");
  const to = js.indexOf('// Drop-in runs only on dates Erika lists');
  assert.ok(from > 0 && to > from, 'the date code in main.js moved; update this test');
  const document = { querySelectorAll: (sel) => els.filter((e) => e.getAttribute(sel.slice(1, -1)) !== null) };
  new Function('document', 'today', js.slice(from, to))(document, day);
  return els.filter((e) => !e.removed && !e.hidden);
}

test('in December the Monthly Specialty Menu goes to the Christmas and New Year menus on this page', () => {
  assert.strictEqual(count(menu, 'Dessert Menu'), 0, 'the Dessert card is back');
  if (BUILD_DAY <= SPECIALTY.HOLIDAY_UNTIL) assert.ok(/id="holidays"/.test(menu), 'menu.html has no #holidays section to land on');
  if (content.get('specialtyMenuPdf') || BUILD_DAY > SPECIALTY.HOLIDAY_UNTIL) return;
  const shown = specialtyCardOn(BUILD_DAY);
  assert.ok(shown.length === 1 && shown[0].body.includes('href="#holidays"'), 'Monthly Specialty Menu does not link #holidays');
});

test('the specialty card shows the right window each day without a rebuild (holiday menus, then coming soon from Jan 1)', () => {
  const days = [BUILD_DAY, '2026-12-31', '2027-01-01', '2027-01-31', '2027-02-01', '2027-06-15'].filter((d) => d >= BUILD_DAY);
  days.forEach((day) => {
    const shown = specialtyCardOn(day);
    assert.strictEqual(shown.length, 1, day + ': ' + shown.length + ' specialty windows showing');
    const want = SPECIALTY.slot(content.get, day);
    assert.strictEqual(shown[0].getAttribute('data-window'), want.key, day + ': the card shows ' + shown[0].getAttribute('data-window') + ', should be ' + want.key);
    if (want.href) assert.ok(shown[0].body.includes('href="' + want.href + '"'), day + ': the card does not link ' + want.href);
    else assert.ok(shown[0].body.includes('>Coming soon</span>') && !/href=/.test(shown[0].body), day + ': coming soon is not shown, or links somewhere');
  });
  if (!content.get('specialtyMenuPdf') && BUILD_DAY <= SPECIALTY.HOLIDAY_UNTIL) {
    assert.strictEqual(specialtyCardOn('2027-01-01')[0].getAttribute('data-window'), 'soon', 'on Jan 1 with no upload the card still points at the holiday menus');
  }
  // The FAQ line about the holiday menus ends itself too, and says when.
  if (BUILD_DAY <= SPECIALTY.HOLIDAY_UNTIL) assert.ok(menu.includes('<span data-show-until="' + SPECIALTY.HOLIDAY_UNTIL + '"> — through December 31, 2026'), 'the FAQ holiday line has no end date on the page');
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
// generated; only Dec 17 now (Dec 3 and Dec 10 taken off), off Dec 24 onward and through February.
test('drop-in pills are exactly the listed upcoming dates, and none Dec 24 – Feb', () => {
  const R = require('../lib/orders/reservations');
  const values = [...classes.matchAll(/name="drop_in_date" value="([^"]+)"/g)].map((m) => m[1]);
  const isos = values.map((v) => R.parseDate(v));
  const today = R.todayISO();
  const listed = [...new Set(content.list('dropInDates').map((d) => R.parseDate(d)).filter((d) => d && d >= today))].sort();
  assert.deepStrictEqual(isos, listed, 'page pills ' + JSON.stringify(isos) + ' are not the listed dates ' + JSON.stringify(listed));
  assert.ok(!isos.some((x) => x >= '2026-12-24' && x < '2027-03-01'), 'a drop-in date between Dec 24 and Feb is on the page');
  ['2026-12-17'].filter((iso) => iso >= today)
    .forEach((iso) => assert.ok(isos.includes(iso), iso + ' should be bookable but has no pill'));
  // Haruun, 2026-12-01: Dec 3 and Dec 10 are off.
  ['2026-12-03', '2026-12-10'].forEach((iso) => assert.ok(!isos.includes(iso), iso + ' was taken off but still has a pill'));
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
  assert.ok(/Not recommended for kids — families, <a href="visit-us\.html\?inquiry=family-class#message-us">ask about a Sunday lunch class<\/a>/.test(classes), 'softened kids line missing or not linked to the inquiry form');
});

// Families go to the inquiry form, not an email address (Haruun, 2026-12-01).
// The link must land on a real form, pick a type that routes to inquiries@,
// and file as an inquiry: the type is read from the built page and fed to the
// real router and the real filer.
test('family class links open the Visit Us inquiry form with Pasta Classes chosen', () => {
  assert.ok(!/Family Sunday Lunch Pasta Class|mailto:[^"]*Family/i.test(classes), 'a family mailto is still on the classes page');
  const vu = read('visit-us.html');
  const sec = vu.slice(vu.indexOf('id="message-us"'));
  assert.ok(vu.indexOf('id="message-us"') > -1, 'visit-us.html has no #message-us section');
  const form = sec.slice(sec.indexOf('<form'), sec.indexOf('</form>'));
  assert.ok(/data-inquiry-form/.test(form), 'the #message-us form lost data-inquiry-form');
  const js = read('js/main.js');
  const m = /'family-class': \{ type: '([^']+)'/.exec(js);
  assert.ok(m, 'main.js has no family-class preset');
  assert.ok(new RegExp('<option>' + m[1] + '</option>').test(form), 'the preset type "' + m[1] + '" is not an option on the form');
  const route = require('../lib/orders/route');
  const sub = require('../lib/orders/submission');
  const subject = (/data-subject="([^"]+)"/.exec(form) || [])[1];
  const payload = { _subject: subject, inquiry_type: m[1], firstName: 'T', email: 't@example.com', message: 'Family Sunday lunch pasta class' };
  assert.strictEqual(route.inboxFor(payload, 'info@dacecotfood.com'), 'inquiries@dacecotfood.com', 'a family inquiry would not reach inquiries@');
  assert.strictEqual(sub.normalize(payload).type, 'contact', 'a family inquiry would be filed as a booking');
});

// Kids (Haruun, 2026-12-01): evening classes not recommended for kids; families
// use the inquiry form for a Sunday lunch class. Under BOTH booking intros + FAQ.
test('kids: Sunday not recommended (family lunch via inquiries@), Thursday welcome with parents', () => {
  const MAIL = 'href="visit-us.html?inquiry=family-class#message-us"';
  const sunday = classes.slice(classes.indexOf('id="spc-book-h"'), classes.indexOf('data-subject="Sunday Pasta Class Booking'));
  const thursday = classes.slice(classes.indexOf('id="drop-how-h"'), classes.indexOf('data-subject="Pasta Drop-In Reservation'));
  assert.ok(sunday.length > 0 && thursday.length > 0, 'booking sections not found');
  assert.ok(/class="family-note"[^]*Sunday evening class is not recommended for kids[^]*Sunday lunch pasta class/.test(sunday), 'Sunday intro has no kids note');
  assert.ok(sunday.indexOf(MAIL) > -1, 'Sunday kids note does not link the family inquiry form');
  assert.ok(!/Email <a href="mailto/.test(sunday), 'Sunday kids note still tells families to email');
  assert.ok(/Kids are welcome at the Thursday drop-in with their parents/.test(thursday), 'Thursday intro does not welcome kids');
  assert.ok(!/not recommended for kids/.test(thursday), 'Thursday drop-in still says not recommended for kids');
  const faq = ldBlocks(classes).find((b) => b['@type'] === 'FAQPage');
  assert.ok(faq, 'no FAQPage schema on the classes page');
  const kids = faq.mainEntity.find((q) => /kids/i.test(q.name));
  assert.ok(kids, 'no kids question in the FAQ schema');
  const t = kids.acceptedAnswer.text;
  assert.ok(/send us an inquiry/.test(t) && /Sunday lunch/.test(t) && !/email/i.test(t), 'FAQ kids answer lacks the family lunch class inquiry (or still says email)');
  assert.ok(/welcome at the Thursday drop-in with their parents/.test(t), 'FAQ kids answer does not welcome kids on Thursday');
  const ev = ldBlocks(classes).find((b) => b['@type'] === 'Event' && /Sunday/.test(b.name));
  assert.ok(ev && JSON.stringify(ev).indexOf('"startTime":"17:00"') > -1, 'Sunday class schema should start at 17:00 (the class is 5–9 PM)');
});

// What the Sunday price includes (Haruun, 2026-12-01). Protein only through
// 2026-12-31: part of the pasta-dinner sentence on the page while today is on or
// before that, removed by main.js after it, and never in the JSON-LD (which is
// fixed until the next build). The sentence never names its end date
// (Haruun: "don't say or position it like that"). The no-protein build is
// checked with a moved clock below.
const PROTEIN = '<span data-show-until="2026-12-31">, with a protein</span>';
const includedChecks = (html, label, wantProtein) => {
  const faq = ldBlocks(html).find((b) => b['@type'] === 'FAQPage');
  const q = faq && faq.mainEntity.find((x) => /What is included/.test(x.name));
  assert.ok(q, label + ': no "What is included" FAQ in the schema');
  const t = q.acceptedAnswer.text;
  const price = asMoney(PRICES.CLASS_PRICE_CENTS);
  [price + ' Sunday class', 'welcome glass of prosecco', 'an apron to use', 'appetizer board shared family style', 'cooked and served to you for dinner', 'Dessert is not included.']
    .forEach((w) => assert.ok(t.indexOf(w) > -1, label + ': FAQ schema answer is missing "' + w + '"'));
  assert.ok(!/protein/i.test(t), label + ': the FAQ schema mentions a protein — it would outlive Dec 31 until the next build');
  assert.ok(t.indexOf('cooked and served to you for dinner. Dessert is not included.') > -1, label + ': FAQ schema sentence is broken: ' + t);
  const vis = html.indexOf('>What is included in a pasta class?</button>');
  const ans = html.slice(vis, html.indexOf('</div></div>', vis));
  assert.ok(ans.indexOf('welcome glass of prosecco') > -1 && ans.indexOf('Dessert is not included.') > -1, label + ': visible answer is missing items');
  assert.strictEqual(ans.indexOf('cooked and served to you for dinner' + PROTEIN + '. Dessert is not included.') > -1, wantProtein, label + ': visible protein (with the pasta dinner) should be ' + (wantProtein ? 'there' : 'gone'));
  if (!wantProtein) assert.ok(ans.indexOf('cooked and served to you for dinner. Dessert is not included.') > -1, label + ': sentence is broken without the protein');
  assert.ok(!/through December 31|December 31, 2026/i.test(ans), label + ': the "What is included" answer names Dec 31');
  assert.ok(!/through December 31, 2026, a protein/i.test(html), label + ': the old dated protein sentence is still on the page');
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

// March classes held back (Haruun, 2026-12-01: "I want them held back").
// classShowUntil in content.json ends the list; nothing after it is shown or
// bookable, and with no Sunday left the form gives way to a coming-soon line.
test('classShowUntil holds back later Sundays: not shown, not bookable', () => {
  const schedule = require('../lib/classes/schedule');
  const R = require('../lib/orders/reservations');
  const until = String(RAW_CONTENT.classShowUntil || '').trim();
  assert.ok(R.parseDate(until), 'content.json has no classShowUntil (the March hold)');
  // The rule itself, with the clock where the hold matters (early January).
  const base = { from: '2027-01-04', today: '2027-01-04', count: 9, spanWeeks: 9, firstSundayClosed: false, blackout: RAW_CONTENT.classBlackoutDates };
  const free = schedule.upcoming(base);
  assert.ok(free.some((d) => d.iso > R.parseDate(until)), 'without the hold, nothing after ' + until + ' would show: this test proves nothing');
  const held = schedule.upcoming(Object.assign({}, base, { until }));
  assert.ok(held.every((d) => d.iso <= R.parseDate(until)), 'a held-back Sunday is still listed');
  assert.ok(!schedule.isBookable('Sunday, March 7, 2027', held), 'the server would still book a held-back Sunday');
  // The built page: no pill after the hold.
  [...classes.matchAll(/name="class_date" value="([^"]+)"/g)].forEach((m) => {
    assert.ok(R.parseDate(m[1]) <= R.parseDate(until), 'pill ' + m[1] + ' is after classShowUntil ' + until);
  });
});

test('a build dated January 4, 2027 shows "new Sunday dates coming soon" instead of an empty form', () => {
  const os = require('os');
  const when = Date.UTC(2027, 0, 4, 20); // 1 PM Edmonton
  const pre = path.join(os.tmpdir(), 'dacecot-clock-hold-' + process.pid + '.js');
  fs.writeFileSync(pre, 'const R=Date,T=' + when + ';global.Date=class extends R{constructor(...a){a.length?super(...a):super(T)}static now(){return T}};');
  try {
    execFileSync(process.execPath, ['-r', pre, path.join('.claude', 'build.js')], { cwd: ROOT, stdio: 'pipe' });
    const page = read('sunday-pasta-classes.html');
    const pillsLeft = (page.match(/name="class_date" value=/g) || []).length;
    const booking = /<div class="booking" data-class-booking[^>]*>/.exec(page);
    const none = /<p class="dropin-none" data-class-none[^>]*>/.exec(page);
    assert.ok(booking && none, 'class booking box or coming-soon line not found');
    assert.strictEqual(/ hidden/.test(booking[0]), pillsLeft === 0, 'the form must hide exactly when no Sunday is left');
    assert.strictEqual(/ hidden/.test(none[0]), pillsLeft > 0, 'the coming-soon line must show exactly when no Sunday is left');
    if (String(RAW_CONTENT.classShowUntil || '').trim() <= '2027-01-03') assert.strictEqual(pillsLeft, 0, 'a January build offers a Sunday although classes are December only (Haruun, 2026-12-01)');
  } finally {
    fs.unlinkSync(pre);
    execFileSync(process.execPath, [path.join('.claude', 'build.js')], { cwd: ROOT, stdio: 'pipe' });
  }
  const js = read('js/main.js');
  assert.ok(/\[data-class-booking\][^]*classBooking\.hidden = true[^]*classNone\.hidden = false/.test(js), 'main.js no longer swaps in the coming-soon line once every Sunday has passed');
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

// The pickup picker came back with market ordering (Haruun, 2026-12-01), so a
// one-off closure must block pickups on it again. Pre-orders (tortellini,
// filled pasta) still go to email.
test('the market page keeps pre-orders on email and its pickup picker refuses closed days', () => {
  assert.ok(pastaShop.includes('mailto:inquiries@dacecotfood.com'));
  const pick = /<script id="pickup-hours" type="application\/json">([^<]*)<\/script>/.exec(pastaShop);
  assert.ok(pick, 'the market order form has no pickup picker');
  assert.deepStrictEqual(JSON.parse(pick[1]).closed, closed, 'the pickup picker does not carry the closures');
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

// Haruun, 2026-12-01: Visit Us under Experiences, Gift Cards under Reserve,
// Our Story on its own.
test('top nav: Home, Menu ▾, Experiences ▾ (with Visit Us), Pasta & Market, Our Story, Reserve ▾ (with Gift Cards)', () => {
  ['index.html', 'menu.html', 'visit-us.html', 'gift-cards.html', 'events.html'].forEach((f) => {
    const html = read(f);
    const nav = html.slice(html.indexOf('<ul class="nav-links"'), html.indexOf('<li class="nav-drawer-foot">'));
    assert.ok(nav.length > 100, f + ': nav not found');
    // Top-level entries, in order: a plain link or a dropdown's button label.
    const top = [];
    let depth = 0;
    nav.replace(/<ul class="dropdown-menu">|<\/ul>|<li><a [^>]*>([^<]+)<\/a><\/li>|<button class="dropdown-toggle[^>]*>([^<]+?) <span class="caret">/g, (m, a, b) => {
      if (m === '<ul class="dropdown-menu">') depth++;
      else if (m === '</ul>') depth--;
      else if (depth === 0) top.push(a || b + ' ▾');
      return m;
    });
    assert.deepStrictEqual(top, ['Home', 'Menu ▾', 'Experiences ▾', 'Pasta &amp; Market', 'Our Story', 'Reserve ▾'], f + ': top nav is ' + JSON.stringify(top));
    const sub = (label) => {
      const at = nav.indexOf('>' + label + ' <span class="caret">');
      return nav.slice(at, nav.indexOf('</ul>', at));
    };
    assert.ok(/href="visit-us\.html"[^>]*>Visit Us</.test(sub('Experiences')), f + ': Visit Us is not under Experiences');
    assert.ok(/href="gift-cards\.html"[^>]*>Gift Cards</.test(sub('Reserve')), f + ': Gift Cards is not under Reserve');
    assert.ok(/href="reservations\.html"/.test(sub('Reserve')), f + ': the Reserve dropdown lost its reservations link');
  });
  const vu = read('visit-us.html');
  assert.ok(/class="dropdown-toggle active"[^>]*>Experiences/.test(vu), 'on Visit Us the Experiences toggle is not marked active');
  assert.ok(/class="dropdown-toggle active"[^>]*>Reserve/.test(read('gift-cards.html')), 'on Gift Cards the Reserve toggle is not marked active');
});

// Haruun, 2026-12-01: no weight or price on the individual market items, and
// the shape drawings stand on their own — no card behind them.
// Erika, 2026-12-07 (Haruun: public page too): the priced pastas list their
// sizes and prices, and ONLY in the tile's price list and offer line.
test('Pasta & Market items: sizes and prices only where Erika priced them, icons without a card behind them', () => {
  const shop = read('pasta-shop.html');
  const cat = shop.slice(shop.indexOf('id="shop"'), shop.indexOf('id="specialty"'));
  assert.ok(cat.length > 1000 && count(cat, '<details class="tile">') >= 13, 'market catalogue not found');
  const bare = cat.replace(/<ul class="tile-prices"[^]*?<\/ul>/g, '').replace(/<p class="tile-offer">[^]*?<\/p>/g, '');
  const grams = bare.match(/\d+\s?g\b|\$\s?\d/g);
  assert.ok(!grams, 'a weight or price is printed outside a tile price list: ' + JSON.stringify(grams));
  // Erika's table, typed from her email: what each tile must print.
  const SHORT = '175 g $4.95|450 g $11.95|1 kg $24.95', LONG = '175 g $5.50|450 g $12.95|1 kg $26.95';
  const want = { Rigatoni: SHORT, Fusilli: SHORT, Paccheri: SHORT, Gigli: SHORT, Radiatori: SHORT, Caserecce: SHORT, Tagliatelle: LONG, Bucatini: LONG, Mafalde: LONG };
  ['Tagliatelle', 'Spaghetti', 'Bucatini', 'Mafalde', 'Rigatoni', 'Fusilli', 'Paccheri', 'Gigli', 'Radiatori', 'Caserecce', 'Fresh Pasta Sheets', 'Gnocchi', 'Ravioli Ricotta e Spinaci', 'Cappellacci'].forEach((name) => {
    const tile = new RegExp('<strong>' + name + '</strong>(?:<span class="(?:tag|stock)[^]*?)?</summary>\\s*<div class="detail">([^]*?)</div></details>').exec(cat);
    assert.ok(tile, name + ': tile not found');
    const list = /<ul class="tile-prices"[^>]*>([^]*?)<\/ul>/.exec(tile[1]);
    const got = list ? list[1].replace(/<li><span>([^<]+)<\/span><strong>([^<]+)<\/strong><\/li>/g, '$1 $2|').replace(/\|$/, '') : null;
    assert.strictEqual(got, want[name] || null, name + ': the tile prints ' + got + ', Erika\'s list says ' + (want[name] || 'no price yet'));
    const offer = /<p class="tile-offer">([^]*?)<\/p>/.exec(tile[1]);
    assert.strictEqual(!!offer, want[name] === SHORT, name + ': the intro offer line is ' + (offer ? 'shown' : 'missing'));
    if (offer) assert.ok(offer[1].includes('175 g for $3.50. Limit one trial pack per customer.'), name + ': the offer wording is not Erika\'s');
  });
  assert.ok(!/Pasta of the month/i.test(shop), 'the Paccheri block is back (taken off 2026-12-21)');
  const tileCss = /\.tile\{([^}]*)\}/.exec(shop);
  assert.ok(tileCss, 'no .tile rule');
  assert.ok(!/background|border|box-shadow/.test(tileCss[1]), 'the tile has a card again: ' + tileCss[1]);
  // Filled pasta sits beside Gnocchi; heading is just "Filled pasta".
  assert.ok(/<div class="shape-pair">\s*<section class="shape-group reveal" id="gnocchi">[^]*?<\/section>\s*<section class="shape-group reveal" id="filled"><h2>Filled pasta<\/h2>[^]*?<\/section>\s*<\/div>/.test(cat),
    'Gnocchi and Filled pasta are not paired, or the Filled pasta heading changed');
  assert.ok(!/Market selection and pre-order/.test(shop), 'the "Market selection and pre-order" heading is back');
  // Haruun, 2026-12-01: bigger icons; Traditional Tortellini is a feature card
  // centred at the bottom of the catalogue, after the Gnocchi / Filled pair.
  const basis = /\.tile\{[^}]*flex:0 0 (\d+)px/.exec(shop);
  assert.ok(basis && Number(basis[1]) >= 170, 'the icons shrank back: tile basis ' + (basis && basis[1]));
  const pairAt = cat.indexOf('<div class="shape-pair">');
  const tortAt = cat.indexOf('<div class="tortellini-row');
  assert.ok(pairAt > -1 && tortAt > pairAt, 'the tortellini row is not below the Gnocchi / Filled pasta pair');
  assert.ok(/<article class="tortellini" aria-labelledby="tortellini-h">[^]*?<h3 id="tortellini-h">Traditional Tortellini<\/h3>/.test(cat), 'the tortellini feature card is gone');
  assert.ok(/\.tortellini-row\{[^}]*justify-content:center/.test(shop), 'the tortellini card is not centred');
  // Haruun, 2026-12-07: Baked Lasagne, with its icon, beside the tortellini card.
  const row = cat.slice(tortAt);
  const lasAt = row.indexOf('<h3 id="lasagne-h">Baked Lasagne</h3>');
  assert.ok(lasAt > row.indexOf('<h3 id="tortellini-h">'), 'Baked Lasagne is not beside (after) the tortellini card in the same row');
  const icon = /<article class="tortellini" aria-labelledby="lasagne-h"><img src="([^"]+)"/.exec(row);
  assert.ok(icon, 'the Baked Lasagne card has no icon');
  assert.ok(fs.existsSync(path.join(__dirname, '..', icon[1])), 'the Baked Lasagne icon file is missing: ' + icon[1]);
  assert.ok(!/\$\s?\d/.test(row.slice(row.indexOf('aria-labelledby="lasagne-h"'), lasAt + 600)), 'a price was put on the Baked Lasagne card');
  // Erika, 2026-12-07: an oven icon and "Ready to bake at home", no reheating wording.
  const las = row.slice(row.indexOf('aria-labelledby="lasagne-h"'), row.indexOf('</article>', lasAt));
  assert.strictEqual(icon[1], 'images/market/market-lasagne-oven.svg', 'the Baked Lasagne card does not use the oven icon');
  assert.ok(las.includes('Ready to bake at home'), 'the lasagne card does not say Ready to bake at home');
  assert.ok(!/reheat/i.test(las), 'the lasagne card still talks about reheating');
  assert.ok(/\.tortellini-row\{[^}]*flex-wrap:wrap/.test(shop), 'the two feature cards cannot stack on a phone');
});

// Haruun, 2026-12-01: "make it so they can purchase pasta once again from the
// Pasta & Market". Every plain fresh-pasta shape opens the order form. Pickup
// only Thu to Sun. Erika, 2026-12-07: the form asks for a size, with its
// price, for the pastas she priced (lib/delivery/price-list.js).
test('market pasta can be bought again: Order for pickup per pasta, a size for priced pastas, Thu to Sun pickup', () => {
  const shop = read('pasta-shop.html');
  const modals = shop.match(/data-order-modal/g) || [];
  assert.strictEqual(modals.length, 1, 'pasta-shop.html should carry exactly one order form, found ' + modals.length);
  assert.ok(/<select id="om-size" name="size" data-order-size><\/select>/.test(shop), 'the order form has no size choice');
  const table = JSON.parse(/<script id="pasta-prices" type="application\/json">([^<]*)<\/script>/.exec(shop)[1]);
  const list = require('../lib/delivery/price-list').table();
  assert.deepStrictEqual(table.Spaghetti.map((o) => [o.size, o.cents]), [['175 g', null], ['450 g', null], ['1 kg', null]], 'Spaghetti: a size for its weekly limit, and no price until Erika confirms one');
  delete table.Spaghetti;
  assert.deepStrictEqual(table, list, 'the order form is not given the price list');
  ['Tagliatelle', 'Spaghetti', 'Bucatini', 'Mafalde', 'Rigatoni', 'Fusilli', 'Paccheri', 'Gigli', 'Radiatori', 'Caserecce', 'Fresh Pasta Sheets'].forEach((name) => {
    const tile = new RegExp('<strong>' + name + '</strong>(?:<span class="(?:tag|stock)[^]*?)?</summary>\\s*<div class="detail">([^]*?)</div></details>').exec(shop);
    assert.ok(tile, name + ': tile not found');
    assert.ok(new RegExp('data-order-open data-product="' + name + '"( data-pay="https://square\\.link/u/\\w+")?>Order for pickup</button>').test(tile[1]), name + ' has no Order for pickup button');
    assert.ok(!/mailto:/.test(tile[1]), name + ' still sends guests to email instead of the order form');
  });
  // The old per-size checkouts must not come back as a pasta's link.
  assert.ok(!/Zni3QXfs|QJAt0LlI/.test(shop), 'an old per-size Square link (450 g / 1 kg) is on the page');
  ['Gnocchi', 'Ravioli Ricotta e Spinaci', 'Cappellacci'].forEach((name) => {
    const tile = new RegExp('<strong>' + name + '</strong></summary>\\s*<div class="detail">([^]*?)</div></details>').exec(shop);
    assert.ok(tile && !/data-order-open/.test(tile[1]), name + ' is on the fresh-pasta order form');
  });
  const pick = JSON.parse(/<script id="pickup-hours" type="application\/json">([^<]*)<\/script>/.exec(shop)[1]);
  const market = hours.windows(content, 'market');
  [1, 2, 3].forEach((d) => assert.deepStrictEqual(pick.hours[d], [], 'pasta pickup offered on weekday ' + d));
  [4, 5, 6, 0].forEach((d) => assert.deepStrictEqual(pick.hours[d], market[d], 'pasta pickup on weekday ' + d + ' is not the market hours'));
  const js = fs.readFileSync(path.join(ROOT, 'js', 'main.js'), 'utf8');
  assert.ok(js.includes("omForm.dataset.subject = 'Pasta Shop Order: ' + omCurrent + (pick ? ', ' + pick.size : '');"), 'main.js no longer names the pasta and size in the order subject');
});

test('the Experiences hub shows its four cards in one row of four on desktop', () => {
  const hub = read('experiences.html');
  const grid = /<div class="(card-grid[^"]*)">\s*<article class="xp-card/.exec(hub);
  assert.ok(grid, 'hub card grid not found');
  assert.strictEqual(grid[1], 'card-grid reveal', 'hub grid carries a modifier that can wrap the 4th card: ' + grid[1]);
  const css = read('css/styles.css');
  assert.ok(/\.card-grid \{[^}]*grid-template-columns: repeat\(4, 1fr\)/.test(css), '.card-grid is not four columns');
  assert.ok(!/\.card-grid--center/.test(css), 'the wrapping flex grid is back');
  assert.strictEqual(count(hub.slice(grid.index), '<article class="xp-card'), 4);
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
  assert.ok(srcs.length >= 18, 'expected the market photos as images/market files, found ' + srcs.length);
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

// The restaurant table folds a run of closed days into one row (Haruun,
// 2026-12-01); the market table folds equal days (groupSame, below).
const groupClosed = (rows) => {
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    let j = i;
    if (/ Closed$/.test(rows[i])) while (j + 1 < rows.length && / Closed$/.test(rows[j + 1])) j++;
    out.push(j > i ? rows[i].split(' ')[0] + ' – ' + rows[j].split(' ')[0] + ' Closed' : rows[i]);
    i = j;
  }
  return out;
};

// The market table folds any run of days with the same hours into one row
// (Haruun, 2026-12-01: "the same way on the market as well").
const groupSame = (rows) => {
  const out = [];
  const tail = (r) => r.slice(r.indexOf(' ') + 1);
  for (let i = 0; i < rows.length; i++) {
    let j = i;
    while (j + 1 < rows.length && tail(rows[j + 1]) === tail(rows[i])) j++;
    out.push(j > i ? rows[i].split(' ')[0] + ' – ' + rows[j].split(' ')[0] + ' ' + tail(rows[i]) : rows[i]);
    i = j;
  }
  return out;
};

test('the two sets really differ in content.json (otherwise the tests below prove nothing)', () => {
  assert.notDeepStrictEqual(expectRows('hours'), expectRows('market'));
});

['index.html', 'visit-us.html'].forEach((page) => {
  test(page + ' shows the restaurant and the Pasta & Market hours in their own tables', () => {
    const html = read(page);
    assert.deepStrictEqual(tableAfter(html, 'hours-restaurant'), groupClosed(expectRows('hours')));
    if (['Mon', 'Tue', 'Wed'].every((d) => /^closed$/i.test(String(RAW['hours' + d]).trim())) && !/^closed$/i.test(String(RAW.hoursThu).trim())) {
      const t = tableAfter(html, 'hours-restaurant');
      assert.ok(t.includes('Mon – Wed Closed'), page + ': Mon, Tue and Wed are not one "Closed" row: ' + JSON.stringify(t));
      assert.ok(!t.some((r) => /^(Mon|Tue|Wed) Closed$/.test(r)), page + ': a single closed day row is left over');
    }
    const m = tableAfter(html, 'hours-market');
    assert.deepStrictEqual(m, groupSame(expectRows('market')));
    // Two neighbouring days with the same market hours must share a row.
    for (let i = 0; i + 1 < m.length; i++) {
      const tail = (r) => r.replace(/^\S+( – \S+)? /, '');
      assert.notStrictEqual(tail(m[i]), tail(m[i + 1]), page + ': market rows ' + m[i] + ' / ' + m[i + 1] + ' have the same hours but are not one row');
    }
    if (String(RAW.marketMon).trim() === String(RAW.marketTue).trim()) {
      assert.ok(m.some((r) => /^Mon – Tue /.test(r)), page + ': Mon and Tue market hours are equal but not one row: ' + JSON.stringify(m));
    }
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

/* The holiday menus (on the Menu page since 2026-12-21): Erika's Christmas and New Year's pages drawn
   as text (Haruun, 2026-12-01), every name and price from holiday-menu-data.js,
   up through December 31. */
test('no page shows an unfilled {{SLOT}}, and nothing is filled in inside a comment', () => {
  const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));
  const previews = fs.readdirSync(path.join(ROOT, 'lib', 'preview')).map((f) => 'lib/preview/' + f);
  assert.ok(pages.length > 10 && previews.length >= 3, 'found too few pages to check');
  pages.concat(previews).forEach((f) => {
    const left = read(f).match(/\{\{[A-Z_]+\}\}/);
    assert.ok(!left, f + ' prints ' + (left && left[0]));
  });
});

test('the holiday menus on the Menu page print every dish and price from the data, in order', () => {
  assert.ok(!/id="holidays"|holiday-panel/.test(pastaShop), 'the holiday menus are still on Pasta & Market');
  if (BUILD_DAY > SPECIALTY.HOLIDAY_UNTIL) return assert.ok(!/id="holidays"/.test(menu), 'the holiday menus are still up in the new year');
  const HOL = require('../.claude/holiday-menu-data');
  const shop = menu.replace(/<!--[\s\S]*?-->/g, ''); // what a guest sees, not what a comment holds
  assert.ok(shop.includes('Orders closed December 18') && !/To order, email/.test(shop), 'the page still invites holiday orders after the deadline');
  assert.ok(/id="holidays" data-show-until="2026-12-31"/.test(shop), 'the section does not take itself down');
  HOL.menus.forEach((m) => {
    const at = shop.indexOf('id="hm-' + m.id + '"');
    assert.ok(at > -1, 'no ' + m.title + ' menu panel');
    const panel = shop.slice(at, shop.indexOf('</div>\n    </div>', at));
    const lis = [...panel.matchAll(/<li class="hsheet__item"><span class="hsheet__name">([^<]+)<\/span><span class="hsheet__price">([^<]+)<\/span>/g)].map((x) => [x[1], x[2]]);
    const want = m.pages.flatMap((p) => p.sections.flatMap((s) => s.items)).map((it) => [escHtml(it.name).replace(/&quot;/g, '"'), escHtml(HOL.priceLabel(it))]);
    assert.deepStrictEqual(lis, want, m.title + ' menu differs from the data');
    m.footer.forEach((f) => assert.ok(panel.includes(f), m.title + ' footer lost "' + f + '"'));
  });
  assert.ok(!/proposed prices/i.test(shop), 'the page still says "Proposed prices"');
  assert.ok(!/<dialog/.test(shop), 'the old picture pop-ups are back');
});

/* Meeting with Erika, 2026-12-21: what came off the Pasta & Market page, and
   what every pasta says about when it can be had. */
test('Pasta & Market: nothing out of date, no Takeaway, a tag on every orderable pasta and a bar on every made-to-order one', () => {
  const shop = pastaShop.replace(/<!--[\s\S]*?-->/g, '');
  [/This week ·/, /Dec 3–6|Dec 10–13|Dec 17–20/, /Opens December 3/, /close December 18/, /Takeaway/i, /market-pasta-of-the-month\.webp" alt=""[^>]*><div>/].forEach((re) => assert.ok(!re.test(shop), 'still on the page: ' + re));
  const cat = require('../lib/market/catalog');
  cat.PREORDER.filter((p) => p.unit === 'kg').forEach((p) => assert.ok(shop.includes('<strong>' + p.name + '</strong><span class="tag tag--order">Pre-order</span><span class="stock" data-stock="' + p.name + '" hidden>'), p.name + ' has no pre-order tag and bar'));
  cat.ALWAYS.forEach((n) => assert.ok(shop.includes('<strong>' + n + '</strong><span class="tag">Always available</span>'), n + ' is not marked always available'));
  assert.strictEqual(count(shop, 'data-stock="'), cat.PREORDER.length);
  assert.ok(/data-stock="Baked Lasagne"[\s\S]{0,260}data-order-open data-product="Baked Lasagne"/.test(shop), 'the lasagne cannot be pre-ordered');
  assert.ok(/js\/market\.js\?v=/.test(shop), 'nothing fills the bars');
  assert.ok(shop.includes('id="wholesale"'), 'Wholesale stays (Haruun, 2026-12-21)');
});

test('Specialty pasta: a request form with phone, pasta and notes, offering exactly the pastas listed', () => {
  const form = /<form class="m-card" data-formsubmit data-subject="Specialty Pasta Request — da Cecot"[\s\S]*?<\/form>/.exec(pastaShop);
  assert.ok(form, 'no request form');
  ['name="phone" autocomplete="tel" required', 'name="pasta_type" required', 'data-word-limit="300"'].forEach((n) => assert.ok(form[0].includes(n), n));
  const listed = [...pastaShop.slice(pastaShop.indexOf('<div class="special-list')).split('</div>')[0].matchAll(/<li><strong>([^<]+)</g)].map((m) => m[1]);
  const offered = [...form[0].matchAll(/<option>([^<]+)</g)].map((m) => m[1]);
  assert.strictEqual(listed.length, 13);
  assert.deepStrictEqual(offered, listed.concat('Something else'));
});

test('the market sections are in order, and no market title is in capitals', () => {
  const shop = read('pasta-shop.html');
  const avail = shop.indexOf('id="avail-h"'), dough = shop.indexOf('id="dough-h"');
  assert.ok(avail > -1 && avail < dough, 'expected availability → doughs');
  const body = shop.slice(shop.indexOf('<div class="mercato">'), shop.indexOf('<footer'));
  const caps = [...body.matchAll(/<(h\d|strong|summary|li|p|span)[^>]*>([^<]*[A-Z]{4,}[^<]*)</g)].map((x) => x[2]).filter((t) => !/^(CAD|EVOO)$/.test(t.trim()));
  assert.deepStrictEqual(caps, [], 'all-capitals text on the market page');
  assert.ok(/background-image:url\('images\/market\/pasta-market-products\.webp'\)/.test(shop), 'hero is not the packaged fresh pasta photo');
});

test('the homepage and the Pasta & Market page print the market hours from the data, not old typed text', () => {
  const summary = hours.summary(content, 'market');
  assert.ok(summary.length > 10);
  assert.ok(read('index.html').includes('<strong>' + summary + '</strong>'), 'homepage market block');
  const shop = read('pasta-shop.html');
  // The market page lists the days one by one in two columns (Haruun, 2026-12-01).
  const heroAt = shop.indexOf('id="hours-market-hero"');
  assert.ok(heroAt > -1, 'no #hours-market-hero on the Pasta & Market page');
  const hero = shop.slice(heroAt, shop.indexOf('class="btn-group"', heroAt));
  const rows = [...hero.matchAll(/<tr><th scope="row">([^<]+)<\/th><td>([^<]+)<\/td><\/tr>/g)].map((m) => m[1] + ' ' + m[2]);
  assert.deepStrictEqual([...rows].sort(), [...expectRows('market')].sort(), 'Pasta & Market hero hours');
  assert.strictEqual(rows[rows.length - 1].endsWith('Closed'), expectRows('market').some((r) => r.endsWith('Closed')), 'closed days go last');
  assert.strictEqual(hero.split('<table>').length - 1, 2, 'expected two columns of days');
  assert.strictEqual(hero.split('<caption class="sr-only">').length - 1, 2, 'each hours table needs a caption for screen readers');
  assert.ok(!shop.includes('{{MARKET_HOURS}}'), 'unfilled slot');
  ['index.html', 'pasta-shop.html', 'visit-us.html'].forEach((p) => {
    assert.ok(!/Thursday–Sunday from 10 am|Thursday–Sunday, 10 am–6 pm|Available 10 am to 6 pm/.test(read(p)), p + ' still prints the old market hours');
  });
});

/* "No all caps" (Haruun, 2026-12-01) covers what the eye sees, so CSS
   capitals count too: the audit found pills, labels and the order deadline
   still drawn in capitals by text-transform. Only the holiday sheets'
   letterhead (Pastificio · da Cecot · Edmonton, Erika's design) may keep them. */
test('the market page draws nothing in capitals with CSS either, apart from the menu letterhead', () => {
  const shop = read('pasta-shop.html');
  const css = shop.slice(0, shop.indexOf('<div class="mercato">'));
  const rules = [...css.matchAll(/([^{}]+)\{[^}]*text-transform:\s*uppercase[^}]*\}/g)].map((m) => m[1].trim())
    .filter((sel) => /mercato|market|holiday|hsheet|pill|chips/.test(sel));
  assert.deepStrictEqual(rules, [], 'market CSS that draws capitals: ' + rules.join(' | '));
  assert.ok(/\.mercato \.label\{text-transform:none/.test(shop), 'the site-wide .label eyebrow still capitalises market labels');
});

// Delivery is paused (Haruun, 2026-12-01): the card says coming soon, offers no
// way to request it, and no page promises delivery on a minimum order.
test('delivery reads coming soon and nothing offers it', () => {
  const shop = read('pasta-shop.html');
  const card = /<article class="m-card reveal" id="delivery">([\s\S]*?)<\/article>/.exec(shop);
  assert.ok(card, 'the Delivery card is gone from the market page');
  assert.ok(/coming soon/i.test(card[1]) && !/href=/.test(card[1]), 'the Delivery card still offers delivery: ' + card[1]);
  EVERY_PAGE_FOR_CLAIMS.forEach((p) => {
    const text = read(p).replace(/<!--[\s\S]*?-->/g, '');
    assert.ok(!/Delivery available|Request delivery|orders of \$30 or more/i.test(text), p + ' still offers delivery');
  });
  // The Uber delivery form exists only while the site manager's switch is on.
  assert.ok(!/name="fulfillment"|name="delivery_address"|data-delivery-check/.test(shop), 'the order form offers delivery while the switch is off');
});

/* Delivery by Uber Direct (Haruun, 2026-12-06). One switch. This builds the
   site with it ON (content.bool patched in a preload, content.json untouched)
   and reads the page a guest would get, then rebuilds it OFF. */
test('with the Delivery switch on, the order form offers Pickup or Delivery and the card stops saying coming soon', () => {
  const os = require('os');
  const pre = path.join(os.tmpdir(), 'dacecot-delivery-on-' + process.pid + '.js');
  fs.writeFileSync(pre, 'const c=require(' + JSON.stringify(path.join(ROOT, 'lib', 'cms', 'content.js')) + ');const b=c.bool;c.bool=(k)=>k==="deliveryEnabled"?true:b(k);');
  try {
    execFileSync(process.execPath, ['-r', pre, path.join('.claude', 'build.js')], { cwd: ROOT, stdio: 'pipe' });
    const shop = read('pasta-shop.html');
    const form = /<form data-formsubmit aria-label="Pasta order">([\s\S]*?)<\/form>/.exec(shop);
    assert.ok(form, 'the pasta order form is gone');
    assert.ok(/<input type="radio" name="fulfillment" value="pickup" checked>/.test(form[1]), 'pickup is not the default choice');
    assert.ok(/<input type="radio" name="fulfillment" value="delivery">/.test(form[1]), 'no Delivery choice');
    ['delivery_address', 'delivery_unit', 'delivery_postal'].forEach((n) => assert.ok(form[1].includes('name="' + n + '"'), n + ' field missing'));
    assert.ok(/data-delivery-fields hidden/.test(form[1]), 'the address fields show before Delivery is chosen');
    assert.ok(/data-delivery-check/.test(form[1]) && /data-delivery-quote/.test(form[1]), 'no way to check the delivery fee');
    const fulfil = form[1].slice(form[1].indexOf('data-fulfil'), form[1].indexOf('data-order-size-field'));
    assert.ok(fulfil.length > 200, 'the delivery part of the form was not found');
    assert.ok(!/[$]\s?\d/.test(fulfil), 'a dollar amount is printed in the delivery part of the form: the fee is Uber\'s, per address');
    const card = /<article class="m-card reveal" id="delivery">([\s\S]*?)<\/article>/.exec(shop);
    assert.ok(card && !/coming soon/i.test(card[1]) && /Thursday to Sunday/.test(card[1]), 'the Delivery card still reads coming soon: ' + (card && card[1]));
    // The page script must carry what the form needs.
    const js = read('js/main.js');
    assert.ok(js.includes("action: 'delivery_quote'") && js.includes("omDay.name = del ? 'delivery_day' : 'pickup_day'"), 'main.js lost the delivery handling');
  } finally {
    fs.unlinkSync(pre);
    execFileSync(process.execPath, [path.join('.claude', 'build.js')], { cwd: ROOT, stdio: 'pipe' });
  }
  assert.ok(!/name="fulfillment"/.test(read('pasta-shop.html')), 'the rebuild left delivery on the page');
});

/* Seasonal Events (Le Feste, events.html; Haruun, 2026-12-01). Natale da Cecot
   moved off the Experiences hub — where it sat as a 165 KB pasted block with
   inline base64 photos — onto its own page, reached from the nav and from a
   fourth hub card. It takes itself down after December 22. */
test('Seasonal Events is a real page: in the sitemap, the nav and the hub as the fourth card', () => {
  const ev = read('events.html');
  assert.ok(/<loc>[^<]*\/events\.html<\/loc>/.test(read('sitemap.xml')), 'events.html is not in the sitemap');
  assert.strictEqual(count(ev, '<h1'), 1, 'events.html must have exactly one <h1>');
  ['index.html', 'menu.html', 'experiences.html'].forEach((p) => {
    assert.ok(/<a [^>]*href="events\.html"[^>]*>Seasonal Events</.test(read(p)), p + ' nav has no Seasonal Events link');
  });
  const hub = read('experiences.html');
  const cards = [...hub.matchAll(/<article class="xp-card[\s\S]*?<\/article>/g)].map((m) => m[0]);
  assert.strictEqual(cards.length, 4, 'the hub should have 4 "ways to gather" cards, has ' + cards.length);
  assert.ok(/href="events\.html"/.test(cards[3]) && /Seasonal Events/.test(cards[3]), 'the fourth hub card is not Seasonal Events');
  assert.ok(!/data:image|natale-event|natale-form/.test(hub), 'the old Natale block (inline images or form) is still on the hub');
});

test('Natale da Cecot: the registration form, both Square links and the Event Google reads', () => {
  const ev = read('events.html');
  const form = /<form\b[^>]*id="natale-form"[\s\S]*?<\/form>/.exec(ev);
  assert.ok(form, 'the Natale registration form is gone');
  assert.ok(/data-subject="Natale da Cecot registration"/.test(form[0]), 'the Natale form subject changed — route.js routes on it');
  assert.ok(/\$40/.test(form[0]), 'the $40 individual seat is missing');
  assert.ok(form[0].includes('data-pay="https://square.link/u/8Zv94WXr"'), 'individual seat Square link changed');
  assert.ok(form[0].includes('data-pay="https://square.link/u/kPKw7Bm0"'), 'family ticket Square link changed');
  assert.ok(/\$120/.test(form[0]), 'the $120 family ticket is missing');
  ['name', 'email', 'ticket', 'seating', 'allergies'].forEach((n) => assert.ok(new RegExp('name="' + n + '"').test(form[0]), 'the Natale form lost its ' + n + ' field'));
  const evs = ldBlocks(ev).flatMap((b) => (b['@graph'] || [b])).filter((x) => x['@type'] === 'Event');
  if (BUILD_DAY <= '2026-12-22') {
    assert.strictEqual(evs.length, 1, 'Natale Event JSON-LD missing');
    assert.strictEqual(evs[0].startDate, '2026-12-22T17:00:00-07:00');
    const prices = evs[0].offers.map((o) => Number(o.price)).sort((a, b) => a - b);
    assert.deepStrictEqual(prices, [40, 120]);
  }
});

test('Natale ends itself after December 22 and the "next celebration" note takes over', () => {
  const ev = read('events.html');
  const wrap = /<div data-show-until="2026-12-22">/.test(ev);
  assert.ok(wrap, 'the Natale sections are not wrapped in data-show-until="2026-12-22"');
  assert.ok(/<form\b[^>]*id="natale-form"/.test(ev.slice(ev.indexOf('data-show-until="2026-12-22"'))), 'the form sits outside the self-ending wrapper');
  const next = /<section[^>]*data-show-from="2026-12-23"[^>]*>/.exec(ev);
  assert.ok(next, 'no "next celebration" section from December 23');
  if (BUILD_DAY <= '2026-12-22') assert.ok(/\shidden\b/.test(next[0]), 'the "next celebration" note shows while Natale is still on');
});

/* School inquiries (Haruun, 2026-12-01): schools can ask about a pasta class
   for their students. It is an inquiry, so it carries no price and no date pill. */
test('schools can ask about a pasta class from the class page, and the FAQ says so', () => {
  const sec = /<section[^>]*id="schools"[\s\S]*?<\/section>/.exec(classes);
  assert.ok(sec, 'the #schools section is gone from sunday-pasta-classes.html');
  ['school', 'grades', 'students', 'name', 'email'].forEach((n) => assert.ok(new RegExp('name="' + n + '"[^>]*required').test(sec[0]), 'the school form lost its required ' + n + ' field'));
  assert.ok(!/name="(guests|class_date|drop_in_date)"/.test(sec[0]), 'the school form posts a booking field and would be filed as a paid class');
  assert.ok(!/\$\s?\d/.test(sec[0].replace(/<!--[\s\S]*?-->/g, '')), 'the school section shows a price');
  assert.ok(/Do you run pasta classes for schools\?/.test(classes) && /href="#schools"/.test(classes), 'the schools FAQ is missing');
});

/* The catering menu (Haruun, 2026-12-01): Erika's catering menu on the page,
   with no prices and no terms; she settles those once the guest reaches out. */
test('the catering page shows every dish on the catering menu, with no prices and no terms', () => {
  const CAT = require('../.claude/catering-data');
  const html = read('catering.html');
  const shown = [...html.matchAll(/<article class="cat-item[^"]*" id="cat-([a-z-]+)">/g)].map((m) => m[1]);
  assert.deepStrictEqual(shown, CAT.offering.map((o) => o.id), 'catering menu cards on the page differ from catering-data.js');
  CAT.offering.forEach((o) => assert.ok(html.includes(escHtml(o.name).replace(/&quot;/g, '"')), o.name + ' is missing from catering.html'));
  const text = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ');
  assert.ok(!/\$\s?\d/.test(text), 'a $ price shows on the catering page: ' + (text.match(/.{0,30}\$\s?\d.{0,20}/) || [''])[0]);
  assert.ok(!/deposit|cancell|payment|refund|terms and conditions|non-refundable/i.test(text), 'the catering page mentions terms: ' + (text.match(/.{0,30}(deposit|cancell|payment|refund).{0,20}/i) || [''])[0]);
  ldBlocks(html).forEach((b) => assert.ok(!/"price"\s*:/.test(JSON.stringify(b)), 'catering JSON-LD carries a price'));
  // Photo blocks, short (Haruun, 2026-12-01: "make it blocks, add photos, too
  // much text and too long"). Every block has a real, light photo and one line.
  CAT.offering.forEach((o) => {
    const card = new RegExp('<article class="cat-item reveal" id="cat-' + o.id + '">([^]*?)</article>').exec(html);
    assert.ok(card, o.id + ': block not found');
    const src = /<img src="([^"]+)" alt="([^"]+)"/.exec(card[1]);
    assert.ok(src, o.id + ': block has no photo with alt text');
    const file = path.join(ROOT, src[1]);
    assert.ok(fs.existsSync(file), o.id + ': photo missing on disk: ' + src[1]);
    assert.ok(fs.statSync(file).size < 200 * 1024, o.id + ': photo is over 200 KB: ' + src[1]);
    assert.ok(o.d.length <= 110, o.id + ': block text is long again (' + o.d.length + ' chars)');
  });
  assert.ok(!/<ul class="cat-item__list">/.test(html), 'the long bullet lists are back on the catering blocks');
});

// Erika's "CECatering Menu 2026" PDF (2026-12-01): filled pasta and gnocchi
// come in trays for 4–20 (not 2–10), desserts are tiramisù and a vegan GF
// panna cotta, and coffee is no longer on the catering menu.
test('catering blocks follow the 2026 catering menu PDF', () => {
  const html = read('catering.html');
  const block = (id) => { const at = html.indexOf('id="cat-' + id + '"'); assert.ok(at > -1, 'no #cat-' + id); return html.slice(at, html.indexOf('</article>', at)); };
  ['filled-pasta', 'gnocchi'].forEach((id) => assert.ok(/Trays for 4 to 20/.test(block(id)), id + ': serves line is not the PDF tray sizes'));
  assert.ok(!/Serves 2 to 10/.test(html), 'the old 2–10 serves line is back');
  const dolci = block('dolci');
  assert.ok(/Panna Cotta/i.test(dolci) && /Tiramis/.test(dolci), 'desserts block lacks tiramisù or panna cotta');
  assert.ok(/images\/catering\/tiramisu\.webp/.test(dolci), 'desserts block does not show the tiramisù photo');
  assert.ok(!/La Condivisione|coffees per pot/.test(html), 'coffee is back on the catering page, but the 2026 catering menu has none');
});

/* An open pasta card hangs below its row; the next group's heading was drawn
   over its button (Haruun's photo, 2026-12-07). The group with the open card
   must be lifted above its neighbours, on the public page and the preview. */
test('market: an open pasta card is lifted above the next group of shapes', () => {
  const rule = '.shape-group:has(.tile[open]){position:relative;z-index:7}';
  assert.ok(require('fs').readFileSync(require('path').join(__dirname, '..', 'pasta-shop.html'), 'utf8').includes(rule), 'pasta-shop.html lost the rule that keeps an open card above the next heading');
  assert.ok(require('../lib/preview/shop-page.js').includes(rule), 'the preview page lost the rule that keeps an open card above the next heading');
});

if (failures.length) {
  console.error('\n' + failures.length + ' FAILED, ' + passed + ' passed\n');
  failures.forEach((f) => console.error('  ✗ ' + f.name + '\n      ' + f.message));
  process.exit(1);
}
console.log('✓ ' + passed + ' build-output tests passed');
