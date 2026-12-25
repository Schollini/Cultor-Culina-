// Vom Link zum Rezept, mit nachgestellter KI: welcher Weg genommen wird, was bei Ausfällen passiert, was auf der Seite steht
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeStorage, kiAntwort, vorlage } from './helfer.mjs';
import { applyRecipeTranslation, fetchTikTokMeta, normNutrition, recipeFromLink, recipeFromPhotos, recipeFromText, recipeLang, setKey, TIKTOK_WORKER, translateRecipe } from '../../js/ai.js';

const TEXT = 'Zutaten:\n300 g Nudeln\n2-3 EL Tomatenmark\n150 g Sahne\n1 Zwiebel\n\nZubereitung:\n1. Nudeln kochen.\n2. Zwiebel 3-4 Min. anbraten.\n3. Tomatenmark und Sahne dazugeben und servieren.';
const rezept = (v, mehr = {}) => ({
  isRecipe: true, title: 'Tomatennudeln', language: 'de', complete: true, recipes: 1, servings: 2, servingsGuess: true,
  ingredients: [['Nudeln', 300, 'g'], ['Tomatenmark', 2, 'EL'], ['Sahne', 150, 'g'], ['Zwiebel', 1, '']].map(([name, amount, unit]) => ({ line: v.zeile(name), name, amount, unit })),
  steps: [['Nudeln kochen.', 'kochen'], ['Zwiebel 3–4 Min. anbraten.', 'anbraten'], ['Tomatenmark und Sahne zugeben, servieren.', 'servieren']].map(([text, wort]) => ({ text, lines: [v.zeile(wort)], minutes: 0 })),
  ...mehr,
});
// ki(vorlage, { modell, body, nr }) → Antwort oder fertige Response. worker: Pfad → Antwort des eigenen Dienstes
function dienste(ki, worker = {}) {
  fakeStorage(); setKey('offline');
  const rufe = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(input);
    if (url.origin === TIKTOK_WORKER) {
      rufe.push(url.pathname);
      const x = typeof worker[url.pathname] === 'function' ? worker[url.pathname](url.searchParams.get('url')) : worker[url.pathname];
      return Response.json(x || { ok: false, error: 'nicht da', status: 503 }, { status: x?.ok === false || !x ? 502 : 200 });
    }
    const body = JSON.parse(init.body);
    const modell = url.pathname.match(/models\/([^:]+)/)[1];
    rufe.push(body.tools ? 'seitenleser' : body.contents[0].parts.some((p) => p.file_data) ? 'video' : body.contents[0].parts.some((p) => p.inline_data) ? 'fotos' : 'text');
    const data = ki(vorlage(body), { modell, body, nr: rufe.length });
    return data instanceof Response ? data : kiAntwort(data);
  };
  return rufe;
}
const verweigert = () => Response.json({ candidates: [{ finishReason: 'RECITATION' }] });
const leer = () => Response.json({ error: { message: 'You exceeded your current quota' } }, { status: 429 });

test('Text: Bereich bleibt, Portionen sind als geschätzt markiert', async () => {
  dienste((v) => rezept(v));
  const { recipe } = await recipeFromText(TEXT);
  assert.deepEqual([recipe.ingredients[1].amount, recipe.ingredients[1].amountMax, recipe.ingredients[1].unit], [2, 3, 'EL']);
  assert.equal(recipe.servingsGuess, true);
  assert.equal(recipe.problem, '');
});

test('Portionen aus der Vorlage gehen vor die Schätzung der KI', async () => {
  dienste((v) => rezept(v, { servings: 4 }));
  const { recipe } = await recipeFromText(`Rezept für 2 Personen\n${TEXT}`);
  assert.equal(recipe.servings, 2);
  assert.equal(recipe.servingsGuess, undefined);
});

test('Verweigert ein Modell die Antwort (bekanntes Rezept), fragt die App das nächste', async () => {
  const modelle = [];
  dienste((v, { modell }) => { modelle.push(modell); return modelle.length === 1 ? verweigert() : rezept(v); });
  const { recipe, model } = await recipeFromText(TEXT);
  assert.equal(recipe.steps.length, 3);
  assert.equal(model, modelle[1]);
  assert.notEqual(modelle[0], modelle[1]);
});

test('KI ganz ausgefallen: Das Rezept entsteht aus der Vorlage, mit Hinweis', async () => {
  dienste(leer);
  const { recipe, model } = await recipeFromText(`Tomatennudeln\n${TEXT}`);
  assert.equal(model, '');
  assert.equal(recipe.title, 'Tomatennudeln');
  assert.equal(recipe.ingredients.length, 4);
  assert.equal(recipe.steps.length, 3);
  assert.match(recipe.problem, /KI hat gerade nicht geantwortet/);
  assert.equal(recipe.nutrition, null);
});

test('Ungültiger Schlüssel wird gemeldet und nicht mit einem Ersatz überspielt', async () => {
  dienste(() => Response.json({ error: { message: 'API key not valid' } }, { status: 400 }));
  await assert.rejects(recipeFromText(TEXT), /Schlüssel ist ungültig/);
});

