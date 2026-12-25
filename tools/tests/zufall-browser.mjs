// Zufallsrezept auf der Startseite. BILDER=<Ordner> speichert Bildschirmfotos.
import { starte } from './browser.mjs';

const { handy, ok, fehler, ende } = await starte();
const foto = (p, n) => (process.env.BILDER ? p.screenshot({ path: `${process.env.BILDER}/${n}.png` }) : null);
const namen = ['Apfelkuchen vom Blech', 'Gulasch', 'Quesadillas', 'Linsensuppe', 'Pfannkuchen'];
try {
  const p = await handy();
  p.setDefaultTimeout(7000);
  const speichere = (n) => p.evaluate(async ([title, i]) => {
    const DB = await import('/js/db.js');
    await DB.putRecipe({ id: `z${i}`, createdAt: `2026-12-2${i}T12:00:00Z`, title, ingredients: [], steps: [], tags: [], categories: [], servings: 4, imageUrl: '' });
  }, [n, namen.indexOf(n)]);
  await speichere(namen[0]);
  await p.reload();
  await p.waitForSelector('.rcard');
  ok('Bei einem Rezept kein Zufallsknopf', await p.locator('[data-act="random"]').count() === 0);
  for (const n of namen.slice(1)) await speichere(n);
  await p.reload();
  await p.waitForSelector('[data-act="random"]');
  ok('Kein „Heute kochen“ mehr, alle Rezepte als Kacheln', !(await p.textContent('#app')).includes('Heute kochen') && await p.locator('.rcard').count() === namen.length);
  await foto(p, 'start');
  await p.click('[data-act="random"]');
  ok('Beim Durchlaufen sind die Knöpfe gesperrt', await p.locator('[data-act="random-open"]').isDisabled());
  const gesehen = new Set();
  while (!(await p.locator('.rnd-stage.done').count())) { gesehen.add(await p.textContent('.rnd-title')); await p.waitForTimeout(30); }
  gesehen.add(await p.textContent('.rnd-title'));
  ok('Alle Rezepte laufen einmal durch', gesehen.size === namen.length, [...gesehen].join('|'));
  await foto(p, 'ergebnis');
  let vorher = await p.textContent('.rnd-title');
  let doppelt = false;
  for (let i = 0; i < 6; i++) {
    await p.click('.rnd-actions [data-act="random"]');
    await p.waitForSelector('.rnd-stage.done');
    const jetzt = await p.textContent('.rnd-title');
    doppelt ||= jetzt === vorher;
    vorher = jetzt;
  }
  ok('Nie zweimal hintereinander dasselbe', !doppelt);
  await p.click('[data-act="random-open"]');
  await p.waitForSelector('.r-title');
  ok('Öffnen führt zum gewählten Rezept', (await p.textContent('.r-title')).trim() === vorher);
  await p.waitForTimeout(400);
  ok('Blatt ist geschlossen', await p.locator('.sheet-wrap').count() === 0);
  await p.evaluate(() => { location.hash = '#/'; });
  await p.fill('#q', 'Gulasch');
  await p.waitForTimeout(300);
  ok('Bei nur einem Treffer kein Zufallsknopf', await p.locator('[data-act="random"]').count() === 0);
  ok('Keine Fehler', !fehler.length, fehler.join('\n'));
} catch (e) { ok('Ablauf', false, e.stack); }
await ende();
