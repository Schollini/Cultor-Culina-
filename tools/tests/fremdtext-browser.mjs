// Angriffstest: Jedes Textfeld enthält fremden Seiten-Code. Er darf nirgends als echtes Element auftauchen.
import { starte } from './browser.mjs';

const { handy, ok, fehler, ende } = await starte();
const B = '"\'><i class="boese">x</i><img src=x onerror="window.boese=1">';
const p = await handy();
try {
  const rezept = { id: `r1${B}`, createdAt: '2026-01-01T00:00:00Z', title: `Titel${B}`, description: B, servings: B, prepMinutes: B, totalMinutes: B, difficulty: B, ingredients: [{ amount: B, unit: B, name: B, note: B, group: B }, { amount: 2, amountMax: B, about: B, unit: B, name: B }], steps: [{ text: B, minutes: B }], yield: B, tips: [B], servingsGuess: B, tags: [B], categories: [B], cuisine: B, textLang: B, language: B, problem: B, nutrition: { per100g: { kcal: B, protein: B, carbs: B, fat: B, fiber: B }, perServing: { kcal: B, protein: B, carbs: B, fat: B, fiber: B, grams: B }, note: B }, imageUrl: `javascript:alert(1)${B}`, imageAspect: B, imageCredit: { url: `javascript:window.boese=1//${B}`, source: B, author: B, license: B, article: B }, source: { kind: B, url: 'javascript:window.boese=1', pageIds: [B] } };
  const buch = { id: `b1${B}`, title: B, subtitle: B, theme: B, mode: 'manual', recipeIds: [rezept.id], coverStyle: B };
  const sicherung = { app: 'cultor-culina', version: 1, recipes: [rezept, { ...rezept, id: 'r2' }], books: [buch, { ...buch, id: 'b2', recipeIds: ['r2'] }], shopping: [{ id: B, name: B, amount: B, unit: B, from: [B] }], tracker: { configured: true, days: { '2026-05-01': [{ id: B, title: B, kcal: B, unit: B, meal: B }] }, profile: { age: B, heightCm: B, weightKg: B, sex: B } } };
  await p.evaluate(() => { location.hash = '#/einstellungen'; });
  await p.setInputFiles('#import-input', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(sicherung)) });
  await p.waitForTimeout(1500);
  await p.evaluate(async (b) => {
    const id = 'c'.repeat(32);
    localStorage.setItem('culina.friends', JSON.stringify({ name: b, friends: [{ id: `f${b}`, name: b, since: b }, { id, name: b, since: b }], requests: [{ id: b, name: b }], inbox: [{ id: b, from: b, fromId: b, title: b, kind: b, count: b, minutes: b, theme: b, lines: [b] }], sent: [{ id: b, friendId: id, title: b, status: 'waiting', kind: b }], blocked: [{ id: b, name: b }] }));
  }, B);
  await p.reload(); await p.waitForTimeout(800);
  ok('Angriffs-Daten sind geladen', (await p.evaluate(async () => (await (await import('/js/db.js')).allRecipes()).length)) === 2);
  const pruefe = async (name) => {
    await p.waitForTimeout(250);
    const r = await p.evaluate(() => ({ n: document.querySelectorAll('.boese, img[onerror]').length, lief: !!window.boese, js: [...document.querySelectorAll('a[href], img[src]')].filter((x) => /^javascript:/i.test(x.getAttribute('href') || x.getAttribute('src'))).length, wo: document.querySelector('.boese')?.parentElement?.outerHTML.slice(0, 160), laenge: document.getElementById('app').textContent.length }));
    ok(name, !r.n && !r.lief && !r.js && r.laenge > 20, JSON.stringify(r));
  };
  for (const h of ['#/', '#/r/r2', '#/regal', '#/buch/b2', '#/einkauf', '#/tracker', '#/freunde', `#/freunde/${'c'.repeat(32)}`, '#/einstellungen', '#/neu', '#/bearbeiten/r2', '#/papierkorb']) {
    await p.evaluate((x) => { location.hash = x; }, h); await pruefe(`Seite ${h.slice(0, 24)}`);
  }
  for (const [h, act] of [['#/freunde', 'fr-open'], [`#/freunde/${'c'.repeat(32)}`, 'fr-manage'], ['#/r/r2', 'add-to-book']]) {
    await p.evaluate((x) => { location.hash = x; }, h); await p.waitForTimeout(250);
    if (!(await p.evaluate((a) => { const e = document.querySelector(`[data-act="${a}"]`); e?.click(); return !!e; }, act))) { console.log('     (kein Knopf', act, ')'); continue; }
    await pruefe(`Fenster ${act}`);
    await p.reload(); await p.waitForTimeout(500);
  }
  for (let i = 0; i < 4; i += 1) {
    await p.evaluate((n) => { location.hash = '#/buch/b2'; if (n) document.querySelector('[data-act="book-next"]')?.click(); }, i); await pruefe(`Buchseite ${i}`);
  }
  ok('keine Programmfehler', !fehler.length, [...new Set(fehler)].join(' / '));
} catch (ex) { ok('Durchlauf', false, ex.message); }
await ende();