test('Backform: Vergisst die KI sie, kommt sie aus der Vorlage', async () => {
  dienste((v) => rezept(v, { yield: '' }));
  const { recipe } = await recipeFromText(`${TEXT}\nAlles in eine Auflaufform (20x30 cm) geben.`);
  assert.equal(recipe.yield, 'Auflaufform 20 x 30 cm');
});

test('TikTok: Beschreibung und geteilter Text sind derselbe, die KI bekommt ihn einmal', async () => {
  let gesehen = [];
  dienste((v) => { gesehen = v.lines.map((l) => l.text); return rezept(v); });
  // Beim Teilen gehen die Zeilenumbrüche verloren und der Link hängt hinten dran
  const { recipe } = await recipeFromLink('https://www.tiktok.com/@koch/video/1', { meta: { desc: TEXT }, extraText: `${TEXT.replace(/\n+/g, ' ')} https://vm.tiktok.com/abc/` });
  assert.equal(gesehen.filter((x) => /300 g Nudeln/.test(x)).length, 1);
  assert.equal(recipe.ingredients.length, 4);
});

test('Rezeptseite: Nährwerte der Seite, „1 Portion“ für ein ganzes Blech wird aufgeteilt', async () => {
  const page = { ok: true, title: 'Tomatennudeln', text: TEXT, recipe: { name: 'Tomatennudeln', yield: '1 Portion', ingredients: ['300 g Nudeln', '2-3 EL Tomatenmark', '150 g Sahne', '1 Zwiebel'], steps: ['Nudeln kochen.', 'Zwiebel 3-4 Min. anbraten.', 'Tomatenmark und Sahne dazugeben und servieren.'], nutrition: { calories: '3600 kcal', proteinContent: '60 g' }, images: [] } };
  const rufe = dienste((v) => rezept(v, { servings: 12, nutrition: { per100g: { kcal: 200 }, perServing: { kcal: 250, grams: 150 }, note: '' } }), { '/page': page });
  const { recipe } = await recipeFromLink('https://kochseite.invalid/nudeln');
  assert.deepEqual(rufe, ['/page', 'text']);
  assert.equal(recipe.servings, 12);
  assert.equal(recipe.servingsGuess, true);
  assert.equal(recipe.nutrition.perServing.kcal, 300);
  assert.equal(recipe.nutrition.per100g.kcal, 200);
  assert.match(recipe.nutrition.note, /Rezeptseite/);
});

test('Pinterest: Der Pin nennt nur Zutaten ohne Einheiten, das Rezept steht auf der verlinkten Seite', async () => {
  const pin = { ok: true, url: 'https://de.pinterest.com/pin/1/', link: 'https://kochseite.invalid/nudeln?utm_source=pinterest\\u0026utm_medium=pin', text: 'Nudeln\nMerken', images: [], recipe: { name: 'Tomatennudeln', ingredients: ['300 Nudeln', '2 Tomatenmark', '150 Sahne', '1 Zwiebel'], steps: [], images: [] } };
  const seite = { ok: true, title: 'Tomatennudeln', text: TEXT, images: [], recipe: { name: 'Tomatennudeln', yield: '2 Portionen', ingredients: ['300 g Nudeln', '2-3 EL Tomatenmark', '150 g Sahne', '1 Zwiebel'], steps: ['Nudeln kochen.', 'Zwiebel 3-4 Min. anbraten.', 'Tomatenmark und Sahne dazugeben und servieren.'], images: [] } };
  const worker = (ziel) => ({ '/page': (u) => (u.includes('pinterest') ? pin : ziel) });
  const rufe = dienste((v) => rezept(v), worker(seite));
  const da = await recipeFromLink('https://de.pinterest.com/pin/1/');
  assert.deepEqual(rufe, ['/page', '/page', 'text']);
  assert.equal(da.recipe.steps.length, 3);
  assert.deepEqual([da.recipe.ingredients[0].amount, da.recipe.ingredients[0].unit], [300, 'g']);
  assert.match(da.viaLink, /^https:\/\/kochseite\.invalid\/nudeln/);
  // Die Seite lässt sich nicht abrufen: Geminis Seitenleser bekommt die Adresse der Rezeptseite, nicht die des Pins
  let gefragt = '';
  const zu = dienste((v, { body }) => { if (body.tools) { gefragt = body.contents[0].parts[0].text; return { isRecipe: false }; } return rezept(v, { complete: false, steps: [] }); }, worker({ ok: false, error: 'x', status: 403 }));
  const nur = await recipeFromLink('https://de.pinterest.com/pin/1/');
  assert.deepEqual(zu.slice(0, 3), ['/page', '/page', 'seitenleser']);
  assert.match(gefragt, /kochseite\.invalid\/nudeln/);
  assert.equal(nur.recipe.isRecipe, true); // die Zutaten vom Pin
  assert.equal(nur.recipe.incomplete, true);
  // Auch ohne KI bleiben die Zutaten
  dienste(leer, worker({ ok: false, error: 'x', status: 403 }));
  assert.equal((await recipeFromLink('https://de.pinterest.com/pin/1/')).recipe.ingredients.length, 4);
});

