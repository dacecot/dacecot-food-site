/* Which inbox each website form lands in (lib/orders/route.js), and that
   api/send.js actually asks route.js rather than carrying its own copy.

   Haruun, 2026-12-01: "All catering requests and the form should go to
   inquiries@dacecotfood.com". The subjects below are read out of the built
   pages, not retyped, so renaming a form's subject in the generator fails
   here instead of silently sending catering back to info@. */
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

const subjectOn = (file) => {
  const m = /data-subject="([^"]+)"/.exec(fs.readFileSync(path.join(ROOT, file), 'utf8'));
  assert.ok(m, file + ' has no form subject');
  return m[1].replace(/&mdash;/g, '—');
};

test('the catering quote form goes to inquiries@', () => {
  const subject = subjectOn('catering.html');
  assert.strictEqual(inboxFor({ _subject: subject, name: 'A' }, STORE), INQUIRIES, subject + ' would go to ' + STORE);
});

test('a contact-form message with inquiry type Catering goes to inquiries@', () => {
  const page = fs.readFileSync(path.join(ROOT, 'visit-us.html'), 'utf8');
  assert.ok(page.includes('<option>Catering</option>'), 'the Visit Us form no longer offers "Catering" — update route.js to match');
  assert.strictEqual(inboxFor({ _subject: subjectOn('visit-us.html'), inquiry_type: 'Catering' }, STORE), INQUIRIES);
});

test('Natale registrations still go to inquiries@', () => {
  assert.strictEqual(inboxFor({ _subject: 'Natale da Cecot registration' }, STORE), INQUIRIES);
});

test('every other form still goes to the store inbox', () => {
  assert.strictEqual(inboxFor({ _subject: subjectOn('visit-us.html'), inquiry_type: 'Private Events' }, STORE), STORE);
  assert.strictEqual(inboxFor({ _subject: 'Private Event Inquiry — da Cecot' }, STORE), STORE);
  assert.strictEqual(inboxFor({ _subject: 'Sunday Pasta Class Booking — da Cecot' }, STORE), STORE);
  assert.strictEqual(inboxFor({}, STORE), STORE);
});

test('api/send.js routes through route.js', () => {
  const src = fs.readFileSync(path.join(ROOT, 'api', 'send.js'), 'utf8');
  assert.ok(/require\('\.\.\/lib\/orders\/route'\)\.inboxFor\(data, TO\)/.test(src),
    'api/send.js does not ask lib/orders/route.js for the inbox — catering would go to info@');
  assert.ok(!/isNatale \?/.test(src), 'api/send.js still carries its own Natale-only routing');
});

if (failures.length) { console.error('\n' + failures.length + ' FAILED, ' + passed + ' passed\n'); process.exit(1); }
console.log('✓ ' + passed + ' routing tests passed');
