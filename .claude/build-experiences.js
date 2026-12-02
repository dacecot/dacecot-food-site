/* ============================================================
   da Cecot Food — Experiences sub-pages + final site writer
   Required by build.js (run: node .claude/build.js)
   ============================================================ */
const B = require('./build.js');
const { pages, page, breadcrumb, breadcrumbSchema, faqBlock, faqSchema, cta, img, IMG, BASE, EXPERIENCE_PAGES, ROOT, fs, path } = B;
const content = require('../lib/cms/content');


const NAP = {
  name: content.get('businessName'), phone: content.get('phone'),
  street: '82 Avenue (Whyte Avenue) & 104 Street', city: content.get('city'), region: content.get('region'), country: 'CA'
};
const POSTAL_ADDRESS = {
  '@type': 'PostalAddress', streetAddress: NAP.street, addressLocality: NAP.city,
  addressRegion: NAP.region, addressCountry: NAP.country
};

/* Build <option> tags for the next `count` weekly class dates from a start date.
   Past dates are dropped automatically at build time, so the list stays current. */
function weeklyDateOptions(startISO, count) {
  const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MO = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const [sy, sm, sd] = startISO.split('-').map(Number);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const out = [];
  let d = new Date(sy, sm - 1, sd); // local midnight — no timezone-parsing ambiguity
  for (let i = 0; out.length < count && i < 520; i++) {
    if (d >= today) {
      const m = d.getMonth(), day = d.getDate(), y = d.getFullYear();
      const iso = `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      out.push(`<option value="${iso}">${WD[d.getDay()]}, ${MO[m]} ${day}, ${y}</option>`);
    }
    d.setDate(d.getDate() + 7);
  }
  return out.join('\n                  ');
}
const guestOptions = (max) => Array.from({ length: max }, (_, i) => `<option>${i + 1} guest${i ? 's' : ''}</option>`).join('');
const WD_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/* ---- Pasta class schedule + cap ----
   Classes run WEEKLY on Sundays. The dates are generated at build time by
   lib/classes/schedule.js (skipping the first Sunday of each month, when da
   Cecot is closed, plus any Sundays Erika blacks out in the CMS), so a past
   date can never be left on the form. Cap and how many Sundays to show are
   both CMS-editable. */
/* Prices are read from the module that actually charges them
   (lib/orders/submission.js), never retyped into the copy. A page that says
   $45 while the store records $95 is the kind of mistake nobody spots until a
   guest queries their bill. test/build-output.test.js checks the rendered page
   against these same constants. */
const PRICES = require('../lib/orders/submission');
const money = (cents) => '$' + (cents / 100).toFixed(2).replace(/.00$/, '');
const CLASS_PRICE = money(PRICES.CLASS_PRICE_CENTS);      // La Domenica, Sunday
const DROP_IN_PRICE = money(PRICES.DROP_IN_PRICE_CENTS);  // Pasta With Erika, Thursday

const CLASS_MAX = content.num('classMax');
const CLASS_MIN = content.num('classMin');
const schedule = require('../lib/classes/schedule');
const CLASS_SCHEDULE = schedule.fromContent(content);
const CLASS_DATES = CLASS_SCHEDULE.map((d) => d.label);

/* Turn schedule entries into radio "pills". Short label: "Sun · Sep 20".
   `name` is the field; the stored value stays the long label so existing
   bookings, emails and the availability API keep matching.

   A Sunday marked fully booked in the CMS renders sold out HERE, at build time
   — not only from the live availability fetch — so it still reads "Fully
   booked" with JavaScript blocked or the availability API down. main.js sees
   the data-sold-out flag and leaves these pills alone rather than re-labelling
   them from the live counts.

   `required` rides on the first BOOKABLE pill. A disabled radio carrying it
   cannot satisfy the group, which would leave "pick a date" unenforceable. */
function schedulePills(name, list, required) {
  const firstBookable = list.findIndex((d) => !d.full && !d.closed);
  // Disabled pills keep their real value= so main.js can key the live count and
  // the build tests can locate them; a disabled radio never submits anyway.
  const greyed = (d, note, flag) =>
    `<label class="date-pill date-pill--full" style="opacity:0.45; pointer-events:none;"><input type="radio" name="${name}" value="${d.label}" disabled ${flag}><span>${d.short}<em style="display:block;font-style:normal;font-size:0.72em;opacity:0.8;margin-top:2px;">${note}</em></span></label>`;
  return list.map((d, i) => {
    if (d.full) return greyed(d, 'Fully booked', 'data-sold-out="1"');
    if (d.closed) return greyed(d, 'Booking closed', 'data-closed="1"');
    return `<label class="date-pill"><input type="radio" name="${name}" value="${d.label}"${i === firstBookable && required ? ' required' : ''}><span>${d.short}</span></label>`;
  }).join('\n                ');
}

// Same, for plain date strings (the Thursday drop-in still uses these).
function datePills(name, dates, required) {
  const WD3 = { Sunday: 'Sun', Monday: 'Mon', Tuesday: 'Tue', Wednesday: 'Wed', Thursday: 'Thu', Friday: 'Fri', Saturday: 'Sat' };
  const MO3 = { January: 'Jan', February: 'Feb', March: 'Mar', April: 'Apr', May: 'May', June: 'Jun', July: 'Jul', August: 'Aug', September: 'Sep', October: 'Oct', November: 'Nov', December: 'Dec' };
  return dates.map((d, i) => {
    const m = d.match(/^(\w+), (\w+) (\d+),/);
    const short = m ? `${WD3[m[1]]} · ${MO3[m[2]]} ${m[3]}` : d;
    return `<label class="date-pill"><input type="radio" name="${name}" value="${d}"${i === 0 && required ? ' required' : ''}><span>${short}</span></label>`;
  }).join('\n                ');
}

// Only the dates Erika lists in the site manager ("Thursday drop-in dates"),
// nothing generated (lib/classes/dropin.js — api/send.js checks the same list).
const DROP_IN_DATES = require('../lib/classes/dropin').fromContent(content).map((d) => d.label);
const DROPIN_NONE = `<p class="dropin-none" data-dropin-none${DROP_IN_DATES.length ? ' hidden' : ''}>New drop-in dates are coming soon. Call <a href="tel:+18258884218">(825) 888-4218</a> or email <a href="mailto:inquiries@dacecotfood.com?subject=Pasta%20Drop-In%20Dates">inquiries@dacecotfood.com</a> to hear when they are set.</p>`;

/* Interactive booking calendar — JS in main.js hydrates it (weekday-only, blocks first weekday of month if set). */
function bookingCalendar({ weekday, blockFirst = false, weeks = 8, start, name, prompt }) {
  const dow = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(d => `<span>${d}</span>`).join('');
  const legend = blockFirst ? `<p class="cal__legend">The first ${WD_NAMES[weekday]} of each month is closed.</p>` : '';
  return `<div class="cal" data-cal-weekday="${weekday}" data-cal-block-first="${blockFirst ? '1' : '0'}" data-cal-weeks="${weeks}" data-cal-start="${start}">
            <div class="cal__head">
              <button type="button" class="cal__nav" data-cal-prev aria-label="Previous month">&lsaquo;</button>
              <span class="cal__title" data-cal-title></span>
              <button type="button" class="cal__nav" data-cal-next aria-label="Next month">&rsaquo;</button>
            </div>
            <div class="cal__dow" aria-hidden="true">${dow}</div>
            <div class="cal__grid" data-cal-grid role="grid"></div>
            <p class="cal__selected" data-cal-selected>${prompt}</p>
            ${legend}
            <input type="hidden" name="${name}" data-cal-input required>
          </div>`;
}

function eventSchema({ slug, name, desc, image, byDay, startTime, price }) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: name,
    description: desc,
    image: image.startsWith('http') ? image : `${BASE}/${image}`,
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    eventStatus: 'https://schema.org/EventScheduled',
    location: { '@type': 'Place', name: NAP.name, address: POSTAL_ADDRESS },
    organizer: { '@type': 'Organization', name: NAP.name, url: BASE },
    eventSchedule: {
      '@type': 'Schedule',
      repeatFrequency: 'P1W',
      byDay: byDay,
      startTime: startTime
    },
    offers: {
      '@type': 'Offer',
      price: price,
      priceCurrency: 'CAD',
      availability: 'https://schema.org/InStock',
      url: `${BASE}/${slug}.html`
    }
  };
}
function serviceSchema({ slug, name, desc, image, priceNote }) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Service',
    serviceType: name,
    name: name,
    description: desc,
    image: image.startsWith('http') ? image : `${BASE}/${image}`,
    provider: { '@type': 'Restaurant', name: NAP.name, url: BASE, address: POSTAL_ADDRESS, telephone: NAP.phone },
    areaServed: { '@type': 'City', name: 'Edmonton' },
    url: `${BASE}/${slug}.html`,
    offers: { '@type': 'Offer', priceCurrency: 'CAD', description: priceNote, url: `${BASE}/${slug}.html` }
  };
}
const trail = (label) => [{ slug: 'index', label: 'Home' }, { slug: 'experiences', label: 'Experiences' }, { slug: '', label: label }];

/* small helper: standard experience page sections */
function expHero(id, h1, sub, image, dark, pos) {
  const posStyle = pos ? ` background-position:${pos};` : '';
  return `    <section class="hero hero--page${dark ? ' hero--dark' : ''}" style="background-image:url('${image}');${posStyle}" aria-labelledby="${id}">
      <div class="hero__inner reveal">
        <h1 id="${id}">${h1}</h1>
        <p>${sub}</p>
      </div>
    </section>`;
}

/* ============================================================
   EXPERIENCES HUB
   ============================================================ */
const hubFaqs = [
  { q: 'What experiences does da Cecot offer?', a: 'da Cecot offers several core experiences in Edmonton: Pasta Classes (including Pasta With Erika on Thursdays and La Domenica Da Cecot on Sundays), Seasonal & Special Events throughout the year, and Private Events & Pop-Up Restaurants. Each is built around fresh handmade pasta and the warmth of an Italian family table.' },
  { q: 'How do I book a da Cecot experience?', a: 'Pasta Classes are booked using the request form on each class page — pick your date and we confirm your spot. Private Events start with an inquiry form so we can tailor the details to your group. You can also reach us anytime at (825) 888-4218 or info@dacecotfood.com.' },
  { q: 'Where are da Cecot experiences held?', a: 'All experiences take place at our kitchen and dining room on Whyte Avenue (82 Ave) at 104 Street in Edmonton, AB. Pop-up restaurant experiences can also be brought to your venue.' }
];
const hubCards = [
  { slug: 'sunday-pasta-classes', t: 'Pasta Classes', img: 'images/general/erica/erika-class.jpg', d: 'Sunday classes (La Domenica) and Thursday drop-ins (Pasta With Erika) — learn traditional pasta making and the joy of creating something by hand.' },
  { slug: 'sunday-pasta-classes', href: 'sunday-pasta-classes.html#drop-in', t: 'Public Pasta Drop-In', img: IMG.greenpasta, d: `A relaxed Thursday pasta lab — drop in on select Thursdays between 5–8 PM and make, cook, and eat your own pasta at your own pace. ${DROP_IN_PRICE} per person, no experience needed.` },
  { slug: 'private-events', t: 'Private Events &amp; Pop-Up Restaurants', img: IMG.dining, d: 'Celebrate your special occasion at da Cecot or bring the da Cecot experience to your venue.' },
  { slug: 'events', t: 'Seasonal Events', img: 'images/events/natale-table.webp', d: 'Le Feste: the celebrations we host ourselves through the year, like Natale da Cecot, our Christmas pizza party with Tombola.' }
];
pages.push(page({
  slug: 'experiences',
  active: 'experiences',
  title: 'Pasta Classes & Experiences | da Cecot, Edmonton',
  description: 'Discover da Cecot experiences in Edmonton: Sunday pasta classes, Thursday drop-in nights, wine pairings, private La Famiglia dinners & catering. Reserve now.',
  ogImage: IMG.pastawine,
  schema: [breadcrumbSchema([{ slug: 'index', label: 'Home' }, { slug: 'experiences', label: 'Experiences' }]), faqSchema(hubFaqs)],
  body: `${breadcrumb([{ slug: 'index', label: 'Home' }, { slug: 'experiences', label: 'Experiences' }])}

    <section class="hero hero--page hero--dark hero--parallax" style="background-image:url('${IMG.pastawine}');" aria-labelledby="xp-h1">
      <div class="hero__inner reveal">
        <span class="label">Gather With Us</span>
        <h1 id="xp-h1">Gather around our table.</h1>
        <p>From hands-on pasta classes to seasonal celebrations and private gatherings, discover the experiences that bring people together at da Cecot. At the heart of every experience is the belief that food is meant to be shared, traditions are meant to be passed on, and every table has room for one more guest.</p>
      </div>
    </section>

    <section class="section section--cream" aria-labelledby="xp-intro-h">
      <div class="container text-center narrow reveal" style="margin-bottom:54px;">
        <h2 id="xp-intro-h">Ways to gather around the table</h2>
        <p>da Cecot is more than a pasta bar. We host classes, seasonal celebrations, and private gatherings — each one an invitation to slow down, eat well, and feel like family. Choose the experience that fits your occasion.</p>
      </div>
      <div class="container">
        <!-- Four cards, one row of four on desktop (Haruun, 2026-12-01). -->
        <div class="card-grid reveal">
${hubCards.map(c => `          <article class="xp-card">
            ${img(c.img, c.t + ' at da Cecot Food, Edmonton')}
            <div class="xp-card__body">
              <h3>${c.t}</h3>
              <p>${c.d}</p>
              <a class="xp-card__link" href="${c.href || c.slug + '.html'}">Learn more</a>
            </div>
          </article>`).join('\n')}
        </div>
      </div>
    </section>

    <section class="section section--linen" aria-labelledby="xp-gallery-h">
      <div class="container">
        <div class="text-center narrow reveal" style="margin-bottom:48px;">
          <span class="label" style="color:var(--terracotta);">From Our Tables</span>
          <h2 id="xp-gallery-h">A few nights at da Cecot.</h2>
          <p>Glasses raised, pasta rolled, friends shoulder-to-shoulder — a glimpse of what gathering at da Cecot actually looks like.</p>
        </div>
        <div class="gallery reveal">
          <figure class="zoom"><img src="images/general/erica/nights-1.jpg" alt="An evening gathering at da Cecot on Whyte Avenue, Edmonton" loading="lazy" decoding="async"></figure>
          <figure class="zoom"><img src="images/general/erica/nights-2.jpg" alt="Shaping fresh pasta by hand at a da Cecot evening, Edmonton" loading="lazy" decoding="async"></figure>
          <figure class="zoom"><img src="images/general/erica/nights-3.jpg" alt="Guests around the table at a da Cecot night, Edmonton" loading="lazy" decoding="async"></figure>
          <figure class="zoom"><img src="images/general/erica/nights-4.jpg" alt="A warm moment at a da Cecot pasta evening, Edmonton" loading="lazy" decoding="async"></figure>
          <figure class="zoom"><img src="images/general/erica/nights-5.jpg" alt="Hands kneading fresh pasta dough at da Cecot, Edmonton" loading="lazy" decoding="async"></figure>
          <figure class="zoom"><img src="images/general/erica/nights-6.jpg" alt="Friends together at a da Cecot evening, Edmonton" loading="lazy" decoding="async"></figure>
        </div>
      </div>
    </section>

    <section class="section section--cream" aria-labelledby="xp-faq-h">
      <div class="container">
        <div class="text-center reveal" style="margin-bottom:40px;"><h2 id="xp-faq-h">Experiences FAQ</h2></div>
${faqBlock(hubFaqs)}
      </div>
    </section>`
}));

/* ============================================================
   1. SUNDAY PASTA CLASSES
   ============================================================ */
// Kids (Haruun, 2026-12-01): the Sunday evening class is not recommended for
// kids — families email inquiries@ to schedule a Sunday lunch class of their
// own — and kids ARE welcome at the Thursday drop-in with their parents.
// Sunday note, Thursday note and FAQ; test/build-output.test.js holds all three.
const FAMILY_EMAIL = 'inquiries@dacecotfood.com';
const FAMILY_MAILTO = `mailto:${FAMILY_EMAIL}?subject=${encodeURIComponent('Family Sunday Lunch Pasta Class')}`;
const FAMILY_NOTE = `<p class="family-note">Our Sunday evening class is not recommended for kids. Coming as a family? Email <a href="${FAMILY_MAILTO}">${FAMILY_EMAIL}</a> to schedule a Sunday lunch pasta class for your family — or join the Thursday drop-in together.</p>`;
const KIDS_THURSDAY_NOTE = '<p class="family-note">Kids are welcome at the Thursday drop-in with their parents.</p>';

// School inquiries (Haruun, 2026-12-01): teachers ask about a pasta class for
// their students. An inquiry, not a booking — no price, no date picker — routed
// to inquiries@ by lib/orders/route.js and tracked with the follow-up tracker.
const SCHOOL_SUBJECT = 'School Pasta Inquiry — da Cecot';
const SCHOOL_EMAIL = 'inquiries@dacecotfood.com';

// What the Sunday class price includes (Haruun, 2026-12-01). The protein is
// included only through PROTEIN_UNTIL. It is worded as part of the pasta dinner
// and never names its end date (Haruun, 2026-12-01: "don't say or position it
// like that"). It ends on its own: the build leaves it out after that day, and
// js/main.js removes it from a page built before ([data-show-until], Edmonton's
// today). The FAQ structured data is fixed until the next build, so it never
// mentions the protein at all — search results cannot claim it after Dec 31.
const PROTEIN_UNTIL = '2026-12-31';
const PROTEIN_ON = require('../lib/orders/reservations').todayISO() <= PROTEIN_UNTIL;
const PROTEIN_LINE = ', with a protein';
const FIRST_SUNDAY_CLOSED = content.bool('firstSundayClosed');
const INCLUDED_A = `Your ${CLASS_PRICE} Sunday class includes a welcome glass of prosecco, an appetizer board shared family style, hands-on instruction with all ingredients and equipment, an apron to use, and the pasta you make in class — cooked and served to you for dinner`;
const classFaqs = [
  { q: 'Do I need any cooking experience?', a: 'Not at all. Our Sunday pasta classes are beginner-friendly and fully guided. Whether you have never touched a rolling pin or you cook every night, our team walks you through every step from dough to plate.' },
  { q: 'What is included in a pasta class?',
    a: `${INCLUDED_A}. Dessert is not included.`,
    html: `${INCLUDED_A}${PROTEIN_ON ? `<span data-show-until="${PROTEIN_UNTIL}">${PROTEIN_LINE}</span>` : ''}. Dessert is not included.` },
  { q: 'How long is a class and how many people can attend?', a: `Sunday classes run from 5 to 9 PM and are capped at ${CLASS_MAX} guests so everyone gets personal attention. They run every Sunday evening${FIRST_SUNDAY_CLOSED ? ' — except the first Sunday of each month, when we are closed' : ''}. See the booking form for upcoming dates.` },
  { q: 'Can I come on my own or book for a couple?', a: `Both work beautifully. Sunday classes are ${CLASS_PRICE} per guest, the Thursday drop-in is ${DROP_IN_PRICE} per person, and solo guests are always welcome — most leave with new friends.` },
  { q: 'Can I bring my kids to a pasta class?', a: `Kids are welcome at the Thursday drop-in with their parents. The Sunday evening class (5–9 PM) is not recommended for kids — for a family class, email ${FAMILY_EMAIL} and we will schedule a Sunday lunch pasta class for your family.` },
  { q: 'Can I buy a pasta class as a gift?', a: 'Yes — a pasta class makes a memorable gift. Reach out at (825) 888-4218 or info@dacecotfood.com and we will help you arrange it.' },
  { q: 'Do you run pasta classes for schools?', a: `Yes. Teachers and schools can ask us about a pasta class for their class or students: use the school inquiry form on this page or email ${SCHOOL_EMAIL}, and we will plan it with you.`,
    html: `Yes. Teachers and schools can ask us about a pasta class for their class or students: use the <a href="#schools">school inquiry form</a> on this page or email <a href="mailto:${SCHOOL_EMAIL}">${SCHOOL_EMAIL}</a>, and we will plan it with you.` }
];
pages.push(page({
  slug: 'sunday-pasta-classes',
  active: 'sunday-pasta-classes',
  title: 'Pasta Classes | da Cecot, Edmonton — Sunday Classes & Thursday Drop-In',
  description: `Pasta classes at da Cecot on Whyte Avenue: La Domenica Sunday classes (${CLASS_PRICE}/guest, 5–9 PM) and Pasta With Erika Thursday drop-in (${DROP_IN_PRICE}/guest, 5–8 PM). Reserve online.`,
  ogImage: IMG.pastawine,
  schema: [
    breadcrumbSchema(trail('Pasta Classes').map((t, i) => i === 2 ? { slug: 'sunday-pasta-classes', label: t.label } : t)),
    eventSchema({ slug: 'sunday-pasta-classes', name: 'Sunday Pasta Class', desc: 'Hands-on Italian pasta-making class in Edmonton, from dough to plate, ending with a shared meal.', image: IMG.pastawine, byDay: 'https://schema.org/Sunday', startTime: '17:00', price: String(PRICES.CLASS_PRICE_CENTS / 100) }),
    faqSchema(classFaqs)
  ],
  body: `${breadcrumb(trail('Pasta Classes').map((t, i) => i === 2 ? { slug: 'sunday-pasta-classes', label: t.label } : t))}

${expHero('spc-h1', 'La Domenica Da Cecot', 'Pasta · Amore · Condivisione — Sunday at our family table.', 'images/general/erica/erika-class.jpg', true, 'center 28%')}

    <section class="section section--cream" aria-labelledby="spc-what-h">
      <div class="container narrow reveal text-center">
        <h2 id="spc-what-h">Not every Sunday has a plan.</h2>
        <p class="lead">Some are meant to unfold slowly — with flour on your hands, stories in the air, and a table waiting to be shared.</p>
        <p>At da Cecot, we open our kitchen every Sunday evening for something more than a class and gentler than a dinner. Guests will prepare fresh pasta together, enjoy a shared meal, discover regional traditions, and experience the joy of gathering around an Italian family table.</p>
        <p>We won't tell you every detail. Just come with an open heart, an appetite, and a willingness to share. The rest you'll discover around the table.</p>
        <p style="margin-top:24px; font-style:italic; color:var(--terracotta);">"It all starts with intention and a prayer."</p>
      </div>
    </section>

    <section class="section section--brown" aria-labelledby="spc-incl-h">
      <div class="container">
        <div class="text-center reveal" style="margin-bottom:14px;"><h2 id="spc-incl-h">Booking information</h2></div>
        <div class="info-grid reveal">
          <div><h3>${CLASS_PRICE} per guest</h3><p>Not recommended for kids — families, <a href="${FAMILY_MAILTO}">ask about a Sunday lunch class</a>.</p></div>
          <div><h3>5:00 – 9:00 PM</h3><p>Every Sunday, year-round.</p></div>
          <div><h3>Up to ${CLASS_MAX} guests</h3><p>Small classes — ${CLASS_MAX} seats max per Sunday.</p></div>
          ${FIRST_SUNDAY_CLOSED ? '<div><h3>Please note</h3><p>Closed the first Sunday of each month.</p></div>' : '<div><h3>Dinner included</h3><p>Welcome prosecco, an appetizer board, and the pasta you make, served for dinner.</p></div>'}
        </div>
      </div>
    </section>

    <section class="section section--cream" aria-labelledby="spc-book-h">
      <div class="container narrow reveal">
        <div class="text-center">
          <h2 id="spc-book-h">Book your class spot</h2>
          <p>Classes are ${CLASS_PRICE} per guest, run every Sunday from 5–9 PM, and are capped at ${CLASS_MAX} guests. Pick the Sunday you'd like below — and a backup Sunday too, so we can move you rather than cancel you if a class can't run. Prefer to talk to us? Call <a href="tel:+18258884218">(825) 888-4218</a>.</p>
          ${FAMILY_NOTE}
        </div>
        <div class="booking" style="margin-top:32px;">
          <form data-formsubmit data-pay-url="https://square.link/u/mTkWSnl5" data-subject="Sunday Pasta Class Booking — da Cecot" aria-label="Sunday pasta class booking request">
            <input type="text" name="_honey" style="display:none" tabindex="-1" autocomplete="off">
            <fieldset class="date-picker">
              <legend class="date-picker__legend">1st choice — the class you want</legend>
              <div class="date-picker__grid">
                ${schedulePills('class_date', CLASS_SCHEDULE, true)}
              </div>
${FIRST_SUNDAY_CLOSED ? '              <p class="date-picker__note">Closed the first Sunday of each month.</p>\n' : ''}            </fieldset>
            <fieldset class="date-picker date-picker--alt" style="margin-top:20px;">
              <legend class="date-picker__legend">2nd choice — your backup <span style="font-weight:400;opacity:0.7;">(optional, but recommended)</span></legend>
              <div class="date-picker__grid" data-second-choice>
                ${schedulePills('class_date_2', CLASS_SCHEDULE, false)}
              </div>
              <p class="date-picker__note">
                You'll be booked into your <strong>1st choice</strong>. Our classes are small, so
                on the rare occasion one can't run, we'll move you to your 2nd choice and email you
                straight away — no need to do anything. Leave it blank and we'll automatically
                email you a rebook link instead.
                <button type="button" class="date-picker__clear" data-clear-second hidden>Clear my 2nd choice</button>
              </p>
            </fieldset>
            <div class="field" style="margin-top:22px;">
              <label for="spc-guests">Number of guests <span style="font-weight:400;opacity:0.7;">(max ${CLASS_MAX})</span></label>
              <select id="spc-guests" name="guests">${guestOptions(CLASS_MAX)}</select>
              <p class="field__hint">Classes are limited to ${CLASS_MAX} guests total.</p>
            </div>
            <div class="form-row">
              <div class="field"><label for="spc-name">Name</label><input type="text" id="spc-name" name="name" required></div>
              <div class="field"><label for="spc-phone">Phone</label><input type="tel" id="spc-phone" name="phone" required></div>
            </div>
            <div class="field"><label for="spc-email">Email</label><input type="email" id="spc-email" name="email" required></div>
            <div class="field">
              <label for="spc-notes">Dietary needs or notes <span style="font-weight:400;opacity:0.7;">(optional)</span></label>
              <textarea id="spc-notes" name="notes" placeholder="Allergies, dietary restrictions, celebrating something special…"></textarea>
            </div>
            <button type="submit" class="btn btn--green" style="width:100%;">Proceed to Payment</button>
            <p class="cal__pay-note">You'll be taken to our secure Square checkout to pay ${CLASS_PRICE} per guest.</p>
            <div class="form-success" style="background:rgba(48,99,30,0.12); color:var(--brown); border-color:var(--deep-green);">Grazie! Your class request is in — a secure Square checkout has opened in a new tab to confirm your spot (${CLASS_PRICE} per guest). If it didn't open, we'll follow up by phone or email.</div>
            <div class="form-error" style="color:var(--brown);">Something went wrong — please call us at (825) 888-4218 or email info@dacecotfood.com.</div>
          </form>
        </div>
      </div>
    </section>

    <section id="drop-in" class="section section--olive" aria-labelledby="drop-how-h">
      <div class="container narrow reveal">
        <div class="text-center">
          <span class="label">Also on Thursdays</span>
          <h2 id="drop-how-h">Pasta With Erika — Thursday Drop-In</h2>
          <p>A relaxed, hands-on pasta lab with Erika. Drop in on one of the Thursdays below, between 5–8 PM, and make, cook, and eat your own traditional Italian pasta at your own pace — ${DROP_IN_PRICE} per person, no experience needed. Pick a Thursday so we can have a station ready, or call <a href="tel:+18258884218">(825) 888-4218</a>.</p>
          ${KIDS_THURSDAY_NOTE}
        </div>
        ${DROPIN_NONE}
        <div class="booking" style="margin-top:32px;"${DROP_IN_DATES.length ? '' : ' hidden'} data-dropin-booking>
          <form data-formsubmit data-subject="Pasta Drop-In Reservation — da Cecot" aria-label="Thursday pasta drop-in reservation request">
            <input type="text" name="_honey" style="display:none" tabindex="-1" autocomplete="off">
            <fieldset class="date-picker">
              <legend class="date-picker__legend">Choose your Thursday</legend>
              <div class="date-picker__grid">
                ${datePills('drop_in_date', DROP_IN_DATES, true)}
              </div>
            </fieldset>
            <div class="field" style="margin-top:22px;">
              <label for="drop-guests">Number of guests</label>
              <select id="drop-guests" name="guests">${guestOptions(8)}</select>
            </div>
            <div class="form-row">
              <div class="field"><label for="drop-name">Name</label><input type="text" id="drop-name" name="name" required></div>
              <div class="field"><label for="drop-phone">Phone</label><input type="tel" id="drop-phone" name="phone" required></div>
            </div>
            <div class="field"><label for="drop-email">Email</label><input type="email" id="drop-email" name="email" required></div>
            <div class="field">
              <label for="drop-notes">Notes <span style="font-weight:400;opacity:0.7;">(optional)</span></label>
              <textarea id="drop-notes" name="notes" placeholder="Roughly what time you'll arrive, dietary needs, anything else…"></textarea>
            </div>
            <button type="submit" class="btn btn--green" style="width:100%;">Reserve My Spot</button>
            <p class="cal__pay-note">${DROP_IN_PRICE} per person, paid in person when you arrive — nothing to pay now to hold your Thursday.</p>
            <div class="form-success" style="background:rgba(48,99,30,0.12); color:var(--brown); border-color:var(--deep-green);">Grazie! We've saved your Thursday drop-in request — see you in the pasta lab. We'll reach out if anything changes.</div>
            <div class="form-error" style="color:var(--brown);">Something went wrong — please call us at (825) 888-4218 or email info@dacecotfood.com.</div>
          </form>
        </div>
      </div>
    </section>

    <section class="section section--linen" aria-labelledby="spc-gallery-h">
      <div class="container">
        <div class="text-center narrow reveal" style="margin-bottom:48px;">
          <span class="label" style="color:var(--terracotta);">From Past Classes</span>
          <h2 id="spc-gallery-h">See what you'll make.</h2>
          <p>Every class ends with a shared meal — pasta you shaped yourself, finished with our house sauces, eaten together at the table.</p>
        </div>
        <div class="gallery gallery--4 reveal">
          <figure class="zoom"><img src="images/general/erica/_MG_1163.jpg" alt="Hands rolling out fresh pasta dough at a da Cecot Sunday pasta class" loading="lazy" decoding="async"></figure>
          <figure class="zoom"><img src="images/general/erica/_MG_1192.jpg" alt="Shaping fresh pasta by hand at a da Cecot pasta class, Edmonton" loading="lazy" decoding="async"></figure>
          <figure class="zoom"><img src="images/general/erica/_MG_1138.jpg" alt="Fresh pasta dough being kneaded at a da Cecot class, Edmonton" loading="lazy" decoding="async"></figure>
          <figure class="zoom"><img src="images/general/erica/_MG_1198.jpg" alt="Cutting fresh pasta strands at a da Cecot Sunday class, Edmonton" loading="lazy" decoding="async"></figure>
          <figure class="zoom"><img src="images/general/erica/_MG_1131.jpg" alt="Guests at work during a hands-on pasta class at da Cecot" loading="lazy" decoding="async"></figure>
          <figure class="zoom"><img src="images/general/erica/_MG_1205.jpg" alt="Fresh pasta drying at a da Cecot pasta class, Edmonton" loading="lazy" decoding="async"></figure>
          <figure class="zoom"><img src="images/food/ravioli-butter-sage.jpg" alt="Ravioli with butter and sage — the dish students take home" loading="lazy" decoding="async"></figure>
          <figure class="zoom"><img src="images/food/fresh-ravioli.jpg" alt="Fresh hand-filled ravioli — a da Cecot pasta class finish" loading="lazy" decoding="async"></figure>
        </div>
        <p class="gallery-hint" aria-hidden="true">Swipe to see more →</p>
        <div class="btn-wrap text-center reveal" style="margin-top:36px;">
          <a href="#spc-book-h" class="btn btn--terra">Book a Class</a>
        </div>
      </div>
    </section>

    <section class="section section--cream" id="schools" aria-labelledby="spc-school-h">
      <div class="container narrow reveal">
        <div class="text-center">
          <span class="label" style="color:var(--terracotta);">For Teachers &amp; Schools</span>
          <h2 id="spc-school-h">Pasta classes for schools</h2>
          <p>Schools and teachers can ask us about a pasta class for their class or students. Tell us the grade, how many students and when suits you, and we will get back to you to plan it together.</p>
        </div>
        <div class="booking">
          <!-- The subject must not contain "class" and the form must not post
               guests / class_date: detectType() would file it as a paid Sunday
               booking. It lands as an inquiry at inquiries@ (lib/orders/route.js). -->
          <form data-formsubmit data-subject="${SCHOOL_SUBJECT}" aria-label="School pasta class inquiry">
            <input type="text" name="_honey" style="display:none" tabindex="-1" autocomplete="off">
            <div class="field"><label for="sch-school">School or organization</label><input type="text" id="sch-school" name="school" required></div>
            <div class="form-row">
              <div class="field"><label for="sch-grades">Grade or ages</label><input type="text" id="sch-grades" name="grades" placeholder="e.g. Grade 5, or ages 10–11" required></div>
              <div class="field"><label for="sch-students">Number of students</label><input type="number" id="sch-students" name="students" min="1" max="200" inputmode="numeric" required></div>
            </div>
            <div class="field"><label for="sch-dates">Preferred dates <span style="font-weight:400;opacity:0.7;">(optional)</span></label><input type="text" id="sch-dates" name="preferred_dates" placeholder="A few dates or weeks that would work"></div>
            <div class="form-row">
              <div class="field"><label for="sch-name">Your name</label><input type="text" id="sch-name" name="name" required></div>
              <div class="field"><label for="sch-phone">Phone <span style="font-weight:400;opacity:0.7;">(optional)</span></label><input type="tel" id="sch-phone" name="phone"></div>
            </div>
            <div class="field"><label for="sch-email">Email</label><input type="email" id="sch-email" name="email" required></div>
            <div class="field">
              <label for="sch-notes">Anything else? <span style="font-weight:400;opacity:0.7;">(optional)</span></label>
              <textarea id="sch-notes" name="notes" placeholder="Allergies, what you would like the students to learn, questions…"></textarea>
            </div>
            <button type="submit" class="btn btn--green" style="width:100%;">Send School Inquiry</button>
            <div class="form-success" style="background:rgba(48,99,30,0.12); color:var(--brown); border-color:var(--deep-green);">Grazie! We have your inquiry and will be in touch to plan your students' pasta class.</div>
            <div class="form-error" style="color:var(--brown);">Something went wrong — please email ${SCHOOL_EMAIL} or call (825) 888-4218.</div>
          </form>
        </div>
      </div>
    </section>

    <section class="section section--brown" aria-labelledby="spc-faq-h">
      <div class="container">
        <div class="text-center reveal" style="margin-bottom:40px;"><h2 id="spc-faq-h">Pasta class FAQ</h2></div>
${faqBlock(classFaqs)}
      </div>
    </section>`
}));



/* ============================================================
   4. PRIVATE EVENTS
   ============================================================ */
const peFaqs = [
  { q: 'How many guests can a private event host?', a: 'La Famiglia private events are designed for groups of 10 to 25 guests. Our dining room seats up to 26, so we can host everything from an intimate dinner to a full private gathering.' },
  { q: 'What is included in a private event?', a: 'Private events include a dedicated space, a custom multi-course Italian menu, wine, and music — typically running 2.5 to 3 hours. We tailor the menu and details to your occasion.' },
  { q: 'How much does a private event cost?', a: 'Pricing depends on your group size, menu, and inclusions — every La Famiglia evening is custom. Send us your details and we’ll come back with a tailored quote. A deposit confirms your booking once we agree on the menu.' },
  { q: 'How do I book a private event?', a: 'Start with an inquiry through our contact page or call (825) 888-4218. We will discuss your date, group size, and menu, then secure your evening with a deposit.' },
  { q: 'Can you accommodate dietary restrictions?', a: 'Yes. Share any allergies or dietary needs when planning your event and we will build the menu around your group.' }
];
pages.push(page({
  slug: 'private-events',
  active: 'private-events',
  title: 'Private Events & Group Dining | da Cecot, Edmonton',
  description: 'Host a private La Famiglia dinner at da Cecot in Edmonton. Custom multi-course Italian menu, wine & music for 10–25 guests. Inquire for a tailored quote.',
  ogImage: IMG.dining,
  schema: [
    breadcrumbSchema(trail('Private Events').map((t, i) => i === 2 ? { slug: 'private-events', label: t.label } : t)),
    serviceSchema({ slug: 'private-events', name: 'La Famiglia Private Events', desc: 'Private multi-course Italian dinners for groups of 10–25 in Edmonton, with wine and music.', image: IMG.dining, priceNote: 'Custom quote — contact for details' }),
    faqSchema(peFaqs)
  ],
  body: `${breadcrumb(trail('Private Events').map((t, i) => i === 2 ? { slug: 'private-events', label: t.label } : t))}

${expHero('pe-h1', 'Private Events', 'Gather your people at our family table for a private, multi-course Italian dinner — wine, music, and warmth included.', IMG.dining, true)}

    <section class="section section--cream" aria-labelledby="pe-what-h">
      <div class="container narrow reveal text-center">
        <h2 id="pe-what-h">What is a La Famiglia private event?</h2>
        <p class="lead">A La Famiglia private event is a private group dinner at da Cecot in Edmonton for 10 to 25 guests. You get a dedicated space and a custom multi-course Italian menu paired with wine and music — an unhurried, intimate evening hosted by our family, ideal for birthdays, celebrations, and team gatherings.</p>
      </div>
    </section>

    <section class="section section--brown" aria-labelledby="pe-incl-h">
      <div class="container">
        <div class="text-center reveal" style="margin-bottom:14px;"><h2 id="pe-incl-h">What's included</h2></div>
        <div class="info-grid reveal">
          <div><h3>Your own space</h3><p>A dedicated dining room for your group, seating up to 26.</p></div>
          <div><h3>Custom multi-course menu</h3><p>An Italian menu tailored to your occasion and tastes.</p></div>
          <div><h3>Wine &amp; music</h3><p>Beverages and ambiance to set the tone for the evening.</p></div>
          <div><h3>2.5–3 hours together</h3><p>A relaxed timeline so no one feels rushed.</p></div>
        </div>
        <div class="text-center" style="margin-top:30px;">
          <p style="opacity:0.85;">10–25 guests · Custom menu &amp; pricing tailored to your evening</p>
        </div>
      </div>
    </section>

    <section class="section section--cream" aria-labelledby="pe-how-h">
      <div class="container narrow reveal">
        <div class="text-center">
          <h2 id="pe-how-h">Book your private event</h2>
          <p>Tell us your date, group size, and what you're celebrating — we'll craft a menu to match and send a custom quote, then confirm your evening with a deposit once we agree.</p>
        </div>
        <div class="booking">
          <form data-formsubmit data-subject="Private Event Inquiry — da Cecot" aria-label="Private event booking inquiry">
            <input type="text" name="_honey" style="display:none" tabindex="-1" autocomplete="off">
            <div class="form-row">
              <div class="field">
                <label for="pe-occasion">Occasion</label>
                <select id="pe-occasion" name="occasion">
                  <option>Birthday</option><option>Anniversary</option><option>Corporate dinner</option>
                  <option>Graduation</option><option>Celebration</option><option>Other</option>
                </select>
              </div>
              <div class="field">
                <label for="pe-date">Event date</label>
                <input type="date" id="pe-date" name="event_date" required>
              </div>
            </div>
            <div class="form-row">
              <div class="field">
                <label for="pe-guests">Guest count</label>
                <select id="pe-guests" name="guest_count">
                  <option>10–15 guests</option><option>16–20 guests</option><option>21–25 guests</option>
                </select>
              </div>
              <div class="field">
                <label for="pe-time">Preferred start time <span style="font-weight:400;opacity:0.7;">(optional)</span></label>
                <input type="time" id="pe-time" name="event_time">
              </div>
            </div>
            <div class="form-row">
              <div class="field"><label for="pe-name">Name</label><input type="text" id="pe-name" name="name" required></div>
              <div class="field"><label for="pe-phone">Phone</label><input type="tel" id="pe-phone" name="phone" required></div>
            </div>
            <div class="field"><label for="pe-email">Email</label><input type="email" id="pe-email" name="email" required></div>
            <div class="field">
              <label for="pe-notes">Dietary needs &amp; notes <span style="font-weight:400;opacity:0.7;">(optional)</span></label>
              <textarea id="pe-notes" name="notes" placeholder="Allergies, dietary restrictions, menu preferences, or anything else that will help us plan your evening…"></textarea>
            </div>
            <button type="submit" class="btn btn--green" style="width:100%;">Send Your Inquiry</button>
            <div class="form-success" style="background:rgba(48,99,30,0.12); color:var(--brown); border-color:var(--deep-green);">Grazie! We've received your event inquiry and will be in touch within 24 hours.</div>
            <div class="form-error" style="color:var(--brown);">Something went wrong — please call us at (825) 888-4218 or email info@dacecotfood.com.</div>
          </form>
        </div>
      </div>
    </section>

    <section class="section section--brown" aria-labelledby="pe-faq-h">
      <div class="container">
        <div class="text-center reveal" style="margin-bottom:40px;"><h2 id="pe-faq-h">Private events FAQ</h2></div>
${faqBlock(peFaqs)}
      </div>
    </section>`
}));

/* ============================================================
   4b. SEASONAL EVENTS — "Le Feste" (events.html)
   Haruun, 2026-12-01: the in-house events get their own page under
   Experiences, a fourth box under "Ways to gather around the table", and
   Natale da Cecot lives here. Natale used to be a pasted standalone block on
   the hub with its own CSS, fonts and a 157 KB inline photo; it is rebuilt
   here from the site's own sections, form and card styles with the same facts,
   prices, form fields, email subject and Square links. The photo is now
   images/events/natale-table.webp; the hero is Erika's tree photo.
   An event ends itself: the build leaves it out after its day, and on a page
   built earlier main.js removes it ([data-show-until]) and shows the "next
   celebration" note ([data-show-from]) from the following day.
   ============================================================ */
const FESTE_TODAY = require('../lib/orders/reservations').todayISO();
const NATALE = {
  date: '2026-12-22', dateLabel: 'Tuesday, December 22', after: '2026-12-23',
  subject: 'Natale da Cecot registration',
  seatings: ['5–7 pm', '7:30–9 pm'], seats: 24,
  tickets: [
    { value: 'individual', label: 'Individual seat · $40 CAD', sent: 'Individual seat · $40 CAD', name: 'Individual seat', price: 40, pay: 'https://square.link/u/8Zv94WXr' },
    { value: 'family', label: 'Family ticket · $120 CAD (2 adults + 2 children)', sent: 'Family ticket · $120 CAD · 4 seats', name: 'Family ticket (2 adults + 2 children)', price: 120, pay: 'https://square.link/u/kPKw7Bm0' }
  ],
  dinner: ['Cured meat board and Christmas cicchetti', 'Three gourmet pizza flavours, served in rounds, family-style', 'Italian hot chocolate and warm panettone'],
  address: '8137 104 St NW, Edmonton'
};
const NATALE_ON = FESTE_TODAY <= NATALE.date;
const nataleFaqs = [
  { q: 'What is Natale da Cecot?', a: `Natale da Cecot is a Christmas pizza party with Tombola at da Cecot in Edmonton on ${NATALE.dateLabel}, 2026. Dinner is a cured meat board and Christmas cicchetti, three gourmet pizza flavours served in rounds family-style, then Italian hot chocolate and warm panettone. There are two seatings, ${NATALE.seatings.join(' and ')}, with ${NATALE.seats} seats each at communal tables.` },
  { q: 'How much are Natale da Cecot tickets?', a: `An individual seat is ${NATALE.tickets[0].price} CAD. A family ticket is ${NATALE.tickets[1].price} CAD for 2 adults and 2 children, and family tickets are available at both seatings. Register on this page, then pay in full through Square. Your ticket includes the event menu and Tombola. Gratuity is optional, and additional drinks and food are available for purchase separately.` },
  { q: 'Can kids come to Natale da Cecot?', a: 'Yes. Every table gets cards for Tombola, Italian bingo. Kids and adults can play during dinner, with gifts and giveaways at both seatings.' }
];
const festeFaqs = [
  { q: 'What are Le Feste at da Cecot?', a: 'Le Feste are the seasonal celebrations we host ourselves in our dining room in Edmonton. Each one has its own date, menu and tickets, and you register for it right on this page.' }
].concat(NATALE_ON ? nataleFaqs : []);
const nataleSchema = {
  '@context': 'https://schema.org',
  '@type': 'Event',
  name: 'Natale da Cecot — Christmas Pizza Party & Tombola',
  description: nataleFaqs[0].a,
  image: `${BASE}/images/events/natale-table.webp`,
  startDate: NATALE.date + 'T17:00:00-07:00',
  endDate: NATALE.date + 'T21:00:00-07:00',
  eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
  eventStatus: 'https://schema.org/EventScheduled',
  location: { '@type': 'Place', name: NAP.name, address: POSTAL_ADDRESS },
  organizer: { '@type': 'Organization', name: NAP.name, url: BASE },
  offers: NATALE.tickets.map((t) => ({
    '@type': 'Offer', name: t.name, price: t.price.toFixed(2), priceCurrency: 'CAD',
    availability: 'https://schema.org/InStock', url: `${BASE}/events.html#natale-da-cecot`, validThrough: NATALE.date + 'T17:00:00-07:00'
  }))
};
const festeTrail = trail('Seasonal Events').map((t, i) => i === 2 ? { slug: 'events', label: t.label } : t);
const nataleHtml = `    <div data-show-until="${NATALE.date}">
    <section class="section section--linen" id="natale-da-cecot" aria-labelledby="natale-h">
      <div class="container">
        <div class="text-center narrow reveal" style="margin-bottom:44px;">
          <span class="label" style="color:var(--terracotta);"><time datetime="${NATALE.date}">${NATALE.dateLabel}</time></span>
          <h2 id="natale-h">Natale da Cecot</h2>
          <p class="lead">Christmas Pizza Party &amp; Tombola</p>
        </div>
        <div class="two-col reveal">
          <figure class="feste-photo">${img('images/events/natale-table.webp', 'Guests sharing pizza and cicchetti at a candlelit Christmas table', '', ' width="861" height="444"')}</figure>
          <div>
            <h3>Christmas dinner</h3>
            <ul class="feste-list">
${NATALE.dinner.map((d) => `              <li>${d}</li>`).join('\n')}
            </ul>
            <h3>Tombola at every table</h3>
            <p>Every table gets cards for Italian bingo. Kids and adults can play during dinner, with gifts and giveaways at both seatings.</p>
            <div class="feste-seatings" aria-label="Seatings">
${NATALE.seatings.map((s) => `              <span>${s}</span>`).join('\n')}
            </div>
            <p class="feste-small">${NATALE.seats} seats per seating · Communal tables</p>
          </div>
        </div>
      </div>
    </section>

    <section class="section section--cream" aria-labelledby="natale-reg-h">
      <div class="container narrow reveal">
        <div class="text-center">
          <h2 id="natale-reg-h">Register &amp; pay in full</h2>
          <p>Register here first, then continue to Square to pay in full.</p>
        </div>
        <div class="booking">
          <form id="natale-form" aria-label="Natale da Cecot registration" data-subject="${NATALE.subject}">
            <div class="form-row">
              <div class="field"><label for="nat-name">Full name</label><input type="text" id="nat-name" name="name" autocomplete="name" required></div>
              <div class="field"><label for="nat-email">Email</label><input type="email" id="nat-email" name="email" autocomplete="email" required></div>
            </div>
            <div class="form-row">
              <div class="field">
                <label for="nat-ticket">Ticket</label>
                <select id="nat-ticket" name="ticket" required>
                  <option value="">Choose a ticket</option>
${NATALE.tickets.map((t) => `                  <option value="${t.value}" data-sent="${t.sent}" data-pay="${t.pay}">${t.label}</option>`).join('\n')}
                </select>
              </div>
              <div class="field">
                <label for="nat-seating">Seating</label>
                <select id="nat-seating" name="seating" required>
                  <option value="">Choose a seating</option>
${NATALE.seatings.map((s) => `                  <option value="${s}">${s}</option>`).join('\n')}
                </select>
              </div>
            </div>
            <div class="field">
              <label for="nat-allergies">Food allergies <span style="font-weight:400;opacity:0.7;">(optional)</span></label>
              <textarea id="nat-allergies" name="allergies" rows="3" placeholder="Please note any food allergies in your group"></textarea>
            </div>
            <p class="feste-small">Family tickets are available at both seatings. Complete the form to register before continuing to Square.</p>
            <button type="submit" class="btn btn--green" style="width:100%;">Submit registration</button>
            <div class="form-error" role="alert" style="color:var(--brown);">We could not send your registration. Please try again or email inquiries@dacecotfood.com.</div>
          </form>
          <div class="feste-pay" id="natale-pay" hidden aria-live="polite">
            <span class="label" style="color:var(--terracotta);">Step 2 · Pay in full</span>
            <p>We received your registration. Continue to Square to pay in full. Check that your ticket and seating match before paying.</p>
            <a id="natale-square" class="btn btn--terra" href="#natale-da-cecot">Continue to Square</a>
          </div>
        </div>
        <p class="text-center feste-small" style="margin-top:24px;">Your ticket includes the event menu and Tombola. Gratuity is optional. Additional drinks and food are available for purchase separately.</p>
        <p class="text-center feste-small">${NATALE.address}</p>
      </div>
    </section>

    <section class="section section--brown" aria-labelledby="natale-faq-h">
      <div class="container">
        <div class="text-center reveal" style="margin-bottom:40px;"><h2 id="natale-faq-h">Natale da Cecot FAQ</h2></div>
${faqBlock(nataleFaqs)}
      </div>
    </section>
    </div>
    <script>
    (function () {
      var form = document.getElementById('natale-form');
      if (!form) return;
      var pay = document.getElementById('natale-pay');
      var square = document.getElementById('natale-square');
      var error = form.querySelector('.form-error');
      var button = form.querySelector('button[type="submit"]');
      form.addEventListener('input', function () { pay.hidden = true; });
      form.addEventListener('submit', function (event) {
        event.preventDefault();
        if (!form.reportValidity()) return;
        var ticket = form.ticket.options[form.ticket.selectedIndex];
        var data = {
          _subject: form.getAttribute('data-subject'),
          name: form.name.value,
          email: form.email.value,
          ticket: ticket.getAttribute('data-sent'),
          seating: form.seating.value,
          allergies: form.allergies.value.trim() || 'None noted'
        };
        var controls = [].slice.call(form.elements);
        pay.hidden = true;
        error.classList.remove('show');
        controls.forEach(function (c) { c.disabled = true; });
        button.textContent = 'Sending registration…';
        fetch('/api/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
          .then(function (r) { return r.json().then(function (j) { if (!r.ok || !j.success) throw new Error('failed'); }); })
          .then(function () {
            square.href = ticket.getAttribute('data-pay');
            form.hidden = true;
            pay.hidden = false;
            square.focus();
          })
          .catch(function () { error.classList.add('show'); })
          .then(function () {
            controls.forEach(function (c) { c.disabled = false; });
            button.textContent = 'Submit registration';
          });
      });
    })();
    </script>
`;
const festeNextHtml = (from) => `    <section class="section section--linen" aria-labelledby="feste-next-h"${from ? ` data-show-from="${from}" hidden` : ''}>
      <div class="container narrow text-center reveal">
        <h2 id="feste-next-h">Our next celebration is coming soon</h2>
        <p>New dates are posted here first. Follow <a href="https://www.instagram.com/cecotkitchen/" target="_blank" rel="noopener" style="color:var(--terracotta); font-weight:600;">@cecotkitchen</a> or email <a href="mailto:inquiries@dacecotfood.com" style="color:var(--terracotta); font-weight:600;">inquiries@dacecotfood.com</a> to hear when tickets open.</p>
      </div>
    </section>
`;
pages.push(page({
  slug: 'events',
  active: 'events',
  title: 'Le Feste: Seasonal Events | da Cecot, Edmonton',
  description: NATALE_ON
    ? 'Seasonal events at da Cecot in Edmonton. Natale da Cecot, a Christmas pizza party with Tombola, Tuesday December 22: two seatings, $40 seats, $120 family tickets.'
    : 'Le Feste: the seasonal celebrations da Cecot hosts in its Edmonton dining room, each with its own date, menu and tickets.',
  ogImage: NATALE_ON ? 'images/events/natale-table.webp' : 'images/events/natale-tree.webp',
  schema: [breadcrumbSchema(festeTrail), faqSchema(festeFaqs)].concat(NATALE_ON ? [nataleSchema] : []),
  body: `${breadcrumb(festeTrail)}

    <section class="hero hero--page hero--dark" style="background-image:linear-gradient(rgba(36,16,12,0.62), rgba(36,16,12,0.62)), url('images/events/natale-tree.webp'); background-position:center 35%;" aria-labelledby="ev-h1">
      <div class="hero__inner reveal">
        <span class="label">Seasonal Events at da Cecot</span>
        <h1 id="ev-h1">Le Feste</h1>
        <p>The celebrations we host ourselves, in our own dining room: Italian traditions, family tables and a reason to gather each season.</p>
      </div>
    </section>

    <section class="section section--cream" aria-labelledby="ev-what-h">
      <div class="container narrow reveal text-center">
        <h2 id="ev-what-h">What are Le Feste?</h2>
        <p class="lead">${festeFaqs[0].a}</p>
      </div>
    </section>

${NATALE_ON ? nataleHtml + festeNextHtml(NATALE.after) : festeNextHtml('')}`
}));

