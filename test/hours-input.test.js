/* The site manager's hours fields (lib/cms/hours-input.js via validatePatch).

   Erika, 2026-12-01: she could not change her hours — the field refused
   everything but 24-hour "12:00-16:00". Each case below goes in through
   validatePatch (the exact call api/admin/content.js makes on Save) and comes
   out through lib/cms/hours.js parseDay + fmtRange (what the site prints), so a
   pass means "typed this, guests see that", not just "the parser agrees with
   itself". */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { validatePatch } = require('../lib/cms/validate');
const { parseDay, fmtRange } = require('../lib/cms/hours');

let passed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failures.push(name); console.error('  ✗ ' + name + '\n    ' + e.message); }
}

const save = (typed) => validatePatch({ hoursMon: typed }).hoursMon;
const shown = (typed) => parseDay(save(typed)).map(fmtRange).join(', ') || 'closed';

const READS = [
  // typed                          stored                      what the site shows
  ['12pm-4pm',                      '12:00-16:00',              '12 – 4 PM'],
  ['12pm-4pm, 5pm-9pm',             '12:00-16:00, 17:00-21:00', '12 – 4 PM, 5 – 9 PM'],
  ['11:30 AM - 3 PM',               '11:30-15:00',              '11:30 AM – 3 PM'],
  ['11:30am-3pm',                   '11:30-15:00',              '11:30 AM – 3 PM'],
  ['4:30-8pm',                      '16:30-20:00',              '4:30 – 8 PM'],
  ['4:30pm - 8:00pm',               '16:30-20:00',              '4:30 – 8 PM'],
  ['noon-4pm',                      '12:00-16:00',              '12 – 4 PM'],
  ['12-4',                          '12:00-16:00',              '12 – 4 PM'],
  ['12:00 - 4:00',                  '12:00-16:00',              '12 – 4 PM'],
  ['12-4, 5-9',                     '12:00-16:00, 17:00-21:00', '12 – 4 PM, 5 – 9 PM'],
  ['11-3',                          '11:00-15:00',              '11 AM – 3 PM'],
  ['12–4',                          '12:00-16:00',              '12 – 4 PM'],
  ['12 to 4',                       '12:00-16:00',              '12 – 4 PM'],
  ['12-4 and 5-9',                  '12:00-16:00, 17:00-21:00', '12 – 4 PM, 5 – 9 PM'],
  ['12:00-16:00; 17:00-21:00',      '12:00-16:00, 17:00-21:00', '12 – 4 PM, 5 – 9 PM'],
  ['12.00-16.00',                   '12:00-16:00',              '12 – 4 PM'],
  ['5pm-midnight',                  '17:00-23:59',              '5 – 11:59 PM'],
  // 24-hour input keeps working exactly as before.
  ['12:00-16:00, 17:00-21:00',      '12:00-16:00, 17:00-21:00', '12 – 4 PM, 5 – 9 PM'],
  ['16:30-20:00',                   '16:30-20:00',              '4:30 – 8 PM'],
  ['9:00-17:00',                    '09:00-17:00',              '9 AM – 5 PM'],
  ['Closed',                        'closed',                   'closed'],
  ['closed',                        'closed',                   'closed'],
];

READS.forEach(([typed, stored, site]) => {
  test('"' + typed + '" saves as "' + stored + '" and the site shows "' + site + '"', () => {
    assert.strictEqual(save(typed), stored);
    assert.strictEqual(shown(typed), site);
  });
});

const REFUSED = [
  ['5pm-1am', /after midnight/],
  ['4pm-noon', /closes before it opens/],
  ['12-4, 3-9', /overlap/],
  ['lunch and dinner', /could not read/],
  ['12-4, 5-7, 8-9, 10-11', /at most 3/],
  ['13pm-4pm', /could not read/],
];
REFUSED.forEach(([typed, why]) => {
  test('"' + typed + '" is refused with a sentence that says how to type it', () => {
    let err;
    try { save(typed); } catch (e) { err = e; }
    assert.ok(err, 'saved "' + typed + '" as ' + JSON.stringify(err ? '' : save(typed)));
    assert.strictEqual(err.field, 'hoursMon', 'the refusal does not name the field, so the admin cannot point at it');
    assert.ok(why.test(err.message), 'message was: ' + err.message);
    assert.ok(/12pm-4pm/.test(err.message), 'the refusal does not show an example she can copy: ' + err.message);
  });
});

test('every hours value already in content.json saves back unchanged', () => {
  const content = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'content.json'), 'utf8'));
  const keys = Object.keys(content).filter((k) => /^hours(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/.test(k));
  assert.ok(keys.length >= 1, 'content.json has no hours fields');
  keys.forEach((k) => assert.strictEqual(validatePatch({ [k]: content[k] })[k], content[k], k + ' would change on its next save'));
});

test('the admin keeps a refused save on screen and under its field', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'admin', 'admin.js'), 'utf8');
  assert.ok(/showFieldError\(r\.body\.field, msg\)/.test(src), 'saveGroup no longer puts the refusal under the field');
  assert.ok(/toast\(msg, 'err', true\)/.test(src), 'a refused save is back to the 3-second toast');
  assert.ok(/f\.type !== 'hours'/.test(src), 'saveGroup no longer writes the stored hours back into the field');
  // The 12-second error toast sits over the Save button; in the browser it
  // swallowed the retry click until it let clicks through.
  const css = fs.readFileSync(path.join(__dirname, '..', 'admin', 'admin.css'), 'utf8');
  assert.ok(/\.toast \{[^}]*pointer-events: none/.test(css), 'the toast blocks clicks on the Save button under it');
});

if (failures.length) { console.error('\n' + failures.length + ' FAILED, ' + passed + ' passed\n'); process.exit(1); }
console.log('✓ ' + passed + ' hours-input tests passed');
