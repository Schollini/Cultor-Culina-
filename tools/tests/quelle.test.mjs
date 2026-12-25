// Vorlage in Zeilen teilen und prüfen, was die KI daraus gemacht hat: nichts verloren, nichts verändert, nichts erfunden
import test from 'node:test';
import assert from 'node:assert/strict';
import { calmName, introOf, checkRecipe, durationMinutes, isWhole, languageOf, leftAlone, mainFood, nameByFood, noStar, numberedText, nutritionIn, onlyBaking, pageSource, piecesIn, readSource, recipeFromSource, servingsIn, stepsBetween, tinIn, titleIn, warmUp } from '../../js/quelle.js';

const arten = (src) => src.lines.map((l) => `${l.kind}${l.group ? `[${l.group}]` : ''}: ${l.text}`);
const nr = (src, wort) => src.lines.find((l) => l.text.includes(wort)).n;
const PASTA = `Cremige Tomatennudeln 🍝
Rezept für 2 Personen:
300 g Nudeln
2-3 EL Tomatenmark
150 g Sahne
1 Zwiebel
Salz und Pfeffer
30 g Parmesan

Zubereitung:
1. Nudeln in Salzwasser kochen.
2. Zwiebel würfeln und 3-4 Min. anbraten.
3. Tomatenmark und Sahne dazugeben und 15-20 Minuten köcheln lassen.
4. Würzen und den Parmesan unterheben.
Tipp: Mit etwas Nudelwasser wird die Soße cremiger.
Folgt mir für mehr Rezepte!
#pasta #rezept`;
// Eine gute Antwort der KI auf PASTA, die einzelne Tests gezielt verschlechtern
const gut = (src) => ({
  ingredients: [['Nudeln', 300, 'g'], ['Tomatenmark', 2, 'EL', 3], ['Sahne', 150, 'g'], ['Zwiebel', 1, ''], ['Salz', 0, ''], ['Pfeffer', 0, ''], ['Parmesan', 30, 'g']]
    .map(([name, amount, unit, amountMax]) => ({ line: nr(src, name === 'Salz' ? 'Salz und' : name), name, amount, unit, amountMax })),
  steps: [['Nudeln in Salzwasser kochen.', 'Salzwasser'], ['Zwiebel würfeln und 3–4 Min. anbraten.', 'würfeln'], ['Tomatenmark und Sahne zugeben, 15–20 Minuten köcheln lassen.', 'köcheln'], ['Würzen, Parmesan unterheben.', 'unterheben']]
    .map(([text, wort]) => ({ text, lines: [nr(src, wort)], minutes: 0 })),
  tips: [{ line: nr(src, 'Tipp'), text: 'Etwas Nudelwasser macht die Soße cremiger.' }],
});
const zeige = (r) => r.ingredients.map((i) => [i.amountMax ? `${i.amount}–${i.amountMax}` : i.amount || '', i.unit, i.name].filter(Boolean).join(' '));

test('Jede Zeile bekommt ihre Rolle: Zutat, Schritt, Tipp, Werbung', () => {
  const src = readSource(PASTA);
  assert.deepEqual(src.lines.map((l) => l.kind), ['text', 'head', 'ingr', 'ingr', 'ingr', 'ingr', 'ingr', 'ingr', 'head', 'step', 'step', 'step', 'step', 'head', 'tip', 'noise', 'noise']);
  assert.ok(isWhole(src));
  assert.deepEqual(servingsIn(src), [2]);
  assert.match(numberedText(src), /^3\| 300 g Nudeln$/m);
});

test('Alles in einer Zeile: Überschriften, Aufzählungen und Sätze werden getrennt', () => {
  assert.deepEqual(arten(readSource('Zutaten: 200 g Käse, 4 Tortillas. Zubereitung: Tortillas braten.')), ['head: Zutaten:', 'ingr: 200 g Käse', 'ingr: 4 Tortillas', 'head: Zubereitung:', 'step: Tortillas braten.']);
  assert.deepEqual(arten(readSource('Für die Fladen 200 g Mehl. Ganzes Rezept: https://kochbuch.invalid/fladen')), ['text: Für die Fladen 200 g Mehl.', 'noise: Ganzes Rezept: https://kochbuch.invalid/fladen']);
});

test('Gruppen aus Zwischenüberschriften, erst nach den Schritten oder in einer anderen Sprache beginnt ein neues Rezept', () => {
  const src = readSource('ZUTATEN\nFür den Teig:\n300 g Mehl\n1 Ei\nFür den Belag:\n500 g Äpfel\n\nZutaten für die Soße:\n200 ml Milch\n\nZubereitung:\nAlles verrühren und backen.\n\nZutaten für das Eis:\n100 g Sahne');
  const zutaten = src.lines.filter((l) => l.kind === 'ingr');
  assert.deepEqual(zutaten.map((l) => l.group), ['Für den Teig', 'Für den Teig', 'Für den Belag', 'Für die Soße', 'Für das Eis']);
  assert.deepEqual(zutaten.map((l) => l.block), [1, 1, 1, 1, 2]);
  const zwei = readSource('Zutaten:\n300 g Mehl\n1 Ei\n\nIngredients:\n300 g flour\n1 egg');
  assert.deepEqual(zwei.lines.filter((l) => l.kind === 'ingr').map((l) => l.block), [1, 1, 2, 2]);
});

test('Eine gute Antwort bleibt, wie sie ist', () => {
  const src = readSource(PASTA);
  const r = checkRecipe(gut(src), src);
  assert.deepEqual(zeige(r), ['300 g Nudeln', '2–3 EL Tomatenmark', '150 g Sahne', '1 Zwiebel', 'Salz', 'Pfeffer', '30 g Parmesan']);
  assert.deepEqual(r.steps.map((s) => s.text), gut(src).steps.map((s) => s.text));
  assert.deepEqual(r.tips, ['Etwas Nudelwasser macht die Soße cremiger.']);
});

test('Gemittelte und abgeschnittene Bereiche kommen zurück, in Zutaten und Zeiten', () => {
  const src = readSource(PASTA);
  const x = gut(src);
  Object.assign(x.ingredients[1], { amount: 2.5, amountMax: 0 });
  x.steps[2].text = 'Tomatenmark und Sahne zugeben, 15 Minuten köcheln lassen.';
  const r = checkRecipe(x, src);
  assert.equal(zeige(r)[1], '2–3 EL Tomatenmark');
  assert.match(r.steps[2].text, /15–20 Minuten/);
});

test('Vergessene Zutaten und Schritte werden an der richtigen Stelle ergänzt', () => {
  const src = readSource(PASTA);
  const x = gut(src);
  x.ingredients.splice(2, 1);
  x.steps.splice(1, 1);
  const r = checkRecipe(x, src);
  assert.equal(zeige(r)[2], '150 g Sahne');
  assert.equal(r.steps.length, 4);
  assert.match(r.steps[1].text, /^Zwiebel würfeln/);
});

test('Erfundene Zutaten, Schritte, Zeiten und Tipps fallen weg', () => {
  const src = readSource(PASTA);
  const x = gut(src);
  x.ingredients.push({ line: 3, name: 'Hähnchenbrust', amount: 200, unit: 'g' });
  x.steps.push({ text: 'Im Ofen bei 200 °C überbacken.', lines: [4], minutes: 25 });
  x.steps[0].minutes = 11;
  x.tips.push({ line: 15, text: 'Dazu passt Rotwein.' });
  const r = checkRecipe(x, src);
  assert.equal(r.ingredients.length, 7);
  assert.equal(r.steps.length, 4);
  assert.equal(r.steps[0].minutes, 0);
  assert.equal(r.tips.length, 1);
});

test('Um eins verrutschte Zeilennummern schaden nicht', () => {
  const src = readSource(PASTA);
  const x = gut(src);
  x.ingredients.forEach((i) => { i.line += 1; });
  x.steps.forEach((s) => { s.lines = s.lines.map((n) => n + 1); });
  const r = checkRecipe(x, src);
  assert.deepEqual(zeige(r), zeige(checkRecipe(gut(src), src)));
  assert.equal(r.steps.length, 4);
});

test('Übersetzung: Fehlendes wird gemeldet statt in der falschen Sprache eingesetzt', () => {
  const src = readSource('INGREDIENTS\n1 cup flour\n2-3 tbsp butter\n8 oz cheese\n\nINSTRUCTIONS\n1. Mix flour and butter.\n2. Bake for 20-25 minutes at 350°F.');
  const r = checkRecipe({ ingredients: [{ line: 2, name: 'Mehl', amount: 125, unit: 'g' }, { line: 3, name: 'Butter', amount: 2.5, unit: 'EL' }], steps: [{ text: 'Backen.', lines: [7], minutes: 0 }] }, src, { sameLang: false });
  assert.deepEqual(zeige(r), ['125 g Mehl', '2–3 EL Butter']);
  assert.equal(r.ingredients[0].about, true); // aus einer Tasse umgerechnet
  assert.deepEqual(r.missing.map((l) => l.text), ['8 oz cheese', '1. Mix flour and butter.']);
  assert.equal(r.steps[0].text, 'Backen (20–25 Min., 175 °C).');
});

test('Zwei Sprachen in einem Text: Aus der zweiten Zutatenliste wird nichts ergänzt', () => {
  const src = readSource('Zutaten:\n200 g Mehl\n100 ml Milch\n\nZubereitung:\nAlles verrühren.\n\nIngredients:\n200 g flour\n100 ml milk\n\nInstructions:\nMix everything.');
  const r = checkRecipe({ ingredients: [{ line: 2, name: 'Mehl', amount: 200, unit: 'g' }, { line: 3, name: 'Milch', amount: 100, unit: 'ml' }], steps: [{ text: 'Alles verrühren.', lines: [5], minutes: 0 }] }, src);
  assert.deepEqual(zeige(r), ['200 g Mehl', '100 ml Milch']);
});

test('Rezeptseite: Zutaten aus dem Rezept-Block, Gruppen und Tipps aus dem Text der Seite', () => {
  const page = {
    text: '## Zutaten\n## Für den Teig\n300 g\nMehl\n1\nEi\n## Für den Belag\n500 g\nÄpfel\n## Zubereitung\nTeig kneten.\nÄpfel darauf verteilen und backen.\n## Tipps\nDer Kuchen schmeckt am nächsten Tag noch besser.\n## Newsletter\nJetzt anmelden und keine Rezepte mehr verpassen.',
    recipe: { name: 'Apfelkuchen', yield: '12 Stücke', totalTime: 'PT1H30M', ingredients: ['300 g Mehl', '1 Ei', '500 g Äpfel'], steps: ['Teig kneten.', 'Äpfel darauf verteilen und 45 Minuten backen.'] },
  };
  const src = pageSource(page);
  assert.equal(src.facts.total, 90);
  assert.deepEqual(servingsIn(src), [12]);
  assert.deepEqual(src.lines.filter((l) => l.kind === 'ingr').map((l) => l.group), ['Für den Teig', 'Für den Teig', 'Für den Belag']);
  assert.deepEqual(src.lines.filter((l) => l.kind === 'tip').map((l) => l.text), ['Der Kuchen schmeckt am nächsten Tag noch besser.']);
});

test('Kaputter Rezept-Block: Die App nimmt den Text der Seite', () => {
  const src = pageSource({ text: 'Zutaten\n300 g Mehl\n2 Eier\n100 g Zucker\nZubereitung\nAlles verrühren und backen.', recipe: { name: 'Kuchen', ingredients: ['300g Mehl (Type 550)100g Zucker2 Eier 80g Butter und noch viel mehr Text ohne Trennung'], steps: [] } });
  assert.deepEqual(src.lines.filter((l) => l.kind === 'ingr').map((l) => l.text), ['300 g Mehl', '2 Eier', '100 g Zucker']);
  assert.ok(src.lines.every((l) => l.loose));
});

test('Ohne KI: das Rezept direkt aus der Vorlage, aber nur wenn es eins ist', () => {
  const r = recipeFromSource(readSource(PASTA), 'de');
  assert.deepEqual(zeige(r), ['300 g Nudeln', '2–3 EL Tomatenmark', '150 g Sahne', '1 Zwiebel', 'Salz und Pfeffer', '30 g Parmesan']);
  assert.equal(r.steps.length, 4);
  assert.equal(recipeFromSource(readSource('Heute gab es Pizza. Lecker war es!')), null);
});

test('Dauer in allen Schreibweisen', () => {
  assert.deepEqual(['PT1H30M', 'PT45M', '1 Std. 15 Min.', '0 hour 20 minutes', '1 час 10 минут', ''].map(durationMinutes), [90, 45, 75, 20, 70, 0]);
});

// Seite ohne Rezept-Block: Menü, Preise, Werbung mitten im Rezept und Kommentare
const SEITE = `Magazin
5,80 € pro Heft
4,20 € pro Heft
3,90 € pro Heft
## Rinderrouladen wie bei Oma
Teilen
Rezepte Kochen
## Zutaten für die Rouladen
4 Rinderrouladen
4 TL Senf
Salz und Pfeffer
## Für die Sauce:
500 ml Rinderbrühe
2 EL Tomatenmark
## So werden die Rouladen gemacht
Die Rouladen klopfen und mit Salz und Pfeffer würzen. Danach bestreichst du sie mit Senf.
Tomatenmark in einem Bräter anrösten.
## Meistgelesen
Horoskop: Glück für drei Sternzeichen
Neue Regeln für Heizungen kommen
Mit der Rinderbrühe ablöschen und die Rouladen 90 Minuten schmoren lassen.
Die Rouladen aus der Sauce nehmen und warm servieren.
## Das könnte dich auch interessieren
Gulasch wie bei Oma
## Kommentare
Anna
Ich würde sie noch mit Speck füllen und viel länger kochen.
12. Dezember 2016
Melden Sie sich an, um Artikel auf Ihrer Merkliste zu speichern.`;

test('Ganze Webseite: Nur das Rezept zählt, nicht Preise, Werbung und Kommentare', () => {
  const src = pageSource({ text: SEITE });
  const r = recipeFromSource(src);
  assert.deepEqual(zeige(r), ['4 Rinderrouladen', '4 TL Senf', 'Salz und Pfeffer', '500 ml Rinderbrühe', '2 EL Tomatenmark']);
  assert.deepEqual(r.ingredients.map((i) => i.group), ['Für die Rouladen', 'Für die Rouladen', 'Für die Rouladen', 'Für die Sauce', 'Für die Sauce']);
  const text = r.steps.map((s) => s.text).join(' ');
  for (const wort of ['klopfen', 'bestreichst du', 'anrösten', '90 Minuten', 'servieren']) assert.ok(text.includes(wort), wort);
  for (const wort of ['Speck', 'Merkliste', 'Regeln', 'Kochen']) assert.ok(!text.includes(wort), wort);
});

test('Mengen auf eigenen Zeilen, vor oder nach dem Namen', () => {
  const zutaten = (text) => recipeFromSource(pageSource({ text })).ingredients.map((i) => `${i.amount || ''}${i.unit} ${i.name}`.trim());
  assert.deepEqual(zutaten('## Ингредиенты\nГовядина\n500\nг\nВода\nКартошка\n400\nг\nКапуста\n450\nг\nЛук\n150\nг\n## Приготовление\nВарим мясо 2 часа.\nДобавляем овощи и варим 20 минут.'), ['500g Говядина', 'Вода', '400g Картошка', '450g Капуста', '150g Лук']);
  assert.deepEqual(zutaten('## Zutaten\n300 g\nMehl\n2\nEier\n1 Prise\nSalz\n100 g\nZucker\n## Zubereitung\nAlles verrühren.\nDen Teig 20 Minuten backen.'), ['300g Mehl', '2 Eier', '1Prise Salz', '100g Zucker']);
});

test('Ohne KI: ganze Absätze, auch Sätze ohne Kochwort, in der Sprache der App', () => {
  const r = recipeFromSource(pageSource({ text: '## Zutaten\n300 g Mehl\n200 g Butter\n## Zubereitung\nZuerst verknetest du alles zu einem Mürbteig.\nIst die Stunde vorbei, kommt der Teig wieder auf den Tisch. Dann formst du Kipferl.\nIm Ofen 10 Minuten backen.' }));
  assert.deepEqual(r.steps.map((s) => s.text), ['Zuerst verknetest du alles zu einem Mürbteig.', 'Ist die Stunde vorbei, kommt der Teig wieder auf den Tisch. Dann formst du Kipferl.', 'Im Ofen 10 Minuten backen.']);
  const zwei = readSource('Ingredients:\n200 g flour\n100 ml milk\n\nInstructions:\nMix the flour with the milk.\nBake it for 20 minutes.\n\nZutaten:\n200 g Mehl\n100 ml Milch\n\nZubereitung:\nDas Mehl mit der Milch verrühren.\nIn der Form 20 Minuten backen.');
  assert.deepEqual(zeige(recipeFromSource(zwei, 'de')), ['200 g Mehl', '100 ml Milch']);
  assert.deepEqual(zeige(recipeFromSource(zwei, 'en')), ['200 g Flour', '100 ml Milk']);
});

test('Ohne KI: Stehen nur Zutaten da, kommen wenigstens sie an', () => {
  const r = recipeFromSource(readSource('Toffifee-Schnitten\n20 x 20cm Form\n350 g Butterkekse\n150 g Butter\n200 g Kondensmilch'));
  assert.deepEqual([zeige(r), r.steps], [['350 g Butterkekse', '150 g Butter', '200 g Kondensmilch'], []]);
});

test('Größe der Backform', () => {
  const form = (text) => tinIn(readSource(text));
  assert.deepEqual(['20 x 20cm Form', 'Eine 26er Springform fetten.', 'Den Boden einer Springform (Ø 24 oder 26 cm) auslegen.', 'Kastenform 30cm', '3 cm große Würfel schneiden'].map(form), ['Form 20 x 20 cm', 'Springform 26 cm', 'Springform 24 oder 26 cm', 'Kastenform 30 cm', '']);
});

test('Text ohne Zeilenumbrüche: Zutaten, Überschriften und Schritte werden getrennt', () => {
  const src = readSource('Cremige Tomatennudeln Zutaten: 300g Nudeln 1 Zwiebel 2-3 EL Öl 150 g Sahne Zubereitung: Nudeln kochen. Zwiebel im Öl anbraten und mit der Sahne ablöschen. Alles 10 Minuten köcheln lassen. #pasta #rezept');
  assert.deepEqual(src.lines.filter((l) => l.kind === 'ingr').map((l) => l.text), ['300g Nudeln', '1 Zwiebel', '2-3 EL Öl', '150 g Sahne']);
  assert.equal(src.lines.filter((l) => l.kind === 'step' && l.must).length, 3);
  assert.ok(isWhole(src));
});

test('Aufzählung mit Kochwörtern bleibt eine Zutatenliste, „Servieren mit“ ist eine Überschrift', () => {
  const src = readSource('ZUTATEN\n- 500 g Hackfleisch\n- Würzen mit: Salz und Pfeffer\n- Mozzarella und Gouda mixen\n\nServieren mit:\n- 200 g Reis\n\nZUBEREITUNG\nHackfleisch 10 Minuten anbraten.');
  assert.deepEqual(arten(src).filter((x) => /Würzen|mixen|Servieren|Reis/.test(x)), ['ingr: - Würzen mit: Salz und Pfeffer', 'ingr: - Mozzarella und Gouda mixen', 'head[Servieren mit]: Servieren mit:', 'ingr[Servieren mit]: - 200 g Reis']);
});

test('Nummerierte Sätze sind Schritte, Musik und Lizenzen sind Werbung', () => {
  const src = readSource('Zutaten:\n200 g Mehl\n1 Ei\n\nZubereitung:\n1. Den Teig in 8 Stücke teilen.\n2. Die Stücke ausrollen und in der Pfanne goldbraun braten.\n\n"Beachfront" Kevin MacLeod (incompetech.com)\nLicensed under Creative Commons: By Attribution 3.0\n© 2012 Kevin MacLeod');
  assert.deepEqual(src.lines.filter((l) => l.must).map((l) => l.kind), ['ingr', 'ingr', 'step', 'step']);
  assert.equal(src.lines.filter((l) => l.kind === 'noise').length, 3);
});

test('Fehlt mitten in einem Schritt ein Satz, kommt er dort hinein', () => {
  const src = readSource('Zutaten:\n200 g Mehl\n1 Ei\n\nZubereitung:\nMehl und Ei in eine Schüssel geben. Den Teig 30 Minuten ruhen lassen. Danach dünn ausrollen.');
  const r = checkRecipe({ ingredients: [{ line: 2, name: 'Mehl', amount: 200, unit: 'g' }, { line: 3, name: 'Ei', amount: 1, unit: '' }], steps: [{ lines: [5, 7], text: 'Mehl und Ei in eine Schüssel geben. Danach dünn ausrollen.', minutes: 0 }] }, src);
  assert.deepEqual(r.steps.map((s) => s.text), ['Mehl und Ei in eine Schüssel geben. Den Teig 30 Minuten ruhen lassen. Danach dünn ausrollen.']);
});

test('Dieselbe Zutat in zwei Gruppen: jede behält ihre Zeile, auch wenn die KI zweimal dieselbe nennt', () => {
  const src = readSource('Zutaten:\nFür die Füllung:\n3 Äpfel\netwas Zimt\n\nZum Wenden:\nca. 200g Zucker, Zimt\n\nZubereitung:\nÄpfel schälen und mit Zimt mischen.\nIn Zucker und Zimt wenden.');
  const zimt = nr(src, 'etwas Zimt');
  const r = checkRecipe({ ingredients: [{ line: zimt - 1, amount: 3, name: 'Äpfel', group: 'Füllung' }, { line: zimt, name: 'Zimt', group: 'Füllung' }, { line: zimt + 2, amount: 200, unit: 'g', name: 'Zucker', group: 'Zum Wenden' }, { line: zimt, name: 'Zimt', group: 'Zum Wenden' }], steps: [{ lines: [nr(src, 'schälen')], text: 'Äpfel schälen und mit Zimt mischen.' }, { lines: [nr(src, 'In Zucker')], text: 'In Zucker und Zimt wenden.' }] }, src);
  assert.deepEqual(r.ingredients.map((i) => `${i.group}: ${i.name}`), ['Für die Füllung: Äpfel', 'Für die Füllung: Zimt', 'Zum Wenden: Zucker', 'Zum Wenden: Zimt']);
});