/* ============================================================
   5. CATERING
   ============================================================ */
const catFaqs = [
  { q: 'What does da Cecot cater?', a: 'We cater fresh Italian comfort food across Edmonton: cicchetti and Friulian charcuterie boards, lasagna and cannelloni trays, ravioli, tortelloni and gnocchi with their sauce, salads and grilled vegetables, goulash and polenta, tiramisù, and the Italian coffee ritual. Menus suit offices, parties, celebrations, and gatherings, with heat-and-serve options to make hosting easy.' },
  { q: 'How much does catering cost?', a: 'Catering is budget-friendly and quoted per event based on your menu and headcount. Contact us for a custom quote tailored to your gathering.' },
  { q: 'How much notice do you need?', a: 'We recommend reaching out as early as possible — especially for larger orders and weekends — so we can confirm availability and prep your menu fresh. Get in touch and we will let you know what is possible for your date.' },
  { q: 'Do you deliver, and where?', a: 'We serve the Edmonton area, including Millwoods, Terwillegar, Chappelle, and Heritage Valley. Share your location when you inquire and we will confirm delivery details.' },
  { q: 'Can you handle vegetarian, vegan, or gluten-free needs?', a: 'Yes. We offer egg-based, vegan, and gluten-free pasta options and can build your catering menu around dietary needs. Just let us know when you request a quote.' }
];

