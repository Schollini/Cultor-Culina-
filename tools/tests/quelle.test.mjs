// Vorlage in Zeilen teilen und prüfen, was die KI daraus gemacht hat: nichts verloren, nichts verändert, nichts erfunden
import test from 'node:test';
import assert from 'node:assert/strict';
import { introOf, checkRecipe, durationMinutes, isWhole, languageOf, numberedText, pageSource, readSource, recipeFromSource, servingsIn, tinIn, titleIn } from '../../js/quelle.js';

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
  // Kein Name zu finden: der Anfang des Satzes, aber nie mitten im Wort abgeschnitten
  assert.match(name('Was sind eure Lieblingsgerichte aus der Kindheit, die heute wirklich viel zu wenig Aufmerksamkeit bekommen?'), /^Was sind eure Lieblingsgerichte aus der Kindheit, .*\p{L}…$/u);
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
    ['1 Zwiebel', '1 EL Öl', '0.5 Paprika', '0.5 l Milch', '2 Eier', 'Blätter Basilikum', '300 g Nudeln']);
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