// Englische Vorlage, deutsche Antwort
const CURRY = readSource('INGREDIENTS\n600 g chicken thighs\n1 tsp each salt, cumin and paprika\n2 (14 ounce) cans tomatoes\n1-2 tbsp oil\n1 onion\nBasmati rice\n\nINSTRUCTIONS\nCut the chicken into cubes and mix it with the spices.\nHeat the oil and fry the onion for 5-7 minutes.\nAdd the tomatoes and simmer for 15 minutes.\nServe with rice.');
const curry = () => ({
  language: 'en',
  ingredients: [[2, 'Hähnchenschenkel', 600, 'g'], [3, 'Salz', 1, 'TL'], [4, 'Kreuzkümmel', 1, 'TL'], [5, 'Paprikapulver', 1, 'TL'], [6, 'Tomaten', 2, 'Dosen'], [7, 'Öl', 1.5, 'EL'], [8, 'Zwiebel', 1, ''], [9, 'Basmatireis', 0, '']].map(([line, name, amount, unit]) => ({ line, name, amount, unit })),
  steps: [[[11], 'Hähnchen würfeln und mit den Gewürzen mischen.'], [[12], 'Öl erhitzen und die Zwiebel 6 Minuten braten.'], [[13], 'Tomaten zugeben und 15 Minuten köcheln lassen.'], [[14], 'Mit Reis servieren.']].map(([lines, text]) => ({ lines, text, minutes: 0 })),
});
const alsDeutsch = (x) => checkRecipe(x, CURRY, { lang: 'de', language: languageOf(CURRY, x, 'de') });

test('Fremdsprachige Vorlage: Bereiche und Zeiten kommen zurück, nichts wird doppelt nachgefragt', () => {
  const r = alsDeutsch(curry());
  assert.deepEqual(zeige(r), ['600 g Hähnchenschenkel', '1 TL Salz', '1 TL Kreuzkümmel', '1 TL Paprikapulver', '2 Dosen Tomaten', '1–2 EL Öl', '1 Zwiebel', 'Basmatireis']);
  assert.match(r.steps[1].text, /5–7 Minuten/);
  assert.deepEqual(r.missing, []);
});

test('Fremdsprachige Vorlage: falsche Zeilennummern und falsche Mengen', () => {
  const schief = curry();
  schief.ingredients.forEach((i) => { i.line += 1; });
  schief.steps.forEach((s) => { s.lines = s.lines.map((n) => n + 1); });
  assert.deepEqual(zeige(alsDeutsch(schief)), zeige(alsDeutsch(curry())));
  const falsch = curry();
  falsch.ingredients[0].amount = 500;
  assert.equal(zeige(alsDeutsch(falsch))[0], '600 g Hähnchenschenkel');
  const luecke = curry();
  luecke.ingredients.splice(6, 1);
  luecke.steps.splice(2, 1);
  assert.deepEqual(alsDeutsch(luecke).missing.map((l) => l.text), ['1 onion', 'Add the tomatoes and simmer for 15 minutes.']);
});

test('Sprache der Vorlage: Was da steht, zählt mehr als die Angabe der KI', () => {
  assert.equal(languageOf(CURRY, { language: 'de' }, 'de'), 'en');
  assert.equal(languageOf(readSource(PASTA), { language: 'en' }, 'de'), 'de');
  assert.equal(languageOf(readSource('Ингредиенты:\n200 г муки\n2 яйца\nПриготовление:\nСмешать муку и яйца.'), {}, 'de'), 'ru');
  assert.equal(languageOf(readSource('Malzemeler:\n6 patlıcan\n2 soğan'), { language: 'tr' }, 'de'), 'tr');
});

test('Portionen als Zahl, als Wort und in anderen Sprachen', () => {
  const zahl = (text) => servingsIn(readSource(text))[0];
  assert.deepEqual(['Rezept für vier Personen', 'Serves 4', '6 kişilik', 'Dosi per 4 persone', 'На 8 порций'].map(zahl), [4, 4, 6, 4, 8]);
});

test('Name des Gerichts ohne KI: der Name, kein halber Satz', () => {
  const liste = '\nZutaten:\n500 g Kartoffeln\n1 Zwiebel\n';
  const name = (kopf, ende = '') => titleIn(readSource(`${kopf}${liste}${ende}`));
  assert.equal(name('Schnelle Chili Nudeln ↓ Rezept ↓'), 'Schnelle Chili Nudeln');
  assert.equal(name('Anzeige | Zitronen-Ofenhähnchen mit Kartoffeln | Dieses Rezept ist meine Lösung, wenn der Hunger groß ist. Ihr könnt ganz einfach alle Zutaten direkt in der Ofenform vermengen.'), 'Zitronen-Ofenhähnchen mit Kartoffeln');
  assert.equal(name('Das perfekte Frühstück?!🤯 MENEMEN 🍅', '#menemen #frühstück'), 'Menemen');
  assert.equal(name('KNUSPRIGE KARTOFFELBÄLLCHEN 🥔 - mein viralstes Rezept 2024 ✨'), 'Knusprige Kartoffelbällchen');
  assert.equal(name('🫓 ТВОРОЖНЫЕ ЛЕПЁШКИ С СЫРОМ И ЗЕЛЕНЬЮ'), 'Творожные лепёшки с сыром и зеленью');
  assert.equal(name('Gesund zu backen ist kompliziert?\nDann teste diesen Raw Cake, denn dafür brauchst du nur einen Mixer.'), 'Raw Cake');
  // Steht der Name nur in den Hashtags, kommt er von dort
  assert.equal(name('Eins meiner Favoriten 🤤', '#nudelauflauf #einfacherezepte #foodtok'), 'Nudelauflauf');
  // Kein Name zu finden: nichts statt eines halben Satzes, dann nennt die App die wichtigsten Zutaten
  assert.equal(name('Was sind eure Lieblingsgerichte aus der Kindheit, die heute wirklich viel zu wenig Aufmerksamkeit bekommen?'), '');
  // Lange Namen werden nie mitten im Wort abgeschnitten
  assert.match(name('Kartoffelauflauf mit Hackfleisch Brokkoli Möhren Paprika Zucchini Mais Erbsen und ganz viel geschmolzenem Käse'), /^Kartoffelauflauf mit Hackfleisch .* \p{L}{4,}…$/u);
  // Titel von Videos und Rezeptseiten ohne Beiwerk
  const titel = (title) => titleIn({ lines: readSource(liste).lines, facts: { title } });
  assert.equal(titel('Rezept für Rinderrouladen wie bei Oma – so gelingen sie garantiert'), 'Rinderrouladen wie bei Oma');
  assert.equal(titel('Apfelkuchen mit Streusel - Gaumenfreundin Foodblog – schnelle und einfache Rezepte für jeden Tag'), 'Apfelkuchen mit Streusel');
  assert.equal(titel('Рецепт: Борщ «Классический» на RussianFood.com'), 'Борщ «Классический»');
  assert.equal(titel('Easy Creamy Garlic Chicken Pasta | Easy Chicken Pasta Recipe | Quick Dinner Recipe'), 'Easy Creamy Garlic Chicken Pasta');
  assert.equal(titel('Karnıyarık tarifi'), 'Karnıyarık');
  assert.equal(titel('BBQ-Burger'), 'BBQ-Burger');
});

test('„Sauce“ ohne Doppelpunkt über Mengen ist eine Gruppe, „Sojasauce“ mitten in der Liste eine Zutat', () => {
  const r = recipeFromSource(readSource('Zutaten für 2 Personen\n\n350 g Reis\n250 g Lachsfilet\n\nDen Reis 35 min bei 200 °C in den Ofen geben und den Lachs 12 min backen\n\nSauce\n200 g Skyr\n2 EL Mayonnaise\nSojasauce\n1 EL Sriracha\n1 Knoblauchzehe'));
  assert.deepEqual(r.ingredients.map((i) => [i.group, i.name]), [['', 'Reis'], ['', 'Lachsfilet'], ['Sauce', 'Skyr'], ['Sauce', 'Mayonnaise'], ['Sauce', 'Sojasauce'], ['Sauce', 'Sriracha'], ['Sauce', 'Knoblauchzehe']]);
});

test('Tipps ohne KI: das Wort „Tipp:“ steht nicht noch einmal davor', () => {
  const r = recipeFromSource(readSource('Zutaten:\n300 g Nudeln\n150 g Sahne\n1 Zwiebel\n\nZubereitung:\n1. Nudeln in Salzwasser kochen.\n2. Zwiebel anbraten und Sahne dazugeben.\n\nTipp: etwas Nudelwasser macht die Soße cremiger.'));
  assert.deepEqual(r.tips, ['Etwas Nudelwasser macht die Soße cremiger.']);
});

test('Ausgeschriebene Mengen in der Zutatenliste, in drei Sprachen', () => {
  const liste = (text, lang) => recipeFromSource(readSource(text), lang).ingredients.map((i) => [i.amount, i.unit, i.name].filter(Boolean).join(' '));
  assert.deepEqual(liste('Ein Traum für alle!\nZutaten:\neine Zwiebel\nein EL Öl\neine halbe Paprika\nein halber Liter Milch\nzwei Eier\nein paar Blätter Basilikum\n300 g Nudeln\n\nZubereitung:\nAlles vermengen und 20 Minuten backen.', 'de'),
    ['1 Zwiebel', '1 EL Öl', '0.5 Paprika', '0.5 l Milch', '2 Eier', 'Basilikum', '300 g Nudeln']);
  assert.deepEqual(liste('Ingredients:\none onion\nhalf a cup of sugar\na cup of flour\ntwo eggs\n\nMethod:\nMix everything and bake for 20 minutes.', 'en'), ['1 Onion', '0.5 cup Sugar', '1 cup Flour', '2 Eggs']);
  assert.deepEqual(liste('Ингредиенты:\nполстакана воды\nпол чайной ложки соли\nдва яйца\n200 г муки\n\nПриготовление:\nСмешайте всё и выпекайте 20 минут.', 'ru'), ['0.5 стакана Воды', '0.5 ч. л. Соли', '2 Яйца', '200 г Муки']);
});

test('Russische Zeilen: Was hinter dem Doppelpunkt steht, geht nicht verloren', () => {
  const { lines } = readSource('Ингредиенты:\n500 г творога\nСпеции: паприка, карри\n2 ст.л. с горкой какао\n2 яйца\n\nДля соуса:\n200 г сметаны\n\nПриготовление:\nСмешайте творог и яйца.');
  assert.deepEqual(lines.filter((l) => l.kind === 'ingr').map((l) => [l.group, l.text]), [['', '500 г творога'], ['', 'Специи: паприка, карри'], ['', '2 ст.л. с горкой какао'], ['', '2 яйца'], ['Для соуса', '200 г сметаны']]);
});

test('Ohne Überschrift: Die letzte Zeile „Salz, Pfeffer“ und das Ende einer Aufzählung gehören zur Liste', () => {
  const namen = (text, lang) => recipeFromSource(readSource(text), lang).ingredients.map((i) => i.name);
  assert.deepEqual(namen('Kartoffelsalat\n1kg Kartoffeln\n250ml Brühe\n4 EL Öl\nSalz, Pfeffer, Schnittlauch\n\nKartoffeln kochen und in Scheiben schneiden. Mit heißer Brühe und Öl verrühren.', 'de'), ['Kartoffeln', 'Brühe', 'Öl', 'Salz', 'Pfeffer', 'Schnittlauch']);
  assert.deepEqual(namen('Creamy Garlic Pasta (serves 2)\n200g spaghetti, 4 cloves garlic, 200ml cream, 1 tbsp butter, parsley\nCook the pasta. Fry the garlic in butter for 1 minute, add cream and toss with the pasta.', 'en'), ['Spaghetti', 'Garlic', 'Cream', 'Butter', 'Parsley']);
  assert.equal(titleIn(readSource('Creamy Garlic Pasta (serves 2)\n200g spaghetti, 4 cloves garlic, 200ml cream')), 'Creamy Garlic Pasta');
});

test('„Saft einer halben Zitrone“ hat eine Menge', () => {
  const r = recipeFromSource(readSource('Zutaten:\nSaft einer halben Zitrone\nAbrieb von einer Orange\n300 g Nudeln\n2 EL Öl\n\nZubereitung:\nAlles vermengen und 20 Minuten backen.'), 'de');
  assert.deepEqual(r.ingredients.map((i) => [i.amount, i.name, i.note]), [[0.5, 'Zitrone', 'Saft'], [1, 'Orange', 'Abrieb'], [300, 'Nudeln', ''], [2, 'Öl', '']]);
});

test('Nach einer Leerzeile endet die Gruppe, die direkt über ihren Mengen stand', () => {
  const { lines } = readSource('Reisbowl\nZutaten für 2 Personen\n\n350g Reis\n250g Lachsfilet\n\nSauce\n200g Skyr\n2 EL Mayonnaise\nSalz & Pfeffer\n\n1 Avocado\n1/2 Gurke\nSesamkörner');
  assert.deepEqual(lines.filter((l) => l.kind === 'ingr').map((l) => `${l.group}|${l.text}`), ['|350g Reis', '|250g Lachsfilet', 'Sauce|200g Skyr', 'Sauce|2 EL Mayonnaise', 'Sauce|Salz & Pfeffer', '|1 Avocado', '|1/2 Gurke', '|Sesamkörner']);
  // Leerzeilen zwischen allen Zeilen sagen nichts aus
  assert.deepEqual(readSource('Zutaten:\n\nTeig:\n\n200 g Mehl\n\n2 Eier\n\n100 g Zucker').lines.filter((l) => l.kind === 'ingr').map((l) => l.group), ['Teig', 'Teig', 'Teig']);
});

test('Links, Gruß und Name nach der Zutatenliste sind keine Zutaten', () => {
  const { lines } = readSource('Zutaten:\n1 Ei, 500g Mehl, 100g Butter, Hefe\n\nZum Drucken:\nhttps://example.org/rezept\n\n*****Bratapfelkuchen*****\nhttps://youtu.be/abc\n*****Apfeltaschen*****\nhttps://youtu.be/def\n\nLiebe Grüße,\n\nGaston');
  assert.deepEqual(lines.filter((l) => l.kind === 'ingr').map((l) => l.text), ['1 Ei', '500g Mehl', '100g Butter', 'Hefe']);
});

test('Beschreibung ohne KI: ganze Sätze, keine Werbung der Seite, keine Zutatenliste, nichts Abgeschnittenes', () => {
  assert.equal(introOf('Apfelkuchen mit Streuseln vom Blech - schnell gemachter, leckerer Apfelkuchen. Über 1576 Bewertungen und für ausgezeichnet befunden. Mit ► Portionsrechner ► Kochbuch ► Video-Tipps!'), 'Apfelkuchen mit Streuseln vom Blech - schnell gemachter, leckerer Apfelkuchen.');
  assert.equal(introOf('Einfaches Rezept für Apfelkrapfen: Zutaten Für den Teig1 Ei, 4 Eigelb, 500g Mehl, 100g Butter, Hefe, 250ml warme Milch...'), '');
  assert.equal(introOf('Il tiramisù classico è uno di quei dolci che preparo sempre con emozione.Se ami i dolci cremosi e senza cottur...'), 'Il tiramisù classico è uno di quei dolci che preparo sempre con emozione.');
  assert.equal(introOf('Schnell gemacht, z. B. mit Äpfeln und Birnen. Lecker! Drittens. Viertens.'), 'Schnell gemacht, z. B. mit Äpfeln und Birnen. Lecker!');
});

// ---------- Was in echten Beschreibungen und auf echten Seiten schiefgegangen ist
const ohneKi = (text, lang = 'de') => recipeFromSource(readSource(text), lang);
const mitGruppe = (r) => r.ingredients.map((i, k) => `${i.group ? `${i.group}: ` : ''}${zeige(r)[k]}${i.note ? ` (${i.note})` : ''}`);
const saetze = (r) => r.steps.map((s) => s.text);

test('Nummern als Emoji und Buchstaben in Schmuckschrift', () => {
  const r = ohneKi('Linsensuppe\n\n𝗭𝘂𝘁𝗮𝘁𝗲𝗻:\n𝟮𝟬𝟬 𝗴 rote Linsen\n1 Zwiebel\n700 ml Brühe\n\n1️⃣ Zwiebel würfeln und anbraten.\n2️⃣ Linsen und Brühe dazugeben.\n3️⃣ 15 Minuten köcheln lassen und pürieren.');
  assert.deepEqual(zeige(r), ['200 g Rote Linsen', '1 Zwiebel', '700 ml Brühe']);
  assert.deepEqual(saetze(r), ['Zwiebel würfeln und anbraten.', 'Linsen und Brühe dazugeben.', '15 Minuten köcheln lassen und pürieren.']);
});

test('Nur Schritte, keine Zutatenliste: Die Mengen kommen aus den Schritten', () => {
  const r = ohneKi('Schnelles Ofengemüse 🥕\n1. Schneide 3 Karotten und 2 Paprika in Stücke.\n2. Mische sie mit 2 EL Öl und 1 TL Salz.\n3. Backe alles 25 Minuten bei 200 °C.');
  assert.deepEqual(zeige(r), ['3 Karotten', '2 Paprika', '2 EL Öl', '1 TL Salz']);
  assert.equal(r.steps.length, 3);
});

test('Sternchen: Die Fußnote kommt zur Zutat, nicht in die Liste', () => {
  assert.deepEqual(mitGruppe(ohneKi('Zutaten:\n200 g Mehl\n100 g Zucker*\n2 Eier\n* oder Xylit\n\nZubereitung:\nAlles verrühren und 20 Minuten backen.')), ['200 g Mehl', '100 g Zucker (oder Xylit)', '2 Eier']);
});

test('Gerede, Fragen und Mailadressen zwischen Zutaten und Schritten fallen weg', () => {
  const r = ohneKi('Hallo ihr Lieben, heute gibt es Pfannkuchen!\n\nZutaten:\n250 g Mehl\n3 Eier\n400 ml Milch\nWie findet ihr das Rezept?\nSchreibt es mir in die Kommentare!\n\nZubereitung:\nAlles verrühren und in der Pfanne ausbacken.\nSpeichern nicht vergessen!\nAnfragen an: mail@beispiel.invalid');
  assert.deepEqual([zeige(r), saetze(r)], [['250 g Mehl', '3 Eier', '400 ml Milch'], ['Alles verrühren und in der Pfanne ausbacken.']]);
});

test('Aufzählung hinter „Soße:“ und „Toppings nach Wahl:“ wird eine Gruppe, „je 1 TL“ gilt für jede Zutat', () => {
  assert.deepEqual(mitGruppe(ohneKi('Burger\n\nZutaten:\n4 Brötchen\n500 g Hackfleisch\nje 1 TL Salz, Pfeffer und Paprikapulver\nSoße: Mayo, Ketchup, Senf\n\nZubereitung:\nHackfleisch formen und braten.\nBrötchen belegen.')),
    ['4 Brötchen', '500 g Hackfleisch', '1 TL Salz', '1 TL Pfeffer', '1 TL Paprikapulver', 'Soße: Mayo', 'Soße: Ketchup', 'Soße: Senf']);
  assert.deepEqual(mitGruppe(ohneKi('Bowl\n\nZutaten:\n200 g Beeren\n1 Banane\nToppings nach Wahl: Nüsse, Kokos, Honig\n\nZubereitung:\nAlles mixen und in eine Schüssel geben.')).slice(2), ['Toppings nach Wahl: Nüsse', 'Toppings nach Wahl: Kokos', 'Toppings nach Wahl: Honig']);
});

test('Zwei Sprachen nebeneinander („Kartoffeln || Картофель“): die Fassung in der Sprache der App', () => {
  const text = 'Картофельный суп || Kartoffelsuppe\n\nИнгредиенты: || Zutaten:\nКартофель 500 г || Kartoffeln 500 g\nЛук 1 шт. || Zwiebel 1 Stück\nСливки 200 мл || Sahne 200 ml\n\nПриготовление: || Zubereitung:\nОвощи нарезать и варить 20 минут. || Das Gemüse schneiden und 20 Minuten kochen.\nДобавить сливки и подавать. || Die Sahne dazugeben und servieren.';
  assert.deepEqual(zeige(ohneKi(text, 'de')), ['500 g Kartoffeln', '1 Stück Zwiebel', '200 ml Sahne']);
  assert.deepEqual(saetze(ohneKi(text, 'de')), ['Das Gemüse schneiden und 20 Minuten kochen.', 'Die Sahne dazugeben und servieren.']);
  assert.deepEqual(zeige(ohneKi(text, 'ru')), ['500 г Картофель', '1 шт. Лук', '200 мл Сливки']);
});

test('Nährwerte und „Химический состав“ mitten im Text: keine Zutaten, und die Schritte danach zählen', () => {
  const r = ohneKi('Zutaten:\n150 g Haferflocken\n300 ml Milch\n1 Banane\n\nNährwerte pro Portion:\n420 kcal\n15 g Eiweiß\n60 g Kohlenhydrate\n9 g Fett\n\nZubereitung:\nHaferflocken mit Milch aufkochen.\nBanane zerdrücken und unterrühren.');
  assert.deepEqual([zeige(r), r.steps.length], [['150 g Haferflocken', '300 ml Milch', '1 Banane'], 2]);
  const ru = recipeFromSource(pageSource({ text: '## Ингредиенты\n500 г творога\n2 яйца\n3 ст. л. сахара\n100 г муки\n## Химический состав\nБелки 15 г\nЖиры 9 г\nУглеводы 20 г\n## Приготовление\nСмешать творог с яйцами и сахаром.\nДобавить муку и обжарить на сковороде.' }), 'ru');
  assert.deepEqual([zeige(ru), ru.steps.length], [['500 г Творога', '2 Яйца', '3 ст. л. Сахара', '100 г Муки'], 2]);
});

test('„Dazu passt …“ ist ein Tipp, „Weitere Rezepte“ beendet das Rezept', () => {
  const r = ohneKi('Zutaten:\n4 Schnitzel\n2 Eier\n100 g Semmelbrösel\n\nZubereitung:\nSchnitzel panieren und ausbacken.\nDazu passt Kartoffelsalat.\n\nWeitere Rezepte:\n500 g Gulasch schmoren\nApfelstrudel backen');
  assert.deepEqual([saetze(r), r.tips, r.ingredients.length], [['Schnitzel panieren und ausbacken.'], ['Dazu passt Kartoffelsalat.'], 3]);
});

test('Unter „Zutaten“ reichen auch Namen ohne Mengen', () => {
  assert.deepEqual(zeige(ohneKi('Zutaten:\nTomaten\nMozzarella\nBasilikum\nOlivenöl\nSalz\n\nZubereitung:\nTomaten und Mozzarella in Scheiben schneiden.\nMit Basilikum, Öl und Salz anrichten.')), ['Tomaten', 'Mozzarella', 'Basilikum', 'Olivenöl', 'Salz']);
});

test('Ist nur das Backen beschrieben, fehlen Schritte', () => {
  const liste = 'Zutaten:\n300 g Mehl\n150 g Butter\n100 g Zucker\n1 Ei\n4 Äpfel\n\n';
  assert.equal(isWhole(readSource(`${liste}Bei 180 Grad Ober-/Unterhitze ca. 40 Minuten backen.`)), false);
  assert.equal(isWhole(readSource(`${liste}Teig kneten, Äpfel darauf verteilen.\nBei 180 Grad ca. 40 Minuten backen.`)), true);
  assert.deepEqual([['Im vorgeheizten Ofen bei 180 °C 40 Minuten backen.'], ['Bake at 350°F for 25 minutes.'], ['Выпекать 40 минут при 180 градусах.'], ['Teig kneten.', '40 Minuten backen.']].map(onlyBaking), [true, true, true, false]);
});

