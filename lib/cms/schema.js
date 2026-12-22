/* ============================================================
   da Cecot CMS — content schema (single source of truth)
   Both the site generator (.claude/build*.js) and the admin UI read this.
   Each field has a stable `key`, a friendly `label`, a `type`, and a `default`
   (the current live value). The generator falls back to `default` whenever a
   value is missing from content.json, so an empty/absent store renders exactly
   like today.
   ============================================================ */

/* Class dates are no longer hand-kept. Sunday classes run weekly and the
   booking form generates the next few automatically (lib/classes/schedule.js),
   so past dates can never linger. Erika controls how many show and which
   Sundays to skip. Kept exported for any caller still importing the old name. */
const CLASS_DATES_DEFAULT = [];

/* The weekly pasta limits, one pair of fields per pre-order item, made from
   lib/market/catalog.js so a new shape gets its fields by being listed there. */
const marketCatalog = require('../market/catalog');
const limitFields = (bucket, what) => marketCatalog.PREORDER.map((p) => ({
  key: marketCatalog.limitKey(p, bucket), label: p.name + ', ' + what + ' (' + (p.unit === 'kg' ? 'kg' : 'pieces') + ' a week)',
  type: 'number', default: p.limit, min: 0, max: 500, required: true
}));

const groups = [
  {
    id: 'contact',
    title: 'Business & Contact',
    icon: '🏠',
    intro: 'Your business name, phone, email, address and reservation link — shown across the site and to Google.',
    fields: [
      { key: 'businessName', label: 'Business name', type: 'text', default: 'da Cecot Food Inc', maxlength: 120, required: true },
      { key: 'phone', label: 'Phone number', type: 'tel', default: '(825) 888-4218', maxlength: 40, required: true, help: 'Shown as a tap-to-call link.' },
      { key: 'email', label: 'Email address', type: 'email', default: 'info@dacecotfood.com', maxlength: 160, required: true },
      { key: 'streetDisplay', label: 'Street / location', type: 'text', default: 'Whyte Ave (82 Ave) & 104 Street', maxlength: 200 },
      { key: 'city', label: 'City', type: 'text', default: 'Edmonton', maxlength: 80 },
      { key: 'region', label: 'Province', type: 'text', default: 'AB', maxlength: 40 }
    ]
  },
  // NOTE: the homepage hero copy stays generator-managed (group removed from the
  // CMS on Haruun's call 2026-09-01) — heroHeading/heroTag defaults below keep
  // rendering via content.js defaults.
  {
    id: 'announcement',
    title: 'Announcement Banner',
    icon: '📣',
    intro: 'Show a message bar at the very top of every page — holiday hours, a closure, a special. Turn it off to hide it.',
    fields: [
      { key: 'announcementEnabled', label: 'Show the banner', type: 'toggle', default: false },
      { key: 'announcementText', label: 'Banner message', type: 'text', default: '', maxlength: 200, help: 'Keep it short — one line.' },
      { key: 'announcementUrl', label: 'Banner link (optional)', type: 'url', default: '', maxlength: 400, help: 'If set, tapping the banner opens this link (e.g. your Uber Eats page).' },
      { key: 'announcementUntil', label: 'Last day to show it (optional)', type: 'date', default: '', help: 'The banner takes itself down the morning after this day. Leave blank to keep it up until you turn it off.' }
    ]
  },
  {
    id: 'hours',
    title: 'Restaurant Hours',
    icon: '🕐',
    intro: 'When the restaurant (dining room) is open — shown on the site and sent to Google. The Pasta & Market counter has its own hours in the next tab, and pickups follow those. Type them the way you would say them, like "12pm-3pm, 4:30pm-8pm" (comma between lunch and dinner), or type "closed". After you save, the box shows the hours in 24-hour time (12pm-3pm becomes 12:00-15:00), so you can check it read them right.',
    fields: [
      { key: 'hoursMon', label: 'Monday', type: 'hours', default: '16:30-20:00' },
      { key: 'hoursTue', label: 'Tuesday', type: 'hours', default: '12:00-15:00, 16:30-20:00' },
      { key: 'hoursWed', label: 'Wednesday', type: 'hours', default: 'closed' },
      { key: 'hoursThu', label: 'Thursday', type: 'hours', default: '12:00-15:00, 16:30-20:00' },
      { key: 'hoursFri', label: 'Friday', type: 'hours', default: '12:00-15:00, 16:00-21:00' },
      { key: 'hoursSat', label: 'Saturday', type: 'hours', default: '12:00-21:00' },
      { key: 'hoursSun', label: 'Sunday', type: 'hours', default: '12:00-16:00' },
      { key: 'firstSundayClosed', label: 'Closed the first Sunday of each month', type: 'toggle', default: true, help: 'Also blocks that day for pickups and reservations.' },
      { key: 'closedDates', label: 'Days we are closed', type: 'list', itemLabel: 'date', default: [], maxItems: 30, help: 'One-off closures — one per line, e.g. "2026-09-15" or "Monday, September 15, 2026". Blocks table reservations AND pasta-shop pickups for that day, and puts a "we are closed today" notice on every page for that day only. Add a reason after a | and the notice says it: "2026-09-15 | deep cleaning" reads "closed today for deep cleaning". Past dates block nothing, so old lines are harmless; delete them when you tidy up. For a day you are closed EVERY week, set that weekday to "closed" above instead.' },
      { key: 'noReservationDates', label: 'Days with no online reservations', type: 'list', itemLabel: 'date', default: [], maxItems: 30, help: 'Days you are OPEN but not taking table bookings online — a private event, a buyout, a night already full. One per line, e.g. "2026-10-24" or "Saturday, October 24, 2026". The Reserve page will not offer that day, and pasta-shop pickups keep running as normal; no "closed" notice goes up. Add a reason after a | and guests see it: "2026-10-24 | private event". If you are closed that day altogether, use "Days we are closed" above instead. Past dates block nothing; delete them when you tidy up.' }
    ]
  },
  {
    id: 'marketHours',
    title: 'Pasta & Market Hours',
    icon: '🛒',
    intro: 'When the Pasta & Market counter is open — separate from the restaurant, because the market opens on days the restaurant does not and the restaurant serves dinner after the market closes. Shown on the site and sent to Google, and pasta-shop pickup times are offered inside these hours. Type them the way you would say them, like "10am-6pm", or "closed". Closures in the Restaurant Hours tab close the market too.',
    fields: [
      { key: 'marketMon', label: 'Monday', type: 'hours', default: '10:00-15:00' },
      { key: 'marketTue', label: 'Tuesday', type: 'hours', default: '10:00-15:00' },
      { key: 'marketWed', label: 'Wednesday', type: 'hours', default: 'closed' },
      { key: 'marketThu', label: 'Thursday', type: 'hours', default: '10:00-18:00' },
      { key: 'marketFri', label: 'Friday', type: 'hours', default: '10:00-18:00' },
      { key: 'marketSat', label: 'Saturday', type: 'hours', default: '09:00-18:00' },
      { key: 'marketSun', label: 'Sunday', type: 'hours', default: '10:00-18:00' },
      { key: 'marketNote', label: 'Note under the market hours (optional)', type: 'text', default: 'Monday and Tuesday: coffee and a quick hot lunch only.', maxlength: 160, help: 'One short line shown under the market hours, e.g. what is on offer on the short days. Leave blank for none.' }
    ]
  },
  {
    id: 'limits',
    title: 'Weekly Pasta Limits',
    icon: '⚖️',
    intro: 'How much of each pre-order pasta you make in a week. Orders close Sunday night and are made the following week. The Pasta & Market page shows guests what is left, and stops taking orders at the limit. The bars start full again every Monday morning on their own. Set 0 for a pasta you are not making.',
    fields: limitFields('pickup', 'market pickup').concat(limitFields('delivery', 'Wednesday delivery'))
  },
  {
    id: 'delivery',
    title: 'Delivery',
    icon: '🛵',
    intro: 'Fresh pasta delivered by an Uber courier, Thursday to Sunday in market hours. The guest sees Uber\'s fee for their address and pays it with the pasta in one Square checkout. When a paid order is packed, open it in Orders & Bookings and tap Send courier. Switch delivery off here at any time: the Pasta & Market page goes back to "Coming soon" and no delivery order is taken.',
    fields: [
      { key: 'deliveryEnabled', label: 'Offer delivery on the Pasta & Market page', type: 'toggle', default: false, help: 'Off: the page says delivery is coming soon. On: the order form offers Pickup or Delivery.' },
      { key: 'cartEnabled', label: 'Use the cart with online payment', type: 'toggle', default: false, help: 'On: guests put several pastas in a cart and pay by card through Square. Needs the Square keys in the hosting settings first; without them the cart refuses to check out.' },
      { key: 'deliveryWednesday', label: 'Wednesday delivery hours (cart orders)', type: 'hours', default: '10:00-18:00', help: 'Cart orders for delivery go out on Wednesdays, at a time inside these hours.' },
      { key: 'deliveryPickupStreet', label: 'Where the courier collects (street address)', type: 'text', default: '8137 104 Street NW', maxlength: 120, required: true, help: 'The door the Uber courier comes to. Number and street only.' },
      { key: 'deliveryPickupPostal', label: 'Postal code of that address', type: 'text', default: 'T6E 4E4', maxlength: 7, required: true },
      { key: 'deliveryPickupNotes', label: 'Note for the courier (optional)', type: 'text', default: 'Pasta & Market counter. Ask for the delivery order by name.', maxlength: 200, help: 'Shown to the courier when they arrive, e.g. which door or counter.' }
    ]
  },
  {
    id: 'classes',
    title: 'Pasta Classes',
    icon: '🍝',
    intro: 'Classes run every Sunday. The booking form fills in the upcoming dates for you — past Sundays disappear on their own, so there is no list to keep tidy. (If "Closed the first Sunday of each month" is switched on in Restaurant Hours, those Sundays are skipped automatically and the class page says so.)',
    fields: [
      { key: 'classMax', label: 'Max guests per class', type: 'number', default: 12, min: 1, max: 40, required: true },
      { key: 'classMin', label: 'Minimum guests to run a class', type: 'number', default: 4, min: 1, max: 40, required: true, help: 'Classes below this show as "under minimum" in Orders & Bookings, where you can move those guests to their 2nd-choice date.' },
      { key: 'classWeeksShown', label: 'How many Sundays to show', type: 'number', default: 9, min: 1, max: 12, required: true, help: 'How far ahead guests can book, in weeks from the next class. The list rolls forward on its own — at 9 it runs about two months ahead. Blacked-out Sundays are not skipped over: a long closure ends the list, and the dates after it appear once it is near. Lower it to 4–5 to keep the form short.' },
      { key: 'classCutoffDaysBefore', label: 'Booking closes this many days before', type: 'number', default: 6, min: 0, max: 14, required: true, help: 'How early a class stops taking bookings. 6 = the Monday before that Sunday (end of day) — your default. Lower it to let people book closer: 2 = the Friday before. The Sunday still shows on the form, greyed and marked "Booking closed", once it passes.' },
      { key: 'classBlackoutDates', label: 'Sundays to skip', type: 'list', itemLabel: 'date', default: [], maxItems: 24, help: 'Holidays or closures — one per line, e.g. "Sunday, December 27, 2026". Everything else runs automatically; you do not need to list the dates you ARE open.' },
      { key: 'classShowUntil', label: 'Show Sundays up to (optional)', type: 'date', default: '', help: 'Sundays after this day stay off the booking form, and nobody can book them, until you move it. Use it to hold back a new season until you have confirmed it. Leave blank to show every running Sunday.' },
      { key: 'classFullDates', label: 'Sundays that are fully booked', type: 'list', itemLabel: 'date', default: [], maxItems: 24, help: 'One per line, e.g. "Sunday, September 20, 2026". The class still shows on the booking form, marked "Fully booked" and greyed out, and the server turns away anyone who tries. Use "Sundays to skip" above instead when the class is not running at all.' },
      { key: 'dropInDates', label: 'Thursday drop-in dates', type: 'list', itemLabel: 'date', default: [], maxItems: 24, help: 'The dates the Pasta With Erika drop-in runs — one per line, e.g. "Thursday, January 14, 2027" or "2027-01-14". Only these dates go on the booking form; nothing is added on its own, so add the next ones when you know them. Past dates drop off by themselves; delete them when you tidy up. With no upcoming dates, the page says new drop-in dates are coming soon.' },
      { key: 'classStart', label: 'Class starts (advanced)', type: 'text', default: '5:00 PM', maxlength: 12, help: 'When the Sunday class sitting begins. Used so class guests and table reservations share the room\'s seats for that window. Leave as 5:00 PM unless your class time changes.' },
      { key: 'classEnd', label: 'Class ends (advanced)', type: 'text', default: '9:00 PM', maxlength: 12, help: 'When the Sunday class sitting ends. Leave as 9:00 PM unless your class time changes.' },
      { key: 'totalCapacity', label: 'Total dining-room seats (advanced)', type: 'number', default: 0, min: 0, max: 400, help: 'Leave 0 to use the seat count from your floor plan (recommended). Set a number only to override it — this is the pool reservations and classes share.' }
    ]
  },
  {
    id: 'specialty',
    title: 'Monthly Specialty Menu',
    icon: '📜',
    intro: 'Your specialty menu for the month, on the Menu page. Upload the PDF, pick the month it is for, and press Save — the website updates in about a minute. You get a reminder here (and on your phone if alerts are on) on the 28th and on the 1st.',
    fields: [
      { key: 'specialtyMenuPdf', label: 'Specialty menu (PDF)', type: 'pdf', default: '', help: 'A PDF up to 12 MB. The Menu page links to the one you save here.' },
      { key: 'specialtyMenuMonth', label: 'Month it is for', type: 'month', default: '', help: 'Shown on the Menu page ("See the January menu"), and the reminder on the 1st uses it to tell you whether this month’s menu is up.' },
      { key: 'specialtyMenuNote', label: 'One line for the Menu page (optional)', type: 'text', default: '', maxlength: 140, help: 'E.g. "Truffle season: tagliolini and a truffle tiramisù." Left blank, it says "Our specialty menu for <month>."' }
    ]
  },
  {
    id: 'photos',
    title: 'Photos',
    icon: '🖼️',
    intro: 'Swap key photos. Upload a JPG, PNG or WebP (max 5 MB). The site keeps the old one until you save.',
    fields: [
      { key: 'heroImage', label: 'Homepage hero photo', type: 'image', default: 'images/food/homepage-hero.jpg' },
      { key: 'aboutImage', label: 'Family / about photo', type: 'image', default: 'images/general/cecot-family.jpg' }
    ]
  }
];

// Flat map: key -> field (with its group id), for fast lookup + validation.
const fieldsByKey = {};
groups.forEach((g) => g.fields.forEach((f) => { fieldsByKey[f.key] = Object.assign({ group: g.id }, f); }));

// Defaults object: key -> default value.
const defaults = {};
groups.forEach((g) => g.fields.forEach((f) => { defaults[f.key] = f.default; }));

// Generator-only keys (no CMS editor, but the templates still read them).
defaults.heroHeading = 'Fresh Handmade Pasta on Whyte Ave';
defaults.heroTag = 'Handmade pasta, Italian hospitality, and a table where everyone belongs. Crafted daily on Whyte Avenue by the Cecot family — inspired by the traditions of sharing food, stories, and meaningful moments around the table.';

module.exports = { groups, fieldsByKey, defaults, CLASS_DATES_DEFAULT };
