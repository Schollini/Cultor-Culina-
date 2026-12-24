// Vorlage in Zeilen teilen und prüfen, was die KI daraus gemacht hat: nichts verloren, nichts verändert, nichts erfunden
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkRecipe, durationMinutes, isWhole, numberedText, pageSource, readSource, recipeFromSource, servingsIn } from '../../js/quelle.js';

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