test('„10 – 15 Minuten“ bleibt auch in einem langen Absatz ganz', () => {
  assert.match(saetze(ohneKi('Zutaten:\n300 g Mehl\n150 g Butter\n1 Ei\n\nZubereitung:\nAlles verkneten und 10 – 15 Minuten ruhen lassen. Danach ausrollen und 20 – 25 Minuten backen.')).join(' '), /10 – 15 Minuten ruhen.*20 – 25 Minuten backen/);
});

test('Kopierte Tabellen: Menge, Einheit und Name auf eigenen Zeilen oder mit Tabulator', () => {
  const schritte = '\n\nZubereitung\nArbeitszeit ca. 10 Minuten\nMehl mit Milch verrühren.\nIn der Pfanne ausbacken.';
  const soll = ['300 g Mehl', '2 Eier', '500 ml Milch', '1 Prise Salz'];
  for (const liste of ['300 g\nMehl\n2\nEier\n500 ml\nMilch\n1 Prise\nSalz', 'Mehl\n300 g\nEier\n2\nMilch\n500 ml\nSalz\n1 Prise', 'Mehl\t300 g\nEier\t2\nMilch\t500 ml\nSalz\t1 Prise', '300\tg\tMehl\n2\t\tEier\n500\tml\tMilch\n1\tPrise\tSalz']) {
    const r = ohneKi(`Zutaten\n${liste}${schritte}`);
    assert.deepEqual([zeige(r), saetze(r)], [soll, ['Mehl mit Milch verrühren.', 'In der Pfanne ausbacken.']], liste);
  }
});

test('Schritt-Überschriften: „Schritt 1“ auf eigener Zeile gehört nicht zum Text', () => {
  assert.deepEqual(saetze(ohneKi('Zutaten:\n200 g Reis\n400 ml Wasser\n\nZubereitung:\nSchritt 1\nDen Reis waschen.\nIhn dann abtropfen lassen.\nSchritt 2\nMit dem Wasser 15 Minuten kochen.')), ['Den Reis waschen. Ihn dann abtropfen lassen.', 'Mit dem Wasser 15 Minuten kochen.']);
});

test('Portionen: „Zutaten für 3 Bleche“ sind keine 3 Portionen, „per serving: 30 g“ auch nicht', () => {
  assert.deepEqual(['Zimtsterne\nZutaten für 3 Bleche:\n300 g Mandeln\n2 Eiweiß', 'Bars\nIngredients:\n200 g oats\n2 eggs\nPer serving: 30 g carbs'].map((x) => servingsIn(readSource(x))), [[], []]);
});

test('Name des Gerichts: eine Anweisung ist kein Name', () => {
  assert.equal(titleIn(readSource('Heize den Ofen auf 200 °C vor.\n\nZutaten:\n4 Hähnchenkeulen\n2 EL Öl')), '');
  assert.equal(titleIn(readSource('One-Pot-Pasta in 15 Minuten\n\nZutaten:\n300 g Nudeln\n1 Zwiebel')), 'One-Pot-Pasta in 15 Minuten');
});

// Rezept-Blöcke, wie Seiten sie wirklich eintragen
const block = (ingredients, steps, text = '', lang = 'de') => recipeFromSource(pageSource({ text, recipe: { name: 'Test', ingredients, steps } }), lang);

test('Rezept-Block: Die erste Zutat vor einer Gruppen-Überschrift bleibt', () => {
  assert.deepEqual(mitGruppe(block(['1000 g Rindergulasch', 'Für die Soße:', '500 ml Rotwein', '2 EL Tomatenmark'], ['Fleisch anbraten.', 'Mit Rotwein ablöschen und 2 Stunden schmoren.'])), ['1000 g Rindergulasch', 'Für die Soße: 500 ml Rotwein', 'Für die Soße: 2 EL Tomatenmark']);
});

test('Rezept-Block: zerlegte Zutaten werden wieder zusammengesetzt', () => {
  const schritte = ['Свеклу варить 40 минут.', 'Добавить чеснок и соль.'];
  assert.deepEqual(mitGruppe(block(['Бульон', '(любой)', '—', '2 л', 'Свекла', '—', '400 г', 'Чеснок', '—', '2 зуб.', 'Соль', '—', 'по вкусу'], schritte, '', 'ru')), ['2 л Бульон (любой)', '400 г Свекла', '2 зуб. Чеснок', 'Соль (по вкусу)']);
  assert.deepEqual(mitGruppe(block(['Творог', '500 грамм', 'Яйцо', '1 шт.', 'Мука', '5-6 ст. ложек', '3-4 ст. л. - в тесто, остальное для панировки', 'Масло', '4 ст. ложки'], schritte, '', 'ru')), ['500 г Творог', '1 шт. Яйцо', '5–6 ст. л. Мука (3-4 ст. л. - в тесто, остальное для панировки)', '4 ст. л. Масло']);
});

test('Rezept-Block: Schritte zwischen den Zutaten, Gestaltungsregeln und Nummern in den Schritten', () => {
  const kuchen = block(['500 g Quark', '3 Eier', '100 g Zucker', 'Quark mit Eiern und Zucker in einer Schüssel glatt verrühren.', 'Die Masse in eine Form geben und 45 Minuten backen.'], []);
  assert.deepEqual([kuchen.ingredients.length, saetze(kuchen)], [3, ['Quark mit Eiern und Zucker in einer Schüssel glatt verrühren.', 'Die Masse in eine Form geben und 45 Minuten backen.']]);
  assert.deepEqual(saetze(block(['300 g Nudeln', '200 ml Sahne'], ['Nudeln kochen.', '.box a {', 'padding: 12px 8px;', '}', 'Sahne dazugeben und servieren.'])), ['Nudeln kochen.', 'Sahne dazugeben und servieren.']);
  assert.deepEqual(saetze(block(['400 g Kartoffeln', '4 Eier'], ['1 Kartoffeln kochen', 'Die Kartoffeln in Salzwasser 20 Minuten kochen.', '2 Eier kochen', 'Die Eier 10 Minuten kochen und abschrecken.', '3 Alles mischen', 'Alles in Würfel schneiden und vermengen.'])),
    ['Kartoffeln kochen. Die Kartoffeln in Salzwasser 20 Minuten kochen.', 'Eier kochen. Die Eier 10 Minuten kochen und abschrecken.', 'Alles mischen. Alles in Würfel schneiden und vermengen.']);
  assert.deepEqual(saetze(block(['200 г чечевицы', '1 луковица'], ['Шаг 1 Лук нарезать и обжарить. Шаг 2 Добавить чечевицу и воду. Шаг 3 Варить 20 минут.'], '', 'ru')), ['Лук нарезать и обжарить.', 'Добавить чечевицу и воду.', 'Варить 20 минут.']);
});

test('Rezept-Block mit Beschreibung statt Schritten: Die Schritte kommen aus dem Text der Seite', () => {
  const intro = 'Dieses Gulasch ist ein Klassiker aus Omas Küche und wärmt an kalten Tagen richtig gut durch.';
  const r = block(['500 g Rindfleisch', '2 Zwiebeln'], [intro], `${intro}\n## Zutaten\n500 g Rindfleisch\n2 Zwiebeln\n## Zubereitung\nZwiebeln würfeln und anbraten.\nFleisch dazugeben und scharf anbraten.\nMit Brühe ablöschen und 2 Stunden schmoren.\nMit Salz abschmecken und servieren.`);
  assert.deepEqual([r.steps.length, saetze(r)[0]], [4, 'Zwiebeln würfeln und anbraten.']);
});

test('Utensilien sind keine Zutaten', () => {
  assert.deepEqual(zeige(block(['800 g Kartoffeln', '300 ml Milch', 'Gratinform'], ['Kartoffeln hobeln und in die Form schichten.', 'Milch darüber gießen und 50 Minuten backen.'], '## Zutaten\n800 g Kartoffeln\n300 ml Milch\n## Utensilien\nGratinform\n## Zubereitung\nKartoffeln hobeln.')), ['800 g Kartoffeln', '300 ml Milch']);
});

test('Steht die Anleitung über der Zutatenliste, zählt sie trotzdem', () => {
  const r = recipeFromSource(pageSource({ text: '## So gehts\nTomaten waschen und in Scheiben schneiden.\nMozzarella abtropfen lassen und schneiden.\nAlles auf einem Teller anrichten und mit Öl beträufeln.\n## Zutaten\n4 Tomaten\n250 g Mozzarella\n2 EL Olivenöl\n1 Bund Basilikum' }));
  assert.deepEqual([r.ingredients.length, r.steps.length], [4, 3]);
});

test('Große und kaputte Texte halten die App nicht auf', () => {
  const lang = (s, n) => s.repeat(Math.ceil(n / s.length)).slice(0, n);
  for (const text of [lang('lorem ipsum dolor sit amet ', 20000), lang('1234567890', 20000), lang('300 g Mehl 2 Eier 1 TL Salz ', 20000), lang('300 g Mehl\nkneten und backen\n', 20000)]) {
    const start = performance.now();
    recipeFromSource(readSource(text));
    recipeFromSource(pageSource({ text }));
    assert.ok(performance.now() - start < 4000, `${text.slice(0, 20)}: ${Math.round(performance.now() - start)} ms`);
  }
});

// ---------- Kurze Anweisungen in allen Formen
const rolle = (text, wort) => readSource(text).lines.find((l) => l.text.includes(wort)).kind;

test('Kurze Anweisungen: „Hacke die Zwiebeln“, „Нарежь лук“, „Наріж огірки“ sind Schritte, auch ohne Überschrift', () => {
  const de = '500 g Zwiebeln\n200 g Speck\n1 Teig\n\nHacke die Zwiebeln.\nBrate den Speck an.\nMan verteilt alles auf dem Teig.';
  const ru = 'Огурцы 2 шт\nСметана 100 г\n\nНарежь огурцы кубиками.\nДобавь сметану.\nПеремешай.';
  const uk = 'Огірки 2 шт\nСметана 100 г\n\nНаріж огірки кубиками.\nДодай сметану.\nПеремішай все.';
  for (const [text, zutaten] of [[de, 3], [ru, 2], [uk, 2]]) assert.deepEqual(readSource(text).lines.map((l) => l.kind), [...Array(zutaten).fill('ingr'), 'step', 'step', 'step'], text);
});

test('Zutaten, die wie Kochwörter aussehen, bleiben Zutaten', () => {
  const liste = ['1 Packung Toast', '200 g Würze', '100 g brown sugar', '2 EL Reibekäse', '3 season salt', '500 g roast beef', '1 kg Schmorbraten', 'Gut salzen & pfeffern'];
  assert.deepEqual(readSource(`Zutaten:\n${liste.join('\n')}\n\nZubereitung:\nAlles kochen.`).lines.filter((l) => l.kind === 'ingr').length, liste.length);
});

test('Tipp in einer Zeile mitten in der Zutatenliste: Danach geht die Liste weiter', () => {
  const r = ohneKi('Zutaten:\n200 g Mehl\nTipp: Mit Dinkelmehl geht es auch.\n2 Eier\n100 g Zucker\n\nZubereitung:\n1. Alles verrühren.\n2. 40 Minuten backen.\n\nTipps:\n1. Nicht zu lange rühren.\n2. In der Form abkühlen lassen.');
  assert.deepEqual([zeige(r), saetze(r)], [['200 g Mehl', '2 Eier', '100 g Zucker'], ['Alles verrühren.', '40 Minuten backen.']]);
});

test('Schichtsalat: „1. Schicht: …“ unter der Zutatenliste sind Schritte', () => {
  const r = ohneKi('Zutaten:\n500 g Hähnchen\n1 Dose Mais\n200 g Mayonnaise\n\n1. Schicht: Salat\n2. Schicht: Hähnchen, Mais\n3. Schicht: Mayonnaise');
  assert.deepEqual([zeige(r), saetze(r)], [['500 g Hähnchen', '1 Dose Mais', '200 g Mayonnaise'], ['1. Schicht: Salat', '2. Schicht: Hähnchen, Mais', '3. Schicht: Mayonnaise']]);
  assert.deepEqual(saetze(ohneKi('Ингредиенты:\nМясо 300 г\nКартофель 2 шт\nПомидор 1 шт\n\n1 слой:\nкартофель\nмайонез\n2 слой:\nмясо\nлук\n\nЗапекать 40 минут.', 'ru')), ['1 слой: картофель, майонез', '2 слой: мясо, лук', 'Запекать 40 минут.']);
  assert.deepEqual(mitGruppe(ohneKi('1 слой:\n300 г мяса\n2 слой:\n200 г сыра\n\nВыпекать 40 минут.', 'ru')), ['1 слой: 300 г Мяса', '2 слой: 200 г Сыра']); // mit Mengen sind es Gruppen
});

test('Smileys stören nicht: „(oder mehr :D)“ behält die Klammer, „mischen :) Dann“ sind zwei Sätze', () => {
  const r = ohneKi('Zutaten:\n250 g Mehl\n1 TL Zucker (oder mehr :D)\n100 ml Milch\nAlles mischen :) Dann 20 Minuten backen :D');
  assert.deepEqual([r.ingredients[1].note, saetze(r)], ['oder mehr', ['Alles mischen. Dann 20 Minuten backen']]);
});

test('Gruppen: „Zutaten Dressing für 4 Portionen“ und „Außerdem“', () => {
  const r = ohneKi('Zutaten Dressing für 4 Portionen:\n3 EL Öl\n1 EL Essig\n\nAußerdem\n200 g Feldsalat\n50 g Walnüsse\n\nZubereitung:\nÖl und Essig verrühren.\nSalat waschen und anrichten.');
  assert.deepEqual(mitGruppe(r), ['Dressing: 3 EL Öl', 'Dressing: 1 EL Essig', 'Außerdem: 200 g Feldsalat', 'Außerdem: 50 g Walnüsse']);
});

test('Falsche Überschrift: „Zutaten:“ über den Anweisungen', () => {
  const r = ohneKi('Zutaten:\n300 g Nudeln\n200 ml Sahne\n1 Zwiebel\n\nZutaten:\nZwiebel würfeln und in Öl glasig dünsten.\nSahne dazugeben und 5 Minuten köcheln lassen.\nNudeln kochen und unterheben.');
  assert.deepEqual([r.ingredients.length, r.steps.length], [3, 3]);
});

test('Verlorene und falsche Zeilenumbrüche', () => {
  const r = ohneKi('One Pot Pasta      300 g Nudeln      2 EL Tomatenmark      200 ml Sahne      Alles in den Topf geben und 12 Minuten kochen.');
  assert.deepEqual([zeige(r), saetze(r)], [['300 g Nudeln', '2 EL Tomatenmark', '200 ml Sahne'], ['Alles in den Topf geben und 12 Minuten kochen.']]);
  const kartoffeln = (text) => saetze(ohneKi(`Zutaten:\n500 g Kartoffeln\n200 ml Sahne\n\n${text}`));
  assert.deepEqual(kartoffeln('Kartoffeln schälen.\nCa 45 min in den vorgeheizten Backofen\ngeben.'), ['Kartoffeln schälen.', 'Ca 45 min in den vorgeheizten Backofen geben.']);
  assert.deepEqual(kartoffeln('Die Kartoffeln in Würfel schnei- den und mit der Zwiebel- und Lauchbrühe kochen.\nHeiß servieren.'), ['Die Kartoffeln in Würfel schneiden und mit der Zwiebel- und Lauchbrühe kochen.', 'Heiß servieren.']);
});

test('Mehrere Zutaten in einer Zeile: „je 100 g“, „1 tsp each“, „Garnishes: …“', () => {
  assert.deepEqual(zeige(ohneKi('Zutaten:\nKarotten, Lauch und Sellerie - je 100 g\n1 TL je: Salz, Kümmel, Paprika (süß, scharf oder geräuchert)\n1 l Brühe\n\nAlles klein schneiden.\n20 Minuten kochen.')), ['100 g Karotten', '100 g Lauch', '100 g Sellerie', '1 TL Salz', '1 TL Kümmel', '1 TL Paprika', '1 l Brühe']);
  assert.deepEqual(mitGruppe(ohneKi('Ingredients:\n400 g rice noodles\n2 tbsp soy sauce\nGarnishes: cilantro, peanuts, lime wedges\n\nInstructions:\nCook the noodles.\nToss with the sauce and serve.', 'en')), ['400 g Rice noodles', '2 tbsp Soy sauce', 'Garnishes: Cilantro', 'Garnishes: Peanuts', 'Garnishes: Lime wedges']);
});

test('GROSSBUCHSTABEN werden ohne KI ruhig geschrieben', () => {
  const r = ohneKi('ZUTATEN\n250 G BUTTER - FAST FLÜSSIG\n450 G MEHL\n1 PACKUNG PUDDINGPULVER VANILLE\nPRISE SALZ\n2 EIER\n\nZUBEREITUNG\nAlles verkneten und 30 Minuten kalt stellen.\nBei 180 Grad 12 Minuten backen.');
  assert.deepEqual([zeige(r), r.ingredients[0].note], [['250 g Butter', '450 g Mehl', '1 Packung Puddingpulver Vanille', '1 Prise Salz', '2 Eier'], 'fast flüssig']);
});

test('Backform und Ausstecher sind keine Zutaten, eine Anweisung mit Mengen bleibt ganz', () => {
  const src = readSource('Für die Auflaufform (etwa 30 x 21 cm, Inhalt etwa 2,5 l)\n\nZutaten:\n500 g Kartoffeln\n200 ml Sahne\nrunder Ausstecher oder Linzer-Ausstecher\n\nKartoffeln schneiden.');
  assert.deepEqual([src.lines.filter((l) => l.kind === 'ingr').length, tinIn(src)], [2, 'Auflaufform 30 x 21 cm']);
  assert.deepEqual(saetze(ohneKi('Сир 500 г\nБорошно 200 г\nЯйця 2 шт\n\nЗмішати сир 500 г, цукор 3 ст. л., ванільний цукор 10 г та яйце 1 шт.\nВипікати 30 хв при 180 градусах.', 'ru')), ['Змішати сир 500 г, цукор 3 ст. л., ванільний цукор 10 г та яйце 1 шт.', 'Випікати 30 хв при 180 градусах.']);
});

test('Rezept-Block: Zwischentitel sind keine Schritte, „по 2 шт.“ gilt für beide, einzelne Zahlen gehören zur Zutat', () => {
  assert.deepEqual(saetze(block(['500 мл молока', '200 г муки', '1 яйцо'], ['Пошаговое приготовление тонких блинов на молоке, рецепт с фото:', 'Смешайте муку, молоко и яйцо.', 'Выпекайте блины 2 минуты с каждой стороны.'], '', 'ru')), ['Смешайте муку, молоко и яйцо.', 'Выпекайте блины 2 минуты с каждой стороны.']);
  assert.deepEqual(zeige(block(['Свекла, морковь - по 2 шт.', '200 г капусты'], ['Овощи отварить 40 минут.', 'Нарезать и смешать.'], '', 'ru')), ['2 шт. Свекла', '2 шт. Морковь', '200 г Капусты']);
  assert.deepEqual(zeige(block(['600', 'g Kalbfleisch, in Streifen', '2', 'EL Butter', '1 Zwiebel'], ['Fleisch in der Butter anbraten.', 'Zwiebel zugeben und 10 Minuten dünsten.'])), ['600 g Kalbfleisch', '2 EL Butter', '1 Zwiebel']);
});

test('Rezept-Block mit allen Rezepten einer Sammlung: Das erste zählt', () => {
  const zutaten = Array.from({ length: 6 }, (_, k) => ['1 kg Lamm', '1 kg Reis', '500 g Karotten', '3 Zwiebeln', '1 Knolle Knoblauch', '200 ml Öl', '2 TL Salz', `${k + 1} TL Kümmel`]).flat();
  const r = block(zutaten, ['Fleisch anbraten.', 'Reis zugeben und 40 Minuten garen. Guten Appetit', 'Fleisch noch einmal anders anbraten.', 'Reis dazu und 50 Minuten garen.']);
  assert.deepEqual([r.ingredients.length, r.steps.length], [8, 2]);
});

test('Ganze Seite: Menüs von Läden zählen nicht, Zutaten ohne Menge schon', () => {
  const seite = (text, lang) => recipeFromSource(pageSource({ text }), lang);
  const menue = Array.from({ length: 20 }, (_, i) => `Kasserollen - ${3 + i / 10} l`).join('\n');
  const reis = seite(`${menue}\nTöpfe\n## Zutaten\n1 kg Lammfleisch\n1 kg Reis\n500 g Karotten\n2 Zwiebeln\nSalz\n## Zubereitung\nFleisch würfeln und anbraten.\nZwiebeln und Karotten zugeben und 10 Minuten dünsten.\nReis und Wasser zugeben und 30 Minuten garen.`);
  assert.deepEqual([zeige(reis), reis.steps.length], [['1 kg Lammfleisch', '1 kg Reis', '500 g Karotten', '2 Zwiebeln', 'Salz'], 3]);
  const borschtsch = seite('## Інгредієнти\n2 л води\n500 г м’яса\n3 картоплини\nлавровий лист\nзелень кропу\n## Приготування\nМ’ясо варити 1 годину.\nДодати картоплю і варити 20 хвилин.\nПодавати із зеленню.', 'ru');
  assert.deepEqual([zeige(borschtsch).slice(3), borschtsch.steps.length], [['Лавровий лист', 'Зелень кропу'], 3]);
});

test('Namen in GROSSBUCHSTABEN werden ruhig geschrieben, Abkürzungen bleiben groß', () => {
  const ruhig = { 'KNUSPRIGE BBQ KARTOFFELN': 'Knusprige BBQ Kartoffeln', 'LOW CARB Pizza': 'Low Carb Pizza', 'TK SPINAT': 'TK Spinat', ÖL: 'Öl', СЫР: 'Сыр', 'Салат ОЛИВЬЕ': 'Салат оливье', 'Торт «МЕДОВИК»': 'Торт «Медовик»', 'Butter OR ghee': 'Butter or ghee' };
  Object.entries(ruhig).forEach(([laut, leise]) => assert.equal(calmName(laut), leise));
  ['BBQ Sauce', 'NY Cheesecake', 'XXL Burger', 'MSG', 'TK-Erbsen', 'Eier (Größe M)', 'ПП завтрак'].forEach((name) => assert.equal(calmName(name), name));
});

