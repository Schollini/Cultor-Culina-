// Zutatenzeilen ohne KI lesen: so, wie sie in Beschreibungen, auf Rezeptseiten und in Kommentaren wirklich stehen
import test from 'node:test';
import assert from 'node:assert/strict';
import { UNIT, byLetter, measuresIn, parseIngredient, rx, splitAmounts, tidy, unitLabel, unitName, unitOf, unitText } from '../../js/mengen.js';

// Zeile → Menge, Obergrenze, Einheit, Name, Zusatz
const lies = (zeile) => { const i = parseIngredient(zeile); return [i.amount, i.amountMax, i.unit, i.name, i.note]; };
const pruefe = (faelle) => { for (const [zeile, ...soll] of faelle) assert.deepEqual(lies(zeile), soll, zeile); };

test('Einfache Zeilen, auch ohne Leerzeichen und mit Aufzählungszeichen', () => pruefe([
  ['500 g Mehl', 500, 0, 'g', 'Mehl', ''],
  ['300g Nudeln', 300, 0, 'g', 'Nudeln', ''],
  ['- 2 EL Olivenöl', 2, 0, 'EL', 'Olivenöl', ''],
  ['• 1,5 TL Salz', 1.5, 0, 'TL', 'Salz', ''],
  ['✅ 3 Eier', 3, 0, '', 'Eier', ''],
  ['2 ELTomatenmark', 2, 0, 'EL', 'Tomatenmark', ''],
  ['Olivenöl', 0, 0, '', 'Olivenöl', ''],
]));

test('Bereiche bleiben Bereiche', () => pruefe([
  ['2-3 Kellen Nudelwasser', 2, 3, 'Kellen', 'Nudelwasser', ''],
  ['3 bis 4 Knoblauchzehen', 3, 4, '', 'Knoblauchzehen', ''],
  ['1–2 Päckchen Vanillezucker', 1, 2, 'Päckchen', 'Vanillezucker', ''],
  ['½ to 1 teaspoon chili powder', 0.5, 1, 'tsp', 'chili powder', ''],
]));

test('Brüche und Tausenderpunkte', () => pruefe([
  ['1½ TL Zimt', 1.5, 0, 'TL', 'Zimt', ''],
  ['3/4 TL Zimt', 0.75, 0, 'TL', 'Zimt', ''],
  ['1 1/2 cups milk', 1.5, 0, 'cups', 'milk', ''],
  ['1.500 g Kartoffeln', 1500, 0, 'g', 'Kartoffeln', ''],
  ['1,250 kg Mehl', 1.25, 0, 'kg', 'Mehl', ''],
]));

test('Menge hinter dem Namen, Wörter als Menge, andere Sprachen', () => pruefe([
  ['Mehl 500 g', 500, 0, 'g', 'Mehl', ''],
  ['Творог 5% — 250 г', 250, 0, 'г', 'Творог 5%', ''],
  ['Соль — ½ ч. л.', 0.5, 0, 'ч. л.', 'Соль', ''],
  ['Prise Salz', 1, 0, 'Prise', 'Salz', ''],
  ['Соль — щепотка', 1, 0, 'щепотка', 'Соль', ''],
  ['Parsley – small bunch', 1, 0, 'bunch', 'Parsley', ''],
]));

test('Zusätze gehen in den Hinweis, Aufzählungen von Zutaten bleiben zusammen', () => pruefe([
  ['2 Zwiebeln, fein gehackt', 2, 0, '', 'Zwiebeln', 'fein gehackt'],
  ['1 TL, gestr. Zimt', 1, 0, 'TL', 'Zimt', 'gestr.'],
  ['Salz, Pfeffer, Paprika', 0, 0, '', 'Salz, Pfeffer, Paprika', ''],
  ['1 Handvoll gehackte, glatte Petersilie', 1, 0, 'Handvoll', 'gehackte, glatte Petersilie', ''],
  ['etwas Butter', 0, 0, '', 'Butter', 'etwas'],
]));

test('„ca.“ wird gemerkt, amerikanische Maße nehmen die Grammangabe daneben', () => {
  const i = parseIngredient('ca. 200g Zucker');
  assert.deepEqual([i.amount, i.unit, i.name, i.about], [200, 'g', 'Zucker', true]);
  pruefe([['1½ lbs. (700 g) chicken', 700, 0, 'g', 'chicken', ''], ['½ cup (120 ml) yogurt', 120, 0, 'ml', 'yogurt', '']]);
});

