// Die KI fällt beim Einlesen aus: Das Rezept entsteht direkt aus dem Beitrag, und die App stellt es später von selbst fertig.
// BILDER=<Ordner> speichert Bildschirmfotos.
import { starte } from './browser.mjs';

const { handy, ok, fehler, ende } = await starte();
const foto = (p, n) => (process.env.BILDER ? p.screenshot({ path: `${process.env.BILDER}/${n}.png`, fullPage: true }) : null);
const desc = 'dann könnt ihr gerne\nbei FITNA und PROTI den\nRabattcode: KOCH10\nbenutzen\n*Anzeige\n\nNährwerte (alles insgesamt)\n837kcal, 63g K, 105g E, 16g F\n\nPerfekt für 2 Portionen\n\nZutaten:\n- 300g Hähnchen Geschnetzeltes\n- 50g Frischkäse\n- 1 Packung Mozzarella\n- 9x Reispapier\n\n- Alles einrollen und mit Öl benetzen (~2g)\nBACKOFEN: 180 Grad Umluft ~ 20min';
const zeile = (text, wort) => Number(text.split('\n').find((l) => l.includes(wort))?.match(/^(\d+)\|/)?.[1] || 0);
const antwort = (text) => ({
  isRecipe: true, title: 'Knusprige Reispapier-Rollen', language: 'de', complete: true, recipes: 1, servings: 2,
  ingredients: [['Geschnetzeltes', 300, 'g'], ['Frischkäse', 50, 'g'], ['Mozzarella', 1, 'Packung'], ['Reispapier', 9, '']].map(([name, amount, unit]) => ({ line: zeile(text, name), name, amount, unit })),
  steps: [['Alles einrollen und mit Öl benetzen.', 'einrollen'], ['Bei 180 °C Umluft 20 Minuten backen.', '180 Grad']].map(([satz, wort]) => ({ text: satz, lines: [zeile(text, wort)], minutes: 0 })),
  nutrition: { per100g: { kcal: 150 }, perServing: { kcal: 900, grams: 300 }, note: '' },
});
try {
  const p = await handy();
  p.setDefaultTimeout(20000);
  let kiDa = false;
  let bildAnfragen = 0;
  await p.evaluate(async () => (await import('/js/ai.js')).setKey('offline'));
  await p.route('https://culina-tiktok.alexschollenberger.workers.dev/**', (route) => {
    if (/\/bild/.test(route.request().url())) { bildAnfragen += 1; return route.fulfill({ status: 503, json: { ok: false } }); }
    return route.fulfill({ json: { ok: true, desc } });
  });
  await p.route('https://generativelanguage.googleapis.com/**', (route) => {
    if (!kiDa) return route.fulfill({ status: 429, json: { error: { message: 'Quota exceeded' } } });
    const text = (route.request().postDataJSON()?.contents?.[0]?.parts || []).map((x) => x.text || '').join('\n');
    return route.fulfill({ json: { candidates: [{ content: { parts: [{ text: JSON.stringify(antwort(text)) }] } }] } });
  });
  const einlesen = async (link) => {
    await p.evaluate(() => { location.hash = '#/'; });
    await p.evaluate(() => { const k = document.createElement('button'); k.dataset.act = 'add-link'; document.querySelector('#app').append(k); k.click(); });
    await p.fill('[name="u"]', link);
    await p.click('.sheet-actions [type="submit"]');
    await p.waitForSelector('[data-act="finish-ai"]');
  };
  const alle = () => p.evaluate(async () => (await import('/js/db.js')).allRecipes());
  const bald = () => p.evaluate(async () => { const DB = await import('/js/db.js'); for (const r of await DB.allRecipes()) if (r.aiTodo) { r.aiTodo.next = 0; await DB.putRecipe(r); } });

  await einlesen('https://vm.tiktok.com/OhneKi1/');
  const [roh] = await alle();
  ok('Ohne KI hat das Rezept einen Namen aus den Zutaten', roh.title === 'Reispapier mit Hähnchen und Mozzarella', roh.title);
  ok('Zutaten und Anweisungen stehen am richtigen Platz', roh.ingredients.length === 5 && roh.ingredients[4].name === 'Öl' && roh.steps.length === 2, JSON.stringify([roh.ingredients.map((i) => i.name), roh.steps.map((s) => s.text)]));
  ok('Die Nährwerte kommen aus dem Beitrag, umgerechnet auf eine Portion', roh.nutrition?.perServing.kcal === 419, JSON.stringify(roh.nutrition));
  const karte = await p.textContent('.nutr-card');
  ok('Angegebene Nährwerte heißen nicht Schätzung, Fehlendes bleibt offen', /Nährwerte laut Beitrag/.test(karte) && !/Schätzung|~/.test(karte) && /Ballaststoffe–/.test(karte), karte.replace(/\s+/g, ' ').slice(0, 300));
  ok('Der Hinweis sagt, dass es von selbst weitergeht', /von selbst fertigstellen/.test(await p.textContent('.recipe')));
  ok('Das Original ist zum Fertigstellen gemerkt', roh.noAi && roh.aiTodo?.n === 1 && roh.aiTodo.src.lines.length > 10, JSON.stringify(roh.aiTodo || null).slice(0, 200));
  await foto(p, 'ohne-ki');

  // Die KI ist wieder da: Beim nächsten Öffnen stellt die App das Rezept fertig, ohne dass jemand tippt
  kiDa = true;
  await bald();
  await p.reload();
  await p.waitForFunction(() => document.querySelector('.r-title')?.textContent === 'Knusprige Reispapier-Rollen');
  const [fertig] = await alle();
  ok('Von selbst fertiggestellt', !fertig.noAi && !fertig.aiTodo && !fertig.problem && fertig.steps[1].text === 'Bei 180 °C Umluft 20 Minuten backen.' && fertig.id === roh.id, JSON.stringify(fertig).slice(0, 300));
  ok('Die Nährwerte bleiben die aus dem Beitrag', fertig.nutrition?.perServing.kcal === 419, JSON.stringify(fertig.nutrition));
  ok('Der Hinweis und der Knopf sind weg', !(await p.locator('[data-act="finish-ai"]').count()));
  await foto(p, 'fertiggestellt');

  // Was jemand selbst geändert hat, überschreibt die App nicht
  kiDa = false;
  await p.reload();
  await einlesen('https://vm.tiktok.com/OhneKi2/');
  const zweites = (await alle()).find((r) => r.noAi);
  await p.evaluate((id) => { location.hash = `#/bearbeiten/${id}`; }, zweites.id);
  await p.waitForSelector('[data-form="edit"] [name="title"]');
  await p.fill('[data-form="edit"] [name="title"]', 'Meine Rollen');
  await p.click('[data-form="edit"] [type="submit"]');
  await p.waitForFunction(() => document.querySelector('.r-title')?.textContent === 'Meine Rollen');
  kiDa = true;
  await bald();
  await p.reload();
  await p.waitForTimeout(5000);
  const danach = (await alle()).find((r) => r.id === zweites.id);
  ok('Selbst geändert: Die App überschreibt nichts', danach.title === 'Meine Rollen' && !danach.aiTodo, JSON.stringify([danach.title, danach.aiTodo || null]));
  ok('Keine Browserfehler', !fehler.length, fehler.join(' | '));
} catch (e) { ok('Durchlauf', false, e.message); }
await ende();
