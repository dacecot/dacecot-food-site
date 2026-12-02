/* The menus as text, transcribed from Erika's PDFs (email "da cecot menu",
   2026-12-01): Pasta Menu, Appetizers, Drinks, Coffee. The PDFs themselves
   are in /menus.

   ONE source for both the menu boards on menu.html and the schema.org Menu
   JSON-LD that search engines and AI assistants read, so a price can never
   differ between the two. When Erika sends a new menu, change it here and
   swap the PDF in /menus — test/build-output.test.js checks the two stay in
   step with the page.

   price is in dollars as a number; prices is for drinks sold by size.

   Display only (the page copies the PDF's look; the schema ignores these):
   title = the big word at the top of the sheet; narrow = a one-column sheet
   like the Drinks and Coffee PDFs; split = how many sections fill the left
   column of a two-column sheet; cols = a section whose items run in two
   columns; head + script = a section title set as WORD + script, as the
   Pasta PDF prints "SUNDAY da Cecot". */

const pasta = {
  id: 'pasta',
  name: 'Pasta Menu',
  title: 'Pasta',
  split: 1,
  pdf: 'menus/pasta-menu.pdf',
  sections: [
    { name: 'Choose your sauce', items: [
      { name: 'Plasé', d: 'Fresh tomato sauce, with basil and Sauvignon Blanc (dealcoholized).', price: 19 },
      { name: '+ Arrabbiata (spicy)', d: 'Add to Plasé.', price: 3 },
      { name: 'Salsa al Baffo', d: 'Our signature rosé sauce, slightly spicy.', price: 22 },
      { name: '+ Mortadella', d: 'Add to Salsa al Baffo.', price: 3.5 },
      { name: 'Ragù alla Bolognese', d: 'Alberta beef slow-cooked with onions, celery, carrots, red wine and tomato.', price: 22 },
      { name: 'Cacio e Pepe', d: 'Pecorino Romano and black pepper.', price: 21 },
      { name: 'Amatriciana', d: 'Plasé tomato sauce, guanciale (pork cheek), Pecorino Romano and red chili pepper.', price: 26 },
      { name: 'Carbonara', d: 'Guanciale (pork cheek), egg yolk, Pecorino Romano, black pepper.', price: 26 },
      { name: 'Gricia', d: 'Guanciale (pork cheek), Pecorino Romano and black pepper.', price: 26 }
    ] },
    { name: 'Ravioli della Casa', note: 'Seven large handmade ravioli. Ask your server for today’s filling.', items: [
      { name: 'Butter and Sage', price: 23 },
      { name: 'Plasé', price: 23 },
      { name: 'Salsa al Baffo', price: 26 },
      { name: 'Ragù alla Bolognese', price: 28 },
      { name: 'Stracciatella and Pesto', d: 'Plasé tomato sauce, with basil pesto and stracciatella cheese.', price: 26 }
    ] },
    { name: 'Sunday at da Cecot', head: 'Sunday', script: 'da Cecot', items: [
      { name: 'Yolk Raviolo', d: 'One large handmade raviolo filled with ricotta, cradling a soft egg yolk. Served with butter, sage, Grana Padano and crispy pancetta.', price: 24 },
      { name: 'Gnocchi', d: 'Our seasonal preparation. Ask your server for today’s dish.', price: 24 }
    ] },
    { name: 'Lunch', head: 'Lunch', script: 'da Cecot', note: 'From 11:30 AM to 3 PM.', items: [
      { name: 'Pasta + Side', price: 19 },
      { name: 'Pasta + Side + Protein', price: 24 }
    ] }
  ]
};