test('„in feine Streifen geschnitten“ wird auch ohne Komma zum Zusatz', () => {
  const r = ohneKi('Zutaten:\n1 Hähnchenbrust (180-200 g) in kleine Stücke geschnitten\n1 Zwiebel fein gehackt\n2 Karotten geschält und gewürfelt\n200 g Schinken in Würfeln\n100 g geriebener Käse\nSalz& Pfeffer\n\nZubereitung:\nAlles mischen und 10 Minuten kochen.');
  assert.deepEqual(r.ingredients.map((i) => [i.name, i.note]), [['Hähnchenbrust', '180-200 g, in kleine Stücke geschnitten'], ['Zwiebel', 'fein gehackt'], ['Karotten', 'geschält und gewürfelt'], ['Schinken', 'in Würfeln'], ['Geriebener Käse', ''], ['Salz & Pfeffer', '']]);
  const en = ohneKi('Ingredients:\n2 cloves garlic minced\n1/4 cup sun dried tomatoes drained and chopped\n200 g pasta\n\nInstructions:\nCook the pasta for 10 minutes.\nAdd the garlic and tomatoes.', 'en');
  assert.deepEqual(en.ingredients.map((i) => [i.name, i.note]), [['Garlic', 'minced'], ['Sun dried tomatoes', 'drained and chopped'], ['Pasta', '']]);
});

test('Große Zahlen ohne Einheit sind Gramm, die Tilde heißt „ungefähr“', () => {
  const r = ohneKi('Запеканка с картошкой\nИнгредиенты\nКартофель - 700\nМясо - 630\nЛук - 170\nМайонез ~ 100\nЯйца - 2\nСоль по вкусу', 'ru');
  assert.deepEqual([zeige(r), r.ingredients[3].about], [['700 г Картофель', '630 г Мясо', '170 г Лук', '100 г Майонез', '2 Яйца', 'Соль'], true]);
  assert.deepEqual(zeige(ohneKi('Zutaten:\n200 g Mehl\n100 ml Milch\n200 Cocktailtomaten\n\nMischen und 10 Minuten backen.')), ['200 g Mehl', '100 ml Milch', '200 Cocktailtomaten']);
});

test('„Sooo, ihr braucht:“ ist die Zutatenliste, „Guten Appetit!“ nimmt den letzten Schritt nicht mit', () => {
  const r = ohneKi('Süßkartoffeln aus dem Airfryer\n\nSooo, ihr braucht:\nSüßkartoffeln\nÖl\nSalz\n\nKartoffeln waschen und einstechen. Ölen und salzen.\n35 bis 45 Minuten bei 180° garen.\nKartoffeln aufschneiden und füllen. Guten Appetit!');
  assert.deepEqual([zeige(r), saetze(r)], [['Süßkartoffeln', 'Öl', 'Salz'], ['Kartoffeln waschen und einstechen. Ölen und salzen.', '35 bis 45 Minuten bei 180° garen.', 'Kartoffeln aufschneiden und füllen.']]);
  assert.deepEqual(saetze(ohneKi('Zutaten:\n4 Eier\n1 EL Öl\n\n3️⃣Die Eier verrühren.\n4️⃣5️Die Frittata 10 Minuten braten und servieren.')), ['Die Eier verrühren.', 'Die Frittata 10 Minuten braten und servieren.']);
});

test('Nährwerte ohne Überschrift sind keine Zutaten, „Fett 50 g“ in der Zutatenliste schon', () => {
  const r = ohneKi('Chicken and rice\n2 lbs ground chicken\n1/2 cup soy sauce\n3 tsp ginger\n1. Brown the chicken on medium heat.\n2. Add the sauce and simmer for 15 minutes.\nMakes 4 meals\n1 meal 450 calories\nFat 4g\nCarbs 37g\nProtein 53g', 'en');
  assert.deepEqual([r.ingredients.map((i) => i.name), r.steps.length], [['Ground chicken', 'Soy sauce', 'Ginger'], 2]);
  assert.deepEqual(zeige(ohneKi('Zutaten:\nZucker 100 g\nFett 50 g\nSalz 5 g\nMehl 300 g\n\nAlles verkneten und 30 Minuten backen.')), ['100 g Zucker', '50 g Fett', '5 g Salz', '300 g Mehl']);
});

test('„Note: …“ mitten im Rezept: Die nächste Gruppe gehört wieder zu den Zutaten', () => {
  const r = ohneKi('Ingredients\nFor the Chicken:\n• 600g chicken breast\n• 1 tsp cumin\n- Cook on medium heat for 3 mins each side\nFor the Sauce:\n• 80g avocado\n• 120g Greek yogurt\nNote: You will only use a small amount (20g) per serving\nFor the Rice:\n• 200g basmati rice\n• 50g tomato paste\nFor the Sides:\n• 120g sweetcorn', 'en');
  assert.deepEqual([mitGruppe(r).slice(4), r.tips], [['For the Rice: 200 g Basmati rice', 'For the Rice: 50 g Tomato paste', 'For the Sides: 120 g Sweetcorn'], ['You will only use a small amount (20g) per serving']]);
});

test('Ohne „Zutaten:“ ist die Aufzählung über „Anleitung:“ die Zutatenliste', () => {
  const r = ohneKi('So macht man veganes Rührei! Ganz einfach. Rezept:\n- 200 g Naturtofu\n(Alternativ: 150 g Naturtofu und 150 g Seidentofu. Dann könnt ihr den Joghurt weglassen.)\n- etwas Kurkuma oder mildes Currypulver\n- Zwiebelpulver (optional)\nAnleitung:\nTofu zerdrücken und in der Pfanne mit etwas Öl anbraten.\nKurkuma unterrühren und servieren.');
  assert.deepEqual([r.ingredients.map((i) => [i.name, i.note]), r.steps.length, r.tips], [[['Naturtofu', ''], ['Kurkuma oder mildes Currypulver', 'etwas'], ['Zwiebelpulver', 'optional']], 2, ['Alternativ: 150 g Naturtofu und 150 g Seidentofu. Dann könnt ihr den Joghurt weglassen.']]);
});

test('Lange Aufzählung in einer Zeile, auch mit einem langen Zusatz in Klammern', () => {
  const r = ohneKi('Ingredients:\n- 600g chicken breast\n- 1 Tsp Onion Powder, 1 Tsp Thyme, 2 Tsp Paprika , 1.5 Tsp Chilli Powder (add more or less chilli powder to suit your own liking)\n\nCook for 10 minutes.\nServe with rice.', 'en');
  assert.deepEqual([zeige(r), r.ingredients[4].note], [['600 g Chicken breast', '1 tsp Onion Powder', '1 tsp Thyme', '2 tsp Paprika', '1.5 tsp Chilli Powder'], 'add more or less chilli powder to suit your own liking']);
});

test('Der Zweck steht im Zusatz: „Butter zum Einfetten“, nicht aber bei „Gewürz für Hähnchen“', () => {
  const r = ohneKi('Zutaten:\n500 g Mehl zzgl. etwas mehr zum Bearbeiten\n2 EL Butter zum Einfetten\nEtwas Butter, Salz und Pfeffer zum Schichten\n1 EL Gewürzmischung für Hähnchen\nSalz, Pfeffer aus der Mühle\n\nAlles mischen und 10 Minuten backen.');
  assert.deepEqual(r.ingredients.map((i) => [i.name, i.note]), [['Mehl', 'zzgl. etwas mehr zum Bearbeiten'], ['Butter', 'zum Einfetten'], ['Butter', 'etwas, zum Schichten'], ['Salz', 'zum Schichten'], ['Pfeffer', 'zum Schichten'], ['Gewürzmischung für Hähnchen', ''], ['Salz', ''], ['Pfeffer', 'aus der Mühle']]);
});

test('Kapitelmarken, Selbstvorstellung, Punkte und der Name des nächsten Rezepts gehören nicht ins Rezept', () => {
  assert.equal(ohneKi('Pizzaschnecken selber machen!\n0:19 Hefeteig\n0:48 Füllung\n1:04 Schnecken formen\n2:10 Backen'), null);
  const r = ohneKi('1.) Blumenkohl-Snack\nZutaten:\n1 Blumenkohl\n200 g Käse\n2 Eier\n\nBlumenkohl reiben und mit Käse und Eiern mischen.\nBei 180 °C für 20 Minuten backen.\n\n2.) Käse-Schinken-Stangen\nZutaten:\n1 Rolle Blätterteig\n100 g Schinken\n\nTeig belegen und backen.');
  assert.deepEqual([zeige(r), r.steps.length], [['1 Blumenkohl', '200 g Käse', '2 Eier'], 2]);
  const p = ohneKi('Zutaten:\n1 kg Kartoffeln\n200 ml Sahne\n\nKartoffeln schneiden und mit der Sahne 50 Minuten backen.\n\nFür alle Nutzer:\n100 g Gratin entsprechen\n2,1 Miracle-Punkten\nMein lieber Vater, Küchenmeister und Gastronom, führte über 35 Jahre zusammen mit meiner Mutter einen Gasthof, in dem ich als Kind viel gelernt habe.');
  assert.deepEqual([zeige(p), p.steps.length], [['1 kg Kartoffeln', '200 ml Sahne'], 1]);
});

test('Nur Namen unter „Zutaten“ ergeben ein unvollständiges Rezept, kein „nichts gefunden“', () => {
  const r = ohneKi('Мясо по-французски\nИнгредиенты:\nМясо\nКартофель\nЛук\nГрибы\nПомидоры\nСыр\nМайонез', 'ru');
  assert.deepEqual([r.ingredients.length, r.steps.length], [7, 0]);
});

test('Name und Menge stehen in getrennten Einträgen der Seite', () => {
  const r = block(['Zwiebel', '1 Stück, mittelgroß', 'Knoblauch', '2 Zehe, gepresst', 'Lorbeer', '2 Blatt/Blätter', 'Rotkohl', '1/2 Kopf, mittel'], ['Zwiebel und Knoblauch anbraten.', 'Rotkohl zugeben und 60 Minuten schmoren.']);
  assert.deepEqual(r.ingredients.map((i) => [i.amount, i.unit, i.name, i.note]), [[1, 'Stück', 'Zwiebel', 'mittelgroß'], [2, 'Zehe', 'Knoblauch', 'gepresst'], [2, 'Blatt', 'Lorbeer', ''], [0.5, 'Kopf', 'Rotkohl', 'mittel']]);
});

test('Name des Gerichts aus Sätzen: „So macht man …“, „Heute kochen wir …“, „Save this … recipe“', () => {
  const titel = (kopf, fuss = '') => titleIn(readSource(`${kopf}\nZutaten:\n500 g Mehl\n2 Eier\n100 ml Milch\n\nAlles verrühren und 20 Minuten backen.\n${fuss}`));
  assert.equal(titel('👩‍🍳So macht man Veganes Rührei! 🍳 Ganz einfach ✅'), 'Veganes Rührei');
  assert.equal(titel('Heute kochen wir ein klassisches Gulasch'), 'Klassisches Gulasch');
  assert.equal(titel('⇩ Full Recipe 🍗 ⇩', 'Save this Chicken Katsu Meal Prep recipe to make for later!'), 'Chicken Katsu Meal Prep');
  assert.equal(titel('Auf Wunsch meiner Kleinsten gab’s heute Linseneintopf'), 'Linseneintopf');
  assert.equal(titel('1.) Blumenkohl-Snack'), 'Blumenkohl-Snack');
});

test('Portionen: „Rezept (ca. 20 Stück)“ und „Für 8 Brötchen benötigst du:“, aber nicht „für 1 Gratin“', () => {
  const zahl = (kopf) => servingsIn(readSource(`${kopf}\n500 g Mehl\n2 Eier\n100 ml Milch\n\nAlles verrühren und 20 Minuten backen.`));
  assert.deepEqual([zahl('Rezept (ca. 20 Stück):'), zahl('Für 8 Brötchen benötigst du:'), zahl('Rezept für 1 Gratin')], [[20], [8], []]);
});

test('Türkische Vorlagen: „ö“ und „ü“ machen daraus keinen deutschen Text', () => {
  const src = readSource('Malzemeler:\n6 patlıcan\n2 soğan\n300 gram kıyma\n3 domates\n1 kaşık salça\n\nYapılışı:\nPatlıcanları pijamalı şekilde soyun.\nBu esnada kıymayı az yağda soğanla birlikte kavurun.\nÜzerine ince kıyılmış maydanoz serpin ve 20 dakika pişirin.');
  const namen = (list) => list.map((name) => ({ name }));
  assert.equal(languageOf(src, { language: 'tr', ingredients: namen(['Auberginen', 'Zwiebeln', 'Hackfleisch']) }, 'de'), 'tr');
  assert.equal(languageOf(src, { language: 'de', ingredients: namen(['Auberginen', 'Zwiebeln', 'Hackfleisch']) }, 'de'), '');
  // Eine reine Zutatenliste auf Englisch erkennt man an den Wörtern, auch wenn die KI die Sprache ihrer Antwort nennt
  const list = readSource('Ingredients:\n2 cups flour\n1 tsp salt\n3 eggs\n200 ml milk\n1 tbsp sugar');
  assert.equal(languageOf(list, { language: 'de', ingredients: namen(['Mehl', 'Salz', 'Eier', 'Milch', 'Zucker']) }, 'de'), 'en');
});

test('Rezept-Block: „Wie macht man Gulasch?“ über dem ersten Schritt macht ihn nicht zum Hinweis', () => {
  const steps = ['Zwiebeln in Öl anbraten.', 'Fleisch zugeben und 90 Minuten schmoren.', 'Zu lange Stücke werden trocken, darum klein schneiden.'];
  const r = block(['1 kg Rindfleisch', '4 Zwiebeln', '2 EL Öl'], steps, `## Zutaten\n1 kg Rindfleisch\n4 Zwiebeln\n2 EL Öl\n## Wie macht man Gulasch?\n${steps[0]}\n${steps[1]}\nWarum wird Gulasch trocken?\n${steps[2]}`);
  assert.deepEqual([saetze(r), r.tips], [steps.slice(0, 2), [steps[2]]]);
});

test('Mehrere Rezepte in einer Vorlage: Das übernommene heißt wie über seinen Zutaten', () => {
  const zwei = ohneKi('5 Snacks für die Party\n\n1.) Blumenkohl-Snack\nZutaten:\n1 Blumenkohl\n200 g Käse\n2 Eier\n1 TL Oregano\n\nBlumenkohl reiben und alles mischen.\n25 Minuten backen.\n\n2.) Käse-Stangen\nZutaten:\n1 Rolle Blätterteig\n100 g Cheddar\n50 g Zucker\n8 Scheiben Bacon\n\nTeig belegen und in Streifen schneiden.\n20 Minuten backen.');
  assert.deepEqual([zwei.others, zwei.dish, zwei.ingredients.length], [1, 'Blumenkohl-Snack', 4]);
  assert.equal(ohneKi('2 schnelle Auflauf-Rezepte\nZutaten, Rosenkohl-Auflauf\n600 g Rosenkohl\n100 g Bacon\n3 Eier\n200 ml Milch\n\nAlles mischen und 40 Minuten backen.\n\nZutaten, Tortellini-Auflauf\n500 g Tortellini\n250 g Tomaten\n125 g Mozzarella\n200 ml Sahne\n\nAlles mischen und 25 Minuten backen.').dish, 'Rosenkohl-Auflauf');
  // Dasselbe Rezept in zwei Sprachen ist eines
  const gleich = ohneKi('Lachsnudeln\nZutaten:\n250 g Nudeln\n300 g Lachs\n150 g Frischkäse\n200 ml Milch\n\nNudeln kochen und mit dem Lachs mischen.\n\nMalzemeler:\n250 g makarna\n300 g somon\n150 g krem peynir\n200 ml süt\n\nMakarnayı haşlayın ve somonla karıştırın.');
  assert.deepEqual([gleich.others, gleich.dish], [0, '']);
});

test('Zweisprachiger Beitrag, Anweisungen zwischen den Zutaten: Die Fassung in der Sprache der App zählt', () => {
  const src = readSource(`SMOKY BEAN STEW 🍲
So good for cold days!
RECIPE (4 servings, 30min prep time):
-1 onion
-3 cloves garlic
Fry in oil 3-4mins
-2 Tbsp tomato paste
-1 can (400ml) coconut milk
Stir and let it simmer 5-10mins
-400g beans
-salt to taste
Add and heat through until soft

RAUCHIGER BOHNENTOPF 🍲
So gut an kalten Tagen!
REZEPT (4 Portionen, 30min Zubereitungszeit):
-1 Zwiebel
-3 Zehen Knoblauch
In Öl 3-4min anbraten
-2 El Tomatenmark
-1 Dose (400ml) Kokosmilch
Verrühren und 5-10min köcheln
-400g Bohnen
-Salz nach Geschmack
Dazugeben und erhitzen, bis sie weich sind`);
  const r = recipeFromSource(src, 'de');
  assert.deepEqual([r.dish, servingsIn(src), stepsBetween(src)], ['Rauchiger Bohnentopf', [4], true]);
  assert.deepEqual(r.ingredients.map((i) => i.name), ['Zwiebel', 'Knoblauch', 'Tomatenmark', 'Kokosmilch', 'Bohnen', 'Salz']);
  assert.deepEqual(saetze(r), ['Zwiebel, Knoblauch: In Öl 3-4 min anbraten', 'Tomatenmark, Kokosmilch: Verrühren und 5-10 min köcheln', 'Bohnen, Salz: Dazugeben und erhitzen, bis sie weich sind']);
  assert.equal(stepsBetween(readSource(PASTA)), false);
});

test('Überschriften, wie sie in kurzen Beiträgen stehen: „Rezept (3-4 Portionen, …)“, „SAUCE“, „To make the tofu;“', () => {
  const r = ohneKi('Curry für jeden Tag\nRezept (3-4 Portionen, je nach Beilage)\n1 Zwiebel\n200 g Linsen\n400 ml Kokosmilch\nOptional: 2 Limettenblätter ( hab ich mal im Laden um die Ecke gekauft, geben eine schöne Note und kommen nach dem Kochen wieder raus)\nAlles 20 Minuten köcheln.');
  assert.deepEqual(r.ingredients.map((i) => [i.amount, i.name]), [[1, 'Zwiebel'], [200, 'Linsen'], [400, 'Kokosmilch'], [2, 'Limettenblätter']]);
  const en = readSource('INGREDIENTS:\n1 lb potatoes\n1 tbsp butter\n1 + 1/2 tsp salt\nSAUCE\n1/2 cup mayo\n2 tbsp chili paste\nTo top\n1 handful chives\nToasted sesame seeds\n\nTo make the potatoes;\nBoil the potatoes for 15 minutes.\nMix with the butter.\nTo serve;\nDrizzle with the sauce.\n7️⃣ Enjoy!');
  const e = recipeFromSource(en, 'en');
  assert.deepEqual(e.ingredients.map((i) => i.group), ['', '', '', 'SAUCE', 'SAUCE', 'To top', 'To top']);
  assert.deepEqual([e.ingredients[2].amount, saetze(e)], [1.5, ['Boil the potatoes for 15 minutes.', 'Mix with the butter.', 'Drizzle with the sauce.']]);
});

test('Lange Zeile in einer Aufzählung, Zutat hinter „+“, lauter Gewürze ohne Menge', () => {
  const pt = ohneKi('Ingredientes:\n* 500 g de filé de peito de frango cru cortado em cubos bem médios\n* 40 g de amido\n* 60 ml de água\n\nModo de preparo:\nMisture tudo e asse por 20 minutos.');
  assert.deepEqual(pt.ingredients.map((i) => i.amount), [500, 40, 60]);
  const ru = recipeFromSource(readSource('Ингредиенты:\nТыква 1,2-1,5 кг, лук 1 головка, шампиньоны 200 г, 10 г сальсы (можно заменить на соль)+масло оливковое 20 мл.\nСоль, перец и раст. масло\nКак готовить?\n1 Из тыквы вырезать мякоть и нарезать её кубиками.\n2 На масле обжарить лук 5 минут.\nБУДЕТЕ ГОТОВИТЬ?\nЭто классный подарок для тех, кто любит готовить! Скидка 10%.'), 'ru');
  assert.deepEqual(ru.ingredients.map((i) => [i.amount, i.name]), [[1.2, 'Тыква'], [1, 'Лук'], [200, 'Шампиньоны'], [10, 'Сальсы'], [20, 'Масло оливковое'], [0, 'Соль'], [0, 'Перец'], [0, 'Раст. масло']]);
  assert.deepEqual(saetze(ru), ['Из тыквы вырезать мякоть и нарезать её кубиками.', 'На масле обжарить лук 5 минут.']);
  const de = ohneKi('Zutaten:\n300 g Hackfleisch\n1 Zwiebel\nSalz, Pfeffer, Paprika nach Geschmack\nZubereitung:\nAlles 10 Minuten anbraten.');
  assert.deepEqual(de.ingredients.slice(2).map((i) => [i.name, i.note]), [['Salz', 'nach Geschmack'], ['Pfeffer', 'nach Geschmack'], ['Paprika', 'nach Geschmack']]);
});

test('Name des Gerichts aus kurzen Beiträgen: Bilder im Namen, Hashtags, „These … will …“, keine Bitten', () => {
  const titel = (kopf, fuss = '') => titleIn(readSource(`${kopf}\nZutaten:\n500 g Kartoffeln\n2 Eier\n100 ml Milch\n\nAlles verrühren und 20 Minuten backen.\n${fuss}`));
  assert.equal(titel('Куриные ножки 🍗 в тыкве с трюфелем\nЯ всегда говорю, что еда может быть простой!'), 'Куриные ножки в тыкве с трюфелем');
  assert.equal(titel('Ein Augenschmaus sind diese Schoko Krüstchen. 😋 Die bekommt jeder hin.', '#plätzchen #backen'), 'Schoko Krüstchen');
  assert.equal(titel('#ad These crispy chili smash potatoes will make you question everything 😋', '#ad'), 'Crispy chili smash potatoes');
  assert.equal(titel('Мои любимые рецепты такие: минимум времени и максимум вкуса! Например, картошка-гармошка.', '#картошкагармошка #рецепты'), 'Картошка-гармошка');
  assert.equal(titel('Мальчишки и девчонки, я нашла идеальный рецепт!', '#carrotcake #морковныйторт #морковныйтортрецепт'), 'Морковный торт');
  assert.equal(titel('Очень вкусные и лёгкие в приготовлении сырники с изюмом'), 'Сырники с изюмом');
  assert.equal(titel('Good for busy days ✨\nServes 4', '#ofenkartoffelauflauf'), 'Ofenkartoffelauflauf');
  assert.equal(titel('Pesto Salmon and Potatoes with @firma! 🤤'), 'Pesto Salmon and Potatoes');
});