test('Seite gelöscht oder gesperrt: klare Meldung statt „kein Rezept“', async () => {
  const weg = dienste(() => ({ isRecipe: false }), { '/page': { ok: false, error: 'x', status: 404 } });
  assert.match((await recipeFromLink('https://www.kochseite.invalid/alt')).recipe.problem, /kochseite\.invalid nicht mehr/);
  assert.deepEqual(weg, ['/page']); // dafür braucht es keine KI
  const zu = dienste(() => ({ isRecipe: false }), { '/page': { ok: false, error: 'x', status: 403 } });
  assert.match((await recipeFromLink('https://kochseite.invalid/zu')).recipe.problem, /kochseite\.invalid lässt sich nicht automatisch lesen/);
  assert.deepEqual(zu, ['/page', 'seitenleser']);
});

test('TikTok: gelöschter Beitrag ist etwas anderes als „gerade nicht erreichbar“', async () => {
  dienste(() => ({}), { '/': { ok: false, gone: true } });
  assert.deepEqual(await fetchTikTokMeta('https://vm.tiktok.com/Weg/'), { gone: true });
});

test('TikTok-Fotobeitrag: Steht das Rezept im Text, werden die Bilder nicht gelesen, sonst schon', async () => {
  const link = 'https://www.tiktok.com/@koch/photo/1';
  let geladen = 0;
  const loadSlides = async () => { geladen += 1; return [new Blob(['x'], { type: 'image/jpeg' })]; };
  globalThis.FileReader = class { readAsDataURL() { this.result = 'data:image/jpeg;base64,eA=='; queueMicrotask(() => this.onload()); } };
  let rufe = dienste((v) => rezept(v));
  const a = await recipeFromLink(link, { meta: { isPhoto: true, desc: TEXT }, loadSlides });
  assert.equal(a.recipe.steps.length, 3);
  assert.deepEqual([geladen, rufe], [0, ['text']]);
  rufe = dienste(() => ({ isRecipe: true, title: 'Suppe', ingredients: [{ name: 'Lauch', amount: 1 }], steps: [{ text: 'Kochen.' }, { text: 'Servieren.' }] }));
  const b = await recipeFromLink(link, { meta: { isPhoto: true, desc: 'So lecker!' }, loadSlides });
  assert.equal(b.recipe.title, 'Suppe');
  assert.equal(b.pages.length, 1);
  assert.deepEqual([geladen, rufe], [1, ['fotos']]);
});

const foto = () => new Blob(['x'], { type: 'image/jpeg' });
const lesbar = () => { globalThis.FileReader = class { readAsDataURL() { this.result = 'data:image/jpeg;base64,eA=='; queueMicrotask(() => this.onload()); } }; };
test('Foto: Die Mengen kommen aus der abgeschriebenen Zeile, Zutaten aus den Schritten bleiben, wie sie sind', async () => {
  lesbar();
  dienste(() => ({
    isRecipe: true, title: 'Rührkuchen', language: 'de', servings: 12, complete: true, recipes: 1, servingOptions: [],
    ingredients: [
      { raw: '2–3 EL Zucker, gesiebt', name: 'Zucker', amount: 2.5, amountMax: 0, unit: 'EL', note: 'gesiebt' },
      { raw: 'ca. 200 g Mehl', name: 'Mehl', amount: 200, amountMax: 0, unit: 'g' },
      { raw: '1 ½ TL Backpulver', name: 'Backpulver', amount: 1, amountMax: 0, unit: 'TL' },
      { raw: '1 Dose (400 g) Mais', name: 'Mais', amount: 400, amountMax: 0, unit: 'g' },
      { raw: '1 cup milk', name: 'Milch', amount: 240, amountMax: 0, unit: 'ml' },
      { raw: 'Salz', name: 'Salz', amount: 0, amountMax: 0, unit: '' },
      { raw: '', name: 'Butter', amount: 1, amountMax: 0, unit: 'EL', group: 'Aus deiner Küche' },
      null,
    ],
    steps: [{ text: 'Alles verrühren.' }, { text: 'Bei 180 °C 40 Minuten backen.', minutes: 40 }],
  }));
  const { recipe } = await recipeFromPhotos([foto()]);
  assert.deepEqual(recipe.ingredients.map((i) => [i.amount, i.amountMax || 0, !!i.about, i.unit, i.name]), [
    [2, 3, false, 'EL', 'Zucker'], [200, 0, true, 'g', 'Mehl'], [1.5, 0, false, 'TL', 'Backpulver'], [400, 0, false, 'g', 'Mais'], [240, 0, true, 'ml', 'Milch'], [0, 0, false, '', 'Salz'], [1, 0, false, 'EL', 'Butter'],
  ]);
  assert.deepEqual([recipe.incomplete, recipe.problem, 'raw' in recipe.ingredients[0]], [undefined, '', false]);
});

