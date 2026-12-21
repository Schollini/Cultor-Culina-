// Rezept selbst schreiben und Kochmodus im unsichtbaren Browser.
// Bilder: Umgebungsvariable BILDER=<Ordner> setzen.
import { starte } from './browser.mjs';

const { handy, ok, fehler, ende } = await starte();
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAFklEQVR4nGP8z8Dwn4EIwESMolGF5AMAD9QBBxP2BsEAAAAASUVORK5CYII=', 'base64');
const bild = (p, n) => (process.env.BILDER ? p.screenshot({ path: `${process.env.BILDER}/${n}.png` }) : null);

try {
  const p = await handy();
  await p.setViewportSize({ width: 390, height: 844 });
  // Beim Kochen Ton, Vibration und Bildschirmsperre nur beobachten
  await p.addInitScript(() => { window.__sperre = 0; Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => { window.__sperre += 1; return { addEventListener() {}, release: async () => { window.__sperre -= 1; } }; } } }); });
  await p.reload(); await p.waitForTimeout(800);

  // leere Startseite hat den Knopf, das Plus-Menü auch
  ok('leere Startseite: Knopf „Rezept selbst schreiben“', await p.locator('[data-act="add-manual"]').count() === 1);
  await p.click('[data-act="add-manual"]');
  await p.waitForSelector('[data-form="manual"]');
  ok('Formular offen', p.url().endsWith('#/selbst'));

  // ohne Namen und ohne Inhalt wird nichts gespeichert
  await p.fill('[name="title"]', 'Omas Apfelkuchen');
  await p.click('[type="submit"]');
  await p.waitForTimeout(400);
  ok('ohne Zutat und Schritt bleibt man im Formular', p.url().endsWith('#/selbst'));

  // Fotos: zwei hinzufügen, eins wieder entfernen, eins neu
  await p.setInputFiles('#manual-input', [{ name: 'a.png', mimeType: 'image/png', buffer: PNG }, { name: 'b.png', mimeType: 'image/png', buffer: PNG }]);
  await p.waitForSelector('.m-photo');
  ok('zwei Fotos, erstes ist Titelbild', await p.locator('.m-photo').count() === 2 && await p.locator('.m-photo em').count() === 1);
  ok('Name bleibt beim Foto-Hinzufügen erhalten', await p.inputValue('[name="title"]') === 'Omas Apfelkuchen');
  await p.click('.m-photo:nth-child(2) button');
  ok('Foto entfernt', await p.locator('.m-photo').count() === 1);
  await p.setInputFiles('#manual-input', [{ name: 'c.png', mimeType: 'image/png', buffer: PNG }]);
  await p.waitForFunction(() => document.querySelectorAll('.m-photo').length === 2);

  await p.fill('[name="servings"]', '8');
  await p.fill('[name="totalMinutes"]', '75');
  await p.fill('[name="ingredients"]', '500 g | Mehl\n3 | Eier\n4 | Äpfel, geschält');
  await p.fill('[name="steps"]', 'Mehl und Eier zu einem Teig rühren.\nÄpfel schälen und auf den Teig legen.\n45 Minuten bei 180 °C backen.\nAbkühlen lassen.');
  await bild(p, 'selbst-formular');
  await p.click('[type="submit"]');
  await p.waitForFunction(() => /#\/r\//.test(location.hash), null, { timeout: 8000 });
  await p.waitForTimeout(500);

  // das Rezept ist wie ein importiertes
  const rez = await p.evaluate(async () => { const DB = await import('/js/db.js'); return (await DB.allRecipes())[0]; });
  ok('Rezept gespeichert mit Zutaten, Schritten, Bild', rez.title === 'Omas Apfelkuchen' && rez.ingredients.length === 3 && rez.steps.length === 4 && !!rez.imageId && rez.source.pageIds.length === 2, JSON.stringify(rez));
  ok('Zutat gelesen (500 g Mehl)', rez.ingredients[0].amount === 500 && rez.ingredients[0].unit === 'g' && rez.ingredients[0].name === 'Mehl');
  ok('Zeit aus dem Schritt gelesen (45)', rez.steps[2].minutes === 45 && rez.steps[0].minutes === 0);
  ok('Rezeptseite zeigt Titel', (await p.textContent('.r-title')) === 'Omas Apfelkuchen');
  await bild(p, 'selbst-rezept');
  const toggle = p.locator('details.recipe-details > summary');
  const listsVisible = async () => await p.locator('.recipe-details .ingr').isVisible() && await p.locator('.recipe-details .steps').isVisible();
  ok('Rezept beginnt kompakt, Kochmodus direkt sichtbar', await toggle.isVisible() && !(await listsVisible()) && await p.locator('.cook-start').isVisible());
  await toggle.click();
  ok('Ein Tipp zeigt Zutaten und Zubereitung', await listsVisible());
  await p.click('[data-act="por"][data-d="1"]');
  ok('Portionswechsel lässt beide Listen offen', await listsVisible() && (await p.textContent('.stepper output')).includes('9'));
  await p.click('[data-act="have"][data-n="0"]');
  await p.click('[data-act="step"][data-n="0"]');
  ok('Beide Häkchen werden angezeigt', await listsVisible() && await p.locator('.ing.have').count() === 1 && await p.locator('.step.done').count() === 1);
  await bild(p, 'rezept-offen');
  await toggle.click();
  ok('Ein Tipp schließt beide Listen', !(await p.locator('.ingr').isVisible()) && !(await p.locator('.steps').isVisible()));
  await p.reload(); await p.waitForTimeout(700);
  ok('Rezept ist nach Neuladen noch da', await p.locator('.r-title').count() === 1);

  // Plus-Menü mit Rezepten
  await p.evaluate(() => { location.hash = '#/'; });
  await p.click('.fab');
  ok('Plus-Menü: Rezept selbst schreiben', await p.locator('[data-pick="manual"]').count() === 1);
  await p.evaluate(() => document.querySelector('.sheet-bg').click()); await p.waitForTimeout(400);

  // Kochmodus
  await p.evaluate((id) => { location.hash = `#/r/${id}`; }, rez.id);
  await p.click('.cook-start');
  await p.waitForSelector('.cook-screen');
  ok('Kochmodus: Schritt 1 von 4', (await p.textContent('.cook-count')).includes('1') && (await p.textContent('.cook-count')).includes('4'));
  ok('Kochmodus: Bildschirm bleibt an', await p.evaluate(() => window.__sperre) === 1);
  ok('Kochmodus: Zutaten zum Schritt (Mehl, Eier)', await p.locator('.cook-ingr li').count() === 2);
  ok('Kochmodus: Zurück gesperrt im ersten Schritt', await p.locator('[data-act="cook-prev"]').isDisabled());
  const fs = await p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.cook-text')).fontSize));
  ok('Kochmodus: große Schrift', fs >= 26, String(fs));
  await bild(p, 'koch-1');
  await p.click('[data-act="cook-next"]');
  await p.click('[data-act="cook-next"]');
  ok('Schritt 3 hat Timer 45:00', (await p.textContent('[data-cook-time]')).trim() === '45:00');
  await bild(p, 'koch-3');
  await p.click('[data-act="cook-timer"]');
  await p.waitForTimeout(1300);
  const lauf = (await p.textContent('[data-cook-time]')).trim();
  ok('Timer läuft', lauf === '44:59' || lauf === '44:58', lauf);
  await p.click('[data-act="cook-next"]');
  await p.waitForTimeout(400);
  ok('Timer von Schritt 3 läuft bei Schritt 4 weiter (Hinweis)', await p.locator('[data-cook-other]:not([hidden])').count() === 1);
  await p.click('[data-act="cook-prev"]');
  await p.click('[data-act="cook-timer"]');
  ok('Timer lässt sich pausieren', (await p.textContent('[data-act="cook-timer"]')).toLowerCase().includes('start'));
  // Zeit fast ablaufen lassen: Timer läuft in 1 Sekunde ab
  await p.evaluate(() => { document.querySelector('[data-act="cook-timer-reset"]').click(); });
  await p.click('[data-act="cook-next"]');
  ok('Letzter Schritt: Knopf „Fertig“', (await p.textContent('[data-act="cook-next"]')).trim() === 'Fertig');
  await p.click('[data-act="cook-next"]');
  await p.waitForSelector('.r-title');
  ok('Fertig führt zurück zum Rezept', true);
  await p.waitForTimeout(300);
  ok('Bildschirmsperre wieder frei', await p.evaluate(() => window.__sperre) === 0);

  // Ein Rezept, das nur aus Zeitschritt besteht: Ablauf prüfen
  await p.evaluate(async () => {
    const DB = await import('/js/db.js');
    await DB.putRecipe({ id: 'kurz', title: 'Kurz', servings: 1, ingredients: [], steps: [{ text: 'Rühren', minutes: 5 }, { text: '1 Minute warten.', minutes: 0 }], tags: [], categories: [], source: { kind: 'text', url: '', pageIds: [] }, createdAt: new Date().toISOString() });
  });
  await p.reload(); await p.waitForTimeout(600);
  await p.evaluate(() => { location.hash = '#/kochen/kurz'; });
  await p.waitForSelector('.cook-screen');
  ok('Schritt ohne Zeit im Text hat keinen Timer (auch wenn die KI 5 Minuten schätzte)', await p.locator('[data-cook-timer]').count() === 0);
  await p.click('[data-act="cook-next"]');
  await p.clock.install();
  await p.click('[data-act="cook-timer"]');
  await p.clock.runFor(61000);
  await p.waitForFunction(() => document.querySelector('.cook-timer.is-done'), null, { timeout: 5000 });
  ok('Timer läuft ab, zeigt „Zeit ist um“', (await p.textContent('[data-cook-time]')).includes('Zeit ist um'));
  await bild(p, 'koch-ende');

  ok('keine Fehler in der App', !fehler.length, fehler.join(' | '));
} catch (e) { ok('Durchlauf', false, e.message); }
await ende();
