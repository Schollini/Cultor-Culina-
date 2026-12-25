// Titelbild: Ausschnitt berechnen, Bilder ansehen und prüfen lassen, Bild-KI anfragen. Die KI ist nachgestellt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeStorage } from './helfer.mjs';
import * as AI from '../../js/ai.js';
import { planCrop, sitePhotos, tikTokPhotos } from '../../js/titelbild.js';

const HANDY = { w: 1080, h: 1920 };
const mitte = ([y0, x0, y1, x1]) => [(y0 + y1) / 2, (x0 + x1) / 2];
const drin = (innen, aussen) => innen[0] >= aussen[0] && innen[1] >= aussen[1] && innen[2] <= aussen[2] && innen[3] <= aussen[3];
const beruehrt = (a, b) => Math.min(a[2], b[2]) > Math.max(a[0], b[0]) && Math.min(a[3], b[3]) > Math.max(a[1], b[1]);
const format = ([y0, x0, y1, x1], { w, h }) => ((x1 - x0) * w) / ((y1 - y0) * h);

test('Ausschnitt: ganzes Gericht, mittig, mit Rand auf allen Seiten', () => {
  const food = [400, 250, 620, 750];
  const p = planCrop(HANDY, { food, dish: food });
  assert.ok(drin(food, p.box), String(p.box));
  assert.equal(p.seen, 1);
  assert.ok(p.tight < 0.1, `Rand fehlt: ${p.tight}`);
  assert.ok(p.share > 0.34 && p.share < 0.8, `Anteil ${p.share}`);
  const [my, mx] = mitte(p.box);
  assert.ok(Math.abs(my - 510) < 25 && Math.abs(mx - 500) < 25, `${my} ${mx}`);
  const f = format(p.box, HANDY);
  assert.ok(f >= 0.79 && f <= 1.56, `Format ${f}`);
});

test('Ausschnitt bleibt im Bild und zoomt ein kleines Gericht nicht bis zur Unschärfe heran', () => {
  for (const food of [[0, 0, 200, 300], [850, 700, 1000, 1000], [480, 480, 520, 520], [0, 0, 1000, 1000]]) {
    const p = planCrop(HANDY, { food, dish: food });
    assert.ok(drin(p.box, [-0.1, -0.1, 1000.1, 1000.1]), String(p.box));
    assert.ok(p.side >= 300, `${food}: ${p.side} px`);
  }
});

test('Sauberer Ausschnitt enthält nichts Störendes, notfalls gibt es keinen', () => {
  const food = [420, 100, 800, 900];
  const schrift = { label: 'text', box: [200, 150, 330, 850] };
  const hand = { label: 'skin', box: [880, 700, 1000, 1000] };
  const p = planCrop(HANDY, { food, dish: food, things: [schrift, hand] }, { clean: true });
  assert.ok(!beruehrt(p.box, schrift.box) && !beruehrt(p.box, hand.box), String(p.box));
  assert.ok(p.seen > 0.97);
  // Schrift quer über dem Essen: kein sauberer Ausschnitt, der noch das Gericht zeigt
  const quer = { label: 'text', box: [560, 0, 660, 1000] };
  assert.equal(planCrop(HANDY, { food, dish: food, things: [quer] }, { clean: true }), null);
  // Besteck darf im Bild sein
  assert.ok(planCrop(HANDY, { food, dish: food, things: [{ label: 'cutlery', box: [500, 500, 700, 900] }] }, { clean: true }).seen > 0.97);
});

test('Balken am Bildrand kommt nicht mit ins Titelbild, auch nicht in die Vorlage für die Bild-KI', () => {
  const bild = { w: 1920, h: 1080 }; // Lasagne aus einem YouTube-Video mit weißer Senderleiste unten
  const teile = { food: [336, 238, 700, 690], dish: [293, 192, 838, 805], things: [{ label: 'bar', box: [908, 0, 1000, 1000] }] };
  for (const clean of [true, false]) {
    const p = planCrop(bild, teile, { clean });
    assert.ok(p.box[2] <= 908, `${clean} ${p.box}`);
    assert.ok(p.seen === 1 && p.whole > 0.85, `${p.seen} ${p.whole}`);
  }
});