test('Foto: Spalten für mehrere Personenzahlen bleiben, wie die KI sie liest', async () => {
  lesbar();
  dienste(() => ({
    isRecipe: true, title: 'Bowl', language: 'de', servings: 2, servingOptions: [2, 3, 4], complete: true, recipes: 1,
    ingredients: [{ raw: 'Karotte 1 | 1,5 | 2 Stück', name: 'Karotte', amount: 1, unit: 'Stück', amounts: [1, 1.5, 2] }, { raw: 'Reis 150 g | 225 g | 300 g', name: 'Reis', amount: 150, unit: 'g', amounts: [150, 225, 300] }],
    steps: [{ text: 'Reis kochen.' }, { text: 'Karotte raspeln.' }],
  }));
  const { recipe } = await recipeFromPhotos([foto()]);
  assert.deepEqual(recipe.ingredients.map((i) => i.amounts), [[1, 1.5, 2], [150, 225, 300]]);
  assert.deepEqual([recipe.servings, recipe.servingOptions], [2, [2, 3, 4]]);
});

test('Foto: Fehlen die Schritte, ist das Rezept unvollständig. Mehrere Rezepte auf der Seite werden gemeldet', async () => {
  lesbar();
  dienste(() => ({ isRecipe: true, title: 'Bowl', language: 'de', complete: false, recipes: 1, ingredients: [{ raw: '150 g Reis', name: 'Reis', amount: 150, unit: 'g' }], steps: [], problem: 'Die Schritte sind nicht zu sehen.' }));
  const a = (await recipeFromPhotos([foto()])).recipe;
  assert.deepEqual([a.isRecipe, a.incomplete, a.problem], [true, true, 'Die Schritte sind nicht zu sehen.']);
  dienste(() => ({ isRecipe: true, title: 'Bowl', language: 'de', complete: true, recipes: 2, ingredients: [{ raw: '150 g Reis', name: 'Reis', amount: 150, unit: 'g' }], steps: [{ text: 'Reis kochen.' }] }));
  const b = (await recipeFromPhotos([foto()])).recipe;
  assert.deepEqual([b.incomplete, b.problem], [undefined, 'Das Original enthält 2 Rezepte. Hier ist nur eines davon.']);
});

test('Fotos, die sich überlappen: Doppelte Zeilen und Schritte kommen nur einmal ins Rezept', async () => {
  lesbar();
  const reis = { raw: '150 g Reis', name: 'Reis', amount: 150, unit: 'g', group: '' };
  dienste(() => ({
    isRecipe: true, title: 'Bowl', language: 'de', complete: true, recipes: 1, problem: 'Keine.',
    ingredients: [reis, { raw: '1 Prise Salz', name: 'Salz', amount: 1, unit: 'Prise', group: 'Reis' }, reis, { raw: '1 Prise Salz', name: 'Salz', amount: 1, unit: 'Prise', group: 'Soße' }],
    steps: [{ text: 'Reis kochen.' }, { text: 'Reis kochen.' }, { text: 'Servieren.' }],
  }));
  const { recipe } = await recipeFromPhotos([foto(), foto()]);
  assert.deepEqual([recipe.ingredients.map((i) => `${i.name} ${i.group}`), recipe.steps.length, recipe.problem], [['Reis ', 'Salz Reis', 'Salz Soße'], 2, '']);
});

test('Foto: Der Timer richtet sich nach der Zeit im Schritt, ohne Zeitangabe bleibt er', async () => {
  lesbar();
  dienste(() => ({ isRecipe: true, title: 'Bowl', language: 'de', complete: true, recipes: 1, ingredients: [{ raw: '150 g Reis', name: 'Reis', amount: 150, unit: 'g' }], steps: [{ text: 'Reis 10–12 Minuten kochen.', minutes: 11 }, { text: 'Ruhen lassen.', minutes: 5 }, { text: '2 Stunden kalt stellen.', minutes: 2 }] }));
  assert.deepEqual((await recipeFromPhotos([foto()])).recipe.steps.map((s) => s.minutes), [12, 5, 120]);
});

test('TikTok-Fotobeitrag: Stehen auf den Bildern nur Zutaten, holt sich die App die Schritte von der verlinkten Seite', async () => {
  lesbar();
  const rufe = dienste((v, { body }) => (body.contents[0].parts.some((p) => p.inline_data)
    ? { isRecipe: true, title: 'Nudeln', language: 'de', complete: false, recipes: 1, ingredients: [{ raw: '300 g Nudeln', name: 'Nudeln', amount: 300, unit: 'g' }], steps: [] }
    : rezept(v)), { '/page': { ok: true, status: 200, text: TEXT } });
  const { recipe } = await recipeFromLink('https://www.tiktok.com/@koch/photo/1', { meta: { isPhoto: true, desc: 'So lecker! Das Rezept findest du auf https://blog.example/nudeln' }, loadSlides: async () => [foto()] });
  assert.deepEqual([recipe.steps.length, recipe.incomplete, rufe], [3, undefined, ['fotos', '/page', 'text']]);
});