/* The catering menu as text, from .claude/catering-data.js (Erika's Catering
   Menu PDF). No prices and no terms (Haruun, 2026-12-01): every catering order
   is quoted, and Erika settles the details with the guest after they reach
   out. test/build-output.test.js fails if a $ amount or deposit / payment /
   cancellation wording shows up on the catering page. */
const CATERING = require('./catering-data');
const catEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const CAT_DIET = Object.fromEntries(CATERING.DIET_KEYS);
const catTag = (t) => `<abbr class="cat-tag" title="${CAT_DIET[t]}">${t}</abbr>`;
const catList = (label, items) => (items && items.length)
  ? `<p class="cat-item__label">${label}</p><ul class="cat-item__list">${items.map((i) => `<li>${catEsc(i)}</li>`).join('')}</ul>`
  : '';
const cateringMenuHtml = `
        <div class="cat-menu" id="catering-menu">
          <div class="text-center reveal">
            <span class="label">The catering menu</span>
            <h2 id="cat-menu-h">What we bring to your table</h2>
            <p>Everything is made by hand in our kitchen. Tell us what you would like and how many you are feeding, and we will build the menu with you.</p>
            <p class="cat-keys">${CATERING.DIET_KEYS.map(([k, v]) => `<span>${catTag(k)} ${v}</span>`).join('')}</p>
          </div>
          <div class="cat-grid">
${CATERING.offering.map((o) => `            <article class="cat-item reveal" id="cat-${o.id}">
              <span class="cat-item__kicker">${catEsc(o.kicker)}</span>
              <h3>${catEsc(o.name)}${(o.tags || []).map((t) => ' ' + catTag(t)).join('')}</h3>
              <p>${catEsc(o.d)}</p>
              ${catList(o.chooseLabel || 'Choose from', o.choose)}
              ${catList('Sauces', o.sauces)}
              ${catList('Sizes', o.sizes)}
              ${o.note ? `<p class="cat-item__note">${catEsc(o.note)}</p>` : ''}
            </article>`).join('\n')}
          </div>
          <p class="text-center cat-menu__cta reveal"><a class="btn btn--green" href="#cat-quote-h">Ask about your event</a></p>
        </div>`;