test('Zeiten, Temperaturen und Kapitelmarken sind keine Mengen', () => {
  for (const zeile of ['20 Minuten backen', '180 °C vorheizen', '4 Portionen', '01:59 - Add Stock', '2 Std. ruhen lassen', '10 % Rabatt', '350 kcal']) assert.equal(parseIngredient(zeile).amount, 0, zeile);
});

test('Einheiten erkennen und in der Sprache der App anzeigen', () => {
  assert.deepEqual(unitOf('Esslöffel'), { id: 'tbsp', unit: 'EL' });
  assert.deepEqual(unitOf('Häferl'), { id: '', unit: 'Häferl' });
  assert.equal(unitLabel('tsp', 'ru'), 'ч. л.');
  assert.equal(unitLabel('clove', 'de'), '');
});

test('Einheiten aus türkischen, italienischen, französischen, spanischen und russischen Rezepten', () => pruefe([
  ['2 cucchiai di zucchero', 2, 0, 'EL', 'zucchero', ''],
  ['1 yemek kaşığı salça', 1, 0, 'EL', 'salça', ''],
  ['2 cuillères à soupe de sucre', 2, 0, 'EL', 'sucre', ''],
  ['1/4 de cebolla', 0.25, 0, '', 'cebolla', ''],
  ['Чеснок — 2 зуб.', 2, 0, 'зуб.', 'Чеснок', ''],
  ['500 g De Cecco Spaghetti', 500, 0, 'g', 'De Cecco Spaghetti', ''],
]));

test('Preise, Daten und Jahreszahlen sind keine Mengen', () => {
  for (const zeile of ['5,80 € pro Heft', '24. Dezember 2026', '9. Jan. 2024', '12 декабря 2016 года', '12 dicembre 2020', '2012 Kevin MacLeod']) assert.equal(parseIngredient(zeile).amount, 0, zeile);
  assert.equal(parseIngredient('2000 ml Wasser').amount, 2000);
});

test('„nach Geschmack“ ist ein Zusatz', () => pruefe([
  ['Salz nach Geschmack', 0, 0, '', 'Salz', 'nach Geschmack'],
  ['Salt to taste', 0, 0, '', 'Salt', 'to taste'],
  ['Соль — по вкусу', 0, 0, '', 'Соль', 'по вкусу'],
]));

test('Alle Mengen einer Zeile, auch in Klammern und zusammengerechnet', () => {
  const alle = (zeile) => measuresIn(zeile).map((x) => `${x.amount} ${x.id}`);
  assert.deepEqual(alle('¾ cup (180 ml) water'), ['0.75 cup', '180 ml']);
  assert.ok(alle('2 (6 ounce) cans tomato paste').includes('12 oz'));
  assert.ok(alle('3 x 125 g Mozzarella').includes('375 g'));
  assert.deepEqual(lies('2 Dosen à 400 g Tomaten'), [2, 0, 'Dosen', 'Tomaten', 'à 400 g']);
  assert.ok(alle('2 Dosen à 400 g Tomaten').includes('800 g'));
});

test('Mehrere Zutaten ohne Trennung in einer Zeile', () => {
  assert.deepEqual(splitAmounts('300g Nudeln 1 Zwiebel 2-3 EL Öl'), ['', '300g Nudeln', '1 Zwiebel', '2-3 EL Öl']);
  assert.equal(splitAmounts('Mehl Type 550 für 9 Brötchen').length, 1);
});

test('Einheiten übersetzen', () => {
  assert.deepEqual([unitName('clove', 'de'), unitName('clove', 'ru'), unitName('g', 'ru'), unitName('nix', 'de')], ['Zehe', 'зубчик', 'г', '']);
});

test('Russische Löffel, Gläser und Zehen in allen Schreibweisen', () => pruefe([
  ['2 ст. ложки сахара', 2, 0, 'ст. л.', 'сахара', ''],
  ['1 чайная ложка соли', 1, 0, 'ч. л.', 'соли', ''],
  ['Соль - 3 стол.л.', 3, 0, 'ст. л.', 'Соль', ''],
  ['Соль - 0,5-1 ст. ложка (по вкусу)', 0.5, 1, 'ст. л.', 'Соль', 'по вкусу'],
  ['Мука - 2 стак.', 2, 0, 'стак.', 'Мука', ''],
  ['Чеснок - 4 зубч.', 4, 0, 'зубч.', 'Чеснок', ''],
  ['1 головка чеснока', 1, 0, 'головка', 'чеснока', ''],
  ['2 ст.л. с горкой какао', 2, 0, 'ст. л.', 'какао', 'с горкой'],
  ['Перец - на кончике ножа', 0, 0, '', 'Перец', 'на кончике ножа'],
  ['Соль, перец по вкусу', 0, 0, '', 'Соль, перец', 'по вкусу'],
]));

