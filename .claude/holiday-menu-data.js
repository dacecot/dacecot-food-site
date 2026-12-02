/* ============================================================
   da Cecot — Christmas and New Year's take-home menus (Pasta & Market).
   Transcribed from Erika's menu pages (images/market/market-christmas-menu-
   page-1-of-2.webp, -page-2-of-2.webp, market-new-year-s-menu-page-1-of-1.webp).
   Haruun, 2026-12-01: drawn on the page as text in her design, titles in
   normal case, and without "Proposed prices in CAD".

   build.js renders these into .claude/market-content.html ({{HOLIDAY_MENUS}});
   test/build-output.test.js checks every name and price on the page against
   this file. A price is a number; `per` prints as "/ per", `serves` as
   "· serves …".
   ============================================================ */

const FOCACCIA = { name: 'Focaccia della Casa', price: 12, desc: 'House-made focaccia. Choose rosemary and salt or Datterini cherry tomatoes and onions.' };
const MILLEFIORI = { name: 'Millefiori con Brie e Confettura di Ciliegie', price: 9, per: '2 pieces', desc: 'Puff pastry with cherry jam and Brie cheese.' };
const LASAGNA = { name: 'Lasagna Verde alla Bolognese', price: 29, per: 'tray', serves: 'up to 2', desc: 'Green pasta sheets layered with Bolognese ragù and béchamel. Ready to bake at home.' };
const TORTELLINI = { name: 'Tortellini Tradizionali in Brodo di Carne Mista', price: 19, per: 'person', desc: '150 g fresh meat-filled tortellini (contains pork) with 12 oz of beef and chicken broth. Boil at home and serve in hot broth.' };
const PORCHETTA = { name: 'Porchetta alla ’Nduja', price: 42, serves: 'up to 2', desc: 'Porchetta with spicy ’nduja, orange-glazed Brussels sprouts, and leek and potato gratin.' };
const DOLCE = {
  name: 'Dolce', items: [
    { name: 'Tiramisù al Limoncello', price: 18, per: 'serving' },
    { name: 'Traditional Tiramisù', price: 12, per: 'serving' }
  ]
};

const christmas = {
  id: 'christmas',
  title: 'Christmas',
  footer: ['Order by Dec 18', 'Pickup Dec 24, 10 am–3 pm'],
  pages: [
    {
      script: 'Antipasti & primo',
      sections: [
        { name: 'Antipasti', items: [
          FOCACCIA,
          { name: 'Tagliere Friulano', price: 28, per: 'board', serves: '2', desc: 'Prosciutto di Parma, mortadella, soppressata and jam.' },
          MILLEFIORI
        ] },
        { name: 'Primo', items: [
          LASAGNA,
          { name: 'Cannelloni Ricotta e Spinaci', price: 22, per: 'person', desc: 'Three cannelloni per person with tomato sauce and cheese. Ready to bake at home.' },
          TORTELLINI
        ] }
      ]
    },
    {
      script: 'Secondo & dolce',
      groupNote: true,
      sections: [
        { name: 'Secondo', items: [
          { name: 'Stinco d’Agnello Brasato', price: 48, serves: 'up to 2', desc: 'Braised lamb shank with potato and cauliflower purée, and glazed carrots.' },
          PORCHETTA
        ] },
        DOLCE
      ]
    }
  ]
};

const newYear = {
  id: 'new-year',
  title: 'New Year’s',
  footer: ['Pickup Dec 30, 10 am–3 pm'],
  pages: [
    {
      script: 'Antipasti, primi, secondi e dolci',
      groupNote: true,
      sections: [
        { name: 'Antipasti', items: [
          { name: 'Zuppa di Lenticchie', price: 12, per: '16 oz' },
          FOCACCIA,
          MILLEFIORI
        ] },
        { name: 'Primo', items: [
          LASAGNA,
          TORTELLINI,
          { name: 'Spaghetti allo Scoglio', price: 29, serves: 'up to 2', desc: '200 g fresh spaghetti with clam and mixed seafood sauce. Boil at home and toss with the sauce.' }
        ] },
        { name: 'Secondo', items: [
          { name: 'Calamaro Ripieno alla Mediterranea', price: 39, serves: 'up to 2', desc: 'Mediterranean-style stuffed squid.' },
          PORCHETTA
        ] },
        DOLCE
      ]
    }
  ]
};

// "$28 / board · serves 2", the way her pages print it.
function priceLabel(it) {
  return '$' + it.price + (it.per ? ' / ' + it.per : '') + (it.serves ? ' · serves ' + it.serves : '');
}

module.exports = { menus: [christmas, newYear], christmas, newYear, priceLabel };