const appetizers = {
  id: 'appetizers',
  name: 'Appetizer Menu',
  title: 'Appetizers',
  pdf: 'menus/appetizers-menu.pdf',
  sections: [
    { name: 'Cicchetti Veneziani', cols: 2, items: [
      { name: 'Caprese', d: 'Fiordilatte, basil, tomato and balsamic glaze.', price: 5.75 },
      { name: 'Fico Friulano', d: 'Friulano cheese with fig jam.', price: 6 },
      { name: 'Genova', d: 'Salame Genova with roasted pepper and eggplant spread.', price: 6.5 },
      { name: 'Acciuga e Friulano', d: 'Anchovies and Friulano cheese cream.', price: 7 },
      { name: 'Brie & Cranberry', d: 'Brie with cranberry compote.', price: 8 },
      { name: 'Parma', d: 'Prosciutto di Parma over a light cheese spread.', price: 8 },
      { name: 'Baccalà Mantecato', d: 'Whipped salted cod, parsley and extra virgin olive oil.', price: 10 },
      { name: 'Tacchino Tonnato', d: 'Small platter of turkey with tuna-based cream and caper berry.', price: 12 }
    ] },
    { name: 'To share', items: [
      { name: 'Tagliere Friulano', d: 'Selection of cured meats and cheese cuts.', price: 27 },
      { name: 'Burrata Caprese', d: 'Burrata, cherry tomatoes, basil, extra virgin olive oil and grilled ciabatta.', price: 19 }
    ] }
  ]
};

const WINE_SIZES = ['5 oz', '9 oz', '500 mL', 'Bottle'];
const wine = (n, d, p) => ({ name: n, d, prices: p.map((v, i) => v == null ? null : { size: WINE_SIZES[i], price: v }).filter(Boolean) });

const drinks = {
  id: 'drinks',
  name: 'Drinks Menu',
  title: 'Drinks',
  narrow: true,
  pdf: 'menus/drinks-wine-menu.pdf',
  sections: [
    { name: 'Aperitif', note: '2 oz, served over ice, with chips.', items: [
      { name: 'Padova Spritz', d: 'Aperol, Prosecco, sparkling water and orange.', price: 15 },
      { name: 'Campari Spritz', d: 'Campari, Prosecco, sparkling water and orange.', price: 15 },
      { name: 'Limoncello Spritz', d: 'Luxardo Limoncello, Prosecco, sparkling water and lemon.', price: 15 },
      { name: 'Pirlo', d: 'Campari, white wine and orange peel.', price: 15 }
    ] },
    { name: 'White wine', items: [
      wine('Villa Marchesi Pinot Grigio', 'Friuli-Venezia Giulia. Dry and rounded, with lively acidity.', [10, 14, 26, 36]),
      wine('Attems Pinot Grigio Ramato', 'Friuli-Venezia Giulia. Copper-hued, fresh and lively.', [null, null, null, 52]),
      wine('Alberini Prosecco', 'Veneto. Fresh and delicate, with soft bubbles and refreshing acidity.', [10, null, null, 42])
    ] },
    { name: 'Red wine', items: [
      wine('Lamberti Donini Merlot del Piave', 'Veneto. Dry and medium-bodied.', [10, 14, 26, 40]),
      wine('Bortoluzzi Cabernet Sauvignon', 'Friuli-Venezia Giulia. Dry, smooth and velvety.', [null, null, null, 52]),
      wine('Angoris Schioppettino', 'Friuli-Venezia Giulia. Expressive and medium-bodied, with a distinctive peppery character.', [null, null, null, 70])
    ] },
    { name: 'Spirits & digestivi', note: '1 oz.', items: [
      { name: 'Luxardo Limoncello', price: 8 },
      { name: 'Luxardo Sambuca', price: 8 },
      { name: 'Luxardo Passione Nera Sambuca', price: 8 },
      { name: 'Nonino Amaro', price: 14 },
      { name: 'Marolo Grappa di Moscato', price: 16 },
      { name: 'Zenato Grappa di Amarone', price: 18 },
      { name: 'Aperol', price: 8 }
    ] }
  ]
};