const instagram = (text) => `koch.name\nOriginal-Audio\nProfil ansehen\nkoch.name\n243 Beiträge · 216K Follower\nMehr auf Instagram ansehen\nGefällt mir Kommentieren Teilen Speichern\nGefällt 12 Mal\nkoch.name\n${text}\nAlle 5 Kommentare ansehen\nKommentieren … Instagram`;
test('Instagram: Das Rezept kommt aus dem Text des Beitrags', async () => {
  const seiten = [];
  let rufe = dienste((v) => rezept(v), { '/page': (url) => { seiten.push(url); return url.includes('/reel/') ? { ok: false, status: 429 } : { ok: true, text: instagram(TEXT) }; } });
  const { recipe } = await recipeFromLink('https://www.instagram.com/reel/DCmdaw8CM78/?igsh=x');
  assert.deepEqual([recipe.title, recipe.steps.length, recipe.ingredients.length], ['Tomatennudeln', 3, 4]);
  assert.deepEqual(seiten, ['https://www.instagram.com/reel/DCmdaw8CM78/embed/captioned/', 'https://www.instagram.com/p/DCmdaw8CM78/embed/captioned/']);
  assert.deepEqual(rufe, ['/page', '/page', 'text']);
});

test('Instagram: gelöscht, gesperrt oder ohne Rezept hat je eine eigene Meldung, ohne Anfrage an die KI', async () => {
  const link = 'https://www.instagram.com/p/DCmdaw8CM78/';
  const meldung = async (antwort, extraText = '') => {
    const rufe = dienste((v) => rezept(v), { '/page': antwort });
    const { recipe } = await recipeFromLink(link, { extraText });
    return [recipe.isRecipe, recipe.problem, rufe.includes('text')];
  };
  assert.deepEqual(await meldung({ ok: true, text: 'Instagram\nEntweder funktioniert der Link nicht oder der Beitrag wurde entfernt.' }), [false, 'Diesen Instagram-Beitrag gibt es nicht mehr, oder er ist privat.', false]);
  assert.match((await meldung({ ok: false, status: 429 }))[1], /^Instagram lässt sich nicht automatisch lesen\. Mach Screenshots/);
  assert.match((await meldung({ ok: true, text: instagram('So lecker!') }))[1], /^In diesem Instagram-Beitrag war kein Rezept zu finden/);
  assert.deepEqual(await meldung({ ok: false, status: 429 }, TEXT), [true, '', true]); // Der eingefügte Text genügt
});

const facebook = (text) => ({ ok: true, url: 'https://www.facebook.com/koch/videos/708096667632102/?extid=reels', text: `## Facebook\nAnmelden\nKochseite\nFolgen\n${text}\n12\nTippen, um Stummschaltung aufzuheben`, summary: '', images: ['https://bild.example/kuchen.jpg'] });
test('Facebook: Ein Teilen-Link führt zum Video, dessen Text das Rezept enthält, samt Vorschaubild', async () => {
  const seiten = [];
  const antworten = {
    'https://www.facebook.com/share/r/1AbCdEfGh/': { ok: true, url: 'https://www.facebook.com/reel/708096667632102/?rdid=x', text: '', summary: 'Tomatennudeln...' },
    'https://www.facebook.com/reel/708096667632102/': () => (seiten.length < 3 ? { ok: true, url: 'https://www.facebook.com/reel/708096667632102/', text: '## Dieser Browser wird nicht unterstützt\nSafari\nChrome', summary: 'Tomatennudeln...' } : facebook(TEXT.replace(/\n+/g, ' '))),
  };
  const rufe = dienste((v) => rezept(v), { '/page': (url) => { seiten.push(url); const x = antworten[url]; return typeof x === 'function' ? x() : x; } });
  const { recipe, pageImages } = await recipeFromLink('https://www.facebook.com/share/r/1AbCdEfGh/?mibextid=x');
  assert.deepEqual([recipe.isRecipe, recipe.ingredients.length, pageImages], [true, 4, ['https://bild.example/kuchen.jpg']]);
  assert.deepEqual(seiten, ['https://www.facebook.com/share/r/1AbCdEfGh/', 'https://www.facebook.com/reel/708096667632102/', 'https://www.facebook.com/reel/708096667632102/']);
  assert.deepEqual(rufe, ['/page', '/page', '/page', 'text']);
});

