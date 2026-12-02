/* Thursday drop-in dates (lib/classes/dropin.js).
   Haruun, 2026-12-01: runs Dec 3, 10 and 17; off Dec 24, Dec 31, January and
   February; "don't have it auto generate — wait for Erika to provide new
   dates". So the drop-in offers exactly the dates in `dropInDates`, nothing
   generated. Checks the list maths, the site-manager field, the live
   content.json, and — by calling api/send.js with sending stubbed out — that
   the server takes a listed date and refuses an unlisted, past or missing one.
   The built page is checked in build-output.test.js. */
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const D = require('../lib/classes/dropin');
const { validatePatch } = require('../lib/cms/validate');
const schema = require('../lib/cms/schema');

let passed = 0;
const failures = [];
function t(name, fn) { try { fn(); passed++; } catch (e) { failures.push({ name, message: e && e.message }); } }

t('offers only the listed dates, oldest first, from today (today included)', () => {
  const l = D.upcoming({ from: '2026-12-03', dates: ['2026-12-17', 'Thursday, December 3, 2026', '2026-11-26', 'nonsense', '2026-12-17'] });
  assert.deepStrictEqual(l.map((d) => d.iso), ['2026-12-03', '2026-12-17']);
  assert.strictEqual(l[0].label, 'Thursday, December 3, 2026');
});

t('generates nothing: no listed dates means no dates', () => {
  assert.deepStrictEqual(D.upcoming({ from: '2026-12-01', dates: [] }), []);
  assert.deepStrictEqual(D.upcoming({ from: '2026-12-18', dates: ['2026-12-03', '2026-12-17'] }), []);
});

t('isBookable: listed and upcoming only, any date format', () => {
  const l = D.upcoming({ from: '2026-12-01', dates: ['2026-12-03', '2026-12-10'] });
  assert.ok(D.isBookable('Thursday, December 10, 2026', l));
  assert.ok(D.isBookable('2026-12-03', l));
  assert.ok(!D.isBookable('Thursday, December 17, 2026', l));
  assert.ok(!D.isBookable('', l));
});

t('site manager: "Thursday drop-in dates" in the Pasta Classes tab, saves dates', () => {
  const f = schema.fieldsByKey.dropInDates;
  assert.ok(f, 'dropInDates missing from the schema');
  assert.strictEqual(f.group, 'classes');
  assert.strictEqual(f.type, 'list');
  assert.ok(!schema.fieldsByKey.dropInBlackoutDates, 'the old skip list should be gone');
  const out = validatePatch({ dropInDates: ['Thursday, January 14, 2027', '2027-01-21'] });
  assert.deepStrictEqual(out.dropInDates, ['Thursday, January 14, 2027', '2027-01-21']);
});

t('content.json: Dec 17 only (Dec 3 and 10 taken off, Haruun 2026-12-01) — nothing Dec 24 onward, nothing in Jan or Feb', () => {
  const c = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'content.json'), 'utf8'));
  const isos = D.upcoming({ from: '2026-12-01', dates: c.dropInDates }).map((d) => d.iso);
  assert.deepStrictEqual(isos.filter((x) => x <= '2026-12-17'), ['2026-12-17']);
  ['2026-12-24', '2026-12-31'].forEach((x) => assert.ok(!isos.includes(x), x + ' is offered'));
  assert.ok(!isos.some((x) => x >= '2027-01-01' && x < '2027-03-01'), 'a January/February date is offered');
});

t('the page pills come from the same list', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '.claude', 'build-experiences.js'), 'utf8');
  assert.ok(/DROP_IN_DATES = require\('\.\.\/lib\/classes\/dropin'\)\.fromContent\(content\)/.test(src));
});

/* api/send.js, called for real. global.fetch is stubbed before it loads, so
   nothing is sent; the date list is injected so this holds after December. */
async function serverTests() {
  const STORE = path.join(__dirname, '../.data/submissions.json');
  let snapshot = null;
  try { snapshot = fs.readFileSync(STORE, 'utf8'); } catch (e) { /* none */ }
  try { fs.mkdirSync(path.dirname(STORE), { recursive: true }); fs.writeFileSync(STORE, '[]'); } catch (e) {}
  const content = require('../lib/cms/content');
  const realList = content.list;
  const LISTED = '2099-01-15';
  content.list = (key) => (key === 'dropInDates' ? [LISTED] : realList(key));
  process.env.RESEND_API_KEY = 're_TEST_NEVER_SENT';
  process.env.RESEND_FROM = 'da Cecot <test@local.invalid>';
  process.env.RESEND_TO = 'store@local.invalid';
  delete process.env.DATABASE_URL;
  const realFetch = global.fetch;
  global.fetch = async () => ({ ok: true, status: 200, text: async () => '', json: async () => ({ id: 'test' }) });
  const handler = require('../api/send.js');
  const post = async (payload) => {
    const r = { _s: 0, _j: null };
    r.status = (c) => { r._s = c; return r; };
    r.json = (j) => { r._j = j; return r; };
    r.setHeader = () => {};
    await handler({ method: 'POST', headers: {}, body: payload }, r);
    return r;
  };
  const dropIn = (date) => Object.assign({
    _subject: 'Pasta Drop-In Reservation — da Cecot', guests: '2',
    name: 'Anna Rossi', phone: '780-555-0100', email: 'anna@example.invalid'
  }, date === undefined ? {} : { drop_in_date: date });
  const check = async (name, fn) => { try { await fn(); passed++; } catch (e) { failures.push({ name, message: e && e.message }); } };
  try {
    await check('server takes a listed drop-in date (the control)', async () => {
      const r = await post(dropIn('Thursday, January 15, 2099'));
      assert.strictEqual(r._s, 200, JSON.stringify(r._j));
    });
    await check('server refuses a date Erika did not list', async () => {
      const r = await post(dropIn('Thursday, January 22, 2099'));
      assert.strictEqual(r._s, 409, JSON.stringify(r._j));
      assert.ok(/not running that day/.test(r._j.error), r._j.error);
    });
    await check('server refuses a past date', async () => {
      const r = await post(dropIn('Thursday, December 3, 2026'));
      assert.strictEqual(r._s, 409, JSON.stringify(r._j));
    });
    await check('server refuses a drop-in booking with no date', async () => {
      const r = await post(dropIn(undefined));
      assert.strictEqual(r._s, 400, JSON.stringify(r._j));
      assert.ok(/pick a drop-in date/.test(r._j.error), r._j.error);
    });
  } finally {
    content.list = realList;
    global.fetch = realFetch;
    if (snapshot === null) fs.rmSync(STORE, { force: true });
    else fs.writeFileSync(STORE, snapshot);
  }
}

serverTests().then(() => {
  if (failures.length) {
    console.error(failures.length + ' FAILED, ' + passed + ' passed');
    failures.forEach((f) => console.error('  ✗ ' + f.name + '\n      ' + f.message));
    process.exit(1);
  }
  console.log('✓ ' + passed + ' drop-in tests passed');
});
