/* Which inbox each website form lands in (lib/orders/route.js), and that
   api/send.js actually asks route.js rather than carrying its own copy.

   Haruun, 2026-12-01: catering, private events, pasta classes, Pasta Shop /
   online orders and wholesale go to inquiries@dacecotfood.com. The form
   subjects and fields below are read out of the built pages and js/main.js,
   not retyped, so renaming a form in the generator fails here instead of
   silently sending it back to info@. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { inboxFor, INQUIRIES } = require('../lib/orders/route');

const ROOT = path.join(__dirname, '..');
const STORE = 'info@dacecotfood.com';
let passed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failures.push(name); console.error('  ✗ ' + name + '\n    ' + e.message); }
}

const page = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
// Every form on a built page: its subject and the field names it posts.
function formsOn(file) {
  const html = page(file);
  return [...html.matchAll(/<form\b[^>]*data-subject="([^"]+)"[\s\S]*?<\/form>/g)].map((m) => {
    const fields = {};
    [...m[0].matchAll(/name="([a-z_0-9]+)"/g)].forEach((f) => { if (f[1] !== '_honey') fields[f[1]] = 'x'; });
    return Object.assign(fields, { _subject: m[1].replace(/&mdash;/g, '—').replace(/&amp;/g, '&') });
  });
}
function oneForm(file, re) {
  const f = formsOn(file).filter((x) => re.test(x._subject));
  assert.strictEqual(f.length >= 1, true, file + ' has no form whose subject matches ' + re);
  return f[0];
}
const toInquiries = (file, re) => {
  const data = oneForm(file, re);
  assert.strictEqual(inboxFor(data, STORE), INQUIRIES, data._subject + ' (' + file + ') would go to ' + STORE);
};

test('the catering quote form goes to inquiries@', () => toInquiries('catering.html', /^Catering/));
test('private event inquiries go to inquiries@', () => toInquiries('private-events.html', /^Private Event/));
test('Sunday pasta class bookings go to inquiries@', () => toInquiries('sunday-pasta-classes.html', /Sunday Pasta Class/));
test('Thursday pasta drop-in bookings go to inquiries@', () => toInquiries('sunday-pasta-classes.html', /Drop-In/));
test('wholesale inquiries go to inquiries@', () => toInquiries('pasta-shop.html', /^Wholesale/));

test('Pasta Shop / online orders go to inquiries@', () => {
  const m = /omForm\.dataset\.subject = '([^']+)'/.exec(page('js/main.js'));
  assert.ok(m, 'js/main.js no longer sets the Pasta Shop order subject — update this test and route.js');
  assert.strictEqual(inboxFor({ _subject: m[1] + 'Rigatoni', item: 'Rigatoni', quantity: '1' }, STORE), INQUIRIES);
});

test('Visit Us messages about catering, private events, classes or wholesale go to inquiries@', () => {
  assert.ok(page('visit-us.html').includes('<option>Catering</option>'), 'the Visit Us form no longer offers "Catering" — update route.js to match');
  const data = oneForm('visit-us.html', /New Message/);
  ['Catering', 'Private Events', 'Pasta Classes', 'Wholesale'].forEach((type) => {
    assert.ok(page('visit-us.html').includes('<option>' + type + '</option>'), 'the Visit Us form no longer offers ' + type);
    assert.strictEqual(inboxFor(Object.assign({}, data, { inquiry_type: type }), STORE), INQUIRIES, 'Visit Us + ' + type + ' would go to ' + STORE);
  });
});

test('school pasta inquiries go to inquiries@, filed as an inquiry with no price — never as a Sunday booking', () => {
  const data = oneForm('sunday-pasta-classes.html', /^School Pasta Inquiry/);
  assert.strictEqual(inboxFor(data, STORE), INQUIRIES, 'the school form would go to ' + STORE);
  const sub = require('../lib/orders/submission');
  assert.strictEqual(sub.detectType(data._subject, data), 'contact', 'the school form would be filed as ' + sub.detectType(data._subject, data));
  const rec = sub.normalize(Object.assign({}, data, { school: 'Ritchie School', grades: 'Grade 5', students: '24' }));
  assert.strictEqual(rec.amount_cents, null, 'a school inquiry was priced');
  assert.strictEqual(rec.details.school, 'Ritchie School', 'the admin would not see which school asked');
  assert.strictEqual(rec.details.students, '24');
});
test('the Natale form on the Seasonal Events page goes to inquiries@', () => toInquiries('events.html', /^Natale da Cecot registration$/));
test('Natale registrations still go to inquiries@', () => {
  assert.strictEqual(inboxFor({ _subject: 'Natale da Cecot registration' }, STORE), INQUIRIES);
});

test('a general Visit Us message and an old table reservation stay on the store inbox', () => {
  const data = oneForm('visit-us.html', /New Message/);
  assert.strictEqual(inboxFor(Object.assign({}, data, { inquiry_type: 'General Inquiry' }), STORE), STORE);
  assert.strictEqual(inboxFor(Object.assign({}, data, { inquiry_type: 'Reservation Question' }), STORE), STORE);
  assert.strictEqual(inboxFor({ _subject: 'Table Reservation — da Cecot', reservation_date: '2026-12-05', party_size: '2' }, STORE), STORE);
  assert.strictEqual(inboxFor({}, STORE), STORE);
});

test('api/send.js routes through route.js', () => {
  const src = page('api/send.js');
  assert.ok(/require\('\.\.\/lib\/orders\/route'\)\.inboxFor\(data, TO\)/.test(src),
    'api/send.js does not ask lib/orders/route.js for the inbox');
  assert.ok(!/isNatale \?/.test(src), 'api/send.js still carries its own Natale-only routing');
});

if (failures.length) { console.error('\n' + failures.length + ' FAILED, ' + passed + ' passed\n'); process.exit(1); }
console.log('✓ ' + passed + ' routing tests passed');