test('„1 und ½ TL“ ist eine Zahl', () => pruefe([
  ['1 und 1/2 TL Salz', 1.5, 0, 'TL', 'Salz', ''],
  ['1 and ½ cups milk', 1.5, 0, 'cups', 'milk', ''],
]));

test('„Salz eine Prise“ und „Соль щепотка“ ohne Trennzeichen', () => pruefe([
  ['Соль щепотка', 1, 0, 'щепотка', 'Соль', ''],
  ['Salz eine Prise', 1, 0, 'Prise', 'Salz', ''],
  ['Eine gute Prise Salz', 1, 0, 'Prise', 'Salz', 'reichlich'],
]));

test('Ein Eigenschaftswort vor der Einheit wird zum Zusatz', () => pruefe([
  ['1 kleine Dose Mais', 1, 0, 'Dose', 'Mais', 'klein'],
  ['2 gehäufte EL Mehl', 2, 0, 'EL', 'Mehl', 'gehäuft'],
  ['1 EL (gehäuft) Mehl', 1, 0, 'EL', 'Mehl', 'gehäuft'],
  ['1 großer Bund Petersilie', 1, 0, 'Bund', 'Petersilie', 'groß'],
  ['3 dicke Scheiben Brot', 3, 0, 'Scheiben', 'Brot', 'dick'],
  ['1 large handful spinach', 1, 0, 'handful', 'spinach', 'large'],
  ['1 большая щепотка соли', 1, 0, 'щепотка', 'соли', 'большая'],
  ['1 große Tasse Mehl', 1, 0, 'große Tasse', 'Mehl', ''], // eigene Einheit
  ['2 große Zwiebeln', 2, 0, '', 'große Zwiebeln', ''], // keine Einheit
]));

test('Menge hinter dem Namen mit Größe: „Eier - 3 große“', () => pruefe([
  ['Eier - 3 große', 3, 0, '', 'Eier', 'groß'],
  ['Eggs: 2 large', 2, 0, '', 'Eggs', 'large'],
  ['Лук - 1 средняя', 1, 0, '', 'Лук', 'средняя'],
  ['Portionen: 4 große', 0, 0, '', 'Portionen: 4 große', ''],
]));

test('„Saft 1/2 Zitrone“: Die Menge gehört zur Frucht', () => pruefe([
  ['Saft 1/2 Zitrone', 0.5, 0, '', 'Zitrone', 'Saft'],
  ['• Juice of 1/2 Lime', 0.5, 0, '', 'Lime', 'juice'],
  ['Saft und Abrieb von 1 Bio-Zitrone', 1, 0, '', 'Bio-Zitrone', 'Saft und Abrieb'],
  ['сок 1/2 лимона', 0.5, 0, '', 'лимона', 'сок'],
  ['Saft 100 ml', 100, 0, 'ml', 'Saft', ''],
]));

test('Wörter vor der Menge: „je 1 TL“, „max. 3 EL“, „knapp 200 ml“', () => {
  pruefe([
    ['je 1 TL Salz und Pfeffer', 1, 0, 'TL', 'Salz und Pfeffer', 'je'],
    ['max. 3 EL Milch', 3, 0, 'EL', 'Milch', 'max.'],
    ['evtl. 1-2 EL Wasser', 1, 2, 'EL', 'Wasser', 'evtl.'],
    ['Optional: 1 TL Chili', 1, 0, 'TL', 'Chili', 'optional'],
    ['knapp 200 ml Milch', 200, 0, 'ml', 'Milch', ''],
    ['bis zu 3 Tage haltbar', 0, 0, '', 'bis zu 3 Tage haltbar', ''],
  ]);
  assert.equal(parseIngredient('knapp 200 ml Milch').about, true);
});

test('„1-1/2 cups“ sind anderthalb, kein Bereich', () => {
  pruefe([
    ['1-1/2 cups milk', 1.5, 0, 'cups', 'milk', ''],
    ['2 – 1/4 tsp salt', 2.25, 0, 'tsp', 'salt', ''],
    ['1/2-1 TL Chili', 0.5, 1, 'TL', 'Chili', ''],
    ['1/3rd cup oil', 1 / 3, 0, 'cup', 'oil', ''],
  ]);
  assert.equal(tidy('10-12 Stück'), '10-12 Stück');
});