test('Facebook: nur der Anfang zu sehen, gesperrt oder ohne Rezept hat je eine eigene Meldung, ohne Anfrage an die KI', async () => {
  const meldung = async (antwort, extraText = '') => {
    const rufe = dienste((v) => rezept(v), { '/page': antwort });
    const { recipe } = await recipeFromLink('https://www.facebook.com/koch/videos/708096667632102/', { extraText });
    return [recipe.isRecipe, recipe.problem, rufe.includes('text')];
  };
  assert.match((await meldung({ ...facebook(''), text: '', summary: 'REZEPT:\n500 g Mehl\n150 ml Milch\n50 g...' }))[1], /^Facebook zeigt diesen Beitrag hier nicht vollständig\. Mach Screenshots/);
  assert.match((await meldung({ ok: true, url: 'https://m.facebook.com/login/?next=https%3A%2F%2Fwww.facebook.com%2Freel%2F708096667632102%2F', text: 'Facebook', summary: 'Melde dich bei Facebook an' }))[1], /^Facebook zeigt diesen Beitrag hier nicht vollständig/);
  assert.match((await meldung({ ok: false, status: 429 }))[1], /^Facebook lässt sich nicht automatisch lesen/);
  assert.match((await meldung(facebook('So lecker!')))[1], /^In diesem Facebook-Beitrag war kein Rezept zu finden/);
  assert.deepEqual(await meldung({ ok: false, status: 429 }, TEXT), [true, '', true]);
});

test('YouTube: erst die Beschreibung, das Video nur, wenn dort kein Rezept steht', async () => {
  const link = 'https://youtu.be/abcdefghijk';
  let rufe = dienste((v) => rezept(v));
  await recipeFromLink(link, { meta: { title: 'Nudeln', desc: TEXT, lengthSeconds: 300 } });
  assert.deepEqual(rufe, ['text']);
  rufe = dienste(() => ({ isRecipe: true, title: 'Nudeln', language: 'de', complete: true, recipes: 1, ingredients: [{ line: 0, name: 'Nudeln', amount: 300, unit: 'g' }, { line: 0, name: 'Salz', amount: 0 }], steps: [{ lines: [], text: 'Nudeln kochen.' }, { lines: [], text: 'Abgießen.' }] }));
  const { recipe } = await recipeFromLink(link, { meta: { title: 'Nudeln', desc: 'Heute koche ich Nudeln!', lengthSeconds: 60 } });
  assert.deepEqual(rufe, ['video']);
  assert.equal(recipe.ingredients.length, 2);
  assert.equal(recipe.steps.length, 2);
});

test('Übersetzen behält Bereiche und „ca.“, übersetzt Tipps und Form; alte Rezepte bleiben unverändert', async () => {
  dienste(() => ({ title: 'Tomato pasta', description: '', ingredients: [{ unit: 'tbsp', name: 'tomato paste', note: '', group: '' }], steps: ['Cook.'], tips: ['Add pasta water.'], yield: '1 tray', tags: [], nutritionNote: '', problem: '' }));
  const r = { title: 'Tomatennudeln', textLang: 'de', ingredients: [{ amount: 2, amountMax: 3, about: true, unit: 'EL', name: 'Tomatenmark', note: '', group: '' }], steps: [{ text: 'Kochen.', minutes: 0 }], tips: ['Nudelwasser zugeben.'], yield: '1 Blech' };
  const { recipe } = await translateRecipe(r, 'en');
  assert.deepEqual(recipe.ingredients[0], { amount: 2, amountMax: 3, about: true, unit: 'tbsp', name: 'tomato paste', note: '', group: '' });
  assert.deepEqual([recipe.tips, recipe.yield], [['Add pasta water.'], '1 tray']);
  const back = applyRecipeTranslation(recipe, 'de').recipe;
  assert.deepEqual([back.tips, back.yield, back.ingredients[0].amountMax], [['Nudelwasser zugeben.'], '1 Blech', 3]);
  const alt = applyRecipeTranslation({ title: 'Kuchen', textLang: 'de', ingredients: [{ amount: 1, unit: '', name: 'Ei' }], steps: [] }, 'de').recipe;
  assert.ok(!('tips' in alt.i18n.de) && !('yield' in alt.i18n.de));
});

test('Sprache eines Rezepts: „Butter“ macht aus einem englischen Rezept kein deutsches', () => {
  const r = (title, namen, schritt) => ({ title, ingredients: namen.map((name) => ({ name, unit: 'EL' })), steps: [{ text: schritt }] });
  assert.equal(recipeLang(r('Creamy Chicken Pasta', ['Butter', 'Flour', 'Garlic salt'], 'Melt butter in a pan. Add flour and cook for a few minutes.')), 'en');
  assert.equal(recipeLang(r('Butter Chicken Rice Bowl', ['Butter', 'Mehl', 'Knoblauch'], 'Die Butter in der Pfanne schmelzen und das Mehl einrühren.')), 'de');
  assert.equal(recipeLang(r('Блины', ['Молоко', 'Мука'], 'Смешать и выпекать.')), 'ru');
  assert.equal(recipeLang(r('Пирог с мясом', ['Mehl', 'Hackfleisch', 'Zwiebel'], 'Den Teig kneten und eine Stunde gehen lassen.')), 'de'); // nur der Name ist russisch
});

