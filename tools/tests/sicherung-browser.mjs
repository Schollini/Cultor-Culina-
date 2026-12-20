// Echter Durchlauf im unsichtbaren Browser: Rezepte speichern, Sicherungsdatei erstellen,
// App leeren, Datei wieder laden und vergleichen. Spricht nie mit dem echten Firebase.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { starte } from './browser.mjs';

const ANZAHL = Number(process.env.REZEPTE || 200);
const { handy, ok, fehler, ende } = await starte();
// Alles, was nach dem Laden gleich sein muss
const stand = (p) => p.evaluate(async () => {
  const DB = await import('/js/db.js');
  const Books = await import('/js/books.js');
  const T = await import('/js/tracker.js');
  const recipes = (await DB.allRecipes()).sort((a, b) => a.id.localeCompare(b.id));
  const photos = [];
  for (const x of (await DB.allPhotos()).sort((a, b) => a.id.localeCompare(b.id))) {
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', await x.blob.arrayBuffer()));
    photos.push(`${x.id}:${[...h].join('.')}`);
  }
  return { recipes: JSON.stringify(recipes), photos: photos.join('|'), books: JSON.stringify(Books.getBooks()), tag: JSON.stringify(T.entriesFor('2026-05-01')), n: recipes.length };
});
const sichern = async (p) => {
  await p.evaluate(() => { location.hash = '#/einstellungen'; });
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click('[data-act="export"]')]);
  return dl.path();
};
const laden = async (p, datei) => {
  await p.evaluate(() => { location.hash = '#/einstellungen'; });
  await p.setInputFiles('#import-input', datei);
};

try {
  const a = await handy();
  await a.evaluate(async (n) => {
    const DB = await import('/js/db.js');
    const Books = await import('/js/books.js');
    const T = await import('/js/tracker.js');
    const c = document.createElement('canvas'); c.width = 900; c.height = 700; const x = c.getContext('2d');
    for (let i = 0; i < n; i += 1) {
      for (let k = 0; k < 60; k += 1) { x.fillStyle = `hsl(${(k * 37 + i * 11) % 360} 70% 50%)`; x.fillRect((k * 97 + i) % 900, (k * 61) % 700, 90, 70); }
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
      const id = `test-${String(i).padStart(4, '0')}`;
      await DB.putPhoto(`${id}-img`, blob);
      await DB.putRecipe({ id, createdAt: new Date(2026, 0, 1, 0, i).toISOString(), title: `Rezept ${i} Борщ`, servings: 2, ingredients: [{ amount: 200, unit: 'g', name: 'Mehl', note: '', group: '' }], steps: [{ text: 'Rühren', minutes: 3 }], tags: [], categories: [], imageId: `${id}-img`, source: { kind: 'photo', url: '', pageIds: [] } });
    }
    Books.saveBooks([{ id: 'buch-1', title: 'Testbuch', mode: 'manual', recipeIds: ['test-0001'] }]);
    T.addEntry('2026-05-01', { title: 'Brot', kcal: 300 });
  }, ANZAHL);
  await a.reload(); await a.waitForTimeout(800);
  const vorher = await stand(a);
  ok(`${ANZAHL} Rezepte gespeichert und nach Neuladen noch da`, vorher.n === ANZAHL, vorher.n);

  const datei = await sichern(a);
  ok('Sicherungsdatei erstellt', fs.statSync(datei).size > ANZAHL * 1000);
  console.log('     Größe:', (fs.statSync(datei).size / 1e6).toFixed(1), 'MB');

  const b = await handy();
  await laden(b, datei);
  await b.waitForFunction(async (n) => (await (await import('/js/db.js')).allRecipes()).length === n, ANZAHL, { timeout: 90000 });
  await b.waitForTimeout(1500);
  await b.reload(); await b.waitForTimeout(800);
  const nachher = await stand(b);
  for (const [name, k] of [['Rezepte', 'recipes'], ['Fotos', 'photos'], ['Kochbücher', 'books'], ['Tagebuch', 'tag']]) ok(`wiederhergestellt: ${name} gleich`, vorher[k] === nachher[k]);

  await laden(b, datei); await b.waitForTimeout(4000);
  const doppelt = await stand(b);
  ok('zweimal laden verdoppelt nichts', doppelt.n === ANZAHL && doppelt.books === vorher.books && doppelt.tag === vorher.tag);

  const kaputt = path.join(os.tmpdir(), `culina-kaputt-${process.pid}.json`);
  fs.writeFileSync(kaputt, fs.readFileSync(datei).subarray(0, 5000));
  await laden(b, kaputt); await b.waitForTimeout(1500);
  fs.unlinkSync(kaputt);
  ok('abgeschnittene Datei ändert nichts', (await stand(b)).recipes === vorher.recipes);
  const boese = path.join(os.tmpdir(), `culina-foto-kaputt-${process.pid}.json`);
  fs.writeFileSync(boese, JSON.stringify({ app: 'cultor-culina', version: 1, recipes: [{ id: 'neu', title: 'Neu' }, null, 'x'], photos: { a: 'data:image/jpeg;base64,AAAA', b: 'data:kaputt' } }));
  await laden(b, boese); await b.waitForTimeout(1500);
  ok('beschädigtes Foto: nichts wird geschrieben', (await stand(b)).n === ANZAHL);
  fs.writeFileSync(boese, JSON.stringify({ app: 'cultor-culina', version: 1, recipes: [{ id: 'neu', title: 'Neu' }, null, 'x'], photos: { a: 'https://boese.example/x.jpg' } }));
  await laden(b, boese); await b.waitForTimeout(1500);
  fs.unlinkSync(boese);
  ok('unbrauchbare Einträge werden übersprungen', (await stand(b)).n === ANZAHL + 1);
  ok('keine Programmfehler', fehler.length === 0, fehler.join(' / '));
} catch (ex) {
  ok('Durchlauf', false, ex.message);
}
await ende();
