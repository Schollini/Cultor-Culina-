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
    const data = ki({ modell, body, v: vorlage(body) });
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
  assert.deepEqual(modelle, [MODELS[0].id, MODELS[1].id]);
  await recipeFromText(TEXT);
  assert.deepEqual(modelle.slice(2), [MODELS[1].id]);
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
