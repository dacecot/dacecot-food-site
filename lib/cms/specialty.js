/* ============================================================
   da Cecot — the Monthly Specialty Menu (Haruun, 2026-12-01).
   Erika uploads one PDF a month in the site manager ("Monthly Specialty
   Menu"); the menu page's card links to it. She is reminded on the 28th (get
   next month's ready) and on the 1st (is this month's up?) by the daily cron:
   a bell alert + phone push, and an email only to MENU_REMINDER_EMAIL when
   that env var is set (unset = no email, so nothing is mailed until Haruun
   has tested it to his own inbox and set it).

   Pure functions here; the cron (api/cron/reminders.js) and the generator
   (.claude/build.js) both call them, and test/specialty.test.js holds them.
   All dates are Edmonton calendar days 'YYYY-MM-DD'.
   ============================================================ */

const PDF_PATH = /^menus\/specialty\/[a-z0-9][a-z0-9-]{0,60}\.pdf$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// December 2026's specialty menu is the Christmas + New Year's take-home
// menus already on the Pasta & Market page. Until Erika uploads a PDF, the card
// links there through this day; after it, with no upload, the card reads
// "Coming soon" instead of pointing at an old month.
const HOLIDAY_UNTIL = '2026-12-31';

function monthLabel(ym) {
  if (!MONTH.test(String(ym || ''))) return '';
  return MONTHS[+ym.slice(5, 7) - 1] + ' ' + ym.slice(0, 4);
}
function nextMonth(ym) {
  let y = +ym.slice(0, 4), m = +ym.slice(5, 7) + 1;
  if (m > 12) { m = 1; y += 1; }
  return y + '-' + String(m).padStart(2, '0');
}
function validPdf(p) { return PDF_PATH.test(String(p || '')) && String(p).indexOf('..') < 0; }

/* What the menu page's "Monthly Specialty Menu" card shows, as a run of date
   windows from `today` on. The page is static and only rebuilds on a push or
   a site-manager save, so the build prints EVERY window with data-show-from /
   data-show-until and js/main.js shows the one for Edmonton's today — the card
   changes at midnight on the 1st with no rebuild (audit 2026-12-01).
   A PDF marked for a month shows only in that month: uploaded on the 28th for
   next month it waits for the 1st, and a month Erika skips reads "Coming
   soon" rather than last month's menu. A PDF with no month shows until it is
   replaced. Through HOLIDAY_UNTIL the card links the holiday menus unless a
   PDF is marked for that month. Each window: { from?, until?, d, href?, cta?,
   newTab?, soon? } — no `from` = from today, no `until` = open-ended. */
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const lastDay = (ym) => addDays(nextMonth(ym) + '-01', -1);
const HOLIDAY = {
  key: 'holiday',
  d: 'December: our Christmas and New Year’s take-home menus from Pasta &amp; Market. Order by December 18.',
  href: 'pasta-shop.html#holidays', cta: 'See the December menu'
};
const SOON = { key: 'soon', d: 'A new specialty menu every month.', soon: true };

function pdfContent(get) {
  const pdf = get('specialtyMenuPdf');
  if (!validPdf(pdf)) return null;
  const label = monthLabel(get('specialtyMenuMonth'));
  const note = String(get('specialtyMenuNote') || '').trim();
  return {
    key: 'pdf',
    d: note || (label ? 'Our specialty menu for ' + label + '.' : 'This month’s specialty menu.'),
    href: pdf, newTab: true,
    cta: label ? 'See the ' + label.split(' ')[0] + ' menu' : 'See this month’s menu'
  };
}

function windows(get, today) {
  const pdf = pdfContent(get);
  const ym = MONTH.test(String(get('specialtyMenuMonth') || '')) ? String(get('specialtyMenuMonth')) : '';
  if (pdf && !ym) return [pdf];
  const pFrom = pdf ? ym + '-01' : null, pUntil = pdf ? lastDay(ym) : null;
  const at = (day) => (pdf && day >= pFrom && day <= pUntil ? pdf : day <= HOLIDAY_UNTIL ? HOLIDAY : SOON);
  const starts = [today].concat([pFrom, pUntil && addDays(pUntil, 1), addDays(HOLIDAY_UNTIL, 1)]
    .filter((d) => d && d > today)).sort().filter((d, i, a) => a.indexOf(d) === i);
  const out = [];
  starts.forEach((s, i) => {
    const c = at(s);
    const prev = out[out.length - 1];
    if (prev && prev.key === c.key) { delete prev.until; }
    else { if (prev) prev.until = addDays(s, -1); out.push(Object.assign({}, c, i ? { from: s } : {})); }
    const last = out[out.length - 1];
    if (i < starts.length - 1) last.until = addDays(starts[i + 1], -1);
  });
  return out;
}

// The window showing on `today`.
function slot(get, today) { return windows(get, today)[0]; }

/* The reminder due on `today`, or null. On the 28th: upload next month's
   (unless it is already in). On the 1st: whether this month's is up — nothing
   while the card is on the holiday menus, which ARE December's menu. */
function reminderFor(today, get) {
  const day = +String(today).slice(8, 10);
  const thisMonth = String(today).slice(0, 7);
  const hasPdf = validPdf(get('specialtyMenuPdf'));
  const onSite = hasPdf ? String(get('specialtyMenuMonth') || '') : '';
  if (day === 28) {
    const nm = nextMonth(thisMonth);
    if (onSite === nm) return null;
    return {
      kind: 'specialty-menu',
      title: 'Next month’s specialty menu',
      body: 'Upload the ' + monthLabel(nm) + ' specialty menu in Monthly Specialty Menu, with the month set to ' + monthLabel(nm) + '. It goes up on the website on the 1st.',
      link: 'content:specialty'
    };
  }
  if (day === 1) {
    const showing = slot(get, today);
    if (showing.key === 'holiday') return null;
    const label = monthLabel(thisMonth);
    let title = 'Upload the ' + label + ' specialty menu', body;
    if (onSite === thisMonth) {
      title = label + ' specialty menu is up';
      body = 'The website shows your ' + label + ' specialty menu. Open Monthly Specialty Menu if it needs a change.';
    } else if (hasPdf && !onSite) {
      title = 'Is the ' + label + ' specialty menu up?';
      body = 'The website shows a specialty menu with no month set. If it is not the ' + label + ' one, upload the new menu in Monthly Specialty Menu and set the month.';
    } else if (hasPdf && onSite > thisMonth) {
      body = 'The ' + monthLabel(onSite) + ' menu you uploaded goes up on the 1st of that month; until then the card reads “Coming soon”. Upload the ' + label + ' one in Monthly Specialty Menu.';
    } else {
      body = (hasPdf ? 'The ' + monthLabel(onSite) + ' menu has come down, so the card reads “Coming soon”.' : 'The card on the Menu page reads “Coming soon”.') +
        ' Upload the ' + label + ' one in Monthly Specialty Menu.';
    }
    return { kind: 'specialty-menu', title, body, link: 'content:specialty' };
  }
  return null;
}

module.exports = { slot, windows, reminderFor, monthLabel, nextMonth, validPdf, HOLIDAY_UNTIL, PDF_PATH };
