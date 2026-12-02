/* ============================================================
   da Cecot — the Monthly Specialty Menu (Haruun, 2026-12-01).

   What would go wrong quietly here:
     1. The menu card pointing at last month's menu, or at the December
        holiday menus in January.
     2. Erika reminded on the wrong day, or many times a day (the reminder
        endpoint is hit every 30 minutes).
     3. An email going out with no MENU_REMINDER_EMAIL set. Nothing may be
        mailed until Haruun has tested it to his own inbox and set the env var.
     4. A save storing a PDF path that is not one we uploaded (an outside URL,
        or ../content.json).
     5. A PDF upload losing a piece and committing a broken file.

   Plain node, no framework. Run: npm test
   ============================================================ */

const assert = require('assert');
const path = require('path');

const S = require('../lib/cms/specialty');
const { validatePatch } = require('../lib/cms/validate');

let passed = 0;
const failures = [];
const queue = [];
function test(name, fn) { queue.push({ name, fn }); }

const content = (o) => (k) => (o && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : '');
const PDF = 'menus/specialty/january-menu-1a2b3c4d.pdf';

/* ---------- the menu card ---------- */
test('December with no upload: the card goes to the holiday menus on Pasta & Market', () => {
  const s = S.slot(content({}), '2026-12-01');
  assert.strictEqual(s.href, 'pasta-shop.html#holidays');
  assert.ok(!s.newTab);
  assert.strictEqual(S.slot(content({}), '2026-12-31').href, 'pasta-shop.html#holidays');
});

test('January with no upload: the card says coming soon and links nothing', () => {
  const s = S.slot(content({}), '2027-01-01');
  assert.strictEqual(s.href, undefined, 'a January card with nothing uploaded still links ' + s.href);
  assert.ok(!s.cta);
});

test('an uploaded PDF shows in its own month, opens in a new tab, and names its month', () => {
  const s = S.slot(content({ specialtyMenuPdf: PDF, specialtyMenuMonth: '2027-01' }), '2027-01-01');
  assert.strictEqual(s.href, PDF);
  assert.strictEqual(s.newTab, true);
  assert.strictEqual(s.cta, 'See the January menu');
  assert.ok(s.d.includes('January 2027'));
  const n = S.slot(content({ specialtyMenuPdf: PDF, specialtyMenuNote: 'Truffle season.' }), '2027-01-03');
  assert.strictEqual(n.d, 'Truffle season.');
});

test('a PDF path that is not one of our uploads is ignored by the card', () => {
  ['https://evil.example/x.pdf', 'menus/specialty/../../content.json', 'menus/pasta-menu.pdf', 'menus/specialty/x.exe']
    .forEach((p) => assert.notStrictEqual(S.slot(content({ specialtyMenuPdf: p }), '2027-02-01').href, p, p + ' was linked'));
});

/* Audit 2026-12-01: a PDF won whatever month it was for, so a January menu
   uploaded on Dec 28 knocked the holiday menus off before New Year's pickup,
   and a skipped month left last month's menu up. */
test('a PDF for next month waits for the 1st; a past month comes down to coming soon', () => {
  const jan = content({ specialtyMenuPdf: PDF, specialtyMenuMonth: '2027-01' });
  assert.strictEqual(S.slot(jan, '2026-12-28').href, 'pasta-shop.html#holidays', 'the January PDF replaced the holiday menus in December');
  assert.strictEqual(S.slot(jan, '2027-01-31').href, PDF);
  assert.strictEqual(S.slot(jan, '2027-02-01').href, undefined, 'January\'s menu is still up in February');
  const feb = content({ specialtyMenuPdf: PDF, specialtyMenuMonth: '2027-02' });
  assert.strictEqual(S.slot(feb, '2027-01-28').href, undefined, 'the February PDF went up in January');
  // A December PDF beats the holiday link in December.
  assert.strictEqual(S.slot(content({ specialtyMenuPdf: PDF, specialtyMenuMonth: '2026-12' }), '2026-12-05').href, PDF);
  // No month set: shows until it is replaced.
  assert.strictEqual(S.slot(content({ specialtyMenuPdf: PDF }), '2027-06-01').href, PDF);
});