test('Erkennt, wenn man nur einen Ausschnitt vom Teller sieht (zu nah), ein Kuchen über die volle Breite ist es nicht', () => {
  const suppe = planCrop({ w: 1233, h: 1764 }, { dish: [0, 0, 877, 1000], food: [138, 0, 756, 924] }, { clean: true });
  assert.equal(suppe.open, false);
  const kuchen = planCrop(HANDY, { dish: [338, 0, 848, 1000], food: [338, 0, 848, 1000] }, { clean: true });
  assert.equal(kuchen.open, true);
});

test('Foto einer Rezeptseite: weniger heranzoomen, Gläser in der Dekoration stören nicht', () => {
  const bild = { w: 2048, h: 1319 }; // gedeckter Tisch, die Schüssel ist nur ein kleiner Teil davon
  const teile = { food: [316, 521, 542, 733], dish: [313, 513, 570, 747], things: [{ label: 'packaging', box: [100, 420, 330, 530] }] };
  const video = planCrop(bild, teile, { clean: true });
  const seite = planCrop(bild, teile, { clean: true, site: true });
  assert.ok(seite.side > video.side + 100 && seite.side >= 720, `${video.side} ${seite.side}`);
  assert.ok(drin(teile.dish, seite.box) && beruehrt(seite.box, teile.things[0].box) && !beruehrt(video.box, teile.things[0].box), `${video.box} ${seite.box}`);
});

test('Für die Bild-KI zählt das ganze Gericht, Störendes darf im Ausschnitt liegen', () => {
  const food = [420, 100, 800, 900];
  const p = planCrop(HANDY, { food, dish: food, things: [{ label: 'text', box: [560, 0, 660, 1000] }, { label: 'face', box: [0, 200, 250, 800] }] });
  assert.ok(drin(food, p.box), String(p.box));
  assert.ok(!beruehrt(p.box, [0, 200, 250, 800]), 'das Gesicht muss nicht mit hinein');
});

// Nachgestellte Antwort von Gemini; merkt sich die Anfragen
function gemini(t, antwort) {
  fakeStorage();
  AI.setKey('lokaler-testschluessel');
  const log = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    log.push({ modell: decodeURIComponent(String(url).match(/models\/([^:]+):/)?.[1] || ''), body: opts?.body && typeof opts.body === 'string' ? JSON.parse(opts.body) : opts?.body, headers: opts?.headers, url: String(url) });
    const a = antwort(log.length);
    return a instanceof Response ? a : Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(a) }] } }] });
  });
  globalThis.FileReader = class { readAsDataURL() { this.result = 'data:image/jpeg;base64,AAAA'; queueMicrotask(() => this.onload()); } };
  return log;
}
const foto = () => new Blob([new Uint8Array(4)], { type: 'image/jpeg' });
const REZEPT = { title: 'Honig-Chipotle-Quesadillas', imageQuery: ['honey chipotle quesadillas'], ingredients: ['Salz', 'Hähnchenbrust', 'Olivenöl', 'Tortillas', 'Käse', 'Ölsardinen', 'соль'].map((name) => ({ name })) };

test('Ansehen: eine Anfrage für alle Bilder, das günstige Modell zuerst, kaputte Boxen fallen weg', async (t) => {
  const log = gemini(t, () => ({ images: [
    { index: 1, stage: 'finished', sameDish: true, rests: false, dish: [100, 0, 1200, 900], food: [200, 100, 700, 800], things: [{ label: 'text', box_2d: [10, 10, 50, 500] }, { label: 'skin', box_2d: [5, 5, 5, 5] }], appeal: 9 },
    { index: 0, stage: 'finished', sameDish: true, rests: true, dish: [0, 0, 0, 0], food: [0, 0, 0, 0], things: [], appeal: 12 },
  ] }));
  const [a, b, c] = await AI.viewPhotos([foto(), foto(), foto()], REZEPT);
  assert.equal(log.length, 1);
  assert.equal(log[0].modell, 'gemini-3.5-flash-lite');
  assert.equal(log[0].body.contents[0].parts.filter((x) => x.inline_data).length, 3);
  assert.deepEqual([a.stage, a.food], ['none', null]); // ohne Box ist kein Gericht zu sehen
  assert.deepEqual([b.stage, b.held, b.dish, b.things.length, b.appeal], ['finished', true, [100, 0, 1000, 900], 1, 9]);
  assert.equal(c.stage, 'none'); // keine Antwort zu diesem Bild
});