test('GROSSBUCHSTABEN der KI werden ruhig geschrieben, Abkürzungen bleiben', async () => {
  dienste((v) => rezept(v, { title: 'CREMIGE Tomatennudeln BBQ', ingredients: [{ line: v.zeile('Nudeln'), name: 'NUDELN', amount: 300, unit: 'g', group: 'FÜR DIE PASTA' }, { line: v.zeile('Zwiebel'), name: 'TK-Zwiebel', amount: 1, unit: '' }] }));
  const { recipe } = await recipeFromText(TEXT);
  assert.deepEqual([recipe.title, recipe.ingredients[0].name, recipe.ingredients.find((i) => /zwiebel/i.test(i.name)).name], ['Cremige Tomatennudeln BBQ', 'Nudeln', 'TK-Zwiebel']);
});

test('Nährwerte: Die KI nennt nur eine Portion, die Werte je 100 g rechnet die App aus', () => {
  const n = normNutrition({ grams: 300, kcal: 418.5, protein: 52.5, carbs: 31.5, fat: 8, fiber: 2, micros: { salt: 1.5, vitC: 12 }, note: 'geschätzt' });
  assert.deepEqual([n.perServing.kcal, n.perServing.protein, n.perServing.grams, n.perServing.micros.salt], [419, 52.5, 300, 1.5]);
  assert.deepEqual([n.per100g.kcal, n.per100g.protein, n.per100g.carbs, n.per100g.micros.salt, n.per100g.micros.vitC], [140, 17.5, 10.5, 0.5, 4]);
  // Verrennt sich die KI beim Gewicht, bleiben die Werte der Portion brauchbar
  const wild = normNutrition({ grams: Number(`2885${'0'.repeat(400)}`), kcal: 418, protein: 52.5, carbs: 31.5, fat: 8, fiber: 2 });
  assert.deepEqual([wild.perServing.kcal, wild.perServing.grams, wild.per100g.kcal], [418, 0, 0]);
  // Ältere Rezepte und die Nährwerte von Rezeptseiten haben beide Angaben schon
  assert.equal(normNutrition({ per100g: { kcal: 180 }, perServing: { kcal: 700, grams: 390 } }).per100g.kcal, 180);
});

test('Bleibt ein Wort unübersetzt stehen, lässt die App nur diese Stelle noch einmal übersetzen', async () => {
  const text = 'Борщ\nИнгредиенты:\nГовядина 400 г\nСвёкла 300 г\nСоль 1 ч. л.\n\nПриготовление:\n1. Нарезать говядину и свёклу.\n2. Варить 60 минут.';
  const antwort = (v, name) => ({
    isRecipe: true, title: 'Borschtsch', language: 'ru', complete: true, recipes: 1, servings: 4, servingsGuess: true,
    ingredients: [{ line: v.zeile('Говядина'), name, amount: 400, unit: 'g' }, { line: v.zeile('Свёкла'), name: 'Rote Bete', amount: 300, unit: 'g' }, { line: v.zeile('Соль'), name: 'Salz', amount: 1, unit: 'TL' }],
    steps: [{ lines: [v.zeile('Нарезать')], text: 'Rindfleisch und Rote Bete schneiden.', minutes: 0 }, { lines: [v.zeile('Варить')], text: '60 Minuten kochen.', minutes: 60 }],
  });
  const fragen = [];
  dienste((v, { body }) => { const t = body.contents[0].parts[0].text; fragen.push(t); return /noch nicht übersetzt/.test(t) ? { texts: ['Rindfleisch'] } : antwort(v, 'Говядина'); });
  assert.deepEqual((await recipeFromText(text)).recipe.ingredients.map((i) => i.name), ['Rindfleisch', 'Rote Bete', 'Salz']);
  assert.equal(fragen.length, 2);
  assert.match(fragen[1], /1\| Говядина/);
  // Ist alles übersetzt, bleibt es bei einer Anfrage. Antwortet die KI beim zweiten Mal nicht, bleibt das Wort stehen
  fragen.length = 0; dienste((v, { body }) => { fragen.push(1); return antwort(v, 'Rindfleisch'); });
  await recipeFromText(text);
  assert.equal(fragen.length, 1);
  dienste((v, { body }) => (/noch nicht übersetzt/.test(body.contents[0].parts[0].text) ? leer() : antwort(v, 'Говядина')));
  assert.equal((await recipeFromText(text)).recipe.ingredients[0].name, 'Говядина');
});

test('Dasselbe Rezept in zwei Sprachen gilt nicht als zweites Rezept, ein anderes Gericht schon', async () => {
  const zwei = `${TEXT}\n\nIngredients:\n300 g pasta\n2-3 tbsp tomato paste\n150 g cream\n1 onion\n\nInstructions:\n1. Cook the pasta.\n2. Fry the onion for 3-4 minutes.\n3. Add tomato paste and cream and serve.`;
  dienste((v) => rezept(v, { recipes: 2 }));
  assert.equal((await recipeFromText(zwei)).recipe.problem, '');
  dienste((v) => rezept(v, { recipes: 2 }));
  assert.match((await recipeFromText(`${TEXT}\n\nObstsalat\nZutaten:\n2 Äpfel\n3 Bananen\n200 g Trauben\n1 EL Honig\n\nZubereitung:\n1. Obst schneiden.\n2. Mit Honig verrühren.`)).recipe.problem, /2 Rezepte/);
});