test('the windows a page prints cover every day from the build on, one at a time', () => {
  const jan = content({ specialtyMenuPdf: PDF, specialtyMenuMonth: '2027-01' });
  const w = S.windows(jan, '2026-12-28');
  assert.deepStrictEqual(w.map((x) => [x.key, x.from || null, x.until || null]),
    [['holiday', null, '2026-12-31'], ['pdf', '2027-01-01', '2027-01-31'], ['soon', '2027-02-01', null]]);
  // Leap-year February ends on the 29th.
  const feb = S.windows(content({ specialtyMenuPdf: PDF, specialtyMenuMonth: '2028-02' }), '2028-01-28');
  assert.strictEqual(feb[1].until, '2028-02-29');
});

/* ---------- reminders ---------- */
test('the 28th: upload next month, including across the year end', () => {
  const r = S.reminderFor('2026-12-28', content({}));
  assert.ok(r && r.kind === 'specialty-menu');
  assert.ok(r.body.includes('January 2027'), r.body);
  assert.strictEqual(r.link, 'content:specialty');
  assert.ok(S.reminderFor('2027-02-28', content({})).body.includes('March 2027'));
});

test('the 1st: says whether this month\'s menu is up', () => {
  const up = S.reminderFor('2027-01-01', content({ specialtyMenuPdf: PDF, specialtyMenuMonth: '2027-01' }));
  assert.strictEqual(up.title, 'January 2027 specialty menu is up');
  const old = S.reminderFor('2027-02-01', content({ specialtyMenuPdf: PDF, specialtyMenuMonth: '2027-01' }));
  assert.strictEqual(old.title, 'Upload the February 2027 specialty menu');
  assert.ok(old.body.includes('January 2027 menu has come down'), old.body);
  const none = S.reminderFor('2027-01-01', content({}));
  assert.ok(none.body.includes('reads “Coming soon”'), none.body);
  // A PDF saved with no month: never "there is no menu on the website".
  const blank = S.reminderFor('2027-01-01', content({ specialtyMenuPdf: PDF }));
  assert.ok(blank.body.includes('no month set') && !/no specialty menu/.test(blank.body), blank.body);
});

test('no "upload December" nag on Dec 1: the holiday menus are December\'s menu', () => {
  assert.strictEqual(S.reminderFor('2026-12-01', content({})), null);
});

test('the 28th stays quiet when next month is already uploaded', () => {
  assert.strictEqual(S.reminderFor('2026-12-28', content({ specialtyMenuPdf: PDF, specialtyMenuMonth: '2027-01' })), null);
});

test('no reminder on any other day', () => {
  ['2026-12-02', '2026-12-27', '2026-12-29', '2026-12-31', '2027-02-27', '2027-03-15'].forEach((d) =>
    assert.strictEqual(S.reminderFor(d, content({})), null, d + ' raised a reminder'));
});

/* ---------- what a save may store ---------- */
test('a save keeps only our own uploaded PDF paths and real months', () => {
  assert.strictEqual(validatePatch({ specialtyMenuPdf: PDF }).specialtyMenuPdf, PDF);
  assert.strictEqual(validatePatch({ specialtyMenuPdf: '' }).specialtyMenuPdf, '');
  ['https://evil.example/x.pdf', 'menus/specialty/../../content.json', 'menus/pasta-menu.pdf', 'images/x.jpg']
    .forEach((p) => assert.throws(() => validatePatch({ specialtyMenuPdf: p }), /must be a PDF uploaded here/, p + ' was accepted'));
  assert.strictEqual(validatePatch({ specialtyMenuMonth: '2027-01' }).specialtyMenuMonth, '2027-01');
  ['2027-13', '2027-1', 'January', '2027-01-01'].forEach((m) =>
    assert.throws(() => validatePatch({ specialtyMenuMonth: m }), /must be a month/, m + ' was accepted'));
});

