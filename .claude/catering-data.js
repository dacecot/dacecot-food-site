/* What da Cecot caters. Source: Erika's "CECatering Menu 2026" PDF (her email
   to Haruun, 2026-12-01 evening; it replaces the June "Catering Menu.pdf"). Shown as photo blocks with one short line each
   (Haruun, 2026-12-01: "make it blocks, add photos, too much text and too
   long"). The full sizes and choices are in Erika's PDF; she settles them with
   the guest when she quotes.

   No prices, ever (Haruun, 2026-12-01): catering is "quote on request", and
   test/build-output.test.js fails if a $ amount shows up on the page.

   tags use the PDF's dietary keys: V vegetarian, VG vegan, GF gluten-free,
   DF dairy-free, NF nut-free. photo = images/catering/<photo>.webp. */

const DIET_KEYS = [
  ['V', 'vegetarian'], ['VG', 'vegan'], ['GF', 'gluten-free'], ['DF', 'dairy-free'], ['NF', 'nut-free']
];

const offering = [
  {
    id: 'cicchetti', name: 'Cicchetti Veneziani', photo: 'cicchetti', alt: 'A tray of crostini topped with tomato and olive tapenade',
    d: 'Handmade Venetian small bites: crostini, polenta bites, arancini, grilled vegetables, salumi spiedini.',
    serves: '90 or 120 pieces · 15 to 28 guests'
  },
  {
    id: 'tagliere', name: 'Tagliere Friulano', tags: ['NF'], photo: 'tagliere', alt: 'Salumi, mozzarella and tomato bites on a wooden board',
    d: 'Montasio and Italian cheeses, prosciutto, salumi, house pickles, olives and grissini.',
    serves: 'Boards for 8 to 18'
  },
  {
    id: 'lasagna', name: 'Lasagna Trays', photo: 'lasagna', alt: 'Trays of baked lasagna',
    d: 'Bolognese, funghi, zucchine & scamorza, or prosciutto & funghi. Gluten-free on request.',
    serves: 'Trays for 4 to 20'
  },
  {
    id: 'cannelloni', name: 'Cannelloni Ricotta & Spinaci', tags: ['V', 'NF'], photo: 'cannelloni', alt: 'A baked pasta dish in a glass pan',
    d: 'Ricotta and spinach rolled in fresh pasta, baked with tomato and béchamel.',
    serves: 'Trays for 4 to 20'
  },
  {
    id: 'filled-pasta', name: 'Ravioli & Tortelloni', photo: 'filled-pasta', alt: 'Ravioli in butter and sage',
    d: 'Filled by hand: ricotta & spinaci, three cheese, mortadella or seasonal. Butter & sage or pomodoro.',
    serves: 'Trays for 4 to 20'
  },
  {
    id: 'gnocchi', name: 'Gnocchi al Pomodoro', photo: 'gnocchi', alt: 'Gnocchi in tomato sauce with Parmigiano',
    d: 'Soft potato gnocchi in slow-simmered tomato sauce. Vegan, gluten-free zucchine or pumpkin gnocchi too.',
    serves: 'Trays for 4 to 20'
  },
  {
    id: 'greens', name: 'Salads & Grilled Vegetables', photo: 'greens', alt: 'A plate of grilled vegetables',
    d: 'Grilled vegetables with roasted garlic dressing and bread, or rucola, datterini and cucumber salad.',
    serves: 'Trays for 6 to 20'
  },
  {
    id: 'warm-mains', name: 'Goulash & Polenta', tags: ['GF'], photo: 'goulash-polenta', alt: 'Beef goulash over creamy polenta',
    d: 'Goulash Triestino, creamy polenta and grilled chicken skewers, from Friuli and Austria.',
    serves: 'Trays for 4 to 20'
  },
  {
    id: 'dolci', name: 'Tiramisù & Panna Cotta', photo: 'tiramisu', alt: 'Tiramisù dusted with cocoa',
    d: 'Tiramisù classico, and a vegan, gluten-free panna cotta with fruit coulis. San Pellegrino to drink.',
    serves: 'Pans for 8 to 22 · cups from 8'
  }
];

module.exports = { offering, DIET_KEYS };