test('Alles in einer Zeile, der Name steht vor der Menge: Jede Menge bleibt bei ihrer Zutat', () => {
  const zeilen = (text) => zeige(ohneKi(text));
  // Der Anfang hat noch Umbrüche, der Rest steht in einer Zeile (so liefert es Facebook)
  const kohl = ohneKi('Kohl-Sandwich!\n\nZutaten:\nKohl- 1 kg\nSalz - 10 g\nKarotte - 1 Stück Joghurt - 50 g Salz - 10 g schwarzer Pfeffer - 5 g Tablettgröße 20 x 25 cm IM BACKOFEN 180 °C/1 STUNDE');
  assert.deepEqual(zeige(kohl), ['1 kg Kohl', '10 g Salz', '1 Stück Karotte', '50 g Joghurt', '10 g Salz', '5 g Schwarzer Pfeffer']);
  assert.deepEqual(saetze(kohl), ['Tablettgröße 20 x 25 cm IM BACKOFEN 180 °C/1 STUNDE']);
  const brot = ohneKi('Brot in der Tüte! Zutaten: Mehl - 500 g Wasser - 250 ml Hefe - 8 g AUFGEHEN LASSEN 45 Minuten Schinken - 200 g Käse - 150 g Backbeutel - 1 Stück 35 min aufgehen lassen.');
  assert.deepEqual(zeige(brot), ['500 g Mehl', '250 ml Wasser', '8 g Hefe', '200 g Schinken', '150 g Käse', '1 Stück Backbeutel']);
  const pirog = recipeFromSource(readSource('Пирог «Три стакана»\nРецепт:\nМанка 1 стакан (160 гр)\nМука 1 стакан (130 гр)\nМасло сливочное 30 гр Молоко 1 стакан (200 мл) Лимонный сок 2-3 ст. ложки Изюм по желанию Орехи 80 гр Выпекать в духовке при 180°С 45 минут'), 'ru');
  assert.deepEqual(zeige(pirog), ['1 стакан Манка', '1 стакан Мука', '30 г Масло сливочное', '1 стакан Молоко', '2–3 ст. л. Лимонный сок', 'Изюм', '80 г Орехи']);
  assert.deepEqual(saetze(pirog), ['Выпекать в духовке при 180°С 45 минут']);
  // Steht die Menge davor, bleibt es dabei
  assert.deepEqual(zeilen('Pfannkuchen\nZutaten: Teig 250 g Mehl 500 ml Milch 3 Eier Salz\nZubereitung: Alles verrühren und 3 Minuten braten.'), ['250 g Mehl', '500 ml Milch', '3 Eier', 'Salz']);
  // Mal davor, mal dahinter, durch Kommas getrennt
  assert.deepEqual(zeige(recipeFromSource(readSource('Кексы Рецепт: 1 стакан муки, пол стакана сахара, 2 яйца, сливочное масло 200 гр., ванильный сахар 1 пачка (8-10 гр.), чайная ложка разрыхлителя. Приятного аппетита! 🥧'), 'ru')), ['1 стакан Муки', '0.5 стакана Сахара', '2 Яйца', '200 г Сливочное масло', '1 пачка Ванильный сахар', '1 ч. л. Разрыхлителя']);
});

test('Hinter der letzten Zutat geht der Text ohne Punkt weiter: Anweisung, Gruß, Link, Bild', () => {
  const en = recipeFromSource(readSource('INGREDIENTS\n125g butter melted\n2 eggs\n1 teaspoon of vanilla 6 crushed oreos 50 g of hazelnut chocolate chopped Mix all the ingredients in a bowl until combined. Bake for 30 min on 170 degrees Celsius.'), 'en');
  assert.deepEqual(zeige(en).slice(2), ['1 tsp Vanilla', '6 Crushed oreos', '50 g Hazelnut chocolate']);
  assert.deepEqual(saetze(en), ['Mix all the ingredients in a bowl until combined. Bake for 30 min on 170 degrees Celsius.']);
  const punkte = recipeFromSource(readSource('Ingredients\n• 1/2 cup butter\n• 2 cups flour • 2 1/2 cups of fresh blueberries\ufffc, washed and dry • 2 tablespoons sugar (we use the raw brand)\ufffc ➡️⁉️ Did you try this recipe? ➡️ please share this!'), 'en');
  assert.deepEqual(punkte.ingredients.map((i) => [i.name, i.note]), [['Butter', ''], ['Flour', ''], ['Fresh blueberries', 'washed and dry'], ['Sugar', 'we use the raw brand']]);
  const ru = recipeFromSource(readSource('Ингредиенты:\nБананы - 2 шт.\nСахар - 50 г.\nРазрыхлитель - 7 г. Соль - щепотка https://kurz.example/1\n1 ч.л Дрожжи\nРаст.масло немного Тёплая вода 550 мл Приятного аппетита!'), 'ru');
  assert.deepEqual(ru.ingredients.map((i) => [i.amount, i.name, i.note]), [[2, 'Бананы', ''], [50, 'Сахар', ''], [7, 'Разрыхлитель', ''], [1, 'Соль', ''], [1, 'Дрожжи', ''], [0, 'Раст.масло', 'немного'], [550, 'Тёплая вода', '']]);
  // Eine Zeile, die nur aus einem unsichtbaren Zeichen bestand
  assert.deepEqual(saetze(recipeFromSource(readSource('Ладно, держи рецепт. \u2800 Мука — стакан\nСахар — ст. ложка с горкой\nЯйцо — 1 шт.\nМасло — две ст. ложки \u2800 Взбиваешь яйца с сахаром и жаришь 5 минут.'), 'ru')), ['Взбиваешь яйца с сахаром и жаришь 5 минут.']);
});

test('Aufzählung mit Punkten oder Strichen in einer einzigen Zeile, Trennzeichen direkt am Wort', () => {
  assert.deepEqual(zeige(ohneKi('Ингредиенты: • Творог — 500 г • Яйцо — 1 шт. • Мука — 60 г • Сахар — 2 ст. л. Этот рецепт подойдёт всем на завтрак.', 'ru')), ['500 г Творог', '1 шт. Яйцо', '60 г Мука', '2 ст. л. Сахар']);
  assert.deepEqual(zeige(ohneKi('Состав: 250г - творога 2 - яйца 60г - сметаны 30г - сахара', 'ru')).slice(0, 3), ['250 г Творога', '2 Яйца', '60 г Сметаны']);
  const gans = ohneKi('Gans mit KlößenZutaten für 4 Personen:- 1 Gans- 2 Äpfel- 3 Zwiebeln- 500 ml Brühe\nZubereitung: Die Gans 3 Stunden braten.');
  assert.deepEqual([zeige(gans), saetze(gans)], [['1 Gans', '2 Äpfel', '3 Zwiebeln', '500 ml Brühe'], ['Die Gans 3 Stunden braten.']]);
});

test('Zweite Liste: „Начинка:“ unter den Schritten vom Teig, oder nur im Text der Seite', () => {
  const r = recipeFromSource(readSource('Капустный пирог\nТесто:\n250 мл кефира\n300 г муки\n2 яйца\nСмешать кефир с яйцами, добавить муку.\nНачинка:\n500 г капусты\n1 луковица\nКапусту тушить 15 минут.\nСЕКРЕТЫ ВКУСНОГО ПИРОГА:\nКапусту нужно хорошо отжать.'), 'ru');
  assert.deepEqual(r.ingredients.map((i) => i.group), ['Тесто', 'Тесто', 'Тесто', 'Начинка', 'Начинка']);
  assert.deepEqual([r.steps.length, r.tips], [2, ['Капусту нужно хорошо отжать.']]);
  const seite = block(['300 г муки', '100 г масла'], ['Замесить тесто.', 'Выпекать 40 минут.'], 'Ингредиенты для теста\n300 г муки\n100 г масла\nИнгредиенты для начинки\n500 г капусты\n2 яйца\nПриготовление\nЗамесить тесто.\nВыпекать 40 минут.', 'ru');
  assert.deepEqual(seite.ingredients.map((i) => `${i.group}: ${i.name}`), ['Для теста: Муки', 'Для теста: Масла', 'Для начинки: Капусты', 'Для начинки: Яйца']);
});

test('Seiten, deren Rezept nur in der Kurzbeschreibung steht, und Zähler, Daten und Anreißer daneben', () => {
  const text = 'Сырники\nПросмотров: 12 345\n2 года назад\n15 января 2024\n10 классных способов приготовить курицу\nВойти';
  const r = recipeFromSource(pageSource({ text, title: 'Сырники - смотреть видео онлайн бесплатно', summary: 'Сырники из творога\nИнгредиенты:\nТворог — 500 г\nЯйцо — 1 шт.\nМука — 60 г\nПриготовление:\nТворог размять вилкой и смешать с яйцом.\nДобавить муку, сформировать сырники и обжарить их на сковороде по 3 минуты с каждой стороны до золотистого цвета.\nПодавать горячими.' }), 'ru');
  assert.deepEqual([zeige(r), r.steps.length], [['500 г Творог', '1 шт. Яйцо', '60 г Мука'], 3]);
  for (const x of ['12 345 просмотров', '2 года назад', '1.234 Aufrufe', 'Gefällt 31.128 Mal']) assert.equal(rolle(`Suppe\n${x}\nZutaten:\n2 Eier\n100 g Mehl`, x), 'noise', x);
});

test('Umlaute aus zwei Zeichen, „Zubereitung“ mit dem Namen dahinter und Schritte ohne Punkt hinter der Nummer', () => {
  assert.deepEqual(zeige(ohneKi('Zutaten:\n2 Esslöffel Öl\n3 Äpfel\n1 Prise Salz'.normalize('NFD'))), ['2 EL Öl', '3 Äpfel', '1 Prise Salz']);
  const src = readSource('Pfeffi-Kuchen oder\nWaldmeister-Kuchen\nZutaten für\n10 Personen\nPfeffi-Kuchen für Erwachsene\nTeig:\n4 Eier\n200 g Zucker\nPfeffi-Creme:\n400 ml Milch\nRezept Zubereitung Pfeffi-Kuchen für Erwachsene\n1 Eier mit Zucker dickcremig schlagen. Auf einem Blech backen.\n2 Aus Milch einen Pudding kochen.\n3 Backzeit: 10 - 15 Minuten bei 180 °C');
  const r = recipeFromSource(src, 'de');
  assert.deepEqual([titleIn(src), servingsIn(src), r.ingredients.map((i) => i.name)], ['Pfeffi-Kuchen', [10], ['Eier', 'Zucker', 'Milch']]);
  assert.deepEqual(saetze(r), ['Eier mit Zucker dickcremig schlagen. Auf einem Blech backen.', 'Aus Milch einen Pudding kochen.', 'Backzeit: 10 - 15 Minuten bei 180 °C']);
});

test('Das Fleisch steht nur in der Überschrift, darüber oder in einem Satz: Es fehlt trotzdem nicht', () => {
  const zeilen = (text) => zeige(ohneKi(text));
  assert.deepEqual(zeilen('Hähnchenaufschnitt\nZutaten für 1 kg Hähnchenbrust📝\n👉2 TL Salz\n👉3 EL Sojasoße\nZubereitung\n1. Hähnchenbrust in einen Beutel legen.\n2. Bei 160°C 40 Minuten garen.'), ['1 kg Hähnchenbrust', '2 TL Salz', '3 EL Sojasoße']);
  assert.deepEqual(zeilen('Zutaten für 1 kg Hähnchenbrust\n1 kg Hähnchenbrust\n2 TL Salz\n3 EL Sojasoße'), ['1 kg Hähnchenbrust', '2 TL Salz', '3 EL Sojasoße']); // steht schon in der Liste
  assert.deepEqual(zeilen('Zutaten für 1 kg Brot\n700 g Mehl\n400 ml Wasser\n10 g Salz'), ['700 g Mehl', '400 ml Wasser', '10 g Salz']); // so viel wird es
  const huhn = ohneKi('Ganzes Huhn aus dem Airfryer.\n\n1,5 kg Huhn\n\nZutaten für die Marinade:\n5 EL Olivenöl\n2 TL Paprikapulver\n\n1. Mische die Marinade und bestreiche das Huhn.\n2. Bei 160 Grad 55 Minuten garen.');
  assert.deepEqual(huhn.ingredients.map((i) => [i.group, i.amount, i.name]), [['', 1.5, 'Huhn'], ['Für die Marinade', 5, 'Olivenöl'], ['Für die Marinade', 2, 'Paprikapulver']]);
  const gyros = ohneKi('Hähnchen Gyros Rezept‼️\nSooo, ihr braucht ca 800g entbeinte Hähnchenkeulen. Olivenöl, Salz, Pfeffer und Knoblauch für die Marinade. Das Hähnchen marinieren und aufspießen. Bei 180° 15 Minuten garen.');
  assert.deepEqual(gyros.ingredients.map((i) => [i.amount, i.name, i.note]), [[800, 'Entbeinte Hähnchenkeulen', ''], ...['Olivenöl', 'Salz', 'Pfeffer', 'Knoblauch'].map((x) => [0, x, 'für die Marinade'])]);
  assert.equal(ohneKi('Ihr braucht nur 4 Zutaten und 10 Minuten. Mehr gibt es im Video!'), null);
});

test('Kurze Schreibweisen in TikTok-Texten: „od.“, „n.B.“, Salz /Pfeffer, Klammern, Schmuckschrift', () => {
  const r = ohneKi('Rocher-Torte\nZutaten:\n500gr Mascarpone\n6 TL Sanapart od. 3 Sahnesteif\nn.B. Süße\n3 Sprühstöße Öl\n* (100 g Erdbeeren 🍓)\nSalz /Pfeffer (sonstige Gewürze deiner Wahl)\n1 Hähnchen ca 2,8kg\nZubereitung: Alles verrühren und 2 Stunden kühlen.');
  assert.deepEqual(r.ingredients.map((i) => [i.amount, i.unit, i.name, i.note]), [[500, 'g', 'Mascarpone', ''], [6, 'TL', 'Sanapart', 'oder 3 Sahnesteif'], [0, '', 'Süße', 'nach Belieben'], [3, 'Sprühstöße', 'Öl', ''], [100, 'g', 'Erdbeeren', ''], [0, '', 'Salz', ''], [0, '', 'Pfeffer', 'sonstige Gewürze deiner Wahl'], [1, '', 'Hähnchen', 'ca 2,8kg']]);
  const src = readSource('ᕼIGᕼ ᑭᖇOTᗴIᑎ Kᖇᗩ̈ᑌTᗴᖇQᑌᗩᖇK\n…mit nur 95 kcal pro Portion!\nᴢᴜᴛᴀᴛᴇɴ (für 6 Portionen):\n500 g Magerquark\nSaft einer Limette\nSalz, Pfeffer, Chili\nDie Zubereitung seht ihr im Video 📹\nNach der Zubereitung eine Stunde im Kühlschrank ziehen lassen.');
  assert.deepEqual([titleIn(src), servingsIn(src), zeige(recipeFromSource(src, 'de'))], ['High Protein Kräuterquark', [6], ['500 g Magerquark', '1 Limette', 'Salz', 'Pfeffer', 'Chili']]);
  assert.deepEqual(zeige(recipeFromSource(readSource('Суп\n✔️ вода - 3 л\n✔️ картопля - 500 гр\n✔️ морква - 2 шт\n✔️ сіль/перець'), 'ru')), ['3 л Вода', '500 г Картопля', '2 шт. Морква', 'Сіль', 'Перець']);
  assert.deepEqual(recipeFromSource(readSource('Dinner\n1-2 tbs Mexican seasoning - I used fajita\n3tsp garlic purée - or 3 cloves\n300g pasta'), 'en').ingredients.map((i) => [i.name, i.note]), [['Mexican seasoning', 'I used fajita'], ['Garlic purée', 'or 3 cloves'], ['Pasta', '']]);
});

test('Überschriften ohne Doppelpunkt mitten in der Liste, Geräte mit ihrer Größe, kleine Anweisungen', () => {
  const huhn = recipeFromSource(readSource('Chicken Oreganata\n6 boneless skinless chicken thighs, cut up\nmarinade\nOlive oil\nOregano\nSalt and pepper\nJuice of 1 lemon\n\nTopping\nOregano\nGrated cheese\n1/2 stick melted butter\nRoast at 400 degrees for 45 minutes.'), 'en');
  assert.deepEqual([...new Set(huhn.ingredients.map((i) => i.group))], ['', 'Marinade', 'Topping']);
  const keks = ohneKi('Frankfurter Kranz Plätzchen\nZutaten:\nFür das Backblech:\nBackpapier\nAusstecher mit welligem Rand (4-5 cm)\nMürbeteig\n250 g Weizenmehl\n75 g Puderzucker\n1 Ei (Größe M)');
  assert.deepEqual(keks.ingredients.map((i) => [i.group, i.amount, i.name, i.note]), [['Für das Backblech', 0, 'Ausstecher mit welligem Rand', '4-5 cm'], ['Mürbeteig', 250, 'Weizenmehl', ''], ['Mürbeteig', 75, 'Puderzucker', ''], ['Mürbeteig', 1, 'Ei', 'Größe M']]);
  assert.deepEqual(zeige(ohneKi('Zutaten:\nBlätterteig\n200 g Käse\n2 Eier\n100 g Schinken')), ['Blätterteig', '200 g Käse', '2 Eier', '100 g Schinken']); // den gibt es fertig
  const reis = ohneKi('Hähnchen mit Reis\nZutaten\n300g Hähnchenbrust\nLängs und quer einschlitzen\nSauce:\n150g Joghurt\n5g Honig\n1/3 von der Sauce als Marinade verwenden.\nReis:\n70g Reis\n1 Zwiebel\nzwiebel anbraten und 20 Minuten kochen');
  assert.deepEqual(saetze(reis), ['Längs und quer einschlitzen', '1/3 von der Sauce als Marinade verwenden.', 'Zwiebel anbraten und 20 Minuten kochen']);
  const brei = ohneKi('Grießbrei (für 3 Portionen)\n750ml Milch\n120g Grieß\n500g Quark\nMilch aufkochen und den Grieß einrühren.\nMit Quark vermengen und servieren.\nWer nur eine Portion machen will, teilt die Zutaten einfach durch 3.');
  assert.deepEqual([brei.steps.length, brei.tips], [2, ['Wer nur eine Portion machen will, teilt die Zutaten einfach durch 3.']]);
});

test('Name des Gerichts: „Tag 3: …“, „Um … zu machen“, „208g Eiweiß“ und „Zum Rezept“ sind nicht der Name', () => {
  const name = (text) => titleIn(readSource(text));
  assert.equal(name('⬇️ zum Rezept ⬇️\nCheeseburger Woche 🍔 Tag 3: Cheeseburger Nudelauflauf\n\nZutaten (2 Portionen):\n150 g Nudeln\n250 g Rinderhack'), 'Cheeseburger Nudelauflauf');
  assert.equal(name('208g Eiweiß - OFENREIS ONEPOT 🍚🔥\nNährwerte (1 Portion): 560 kcal\nZutaten (4 Portionen):\n300g Reis\n600g Hühnchen'), 'Ofenreis Onepot');
  assert.deepEqual(servingsIn(readSource('OFENREIS\nNährwerte (1 Portion): 560 kcal\nZutaten (4 Portionen):\n300g Reis\n600g Hühnchen')), [4]);
  assert.equal(name('Чтобы приготовить фрикадельки в супе, вам понадобятся следующие ингредиенты:\n- Мясо - 300 г\n- Лук - 1 шт.'), 'Фрикадельки в супе');
  assert.equal(name('В этом видео мы будем готовить мясной пирог\n500 г муки\n300 г мяса'), 'Мясной пирог');
  assert.equal(name('ZUM REZEPT ⬇️\nWenn euch meine Rezepte gefallen und ihr mich unterstützen wollt, dann benutzt den Code\n- 100g Mehl\n- 4 Eier'), '');
});

test('Verlorene Zeilenumbrüche: „Milch200 ml Wasser“, „ZwiebelFrische Petersilie“ und unsichtbare Zeilentrenner', () => {
  const teig = ohneKi('Ich liebe saç Börek, das kennt jeder in der Türkei.Zutaten für den Teig:100 ml Milch200 ml Wasser 50 ml Öl 1 Würfel frische Hefe1 EL Zucker 1 TL SalzZutaten für die Füllung:400 g Hackfleisch1 ZwiebelFrische Petersilie Salz, Pfeffer #Essen #hausgemacht');
  assert.deepEqual(mitGruppe(teig), [...['100 ml Milch', '200 ml Wasser', '50 ml Öl', '1 Würfel Frische Hefe', '1 EL Zucker', '1 TL Salz'].map((x) => `Für den Teig: ${x}`), ...['400 g Hackfleisch', '1 Zwiebel', 'Frische Petersilie', 'Salz', 'Pfeffer'].map((x) => `Für die Füllung: ${x}`)]);
  assert.equal(titleIn(readSource('Ich liebe saç Börek, das kennt jeder in der Türkei.\nZutaten:\n100 ml Milch\n300 g Mehl')), 'Saç Börek');
  assert.deepEqual(zeige(ohneKi('Brot\nZutaten:\n500 g Mehl Type405\n300 ml Wasser\n10 g Salz')), ['500 g Mehl Type405', '300 ml Wasser', '10 g Salz']); // nichts zu trennen
  const mix = ohneKi('Schnelle Marmelade\nDas brauchst du:\u2028\u2028150 g Erdbeeren (geputzt)\u20281 Vanilleschote\u2028185 g Diamant Gelierzucker ohne Kochen\u2028\u20281. Erdbeeren waschen und putzen.\u20282. Insgesamt 250 g Früchte mit Gelierzucker mixen.');
  assert.deepEqual([zeige(mix), mix.steps.length], [['150 g Erdbeeren', '1 Vanilleschote', '185 g Diamant Gelierzucker ohne Kochen'], 2]);
});

test('Umbrochene Zeilen in einer Aufzählung gehören zusammen', () => {
  const r = recipeFromSource(readSource('Курица по-французски\nРецепт:\n• картофель 5 шт.\n• куриное филе 2-3 шт.(можно любое\nдругое мясо,но время\nвыпекания может меняться)\n• майонез 7 ст.л.\n• небольшой кусочек сливочного\nмасла\n• сыр'), 'ru');
  assert.deepEqual([zeige(r), r.steps.length], [['5 шт. Картофель', '2–3 шт. Куриное филе', '7 ст. л. Майонез', 'Небольшой кусочек сливочного масла', 'Сыр'], 0]);
  const oats = ohneKi('Overnight Joghurt\n• 400g Skyr\n• Chunky Flavor nach Wahl @shopname.de\nz. B. Vanille (oder Honig zum Süßen)\n• 30g Haferflocken\n• 1 EL Mandelmus @shop_name\n\nAlles vermengen und über Nacht kalt stellen.');
  assert.deepEqual(zeige(oats), ['400 g Skyr', 'Chunky Flavor nach Wahl z. B. Vanille', '30 g Haferflocken', '1 EL Mandelmus']);
});