/* ---------- the chunked PDF upload ---------- */
// Swap the modules upload.js reaches for (auth, the GitHub store, the settings
// table) for in-memory fakes, so nothing is committed or written to disk.
function loadUpload() {
  const settings = new Map();
  const written = [];
  const stub = (rel, exports) => { const p = require.resolve(rel); require.cache[p] = { id: p, filename: p, loaded: true, exports }; };
  stub('../lib/cms/auth', { requireAuth: () => ({ user: 'test' }) });
  stub('../lib/cms/store', { writeFile: async (rel, buf) => { written.push({ rel, buf }); return rel; }, writeImage: async () => '' });
  stub('../lib/orders/store', {
    init: async () => {},
    getSetting: async (k) => (settings.has(k) ? settings.get(k) : null),
    setSetting: async (k, v) => { if (v === null) settings.delete(k); else settings.set(k, v); }
  });
  delete require.cache[require.resolve('../api/admin/upload')];
  return { handler: require('../api/admin/upload'), settings, written };
}
function call(handler, body) {
  return new Promise((resolve) => {
    const res = { code: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; },
      json(j) { resolve({ code: this.code, body: j }); return this; } };
    handler({ method: 'POST', headers: {}, body }, res);
  });
}
const fakePdf = (bytes) => Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(bytes, 0x41)]);
const ID = '0123456789abcdef';

test('a PDF sent in pieces is put back together, committed under menus/specialty/, and the pieces cleared', async () => {
  const { handler, settings, written } = loadUpload();
  const file = fakePdf(5 * 1024 * 1024);
  const b64 = file.toString('base64');
  const PIECE = 3 * 1024 * 1024;
  const pieces = [];
  for (let i = 0; i < b64.length; i += PIECE) pieces.push(b64.slice(i, i + PIECE));
  assert.ok(pieces.length >= 2, 'test file should need several pieces');
  let last;
  for (let i = 0; i < pieces.length; i++) last = await call(handler, { kind: 'pdf', id: ID, index: i, total: pieces.length, chunk: pieces[i], filename: 'January Menu.pdf' });
  assert.strictEqual(last.code, 200, JSON.stringify(last.body));
  assert.ok(S.validPdf(last.body.path), 'stored at ' + last.body.path + ', which a save would refuse');
  assert.ok(/^menus\/specialty\/january-menu-[0-9a-f]{8}\.pdf$/.test(last.body.path), last.body.path);
  assert.strictEqual(written.length, 1);
  assert.ok(written[0].buf.equals(file), 'the committed file is not the file that was sent');
  assert.strictEqual(settings.size, 0, 'pieces left behind in site_settings');
});

test('a missing piece is refused, nothing is committed', async () => {
  const { handler, written, settings } = loadUpload();
  const b64 = fakePdf(4 * 1024 * 1024).toString('base64');
  const r = await call(handler, { kind: 'pdf', id: ID, index: 1, total: 2, chunk: b64.slice(3 * 1024 * 1024), filename: 'x.pdf' });
  assert.strictEqual(r.code, 409, JSON.stringify(r.body));
  assert.strictEqual(written.length, 0);
  assert.strictEqual(settings.size, 0, 'a refused upload left pieces in site_settings');
});

test('an upload abandoned halfway is wiped by the next one, and its pieces never mix in', async () => {
  const { handler, settings, written } = loadUpload();
  const b64 = fakePdf(5 * 1024 * 1024).toString('base64');
  const PIECE = 3 * 1024 * 1024;
  const pieces = [];
  for (let i = 0; i < b64.length; i += PIECE) pieces.push(b64.slice(i, i + PIECE));
  // First try: only piece 0 arrives, then the tab is closed.
  await call(handler, { kind: 'pdf', id: 'aaaaaaaaaaaaaaaa', index: 0, total: pieces.length, chunk: pieces[0], filename: 'x.pdf' });
  assert.ok(settings.size > 0);
  // Second try, new id: the last piece must not assemble with the old piece 0.
  let r;
  for (let i = 0; i < pieces.length; i++) r = await call(handler, { kind: 'pdf', id: ID, index: i, total: pieces.length, chunk: pieces[i], filename: 'x.pdf' });
  assert.strictEqual(r.code, 200, JSON.stringify(r.body));
  assert.strictEqual(written.length, 1);
  assert.strictEqual(settings.size, 0, 'pieces left behind');
  // A last piece arriving for an id whose first piece was overwritten is refused, not glued together.
  await call(handler, { kind: 'pdf', id: 'bbbbbbbbbbbbbbbb', index: 0, total: 2, chunk: pieces[0], filename: 'x.pdf' });
  const mixed = await call(handler, { kind: 'pdf', id: 'cccccccccccccccc', index: 1, total: 2, chunk: pieces[1], filename: 'x.pdf' });
  assert.strictEqual(mixed.code, 409, 'pieces of two uploads were put together');
  assert.strictEqual(written.length, 1);
  assert.strictEqual(settings.size, 0);
});

