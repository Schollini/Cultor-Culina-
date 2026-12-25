// Was passiert, wenn Google nicht mitspielt: Antwortform abgelehnt, Tageskontingent leer, Video gesperrt, KI ganz weg
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeStorage, kiAntwort, vorlage } from './helfer.mjs';
import { fetchYouTubeMeta, finishRecipe, MODELS, recipeFromLink, recipeFromPhotos, recipeFromText, setKey, TIKTOK_WORKER } from '../../js/ai.js';

const TEXT = 'Tomatennudeln\nZutaten:\nFür die Soße:\n2-3 EL Tomatenmark\nca. 150 g Sahne\nFür die Nudeln:\n300 g Nudeln, am besten Penne\n\nZubereitung:\n1. Nudeln 10 Minuten kochen.\n2. Tomatenmark und Sahne dazugeben und servieren.\nTipp: Etwas Nudelwasser macht die Soße cremiger.';
const rezept = (v, mehr = {}) => ({
  isRecipe: true, title: 'Cremige Tomatennudeln', language: 'de', complete: true, recipes: 1, servings: 2, servingsGuess: true,
  ingredients: [['Tomatenmark', 2, 'EL'], ['Sahne', 150, 'g'], ['Nudeln', 300, 'g']].map(([name, amount, unit]) => ({ line: v.zeile(name), name, amount, unit })),
  steps: [['Nudeln 10 Minuten kochen.', 'kochen'], ['Tomatenmark und Sahne zugeben, servieren.', 'servieren']].map(([text, wort]) => ({ text, lines: [v.zeile(wort)], minutes: 0 })),
  nutrition: { per100g: { kcal: 180 }, perServing: { kcal: 700, grams: 390 }, note: '' },
  ...mehr,
});
// ki({ modell, body, v }) → Antwort oder fertige Response. Liefert die Liste der gefragten Modelle.
function google(ki, worker = null) {
  fakeStorage(); setKey('offline');
  const modelle = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(input);
    if (url.origin === TIKTOK_WORKER) return Response.json(worker || { ok: false }, { status: worker?.ok ? 200 : 404 });
    const modell = url.pathname.match(/models\/([^:]+)/)[1];
    modelle.push(modell);
    const body = JSON.parse(init.body);
    const data = await ki({ modell, body, v: vorlage(body) });
    return data instanceof Response ? data : kiAntwort(data);
  };
  return modelle;
}
const fehler = (status, message, details = []) => Response.json({ error: { message, details } }, { status });
const TAG_LEER = () => fehler(429, 'You exceeded your current quota', [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }]);

