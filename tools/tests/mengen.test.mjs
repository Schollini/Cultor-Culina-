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