test('Klammern hinter dem Namen oder hinter der Einheit sind ein Zusatz', () => pruefe([
  ['3 Eier (Größe M)', 3, 0, '', 'Eier', 'Größe M'],
  ['500 g Mehl (Type 405), gesiebt', 500, 0, 'g', 'Mehl', 'Type 405, gesiebt'],
  ['1/2 Würfel Hefe (oder 8 g Trockenhefe)', 0.5, 0, 'Würfel', 'Hefe', 'oder 8 g Trockenhefe'],
  ['600 g Hähnchen (ohne Haut (und Knochen)), gewürfelt', 600, 0, 'g', 'Hähnchen', 'ohne Haut (und Knochen), gewürfelt'],
  ['4 – 5 штук (крупные) помидоры', 4, 5, 'штук', 'помидоры', 'крупные'],
  ['1 Pck. (8 g) Backpulver', 1, 0, 'Pck.', 'Backpulver', '8 g'],
  ['Zwiebel(n)', 0, 0, '', 'Zwiebel(n)', ''],
]));

test('Packungen mit Größe: „2 x 250 g Tofu“, „1 (400 g) Dose“', () => pruefe([
  ['2 x 250 g Räuchertofu', 2, 0, '', 'Räuchertofu', '250 g'],
  ['1 x 400 g Dose Tomaten', 1, 0, 'Dose', 'Tomaten', '400 g'],
  ['1 Dose (400 g) Kichererbsen', 1, 0, 'Dose', 'Kichererbsen', '400 g'],
  ['13 oz coconut milk (400 ml)', 400, 0, 'ml', 'coconut milk', ''],
]));

test('Ungenaue Mengen: „6+ Zehen“, „270 +/- g“', () => {
  for (const [zeile, menge, einheit, name] of [['6+ Zehen Knoblauch', 6, 'Zehen', 'Knoblauch'], ['270 +/- g Wasser', 270, 'g', 'Wasser'], ['+/- 9 g Salz', 9, 'g', 'Salz']]) {
    const i = parseIngredient(zeile);
    assert.deepEqual([i.amount, i.unit, i.name, i.about], [menge, einheit, name, true], zeile);
  }
});

test('Zwei Angaben, eine Zutat: „1 kg 200 g“, „200 ml + 2 EL“, „… oder 7 g Trockenhefe“', () => pruefe([
  ['1 kg 200 g Mehl', 1200, 0, 'g', 'Mehl', ''],
  ['2 кг, 500 г картофеля', 2500, 0, 'г', 'картофеля', ''],
  ['200 ml + 2 EL Milch', 200, 0, 'ml', 'Milch', '+ 2 EL'],
  ['300 g Mehl + 2 EL für die Arbeitsfläche', 300, 0, 'g', 'Mehl', '+ 2 EL für die Arbeitsfläche'],
  ['1 Würfel Hefe oder 7 g Trockenhefe', 1, 0, 'Würfel', 'Hefe', 'oder 7 g Trockenhefe'],
]));

test('Packung oder Stück ohne Zahl: „Dose Mais“, „Eier 3“, „половинка“', () => pruefe([
  ['Dose Mais', 1, 0, 'Dose', 'Mais', ''],
  ['Банка кукурузы', 1, 0, 'банка', 'кукурузы', ''],
  ['Кукуруза - баночка', 1, 0, 'баночка', 'Кукуруза', ''],
  ['Лук — половинка', 0.5, 0, '', 'Лук', ''],
  ['Zwiebel - eine halbe', 0.5, 0, '', 'Zwiebel', ''],
  ['Eier 3', 3, 0, '', 'Eier', ''],
  ['Tag 3', 0, 0, '', 'Tag 3', ''],
]));

test('Menge hinter dem Namen: Prozente, Zustand und Größe gehören nicht zur Menge', () => pruefe([
  ['Milch 3,5 % - 200 ml', 200, 0, 'ml', 'Milch 3,5 %', ''],
  ['рис 4 ст. л. отварить', 4, 0, 'ст. л.', 'рис', 'отварить'],
  ['Яйцо 1 шт. С1', 1, 0, 'шт.', 'Яйцо', 'С1'],
  ['вырезка 500 грамм Свинина', 500, 0, 'г', 'Свинина', 'вырезка'],
  ['Mehl 500 g oder etwas mehr', 500, 0, 'g', 'Mehl', 'oder etwas mehr'],
]));

test('Nur Eigenschaften vor dem ersten Komma: Die Zutat kommt erst danach', () => pruefe([
  ['2 lb boneless, skinless chicken thighs, cut into chunks', 2, 0, 'lb', 'boneless, skinless chicken thighs', 'cut into chunks'],
  ['1 tbsp peeled, grated ginger', 1, 0, 'tbsp', 'peeled, grated ginger', ''],
]));