pages.push(page({
  slug: 'catering',
  active: 'catering',
  title: 'Italian Catering in Edmonton | da Cecot Food',
  description: 'Budget-friendly Italian catering in Edmonton from da Cecot. Fresh pasta, lasagna trays & sauces for offices, parties & events. Heat-and-serve — get a quote.',
  ogImage: IMG.lasagna,
  schema: [
    breadcrumbSchema([{ slug: 'index', label: 'Home' }, { slug: 'menu', label: 'Menu' }, { slug: 'catering', label: 'Catering' }]),
    serviceSchema({ slug: 'catering', name: 'Italian Catering', desc: 'Budget-friendly Italian catering in Edmonton: fresh pasta, lasagna trays, and sauces for events and offices.', image: IMG.lasagna, priceNote: 'Custom quote per event' }),
    faqSchema(catFaqs)
  ],
  body: `${breadcrumb([{ slug: 'index', label: 'Home' }, { slug: 'menu', label: 'Menu' }, { slug: 'catering', label: 'Catering' }])}

${expHero('cat-h1', 'Catering', 'Handcrafted Italian catering for events, offices, and celebrations across Edmonton.', 'images/food/caprese-canapes.jpg', true)}

    <section class="section section--cream" aria-labelledby="cat-intro-h">
      <div class="container narrow reveal text-center">
        <h2 id="cat-intro-h">Let's make your event special.</h2>
        <p class="lead">At da Cecot, we take pride in offering a menu that embraces inclusivity, catering to a wide range of dietary preferences and requirements.</p>
        <p>Offices, family celebrations, team-building days and holiday parties: we cook it fresh, and you get to sit down with your guests.</p>
      </div>
      <div class="container">${cateringMenuHtml}
      </div>
    </section>

    <section class="section section--linen" aria-labelledby="cat-quote-h">
      <div class="container narrow reveal">
        <div class="text-center">
          <h2 id="cat-quote-h">Contact us for pricing &amp; details</h2>
          <p>Tell us your date, headcount, and what you have in mind — we'll get back to you with pricing and a tailored proposal within 24 hours. Or reach us directly at <a href="tel:+18258884218">(825) 888-4218</a>.</p>
        </div>
        <div class="booking">
          <form data-formsubmit data-subject="Catering Quote Request — da Cecot" aria-label="Catering quote request">
            <input type="text" name="_honey" style="display:none" tabindex="-1" autocomplete="off">
            <div class="form-row">
              <div class="field">
                <label for="cat-guests">Guest count</label>
                <select id="cat-guests" name="guest_count">
                  <option>Under 15 guests</option>
                  <option>15–25 guests</option>
                  <option>26–40 guests</option>
                  <option>41–60 guests</option>
                  <option>60+ guests</option>
                </select>
              </div>
              <div class="field">
                <label for="cat-date">Event date</label>
                <input type="date" id="cat-date" name="event_date" required>
              </div>
            </div>
            <div class="form-row">
              <div class="field">
                <label for="cat-menu">Menu interest</label>
                <select id="cat-menu" name="menu_interest">
                  <option>Cicchetti &amp; boards</option>
                  <option>Lasagna &amp; baked pasta</option>
                  <option>Filled pasta &amp; gnocchi</option>
                  <option>Full spread (starters, pasta, sides &amp; dessert)</option>
                  <option>Not sure — please suggest</option>
                </select>
              </div>
              <div class="field">
                <label for="cat-occasion">Occasion <span style="font-weight:400;opacity:0.7;">(optional)</span></label>
                <select id="cat-occasion" name="occasion">
                  <option value="">Select…</option>
                  <option>Office / Corporate</option><option>Birthday</option><option>Wedding</option>
                  <option>Anniversary</option><option>Holiday party</option><option>Graduation</option><option>Other</option>
                </select>
              </div>
            </div>
            <div class="form-row">
              <div class="field">
                <label for="cat-time">Event time <span style="font-weight:400;opacity:0.7;">(optional)</span></label>
                <input type="time" id="cat-time" name="event_time">
              </div>
              <div class="field">
                <label for="cat-service">Service style <span style="font-weight:400;opacity:0.7;">(optional)</span></label>
                <select id="cat-service" name="service_style">
                  <option value="">Select…</option>
                  <option>Heat-and-serve delivery</option><option>Drop-off delivery</option>
                  <option>On-site serving</option><option>Pickup</option>
                </select>
              </div>
            </div>
            <div class="field">
              <label for="cat-venue">Venue / delivery address <span style="font-weight:400;opacity:0.7;">(optional)</span></label>
              <input type="text" id="cat-venue" name="venue_address" placeholder="Where should we deliver or serve?">
            </div>
            <div class="form-row">
              <div class="field"><label for="cat-name">Name</label><input type="text" id="cat-name" name="name" required></div>
              <div class="field"><label for="cat-phone">Phone</label><input type="tel" id="cat-phone" name="phone" required></div>
            </div>
            <div class="field"><label for="cat-email">Email</label><input type="email" id="cat-email" name="email" required></div>
            <div class="field">
              <label for="cat-notes">Dietary needs &amp; other details <span style="font-weight:400;opacity:0.7;">(optional)</span></label>
              <textarea id="cat-notes" name="notes" placeholder="Allergies, dietary restrictions (vegan, gluten-free counts), or anything else that helps us quote accurately…"></textarea>
            </div>
            <button type="submit" class="btn btn--green" style="width:100%;">Request a Quote</button>
            <div class="form-success" style="background:rgba(48,99,30,0.12); color:var(--brown); border-color:var(--deep-green);">Grazie! We've received your catering request and will send a custom quote within 24 hours.</div>
            <div class="form-error" style="color:var(--brown);">Something went wrong — please call us at (825) 888-4218 or email info@dacecotfood.com.</div>
          </form>
        </div>
      </div>
    </section>`
}));

