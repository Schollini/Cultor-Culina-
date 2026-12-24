// So kommt ein eingelesenes Rezept auf dem Handy an: Mengenbereiche, Gruppen, Tipps, Bearbeiten, Einkaufsliste, Teilen.
// BILDER=<Ordner> speichert Bildschirmfotos.
import { starte } from './browser.mjs';

const { handy, ok, fehler, ende } = await starte();
const foto = (p, n, opt = {}) => (process.env.BILDER ? p.screenshot({ path: `${process.env.BILDER}/${n}.png`, ...opt }) : null);
const rezept = {
  id: 'r1', createdAt: '2026-12-24T12:00:00Z', title: 'Apfelkuchen vom Blech', description: 'Saftig und mit knusprigen Streuseln.', servings: 12, servingsGuess: true, yield: 'Backblech 30 × 40 cm', totalMinutes: 75, difficulty: 'leicht', textLang: 'de',
  ingredients: [
    { amount: 300, unit: 'g', name: 'Mehl', note: 'gesiebt', group: 'Für den Teig' },
    { amount: 2, amountMax: 3, unit: 'EL', name: 'Milch', note: '', group: 'Für den Teig' },
    { amount: 0, unit: '', name: 'Salz', note: '', group: 'Für den Teig' },
    { amount: 200, about: true, unit: 'g', name: 'Zucker', note: '', group: 'Für den Belag' },
    { amount: 6, amountMax: 8, unit: '', name: 'Äpfel', note: '', group: 'Für den Belag' },
  ],
  steps: [{ text: 'Mehl, Milch und Salz verkneten.', minutes: 0 }, { text: 'Äpfel darauf verteilen und bei 180 °C 40–45 Min. backen.', minutes: 45 }],
  tips: ['Schmeckt am nächsten Tag noch besser.', 'Statt Milch geht auch Hafermilch.'],
  tags: [], categories: ['backen', 'vegetarisch'], source: { kind: 'link', url: 'https://kochseite.invalid/kuchen', pageIds: [] }, problem: '', isNew: false,
};
try {
  const p = await handy();
  p.setDefaultTimeout(7000);
  const speichere = (r) => p.evaluate(async (x) => { const DB = await import('/js/db.js'); await DB.putRecipe(x); }, r);
  const lade = () => p.evaluate(async () => (await (await import('/js/db.js')).allRecipes()).find((x) => x.id === 'r1'));
  await speichere(rezept);
  await p.evaluate(() => { location.hash = '#/r/r1'; });
  await p.reload();
  await p.waitForSelector('.r-title');
  await p.click('.recipe-details > summary');
  const mengen = () => p.locator('.ing .amt').allTextContents();
  ok('Bereiche und „ca.“ stehen in der Zutatenliste', JSON.stringify(await mengen()) === JSON.stringify(['300 g', '2–3 EL', '', 'ca. 200 g', '6–8']), JSON.stringify(await mengen()));
  ok('Gruppen als Überschriften', (await p.locator('.grp').allTextContents()).join('|') === 'Für den Teig|Für den Belag');
  ok('Backform und Hinweis auf geschätzte Portionen', (await p.textContent('.recipe')).includes('Backblech 30 × 40 cm') && (await p.textContent('.recipe')).includes('Portionen geschätzt'));
  ok('Tipps stehen unter der Zubereitung', (await p.locator('.tips li').allTextContents()).length === 2);
  ok('nichts ragt über den Rand', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await foto(p, 'rezept', { fullPage: true });

  await p.evaluate(() => { document.querySelector('.stepper [data-d="1"]').click(); });
  ok('Portionen ändern rechnet beide Grenzen um', (await mengen())[4].includes('–'), JSON.stringify(await mengen()));
  await p.evaluate(() => { document.querySelector('.stepper [data-d="-1"]').click(); });

  await p.click('[data-act="to-list"]');
  await p.evaluate(() => { location.hash = '#/einkauf'; });
  await p.waitForSelector('[data-act="shop-toggle"]');
  const einkauf = await p.locator('#app').innerText();
  ok('Einkaufsliste nimmt die größere Menge', /3 EL/.test(einkauf) && !/2–3/.test(einkauf), einkauf.slice(0, 300));
  await p.fill('[data-form="shop-add"] input', '2 Packungen Vanillezucker');
  await p.press('[data-form="shop-add"] input', 'Enter');
  await p.waitForTimeout(200);
  const liste = await p.evaluate(() => JSON.parse(localStorage.getItem('culina.shopping') || '[]').at(-1));
  ok('Von Hand eingetippt: Menge, Einheit und Name getrennt', liste?.amount === 2 && liste.unit === 'Packungen' && liste.name === 'Vanillezucker', JSON.stringify(liste));

  await p.evaluate(() => { location.hash = '#/bearbeiten/r1'; });
  await p.waitForSelector('[data-form="edit"]');
  const feld = 'textarea[name="ingredients"]';
  const text = await p.inputValue(feld);
  ok('Bearbeiten zeigt normale Zeilen mit Überschriften', text === 'Für den Teig:\n300 g Mehl, gesiebt\n2–3 EL Milch\nSalz\n\nFür den Belag:\nca. 200 g Zucker\n6–8 Äpfel', JSON.stringify(text));
  await foto(p, 'bearbeiten', { fullPage: true });
  await p.click('[data-form="edit"] [type="submit"]');
  await p.waitForSelector('.r-title');
  const gleich = await lade();
  ok('Speichern ohne Änderung verändert nichts', JSON.stringify(gleich.ingredients) === JSON.stringify(rezept.ingredients) && JSON.stringify(gleich.steps) === JSON.stringify(rezept.steps) && gleich.yield === rezept.yield && gleich.tips.length === 2 && gleich.servingsGuess === true && !gleich.catsByHand, JSON.stringify(gleich.ingredients));

  await p.evaluate(() => { location.hash = '#/bearbeiten/r1'; });
  await p.waitForSelector('[data-form="edit"]');
  await p.fill(feld, text.replace('6–8 Äpfel', '5 bis 6 Äpfel, geschält\n1 | Zitrone'));
  await p.fill('textarea[name="tips"]', '');
  await p.fill('input[name="servings"]', '10');
  await p.click('[data-form="edit"] [type="submit"]');
  await p.waitForSelector('.r-title');
  const neu = await lade();
  ok('Geänderte Zeile wird gelesen, die alte Schreibweise mit Strich auch', JSON.stringify(neu.ingredients.slice(4)) === JSON.stringify([{ amount: 5, unit: '', name: 'Äpfel', note: 'geschält', group: 'Für den Belag', amountMax: 6 }, { amount: 1, unit: '', name: 'Zitrone', note: '', group: 'Für den Belag' }]), JSON.stringify(neu.ingredients.slice(4)));
  ok('Gelöschte Tipps sind weg, eigene Portionszahl gilt nicht mehr als geschätzt', !('tips' in neu) && !('servingsGuess' in neu) && neu.servings === 10);

  await p.evaluate(() => { location.hash = '#/kochen/r1'; });
  await p.waitForTimeout(400);
  ok('Kochmodus zeigt den Bereich', (await p.locator('#app').innerText()).includes('2–3 EL'), (await p.locator('#app').innerText()).slice(0, 200));
  ok('keine Fehler in der App', !fehler.length, fehler.join(' | '));
} catch (e) { ok('Durchlauf', false, e.message); }
await ende();