test('Verwechslungsgefahr: Sternanis, Nelken, Minze und gehackter Knoblauch', () => pruefe([
  ['2 star anise', 2, 0, '', 'star anise', ''],
  ['3 Nelken', 3, 0, '', 'Nelken', ''],
  ['Knoblauch - 3 Nelken', 3, 0, 'Zehen', 'Knoblauch', ''], // schlecht übersetzt aus „3 cloves“
  ['3 minced garlic cloves', 3, 0, '', 'minced garlic cloves', ''],
  ['10 mint leaves', 10, 0, '', 'mint leaves', ''],
  ['10 min kochen', 0, 0, '', '10 min kochen', ''],
]));

test('Schreibweisen: „1/4 c“, „gms“, „nos.“, „càs“, „3 ст.“, „с.л“, „2. 5 стакана“', () => pruefe([
  ['1/4 c sugar', 0.25, 0, 'cup', 'sugar', ''],
  ['100 gms butter', 100, 0, 'g', 'butter', ''],
  ['2 nos. onions', 2, 0, 'pcs', 'onions', ''],
  ['1 càs de sucre', 1, 0, 'EL', 'sucre', ''],
  ['3 ст. муки', 3, 0, 'стак.', 'муки', ''],
  ['3 с.л. сахара', 3, 0, 'ст. л.', 'сахара', ''],
  ['2. 5 стакана муки', 2.5, 0, 'стакана', 'муки', ''],
  ['1. Quark - 250 g', 250, 0, 'g', 'Quark', ''],
]));

test('Backform, Temperatur und Portionen sind keine Mengen', () => {
  assert.deepEqual(splitAmounts('Blech 30 x 40 cm 500 g Mehl 2 Eier'), ['Blech 30 x 40 cm', '500 g Mehl', '2 Eier']);
  for (const zeile of ['400F', 'bake at 400F', '7 порций', '1 порция = 402,5 гр.', '10 – 15 Minuten', '2 ème étape']) assert.equal(parseIngredient(zeile).amount, 0, zeile);
});

test('Zweck und Geschmack vor der Zutat', () => pruefe([
  ['Zum Bestreichen 1 Eigelb', 1, 0, '', 'Eigelb', 'zum Bestreichen'],
  ['Öl - zum Braten', 0, 0, '', 'Öl', 'zum Braten'],
  ['nach Geschmack Salz', 0, 0, '', 'Salz', 'nach Geschmack'],
  ['по вкусу Перец', 0, 0, '', 'Перец', 'по вкусу'],
]));

test('Abkürzungen und Zahlwörter: „2 kl. Zwiebeln“, „1 Dutzend Eier“, „полстакана“', () => pruefe([
  ['2 kl. Zwiebeln', 2, 0, '', 'kleine Zwiebeln', ''],
  ['1 gr. Zwiebel', 1, 0, '', 'große Zwiebel', ''], // kein Gramm
  ['200 gr. Zwiebeln', 200, 0, 'g', 'Zwiebeln', ''],
  ['2 lg eggs', 2, 0, '', 'large eggs', ''],
  ['1 Dutzend Eier', 12, 0, '', 'Eier', ''],
  ['Zwei Zwiebeln', 2, 0, '', 'Zwiebeln', ''],
  ['Ein Klassiker aus Omas Küche', 0, 0, '', 'Ein Klassiker aus Omas Küche', ''],
  ['eine halbe Zwiebel', 0.5, 0, '', 'Zwiebel', ''],
  ['half an onion', 0.5, 0, '', 'onion', ''],
  ['полстакана сахара', 0.5, 0, 'стакана', 'сахара', ''],
  ['полтора стакана муки', 1.5, 0, 'стакана', 'муки', ''],
  ['2 ч/л соли', 2, 0, 'ч. л.', 'соли', ''],
  ['2 ложки сахара', 2, 0, 'ложки', 'сахара', ''],
  ['1 cup plus 2 tbsp flour', 1, 0, 'cup', 'flour', '+ 2 tbsp'],
]));

test('Menge in Klammern hinter dem Namen, aber keine Zahlen aus Menüs und Kommentaren', () => pruefe([
  ['Eier (2)', 2, 0, '', 'Eier', ''],
  ['Red Onion (½)', 0.5, 0, '', 'Red Onion', ''],
  ['творог (250 г)', 250, 0, 'г', 'творог', ''],
  ['Kommentare (12)', 0, 0, '', 'Kommentare', '12'],
]));