test('Ansehen: ist das günstige Modell überlastet, springt ein anderes ein', async (t) => {
  const log = gemini(t, (n) => (n === 1 ? new Response('{"error":{"message":"high demand"}}', { status: 503 }) : { images: [{ index: 0, stage: 'none' }] }));
  await AI.viewPhotos([foto()], REZEPT);
  assert.deepEqual(log.map((x) => x.modell), ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
});

test('Ansehen: die wenigen Anfragen der großen Modelle bleiben für die Rezepte, auch wenn alles überlastet ist', async (t) => {
  const log = gemini(t, () => new Response('{"error":{"message":"high demand"}}', { status: 503 }));
  await assert.rejects(AI.viewPhotos([foto()], REZEPT), AI.AiError);
  const modelle = log.map((x) => x.modell);
  assert.ok(!modelle.includes('gemini-3.6-flash') && !modelle.includes('gemini-3.8-flash'), modelle.join(', '));
  assert.equal(modelle.length, 6); // jedes der drei Modelle zweimal
});

test('Ansehen: Die Bild-KI bekommt eine Beschreibung nach Bild, Zutaten und Schritten, auch wenn der Name nicht stimmt', async (t) => {
  const log = gemini(t, () => ({ images: [{ index: 0, stage: 'none' }], dishName: 'rice paper rolls.', looks: ' golden baked rice paper rolls: "chicken" ' }));
  const rezept = { title: 'Bei ESN und Oace den', ingredients: [{ name: 'Reispapier' }], steps: [{ text: 'Reispapier füllen und rollen.' }] };
  const [v] = await AI.viewPhotos([foto()], rezept);
  assert.deepEqual([v.dishName, v.looks], ['rice paper rolls', 'golden baked rice paper rolls chicken']);
  const text = log[0].body.contents[0].parts.at(-1).text;
  assert.match(text, /Zutaten: Reispapier\. Zubereitung: Reispapier füllen und rollen\./);
  assert.match(text, /Name des Rezepts kann unpassend sein/);
  assert.deepEqual(await AI.dishLooks(rezept), { dishName: 'rice paper rolls', looks: 'golden baked rice paper rolls chicken' }); // ohne Bild
  assert.equal(log[1].body.contents[0].parts.length, 1);
  // Internetfotos brauchen das nicht
  await AI.viewPhotos([foto()], rezept, { web: true });
  assert.ok(!log[2].body.generationConfig.responseJsonSchema.properties.looks);
});

test('Prüfen: Das Bild aus dem Original geht als Vergleich mit, geprüft wird es nicht', async (t) => {
  const log = gemini(t, () => ({ images: [{ index: 0, people: false, writing: false, icons: false, cropped: false, odd: false, match: 2, appeal: 9, dish: [1, 1, 900, 900] }] }));
  const [c, ...rest] = await AI.checkCovers([foto()], REZEPT, { like: foto(), looks: 'rice paper rolls' });
  assert.deepEqual([c.match, rest.length], [2, 0]);
  const { parts } = log[0].body.contents[0];
  assert.deepEqual(parts.filter((x) => x.text).slice(0, 2).map((x) => x.text), ['Bild 0:', 'Vergleichsbild:']);
  assert.equal(parts.filter((x) => x.inline_data).length, 2);
  assert.match(parts.at(-1).text, /1 mögliche Titelbilder[\s\S]*so sieht das fertige Gericht aus: rice paper rolls[\s\S]*Vergleichsbild ist kein Titelbild/);
  await AI.checkCovers([foto()], REZEPT);
  assert.doesNotMatch(log[1].body.contents[0].parts.at(-1).text, /Vergleichsbild/);
});

test('Prüfen: nur ein klares Nein zu Personen und Schrift zählt', async (t) => {
  const gut = { people: false, writing: false, icons: false, cropped: false, odd: false, match: 9, appeal: 8, dish: [100, 100, 900, 900] };
  gemini(t, () => ({ images: [{ index: 0, ...gut }, { index: 1, ...gut, people: true }, { index: 2, ...gut, writing: true }, { index: 3, ...gut, icons: true }, { index: 4, ...gut, people: undefined }] }));
  const r = await AI.checkCovers([foto(), foto(), foto(), foto(), foto(), foto()], REZEPT);
  assert.deepEqual(r.map((x) => x.clean), [true, false, false, false, false, false]);
  assert.deepEqual([r[0].cut, r[0].odd, r[5].cut, r[5].odd], [false, false, true, true]);
});

// Das Formular geht als fertige Bytes hinaus (Safari verschickt Dateien in Formularen manchmal leer)
const formular = ({ body, headers }) => new Response(body, { headers }).formData();
test('Bild-KI: schickt Titel, Hauptzutaten und Vorlage an den eigenen Dienst', async (t) => {
  const log = gemini(t, () => new Response(foto(), { headers: { 'content-type': 'image/jpeg' } }));
  const b = await AI.paintCover('putzen', REZEPT, foto(), { attempt: 2 });
  assert.ok(b.type.startsWith('image/'));
  assert.equal(log[0].url, `${AI.TIKTOK_WORKER}/bild`);
  assert.ok(log[0].body instanceof Uint8Array);
  const f = await formular(log[0]);
  assert.deepEqual([f.get('aufgabe'), f.get('gericht'), f.get('versuch')], ['putzen', 'Honig-Chipotle-Quesadillas (honey chipotle quesadillas)', '2']);
  assert.equal(f.get('zutaten'), 'Hähnchenbrust, Tortillas, Käse, Ölsardinen');
  assert.deepEqual([f.get('bild').size, f.get('bild').type], [4, 'image/jpeg']);
});

test('Bild-KI: bekommt eine Beschreibung des Gerichts, wenn es eine gibt, sonst nichts dazu', async (t) => {
  const log = gemini(t, () => new Response(foto(), { headers: { 'content-type': 'image/jpeg' } }));
  const looks = 'golden baked rice paper rolls filled with chicken and cheese, topped with chives';
  await AI.paintCover('neu', { ...REZEPT, title: 'Bei ESN und Oace den' }, null, { looks });
  await AI.paintCover('neu', REZEPT, null, { looks: `${looks}, served with a very long list of other things` });
  await AI.paintCover('putzen', { ...REZEPT, title: 'Bei ESN und Oace den', imageQuery: [] }, foto(), { looks, dishName: 'rice paper rolls' });
  await AI.paintCover('putzen', REZEPT, foto(), { looks, dishName: 'rice paper rolls' });
  const [f, lang, ohneName, mitName] = await Promise.all(log.map(formular));
  // Mit Foto zählt das Foto: nur der Name, und zwar der des Rezepts, wenn er von der KI stammt
  assert.deepEqual([ohneName.get('gericht'), mitName.get('gericht')], ['rice paper rolls', 'Honig-Chipotle-Quesadillas (honey chipotle quesadillas)']);
  assert.deepEqual([f.get('gericht'), f.get('zutaten'), f.has('bild')], [looks, '', false]);
  assert.equal(lang.get('gericht'), `${looks}, served with a very long list of other`); // endet nie mitten im Wort
});

test('Bild-KI: Besteck, das im Essen steckt, soll weg, auch bei langen Titeln', async (t) => {
  const log = gemini(t, () => new Response(foto(), { headers: { 'content-type': 'image/jpeg' } }));
  await AI.paintCover('putzen', { ...REZEPT, title: 'Omas allerbester '.repeat(8) }, foto(), { cutlery: true });
  const dish = (await formular(log[0])).get('gericht');
  assert.ok(dish.startsWith('Omas allerbester') && dish.endsWith(', no fork, no knife, no spoon') && dish.length <= 120, dish);
});

test('Bild-KI: aufgebrauchtes Kontingent ist erkennbar', async (t) => {
  gemini(t, () => Response.json({ ok: false, used: true }, { status: 429 }));
  await assert.rejects(AI.paintCover('neu', REZEPT), (ex) => ex instanceof AI.AiError && ex.used === true);
});

test('TikTok-Bilder des Videos kommen in der App an', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ ok: true, desc: 'x', covers: ['https://a.tiktokcdn.com/1.jpg', 'ftp://nein'], frames: [['https://a.tiktokcdn.com/gross.jpg', 5], [], ['https://a.tiktokcdn.com/anfang.jpg']] }));
  const m = await AI.fetchTikTokMeta('https://www.tiktok.com/@koch/video/123');
  assert.deepEqual(m.frames, [['https://a.tiktokcdn.com/gross.jpg'], ['https://a.tiktokcdn.com/anfang.jpg']]);
  assert.deepEqual(m.covers, ['https://a.tiktokcdn.com/1.jpg']);
});

