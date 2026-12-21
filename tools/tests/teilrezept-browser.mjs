// Lokaler Import mit simulierten Antworten. Der Browser blockiert externe Anfragen.
import { starte } from './browser.mjs';
const { handy, ok, fehler, ende } = await starte();
try {
  const p = await handy();
  p.setDefaultTimeout(7000);
  await p.evaluate(async () => (await import('/js/ai.js')).setKey('offline'));
  await p.route('https://culina-tiktok.alexschollenberger.workers.dev/**', route =>
    route.fulfill({ json: { ok: true, desc: 'Zutaten: 200 g Mehl und 100 ml Wasser.' } }));
  await p.route('https://generativelanguage.googleapis.com/**', route => {
    const data = { isRecipe: true, title: 'Fladen', ingredients: [
      { amount: 200, unit: 'g', name: 'Mehl' }, { amount: 100, unit: 'ml', name: 'Wasser' },
    ], steps: [] };
    return route.fulfill({ json: { candidates: [{ content: { parts: [{ text: JSON.stringify(data) }] } }] } });
  });
  await p.click('[data-act="add-link"]');
  await p.fill('input[name="u"]', 'https://vm.tiktok.com/OfflineDemo/');
  await p.click('.sheet-actions [type="submit"]');
  const note = p.locator('.partial-note');
  await note.waitFor();
  ok('Teilrezept gespeichert und gekennzeichnet', (await note.innerText()).includes('Rezept unvollständig'));
  ok('Kein falscher Erfolg', (await p.locator('.toast').innerText()).includes('Teilrezept'));
  await p.reload();
  await note.waitFor();
  const saved = await p.evaluate(async () => (await (await import('/js/db.js')).allRecipes())[0]);
  ok('Markierung und beide Zutaten bleiben erhalten', saved.incomplete && saved.ingredients.length === 2 && !saved.steps.length);
  await p.evaluate(() => { location.hash = '#/'; });
  await p.locator('.partial-badge').first().waitFor();
  ok('Hinweis auf der Startseite ohne Überbreite', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.locator('a[href^="#/r/"]:has(.partial-badge)').first().click();
  await note.click();
  await p.fill('textarea[name="steps"]', 'Zu einem Teig kneten und ausbacken.');
  await p.click('[data-form="edit"] [type="submit"]');
  await p.waitForSelector('.r-title');
  await p.reload();
  await p.waitForSelector('.r-title');
  ok('Nach dem Ergänzen verschwindet der Hinweis', await note.count() === 0 && await p.locator('.steps').count() === 1);
  ok('Keine Browserfehler', !fehler.length, fehler.join(' | '));
} catch (e) { ok('Durchlauf', false, e.message); }
await ende();