test('GROSSBUCHSTABEN: Die Einheit bekommt die übliche Schreibweise', () => pruefe([
  ['1 PACKUNG Puddingpulver', 1, 0, 'Packung', 'Puddingpulver', ''],
  ['2 PCK. Vanillezucker', 2, 0, 'Pck.', 'Vanillezucker', ''],
  ['3 CUPS flour', 3, 0, 'cups', 'flour', ''],
  ['2LBS chicken', 2, 0, 'lbs', 'chicken', ''],
  ['1 ПУЧОК укропа', 1, 0, 'пучок', 'укропа', ''],
]));

test('Hinweise hinter dem Namen: „- fein gehackt“, „ich hab hier …“, Preise', () => pruefe([
  ['2 Zwiebeln - fein gehackt', 2, 0, '', 'Zwiebeln', 'fein gehackt'],
  ['100 g Butter - fast flüssig', 100, 0, 'g', 'Butter', 'fast flüssig'],
  ['1 onion - finely diced', 1, 0, '', 'onion', 'finely diced'],
  ['2 cups self - raising flour', 2, 0, 'cups', 'self - raising flour', ''],
  ['1 Pck. Vanille - Puddingpulver', 1, 0, 'Pck.', 'Vanille - Puddingpulver', ''],
  ['4 EL Marmelade ich hab hier Heidelbeere genommen', 4, 0, 'EL', 'Marmelade', 'ich hab hier Heidelbeere genommen'],
  ['75 g Krokant gibt es bei den Backwaren', 75, 0, 'g', 'Krokant', 'gibt es bei den Backwaren'],
  ['Масло 100 г (300 р.)', 100, 0, 'г', 'Масло', ''],
  ['Сахар 200 г («Рынок», 1 кг = 90 р.)', 200, 0, 'г', 'Сахар', ''],
  ['2 handfuls fresh spinach. (I used frozen)', 2, 0, 'handfuls', 'fresh spinach', 'I used frozen'],
  ['1 Stück, groß Zucchini, groß', 1, 0, 'Stück', 'Zucchini', 'groß'],
  ['мука – 500 г = примерно 4 стакана', 500, 0, 'г', 'мука', 'примерно 4 стакана'],
  ['Salt (tt)', 0, 0, '', 'Salt', 'to taste'],
]));

test('Eine ganze Zeile in Klammern: „(optional 2 EL Rum)“', () => pruefe([
  ['(optional 2 EL Rum)', 2, 0, 'EL', 'Rum', 'optional'],
  ['(eventuell 150 g Frischkäse, geht mit oder ohne!)', 150, 0, 'g', 'Frischkäse', 'eventuell, geht mit oder ohne'],
  ['(siehe unten)', 0, 0, '', '(siehe unten)', ''],
]));

test('Mehltypen beginnen keine neue Zutat', () => {
  assert.deepEqual(splitAmounts('450g W 550 Mehl 10 g Salz'), ['', '450g W 550 Mehl', '10 g Salz']);
});

test('Dieselbe Zutat noch einmal anders gemessen: „400 g or 1 large block of tofu“', () => pruefe([
  ['400g or 1 large block of firm tofu, baked or fried', 400, 0, 'g', 'firm tofu', 'or 1 large block, baked or fried'],
  ['120 g oder 1 Tasse Erbsen', 120, 0, 'g', 'Erbsen', 'oder 1 Tasse'],
  ['400 g oder 2 Hähnchenbrustfilets', 400, 0, 'g', 'Hähnchenbrustfilets', 'oder 2'],
  ['200 g - 300 g Mehl', 200, 300, 'g', 'Mehl', ''],
  ['500 g bis 1 kg Kartoffeln', 500, 1000, 'g', 'Kartoffeln', ''],
  ['1 1/3 cup whipping cream (unsweetened) 300g', 300, 0, 'g', 'whipping cream', 'unsweetened'],
]));

test('Zusätze ohne Komma und mehrere Klammern: „salt or to taste“', () => pruefe([
  ['1.5 tsp salt or to taste', 1.5, 0, 'tsp', 'salt', 'or to taste'],
  ['2 EL Honig oder mehr', 2, 0, 'EL', 'Honig', 'oder mehr'],
  ['2 TL Gemüsebrühe (Instantpulver) (in 700 ml Wasser)', 2, 0, 'TL', 'Gemüsebrühe', 'Instantpulver, in 700 ml Wasser'],
  ['1 cup unsweetened coconut, oat, or soy milk', 1, 0, 'cup', 'unsweetened coconut, oat, or soy milk', ''],
  ['200 ml Hafer-, Soja- oder Mandelmilch', 200, 0, 'ml', 'Hafer-, Soja- oder Mandelmilch', ''],
  ['1 onion, red or yellow', 1, 0, '', 'onion', 'red or yellow'],
  ['Мука рисовая – в тесто и для формирования', 0, 0, '', 'Мука рисовая', 'в тесто и для формирования'],
]));