/* ============================================================
   FINAL WRITE: pages, favicon, robots, sitemap, 404, min css
   ============================================================ */
const ALL_SLUGS = [
  'index', 'menu', 'experiences', 'sunday-pasta-classes',
  'private-events', 'events', 'catering', 'pasta-shop',
  'our-story', 'visit-us', 'reservations', 'partnerships', 'gift-cards'
];

// pages array order matches push order; write each
pages.forEach((html) => {
  const m = html.match(/<link rel="canonical" href="([^"]+)">/);
  let slug = 'index';
  if (m) {
    const u = m[1].replace(BASE, '').replace(/^\//, '').replace('.html', '').replace(/\/$/, '');
    slug = u === '' ? 'index' : u;
  }
  fs.writeFileSync(path.join(ROOT, slug + '.html'), html, 'utf8');
});

/* favicon — terracotta circle with serif "D" monogram */
const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="14" fill="#4a1e18"/>
  <circle cx="32" cy="32" r="22" fill="none" stroke="#c4a035" stroke-width="2.5"/>
  <text x="32" y="43" font-family="Georgia, 'Times New Roman', serif" font-size="34" fill="#f9f7ef" text-anchor="middle" font-style="italic">D</text>
</svg>`;
fs.writeFileSync(path.join(ROOT, 'favicon.svg'), favicon, 'utf8');

/* robots.txt */
const robots = `User-agent: *
Allow: /