test('Nährwerte ohne Bezug: 54 kcal für einen Teller Eintopf gelten je 100 g', async () => {
  const seite = (calories) => ({ ok: true, url: 'https://beispiel.ru/a', recipe: { name: 'Борщ', yield: '4', ingredients: ['Говядина 400 г', 'Свёкла 300 г', 'Соль 1 ч. л.', 'Вода 2 л'], steps: ['Нарезать говядину и свёклу.', 'Варить 60 минут с солью.'], nutrition: { calories } }, text: '' });
  const antwort = (v) => ({
    isRecipe: true, title: 'Borschtsch', language: 'ru', complete: true, recipes: 1, servings: 4,
    ingredients: [['Говядина', 'Rindfleisch', 400, 'g'], ['Свёкла', 'Rote Bete', 300, 'g'], ['Соль', 'Salz', 1, 'TL'], ['Вода', 'Wasser', 2, 'l']].map(([wort, name, amount, unit]) => ({ line: v.zeile(wort), name, amount, unit })),
    steps: [{ lines: [v.zeile('Нарезать')], text: 'Rindfleisch und Rote Bete schneiden.' }, { lines: [v.zeile('Варить')], text: '60 Minuten mit Salz kochen.' }],
    nutrition: { grams: 450, kcal: 270, protein: 18, carbs: 20, fat: 12, fiber: 5, micros: {}, note: '' },
  });
  dienste(antwort, { '/page': seite('54 кКал') });
  const { recipe: a } = await recipeFromLink('https://beispiel.ru/a');
  assert.deepEqual([a.nutrition.per100g.kcal, a.nutrition.perServing.kcal], [54, 243]);
  dienste(antwort, { '/page': seite('310 кКал') });
  const { recipe: b } = await recipeFromLink('https://beispiel.ru/a');
  assert.equal(b.nutrition.perServing.kcal, 310);
});

test('Türkische Seite: Die KI übersetzt nur die Schritte. Sie bleiben deutsch, und die Namen kommen in einer zweiten Anfrage nach', async () => {
  const text = 'Karnıyarık\n\n6 adet patlıcan\n3 yemek kaşığı zeytinyağı\n350 gram kıyma\n2 diş sarımsak\n2 adet domates\n\n350 gram kıymayı ekleyin ve kavurun.\nDomatesleri ekleyin, 5 dakika daha pişirin.\nPatlıcanları 170 derece fırında 25 dakika pişirin.';
  const namen = ['Patlıcan', 'Zeytinyağı', 'Kıyma', 'Sarımsak', 'Domates'];
  let gefragt = '';
  dienste((v, { body }) => {
    const frage = body.contents[0].parts[0].text;
    if (/fehlen noch/.test(frage)) return { ingredients: [], steps: [] }; // „350 gram kıymayı ekleyin“ ist keine Zutat
    if (/noch nicht übersetzt/.test(frage)) { gefragt = frage; return { texts: ['Auberginen', 'Olivenöl', 'Hackfleisch', 'Knoblauch', 'Tomaten'] }; }
    return {
      isRecipe: true, title: 'Gefüllte Auberginen', language: 'de', complete: true, recipes: 1, servings: 6, servingsGuess: true,
      ingredients: [[6, 'Stück', 'patlıcan'], [3, 'EL', 'zeytinyağı'], [350, 'g', '350 gram kıyma'], [2, 'Zehe', 'sarımsak'], [2, 'Stück', 'adet domates']].map(([amount, unit, wort], k) => ({ line: v.zeile(wort), name: namen[k], amount, unit })),
      steps: [['Das Hackfleisch hinzufügen und anbraten.', 'kavurun'], ['Die Tomaten dazugeben und 5 Minuten weitergaren.', 'Domatesleri'], ['Die Auberginen im Ofen bei 170 Grad 25 Minuten backen.', '170']].map(([text, wort]) => ({ text, lines: [v.zeile(wort)], minutes: 0 })),
    };
  });
  const { recipe } = await recipeFromText(text);
  assert.match(gefragt, /1\| Patlıcan/);
  assert.deepEqual(recipe.ingredients.map((i) => `${i.amount} ${i.unit} ${i.name}`), ['6 Stück Auberginen', '3 EL Olivenöl', '350 g Hackfleisch', '2 Zehe Knoblauch', '2 Stück Tomaten']);
  assert.deepEqual(recipe.steps.map((s) => s.text.slice(0, 16)), ['Das Hackfleisch ', 'Die Tomaten dazu', 'Die Auberginen i']);
});
