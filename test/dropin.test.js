/* Thursday drop-in dates (lib/classes/dropin.js).
   Haruun, 2026-12-01: the drop-in runs December 3 and 10 and is off
   December 24 and January 7. Before this there was no skip list and no server
   check, so a cancelled Thursday stayed bookable. Checks the list maths, the
   site-manager field, the live content.json, and that api/send.js refuses a
   skipped Thursday. The built page is checked in build-output.test.js. */
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const D = require('../lib/classes/dropin');
const { validatePatch } = require('../lib/cms/validate');
const schema = require('../lib/cms/schema');

let pass = 0;
function t(name, fn) { fn(); pass++; console.log('  ok  ' + name); }

t('lists Thursdays only, from today, today included', () => {
  const l = D.upcoming({ from: '2026-12-01', count: 4 });
  assert.deepStrictEqual(l.map((d) => d.iso), ['2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24']);
  l.forEach((d) => assert.strictEqual(new Date(d.iso + 'T00:00:00Z').getUTCDay(), 4));
  assert.strictEqual(D.upcoming({ from: '2026-12-03', count: 1 })[0].iso, '2026-12-03');
  assert.strictEqual(l[0].label, 'Thursday, December 3, 2026');
});

t('skipped Thursdays drop out and the list still fills to count', () => {
  const l = D.upcoming({ from: '2026-12-01', count: 6, blackout: ['Thursday, December 24, 2026', '2027-01-07'] });
  assert.deepStrictEqual(l.map((d) => d.iso), ['2026-12-03', '2026-12-10', '2026-12-17', '2026-12-31', '2027-01-14', '2027-01-21']);
});

t('first Thursday of the month is NOT skipped (unlike Sundays)', () => {
  const l = D.upcoming({ from: '2027-01-01', count: 1 });
  assert.strictEqual(l[0].iso, '2027-01-07');
});

t('isBookable: any date format, refuses skipped, past and non-Thursday', () => {
  const l = D.upcoming({ from: '2026-12-01', count: 6, blackout: ['2026-12-24'] });
  assert.ok(D.isBookable('Thursday, December 10, 2026', l));
  assert.ok(D.isBookable('2026-12-03', l));
  assert.ok(!D.isBookable('Thursday, December 24, 2026', l));
  assert.ok(!D.isBookable('Thursday, November 26, 2026', l));
  assert.ok(!D.isBookable('Friday, December 4, 2026', l));
  assert.ok(!D.isBookable('', l));
});

t('site manager has the field, in the Pasta Classes tab, and saves dates', () => {
  const f = schema.fieldsByKey.dropInBlackoutDates;
  assert.ok(f, 'dropInBlackoutDates missing from the schema');
  assert.strictEqual(f.group, 'classes');
  assert.strictEqual(f.type, 'list');
  const out = validatePatch({ dropInBlackoutDates: ['Thursday, December 24, 2026', '2027-01-07'] });
  assert.deepStrictEqual(out.dropInBlackoutDates, ['Thursday, December 24, 2026', '2027-01-07']);
});

t('content.json skips December 24, 31 and January 7, keeps December 3 and 10', () => {
  const c = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'content.json'), 'utf8'));
  const l = D.upcoming({ from: '2026-12-01', count: 6, blackout: c.dropInBlackoutDates });
  const isos = l.map((d) => d.iso);
  ['2026-12-24', '2026-12-31', '2027-01-07'].forEach((x) => assert.ok(!isos.includes(x), x + ' still offered'));
  ['2026-12-03', '2026-12-10'].forEach((x) => assert.ok(isos.includes(x), x + ' not offered'));
});

t('api/send.js refuses a drop-in Thursday that is not on the list', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'api', 'send.js'), 'utf8');
  assert.ok(/dropin\.isBookable\(data\.drop_in_date,\s*dropin\.fromContent\(content\)\)/.test(src), 'no drop_in_date check in api/send.js');
  assert.ok(/drop-in is not running that Thursday/.test(src));
});

t('the page pills come from the same list', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '.claude', 'build-experiences.js'), 'utf8');
  assert.ok(/DROP_IN_DATES = require\('\.\.\/lib\/classes\/dropin'\)\.fromContent\(content\)/.test(src));
  assert.ok(!/upcomingWeekdays\(/.test(src), 'old unskippable Thursday generator still in use');
});

console.log('dropin: ' + pass + ' passed');