test('Gruppen und Angaben am Rand: „Pro Portion:“, „1 von 4 Portionen“, „Toppings“, „For Toppings:“ unter den Schritten', () => {
  const salat = ohneKi('Pro Portion:\n• 1/4 kleiner Rotkohl\n• 1 Gurke\n• 2 Lauchzwiebeln\n• 3 EL Granatapfelkerne\n\nDressing:\n• 3 EL Olivenöl\n• 1 TL Honig\n\nZubereitung\n• Rotkohl und Gurke klein würfeln.\n• Das Dressing darüber gießen.');
  assert.deepEqual(mitGruppe(salat), ['0.25 Kleiner Rotkohl', '1 Gurke', '2 Lauchzwiebeln', '3 EL Granatapfelkerne', 'Dressing: 3 EL Olivenöl', 'Dressing: 1 TL Honig']);
  assert.deepEqual(mainFood(salat.ingredients), ['Rotkohl', 'Gurke', 'Lauchzwiebeln']); // im Text steht kein Name
  assert.deepEqual(mainFood([{ name: 'Rote Linsen', unit: 'g' }, { name: 'Salz', unit: '' }, { name: 'Weizenmehl', unit: 'g' }, { name: 'Tomatenmark', unit: 'EL' }]), ['Linsen']);
  const curry = readSource('Kichererbsen Curry\n178 kcal 18 Kohlenhydrate | 16 Protein | 3 Fett\n1 von 4 Portionen\n\n👩‍🍳 1 Dose Kichererbsen\n👩‍🍳 500ml passierte Tomaten\nKnoblauch, Gemüsebrühe, Curry, Kreuzkümmel, Prise Zucker(Ersatz)\n\nKnoblauch rösten. Kichererbsen dazugeben und 5 Min. kochen.');
  assert.equal(servingsIn(curry)[0], 4);
  assert.deepEqual(mitGruppe(recipeFromSource(curry, 'de')), ['1 Dose Kichererbsen', '500 ml Passierte Tomaten', 'Knoblauch', 'Gemüsebrühe', 'Curry', 'Kreuzkümmel', '1 Prise Zucker (Ersatz)']);
  const oats = ohneKi('Overnight Oats\nDu brauchst: ( pro Glas)\n6 EL zarte Haferflocken\n2TL Chia Samen\n150ml Milch\n\nToppings\nZ.B. Blaubeeren, Kokosflocken, Granola\n\nAlle Zutaten vermischen und über Nacht kalt stellen.');
  assert.deepEqual(oats.ingredients.map((i) => i.group), ['', '', '', 'Toppings']);
  const chia = recipeFromSource(readSource('Overnight chia oats\nIngredients:\n1/3 cup oats\n1 tbsp chia seeds\n1/4 cup milk\nmix well.\ncover\nkeep in fridge 4 hours or overnight.\n\nFor Toppings:\nany fruit jam\ngranola\nblueberry\n\n#chia'), 'en');
  assert.deepEqual([chia.ingredients.slice(3).map((i) => `${i.group}: ${i.name}`), chia.steps.length], [['For Toppings: Any fruit jam', 'For Toppings: Granola', 'For Toppings: Blueberry'], 3]);
});

test('Zusätze an der Zutat und Sätze in der Liste: Pfeile, Klammern, „vorgekocht, in Würfel geschnitten“, 💡', () => {
  const braten = ohneKi('Omas Sauerbraten\n700ml trockener Rotwein\n(kann aber auch weggelassen werden. Dann mehr Essig verwenden)\n100 ml Rotweinessig\n1 1/2 Kg Rinderschulter -->5 Tage marinieren\n2 EL Öl\nAlles 2-3 Stunden köcheln lassen.');
  assert.deepEqual([zeige(braten), braten.ingredients[2].note, braten.steps.length], [['700 ml Trockener Rotwein', '100 ml Rotweinessig', '1.5 kg Rinderschulter', '2 EL Öl'], '5 Tage marinieren', 1]);
  const bete = ohneKi('Couscous-Salat\n🛒 Du brauchst: 👉 100 g Couscous, 150 g Rote Bete, vorgekocht, in Würfel geschnitten, 2 EL Zitronensaft, 100 g Feta, in Stücke gebrochen, Petersilie, nach Geschmack, grob gehackt');
  assert.deepEqual(mitGruppe(bete), ['100 g Couscous', '150 g Rote Bete (vorgekocht, in Würfel geschnitten)', '2 EL Zitronensaft', '100 g Feta (in Stücke gebrochen)', 'Petersilie (nach Geschmack, grob gehackt)']);
  const boerek = ohneKi('Balkan Börek\nZutaten für den Teig: 600gr Mehl, 300ml Wasser und 1EL Öl.\nZutaten für die Füllung: 400gr Rindfleisch, 2x Zwiebel, Salz, Pfeffer.\nZusätzlich hab Ich noch 50gr Butter zergehen lassen und mit Öl gemischt, ihr braucht aber um die 150gr insgesamt, also gibt da ruhig 100ml Öl zur 50gr zerlassenen Butter hinzu.\nBei 200 Grad 40 Minuten backen.');
  assert.deepEqual([boerek.ingredients.length, boerek.steps.length], [7, 2]);
  const oel = ohneKi('Kürbissuppe\nZutaten, die du brauchst:\n1 Hokkaido Kürbis\n300 g Möhren\nÖl zum Braten und Marinieren\n1 Zwiebel');
  assert.deepEqual([mitGruppe(oel)[2], oel.steps.length], ['Öl (zum Braten und Marinieren)', 0]);
  const tipp = ohneKi('Marmelade\n300 g Möhren\n333 g Gelierzucker\n\nAlles 5 Minuten sprudelnd kochen.\n\n💡 Ihr könnt auch eine ganze Packung nehmen. Dann müsst ihr die Zutaten anpassen.');
  assert.deepEqual([tipp.steps.length, tipp.tips.join(' ')], [1, 'Ihr könnt auch eine ganze Packung nehmen. Dann müsst ihr die Zutaten anpassen.']);
  assert.deepEqual(recipeFromSource(readSource('Ужин\nИнгредиенты:\nКартофель - 1 кг\nСыр - 200 гр. у меня сулугуни, он хорошо плавится\nСметана 100 г'), 'ru').ingredients.map((i) => [i.amount, i.name, i.note])[1], [200, 'Сыр', 'у меня сулугуни, он хорошо плавится']);
});

test('Name des Gerichts: zusammengesetzte Namen, das Gericht mitten im Satz, kein halber Satz als Name', () => {
  const name = (text) => titleIn(readSource(text));
  const list = '\nZutaten:\n600 g Aprikosen\n175 g Gelierzucker';
  assert.equal(name(`Aprikosen - Holunderblüten - Marmelade (Konfitüre)${list}`), 'Aprikosen-Holunderblüten-Marmelade (Konfitüre)');
  assert.equal(name(`Lara (3) zeigt wie man ganz einfach und schnell ein leckeres Tiramisu Dessert selber machen kann, ganz ohne Ei${list}`), 'Tiramisu');
  assert.equal(name('Друзья, знаю, многие из вас просили меня приготовить суп из лукового сырка.\nЛук 3 шт\nСыр 200 г'), 'Суп из лукового сырка');
  for (const x of ['45 Sekunden? 👀 Ja 45 Sekunden!', 'Dann ist das, was du dafür brauchst:', 'Буду рада вашим комментариям', 'Как вам такая идея на ужин?']) assert.equal(name(`${x}\n150 g Erdbeeren\n185 g Gelierzucker`), '', x);
  assert.equal(name('Die Beste Kürbis Suppe mit knusprigen Kichererbsen 🧡\nZutaten:\n1 Hokkaido Kürbis\n265 g Kichererbsen\nDas ganze Rezept findest du auf meinem Blog unter „Kürbis Curry“'), 'Kürbis Suppe mit knusprigen Kichererbsen');
});

test('Mehrere Gerichte ohne „Zutaten“ darüber: „FALAFEL 2-3 Personen“, ein zweites Gericht nach den Schritten, eine Beilage', () => {
  const drei = ohneKi('Naan, Falafel und Hummus ganz einfach selber machen!\n\nBEZUGSQUELLEN\nMeine Mehle & Getreide shop.example.de - Code: KOCH10\n\nFALAFEL 2-3 Personen\n220g Kichererbsen, abgetropft\n1 Handvoll Petersilie, gehackt\n3-4 EL Mehl\nSalz, Pfeffer, Kreuzkümmel\n\nKichererbsen grob pürieren und in eine Schüssel geben. Teig zugedeckt ca. 45min kühl ruhen lassen.\n\nHUMMUS 3-4 Personen\n220g Kichererbsen, abgegossen\n2 EL Tahini (Sesammus)\n2 EL Zitronensaft\n4 EL Olivenöl\n\nAlle Zutaten pürieren und mit Gewürzen abschmecken.\n\nNAAN Pfannenbrot 4-5 Personen\n320g Weizenmehl 405 oder 550\n1 TL Zucker\n100 ml Milch\n130 g Naturjoghurt\n\nMehl und Zucker in eine Schüssel geben. 30 min zugedeckt ruhen lassen.');
  assert.deepEqual([drei.dish, drei.others, zeige(drei), drei.steps.length], ['Falafel', 2, ['220 g Kichererbsen', '1 Handvoll Petersilie', '3–4 EL Mehl', 'Salz', 'Pfeffer', 'Kreuzkümmel'], 1]);
  const keto = readSource('Кето салаты на праздник\n\nКето Селедка под шубой:\nСеледка - 200 гр.\nМорковь - 100 - 120 гр.\nАвокадо - 1шт.(240-260 гр.)\nМайонез - 150-200 гр.\n\nКБЖУ 100 гр:\n541/б 20/ж 60/у18\n\nИнсрукции:\n1) Отварить яйца, морковь отправляем в духовку\n3) Смешиваем тертый хрен с желатином и разливаем по формам\n4) Нарезаем селедку, лук\n5) отправляем в холодильник на ночь\n\nКето оливье:\nЗапеченное мясо - 200 гр.\nКреветки - 100 гр.\nЯйца - 2 шт.\nМайонез - 150 гр.\n\n1) отвариваем яйца, креветки\n2) запекаем мясо в духовке 20 минут\n3) Нарезаем все ингредиенты');
  const r = recipeFromSource(keto, 'ru');
  assert.deepEqual([r.dish, r.others, r.ingredients.length, r.steps.length], ['Кето Селедка под шубой', 1, 4, 4]);
  const gulasch = ohneKi('Gulasch. Ein Klassiker.\n\nZutaten für 2-4 Personen\n1kg Rindsschulter\n1kg Zwiebeln\n900ml Wasser\n\nKartoffelpüree (für 2 Personen)\n1kg Kartoffeln (mehligkochend)\n50g Butter\n300ml Milch\nSalz');
  assert.deepEqual(mitGruppe(gulasch).slice(2), ['900 ml Wasser', 'Kartoffelpüree: 1 kg Kartoffeln (mehligkochend)', 'Kartoffelpüree: 50 g Butter', 'Kartoffelpüree: 300 ml Milch', 'Kartoffelpüree: Salz']);
});

test('Überschriften: „Grocery list:“, „REZEPT:“, „What’s inside:“, „PESTO INGREDIENTS: …“, „Коржи“, „Ingredients“ mitten in der Liste', () => {
  const zwei = ohneKi('Maultaschen\nEinkaufsliste:\n1 kg Hackfleisch\n6 Zwiebeln\n4 Eier\nZubereitung:\n6 Zwiebeln in Würfel schneiden\nAlles gut vermischen\n\nGrocery list:\n1 kg minced meat\n6 onions\n4 eggs\nPreparation:\nCut 6 onions into cubes\nMix everything well');
  assert.deepEqual([zeige(zwei), zwei.steps.length], [['1 kg Hackfleisch', '6 Zwiebeln', '4 Eier'], 2]);
  const ei = ohneKi('Die perfekten Käsespätzle 🧀\nREZEPT:\n400 g Mehl\n3-4 Eier\nSalz\n150 ml Sprudelwasser\nMuskat\n\nEmmentaler\nBergkäse\nSchnittlauch\n\n🛒 Meine Pfannen-Empfehlungen\nhttps://example.org/pfanne');
  assert.deepEqual(zeige(ei), ['400 g Mehl', '3–4 Eier', 'Salz', '150 ml Sprudelwasser', 'Muskat', 'Emmentaler', 'Bergkäse', 'Schnittlauch']);
  const orzo = recipeFromSource(readSource('Creamy Chicken & Orzo\n\nWhat’s inside:\n• Juicy chicken thighs\n• Tender orzo pasta\n• Fresh baby spinach\n• Crumbled feta\n\nHow to make it:\n– Sauté onion + chicken till golden\n– Simmer covered 12–13 mins'), 'en');
  assert.deepEqual([orzo.ingredients.length, orzo.steps.length], [4, 2]);
  const pesto = recipeFromSource(readSource('RECIPE!\n\nIngredients:\n- 7 to 8 bone in chicken thighs that have been pat down and seasoned with pepper and a generous amount of salt\n- 4 Tbsp butter divided. 2 Tbsp to cook the chicken and 2 Tbsp to add when cooking the orzo\n- 3 Tbsp pesto\n\nPESTO INGREDIENTS: 3 garlic cloves, 4 cups basil, 1/2 tsp salt'), 'en');
  assert.deepEqual([pesto.ingredients.map((i) => i.group), pesto.ingredients[0].amount, pesto.ingredients[1].note], [['', '', '', 'Pesto', 'Pesto', 'Pesto'], 7, 'divided, 2 Tbsp to cook the chicken, 2 Tbsp to add when cooking the orzo']);
  const torte = recipeFromSource(readSource('Торт Медовик\nИнгредиенты:\n\nКоржи\n\n500 г муки\n200 г сахара\n3 яйца\n\nКрем\n\n400 мл молока\n3 яйца\nВареная сгущенка-1б.(380г)'), 'ru');
  assert.deepEqual([[...new Set(torte.ingredients.map((i) => i.group))], torte.ingredients[5].amount, torte.ingredients[5].unit], [['Коржи', 'Крем'], 1, 'банка']);
  const naan = ohneKi('Naan\nZUTATEN FÜR 8 NAAN:\nFür den Teig\n300 g Weizenmehl\nIngredients\n3 EL Joghurt\n1 EL Öl\n130 ml Milch');
  assert.deepEqual(zeige(naan), ['300 g Weizenmehl', '3 EL Joghurt', '1 EL Öl', '130 ml Milch']);
});

test('Links, Werbung und Vorstellung des Kanals unter dem Rezept sind weder Zutat noch Schritt noch Tipp', () => {
  const r = ohneKi('Käsespätzle\nZutaten:\n200 g Weizenmehl\n2 Eier\n1/2 Bund Schnittlauch\n\nEigen Werbung\n\nMeine Backutensilien (*Amazon Links)\n\nKnoblauchpresse mit Abstreifer: https://example.org/a\nBackstein: https://example.org/b\n\nDelicate OREO Cheesecake in 30 minutes\n💖 Just melts in your mouth\nhttps://youtu.be/zwE6U11NlNg\n\nMein Name ist Thomas und ich bin gelernter Koch seit jetzt schon 20 Jahren.\nIn meinen Youtube Videos möchte ich mein Wissen und meine Freude an gutem Essen mit euch teilen und auch immer ein paar Tipps und Tricks verraten.\n\nLinks die mit einem Sternchen (*) gekennzeichnet sind führen zu amazon.de. Am Preis ändert sich für dich nichts.');
  assert.deepEqual([zeige(r), r.steps, r.tips], [['200 g Weizenmehl', '2 Eier', '0.5 Bund Schnittlauch'], [], []]);
});

test('Zutaten mit eigener Anweisung, Pfeffer aus der Mühle und Leerzeilen zwischen allen Zeilen', () => {
  assert.deepEqual(zeige(ohneKi('Spätzle\nZutaten:\n200 g Mehl\n2 Eier\nPfeffer aus der Mühle, Salz\n1 TL Butter')), ['200 g Mehl', '2 Eier', 'Pfeffer', 'Salz', '1 TL Butter']);
  const suppe = ohneKi('400 g Hähnchenfleisch (in mundgerechten Stücken)\n\n1000 g Wasser\n\n1 TL Chinagewürz\n\netwas Pfeffer\n\n1 TL Sambal Oelek\n\n20 g Sojasoße\n\nAlles 15 Minuten kochen.');
  assert.deepEqual([zeige(suppe).length, zeige(suppe)[3]], [6, 'Pfeffer']);
  const gans = ohneKi('Zutaten für die Gans:\n1 Gans küchenfertig\n5 bis 5,5 Kilo mit Innereien\n100 ml Malzbier\n\nfür die Sauce\n1 Bund Suppengemüse\n\nFlügelspitzen von der Gans\n2 mittelgroße Zwiebeln\n\nfür die Klösse:\n4 kleinere Kartoffeln\n1 Brötchen vom Vortag\n\n1 EL Butter');
  assert.deepEqual([[...new Set(gans.ingredients.map((i) => i.group))], gans.ingredients[0].note], [['Für die Gans', 'Für die Sauce', 'Für die Klösse'], '5 bis 5,5 Kilo mit Innereien']);
});

// Name, Portionen, Zutaten und Zahl der Schritte aus einem eingefügten Text
const eingefuegt = (text, lang = 'de') => { const src = readSource(text); const r = recipeFromSource(src, lang); return [titleIn(src), servingsIn(src)[0] || 0, zeige(r), r.steps.length]; };

test('Eingefügt aus WhatsApp: Datum und Absender fallen weg, die Antwort „Danke!“ auch', () => {
  assert.deepEqual(eingefuegt('[24.12.26, 18:03:12] Mama: *Käsekuchen*\n[24.12.26, 18:04:02] Mama: 500 g Quark\n3 Eier\n150 g Zucker\n[24.12.26, 18:05:10] Mama: Alles verrühren und 50 Minuten bei 170 Grad backen\n[24.12.26, 18:06:00] Tom: Danke dir!'), ['Käsekuchen', 0, ['500 g Quark', '3 Eier', '150 g Zucker'], 1]);
  assert.deepEqual(eingefuegt('12/24/25, 6:03 PM - Mom: Banana bread\n12/24/25, 6:04 PM - Mom: 3 ripe bananas\n3/4 cup sugar\n1 egg\npinch of salt\n12/24/25, 6:05 PM - Mom: Mash the bananas. Bake at 350F for 60 minutes\n12/24/25, 6:10 PM - Me: thanks!!', 'en'), ['Banana bread', 0, ['3 Ripe bananas', '0.75 cup Sugar', '1 Egg', '1 pinch Salt'], 1]);
  assert.deepEqual(eingefuegt('Мама, [24.12.2026 18:03]\nСырники\n\nТворог 500 г\nЯйцо 1 шт\nМука 3 ст. л.\n\nВсё смешать, сформовать сырники и обжарить с двух сторон.', 'ru'), ['Сырники', 0, ['500 г Творог', '1 шт. Яйцо', '3 ст. л. Мука'], 1]);
});

test('Eingefügt aus der Antwort einer KI: Überschriften, Fettschrift und Tabellen', () => {
  const gpt = 'Gerne! Hier ist ein einfaches Rezept:\n\n# 🍝 Cremige Tomaten-Pasta (für 2 Personen)\n\n**Zubereitungszeit:** ca. 25 Minuten\n**Schwierigkeit:** einfach\n\n## 🛒 Zutaten\n\n**Für die Pasta:**\n- 250 g Penne\n- 1 EL Salz\n\n**Für die Soße:**\n- 1 Zwiebel, fein gewürfelt\n- 100 ml Sahne\n\n## 👩‍🍳 Zubereitung\n1. **Nudeln kochen:** Die Penne in Salzwasser kochen.\n2. **Soße ansetzen:** Zwiebel 3 Minuten dünsten, Sahne einrühren.\n\n## Tipps\n- Mit Basilikum servieren.\n\nMöchtest du auch eine vegane Variante? 😊';
  assert.deepEqual(eingefuegt(gpt), ['Cremige Tomaten-Pasta', 2, ['250 g Penne', '1 EL Salz', '1 Zwiebel', '100 ml Sahne'], 2]);
  assert.deepEqual([[...new Set(ohneKi(gpt).ingredients.map((i) => i.group))], ohneKi(gpt).tips], [['Für die Pasta', 'Für die Soße'], ['Mit Basilikum servieren.']]);
  assert.deepEqual(eingefuegt('Конечно! Вот простой рецепт 😊\n\n### 🥞 Блины на молоке\n\n**Порции:** 4\n\n#### Ингредиенты:\n* Молоко — **500 мл**\n* Яйца — **3 шт.**\n* Мука — **200 г**\n\n#### Приготовление:\n1. **Смешайте** яйца с молоком и мукой.\n2. Жарьте блины по 1–2 минуты с каждой стороны.\n\nХотите рецепт начинки?', 'ru'), ['Блины на молоке', 4, ['500 мл Молоко', '3 шт. Яйца', '200 г Мука'], 2]);
  assert.deepEqual(eingefuegt('Apfelkuchen\n\n| Zutat | Menge |\n|---|---|\n| Mehl | 300 g |\n| Äpfel | 1 kg |\n| Eier | 3 |\n\nAlles verrühren und 45 Minuten backen.'), ['Apfelkuchen', 0, ['300 g Mehl', '1 kg Äpfel', '3 Eier'], 1]);
});

test('Eingefügt aus Mail, Notizen, Instagram und Facebook: Kopfzeilen, Kästchen, Knöpfe und Kommentare zählen nicht', () => {
  assert.deepEqual(eingefuegt('Von: Mama <mama@example.org>\nGesendet: Sonntag, 21. Dezember 2025 17:12\nAn: Tom\nBetreff: WG: Rezept Rotkohl\n\nHier das Rezept von Oma:\n\n> 1 Kopf Rotkohl\n> 2 Äpfel\n> 100 ml Rotweinessig\n>\n> Kohl fein hobeln und 1 Stunde schmoren.\n\nVon meinem iPhone gesendet'), ['Rotkohl', 0, ['1 Kopf Rotkohl', '2 Äpfel', '100 ml Rotweinessig'], 1]);
  assert.deepEqual(eingefuegt('---\ntags: [rezept, kuchen]\n---\n# [[Käsekuchen]]\n\n> [!info] Backzeit\n> 60 Minuten bei ==160 °C==\n\n## Zutaten\n- [ ] 200 g [[Mehl]]\n- [x] 1 kg [[Quark|Magerquark]]\n- [ ] 4 Eier\n\n## Zubereitung\n1. Teig kneten.\n2. Quark und Eier verrühren und 60 Minuten backen.'), ['Käsekuchen', 0, ['200 g Mehl', '1 kg Magerquark', '4 Eier'], 2]);
  assert.deepEqual(eingefuegt('kochenmitlea\nOriginal-Audio\nkochenmitlea\n\nBearbeitet • 3 Wo.\nOfen-Feta-Pasta 😍 Speichern nicht vergessen!\n\nDu brauchst:\n250g Cherrytomaten\n200g Feta\n300g Nudeln\n\nSo geht’s:\nTomaten und Feta bei 200 Grad 30 Minuten backen.\nAlle 87 Kommentare ansehen\nVor 3 Wochen\nÜbersetzung anzeigen'), ['Ofen-Feta-Pasta', 0, ['250 g Cherrytomaten', '200 g Feta', '300 g Nudeln'], 1]);
  assert.deepEqual(eingefuegt('Maria Schmidt\n· 2 Std. ·\nMein russischer Zupfkuchen 😍\nFür den Teig: 300 g Mehl, 150 g Butter, 1 Ei\nFür die Füllung: 500 g Quark, 200 g Zucker\nAus den Teigzutaten einen Knetteig machen. Füllung darauf geben. 60 Min bei 180 Grad.\nAlle Reaktionen:\n123\nGefällt mir\nTeilen\nPetra Müller\nBei mir waren es 3 Eier und 100 g Butter!'), ['Russischer Zupfkuchen', 0, ['300 g Mehl', '150 g Butter', '1 Ei', '500 g Quark', '200 g Zucker'], 1]);
  // „• 1 Zwiebel“ ist kein „• 1 Std.“
  assert.deepEqual(eingefuegt('Auflauf\n• 1 Zwiebel\n• 1 Paprika\n• 4 Eier\nAlles 30 Minuten backen.')[2], ['1 Zwiebel', '1 Paprika', '4 Eier']);
});