test('Google lehnt die Antwortform ab: dieselbe Frage noch einmal mit der Form im Text, danach gleich so', async () => {
  const formen = [];
  const modelle = google(({ body, v }) => {
    const form = !!body.generationConfig.responseJsonSchema;
    formen.push(form);
    if (form) return fehler(400, 'The specified schema produces a constraint that has too many states for serving.');
    assert.match(body.contents[0].parts.at(-1).text, /^Antworte nur mit JSON.*\n\{"type":"object"/);
    return rezept(v);
  });
  const { recipe } = await recipeFromText(TEXT);
  assert.equal(recipe.title, 'Cremige Tomatennudeln');
  assert.deepEqual([recipe.ingredients[0].amount, recipe.ingredients[0].amountMax], [2, 3]);
  await recipeFromText(TEXT);
  assert.deepEqual(formen, [true, false, false]);
  assert.equal(new Set(modelle).size, 1);
});

test('KI weg, später fertigstellen: Die gespeicherten Zeilen sind die Vorlage, nichts geht verloren', async () => {
  google(() => fehler(503, 'overloaded'));
  const { recipe: roh } = await recipeFromText(TEXT);
  assert.equal(roh.noAi, true);
  assert.deepEqual(roh.ingredients.map((i) => [i.group, i.amount, i.amountMax || 0, !!i.about, i.unit, i.name, i.note]), [
    ['Für die Soße', 2, 3, false, 'EL', 'Tomatenmark', ''], ['Für die Soße', 150, 0, true, 'g', 'Sahne', ''], ['Für die Nudeln', 300, 0, false, 'g', 'Nudeln', 'am besten Penne']]);
  await assert.rejects(finishRecipe(roh)); // immer noch weg: Das Rezept bleibt, wie es ist

  let gesehen = [];
  google(({ v }) => { gesehen = v.lines.map((l) => l.text); return rezept(v, { ingredients: rezept(v).ingredients.slice(0, 2) }); }); // vergisst die Nudeln
  const { recipe } = await finishRecipe(roh);
  assert.deepEqual(gesehen, ['Für die Soße:', '2–3 EL Tomatenmark', 'ca. 150 g Sahne', 'Für die Nudeln:', '300 g Nudeln, am besten Penne', 'Nudeln 10 Minuten kochen.', 'Tomatenmark und Sahne dazugeben und servieren.', 'Tipp: Etwas Nudelwasser macht die Soße cremiger.']);
  assert.deepEqual(recipe.ingredients.map((i) => [i.group, i.amount, i.amountMax || 0, !!i.about, i.name]), [['Für die Soße', 2, 3, false, 'Tomatenmark'], ['Für die Soße', 150, 0, true, 'Sahne'], ['Für die Nudeln', 300, 0, false, 'Nudeln']]);
  assert.deepEqual([recipe.title, recipe.nutrition.perServing.kcal, recipe.problem, 'noAi' in recipe, 'isRecipe' in recipe], ['Cremige Tomatennudeln', 700, '', false, false]);
});

test('KI weg, und in der Beschreibung stehen nur Zutaten: Teilrezept statt Fehlermeldung', async () => {
  google(() => fehler(503, 'overloaded'));
  const { recipe } = await recipeFromLink('https://www.tiktok.com/@koch/video/1', { meta: { desc: 'Toffifee-Schnitten\n20 x 20cm Form\n350 g Butterkekse\n150 g Butter\n200 g Kondensmilch\n#backen' } });
  assert.deepEqual([recipe.title, recipe.ingredients.length, recipe.steps.length, recipe.incomplete, recipe.noAi, recipe.yield], ['Toffifee-Schnitten', 3, 0, true, true, 'Form 20 x 20 cm']);
});

test('YouTube: privates oder gelöschtes Video wird so benannt und nicht dem Schlüssel angelastet', async () => {
  google(() => fehler(403, 'The caller does not have permission'));
  await assert.rejects(recipeFromLink('https://youtu.be/abcdefghijk'), /privat, gesperrt oder gelöscht/);
  await assert.rejects(recipeFromText(TEXT), /keine Berechtigung/);
  google(() => ({}), { ok: false, gone: true });
  assert.deepEqual(await fetchYouTubeMeta('abcdefghijk'), { gone: true });
});

// Ab hier merkt sich die App leere Kontingente, darum stehen diese Tests am Ende
test('Tageskontingent leer: Das nächste Modell springt ein, beim nächsten Rezept gleich zuerst', async () => {
  const modelle = google(({ modell, v }) => (modell === MODELS[0].id ? TAG_LEER() : rezept(v)));
  await recipeFromText(TEXT);
  assert.deepEqual(modelle, [MODELS[0].id, 'gemini-3.5-flash-lite']); // das schnelle mit dem größten Kontingent
  await recipeFromText(TEXT);
  assert.deepEqual(modelle.slice(2), ['gemini-3.5-flash-lite']);
});

test('Alle Kontingente leer: Text wird trotzdem ein Rezept, bei Fotos steht da, ab wann es weitergeht', async () => {
  const modelle = google(TAG_LEER);
  const { recipe } = await recipeFromText(TEXT);
  assert.equal(recipe.noAi, true);
  assert.equal(modelle.length, 5); // drei wählbare Modelle und zwei als Reserve
  assert.equal(new Set(modelle).size, 5);
  globalThis.FileReader = class { readAsDataURL() { this.result = 'data:image/jpeg;base64,eA=='; queueMicrotask(() => this.onload()); } };
  await assert.rejects(recipeFromPhotos([new Blob(['x'], { type: 'image/jpeg' })]), /für heute sind aufgebraucht\. Neue gibt es ab \d\d:\d\d Uhr/);
});

// Ab hier läuft die Uhr der App in großen Schritten, zwei Tage später: Leere Kontingente und Pausen von oben gelten nicht mehr
const HAENGT = () => new Promise(() => {});
async function mitUhr(t, tage, lauf) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() + tage * 86400000 });
  let fertig = false;
  const start = Date.now();
  const antwort = lauf().finally(() => { fertig = true; });
  antwort.catch(() => {});
  while (!fertig && Date.now() - start < 120000) {
    for (let k = 0; k < 4; k += 1) await new Promise((r) => setImmediate(r));
    if (!fertig) t.mock.timers.tick(250);
  }
  return { ...(await antwort), sekunden: Math.round((Date.now() - start) / 1000) };
}

test('Hängt das gewählte Modell, rechnet nach 7 Sekunden ein schnelles mit und gewinnt', async (t) => {
  const modelle = google(({ modell, v }) => (modell === MODELS[0].id ? HAENGT() : rezept(v)));
  const { recipe, sekunden } = await mitUhr(t, 2, () => recipeFromText(TEXT));
  assert.deepEqual([recipe.title, recipe.noAi, modelle], ['Cremige Tomatennudeln', undefined, [MODELS[0].id, 'gemini-3.5-flash-lite']]);
  assert.ok(sekunden >= 7 && sekunden <= 9, `${sekunden} s`);
});