test('Seltene Einheiten und Smileys am Ende', () => pruefe([
  ['1 Pk Vanillepulver', 1, 0, 'Pk.', 'Vanillepulver', ''],
  ['0,5 Bd. Dill', 0.5, 0, 'Bund', 'Dill', ''],
  ['Куриное яйцо 3 Шт.', 3, 0, 'шт.', 'Куриное яйцо', ''],
  ['1 б.шампиньонов', 1, 0, 'банка', 'шампиньонов', ''],
  ['1 п ванильного сахара', 1, 0, 'пак.', 'ванильного сахара', ''],
  ['Черный перец – 10 горошин', 10, 0, 'горошин', 'Черный перец', ''],
  ['400 g Pasta nach Wahl:)', 400, 0, 'g', 'Pasta nach Wahl', ''],
  ['30 g Mehl ‼', 30, 0, 'g', 'Mehl', ''],
  ['Teig (für 1 Blech)', 0, 0, '', 'Teig', 'für 1 Blech'],
]));

test('Punktreihen, „Ein Päckchen …“, Kilo mit drei Stellen und Becher auf Russisch', () => pruefe([
  ['Мука пшеничная...............1 кг', 1, 0, 'кг', 'Мука пшеничная', ''],
  ['Мясо (говядина)...............1кг200 гр', 1200, 0, 'г', 'Мясо', 'говядина'],
  ['Вода ..........................420- 450 мл', 420, 450, 'мл', 'Вода', ''],
  ['Красный перец молотый.1 ст.л', 1, 0, 'ст. л.', 'Красный перец молотый', ''],
  ['Mehl Type 405 ... 500 g', 500, 0, 'g', 'Mehl Type 405', ''],
  ['Телятина ..................1,500 кг', 1.5, 0, 'кг', 'Телятина', ''],
  ['1.125 kg Kartoffeln', 1125, 0, 'g', 'Kartoffeln', ''],
  ['1.500 g Mehl', 1500, 0, 'g', 'Mehl', ''],
  ['Мука 3 кружки', 3, 0, 'кружки', 'Мука', ''],
  ['Ein Päckchen Vanillezucker', 1, 0, 'Päckchen', 'Vanillezucker', ''],
  ['eine kleine Dose Mais', 1, 0, 'Dose', 'Mais', 'klein'],
  ['einen Esslöffel Öl', 1, 0, 'EL', 'Öl', ''],
  ['Один стакан муки', 1, 0, 'стакан', 'муки', ''],
  ['Ein Klassiker aus Omas Küche', 0, 0, '', 'Ein Klassiker aus Omas Küche', ''],
  ['Ein Stück Heimat', 0, 0, '', 'Ein Stück Heimat', ''],
]));