Sitemap: ${BASE}/sitemap.xml
`;
fs.writeFileSync(path.join(ROOT, 'robots.txt'), robots, 'utf8');

/* sitemap.xml */
const today = '2026-05-30';
const priority = (s) => s === 'index' ? '1.0' : (['menu', 'experiences', 'pasta-shop', 'visit-us', 'reservations'].includes(s) ? '0.9' : '0.8');
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${ALL_SLUGS.map(s => `  <url>
    <loc>${BASE}/${s === 'index' ? '' : s + '.html'}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${s === 'index' ? 'weekly' : 'monthly'}</changefreq>
    <priority>${priority(s)}</priority>
  </url>`).join('\n')}
</urlset>
`;
fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), sitemap, 'utf8');

/* 404 page */
const notFound = page({
  slug: '404',
  active: '',
  title: 'Page Not Found | da Cecot Food, Edmonton',
  description: "The page you're looking for isn't here. Head back to da Cecot Food's homepage to explore our Italian menu, experiences, and reservations in Edmonton.",
  ogImage: IMG.pasta,
  schema: [],
  body: `    <section class="section section--brown" style="min-height:60vh; display:flex; align-items:center;">
      <div class="container text-center narrow reveal">
        <span class="label">Error 404</span>
        <h1>This page wandered off.</h1>
        <p>The page you're looking for can't be found — but there's still plenty of pasta to discover. Let's get you back to the table.</p>
        <div class="btn-wrap"><a href="index.html" class="btn btn--terra">Back to Home</a></div>
        <p style="margin-top:30px;"><a href="menu.html" style="color:var(--gold); text-decoration:underline;">View the Menu</a> &nbsp;·&nbsp; <a href="experiences.html" style="color:var(--gold); text-decoration:underline;">Experiences</a> &nbsp;·&nbsp; <a href="visit-us.html" style="color:var(--gold); text-decoration:underline;">Visit Us</a></p>
      </div>
    </section>`
});
fs.writeFileSync(path.join(ROOT, '404.html'), notFound.replace('<meta name="robots" content="index, follow">', '<meta name="robots" content="noindex, follow">'), 'utf8');