test('Rezeptseite: dasselbe Foto in mehreren Größen zählt einmal, die größte zuerst', async (t) => {
  const geladen = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    geladen.push(String(url));
    return String(url).includes('kaputt') ? new Response('', { status: 404 }) : new Response(new Blob([new Uint8Array(900)], { type: 'image/jpeg' }), { headers: { 'content-type': 'image/jpeg' } });
  });
  const fotos = await sitePhotos(['https://r.example/a-300x200.jpg', 'https://r.example/a-1200x800.jpg', 'https://r.example/b.jpg?w=5', 'data:nein'], 'https://www.r.example/suppe');
  assert.equal(fotos.length, 2);
  assert.deepEqual(geladen.slice(0, 2), ['https://r.example/a.jpg', 'https://r.example/b.jpg?w=5']);
  assert.deepEqual(fotos[0].credit, { source: 'r.example', url: 'https://www.r.example/suppe' });
});

test('Chefkoch nennt nur ein kleines Querformat: Culina holt die größeren Fassungen, sonst das genannte', async (t) => {
  const geladen = [];
  let gross = true;
  t.mock.method(globalThis, 'fetch', async (url) => {
    const u = decodeURIComponent(String(url)).replace(/.*url=/, '');
    geladen.push(u.match(/crop-\w+/)[0]);
    return !gross && !u.includes('960x540') ? new Response('', { status: 400 }) : new Response(new Blob([new Uint8Array(900)], { type: 'image/jpeg' }), { headers: { 'content-type': 'image/jpeg' } });
  });
  const seite = 'https://www.chefkoch.de/rezepte/1/Lasagne.html';
  const bild = 'https://img.chefkoch-cdn.de/rezepte/1/bilder/2/crop-960x540/lasagne.jpg';
  assert.equal((await sitePhotos([bild], seite)).length, 1);
  assert.equal(geladen[0], 'crop-960x720');
  gross = false; geladen.length = 0;
  assert.equal((await sitePhotos([bild], seite)).length, 1);
  assert.equal(geladen.at(-1), 'crop-960x540');
});