test('Beide großen Modelle hängen, ein schnelles ist überlastet: Das nächste antwortet, beim nächsten Mal kommt es zuerst', async (t) => {
  const modelle = google(({ modell, v }) => (/flash$/.test(modell) ? HAENGT() : modell === 'gemini-3.5-flash-lite' ? fehler(503, 'high demand') : rezept(v)));
  const { recipe, sekunden } = await mitUhr(t, 4, () => recipeFromText(TEXT));
  assert.deepEqual([recipe.title, modelle], ['Cremige Tomatennudeln', [MODELS[0].id, 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']]);
  assert.ok(sekunden <= 9, `${sekunden} s`); // am 25.12.2026 hat genau dieser Fall die ganzen 30 Sekunden gekostet, ohne Rezept
});

test('Alle Modelle kurz überlastet: Nach einer Pause fragt die App noch einmal, statt aufzugeben', async (t) => {
  const oft = {};
  const modelle = google(({ modell, v }) => { oft[modell] = (oft[modell] || 0) + 1; return oft[modell] < 2 ? fehler(503, 'overloaded') : rezept(v); });
  const { recipe, sekunden } = await mitUhr(t, 6, () => recipeFromText(TEXT));
  assert.deepEqual([recipe.title, recipe.noAi, new Set(modelle).size, modelle.length], ['Cremige Tomatennudeln', undefined, 5, 6]);
  assert.ok(sekunden >= 3 && sekunden <= 5, `${sekunden} s`);
});

test('KI weg: Name aus den Zutaten, Nährwerte aus dem Beitrag, und das Original ist zum Fertigstellen gemerkt', async (t) => {
  const desc = 'dann könnt ihr gerne\nbei FITNA und PROTI den\nRabattcode: KOCH10\nbenutzen\n*Anzeige\n\nNährwerte (alles insgesamt)\n837kcal, 63g K, 105g E, 16g F\n\nPerfekt für 2 Portionen\n\nZutaten:\n- 300g Hähnchen Geschnetzeltes\n- 50g Frischkäse\n- 1 Packung Mozzarella\n- 9x Reispapier\n\n- Alles einrollen und mit Öl benetzen (~2g)\nBACKOFEN: 180 Grad Umluft ~ 20min';
  google(() => fehler(503, 'overloaded'));
  const { recipe: roh, src } = await mitUhr(t, 8, () => recipeFromLink('https://www.tiktok.com/@koch/video/2', { meta: { desc } }));
  assert.deepEqual([roh.title, roh.noAi, roh.servings, roh.ingredients.length, roh.steps.map((s) => s.text)], ['Reispapier mit Hähnchen und Mozzarella', true, 2, 5, ['Alles einrollen und mit Öl benetzen (ca. 2 g)', 'Backofen: 180 Grad Umluft ca. 20 min']]);
  assert.deepEqual([roh.nutrition.perServing.kcal, roh.nutrition.perServing.protein, roh.nutrition.note], [419, 52.5, 'Nährwerte laut Beitrag']);
  t.mock.timers.reset();

  // Später: Die KI bekommt das Original zu sehen, nicht die gespeicherte Notlösung. Ihre Schätzung ersetzt die Angabe im Beitrag nicht
  let gesehen = '';
  google(({ v }) => { gesehen = v.text; return { ...rezept(v), title: 'Knusprige Reispapier-Rollen', servings: 2, servingsGuess: false,
    ingredients: [['Geschnetzeltes', 300, 'g'], ['Frischkäse', 50, 'g'], ['Mozzarella', 1, 'Packung'], ['Reispapier', 9, '']].map(([name, amount, unit]) => ({ line: v.zeile(name), name, amount, unit })),
    steps: [['Alles einrollen und mit Öl benetzen.', 'einrollen'], ['Bei 180 °C Umluft 20 Minuten backen.', '180 Grad']].map(([text, wort]) => ({ text, lines: [v.zeile(wort)], minutes: 0 })) }; });
  const { recipe } = await mitUhr(t, 10, () => finishRecipe(JSON.parse(JSON.stringify(roh)), JSON.parse(JSON.stringify(src))));
  assert.match(gesehen, /300g Hähnchen Geschnetzeltes/);
  assert.deepEqual([recipe.title, recipe.noAi, recipe.nutrition.perServing.kcal, recipe.ingredients.length >= 4, recipe.steps.length], ['Knusprige Reispapier-Rollen', undefined, 419, true, 2]);
});