/* Gift Cards — Erika's catalogue (lib/giftcards.js); Square sells and delivers.
   Flexible cards go straight to Square. Fixed-value cards first open a dialog
   with the exact amount to type in, because Square's preset buttons can't show
   $45 or $95. Rendered real HTML text — the price is never only inside the art. */
const GIFT = require('../lib/giftcards');
const giftEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const giftCard = (c) => {
  const img = `images/gift-cards/${c.slug}`;
  const hasLarge = fs.existsSync(path.join(ROOT, img + '-1280.webp'));
  const srcset = hasLarge ? ` srcset="${img}-640.webp 640w, ${img}-1280.webp 1280w" sizes="(min-width: 1024px) 380px, (min-width: 640px) 50vw, 100vw"` : '';
  // No separate amount box: the price line and description already say it,
  // and fixed cards repeat the exact amount in the dialog before Square.
  const cta = c.exact
    ? `<button type="button" class="btn btn--terra gift-card__btn" data-gift-open data-gift-slug="${c.slug}" data-gift-value="${giftEsc(c.value)}" data-gift-title="${giftEsc(c.title)}" data-gift-exact="${giftEsc(c.exact.join(' · '))}">${giftEsc(c.button)}</button>`
    : `<a class="btn btn--terra gift-card__btn" href="${GIFT.SQUARE_GIFT_URL}" target="_blank" rel="noopener" data-gift-go data-gift-slug="${c.slug}" data-gift-value="${giftEsc(c.value)}">${giftEsc(c.button)}<span class="sr-only"> (opens Square in a new tab)</span></a>`;
  return `          <article class="gift-card" data-gift-card="${c.slug}" data-gift-value="${giftEsc(c.value)}">
            <div class="gift-card__art"><img src="${img}-640.webp"${srcset} width="640" height="400" alt="${giftEsc(c.alt)}" loading="lazy" decoding="async"></div>
            <div class="gift-card__body">
              <h2 class="gift-card__title">${giftEsc(c.title)}</h2>
              <p class="gift-card__price">${giftEsc(c.price)}</p>
              <p class="gift-card__desc">${giftEsc(c.desc)}</p>
              ${cta}
            </div>
          </article>`;
};
const giftPage = page({
  slug: 'gift-cards',
  active: 'gift-cards',
  title: 'Gift Cards | da Cecot Food, Edmonton',
  description: 'Give the gift of Da Cecot: eGift cards for fresh pasta, sauces, dinner and hands-on pasta experiences in Edmonton. Delivered by email through Square.',
  ogImage: 'images/gift-cards/gift-for-your-table-640.webp',
  schema: [breadcrumbSchema([{ slug: 'index', label: 'Home' }, { slug: 'gift-cards', label: 'Gift Cards' }])],
  body: `    <section class="section section--brown">
      <div class="container text-center narrow reveal">
        <span class="label">eGift Cards</span>
        <h1>Give the Gift of Da Cecot</h1>
        <p>From fresh pasta for home to an evening around our table, choose a gift made to bring people closer.</p>
      </div>
    </section>
    <section class="section section--cream">
      <div class="container">
        <ol class="gift-steps">
          <li><strong>Choose a card</strong> below.</li>
          <li><strong>Buy it on Square</strong> — our secure checkout. For a fixed gift, enter the exact amount shown on the card.</li>
          <li><strong>Square emails the eGift card</strong> to the person you choose.</li>
        </ol>
        <div class="gift-grid">
${GIFT.live().map(giftCard).join('\n')}
        </div>
        <p class="gift-note">Da Cecot eGift cards hold a dollar value. Each card describes what that amount is meant for; the recipient can apply it to eligible Da Cecot purchases. Questions about a gift card? Email <a href="mailto:info@dacecotfood.com">info@dacecotfood.com</a> or call (825) 888-4218.</p>
      </div>
    </section>
    <dialog class="gift-dialog" data-gift-dialog aria-labelledby="gift-dialog-title">
      <h2 id="gift-dialog-title" data-gift-dialog-title>Before you go to Square</h2>
      <p>On the Square purchase page, enter the exact gift value shown here:</p>
      <p class="gift-dialog__amount" data-gift-dialog-amount></p>
      <p class="gift-dialog__help">Square shows a few preset amounts — use the custom amount field for this one.</p>
      <div class="gift-dialog__actions">
        <a class="btn btn--terra" href="${GIFT.SQUARE_GIFT_URL}" target="_blank" rel="noopener" data-gift-continue>Continue to Square<span class="sr-only"> (opens in a new tab)</span></a>
        <button type="button" class="btn btn--outline" data-gift-close>Back</button>
      </div>
    </dialog>`
});
fs.writeFileSync(path.join(ROOT, 'gift-cards.html'), giftPage, 'utf8');

