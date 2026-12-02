/* What da Cecot caters, as text. Source: Erika's "Catering Menu.pdf"
   (email "Re: update website", 2026-06-14). Haruun, 2026-12-01: show the
   menu WITHOUT prices — catering stays "quote on request", so nothing here
   carries a price and test/build-output.test.js fails if a $ amount shows up
   in the offering. Sizes and how many each serves are shown.

   tags use the PDF's dietary keys: V vegetarian, VG vegan, GF gluten-free,
   DF dairy-free, NF nut-free. */

const DIET_KEYS = [
  ['V', 'vegetarian'], ['VG', 'vegan'], ['GF', 'gluten-free'], ['DF', 'dairy-free'], ['NF', 'nut-free']
];

const PAN = {
  small: 'Small tray — serves 4',
  family: 'Family 13×7×3″',
  half: 'Half pan 13×10×3″',
  full: 'Full pan 21×13×3″'
};

const offering = [
  {
    id: 'cicchetti', name: 'Cicchetti Veneziani', kicker: 'Venetian small bites',
    d: 'Born in the taverns of Venice and Friuli, cicchetti are little bites meant to bring people closer — each piece made by hand, perfect for sharing and celebrating.',
    choose: ['Crostini', 'Polenta bites (GF)', 'Arancini', 'Grilled seasonal vegetables (VG, GF)', 'Salumi & olive spiedini (GF)'],
    chooseLabel: 'Chef’s selection',
    sizes: ['90 pieces — serves about 15–20 as appetizers', '120 pieces — serves about 20–28 as appetizers'],
    note: 'At least 30% of the mix is gluten-free or vegan unless you ask otherwise.'
  },
  {
    id: 'tagliere', name: 'Tagliere Friulano', kicker: 'Charcuterie & formaggi', tags: ['NF'],
    d: 'Montasio and Italian cheeses, prosciutto, salumi, house pickles, olives and grissini.',
    sizes: ['Medium board — serves 8–10', 'Large board — serves 15–18'],
    note: 'Gluten-free crackers available.'
  },
  {
    id: 'lasagna', name: 'Lasagna Trays', kicker: 'Handmade & baked',
    d: 'Fresh pasta sheets layered with slow-cooked sauces and baked until golden — the heart of every Italian gathering.',
    choose: ['Lasagna Bolognese — beef ragù, béchamel and Parmigiano', 'Lasagna ai Funghi (V) — sautéed mushrooms, béchamel and Parmigiano', 'Zucchine & Scamorza (V)', 'Prosciutto & Funghi'],
    sizes: [PAN.small, PAN.family + ' — serves 4–6', PAN.half + ' — serves 8–10', PAN.full + ' — serves 16–20'],
    note: 'Gluten-free lasagna available.'
  },
  {
    id: 'cannelloni', name: 'Cannelloni Ricotta & Spinaci', kicker: 'Baked pasta', tags: ['V', 'NF'],
    d: 'Rolled fresh pasta filled with ricotta, spinach and Parmigiano, under a light tomato sauce and béchamel.',
    sizes: [PAN.family, PAN.half, PAN.full]
  },
  {
    id: 'filled-pasta', name: 'Ravioli, Tortelloni & Baldazoni', kicker: 'Filled pasta, handmade daily',
    d: 'Classic or seasonal fillings, with the sauce included.',
    choose: ['Ricotta & Spinaci', 'Three cheese', 'Seasonal fillings', 'Baldazoni with mortadella (pork)'],
    sauces: ['Butter & sage (GF)', 'Pomodoro (VG, GF)'],
    sizes: ['Serves 2', 'Serves 4', 'Serves 8–10']
  },
  {
    id: 'gnocchi', name: 'Gnocchi al Pomodoro', kicker: 'Soft potato gnocchi',
    d: 'Potato gnocchi in our slow-simmered tomato sauce, finished with Parmigiano or fresh basil.',
    choose: ['Classic potato', 'Zucchine & rice-flour gnocchi (GF, VG)', 'Pumpkin & rice-flour gnocchi (GF, VG)'],
    sizes: ['Serves 2', 'Serves 4', 'Serves 8–10'],
    note: 'Ask for the Parmigiano on the side for a fully vegan tray.'
  },
  {
    id: 'greens', name: 'Salads & Grilled Vegetables', kicker: 'Fresh sides, made daily',
    d: 'Local produce and extra virgin olive oil — colour and balance for every table.',
    choose: ['Roasted & grilled vegetables with roasted garlic dressing and bread', 'Salad of rucola, datterini tomatoes, cucumber and baby turnip'],
    sizes: [PAN.half + ' — serves 6–10', PAN.full + ' — serves 15–20']
  },
  {
    id: 'warm-mains', name: 'Goulash & Polenta', kicker: 'Proteins & warm mains',
    d: 'Hearty dishes from the countryside of Friuli: Goulash Triestino (beef stew), creamy Polenta al Bosco, and grilled boneless chicken or chicken skewers. Naturally gluten-free.',
    sizes: [PAN.family + ' — serves 4', PAN.half + ' — serves 6–10', PAN.full + ' — serves 12–20']
  },
  {
    id: 'tiramisu', name: 'Tiramisù', kicker: 'Dessert',
    d: 'Espresso-soaked savoiardi, mascarpone cream and a dusting of cocoa, the family way.',
    sizes: ['Tray of 12 cups']
  },
  {
    id: 'drinks', name: 'Drinks & the Coffee Ritual', kicker: 'To finish',
    d: 'San Pellegrino Aranciata and Limonata, sparkling water, and La Condivisione — the Italian coffee ritual shared around the table at the end of the meal.',
    sizes: ['La Condivisione — 4 cups per pot']
  }
];

module.exports = { offering, DIET_KEYS };
