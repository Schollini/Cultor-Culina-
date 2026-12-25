// Die KI antwortet nicht: Fotos von Kochbuchseiten und Links bleiben gespeichert und lassen sich später einlesen.
// BILDER=<Ordner> speichert Bildschirmfotos.
import { starte } from './browser.mjs';

const { handy, ok, fehler, ende } = await starte();
const foto = (p, n) => (process.env.BILDER ? p.screenshot({ path: `${process.env.BILDER}/${n}.png`, fullPage: true }) : null);
const rezept = {
  isRecipe: true, title: 'Omas Käsespätzle', description: 'Mit Röstzwiebeln.', servings: 4, prepMinutes: 20, totalMinutes: 45, difficulty: 'leicht',
  ingredients: [{ amount: 400, unit: 'g', name: 'Mehl', note: '', group: '' }, { amount: 2, amountMax: 3, unit: '', name: 'Zwiebeln', note: '', group: '' }],
  steps: [{ text: 'Teig rühren und durch die Presse drücken.', minutes: 0 }, { text: 'Mit Käse 10 Min. backen.', minutes: 10 }],
  tips: [], tags: [], categories: ['vegetarisch'], cuisine: 'deutsch', language: 'de', problem: '', imageQuery: [], servingOptions: [],
  dishPhoto: { page: 0, box: [100, 100, 700, 900], textTop: 'oben', person: false },
};
try {
  const p = await handy();
  p.setDefaultTimeout(9000);
  let antwort = null;
  let bilder = 0;
  await p.route('https://generativelanguage.googleapis.com/**', (route) => {
    bilder = (route.request().postDataJSON()?.contents?.[0]?.parts || []).filter((x) => x.inline_data).length;
    if (!antwort) return route.fulfill({ status: 429, contentType: 'application/json', body: '{"error":{"message":"Quota exceeded"}}' });
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(antwort) }] } }] }) });
  });
  await p.evaluate(() => { localStorage.setItem('culina.geminiKey', 'test'); });
  await p.reload();
  const seiten = await p.evaluate(async () => {
    const seite = async (farbe, breit = 1800, hoch = 2400) => {
      const c = document.createElement('canvas');
      c.width = breit; c.height = hoch;
      const x = c.getContext('2d');
      x.fillStyle = farbe; x.fillRect(0, 0, breit, hoch);
      const b = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9));
      return [...new Uint8Array(await b.arrayBuffer())];
    };
    return [await seite('#d9a066'), await seite('#8fbc6a'), await seite('#d9a066', 1080, 6000)];
  });
  await p.setInputFiles('#photo-input', []).catch(() => {});
  // Über das Plus: Fotos wählen und lesen lassen
  await p.evaluate(() => { document.querySelector('[data-act="add"]')?.click(); });
  await p.locator('[data-act="add-photo"]').first().click();
  await p.locator('[data-c="gallery"]').waitFor();
  await p.setInputFiles('#photo-input', seiten.slice(0, 2).map((b, k) => ({ name: `seite${k}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(b) })));
  await p.locator('[data-c="read"]:enabled').click();
  await p.locator('[data-act="job-keep"]').waitFor();
  ok('Beide Fotos gingen an die KI', bilder === 2, bilder);
  await foto(p, 'fotos-fehler');
  await p.click('[data-act="job-keep"]');
  await p.waitForSelector('.r-title');
  const lade = () => p.evaluate(async () => {
    const DB = await import('/js/db.js');
    const [r] = await DB.allRecipes();
    const breit = await Promise.all((r.source?.pageIds || []).map(async (id) => { const b = await createImageBitmap(await DB.getPhoto(id)); return Math.max(b.width, b.height); }));
    return { ...r, breit };
  });
  const gemerkt = await lade();
  ok('Die Fotos sind als Rezept gespeichert, in voller Schärfe', gemerkt.noAi && gemerkt.breit.length === 2 && gemerkt.breit.every((x) => x === 2200), JSON.stringify(gemerkt.breit));
  const seite = await p.textContent('.recipe');
  ok('Das Rezept sagt, was los ist, und bietet das Einlesen an', /Fotorezept vom/.test(seite) && /Deine Fotos sind gespeichert/.test(seite) && /Fotos jetzt einlesen/.test(seite), seite.slice(0, 300));
  ok('Nährwerte, Titelbild und Teilen kommen erst mit dem fertigen Rezept', !(await p.locator('[data-act="own-photo"], [data-act="share-recipe"], [data-act="calc-nutrition"]').count()));
  await foto(p, 'fotos-gemerkt');

  await p.click('[data-act="finish-ai"]');
  await p.waitForFunction(() => !document.querySelector('[data-act="finish-ai"]')?.disabled);
  ok('Antwortet die KI immer noch nicht, bleiben die Fotos', (await lade()).noAi === true && (await lade()).breit.length === 2);

  antwort = rezept;
  await p.reload(); // die App vergisst dabei, welche Modelle leer waren
  await p.waitForSelector('[data-act="finish-ai"]');
  await p.click('[data-act="finish-ai"]');
  await p.waitForFunction(() => document.querySelector('.r-title')?.textContent === 'Omas Käsespätzle');
  const fertig = await lade();
  ok('Danach steht das ganze Rezept da', !fertig.noAi && !fertig.incomplete && fertig.ingredients.length === 2 && fertig.ingredients[1].amountMax === 3 && fertig.steps.length === 2 && !fertig.problem, JSON.stringify(fertig).slice(0, 400));
  ok('Titelbild ist aus dem Foto ausgeschnitten, die Originalseiten bleiben', !!fertig.imageId && fertig.breit.length === 2 && fertig.breit.every((x) => x === 1400), JSON.stringify([fertig.imageId, fertig.breit]));
  ok('Nichts bleibt vom Merkzettel stehen', !/Fotorezept|Deine Fotos sind gespeichert/.test(await p.textContent('.recipe')));
  await foto(p, 'fotos-fertig');

  // Dasselbe mit einem Link
  antwort = null;
  const link = 'https://www.kochseite.invalid/lasagne';
  await p.route('**/culina-tiktok.alexschollenberger.workers.dev/**', (route) => route.fulfill({ contentType: 'application/json', body: '{"ok":false,"status":503}' }));
  await p.reload();
  await p.evaluate(() => { location.hash = '#/'; });
  await p.waitForTimeout(300);
  const linkLesen = async () => {
    await p.evaluate(() => { const k = document.createElement('button'); k.dataset.act = 'add-link'; document.querySelector('#app').append(k); k.click(); });
    await p.fill('textarea[name="u"]', link);
    await p.locator('.sheet [type="submit"]').click();
  };
  await linkLesen();
  await p.locator('[data-act="job-keep"]').waitFor({ timeout: 20000 });
  await foto(p, 'link-fehler');
  await p.click('[data-act="job-keep"]');
  await p.waitForSelector('.r-title');
  const alleRezepte = () => p.evaluate(async () => (await import('/js/db.js')).allRecipes());
  const [kurz] = (await alleRezepte()).filter((x) => x.noAi);
  const text = await p.textContent('.recipe');
  ok('Der Link ist gespeichert und lässt sich später einlesen', kurz?.source.url === link && /kochseite\.invalid-Rezept vom/.test(text) && /Link jetzt einlesen/.test(text) && !/Titelbild/.test(text), text.slice(0, 300));
  await foto(p, 'link-gemerkt');
  antwort = { ...rezept, title: 'Lasagne', dishPhoto: undefined };
  await p.reload();
  await p.click('[data-act="finish-ai"]');
  await p.waitForFunction(() => document.querySelector('.r-title')?.textContent === 'Lasagne', null, { timeout: 20000 });
  const danach = await alleRezepte();
  ok('Das fertige Rezept ersetzt den gespeicherten Link', danach.length === 2 && danach.some((x) => x.id === kurz.id && x.title === 'Lasagne' && !x.noAi && !x.incomplete && x.steps.length === 2), JSON.stringify(danach.map((x) => [x.title, x.noAi, x.incomplete])));

  // Ein langes Bildschirmfoto, auf dem die Schritte fehlen
  antwort = { ...rezept, title: 'Kürbissuppe', steps: [], complete: false, recipes: 1, problem: 'Die Schritte sind nicht zu sehen.' };
  await p.evaluate(() => { location.hash = '#/'; });
  await p.locator('.fab[data-act="add"]').click();
  await p.locator('[data-pick="photo"]').click();
  await p.locator('[data-c="gallery"]').waitFor();
  await p.setInputFiles('#photo-input', [{ name: 'lang.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(seiten[2]) }]);
  await p.locator('[data-c="read"]:enabled').click();
  await p.waitForFunction(() => document.querySelector('.r-title')?.textContent === 'Kürbissuppe', null, { timeout: 20000 });
  ok('Ein langes Bildschirmfoto geht in lesbaren Stücken an die KI', bilder === 3, bilder);
  const halb = await p.textContent('.recipe');
  ok('Fehlt eine Seite, steht das da, mit dem Weg zum ganzen Rezept', /Rezept unvollständig/.test(halb) && /Die Schritte sind nicht zu sehen\. Fehlt eine Seite\? Wähle alle Fotos/.test(halb), halb.slice(0, 400));
  await foto(p, 'fotos-unvollstaendig');
  ok('keine Fehler in der App', !fehler.length, fehler.join(' | '));
} catch (e) { ok('Durchlauf', false, e.message); }
await ende();
