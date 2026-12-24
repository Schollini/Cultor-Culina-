// Echte TikTok-Beschreibung (Hot Honey Mozzarella Sticks): alle 6 Schritte müssen bleiben.
// Die KI wird mit einer typischen Antwort simuliert (Schritte leicht umformuliert, dazu die Zeilen der Vorlage).
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeStorage, kiAntwort, vorlage } from './helfer.mjs';
import { fetchTikTokMeta, recipeFromLink, setKey, TIKTOK_WORKER } from '../../js/ai.js';

const link = 'https://vm.tiktok.com/OfflineSticks/';
const q = [
  'Knoblauchpulver, Zwiebelpulver, geräuchertes Paprikapulver, Cayennepfeffer, schwarzen Pfeffer und Salz in die Panko-Brösel einrühren (oder auf Mehl und Panko aufteilen). Drei flache Schalen bereitstellen: Mehl, verquirlte Eier und gewürzte Panko.',
  'Jeden Mozzarella-Stick in Mehl wenden, ins verquirlte Ei tauchen und fest in die Panko drücken. Noch einmal in Ei und Panko wenden, damit die Panade komplett ohne Lücken verschließt.',
  'Die panierten Sticks auf ein mit Backpapier ausgelegtes Blech legen und 15–30 Min. einfrieren, bis sie fest sind, damit beim Frittieren kein Käse austritt.',
  'Öl in einem schweren Topf oder Fritteuse auf 175 °C erhitzen. Die gefrorenen Sticks portionsweise 3–4 Min. frittieren, bis sie tief goldbraun und knusprig sind. Auf einem Gitter abtropfen lassen.',
  'Butter in einem kleinen Topf bei mittlerer bis niedriger Hitze schmelzen. Den gehackten Knoblauch zugeben und 1 Min. anbraten, bis er duftet, dann braunen Zucker, Honig, Paprikapulver und scharfe Sauce einrühren. 1–2 Min. sanft köcheln lassen, bis es blubbert und schön glänzt.',
  'Die warme Hot-Honey-Sauce großzügig über die knusprigen Mozzarella-Sticks träufeln und sofort servieren.',
];
const desc = 'HOT HONEY MOZZARELLA STICKS\nZUTATEN\n3 Mozzarella\n120 g Mehl\n3 Eier\n120 g Panko\n60 g Butter\n120 ml Honig\nANLEITUNG\n' +
  q.map((s, i) => `${i + 1}. ${s}`).join('\n') + '\n#recipe #cooking';

const schritte = [
  'Gewürze unter das Panko mischen. Drei Schalen mit Mehl, Ei und Panko vorbereiten.',
  'Die Sticks in Mehl wälzen, in Ei tauchen und in Panko drücken. Wiederholen, bis die Panade lückenlos ist.',
  'Die panierten Sticks auf ein Blech mit Backpapier legen und 15 bis 30 Minuten einfrieren.',
  'Öl auf 175 °C erhitzen. Die gefrorenen Sticks 3 bis 4 Minuten frittieren und abtropfen lassen.',
  'Butter schmelzen, Knoblauch anbraten, Zucker, Honig, Paprika und scharfe Sauce einrühren und köcheln lassen.',
  'Die warme Sauce über die Sticks träufeln und servieren.',
];
const antwort = (v, welche = [0, 1, 2, 3, 4, 5], zeilen = (i) => v.zeilen(q[i])) => ({
  isRecipe: true, title: 'Hot Honey Mozzarella Sticks', language: 'de', complete: true, recipes: 1,
  ingredients: [['Mozzarella', 3, 'Stück'], ['Mehl', 120, 'g'], ['Eier', 3, 'Stück'], ['Panko', 120, 'g'], ['Butter', 60, 'g'], ['Honig', 120, 'ml']]
    .map(([name, amount, unit]) => ({ line: v.zeile(name), name, amount, unit })),
  steps: welche.map((i) => ({ text: schritte[i], lines: zeilen(i), minutes: 0 })),
});

async function importiere(ki) {
  fakeStorage(); setKey('offline');
  let anfragen = 0;
  globalThis.fetch = async (input, init) => {
    const url = new URL(input);
    if (url.origin === TIKTOK_WORKER && url.pathname === '/') return Response.json({ ok: true, desc });
    if (url.hostname === 'generativelanguage.googleapis.com' && url.pathname.endsWith(':generateContent')) { anfragen += 1; return kiAntwort(ki(vorlage(JSON.parse(init.body)))); }
    return new Response(null, { status: 400 });
  };
  const { recipe } = await recipeFromLink(link, { meta: await fetchTikTokMeta(link) });
  return { recipe, anfragen };
}

test('Alle sechs Schritte der Käsestangen bleiben erhalten, kein „unvollständig“', async () => {
  const { recipe, anfragen } = await importiere((v) => antwort(v));
  assert.equal(recipe.steps.length, 6);
  assert.deepEqual(recipe.ingredients.map((i) => i.amount), [3, 120, 3, 120, 60, 120]);
  assert.notEqual(recipe.incomplete, true);
  assert.equal(anfragen, 1);
});

test('Verlorene Zeiten kommen aus der Vorlage zurück', async () => {
  const { recipe } = await importiere((v) => antwort(v));
  assert.match(recipe.steps[4].text, /1–2 Min\./); // im Schritt der KI steht nur „köcheln lassen“
});

test('Lässt die KI nummerierte Schritte aus, werden sie wörtlich aus der Quelle ergänzt', async () => {
  const { recipe, anfragen } = await importiere((v) => antwort(v, [0, 3, 4, 5]));
  const text = recipe.steps.map((s) => s.text).join('\n');
  assert.match(text, /Mehl wenden/);
  assert.match(text, /einfrieren/);
  assert.ok(text.indexOf('Mehl wenden') < text.indexOf('einfrieren') && text.indexOf('einfrieren') < text.indexOf('175 °C'), 'in der richtigen Reihenfolge');
  assert.notEqual(recipe.incomplete, true);
  assert.equal(anfragen, 1);
});

test('Falsche Zeilennummern der KI (Schritt 2 und 3): alle Schritte bleiben, kein Hinweis, nichts doppelt', async () => {
  const { recipe } = await importiere((v) => antwort(v, undefined, (i) => (i === 1 || i === 2 ? [v.zeile('Mozzarella')] : v.zeilen(q[i]))));
  assert.equal(recipe.steps.length, 6);
  assert.notEqual(recipe.incomplete, true);
});
