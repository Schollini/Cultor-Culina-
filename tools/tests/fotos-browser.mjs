// Kochbuchseiten fotografiert, aber die KI antwortet nicht: Fotos bleiben gespeichert und lassen sich später einlesen.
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
    const seite = async (farbe) => {
      const c = document.createElement('canvas');
      c.width = 1800; c.height = 2400;
      const x = c.getContext('2d');
      x.fillStyle = farbe; x.fillRect(0, 0, 1800, 2400);
      const b = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9));
      return [...new Uint8Array(await b.arrayBuffer())];
    };
    return [await seite('#d9a066'), await seite('#8fbc6a')];
  });
  await p.setInputFiles('#photo-input', []).catch(() => {});
  // Über das Plus: Fotos wählen und lesen lassen
  await p.evaluate(() => { document.querySelector('[data-act="add"]')?.click(); });
  await p.locator('[data-act="add-photo"]').first().click();
  await p.locator('[data-c="gallery"]').waitFor();
  await p.setInputFiles('#photo-input', seiten.map((b, k) => ({ name: `seite${k}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(b) })));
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
  ok('keine Fehler in der App', !fehler.length, fehler.join(' | '));
} catch (e) { ok('Durchlauf', false, e.message); }
await ende();
