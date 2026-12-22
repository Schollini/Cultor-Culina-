// Titelbild: knapper zweiter Versuch, Screenshot bereinigen, Meldung bei KI-Ausfall.
// Die KI wird nachgestellt. BILDER=<Ordner> speichert Bilder, SCREENSHOT=<Datei> nimmt ein echtes Bildschirmfoto.
import fs from 'node:fs';
import { starte } from './browser.mjs';

const { handy, ok, fehler, ende } = await starte();
const bild = (p, n) => (process.env.BILDER ? p.screenshot({ path: `${process.env.BILDER}/${n}.png` }) : null);

try {
  const p = await handy();
  const echt = process.env.SCREENSHOT ? fs.readFileSync(process.env.SCREENSHOT).toString('base64') : '';
  // Ersatz-Screenshot: Essen als Farbfläche, darauf weiße Schrift „10“
  const shot = echt || (await p.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 923; c.height = 2000;
    const x = c.getContext('2d');
    for (let i = 0; i < 6000; i += 1) { x.fillStyle = `hsl(${25 + (i % 20)},80%,${35 + (i % 25)}%)`; x.fillRect((i * 97) % 923, (i * 53) % 2000, 40, 14); }
    x.font = 'bold 90px sans-serif'; x.lineWidth = 8; x.strokeStyle = '#000'; x.strokeText('10', 410, 1400); x.fillStyle = '#fff'; x.fillText('10', 410, 1400);
    return c.toDataURL('image/png').split(',')[1];
  }));
  const rufe = [];
  let aus = false;
  await p.context().route(/generativelanguage\.googleapis\.com/, async (route) => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (aus) return route.fulfill({ status: 429, headers: cors, contentType: 'application/json', body: '{"error":{"code":429,"message":"quota"}}' });
    const text = (req.postDataJSON()?.contents?.[0]?.parts || []).map((x) => x.text || '').join('\n');
    let images;
    if (text.includes('Bildschirmfoto eines Koch-Videos')) {
      rufe.push('screenshot');
      images = [{ index: 0, found: true, box: [280, 0, 765, 875], texts: [[665, 440, 700, 548]] }];
    } else if (text.includes('Bewerte JEDES Bild einzeln.')) {
      const knapp = text.includes('AUSNAHME');
      rufe.push(knapp ? 'knapp' : 'streng');
      // streng: Koch steht über dem Essen, also „Person im Ausschnitt“
      images = [{ index: 0, finishedDish: true, box: [250, 0, 850, 1000], dishComplete: true, textInBox: false, personInBox: !knapp, eating: false, score: 8 }];
    } else {
      rufe.push(text.includes('schmaler Rest') ? 'prüfen-knapp' : 'prüfen');
      images = [{ index: 0, people: false }];
    }
    return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ images }) }] }, finishReason: 'STOP' }] }) });
  });
  await p.evaluate(async () => {
    localStorage.setItem('culina.geminiKey', 'AIzaTESTTESTTESTTESTTESTTESTTESTTEST123');
    const DB = await import('/js/db.js');
    const c = document.createElement('canvas'); c.width = 900; c.height = 1200; c.getContext('2d').fillRect(0, 0, 900, 1200);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg'));
    await DB.putPhoto('t1-img', blob);
    await DB.putRecipe({ id: 't1', title: 'Quesadillas', createdAt: new Date().toISOString(), servings: 4, ingredients: [{ name: 'Tortillas', amount: 10, unit: '' }], steps: [{ text: 'Braten.' }], imageId: 't1-img', source: { kind: 'link', url: 'https://example.org/x', pageIds: [] } });
    location.hash = '#/r/t1';
  });
  await p.reload(); await p.waitForTimeout(900);

  // zweiter, knapper Versuch beim „Anderes Bild“
  await p.click('[data-act="safe-image"]');
  await p.waitForSelector('.frame-grid', { timeout: 30000 });
  ok('erst streng, dann knapp', rufe.indexOf('streng') >= 0 && rufe.indexOf('knapp') > rufe.indexOf('streng') && rufe.includes('prüfen-knapp'), rufe.join(','));
  ok('Auswahl bietet auch Screenshot an', await p.locator('[data-more="shot"]').count() === 1);
  await bild(p, 'auswahl');

  // Screenshot als Titelbild
  const wahl = p.waitForEvent('filechooser');
  await p.click('[data-more="shot"]');
  await (await wahl).setFiles({ name: 's.png', mimeType: 'image/png', buffer: Buffer.from(shot, 'base64') });
  const start = Date.now();
  await p.waitForSelector('.shot-preview', { timeout: 60000 });
  console.log(`     Zuschneiden und Schrift entfernen: ${((Date.now() - start) / 1000).toFixed(1)} s`);
  await p.waitForTimeout(500);
  await bild(p, 'screenshot-vorschau');
  const mass = await p.evaluate(async () => {
    const img = document.querySelector('.shot-preview'); await img.decode();
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    // Stelle der „10“ im Ausschnitt: wie viele Pixel sind noch reinweiß?
    const W = c.width; const H = c.height;
    const d = x.getImageData(Math.round(W * 0.505), Math.round(H * 0.79), Math.round(W * 0.12), Math.round(H * 0.07)).data;
    let weiss = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 235 && d[i + 1] > 235 && d[i + 2] > 235) weiss += 1;
    return { w: W, h: H, weiss: weiss / (d.length / 4), daten: c.toDataURL('image/jpeg', 0.92).split(',')[1] };
  });
  if (process.env.BILDER) fs.writeFileSync(`${process.env.BILDER}/bereinigt.jpg`, Buffer.from(mass.daten, 'base64'));
  ok('Ausschnitt ohne die Leisten', mass.h / mass.w < 1.3 && mass.w > 500, `${mass.w}x${mass.h}`);
  ok('Schrift ist weg', mass.weiss < 0.01, String(mass.weiss));
  await p.click('[data-shot="use"]');
  await p.waitForTimeout(600);
  const gespeichert = await p.evaluate(async () => { const DB = await import('/js/db.js'); return (await DB.allRecipes())[0].imageAspect; });
  ok('als Titelbild gespeichert', Math.abs(gespeichert - mass.w / mass.h) < 0.01, String(gespeichert));

  // KI nicht erreichbar: eigene Meldung statt „kein passendes Bild“
  aus = true;
  await p.click('[data-act="safe-image"]');
  await p.waitForSelector('.sheet-sub', { timeout: 60000 });
  ok('Meldung bei KI-Ausfall', (await p.textContent('.sheet-sub')).includes('nicht erreichbar'), await p.textContent('.sheet-sub'));
  ok('keine Fehler in der App', !fehler.length, fehler.join(' | '));
} catch (ex) { ok('Ablauf', false, ex.message); }
await ende();
