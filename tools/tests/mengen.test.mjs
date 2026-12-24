// Zutatenzeilen ohne KI lesen: so, wie sie in Beschreibungen, auf Rezeptseiten und in Kommentaren wirklich stehen
import test from 'node:test';
import assert from 'node:assert/strict';
import { measuresIn, parseIngredient, splitAmounts, unitLabel, unitName, unitOf } from '../../js/mengen.js';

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
  assert.deepEqual(unitOf('Schöpfer'), { id: '', unit: 'Schöpfer' });
  assert.equal(unitLabel('tsp', 'ru'), 'ч. л.');
  assert.equal(unitLabel('clove', 'de'), '');
});

test('Einheiten aus türkischen, italienischen, französischen, spanischen und russischen Rezepten', () => pruefe([
  ['2 cucchiai di zucchero', 2, 0, 'EL', 'zucchero', ''],
  ['1 yemek kaşığı salça', 1, 0, 'EL', 'salça', ''],
  ['2 cuillères à soupe de sucre', 2, 0, 'EL', 'sucre', ''],
  ['1/4 de cebolla', 0.25, 0, '', 'cebolla', ''],
  ['Чеснок — 2 зуб.', 2, 0, 'зуб', 'Чеснок', ''],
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