test('a file that is not a PDF is refused, nothing is committed', async () => {
  const { handler, written } = loadUpload();
  const r = await call(handler, { kind: 'pdf', id: ID, index: 0, total: 1, chunk: Buffer.from('<html>not a pdf</html>').toString('base64'), filename: 'x.pdf' });
  assert.strictEqual(r.code, 400);
  assert.ok(/not a PDF/.test(r.body.error), r.body.error);
  assert.strictEqual(written.length, 0);
});

test('a malformed upload id is refused', async () => {
  const { handler } = loadUpload();
  const r = await call(handler, { kind: 'pdf', id: '../../x', index: 0, total: 1, chunk: 'JVBERi0=', filename: 'x.pdf' });
  assert.strictEqual(r.code, 400);
});

/* ---------- the cron reminder ---------- */
function deps(opts) {
  const seen = new Set();
  const log = { bell: 0, push: 0, mail: [] };
  return {
    log,
    d: Object.assign({
      content: {},
      notifications: { createOncePerDay: async (n) => { const k = n.kind; if (seen.has(k)) return null; seen.add(k); log.bell++; return { id: 1 }; } },
      push: { fanout: async () => { log.push++; } },
      mailer: { deliver: async (to, subj) => { log.mail.push({ to, subj }); return { ok: true }; }, wrap: (h) => h, esc: (s) => s }
    }, opts)
  };
}
const { specialtyReminder } = require('../api/cron/reminders');

test('the cron reminds once a day: bell + push on the first run, nothing on the next', async () => {
  const { d, log } = deps({ emailTo: '' });
  const a = await specialtyReminder('2026-12-28', d);
  const b = await specialtyReminder('2026-12-28', d);
  assert.deepStrictEqual([a.notified, b.already], [true, true]);
  assert.deepStrictEqual([log.bell, log.push], [1, 1], 'second run of the day notified again');
});

test('the cron does nothing on an ordinary day', async () => {
  const { d, log } = deps({ emailTo: 'someone@example.com' });
  const r = await specialtyReminder('2026-12-15', d);
  assert.strictEqual(r.due, false);
  assert.deepStrictEqual([log.bell, log.push, log.mail.length], [0, 0, 0]);
});

test('no email unless MENU_REMINDER_EMAIL is set', async () => {
  const saved = process.env.MENU_REMINDER_EMAIL;
  delete process.env.MENU_REMINDER_EMAIL;
  try {
    const { d, log } = deps();          // no emailTo override: reads the env
    const r = await specialtyReminder('2027-01-01', d);
    assert.strictEqual(r.emailed, false);
    assert.strictEqual(log.mail.length, 0, 'emailed ' + JSON.stringify(log.mail) + ' with MENU_REMINDER_EMAIL unset');
  } finally { if (saved !== undefined) process.env.MENU_REMINDER_EMAIL = saved; }
});

test('with MENU_REMINDER_EMAIL set, one email to that address only', async () => {
  const saved = process.env.MENU_REMINDER_EMAIL;
  process.env.MENU_REMINDER_EMAIL = 'menus-test@example.com';
  try {
    const { d, log } = deps();
    await specialtyReminder('2027-01-28', d);
    await specialtyReminder('2027-01-28', d);
    assert.deepStrictEqual(log.mail.map((m) => m.to), ['menus-test@example.com']);
  } finally { if (saved === undefined) delete process.env.MENU_REMINDER_EMAIL; else process.env.MENU_REMINDER_EMAIL = saved; }
});

(async () => {
  for (const t of queue) {
    try { await t.fn(); passed++; }
    catch (e) { failures.push({ name: t.name, message: e && e.message }); }
  }
  if (failures.length) {
    console.error('\n' + failures.length + ' FAILED, ' + passed + ' passed\n');
    failures.forEach((f) => console.error('  ✗ ' + f.name + '\n      ' + f.message));
    process.exit(1);
  }
  console.log('✓ ' + passed + ' specialty-menu tests passed');
})();
