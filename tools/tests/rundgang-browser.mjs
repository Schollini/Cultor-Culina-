// Einführungs-Rundgang im unsichtbaren Browser: zeigt jeder Schritt auf einen echten, sichtbaren Knopf?
// Bilder der Schritte: Umgebungsvariable BILDER=<Ordner> setzen.
import { starte } from './browser.mjs';

const { handy, ok, fehler, ende } = await starte();

async function lauf(p, name, erwartet) {
  const titel = [];
  for (let n = 1; n <= 12 && await p.locator('.tour').count(); n += 1) {
    await p.waitForTimeout(800);
    const d = await p.evaluate(() => {
      const k = document.querySelector('.tour-card').getBoundingClientRect();
      const rahmen = document.querySelector('.tour-hole');
      const h = rahmen.getBoundingClientRect();
      const ziel = rahmen.hidden ? null : document.elementsFromPoint(h.left + h.width / 2, h.top + h.height / 2).find((e) => !e.closest('.tour'));
      return {
        titel: document.querySelector('.tour-card h2').textContent,
        knopf: !!ziel?.closest('button, a'),
        imBild: k.top >= 0 && k.bottom <= innerHeight && k.left >= 0 && k.right <= innerWidth,
        verdeckt: !rahmen.hidden && k.top < h.bottom && k.bottom > h.top,
      };
    });
    titel.push(d.titel);
    ok(`${name}: „${d.titel}“`, d.imBild && !d.verdeckt && (n === 1 || d.knopf), JSON.stringify(d));
    if (process.env.BILDER) await p.screenshot({ path: `${process.env.BILDER}/${name}-${n}.png` });
    await p.click('[data-t="next"]');
  }
  ok(`${name}: ${erwartet} Schritte`, titel.length === erwartet, titel.join(', '));
  ok(`${name}: Plus-Schritt nur mit Rezepten`, titel.includes('Rezept hinzufügen') === (erwartet === 9));
}

try {
  await Promise.all([
    (async () => {
      const p = await handy({ rundgang: true });
      await p.waitForSelector('.tour', { timeout: 10000 });
      await lauf(p, 'leer', 8);
      await p.reload(); await p.waitForTimeout(2500);
      ok('leer: kommt beim nächsten Start nicht wieder', await p.locator('.tour').count() === 0);
    })(),
    (async () => {
      const p = await handy();
      await p.setViewportSize({ width: 360, height: 640 });
      await p.evaluate(async () => {
        const DB = await import('/js/db.js');
        for (let i = 0; i < 6; i += 1) await DB.putRecipe({ id: `t${i}`, title: `Testgericht ${i}`, servings: 2, ingredients: [{ amount: 200, unit: 'g', name: 'Mehl', note: '', group: '' }], steps: [{ text: 'Rühren', minutes: 3 }], tags: [], categories: [], source: { kind: 'text', url: '', pageIds: [] }, createdAt: new Date(2026, 0, 1, 0, i).toISOString() });
      });
      await p.reload(); await p.waitForTimeout(1000);
      await p.evaluate(() => { location.hash = '#/einstellungen'; });
      await p.click('[data-act="tour"]');
      await lauf(p, 'rezepte', 9);
    })(),
  ]);
  ok('keine Fehler in der App', !fehler.length, fehler.join(' | '));
} catch (e) { ok('Durchlauf', false, e.message); }
await ende();