test('Eingefügt von einer Rezeptseite: Der Zähler „- 4 + Portionen“ und lose Zeiten sind keine Zutaten', () => {
  assert.deepEqual(eingefuegt('Omas Apfelkuchen\n4,6 (231 Bewertungen)\n30 Min.\nnormal\n\nZutaten\n-\n4\n+\nPortionen\n\n200 g\tMehl\n100 g\tZucker\n1 kg\tÄpfel, säuerliche\n\nZubereitung\nArbeitszeit ca. 30 Minuten\nKoch-/Backzeit ca. 45 Minuten\nMehl und Zucker verkneten.\n\nBei 180 °C 45 Minuten backen.'), ['Omas Apfelkuchen', 4, ['200 g Mehl', '100 g Zucker', '1 kg Äpfel'], 2]);
  assert.deepEqual(eingefuegt('Spinat-Lasagne\nZutaten\nFür\n\n4\nPortionen\n450 g\nTK-Blattspinat\n1\nZwiebel\n250 g\nRicotta\n12\nLasagneplatten\n500 ml\nMilch\nZubereitung\n1\nSpinat auftauen lassen.\n\n2\nAlles schichten und 40 Minuten bei 180 °C backen.'), ['Spinat-Lasagne', 4, ['450 g TK-Blattspinat', '1 Zwiebel', '250 g Ricotta', '12 Lasagneplatten', '500 ml Milch'], 2]);
  assert.deepEqual(eingefuegt('Hackbällchen\nZutaten\n45 Minuten\n4 Personen\n500 g Hackfleisch\n1 Ei\n\nKochschritte\n1\n\nHack und Ei verkneten.\n\n2\n\nBällchen anbraten.'), ['Hackbällchen', 4, ['500 g Hackfleisch', '1 Ei'], 2]);
});

test('Ein Rezept in einem Satz: „für den Zwiebelkuchen brauchst du …“, „Pizzateig: …; alles kneten“, „Hefezopf - 500g Mehl - …“', () => {
  assert.deepEqual(eingefuegt('Hallo Schatz, für den Zwiebelkuchen brauchst du 500 g Mehl, 1 Würfel Hefe, 250 ml Milch, 3 Eier und 200 g Schmand. Erst den Hefeteig machen und gehen lassen, dann alles auf den Teig geben und bei 200 Grad 40 Minuten backen.'), ['Zwiebelkuchen', 0, ['500 g Mehl', '1 Würfel Hefe', '250 ml Milch', '3 Eier', '200 g Schmand'], 1]);
  assert.deepEqual(eingefuegt('Pizzateig: 500g Mehl, 1 Pck Trockenhefe, 300ml Wasser, 1TL Salz; alles kneten, 1h gehen lassen, belegen, 250 Grad 12 Min'), ['Pizzateig', 0, ['500 g Mehl', '1 Pck. Trockenhefe', '300 ml Wasser', '1 TL Salz'], 1]);
  assert.deepEqual(eingefuegt('Schneller Hefezopf - 500g Mehl - 1 Würfel Hefe - 250ml lauwarme Milch - 80g Zucker - 1 Ei - Prise Salz. Alles verkneten, flechten und bei 180°C 30 Min backen.'), ['Schneller Hefezopf', 0, ['500 g Mehl', '1 Würfel Hefe', '250 ml Lauwarme Milch', '80 g Zucker', '1 Ei', '1 Prise Salz'], 1]);
});

test('„40 Stück“, „12 Brötchen“, „20 шт.“: Stückzahl statt Portionen, und die Zeile ist keine Zutat', () => {
  const stueck = (text) => { const src = readSource(text); const n = servingsIn(src)[0]; return [titleIn(src), n, piecesIn(src, n), recipeFromSource(src, 'de').ingredients.length]; };
  const rest = '\n200 g Mehl\n3 Eier\n1 TL Salz';
  assert.deepEqual(stueck(`Plätzchen mit Nuss\nZutaten für 40 Stück:${rest}`), ['Plätzchen mit Nuss', 40, true, 3]);
  assert.deepEqual(stueck(`Pfannkuchen (ca. 10 Stück)${rest}`), ['Pfannkuchen', 10, true, 3]);
  assert.deepEqual(stueck(`Schneller Zopf\nErgibt ca. 15 Stück${rest}`), ['Schneller Zopf', 15, true, 3]);
  assert.deepEqual(stueck(`Burger Buns\nZutaten (für ca. 8 Brötchen):${rest}`), ['Burger Buns', 8, true, 3]);
  assert.deepEqual(stueck('Пирожки (20 шт)\n500 г муки\n1 яйцо\n200 мл молока'), ['Пирожки', 20, true, 3]);
  assert.deepEqual(stueck('Lasagne Bolognese\nfür 4 Personen\n500 g Hack\n12 Lasagneplatten\n1 Zwiebel'), ['Lasagne Bolognese', 4, false, 3]);
  assert.deepEqual(stueck('Zwiebelsuppe\n4 Portionen\n1 l Brühe\n4 Brötchen\n2 Zwiebeln'), ['Zwiebelsuppe', 4, false, 3]);
  // „Яйца (3 шт)“ über „Мука (200 г)“ bleibt eine Zutat
  assert.equal(recipeFromSource(readSource('Шарлотка\nЯйца (3 шт)\nМука (200 г)\nСахар (150 г)'), 'ru').ingredients.length, 3);
});

// Zutaten mit Gruppe und Zusatz: „[Creme] 2 EL Zucker {optional}“
const lang = (text, sprache = 'de') => recipeFromSource(readSource(text), sprache).ingredients.map((i) => `${i.group ? `[${i.group}] ` : ''}${[i.amount ? `${i.amount}${i.amountMax ? `–${i.amountMax}` : ''}` : '', i.unit, i.name].filter(Boolean).join(' ')}${i.note ? ` {${i.note}}` : ''}`);
const kopf = (zeile) => { const l = readSource(`Mein Gericht\n\n${zeile}\nMehl\nEier\nMilch\nButter\n\nAlles verrühren und 20 Minuten backen.`).lines; return [l.filter((x) => x.kind === 'ingr' && x.must).length, l.find((x) => x.kind === 'ingr')?.group || '']; };

test('Ansagen wie „Wir brauchen:“ kündigen die Zutaten an und sind keine Gruppe', () => {
  for (const zeile of ['Was brauchen wir:', 'Das brauchen wir:', 'Wir brauchen:', 'Ihr braucht nur:', 'Du brauchst dafür:', 'Was braucht man:', 'Man nehme:', 'Das kommt rein:', 'Benötigt wird:', 'Alles, was ihr braucht:', 'What we need:', 'Для этого нужно:', 'Мы берём:', 'Состав:', 'Zutaten-Liste:', 'Einkaufszettel']) assert.deepEqual([zeile, ...kopf(zeile)], [zeile, 4, '']);
  assert.deepEqual(kopf('Für den Teig brauchen wir:'), [4, 'Für den Teig']);
  assert.deepEqual(kopf('Wir brauchen für die Füllung:'), [4, 'Für die Füllung']);
  assert.deepEqual(lang('Käsekuchen\nZutaten für ein Backblech (28x40 cm):\n750 g Quark\n4 Eier\n100 g Zucker'), ['750 g Quark', '4 Eier', '100 g Zucker']);
});

test('Tippfehler in Überschriften: „Zubreitung“, „Ingridients“, „Ингридиенты“', () => {
  for (const zeile of ['Zuaten', 'Zutatenn:', 'Ingridients', 'Ingrediants:', 'Ингридиенты', 'Инградиенты:', 'Интгредиенты']) assert.deepEqual([zeile, ...kopf(zeile)], [zeile, 4, '']);
  const schritte = (zeile) => readSource(`Zutaten:\n500 g Mehl\n2 Eier\nMilch\n\n${zeile}\nMehl und Eier in die Schüssel\nMilch dazu\nab in den Ofen damit`).lines.filter((l) => l.kind === 'step').length;
  for (const zeile of ['Zubreitung', 'Zubereitug:', 'Zuberteitung', 'Пригатовление:', 'Los geht’s', 'So macht ihr es:', 'Ablauf', 'Шаги']) assert.deepEqual([zeile, schritte(zeile)], [zeile, 3]);
  // „Разберём весь процесс: …“ mitten im Satz ist keine Überschrift
  assert.equal(readSource('Салат\nРазберём весь процесс: как подготовить сельдь и собрать салат.\n\nСвекла 3 шт.\nКартофель 4 шт.\nМорковь 3 шт.').lines.filter((l) => l.kind === 'step').length, 0);
});

test('„Außerdem benötigst du:“ setzt die Liste fort, große Wörter über Mengen sind Gruppen', () => {
  assert.deepEqual(lang('Zutaten:\n500 g Mehl\n1 Würfel Hefe\n\nAußerdem benötigst du:\n50 g Butter\n3 EL Zimt\n\nZubereitung:\nTeig kneten und 60 Minuten gehen lassen.\n20 Minuten backen.'), ['500 g Mehl', '1 Würfel Hefe', '[Außerdem] 50 g Butter', '[Außerdem] 3 EL Zimt']);
  assert.deepEqual(lang('Zimtschnecken\nHEFETEIG\n500 g Mehl\n1 Würfel Hefe\nZIMTFÜLLUNG\n50 g Butter\n3 EL Zimt'), ['[Hefeteig] 500 g Mehl', '[Hefeteig] 1 Würfel Hefe', '[Zimtfüllung] 50 g Butter', '[Zimtfüllung] 3 EL Zimt']);
  assert.deepEqual(lang('Zutaten:\n50 g Geschnetzeltes\n(Für die Marinade)\n2 EL Sojasauce\n400 ml Brühe\n1 EL Tomatenmark\n\n175 g Räuchertofu\n3 Zwiebeln'), ['50 g Geschnetzeltes', '[Für die Marinade] 2 EL Sojasauce', '[Für die Marinade] 400 ml Brühe', '[Für die Marinade] 1 EL Tomatenmark', '175 g Räuchertofu', '3 Zwiebeln']);
  // „• Löffelbiskuit“ über „• 1 Tasse Kaffee“ ist eine Zutat, „• Optional: 1 TL Honig“ bleibt in seiner Gruppe
  assert.deepEqual(lang('Zutaten\nFür die Creme\n• 250 g Mascarpone\n• Optional: 1 TL Honig (für mehr Aroma)\n• 2 EL Zucker\n• Löffelbiskuit\n• 1 Tasse Kaffee\n\nFür den Guss\n• 100 g Schokolade\n• 50 ml Sahne'), ['[Für die Creme] 250 g Mascarpone', '[Für die Creme] 1 TL Honig {optional, für mehr Aroma}', '[Für die Creme] 2 EL Zucker', '[Für die Creme] Löffelbiskuit', '[Für die Creme] 1 Tasse Kaffee', '[Für den Guss] 100 g Schokolade', '[Für den Guss] 50 ml Sahne']);
});

test('Die erste Zutat ohne Menge unter dem Namen und Zeilen mit „oder“ gehen nicht verloren', () => {
  const schritte = '\n\nОтварить говядину до готовности. Обжарить лук 5 минут.';
  assert.deepEqual(lang(`Борщ от бывшей\nГовядина на кости\nСвекла 2 шт\nКапуста\nКартофель 2 шт\nЛук 2 шт${schritte}`, 'ru'), ['Говядина на кости', '2 шт. Свекла', 'Капуста', '2 шт. Картофель', '2 шт. Лук']);
  assert.deepEqual(lang('Ингредиенты:\nКуриный окорочок - 2 шт. Или говядина - 500 гр.\nСвёкла - 1 шт.\nКапуста - 200 гр.\nЛавровый лист / зелень / соль / перец - по вкусу', 'ru'), ['2 шт. Куриный окорочок {или говядина - 500 гр}', '1 шт. Свёкла', '200 г Капуста', 'Лавровый лист', 'Зелень', 'Соль', 'Перец {по вкусу}']);
  assert.deepEqual(lang('Zutaten:\n10 Fischstäbchen\n400 g Kartoffeln\n½ TL Salz\n\n(oder Pommes Gewürz)\n\nDip:\n150 g Creme Fraiche\n1 EL Dill'), ['10 Fischstäbchen', '400 g Kartoffeln', '0.5 TL Salz {oder Pommes Gewürz}', '[Dip] 150 g Creme Fraiche', '[Dip] 1 EL Dill']);
  assert.deepEqual(lang('Салат\nЯйца 5 шт\nСыр 150 гр\nКурица 300 гр\nУкроп , маринованные грибы для украшения', 'ru'), ['5 шт. Яйца', '150 г Сыр', '300 г Курица', 'Укроп {для украшения}', 'Маринованные грибы {для украшения}']);
});

test('Anweisungen mit „eurer Wahl“, „siehe Video“ und in Klammern bleiben Anweisungen', () => {
  const r = ohneKi('Zutaten:\n500 g Mehl\n2 Eier\n250 ml Milch\n\nZubereitung:\n1. Teig kneten.\n2. Teiglinge falten und rund schleifen (wie das geht, siehe Video). Etwas bemehlen.\n3. Gewürze eurer Wahl hinzugeben und abschmecken.\n4. 20 Minuten backen.\nFolgt mir für mehr Videos!');
  assert.deepEqual(r.steps.map((s) => s.text), ['Teig kneten.', 'Teiglinge falten und rund schleifen (wie das geht, siehe Video). Etwas bemehlen.', 'Gewürze eurer Wahl hinzugeben und abschmecken.', '20 Minuten backen.']);
  const kuchen = ohneKi('Honey Cake\nIngredients:\n-2 tbsp butter\n-3 eggs\n-3 cups flour\n\n(Stir in eggs and baking soda once the pot is removed from heat)\n\nLeave the cake in the fridge for 6 hours before serving');
  assert.deepEqual([kuchen.ingredients.length, kuchen.steps.length], [3, 2]);
  // „1. Creme herstellen“ über einem Absatz ist eine Überschrift, kein Schritt
  const tiramisu = ohneKi('Zutaten\n600 ml Sahne\n200 g Mandeln\n150 g Zucker\n\nZubereitung\n1. Creme herstellen\nSahne in eine Schüssel geben. Steif schlagen.\n2. Mandeln rösten\nEine Pfanne erhitzen. Mandeln 3 Minuten rösten.\n3. Karamell herstellen\nZucker in der Pfanne schmelzen lassen.');
  assert.deepEqual(tiramisu.steps.map((s) => s.text), ['Sahne in eine Schüssel geben. Steif schlagen.', 'Eine Pfanne erhitzen. Mandeln 3 Minuten rösten.', 'Zucker in der Pfanne schmelzen lassen.']);
});

test('Der Name des Gerichts: Portion, Werbung, Tags und Sätze', () => {
  const name = (text) => titleIn(readSource(text));
  const rest = '\n\nZutaten:\n500 g Mehl\n2 Eier\n250 ml Milch';
  assert.equal(name(`Wir sehen rot – denn heute gibt's eine große Portion ROTkohlrouladen von Hannes.\n\nZutaten:\n1 Rotkohl\n500 g Hack\n2 Eier`), 'Rotkohlrouladen');
  assert.equal(name(`Anzeige I Zimtschnecken mit Lotus Creme 😮\nDas waren meine ersten.${rest}`), 'Zimtschnecken mit Lotus Creme');
  assert.equal(name(`Anzeige/eigene Gewürze ❤ REZEPT\n\nCremige Lachs-Spinat-Pasta aus dem Ofen\n\nZutaten:\n250 g Lachs\n200 g Spinat\n1 EL Gewürze`), 'Cremige Lachs-Spinat-Pasta aus dem Ofen');
  assert.equal(name('Wir lieben Kartoffeln! Vor allem aus der Heißluftfritteuse, oder? Diese Fächerkartoffeln sind einfach super.\n\nZutaten:\n1 kg Kartoffeln\n4 EL Olivenöl\n2 EL Parmesan'), 'Fächerkartoffeln');
  assert.equal(name('Tiramisu - Torte\n\nZutaten:\n6 Eier\n210 g Zucker\n150 g Mehl'), 'Tiramisu-Torte');
  assert.equal(name('Яйця - 3 шт.\nЦукор - 200 г\nМолоко - 800 г\n#кремдлямедовика #медовик #тортмедовик #торт #варшаваторт'), 'Медовик');
  assert.equal(name(`Perfekt für ein Picknick, als Dessert oder einfach so: Käsekuchen Muffins ohne Boden!${rest}`), 'Käsekuchen Muffins ohne Boden');
  assert.equal(name('Making one-pot hot pot for dinner tonight! It’s super easy.\n\nIngredients:\n1 lb beef\n2 cups broth\n1 onion'), 'One-pot hot pot');
});

// Ein Fitness-Beitrag, wie ihn die App am 25.12.2026 ohne KI abbekommen hat: kein Name, Werbung über mehrere Zeilen, Anweisungen als Aufzählung
const FITNESS = `ZUM REZEPT ⬇️
.
Wenn euch meine Rezepte gefallen und ihr mich unterstützen wollt,
dann könnt ihr gerne
bei FITNA und PROTI den
Rabattcode: ❗️👉🏼KOCH10👈🏼❗️
benutzen, um den höchsten Rabatt zu erhalten
*ANZElGE
.
Nährwerte (alles insgesamt)
837kcal, 63g K, 105g E, 16g F
.
- Perfekt geeignet für 2 Portionen
.
Mengenangaben:
.
- 300g Hähnchen Geschnetzeltes
- 1 kleine Zwiebel
- Gewürze (Salz, Paprika-Pulver)
- 50g Frischkäse
- 1 Packung (125g) Mozzarella Light
.
- Die Masse circa 30min abkühlen lassen
.
- 9x Reispapier
( 3 Sekunden beidseitig einweichen )
- mit Öl benetzen (~2g)
.
BACKOFEN: 180 Grad Umluft ~ 20min
.
#highprotein #rezept`;

test('Beitrag ohne Namen, mit Werbung und Anweisungen in der Liste: Name aus den Zutaten, saubere Schritte', () => {
  const src = readSource(FITNESS);
  const r = recipeFromSource(src, 'de');
  assert.equal(titleIn(src), ''); // nicht „bei FITNA und PROTI den“
  assert.equal(nameByFood(r.ingredients, 'de', saetze(r)), 'Reispapier mit Hähnchen und Mozzarella');
  assert.deepEqual(zeige(r), ['300 g Hähnchen Geschnetzeltes', '1 Kleine Zwiebel', 'Salz', 'Paprika-Pulver', '50 g Frischkäse', '1 Packung Mozzarella Light', '9 Reispapier', '2 g Öl']);
  assert.deepEqual(saetze(r), ['Die Masse circa 30 min abkühlen lassen', 'Reispapier 3 Sekunden beidseitig einweichen', 'Mit Öl benetzen (ca. 2 g)', 'Backofen: 180 Grad Umluft ca. 20 min']);
  assert.deepEqual(servingsIn(src), [2]);
  assert.deepEqual(nutritionIn(src, 2), { calories: 418.5, carbohydrateContent: 31.5, proteinContent: 52.5, fatContent: 8 }); // „alles insgesamt“ geteilt durch 2
});

test('Steht kein Name im Text, sagen ihn die Zutaten, sonst bleibt er leer', () => {
  const name = (text, lang = 'de') => { const r = ohneKi(text, lang); return nameByFood(r.ingredients, lang, saetze(r)); };
  assert.equal(name('Zutaten:\n250 g Nudeln\n200 g Hackfleisch\n1 Dose Tomaten\n\nNudeln kochen.\nHackfleisch 5 Minuten anbraten.'), 'Nudeln mit Hackfleisch und Tomaten');
  assert.equal(name('Zutaten:\n800 g Lammkeule\n1 kg Kartoffeln\n3 Tomaten\n\nLamm anbraten.\n60 Minuten schmoren.'), 'Kartoffeln mit Lamm und Tomaten');
  assert.equal(name('Ingredients:\n1 lb ground beef\n2 cups rice\n1 onion\n\nCook the rice.\nFry the beef for 5 minutes.', 'en'), 'Rice with ground meat');
  assert.equal(name('Ингредиенты:\nКуриное филе - 500 г\nКартофель - 1 кг\nСыр - 100 г\n\nНарезать картофель. Запекать 40 минут.', 'ru'), 'Картофель с курицей и сыром');
  assert.equal(name('Zutaten:\n2 Eier\n100 g Zucker\n250 g Mehl\n\nAlles verrühren, 24 Muffins formen und 20 Minuten backen.\nMuffins abkühlen lassen.'), 'Muffins'); // die Schritte sagen es
  assert.equal(name('Zutaten:\n2 Eier\n100 g Zucker\n250 g Mehl\n\nAlles verrühren und 20 Minuten backen.'), '');
});

