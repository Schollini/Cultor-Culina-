// Echte englische TikTok-Beschreibung (Käsestangen, Schritte inline nummeriert, ohne Zeilenumbruch).
// Die KI liefert deutsche Schritte und nennt die englischen Zeilen, aus denen sie stammen. Alle 6 müssen bleiben.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeStorage, kiAntwort, vorlage } from './helfer.mjs';
import { fetchTikTokMeta, recipeFromLink, setKey, TIKTOK_WORKER } from '../../js/ai.js';

const link = 'https://vm.tiktok.com/OfflineEn/';
const desc = readFileSync(new URL('./daten/kaesestangen-en.txt', import.meta.url), 'utf8').trim();
const body = desc.split('INSTRUCTIONS ')[1].split(' #recipe')[0];
const quellen = body.split(/ (?=\d\. )/).map((s) => s.replace(/^\d\. /, ''));
const de = [
  'Gewürze unter das Panko mischen. Drei Schalen mit Mehl, Ei und Panko vorbereiten.',
  'Jeden Stick in Mehl wenden, in Ei tauchen und in Panko drücken. Wiederholen, bis die Panade lückenlos ist.',
  'Die panierten Sticks auf ein Blech mit Backpapier legen und 15 bis 30 Minuten einfrieren.',
  'Öl auf 175 °C erhitzen. Die gefrorenen Sticks 3 bis 4 Minuten frittieren und abtropfen lassen.',
  'Butter schmelzen, Knoblauch anbraten, Zucker, Honig, Paprika und scharfe Sauce einrühren und köcheln lassen.',
  'Die warme Sauce über die Sticks träufeln und servieren.',
];
const schritte = (v, welche = [0, 1, 2, 3, 4, 5], zeilen = (i) => v.zeilen(quellen[i])) => welche.map((i) => ({ text: de[i], lines: zeilen(i), minutes: 0 }));
const rezept = (v, steps) => ({
  isRecipe: true, title: 'Heiße Honig-Mozzarella-Käsestangen', language: 'en', complete: true, recipes: 1,
  ingredients: v.lines.filter((l) => l.n > v.zeile('INGREDIENTS') && l.n < v.zeile('INSTRUCTIONS')).map((l) => ({ line: l.n, name: `Zutat ${l.n}`, amount: 0, unit: '' })),
  steps,
});
// ki(vorlage, nummer der Anfrage) → Antwort, oder null für einen Ausfall
async function importiere(ki) {
  fakeStorage(); setKey('offline');
  const anfragen = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(input);
    if (url.origin === TIKTOK_WORKER && url.pathname === '/') return Response.json({ ok: true, desc });
    if (url.hostname === 'generativelanguage.googleapis.com') {
      const v = vorlage(JSON.parse(init.body));
      anfragen.push(v);
      const data = ki(v, anfragen.length);
      return data ? kiAntwort(data) : Response.json({ error: { message: 'kein Zugriff' } }, { status: 400 });
    }
    return new Response(null, { status: 400 });
  };
  const { recipe } = await recipeFromLink(link, { meta: await fetchTikTokMeta(link) });
  return { recipe, anfragen };
}
// Fehlende Zeiten hängt die App in Klammern an, hier zählt nur der Text davor
const texte = (r) => r.steps.map((s) => s.text.replace(/ \([^()]*\)\.$/, '.'));
const ohneEnglisch = (r) => r.steps.every((s) => !/\b(?:the|into|until)\b/i.test(s.text));

test('Englisches Original, KI liefert 6 deutsche Schritte mit den englischen Zeilen: alle bleiben', async () => {
  assert.equal(quellen.length, 6);
  const { recipe, anfragen } = await importiere((v) => rezept(v, schritte(v)));
  assert.equal(recipe.steps.length, 6);
  assert.notEqual(recipe.incomplete, true);
  assert.equal(anfragen.length, 1);
});

test('Lässt die KI Schritt 2 und 3 aus, fragt die App genau einmal nach, nur nach den fehlenden Zeilen', async () => {
  const { recipe, anfragen } = await importiere((v) => (v.nachfrage
    ? { ingredients: [], steps: [1, 2].map((i) => ({ text: de[i], lines: v.zeilen(quellen[i]), minutes: 0 })) }
    : rezept(v, schritte(v, [0, 3, 4, 5]))));
  assert.equal(anfragen.length, 2);
  assert.ok(anfragen[1].lines.every((l) => quellen[1].includes(l.text) || quellen[2].includes(l.text)), 'nur Schritt 2 und 3');
  assert.deepEqual(texte(recipe), de);
  assert.notEqual(recipe.incomplete, true);
});

test('Was die KI auch auf Nachfrage weglässt, kommt nicht ins Rezept', async () => {
  const { recipe } = await importiere((v) => (v.nachfrage ? { ingredients: [], steps: [] } : rezept(v, schritte(v, [0, 3, 4, 5]))));
  assert.equal(recipe.steps.length, 4);
  assert.ok(ohneEnglisch(recipe));
});

test('Fällt die KI bei der Nachfrage aus, gehen die Zeilen nicht verloren: Original plus Hinweis', async () => {
  const { recipe } = await importiere((v) => (v.nachfrage ? null : rezept(v, schritte(v, [0, 3, 4, 5]))));
  assert.match(recipe.steps.map((s) => s.text).join('\n'), /freeze for 15-30 mins/);
  assert.match(recipe.problem, /Originalsprache/);
});

test('Gar keine brauchbaren Zeilennummern: alle Schritte bleiben, nichts wird angehängt', async () => {
  const { recipe, anfragen } = await importiere((v) => rezept(v, schritte(v, undefined, () => [99])));
  assert.deepEqual(texte(recipe), de);
  assert.notEqual(recipe.incomplete, true);
  assert.equal(anfragen.length, 1);
});
