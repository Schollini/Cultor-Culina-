// Echte TikTok-Beschreibung (Hot Honey Mozzarella Sticks): alle 6 Schritte müssen bleiben.
// Die KI wird mit einer typischen Antwort simuliert (Schritt = leicht umformuliert, Zitat = wörtlich).
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeStorage } from './helfer.mjs';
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

const answer = {
  isRecipe: true, title: 'Hot Honey Mozzarella Sticks',
  ingredients: [['Mozzarella', 3, 'Stück'], ['Mehl', 120, 'g'], ['Eier', 3, 'Stück'], ['Panko', 120, 'g'], ['Butter', 60, 'g'], ['Honig', 120, 'ml']]
    .map(([name, amount, unit]) => ({ name, amount, unit })),
  steps: [
    'Gewürze unter das Panko mischen. Drei Schalen mit Mehl, Ei und Panko vorbereiten.',
    'Die Sticks in Mehl wälzen, in Ei tauchen und in Panko drücken. Wiederholen, bis die Panade lückenlos ist.',
    'Die panierten Sticks auf ein Blech mit Backpapier legen und 15 bis 30 Minuten einfrieren.',
    'Öl auf 175 °C erhitzen. Die gefrorenen Sticks 3 bis 4 Minuten frittieren und abtropfen lassen.',
    'Butter schmelzen, Knoblauch anbraten, Zucker, Honig, Paprika und scharfe Sauce einrühren und köcheln lassen.',
    'Die warme Sauce über die Sticks träufeln und servieren.',
  ].map((text, i) => ({ text, quote: q[i], minutes: 0 })),
};

test('Alle sechs Schritte der Käsestangen bleiben erhalten, kein „unvollständig“', async () => {
  fakeStorage(); setKey('offline');
  globalThis.fetch = async (input, init) => {
    const url = new URL(input);
    if (url.origin === TIKTOK_WORKER && url.pathname === '/') return Response.json({ ok: true, desc });
    if (url.hostname === 'generativelanguage.googleapis.com' && url.pathname.endsWith(':generateContent'))
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(init.body && JSON.parse(init.body).tools ? { isRecipe: false } : answer) }] } }] });
    return new Response(null, { status: 400 });
  };
  const meta = await fetchTikTokMeta(link);
  const { recipe } = await recipeFromLink(link, { meta });
  assert.equal(recipe.steps.length, 6);
  assert.notEqual(recipe.incomplete, true);
});

test('Lässt die KI nummerierte Schritte aus, werden sie wörtlich aus der Quelle ergänzt', async () => {
  fakeStorage(); setKey('offline');
  const short = { ...answer, steps: [0, 3, 4, 5].map(i => answer.steps[i]) };
  globalThis.fetch = async (input, init) => {
    const url = new URL(input);
    if (url.origin === TIKTOK_WORKER && url.pathname === '/') return Response.json({ ok: true, desc });
    if (url.hostname === 'generativelanguage.googleapis.com')
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(JSON.parse(init.body).tools ? { isRecipe: false } : short) }] } }] });
    return new Response(null, { status: 400 });
  };
  const meta = await fetchTikTokMeta(link);
  const { recipe } = await recipeFromLink(link, { meta });
  assert.equal(recipe.steps.length, 6);
  assert.match(recipe.steps[1].text, /Mehl wenden/);
  assert.match(recipe.steps[2].text, /einfrieren/);
  assert.notEqual(recipe.incomplete, true);
});

test('Zitat der KI nicht wörtlich (Schritt 2 und 3): Schritte kommen aus der Quelle, kein Hinweis', async () => {
  fakeStorage(); setKey('offline');
  const loose = { ...answer, steps: answer.steps.map((s, i) => i === 1 || i === 2 ? { ...s, quote: 'Wende jeden Stick in Mehl, Ei und Panko.' } : s) };
  globalThis.fetch = async (input, init) => {
    const url = new URL(input);
    if (url.origin === TIKTOK_WORKER && url.pathname === '/') return Response.json({ ok: true, desc });
    if (url.hostname === 'generativelanguage.googleapis.com')
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(JSON.parse(init.body).tools ? { isRecipe: false } : loose) }] } }] });
    return new Response(null, { status: 400 });
  };
  const meta = await fetchTikTokMeta(link);
  const { recipe } = await recipeFromLink(link, { meta });
  assert.equal(recipe.steps.length, 6);
  assert.notEqual(recipe.incomplete, true);
});