// rx() und byLetter() machen die Muster nur schneller übersetzbar. Was sie finden, darf sich nicht ändern
test('Die schnelle Fassung eines Musters findet dasselbe wie die ausführliche', () => {
  const zeilen = ['500 g Mehl', 'Für den Teig: 2 Eier', 'Öl, Äpfel & Übriges', 'WEISSE Schokolade', 'Мука — 500 г, сіль', 'ЙОГУРТ, Ёлка, Їжа', 'Şeker, łyżka, crème fraîche', 'м’ята / мʼята', '½ TL Salz', '1️⃣ Teig kneten 🥚🥚 Eier', 'Ελιές 100 g', 'سكر 100', '砂糖 100 g', '• – … !', '', '   ', 'a', 'Ä', '2²³ x', '⅓ чашки'];
  const muster = [/\p{L}+/giu, /\p{L}+/gu, /[^\p{L}]+/giu, /\P{L}+/gu, /[\p{L}\d-]+/giu, /[^\p{L}\p{N}]+/gu, /(?:^|[^\p{L}])(\p{L}{3,})(?!\p{L})/giu, /^\P{L}*\p{Lu}\p{Ll}+/gu, /\p{Lu}/gu, /\p{Ll}{2,}/gu, /\p{N}+ ?\p{L}/gu, /[\p{Lu}\d(]\S*/gu, /\s*\p{Extended_Pictographic}+(?=\s*\p{L})/gu, /ß|ss|ё/giu];
  for (const re of muster) for (const z of zeilen) assert.deepEqual([...z.matchAll(rx(re))].map((m) => [m.index, ...m]), [...z.matchAll(re)].map((m) => [m.index, ...m]), `${re} in „${z}“`);
  assert.equal(rx('^(\\p{L}+) \\[x\\]$', 'iu').exec('Mehl [x]')[1], 'Mehl');
});
test('Nach Anfangsbuchstaben gruppierte Wörter: gleiche Treffer in gleicher Reihenfolge', () => {
  assert.equal(byLetter('g|gr|gramm|kg'), 'g(?:|r(?:|amm))|kg');
  const worte = 'g|gr|gms?|gramm|(?:gut|gern)e?|grob|st(?:oß|öße)?|stück|с(?:т(?:ол)?)?\\. ?л|ст|a?b|abc|[xy]z|x y|x y z';
  const alt = new RegExp(`^(?:${worte})`, 'iu');
  const neu = new RegExp(`^(?:${byLetter(worte)})`, 'iu');
  for (const w of ['g', 'gr', 'gm', 'gms', 'gramm', 'gute', 'gern', 'grob', 'st', 'stoß', 'Stöße', 'Stück', 'ст. л', 'стол.л', 'ст', 'с.л', 'ab', 'abc', 'b', 'xz', 'yz', 'x y', 'x y z', 'q', 'Gx']) assert.equal(w.match(neu)?.[0], w.match(alt)?.[0], w);
  for (const [e, id] of [['g', 'g'], ['Gramm', 'g'], ['EL', 'tbsp'], ['Esslöffel', 'tbsp'], ['ст. л', 'tbsp'], ['ч/л', 'tsp'], ['Prisen', 'pinch'], ['зубчика', 'clove'], ['Sprühstöße', 'other']]) {
    assert.equal(e.match(new RegExp(`^(?:${UNIT})$`, 'iu'))?.[0], e, e);
    assert.equal(unitOf(e).id, id, e);
  }
});

test('Einzahl und Mehrzahl, zwei Angaben und vage Mengen in einer Zeile', () => {
  const kurz = (text) => { const x = parseIngredient(text); return [x.amount, x.amountMax, x.unit, x.name, x.note]; };
  assert.deepEqual(kurz('1 Eigelb / Eigelbe'), [1, 0, '', 'Eigelb', '']);
  assert.deepEqual(kurz('1 Prise / Prisen Salz'), [1, 0, 'Prise', 'Salz', '']);
  assert.deepEqual(kurz('2 Dose / Dosen Tomaten'), [2, 0, 'Dosen', 'Tomaten', '']);
  assert.deepEqual(kurz('8 g frische Hefe (bei 3 Stunden Gehzeit) / 15 g bei 1 Stunde'), [8, 0, 'g', 'frische Hefe', 'bei 3 Stunden Gehzeit / 15 g bei 1 Stunde']);
  assert.deepEqual(kurz('100 g Zucker / 2 EL Honig'), [100, 0, 'g', 'Zucker', 'oder 2 EL Honig']);
  assert.deepEqual(kurz('500 g Mehl / 500 g flour'), [500, 0, 'g', 'Mehl', '']);
  assert.deepEqual(kurz('500 g Mehl / 4 Tassen'), [500, 0, 'g', 'Mehl', '4 Tassen']);
  assert.deepEqual(kurz('Лук 3 шт 400 гр'), [3, 0, 'шт.', 'Лук', '400 гр']);
  assert.deepEqual(kurz('Optional: ein paar Tropfen Vanillearoma'), [0, 0, '', 'Vanillearoma', 'optional, ein paar Tropfen']);
  assert.deepEqual(kurz('Paar Tropfen Zitronensaft'), [0, 0, '', 'Zitronensaft', 'ein paar Tropfen']);
  assert.deepEqual(kurz('Сливки 700-1000 гр. 20-25%'), [700, 1000, 'г', 'Сливки', '20-25%']);
});

test('Die Einheit richtet sich nach der Menge: „2 Zehen“, „½ Dose“, „5 зубчиков“', () => {
  const zeige = (unit, ...n) => n.map((x) => unitText(unit, x));
  assert.deepEqual(zeige('Zehe', 1, 2, 0), ['Zehe', 'Zehen', 'Zehe']);
  assert.deepEqual(zeige('Dosen', 0.5, 1, 1.5), ['Dose', 'Dose', 'Dosen']);
  assert.deepEqual(zeige('Glas', 1, 3), ['Glas', 'Gläser']);
  assert.deepEqual(zeige('cups', 0.5, 2), ['cup', 'cups']);
  assert.deepEqual(zeige('зубчик', 1, 2, 5, 11, 21, 0.5), ['зубчик', 'зубчика', 'зубчиков', 'зубчиков', 'зубчик', 'зубчика']);
  assert.deepEqual(['EL', 'g', 'Stück', 'Bund', ''].map((x) => unitText(x, 3)), ['EL', 'g', 'Stück', 'Bund', '']);
});