test('Schlechtes Netz: ein fehlendes Bild stört nicht, kommt gar keins an, ist das ein Fehler statt „hat keine Bilder“', async (t) => {
  t.mock.method(globalThis, 'setTimeout', (fn) => { queueMicrotask(fn); return 0; }); // Wartezeit vor dem zweiten Versuch
  const bild = () => new Response(new Blob([new Uint8Array(900)], { type: 'image/jpeg' }), { headers: { 'content-type': 'image/jpeg' } });
  let netz = () => bild();
  const geladen = [];
  t.mock.method(globalThis, 'fetch', async (url) => { geladen.push(decodeURIComponent(String(url)).match(/(\w+)\.jpg/)[1]); return netz(geladen.length, geladen.at(-1)); });
  const video = { frames: [['https://a.tiktokcdn.com/gross.jpg', 'https://a.tiktokcdn.com/klein.jpg'], ['https://a.tiktokcdn.com/anfang.jpg']] };
  assert.equal((await tikTokPhotos(video)).length, 2);
  assert.deepEqual(geladen, ['gross', 'anfang']);

  // Kurzer Aussetzer: beim zweiten Versuch ist alles da
  geladen.length = 0; netz = (n) => { if (n <= 3) throw new TypeError('Failed to fetch'); return bild(); };
  assert.equal((await tikTokPhotos(video)).length, 2);

  netz = (n, name) => { if (name !== 'anfang') throw new TypeError('Failed to fetch'); return bild(); };
  assert.equal((await tikTokPhotos(video)).length, 1);
  netz = () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(tikTokPhotos(video), /nicht erreichbar|Failed to fetch/);
  await assert.rejects(sitePhotos(['https://r.example/a.jpg'], 'https://r.example/suppe'), /Failed to fetch/);
  await assert.rejects(tikTokPhotos(null), /nicht erreichbar/);

  // Die Seite gibt ihr Bild nicht heraus oder hat keins: kein Fehler, dann entsteht eins nach dem Rezept
  netz = () => new Response('', { status: 403 });
  assert.deepEqual(await sitePhotos(['https://r.example/a.jpg'], 'https://r.example/suppe'), []);
  assert.deepEqual(await sitePhotos(undefined, 'https://r.example/suppe'), []);
});
