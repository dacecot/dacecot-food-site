/* What da Cecot caters. Source: Erika's "Catering Menu.pdf" (email "Re: update
   website", 2026-06-14). Shown as photo blocks with one short line each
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
    d: 'Italian cheeses, prosciutto, salumi, house pickles, olives and grissini.',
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
    d: 'Filled by hand, with butter & sage or pomodoro.',
    serves: 'Serves 2 to 10'
  },
  {
    id: 'gnocchi', name: 'Gnocchi al Pomodoro', photo: 'gnocchi', alt: 'Gnocchi in tomato sauce with Parmigiano',
    d: 'Soft potato gnocchi in slow-simmered tomato sauce. Gluten-free and vegan options.',
    serves: 'Serves 2 to 10'
  },
  {
    id: 'greens', name: 'Salads & Grilled Vegetables', photo: 'greens', alt: 'A plate of grilled vegetables',
    d: 'Local produce, grilled or fresh, with extra virgin olive oil.',
    serves: 'Trays for 6 to 20'
  },
  {
    id: 'warm-mains', name: 'Goulash & Polenta', tags: ['GF'], photo: 'goulash-polenta', alt: 'Beef goulash over creamy polenta',
    d: 'Goulash Triestino, creamy polenta and grilled chicken, from the Friulian countryside.',
    serves: 'Trays for 4 to 20'
  },
  {
    id: 'tiramisu', name: 'Tiramisù & Coffee', photo: 'coffee', alt: 'Guests sharing coffee at the table',
    d: 'Tiramisù cups, Italian sodas, and La Condivisione, our coffee shared at the table.',
    serves: '12 tiramisù cups · 4 coffees per pot'
  }
];

module.exports = { offering, DIET_KEYS };
