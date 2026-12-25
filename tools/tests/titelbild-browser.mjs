// Titelbild im Browser: vom TikTok-Link bis zum fertigen Bild, Auswahl, Screenshot, KI-Ausfall und Nachholen.
// Gemini, die Bild-KI und TikTok sind nachgestellt. BILDER=<Ordner> speichert Bildschirmfotos.
// Ohne Angabe läuft alles; „import“ oder „auswahl“ dahinter prüft nur diesen Teil.
import { starte } from './browser.mjs';

const teil = process.argv[2] || '';
const { handy, ok, fehler, ende } = await starte();
const foto = (p, n) => (process.env.BILDER ? p.screenshot({ path: `${process.env.BILDER}/${n}.png` }) : null);
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

try {
  const p = await handy();
  p.setDefaultTimeout(20000);
  // Testbilder: farbiger Teller, je Bild eine andere Farbe
  const malen = (w, h, farbe) => p.evaluate(([b, k, f]) => {
    const c = document.createElement('canvas'); c.width = b; c.height = k; const x = c.getContext('2d');
    x.fillStyle = '#caa'; x.fillRect(0, 0, b, k); x.fillStyle = '#fff'; x.beginPath(); x.arc(b / 2, k * 0.55, b * 0.4, 0, 7); x.fill(); x.fillStyle = f; x.beginPath(); x.arc(b / 2, k * 0.55, b * 0.3, 0, 7); x.fill();
    if (f === 'leer') x.fillRect(0, 0, b, k);
    return c.toDataURL('image/jpeg', 0.9).split(',')[1];
  }, [w, h, farbe]).then((s) => Buffer.from(s, 'base64'));
  const bilder = { person: await malen(1080, 1920, '#c40'), anfang: await malen(540, 960, '#0a4'), gemalt: await malen(1024, 1024, '#06c'), gemalt2: await malen(1024, 1024, '#608'), klein: await malen(600, 450, '#c40'), gross: await malen(1600, 1200, '#c40'), leer: await malen(2000, 1500, 'leer') };

  // Was die nachgestellten Dienste antworten; jeder Abschnitt stellt das um
  const teller = { stage: 'finished', sameDish: true, rests: true, dish: [330, 100, 770, 900], food: [380, 200, 720, 800], things: [], appeal: 9 };
  const mitHand = { ...teller, things: [{ label: 'text', box_2d: [500, 200, 560, 800] }, { label: 'face', box_2d: [0, 200, 300, 800] }] };
  const gut = { people: false, writing: false, icons: false, cropped: false, odd: false, match: 9, appeal: 9, dish: [150, 150, 850, 850] };
  const worte = { dishName: 'cheese quesadillas', looks: 'golden crispy folded tortillas filled with melted cheese, cut into triangles' };
  let sehen = [teller]; let pruefen = () => gut; let kiAus = false; let malenAus = 0; let bilderWeg = false; let gemaltes = 'gemalt';
  let rufe = []; let gemalt = []; let vergleich = []; let vorlageWeg = false;
  // vorlage zählt nur, wenn wirklich ein JPEG im Formular steckt
  const bildFelder = (req) => { const s = req.postDataBuffer().toString('latin1'); return { aufgabe: s.match(/name="aufgabe"\r\n\r\n(\w+)/)?.[1], versuch: s.match(/name="versuch"\r\n\r\n(\d+)/)?.[1], gericht: s.match(/name="gericht"\r\n\r\n([^\r]*)/)?.[1], vorlage: /name="bild"; filename="[^"]+"\r\nContent-Type: image\/jpeg\r\n\r\n\xff\xd8\xff/.test(s), besteck: /no fork/.test(s) }; };
  const ctx = p.context();
  await ctx.route(/generativelanguage\.googleapis\.com/, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const parts = req.postDataJSON()?.contents?.[0]?.parts || [];
    const text = parts.map((x) => x.text || '').join('\n');
    const like = parts.some((x) => x.text === 'Vergleichsbild:'); // das Gericht aus dem Original, wird nicht mitgeprüft
    const n = parts.filter((x) => x.inline_data).length - (like ? 1 : 0);
    let data;
    if (text.includes('Beschreibe JEDES Bild')) { rufe.push('ansehen'); if (kiAus) return route.fulfill({ status: 429, headers: cors, json: { error: { message: 'quota' } } }); const was = typeof sehen === 'function' ? sehen(rufe.filter((x) => x === 'ansehen').length) : sehen; data = { images: Array.from({ length: n }, (_, i) => ({ index: i, ...(was[i] || was[0]) })), ...worte }; }
    else if (text.includes('images: leere Liste')) { rufe.push('beschreiben'); data = { images: [], ...worte }; }
    else if (text.includes('mögliche Titelbilder')) { rufe.push('prüfen'); vergleich.push(like); data = { images: Array.from({ length: n }, (_, i) => ({ index: i, ...pruefen(i, n, rufe.filter((x) => x === 'prüfen').length) })) }; }
    else {
      const zeile = (wort) => Number(text.match(new RegExp(`^(\\d+)\\| .*${wort}`, 'm'))?.[1] || 0);
      data = { isRecipe: true, title: 'Quesadillas', language: 'de', servings: 2, complete: true, recipes: 1, ingredients: [{ line: zeile('200 g Käse'), amount: 200, unit: 'g', name: 'Käse' }, { line: zeile('4 Tortillas'), amount: 4, unit: '', name: 'Tortillas' }], steps: [{ text: 'Tortillas braten.', minutes: 0, lines: [zeile('Tortillas braten')] }], imageQuery: ['quesadillas'], nutrition: null };
    }
    return route.fulfill({ status: 200, headers: cors, json: { candidates: [{ content: { parts: [{ text: JSON.stringify(data) }] } }] } });
  });
  await ctx.route(/culina-tiktok\.alexschollenberger\.workers\.dev/, async (route) => {
    const req = route.request(); const u = new URL(req.url());
    if (u.pathname === '/bild') { const f = bildFelder(req); rufe.push(`${f.aufgabe}${f.versuch}${f.vorlage ? '+Bild' : ''}${f.besteck ? '-Besteck' : ''}`); gemalt.push(f); if (vorlageWeg && f.aufgabe !== 'neu') return route.fulfill({ status: 400, headers: cors, json: { ok: false } }); if (malenAus) return route.fulfill({ status: malenAus, headers: cors, json: { ok: false, used: malenAus === 429 } }); return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'image/jpeg' }, body: bilder[gemaltes] }); }
    if (u.pathname === '/page') return route.fulfill({ headers: cors, json: { ok: true, url: 'https://www.kochseite.example/suppe', title: 'Suppe', images: [], recipe: { name: 'Suppe', ingredients: ['200 g Käse', '4 Tortillas'], steps: ['Tortillas braten.'], images: ['klein', 'gross', 'leer'].map((x) => `https://kochseite.example/foto.jpg?fassung=${x}`) } } });
    if (u.pathname === '/img' && bilderWeg) return route.abort('internetdisconnected');
    if (u.pathname === '/img') { const n = u.searchParams.get('url').match(/(\w+)\.jpg/)?.[1]; return bilder[n] ? route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'image/jpeg' }, body: bilder[n] }) : route.fulfill({ status: 502, headers: cors }); }
    return route.fulfill({ headers: cors, json: { ok: true, desc: 'Zutaten: 200 g Käse, 4 Tortillas. Zubereitung: Tortillas braten.', videoId: '1', canonicalUrl: 'https://www.tiktok.com/@koch/video/1234567890123456789', frames: [['https://p16.tiktokcdn.com/fehlt.jpg', 'https://p16.tiktokcdn.com/person.jpg'], ['https://p16.tiktokcdn.com/anfang.jpg']] } });
  });
  await ctx.route((u) => u.hostname === 'kochseite.example', (route) => route.fulfill({ headers: { ...cors, 'content-type': 'image/jpeg' }, body: bilder[new URL(route.request().url()).searchParams.get('fassung')] }));
  await p.evaluate(async () => { const AI = await import('/js/ai.js'); AI.setKey('AIzaTESTTESTTESTTESTTESTTESTTESTTEST123'); });
  const rezept = () => p.evaluate(async () => { const DB = await import('/js/db.js'); const r = (await DB.allRecipes()).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]; const b = r.imageId && await DB.getPhoto(r.imageId); const px = b && await createImageBitmap(b); return { id: r.id, imageId: r.imageId, ai: r.imageAi, why: r.imageWhy, todo: r.coverTodo, credit: r.imageCredit, aspect: r.imageAspect, w: px?.width, h: px?.height }; });
  const importiere = async (link = 'https://vm.tiktok.com/Demo/') => {
    rufe = []; gemalt = []; vergleich = [];
    await p.evaluate(() => { location.hash = '#/'; });
    await p.waitForTimeout(300);
    // Beim ersten Rezept steht der Knopf auf der leeren Startseite, danach hinter dem Plus
    if (await p.locator('[data-act="add-link"]').count()) await p.click('[data-act="add-link"]');
    else { await p.click('[data-act="add"]'); await p.click('[data-pick="link"]'); }
    await p.fill('[name="u"]', link);
    await p.click('.sheet-actions [type="submit"]');
    await p.waitForSelector('.r-title');
  };
  const bildDa = () => p.waitForSelector('[data-hero-img]', { timeout: 30000 });
  const farbeMitte = () => p.evaluate(async () => { const im = document.querySelector('[data-hero-img]'); await im.decode(); const c = document.createElement('canvas'); c.width = 1; c.height = 1; const x = c.getContext('2d'); x.drawImage(im, im.naturalWidth / 2, im.naturalHeight / 2, 1, 1, 0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3); });

  let r;
  const auswahlOffen = async () => { await p.waitForFunction(() => document.querySelector('.sheet-title')?.textContent === 'Titelbild wählen', null, { timeout: 60000 }); await p.waitForTimeout(400); return p.textContent('.sheet-sub'); };
  if (teil !== 'auswahl') {
    // Senderleiste mit farbigem Strich am unteren Rand ist ein Balken, ein heller Tisch bis zum Rand nicht
    const balken = await p.evaluate(async () => {
      const Img = await import('/js/images.js');
      const bild = async (leiste) => {
        const c = document.createElement('canvas'); c.width = 1280; c.height = 720; const x = c.getContext('2d');
        x.fillStyle = '#f4f2ee'; x.fillRect(0, 0, 1280, 720);
        for (let i = 0; i < 400; i += 1) { x.fillStyle = `hsl(${20 + (i % 30)} 60% ${35 + (i % 40)}%)`; x.beginPath(); x.arc(640 + Math.cos(i) * (i * 0.6), 360 + Math.sin(i) * (i * 0.6), 30, 0, 7); x.fill(); }
        if (leiste) { x.fillStyle = '#c00'; x.fillRect(0, 640, 1280, 12); x.fillStyle = '#fff'; x.fillRect(0, 652, 1280, 68); x.fillStyle = '#222'; x.font = '26px Arial'; x.fillText('sender.de', 1100, 695); }
        return Img.bars(await new Promise((fertig) => { c.toBlob(fertig, 'image/jpeg', 0.9); }));
      };
      return [await bild(true), await bild(false)];
    });
    ok('Balken am Bildrand', balken[0].length === 1 && Math.abs(balken[0][0][0] - 888) < 8 && balken[0][0][2] === 1000 && !balken[1].length, JSON.stringify(balken));

    // Hauchdünne weiße Linien ganz außen kommen weg, ein heller Tisch bis zum Rand bleibt
    const linien = await p.evaluate(async () => {
      const Img = await import('/js/images.js');
      const bild = async (weiss) => {
        const c = document.createElement('canvas'); c.width = 1000; c.height = 1400; const x = c.getContext('2d');
        x.fillStyle = '#efe9e0'; x.fillRect(0, 0, 1000, 1400);
        for (let i = 0; i < 700; i += 1) { x.fillStyle = `hsl(${20 + (i % 30)} 60% ${30 + (i % 45)}%)`; x.beginPath(); x.arc((i * 137) % 1000, (i * 311) % 1100, 34, 0, 7); x.fill(); }
        if (weiss) { x.fillStyle = '#fff'; x.fillRect(0, 0, 3, 1400); x.fillStyle = 'rgba(255,255,255,.7)'; x.fillRect(999, 0, 1, 1400); }
        return (await Img.info(await new Promise((fertig) => { c.toBlob(fertig, 'image/jpeg', 0.92); }))).rim.map((v, i) => Math.round(i % 2 ? v : v * 1.4));
      };
      return [await bild(true), await bild(false)];
    });
    ok('dünne weiße Linien am Bildrand', linien[0][0] === 0 && [3, 4, 5].includes(linien[0][1]) && linien[0][2] === 1400 && [998, 997].includes(linien[0][3]) && linien[1].join() === '0,0,1400,1000', JSON.stringify(linien));

    // 1. Gutes Foto: bleibt echt, keine Bild-KI
    await importiere();
    ok('Hinweis, solange das Bild entsteht', (await p.textContent('.recipe')).includes('Titelbild entsteht') || await p.locator('[data-hero-img]').count() === 1);
    await bildDa();
    r = await rezept();
    ok('gutes Foto bleibt das echte Foto', !r.ai && !rufe.some((x) => /putzen|neu|anrichten/.test(x)), rufe.join(','));
    ok('nur zwei KI-Anfragen für das Bild', rufe.filter((x) => /sehen|prüfen|beschreiben/.test(x)).length === 2, rufe.join(','));
    ok('Endkontrolle vergleicht mit dem Gericht im Video', vergleich.join() === 'true', vergleich.join());
    ok('Ausschnitt in guter Größe', Math.min(r.w, r.h) >= 640 && r.aspect >= 0.79 && r.aspect <= 1.56, `${r.w}x${r.h}`);
    ok('keine offene Aufgabe mehr', !r.todo);

    // Fallendes Basilikum und ein Tellerrand am Bildrand sind auf einem guten echten Foto kein Fehler
    pruefen = () => ({ ...gut, odd: true, cropped: true });
    await importiere(); await bildDa();
    r = await rezept();
    ok('gutes echtes Foto bleibt trotz strenger KI', !r.ai && !rufe.some((x) => /putzen|neu|anrichten/.test(x)), rufe.join(','));
    pruefen = () => gut;

    // 2. Schrift und Person im Bild: Die Bild-KI bereinigt, das Ergebnis wird geprüft und gekennzeichnet
    sehen = [mitHand];
    await importiere(); await bildDa();
    r = await rezept();
    ok('Störendes entfernt die Bild-KI', r.ai === 'clean' && rufe.includes('putzen1+Bild'), `${r.ai} ${rufe.join(',')}`);
    ok('gezeigt wird die bereinigte Fassung', (await farbeMitte())[2] > 150, String(await farbeMitte()));
    ok('Kennzeichnung bei der Quelle', (await p.textContent('.recipe')).includes('mit KI bearbeitet'));
    await foto(p, 'rezept-bereinigt');
    sehen = [{ ...mitHand, things: [...mitHand.things, { label: 'cutlery', box_2d: [420, 600, 560, 1000] }] }];
    await importiere(); await bildDa();
    ok('steckt Besteck im Essen, soll die Bild-KI es weglassen', rufe.includes('putzen1+Bild-Besteck'), rufe.join(','));

    // 3. Erste Fassung fällt durch: zweiter Versuch, das durchgefallene Bild kommt nie in die App
    // Der zweite Versuch nimmt wieder das fertige Gericht und nicht das rohe Fleisch vom Videoanfang
    pruefen = (i, n, mal) => (mal === 1 ? { ...gut, people: true } : gut); sehen = [mitHand, { ...teller, stage: 'cooking' }];
    await importiere(); await bildDa();
    ok('zweiter Versuch nach strenger Prüfung', rufe.includes('putzen1+Bild') && rufe.includes('putzen2+Bild') && !rufe.some((x) => x.startsWith('anrichten')), rufe.join(','));

    // 4. Kein fertiges Gericht im Video: KI-Bild nach dem Rezept
    pruefen = () => gut; sehen = [{ ...teller, stage: 'raw' }]; gemaltes = 'gemalt2';
    await importiere(); await bildDa();
    r = await rezept();
    ok('KI-Bild nach dem Rezept', r.ai === 'new' && rufe.includes('neu1') && !rufe.some((x) => x.startsWith('putzen')), `${r.ai} ${rufe.join(',')}`);
    ok('KI-Bild ist gekennzeichnet', (await p.textContent('.hero')).includes('KI-Bild') && (await p.textContent('.recipe')).includes('KI-Bild nach dem Rezept'));
    ok('KI-Bild entsteht nach der Beschreibung des fertigen Gerichts, der Grund steht dabei', rufe.includes('beschreiben') && gemalt[0].gericht === worte.looks && vergleich.join() === 'false' && r.why === 'unseen' && (await p.textContent('.recipe')).includes('nicht gut zu sehen'), `${JSON.stringify(gemalt[0])} ${r.why} ${vergleich.join()}`);

    // Das Bild aus dem Video kommt nicht bei der Bild-KI an (so am iPhone): Dann muss das KI-Bild dem Gericht im Video
    // wirklich gleichen. Ein anderes Gericht kommt nicht ins Rezept, die Aufgabe bleibt gemerkt
    sehen = [mitHand]; vorlageWeg = true;
    await importiere(); await bildDa();
    r = await rezept();
    ok('Vorlage kommt nicht an: KI-Bild, das dem Video gleicht', r.ai === 'new' && r.why === 'trouble' && gemalt.find((x) => x.aufgabe === 'neu')?.gericht === worte.looks && vergleich.every(Boolean) && (await p.textContent('.recipe')).includes('ließ sich nicht bearbeiten'), `${JSON.stringify(r)} ${rufe.join(',')}`);
    pruefen = () => ({ ...gut, match: 7 });
    await importiere();
    await p.waitForFunction(() => document.querySelector('.recipe')?.textContent.includes('später von allein'), null, { timeout: 30000 });
    r = await rezept();
    ok('KI-Bild zeigt ein anderes Gericht als das Video: kommt nicht ins Rezept', !r.imageId && r.todo?.n === 1 && rufe.includes('neu1'), `${JSON.stringify(r)} ${rufe.join(',')}`);
    vorlageWeg = false; pruefen = () => gut;

    // Ein früher erfundenes Bild an einem noch neuen Rezept: Culina sieht nach dem Öffnen einmal nach
    const erfunden = (id) => p.evaluate(async (x) => { const DB = await import('/js/db.js'); const y = (await DB.allRecipes()).find((z) => z.id === x); const c = document.createElement('canvas'); c.width = 900; c.height = 900; const k = c.getContext('2d'); k.fillStyle = '#a80'; k.fillRect(0, 0, 900, 900); await DB.putPhoto(`${x}-img`, await new Promise((f) => { c.toBlob(f, 'image/jpeg', 0.9); })); Object.assign(y, { imageId: `${x}-img`, imageAi: 'new' }); delete y.imageWhy; delete y.coverTodo; await DB.putRecipe(y); }, id);
    const nachgesehen = async () => { rufe = []; gemalt = []; await p.reload(); for (let i = 0; i < 60; i += 1) { r = await rezept(); if (r.ai !== 'new' || r.why) break; await p.waitForTimeout(500); } await p.waitForTimeout(300); };
    await erfunden(r.id); await nachgesehen(); await bildDa();
    ok('früher erfundenes Bild: das Bild aus dem Video ersetzt es von allein', r.ai === 'clean' && !r.why && (await farbeMitte())[2] > 100, `${JSON.stringify(r)} ${rufe.join(',')} ${await farbeMitte()}`);
    sehen = [{ ...teller, stage: 'raw' }];
    await erfunden(r.id); await nachgesehen();
    ok('zeigt das Video das Gericht nicht, bleibt das Bild und es wird nichts gemalt', r.ai === 'new' && r.why === 'unseen' && rufe.join() === 'ansehen' && (await farbeMitte())[2] < 60, `${JSON.stringify(r)} ${rufe.join(',')}`);
    rufe = []; await p.reload(); await p.waitForTimeout(6000);
    ok('nachgesehen wird nur einmal', !rufe.length, rufe.join(','));
    // Vom Gericht ist nur ein Streifen am Rand zu sehen: keine Vorlage, gleich nach dem Rezept malen
    sehen = [{ ...teller, dish: [0, 0, 1000, 210], food: [38, 0, 902, 155] }];
    await importiere(); await bildDa();
    ok('nur ein Streifen vom Gericht zu sehen: KI-Bild', (await rezept()).ai === 'new' && rufe.includes('neu1') && !rufe.some((x) => x.startsWith('putzen')), rufe.join(','));
    // Das Video zeigt nur den rohen Auflauf: auch daraus wird ein KI-Bild, kein „Bild aus dem Original“
    sehen = [{ ...teller, stage: 'cooking' }]; pruefen = (i, n) => (n === 2 && i === 1 ? { ...gut, people: true } : gut);
    await importiere(); await bildDa();
    r = await rezept();
    ok('aus unfertigem Essen gemalt heißt auch KI-Bild', r.ai === 'new' && rufe.includes('anrichten1+Bild'), `${r.ai} ${rufe.join(',')}`);

    // Die Bild-KI trifft das Gericht nie: drei Runden, danach nur ein sehr gutes und sehr ähnliches Internetfoto
    let netz = 7;
    await ctx.route(/wikimedia\.org|openverse\.org/, (route) => {
      const { hostname } = new URL(route.request().url());
      if (hostname.startsWith('upload')) return route.fulfill({ headers: { ...cors, 'content-type': 'image/jpeg' }, body: bilder.person });
      return route.fulfill({ headers: cors, json: hostname.startsWith('commons') ? { query: { pages: { 1: { index: 1, imageinfo: [{ thumburl: 'https://upload.wikimedia.org/foto.jpg', mime: 'image/jpeg', width: 1600, height: 1200, descriptionurl: 'https://commons.wikimedia.org/wiki/File:Foto.jpg', extmetadata: {} }] } } } } : { results: [] } });
    });
    sehen = (mal) => (mal === 1 ? [mitHand] : [teller]); pruefen = (i, n, mal) => (mal < 4 ? { ...gut, match: 3 } : { ...gut, match: netz, appeal: netz });
    await importiere();
    await p.waitForFunction(() => document.querySelector('.recipe')?.textContent.includes('noch kein Titelbild'), null, { timeout: 30000 });
    r = await rezept();
    ok('nur mäßiges Internetfoto: lieber kein Bild', !r.imageId && !r.todo && ['putzen1+Bild', 'putzen2+Bild', 'neu1', 'neu3'].every((x) => rufe.includes(x)), `${JSON.stringify(r)} ${rufe.join(',')}`);
    netz = 9;
    await importiere(); await bildDa();
    r = await rezept();
    ok('sehr gutes Internetfoto kommt mit Quelle', !r.ai && r.credit?.source === 'Wikimedia Commons', JSON.stringify(r));

    // Rezeptseite: Das Foto der Seite wird das Titelbild, in seiner größten Fassung und ohne Bild-KI
    const seite = 'https://www.kochseite.example/suppe';
    sehen = [teller]; pruefen = () => ({ ...gut, cropped: true });
    await importiere(seite); await bildDa();
    r = await rezept();
    ok('Rezeptseite: Foto der Seite in der größten Fassung', !r.ai && r.credit?.source === 'kochseite.example' && Math.min(r.w, r.h) >= 900 && !rufe.some((x) => /putzen|neu|anrichten/.test(x)), `${JSON.stringify(r)} ${rufe.join(',')}`);
    // Die KI hält beim Ansehen Stoff für Haut: Die Endkontrolle sieht die Stelle vergrößert und entscheidet
    let stellen = 0;
    sehen = [{ ...teller, things: [{ label: 'skin', box_2d: [520, 420, 640, 560] }] }]; pruefen = (i, n) => { stellen = n - 1; return gut; };
    await importiere(seite); await bildDa();
    r = await rezept();
    ok('Rezeptseite: falscher Verdacht kostet das Foto nicht', !r.ai && stellen === 1 && !rufe.some((x) => /putzen|neu|anrichten/.test(x)), `${JSON.stringify(r)} ${rufe.join(',')}`);
    pruefen = (i) => (i === 1 ? { ...gut, people: true } : gut);
    await importiere(seite); await bildDa();
    ok('Rezeptseite: ist wirklich eine Hand im Bild, entfernt sie die Bild-KI', (await rezept()).ai === 'clean' && rufe.includes('putzen1+Bild'), rufe.join(','));

    // 5. KI nicht erreichbar: Hinweis, Aufgabe bleibt gemerkt und wird beim nächsten Öffnen nachgeholt
    kiAus = true; sehen = [teller]; pruefen = () => gut;
    await importiere();
    await p.waitForFunction(() => document.querySelector('.recipe')?.textContent.includes('später von allein'), null, { timeout: 30000 });
    r = await rezept();
    ok('ohne KI: ehrlicher Hinweis und gemerkte Aufgabe', !r.imageId && r.todo?.n === 1, JSON.stringify(r));
    await foto(p, 'rezept-spaeter');
    kiAus = false;
    await p.evaluate(async (id) => { const DB = await import('/js/db.js'); const x = (await DB.allRecipes()).find((y) => y.id === id); x.coverTodo.next = 0; await DB.putRecipe(x); }, r.id);
    await p.reload(); await bildDa();
    r = await rezept();
    ok('nach dem Neustart holt Culina das Bild nach', !!r.imageId && !r.todo, JSON.stringify(r));

    // Schlechtes Netz, die Bilder des Videos kommen nicht an: nichts erfinden, sondern gleich noch einmal versuchen
    bilderWeg = true;
    await importiere();
    await p.waitForFunction(() => document.querySelector('.recipe')?.textContent.includes('später von allein'), null, { timeout: 30000 });
    r = await rezept();
    ok('Bilder des Videos nicht ladbar: kein erfundenes Bild, Aufgabe bleibt', !r.imageId && r.todo?.n === 1 && !rufe.some((x) => /putzen|neu|anrichten/.test(x)), `${JSON.stringify(r)} ${rufe.join(',')}`);
    bilderWeg = false;
    await p.evaluate(async (id) => { const DB = await import('/js/db.js'); const x = (await DB.allRecipes()).find((y) => y.id === id); x.coverTodo.next = 0; await DB.putRecipe(x); }, r.id);
    await p.reload(); await bildDa();
    r = await rezept();
    ok('wieder Netz: Titelbild kommt aus dem Video', !!r.imageId && !r.ai && !r.todo, JSON.stringify(r));

    // Bild-KI kurz gestört: nicht zum Internetfoto greifen, sondern später noch einmal
    sehen = [mitHand]; malenAus = 502;
    await importiere();
    await p.waitForFunction(() => document.querySelector('.recipe')?.textContent.includes('später von allein'), null, { timeout: 30000 });
    r = await rezept();
    ok('Bild-KI gestört: Aufgabe bleibt gemerkt', !r.imageId && r.todo?.n === 1, JSON.stringify(r));
    await p.click('[data-act="other-cover"]');
    const meldung = await auswahlOffen();
    ok('Bild-KI gestört: Auswahl sagt es', meldung.includes('nicht erreichbar'), meldung);
    malenAus = 0;
    await p.evaluate(async (id) => { const DB = await import('/js/db.js'); const x = (await DB.allRecipes()).find((y) => y.id === id); x.coverTodo.next = 0; await DB.putRecipe(x); }, r.id);
    await p.reload(); await bildDa();
    ok('danach entsteht das Bild von allein', (await rezept()).ai === 'clean');

    // Kostenlose KI-Bilder des Tages aufgebraucht: ehrlicher Hinweis, stündlich nachsehen, danach von allein weiter
    malenAus = 429;
    await importiere();
    await p.waitForFunction(() => document.querySelector('.recipe')?.textContent.includes('für heute sind aufgebraucht'), null, { timeout: 30000 });
    r = await rezept();
    ok('Kontingent leer: in einer Stunde wieder nachsehen, das zählt nicht als Versuch', r.todo?.used && r.todo.n === 0 && Math.abs(r.todo.next - Date.now() - 3600000) < 60000, JSON.stringify(r));
    rufe = [];
    await p.click('[data-act="other-cover"]');
    await auswahlOffen();
    ok('Kontingent leer: Auswahl sagt es und fragt die Bild-KI nicht noch einmal', (await p.textContent('.sheet .hint')).includes('am nächsten Tag') && !rufe.some((x) => /putzen|neu/.test(x)), rufe.join(','));
    // Auch nach vielen vergeblichen Stunden bleibt die Aufgabe stehen, statt zum Internetfoto zu greifen
    await p.evaluate(async (id) => { const DB = await import('/js/db.js'); const x = (await DB.allRecipes()).find((y) => y.id === id); x.coverTodo = { n: 4, next: 0, used: true }; await DB.putRecipe(x); }, r.id);
    rufe = [];
    await p.reload();
    for (let i = 0; i < 60; i += 1) { r = await rezept(); if (r.todo?.next > Date.now() + 120000) break; await p.waitForTimeout(500); }
    ok('Kontingent lange leer: Aufgabe bleibt stehen', !r.imageId && r.todo?.used && r.todo.n === 4 && rufe.includes('putzen1+Bild'), `${JSON.stringify(r)} ${rufe.join(',')}`);
    malenAus = 0;
    await p.evaluate(async (id) => { const DB = await import('/js/db.js'); const x = (await DB.allRecipes()).find((y) => y.id === id); x.coverTodo.next = 0; await DB.putRecipe(x); }, r.id);
    await p.reload(); await bildDa();
    ok('wieder KI-Bilder da: das Titelbild kommt von allein', (await rezept()).ai === 'clean');
    await ctx.unroute(/wikimedia\.org|openverse\.org/);
  }

  if (teil !== 'import') {
    sehen = [teller]; pruefen = () => gut;
    await importiere(); await bildDa();
    // 6. Auswahl „Anderes Titelbild“: nur geprüfte Bilder, jedes beschriftet
    sehen = [teller, mitHand]; gemaltes = 'gemalt'; rufe = [];
    pruefen = (i) => (i === 1 ? { ...gut, writing: true } : gut);
    await p.click('[data-act="other-cover"]');
    ok('Knopf zeigt, dass Vorschläge entstehen', await p.locator('.recipe button[disabled] .spinner').count() > 0);
    await auswahlOffen();
    const schilder = await p.locator('.frame-tag').allTextContents();
    const gemacht = 1 + rufe.filter((x) => /putzen|neu/.test(x)).length;
    ok('Auswahl zeigt Foto, bereinigte Fassung und KI-Bild', schilder.includes('aus dem Video') && schilder.includes('mit KI bearbeitet') && schilder.includes('KI-Bild'), schilder.join(' | '));
    ok('durchgefallene Bilder fehlen in der Auswahl', schilder.length === gemacht - 1, `${schilder.length} von ${gemacht}`);
    ok('Auswahl ohne Überbreite', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await foto(p, 'auswahl');
    await p.locator('.frame-opt', { hasText: 'KI-Bild' }).first().click();
    await p.waitForTimeout(500);
    ok('gewähltes Bild ist gespeichert', (await rezept()).ai === 'new' && (await farbeMitte())[2] > 150);
    await p.click('.toast button');
    await p.waitForTimeout(500);
    ok('Rückgängig holt das vorige Bild zurück', !(await rezept()).ai && (await farbeMitte())[2] < 100, String(await farbeMitte()));

    // 7. Screenshot als Titelbild
    pruefen = () => gut; sehen = [{ ...mitHand, things: [...mitHand.things, { label: 'app', box_2d: [400, 860, 800, 1000] }] }]; rufe = [];
    const waehle = async () => { const w = p.waitForEvent('filechooser'); await p.click('[data-act="shot-image"]'); await (await w).setFiles({ name: 's.jpg', mimeType: 'image/jpeg', buffer: bilder.person }); };
    await waehle();
    await p.waitForSelector('.shot-preview', { timeout: 30000 });
    ok('Screenshot wird bereinigt', rufe.includes('putzen1+Bild'), rufe.join(','));
    await p.waitForTimeout(400); await foto(p, 'screenshot-vorschau');
    await p.click('[data-shot="again"]');
    for (let n = 0; n < 100 && !rufe.includes('putzen3+Bild'); n += 1) await p.waitForTimeout(100);
    await p.waitForSelector('.shot-preview', { timeout: 30000 });
    ok('andere Fassung auf Wunsch', rufe.includes('putzen3+Bild'), rufe.join(','));
    await p.click('[data-shot="use"]'); await p.waitForTimeout(600);
    ok('als Titelbild gespeichert', (await rezept()).ai === 'clean');
    sehen = [{ stage: 'none' }];
    await waehle();
    await p.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('kein Gericht'), null, { timeout: 30000 });
    ok('Screenshot ohne Gericht: klare Meldung', true);

    // 8. Auswahl bei KI-Ausfall
    kiAus = true;
    await p.click('[data-act="other-cover"]');
    const ausfall = await auswahlOffen();
    ok('Meldung bei KI-Ausfall', ausfall.includes('nicht erreichbar'), ausfall);
  }
  ok('keine Fehler in der App', !fehler.length, fehler.join(' | '));
} catch (ex) { ok('Ablauf', false, ex.stack); }
await ende();