test('Nährwerte aus dem Beitrag: viele Schreibweisen, je Portion umgerechnet, Unsinn bleibt weg', () => {
  const werte = (text, portionen = 2, geschaetzt = 0) => { const n = nutritionIn(readSource(`Pasta\n\nZutaten:\n250 g Nudeln\n200 g Sahne\n2 Eier\n\nNudeln kochen und mit Sahne vermengen.\n\n${text}`), portionen, geschaetzt); return n && [n.calories, n.proteinContent, n.carbohydrateContent, n.fatContent, n.servingSize].filter((x) => x !== undefined); };
  const gut = [612, 52, 60, 18];
  ['Kcal: 612\nProtein: 52g\nKohlenhydrate: 60g\nFett: 18g', '612kcal 52g protein 60g carbs 18g fat', '612 kcal - 52 E - 60 KH - 18 F', '(612 kcal, 52P/60C/18F)', 'Nährwerte pro Portion:\n612 kcal | 52 g Eiweiß | 60 g Kohlenhydrate | 18 g Fett',
    'Макросы на порцию:\nКалории 612\nБелки 52 г\nЖиры 18 г\nУглеводы 60 г', 'КБЖУ: 612/52/18/60', 'Nutrition per serving: Calories 612, Protein 52g, Carbs 60g, Fat 18g'].forEach((t) => assert.deepEqual(werte(t), gut, t));
  assert.deepEqual(werte('Gesamt: 1200 kcal, 100g Protein, 120g Carbs, 36g Fett', 4), [300, 25, 30, 9]);
  assert.equal(werte('Gesamt: 1200 kcal, 100g Protein, 120g Carbs, 36g Fett', 0), null); // für wie viele, steht nirgends
  assert.deepEqual(werte('Nährwerte: 1200 kcal\nEiweiß 100 g\nFett 36 g\nKohlenhydrate 120 g', 2), [1200, 100, 120, 36]); // „Eiweiß 100 g“ heißt nicht „je 100 g“
  assert.deepEqual(werte('Nährwerte: 1200 kcal\nEiweiß 100 g\nFett 36 g\nKohlenhydrate 120 g', 2, 560), [600, 50, 60, 18]); // die Schätzung zeigt, dass alles gemeint ist
  assert.deepEqual(werte('КБЖУ на 100 г: 181 ккал, Б 12, Ж 8, У 14'), [181, 12, 14, 8, '100 g']);
  assert.deepEqual(werte('Kalorien pro Stück: 120', 12), [120]);
  assert.equal(werte('Kalorien pro Stück: 120', 2), null);
  assert.equal(werte('Nur 90 Kalorien und 80g Protein!'), null);
  // „45 g Protein pro Portion“ ist keine Zutat, „30 g Protein (Vanille)“ schon
  assert.deepEqual(lang('Zutaten:\n30 g Protein (Vanille)\n250 g Quark\n100 ml Milch\n45g Protein pro Portion\n\nAlles verrühren.\nKalt stellen.'), ['30 g Protein {Vanille}', '250 g Quark', '100 ml Milch']);
});

test('Einstellungen am Thermomix, trockene und feuchte Zutaten, Nummern mit Strich', () => {
  const teig = ohneKi('Pizzateig\n\nZutaten:\n300 g Wasser\n10 g Hefe\n500 g Mehl\n\nZubereitung:\nWasser und Hefe in den Mixtopf geben.\n3 Min./37°C/Stufe 2\nMehl zugeben.\n5 Min. Teigstufe\nIm Ofen backen.');
  assert.deepEqual([zeige(teig).length, saetze(teig)], [3, ['Wasser und Hefe in den Mixtopf geben. 3 Min./37°C/Stufe 2', 'Mehl zugeben.', '5 Min. Teigstufe', 'Im Ofen backen.']]);
  const text = 'Bread\n\nIngredients\nDry Ingredients:\n200 g flour\n1 tsp salt\nWet Ingredients:\n2 eggs\n100 g butter\n\nMethod\nMix Dry Ingredients: In another bowl whisk flour and salt.\nBake for 12 minutes.';
  assert.deepEqual(lang(text, 'en'), ['[Dry Ingredients] 200 g Flour', '[Dry Ingredients] 1 tsp Salt', '[Wet Ingredients] 2 Eggs', '[Wet Ingredients] 100 g Butter']);
  assert.deepEqual(saetze(ohneKi(text, 'en')), ['Mix Dry Ingredients: In another bowl whisk flour and salt.', 'Bake for 12 minutes.']);
  const salat = ohneKi('Nudelsalat\n\nZutaten:\nGewürze (Salz, Paprika-Pulver)\n250 g Nudeln\nMehl für die Arbeitsfläche\n\n1- Nudeln kochen.\n2- Alles vermengen.');
  assert.deepEqual([mitGruppe(salat), saetze(salat)], [['Salz', 'Paprika-Pulver', '250 g Nudeln', 'Mehl (für die Arbeitsfläche)'], ['Nudeln kochen.', 'Alles vermengen.']]);
});

test('Russisch: erzählte Schritte, „А также:“, „З ст.л.“ mit dem Buchstaben statt der Ziffer', () => {
  const plow = ohneKi('Плов\n\nРис - 500 г\nБаранина - 500 г\nМорковь - 3 шт\nА также:\nСоль\nЗира\n\nЛук обжарила до золотистого цвета. Добавила морковь. Тушила 40 минут.\nСверху посыпала зеленью.', 'ru');
  assert.deepEqual([zeige(plow), saetze(plow).length], [['500 г Рис', '500 г Баранина', '3 шт. Морковь', 'Соль', 'Зира'], 2]);
  assert.deepEqual(lang('Торт\n\nТесто:\nМука      5 ст.л.\nЗ ст.л. сахар\n2 яйца\n\nВзбить яйца с сахаром. Выпекать 30 минут.', 'ru'), ['5 ст. л. Мука', '3 ст. л. Сахар', '2 Яйца']);
});

test('Mehrere Zutaten in einer Zeile, Zutaten in Anweisungen, Ofenangaben über zwei Zeilen', () => {
  const r = ohneKi('Käsekuchen\n\nZutaten:\n200g Kekse+100g Butter\n300 g Frischkäse\n1 Bund Dill 2 Eier, 3 EL Öl\nrote Linsen, gewaschen\n\nKekse zerbröseln.\nBacken bei 180 Grad\nOber - Unterhitze\nMittlere Schiene');
  assert.deepEqual([zeige(r), saetze(r)], [['200 g Kekse', '100 g Butter', '300 g Frischkäse', '1 Bund Dill', '2 Eier', '3 EL Öl', 'Rote Linsen'], ['Kekse zerbröseln.', 'Backen bei 180 Grad Ober - Unterhitze. Mittlere Schiene']]);
  const rollen = ohneKi('Hähnchenrollen\n\nZutaten:\n300 g Hähnchen\n9 Reispapier\n( 3 Sekunden beidseitig einweichen )\n\nAlles einrollen.\nMit Öl benetzen (~2g)\nMit 1 Ei bestreichen.');
  assert.deepEqual([mitGruppe(rollen), saetze(rollen)], [['300 g Hähnchen', '9 Reispapier (3 Sekunden beidseitig einweichen)', '2 g Öl', '1 Ei'], ['Alles einrollen.', 'Mit Öl benetzen (ca. 2 g)', 'Mit 1 Ei bestreichen.']]);
});

test('Der Name des Gerichts: halbe Sätze, Ankündigungen und Zusätze', () => {
  const name = (zeile) => titleIn(readSource(`${zeile}\n\nZutaten:\n500 g Mehl\n2 Eier\n250 ml Milch`));
  [['3 Mal perfekter Plätzchenteig', 'Perfekter Plätzchenteig'], ['Dubai Schokolade wie ich sie mach', 'Dubai Schokolade'], ['Variante vom gehypten Kartoffelsalat', 'Kartoffelsalat'], ['Blätterteig- Flammkuchen', 'Blätterteig-Flammkuchen'],
    ['Käsekuchen für 18 bis 20 cm Backform', 'Käsekuchen'], ['Den perfekten Cheesecake findet ihr in meinem Backbuch!', 'Cheesecake'], ['Habt ihr schon meine leckeren Hackfleisch Rouladen gekostet?', 'Hackfleisch Rouladen'], ['(Originales) Gulasch', 'Originales Gulasch'],
    ['Antwort auf @name DUBAI CHEESECAKE', 'Dubai Cheesecake'], ['Das Rezept reicht für 3 bis 4 Portionen', '']].forEach(([zeile, soll]) => assert.equal(name(zeile), soll, zeile));
  assert.equal(titleIn(readSource('Моё любимое тесто для пельменей\n\nМука - 500 г\nВода - 200 мл\nЯйцо - 1 шт')), 'Тесто для пельменей');
  assert.equal(titleIn(readSource('Dubai Schokolade:\n200 g Schokolade\n100 g Pistaziencreme\n50 g Kadayif\n\n#schokolade')), 'Dubai Schokolade');
});

test('Das Vorbereiten der Muster läuft durch und nur einmal', async () => {
  assert.equal(warmUp(), warmUp());
  assert.equal(await warmUp(), true);
});

test('Amerikanische Tassen werden Gramm oder Milliliter, deutsche Tassen und Unbekanntes bleiben', () => {
  const src = readSource('Easy Lasagna\nIngredients\n1 cup hot water\n½ cup minced onion\n2 cups all-purpose flour\n2 cups baby shells\n2-3 cups shredded mozzarella cheese\nInstructions\nPreheat the oven to 375 F. Mix the flour with the water and bake for 25 minutes.');
  const zeile = (re) => src.lines.find((l) => re.test(l.text)).n;
  const kurz = (list) => list.map((i) => [i.about ? 'ca.' : '', i.amount, i.amountMax || '', i.unit, i.name, i.note].filter(Boolean).join(' '));
  const ingredients = [[/hot/, 1, 0, 'Tasse', 'heißes Wasser', ''], [/onion/, 120, 0, 'ml', 'Zwiebel', 'gehackt, entspricht 0,5 Tassen'], [/flour/, 240, 0, 'g', 'Mehl', '2 cups'], [/shells/, 2, 0, 'Tassen', 'Muscheln', ''], [/mozza/, 2, 3, 'Tasse', 'Mozzarella', 'gerieben']]
    .map(([re, amount, amountMax, unit, name, note]) => ({ line: zeile(re), amount, amountMax, unit, name, note }));
  const steps = [{ lines: [zeile(/Preheat/), zeile(/Mix/)], text: 'Den Ofen auf 190 °C vorheizen. Mehl mit Wasser mischen und 25 Minuten backen.' }];
  assert.deepEqual(kurz(checkRecipe({ ingredients, steps }, src, { lang: 'de', language: 'en' }).ingredients), ['ca. 240 ml heißes Wasser', 'ca. 75 g Zwiebel gehackt', 'ca. 240 g Mehl', '2 Tassen Muscheln', 'ca. 220 330 g Mozzarella gerieben']);
  assert.deepEqual(kurz(recipeFromSource(src, 'de').ingredients).slice(0, 3), ['ca. 240 ml Hot water', 'ca. 75 g Minced onion', 'ca. 250 g All-purpose flour']);
  assert.equal(recipeFromSource(src, 'en').ingredients[0].unit, 'cup');
  assert.deepEqual(kurz(recipeFromSource(readSource('Zutaten:\n1 Tasse Milch\n2 Tassen Mehl\n1 Ei\nZubereitung:\nAlles verrühren und 45 Minuten bei 180 Grad backen.'), 'de').ingredients), ['1 Tasse Milch', '2 Tassen Mehl', '1 Ei']);
});

test('Kein Tipp, was schon im Schritt oder bei der Zutat steht; Sternchen und „Ei(er)“ verschwinden', () => {
  const src = readSource('Brötchen über Nacht\nZutaten:\n500 g Mehl*\n1 g frische Hefe (entspricht einer erbsengroßen Menge)\n1 Ei(er)\n800 g Tomaten, geschälte\n\nZubereitung:\nDen Teig verrühren und über Nacht gehen lassen.\nBei 250 °C für etwa 20 Minuten backen mit etwas Dampf.\nTipp: Mit Kürbiskernen bestreuen, bevor sie in den Ofen kommen.');
  const zeile = (re) => src.lines.find((l) => re.test(l.text)).n;
  const out = checkRecipe({
    ingredients: [{ line: zeile(/Mehl/), amount: 500, unit: 'g', name: 'Mehl*' }, { line: zeile(/Hefe/), amount: 1, unit: 'g', name: 'frische Hefe', note: 'entspricht einer erbsengroßen Menge' }, { line: zeile(/Ei\(/), amount: 1, unit: 'Ei(er)', name: 'Ei' }, { line: zeile(/Tomaten/), amount: 800, unit: 'g', name: 'Tomaten, geschälte' }],
    steps: [{ lines: [zeile(/Teig/)], text: 'Den Teig verrühren und über Nacht gehen lassen.' }, { lines: [zeile(/250/)], text: 'Bei 250 °C etwa 20 Minuten mit etwas Dampf backen.' }],
    tips: [{ line: zeile(/250/), text: 'Beim Backen etwas Dampf in den Ofen geben.' }, { line: zeile(/Hefe/), text: '1 g frische Hefe entspricht einer erbsengroßen Menge.' }, { line: zeile(/Kürbis/), text: 'Vor dem Backen mit Kürbiskernen bestreuen.' }],
  }, src, { lang: 'de' });
  assert.deepEqual(out.tips, ['Vor dem Backen mit Kürbiskernen bestreuen.']);
  assert.deepEqual(out.ingredients.slice(2).map((i) => [i.amount, i.unit, i.name, i.note]), [[1, '', 'Ei', ''], [800, 'g', 'Tomaten', 'geschälte']]);
  assert.deepEqual(['Vanilleextrakt *', 'oder Xylit *', 'Mehl* (Type 550)', '2 * 125 g'].map(noStar), ['Vanilleextrakt', 'oder Xylit', 'Mehl (Type 550)', '2 * 125 g']);
});

test('„210 g Butter oder Margarine“ ist eine Zutat, „Salz und Pfeffer“ sind zwei', () => {
  const src = readSource('Kipferl\nZutaten:\n280 g Mehl\n210 g weiche Butter oder Margarine\n1 TL Salz und Pfeffer\nZubereitung:\nAlles verkneten und 12 Minuten backen.');
  const zeile = (re) => src.lines.find((l) => re.test(l.text)).n;
  const { ingredients } = checkRecipe({
    ingredients: [{ line: zeile(/280/), amount: 280, unit: 'g', name: 'Mehl' }, { line: zeile(/210/), amount: 210, unit: 'g', name: 'Butter', note: 'weich' }, { line: zeile(/210/), amount: 210, unit: 'g', name: 'Margarien', note: '' }, { line: zeile(/Salz/), amount: 1, unit: 'TL', name: 'Salz' }, { line: zeile(/Salz/), amount: 1, unit: 'TL', name: 'Pfeffer' }],
    steps: [{ lines: [zeile(/verkneten/)], text: 'Alles verkneten und 12 Minuten backen.' }],
  }, src, { lang: 'de' });
  assert.deepEqual(ingredients.map((i) => `${i.amount} ${i.unit} ${i.name} ${i.note}`.trim()), ['280 g Mehl', '210 g Butter weich, oder Margarine', '1 TL Salz', '1 TL Pfeffer']);
});

test('Namen der KI: „Salz, schwarzer Pfeffer“ sind zwei Zutaten, „geschält“ ist ein Zusatz, „4 Gewürzgurke/n“ ist Mehrzahl', () => {
  const src = readSource('Auflauf\nZutaten:\n800 g Tomaten, geschälte\n4 Gewürzgurke/n\nSalz, schwarzer Pfeffer\n1 Lorbeerblatt\nZubereitung:\nAlles schichten und 30 Minuten bei 180 Grad backen.');
  const zeile = (re) => src.lines.find((l) => re.test(l.text)).n;
  const { ingredients } = checkRecipe({
    ingredients: [{ line: zeile(/Tomaten/), amount: 800, unit: 'g', name: 'Tomaten, geschälte' }, { line: zeile(/gurke/), amount: 4, unit: 'Stück', name: 'Gewürzgurke/n' }, { line: zeile(/Salz/), amount: 0, unit: '', name: 'Salz, schwarzer Pfeffer' }, { line: zeile(/Lorbeer/), amount: 1, unit: 'Lorbeerblatt', name: 'Lorbeerblatt' }],
    steps: [{ lines: [zeile(/schichten/)], text: 'Alles schichten und 30 Minuten bei 180 Grad backen.' }],
  }, src, { lang: 'de' });
  assert.deepEqual(ingredients.map((i) => [i.amount || '', i.unit, i.name, i.note].filter(Boolean).join(' ')), ['800 g Tomaten geschälte', '4 Stück Gewürzgurken', 'Salz', 'schwarzer Pfeffer', '1 Lorbeerblatt']);
});

test('Aus dem Video: Was nur beim Kochen genannt wird, kommt ohne Menge auf die Zutatenliste', () => {
  const src = readSource('Hackfleisch-Pasta\n300 g Pasta\n500 g Hackfleisch\n1 Zwiebel\n2 EL Olivenöl');
  const ingredients = [[1, 300, 'g', 'Pasta'], [2, 500, 'g', 'Hackfleisch'], [3, 1, 'Stück', 'Zwiebel'], [4, 2, 'EL', 'Olivenöl']].map(([k, amount, unit, name]) => ({ line: k + 1, amount, unit, name }));
  const steps = ['Pasta in Salzwasser kochen.', 'Zwiebeln und Hackfleisch in Öl anbraten.', 'Tomatenmark und Knoblauch dazugeben, mit Salz und Pfeffer abschmecken.', 'Knoblauch entfernen und servieren.'].map((text) => ({ lines: [], text }));
  const namen = (open) => checkRecipe({ ingredients, steps }, src, { lang: 'de', open }).ingredients.map((i) => i.name);
  assert.deepEqual(namen(true), ['Pasta', 'Hackfleisch', 'Zwiebel', 'Olivenöl', 'Tomatenmark', 'Knoblauch', 'Salz', 'Pfeffer']);
  assert.deepEqual(namen(false), ['Pasta', 'Hackfleisch', 'Zwiebel', 'Olivenöl']);
});

test('Gruppen: Gewürzzeile in der Marinade, eigene Aufzählung mitten in der Liste, gleichnamige Teile, falscher Artikel', () => {
  const butter = readSource('Butter Chicken\n\nFor the Marinade.\n-2 lb boneless chicken thighs, cubed\n-Seasonings: 1 tbsp red chili powder, 1 tsp salt\n-1/2 cup Greek yogurt\nFor the Sauce:\n-6 tbsp butter\n-Seasonings: 2 tsp cumin, 1 tsp salt\n-1 cup heavy cream\n\n1. Add the chicken to a bowl with all the marinade ingredients. Mix well.\n2. Heat the butter in a large pan. Cook the chicken until golden.');
  assert.deepEqual(butter.lines.filter((l) => l.kind === 'ingr').map((l) => l.group), ['For the Marinade', 'For the Marinade', 'For the Marinade', 'For the Marinade', 'For the Sauce', 'For the Sauce', 'For the Sauce', 'For the Sauce']);
  const suppe = readSource('Manchow soup\n\nIngredients:\n• Oil 2 tbsp\n• Sugar 1 tsp\n• Veggies:\n1. Carrots 1 cup (chopped)\n2. Cabbage ½ cup (shredded)\n• Noodles 200 gm (raw)\n• Corn flour 2 tbsp\n\nMethods:\n• Set a wok on high flame, add oil.\n• Add the chopped veggies and raw noodles and simmer.');
  assert.deepEqual(suppe.lines.filter((l) => l.kind === 'ingr').map((l) => l.group), ['', '', 'Veggies', 'Veggies', '', '']);
  // Zweimal „Dough:“, die KI nennt sie Boden und Deckel
  const kuchen = readSource('Pie\n\nIngredients\n\nDough:\n200 g flour\n100 g butter\n\nFilling:\n3 apples\n\nDough:\n50 g flour\n20 g butter\n\nMix and bake for 30 minutes.');
  const zutat = (line, amount, name, group) => ({ line, amount, unit: 'g', name, group });
  const r = checkRecipe({ ingredients: [zutat(4, 200, 'Mehl', 'Für das Teig'), zutat(5, 100, 'Butter', 'Für das Teig'), { line: 7, amount: 3, unit: '', name: 'Äpfel', group: 'Für die Füllung' }, zutat(9, 50, 'Mehl', 'Deckel'), zutat(10, 20, 'Butter', 'Deckel')], steps: [{ lines: [11], text: 'Mischen und 30 Minuten backen.', minutes: 30 }] }, kuchen, { lang: 'de', sameLang: false });
  assert.deepEqual(r.ingredients.map((i) => i.group), ['Für den Teig', 'Für den Teig', 'Für die Füllung', 'Deckel', 'Deckel']);
});

test('Aus der frischen Probe: „14.л“, Saft einer halben Zitrone, glatte Zahlen aus Pfund, ein englisches Wort, Name mit Kommas', () => {
  assert.deepEqual(zeige(ohneKi('Pasta\n\nIngredients:\n5 cups short pasta (340-390 grams)\n3 cups water\n2 cups flour\n1 tsp salt\n\nBoil the pasta for 10 minutes.')), ['340–390 g Short pasta', '720 ml Water', '250 g Flour', '1 TL Salt']);
  assert.deepEqual(zeige(ohneKi('Курица\nЧто надо:\nКартошка - 5-6шт\nСоль - 14.л\nПерец - 0,54.л\nМолоко - 14 л\n\nВсё смешать и запечь 40 минут.', 'ru')).slice(1), ['1 ч. л. Соль', '0.5 ч. л. Перец', '14 л Молоко']);
  const src = readSource('Bowl\n\nIngredients:\n1 pound Italian sausage\n2 lbs chicken thighs\n1 tsp garlic powder\nJuice of 1/2 lemon\nzest of 2 limes\n\n1. Cook the sausage and the chicken for 10 minutes.\n2. Add garlic powder and lemon juice.');
  const r = checkRecipe({ ingredients: [{ line: 3, amount: 453.59, unit: 'g', name: 'Italienische Wurst' }, { line: 4, amount: 907, unit: 'g', name: 'Hähnchenschenkel' }, { line: 5, amount: 1, unit: 'TL', name: 'Garlic Powder' }, { line: 6, amount: 0.5, unit: 'Stück', name: 'Zitronensaft', note: 'Saft von einer halben Zitrone' }, { line: 7, amount: 2, unit: 'Schale', name: 'Limetten', note: 'fein' }], steps: [{ lines: [8], text: 'Wurst und Hähnchen 10 Minuten braten.', minutes: 10 }, { lines: [9], text: 'Knoblauchpulver und Zitronensaft zugeben.', minutes: 0 }] }, src, { lang: 'de', sameLang: false });
  const klein = checkRecipe({ ingredients: [{ line: 3, amount: 450, unit: 'g', name: 'wurst' }, { line: 7, amount: 2, unit: 'stk', name: 'Limetten' }], steps: [{ lines: [8], text: 'Braten.', minutes: 10 }] }, src, { lang: 'de', sameLang: false });
  assert.deepEqual(klein.ingredients.map((i) => `${i.unit} ${i.name}`), ['g Wurst', 'Stück Limetten']);
  assert.deepEqual(r.ingredients.map((i) => [i.amount, i.unit, i.name, i.note].filter(Boolean).join(' ')), ['450 g Italienische Wurst', '900 g Hähnchenschenkel', '1 TL Garlic Powder', '0.5 Zitrone Saft', '2 Limetten Schale, fein']);
  assert.deepEqual(leftAlone({ title: 'Bowl', description: '', ingredients: r.ingredients.map((i) => ({ group: '', note: '', ...i })), steps: r.steps }, src, 'de').map(([o, key]) => o[key]), ['Garlic Powder']);
  assert.equal(titleIn(readSource('Einfach, Saftig, Karottenkuchen\n\nZutaten:\n400 g Zucker\n4 Eier\n350 g Karotten\n\nAlles verrühren und 60 Minuten backen.')), 'Karottenkuchen');
});