const coffee = {
  id: 'coffee',
  name: 'Coffee Menu',
  title: 'Coffee',
  narrow: true,
  pdf: 'menus/coffee-menu.pdf',
  sections: [
    { name: 'Hot', items: [
      { name: 'Espresso', price: 3 },
      { name: 'Double Espresso', price: 3.9 },
      { name: 'Tea / Chamomile', price: 3.3 },
      { name: 'Macchiato Italiano', price: 3.5 },
      { name: 'Americano', price: 4 },
      { name: 'Cappuccino', price: 5.2 },
      { name: 'Latte', price: 5.2 },
      { name: 'Iced Latte', price: 5.95 },
      { name: 'London Fog', price: 5.95 },
      { name: 'Italian Hot Chocolate', price: 8 },
      { name: 'Affogato', price: 9 }
    ] },
    { name: 'Cold', note: 'Ask about flavour availability.', items: [
      { name: 'Pop', price: 3 },
      { name: 'San Pellegrino', price: 4 },
      { name: 'San Pellegrino Sparkling Water, small', price: 4 },
      { name: 'San Pellegrino Sparkling Water, large', price: 8 }
    ] },
    { name: 'Special edition', items: [
      { name: 'La Condivisione — Moka to Share', d: 'Traditional moka coffee served at the table. Approx. 3 small cups.', price: 10 }
    ] }
  ]
};

// Erika's "Food Menu.pdf" (email "Re: da cecot menu", 2026-12-01). Left column
// Secondi / Sides & Salads / Le Coppe, right column Pizza / Desserts / Gelato,
// as on the PDF. Two typos fixed: "Parmiggiano" and a stray comma after "mint".
const food = {
  id: 'food',
  name: 'Food Menu',
  title: 'Food',
  split: 3,
  pdf: 'menus/food-menu.pdf',
  sections: [
    { name: 'Secondi', items: [
      { name: 'Pollo Arrosto', d: 'Herb-roasted chicken, served with a side.', price: 24 },
      { name: 'Polpette al Sugo', d: 'Alberta beef meatballs in tomato sauce, served with a side.', price: 24 },
      { name: 'Salsiccia', d: 'Italian sausage, served with a side.', price: 26 }
    ] },
    { name: 'Sides & Salads', items: [
      { name: 'Insalata dell’Orto', d: 'Small seasonal salad with EVOO and balsamic vinegar.', price: 9 },
      { name: 'Verdure alla Griglia', d: 'Grilled seasonal vegetables.', price: 12 }
    ] },
    { name: 'Le Coppe', head: 'Le Coppe', script: 'da Cecot', items: [
      { name: 'Coppa Aurelia', d: 'Amaretto and vanilla gelato, amaretti and caramel.', price: 11.95 },
      { name: 'Coppa Moka', d: 'Coffee gelato with espresso shot.', price: 11.95 },
      { name: 'Coppa Sole', d: 'Mango and lemon sorbet, EVOO and mint.', price: 11.95 }
    ] },
    { name: 'Pizza', head: 'Pizza', script: '12"', items: [
      { name: 'Margherita', d: 'Tomato sauce, fiordilatte mozzarella and basil.', price: 18 },
      { name: 'Soppressata', d: 'Tomato sauce, fiordilatte mozzarella and soppressata.', price: 22 },
      { name: 'Parma', d: 'Tomato sauce, fiordilatte mozzarella, prosciutto di Parma, arugula.', price: 26 },
      { name: '4 Formaggi', d: 'Parmigiano cream, mozzarella and gorgonzola cheese.', price: 26 }
    ] },
    { name: 'Desserts', items: [
      { name: 'Panna Cotta', d: 'Vanilla, strawberries, coulis and mint.', price: 9 },
      { name: 'Tiramisù Cake', d: 'Ideal to share.', price: 12 }
    ] },
    { name: 'Gelato', note: 'Ask the server for the flavour availability.', items: [
      { name: '1 Scoop', price: 5.95 },
      { name: '2 Scoops', price: 8.95 },
      { name: '3 Scoops', price: 11 }
    ] }
  ]
};

// Board order on the page.
const boards = [pasta, food, appetizers, drinks, coffee];

module.exports = { boards, pasta, food, appetizers, drinks, coffee, WINE_SIZES };