/* Cancel-a-reservation page — opened from the button in the confirmation email.
   Opening it changes nothing (mail scanners open every link); js/main.js looks
   the booking up and only the button on the page cancels. Not in the sitemap,
   noindex: it is useless without a signed link. */
const cancelPage = page({
  slug: 'cancel-reservation',
  active: '',
  title: 'Cancel Your Reservation | da Cecot Food, Edmonton',
  description: 'Cancel a table reservation at da Cecot Food, Edmonton, from the link in your confirmation email.',
  ogImage: IMG.pasta,
  schema: [],
  body: `    <section class="section section--cream" style="min-height:60vh;">
      <div class="container narrow">
        <div class="booking" data-guest-cancel style="text-align:center;">
          <h1 style="margin-top:0;" data-gc-title>Cancel your reservation</h1>
          <p data-gc-msg>Looking up your reservation…</p>
          <div data-gc-details hidden style="margin:18px 0;"></div>
          <p data-gc-actions hidden style="margin-top:22px;">
            <button type="button" class="btn btn--terra" data-gc-confirm>Yes, cancel my reservation</button>
          </p>
          <p style="opacity:0.85; margin-top:18px;" data-gc-help>Questions, or want a different time? Call <a href="tel:+18258884218" style="color:var(--terracotta); font-weight:600;">(825) 888-4218</a>.</p>
          <noscript><p>This page needs JavaScript. To cancel, please call us at (825) 888-4218.</p></noscript>
        </div>
      </div>
    </section>`
});
fs.writeFileSync(path.join(ROOT, 'cancel-reservation.html'), cancelPage.replace('<meta name="robots" content="index, follow">', '<meta name="robots" content="noindex, nofollow">')
  // No analytics here: the address carries the booking id and its signature.
  .replace(/  <!-- Vercel Web Analytics[\s\S]*?insights\/script\.js"><\/script>\n/, ''), 'utf8');

/* minify CSS */
function minifyCss(css) {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{}:;,>])\s*/g, '$1')
    .replace(/;}/g, '}')
    .trim();
}
const srcCss = fs.readFileSync(path.join(ROOT, 'css', 'styles.css'), 'utf8');
fs.writeFileSync(path.join(ROOT, 'css', 'styles.min.css'), minifyCss(srcCss), 'utf8');

console.log('Built ' + pages.length + ' pages + 404, sitemap, robots, favicon, minified CSS.');
console.log('Slugs: ' + ALL_SLUGS.join(', '));
