// Echte englische TikTok-Beschreibung (Käsestangen, Schritte inline nummeriert, ohne Zeilenumbruch).
// Die KI liefert deutsche Schritte mit englischem Zitat. Alle 6 müssen bleiben.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeStorage } from './helfer.mjs';
import { fetchTikTokMeta, recipeFromLink, setKey, TIKTOK_WORKER } from '../../js/ai.js';

const link = 'https://vm.tiktok.com/OfflineEn/';
const desc = readFileSync(new URL('./daten/kaesestangen-en.txt', import.meta.url), 'utf8').trim();
const body = desc.split('INSTRUCTIONS ')[1].split(' #recipe')[0];
const quotes = body.split(/ (?=\d\. )/).map(s => s.replace(/^\d\. /, ''));
const de = [
  'Gewürze unter das Panko mischen. Drei Schalen mit Mehl, Ei und Panko vorbereiten.',
  'Jeden Stick in Mehl wenden, in Ei tauchen und in Panko drücken. Wiederholen, bis die Panade lückenlos ist.',
  'Die panierten Sticks auf ein Blech mit Backpapier legen und 15 bis 30 Minuten einfrieren.',
  'Öl auf 175 °C erhitzen. Die gefrorenen Sticks 3 bis 4 Minuten frittieren und abtropfen lassen.',
  'Butter schmelzen, Knoblauch anbraten, Zucker, Honig, Paprika und scharfe Sauce einrühren und köcheln lassen.',
  'Die warme Sauce über die Sticks träufeln und servieren.',
];
const make = (steps) => ({
  isRecipe: true, title: 'Heiße Honig-Mozzarella-Käsestangen', language: 'en',
  ingredients: [['Mozzarella', 3, 'Stück'], ['Mehl', 120, 'g'], ['Eier', 3, 'Stück'], ['Panko', 120, 'g'], ['Butter', 60, 'g'], ['Honig', 120, 'ml']].map(([name, amount, unit]) => ({ name, amount, unit })),
  steps,
});
async function run(steps) {
  fakeStorage(); setKey('offline');
  const answer = make(steps);
  globalThis.fetch = async (input, init) => {
    const url = new URL(input);
    if (url.origin === TIKTOK_WORKER && url.pathname === '/') return Response.json({ ok: true, desc });
    if (url.hostname === 'generativelanguage.googleapis.com')
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(JSON.parse(init.body).tools ? { isRecipe: false } : answer) }] } }] });
    return new Response(null, { status: 400 });
  };
  const meta = await fetchTikTokMeta(link);
  return (await recipeFromLink(link, { meta })).recipe;
}

test('Englisches Original, KI liefert 6 deutsche Schritte mit englischem Zitat: alle bleiben', async () => {
  assert.equal(quotes.length, 6);
  const r = await run(de.map((text, i) => ({ text, quote: quotes[i], minutes: 0 })));
  assert.equal(r.steps.length, 6);
  assert.notEqual(r.incomplete, true);
});

test('Zitate leicht ungenau: Schritte bleiben, wenn die Quelle sie belegt', async () => {
  const r = await run(de.map((text, i) => ({ text, quote: quotes[i].replace(/\.$/, '').slice(0, 70), minutes: 0 })));
  assert.equal(r.steps.length, 6);
});

test('Lässt die KI Schritt 2 und 3 aus: kein falsches „fertig“, kein englischer Text im Rezept', async () => {
  const r = await run([0, 3, 4, 5].map(i => ({ text: de[i], quote: quotes[i], minutes: 0 })));
  assert.equal(r.incomplete, true);
  assert.ok(r.steps.every(s => !/\b(?:the|into|until)\b/i.test(s.text)));
});

test('Gleich viele Schritte wie Listenpunkte: alle bleiben, auch bei frei erfundenen Zitaten', async () => {
  const r = await run(de.map((text) => ({ text, quote: 'Mix everything and cook it', minutes: 0 })));
  assert.equal(r.steps.length, 6);
  assert.notEqual(r.incomplete, true);
});

test('Erste KI-Antwort unvollständig, zweite vollständig: die App fragt einmal nach', async () => {
  fakeStorage(); setKey('offline');
  let calls = 0;
  const bad = make([0, 3, 4, 5].map(i => ({ text: de[i], quote: quotes[i], minutes: 0 })));
  const good = make(de.map((text, i) => ({ text, quote: quotes[i], minutes: 0 })));
  globalThis.fetch = async (input, init) => {
    const url = new URL(input);
    if (url.origin === TIKTOK_WORKER && url.pathname === '/') return Response.json({ ok: true, desc });
    if (url.hostname === 'generativelanguage.googleapis.com') {
      if (JSON.parse(init.body).tools) return Response.json({ candidates: [{ content: { parts: [{ text: '{"isRecipe":false}' }] } }] });
      calls += 1;
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(calls === 1 ? bad : good) }] } }] });
    }
    return new Response(null, { status: 400 });
  };
  const meta = await fetchTikTokMeta(link);
  const { recipe } = await recipeFromLink(link, { meta });
  assert.equal(calls, 2);
  assert.equal(recipe.steps.length, 6);
  assert.notEqual(recipe.incomplete, true);
});
