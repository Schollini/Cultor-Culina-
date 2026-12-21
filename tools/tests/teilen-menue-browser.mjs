// Android-Teilen-Menü: Geteilter Link öffnet das Link-Fenster, die Adresszeile wird danach sauber
import { starte } from './browser.mjs';
// Am lokalen Server messen, nicht nur die vom Browser ausgelösten Anfragen.
const hits = [];
const { handy, ok, fehler, ende } = await starte({
  onRequest: req => hits.push({ url: req.url, ref: req.headers.referer || '' }),
});
try {
  const p = await handy();
  p.setDefaultTimeout(7000);
  const basis = p.url().split('?')[0];
  await p.goto(`${basis}?share-title=Pasta&share-text=${encodeURIComponent('Schau mal https://youtu.be/abcdefghijk?si=geheim&t=5')}`);
  await p.locator('input[name="u"]').waitFor();
  const wert = await p.inputValue('input[name="u"]');
  ok('Link-Fenster mit bereinigtem Link und Begleittext offen', wert === 'https://youtu.be/abcdefghijk?t=5 Schau mal', wert);
  ok('Adresszeile ohne geteilte Daten', !p.url().includes('share-'), p.url());
  const requests = [];
  p.on('request', req => {
    if (/workers\.dev|generativelanguage\.googleapis\.com|\.invalid\//.test(new URL(req.url()).origin + '/')) requests.push(req.method());
  });
  const params = new URLSearchParams({
    'share-text': 'Siehe https://shop.invalid/p 200 g Mehl',
    'share-url': 'https://rezept.invalid/1?utm_source=demo',
  });
  await p.goto(basis + '?' + params);
  const field = p.locator('input[name="u"]');
  await field.waitFor();
  ok('Geteilte Adresse vor Shop-Link, Begleittext erhalten', await field.inputValue() === 'https://rezept.invalid/1 Siehe 200 g Mehl');
  await p.click('.sheet-actions [data-close]');
  await field.waitFor({ state: 'hidden' });
  await p.reload();
  await p.waitForSelector('#splash.gone', { state: 'attached' });
  ok('Abbruch und Neuladen öffnen keinen erneuten Import', !await field.count() && !p.url().includes('share-'));
  ok('Keine Anfragen an Importdienste vor Bestätigung', requests.length === 0);
  ok('Kein Rezept nach Abbruch gespeichert', await p.evaluate(async () => !(await (await import('/js/db.js')).allRecipes()).length));
  const m = await (await p.request.get(`${basis}manifest.webmanifest`)).json();
  ok('Manifest hat share_target (GET, title/text/url)', m.share_target?.method === 'GET' && m.share_target.params.url === 'share-url');
  await p.goto(basis);
  await p.waitForTimeout(500);
  ok('Normaler Start ohne Link-Fenster', (await p.locator('input[name="u"]').count()) === 0);
  const marker = 'synthetischerTeilenTest';
  const share = basis + '?keep=ja&share-title=Titel&share-text=' + marker + '&share-url=https%3A%2F%2Frezept.invalid%2F1#/';
  async function checkShare(page, label) {
    hits.length = 0;
    await page.goto(share);
    const value = await page.locator('input[name="u"]').inputValue();
    ok(label + ': Link und Begleittext erhalten', value === 'https://rezept.invalid/1 ' + marker);
    ok(label + ': sonstige Parameter und Hash erhalten', page.url() === basis + '?keep=ja#/');
    ok(label + ': kein Share-Referer', !hits.some(h => /share-|synthetischerTeilenTest/.test(h.ref)));
    ok(label + ': keine gespeicherten Übergabedaten', await page.evaluate(async marker => {
      if (window.takeCulinaShare || JSON.stringify([localStorage, sessionStorage, history.state]).includes(marker)) return false;
      for (const name of await caches.keys()) {
        const keys = await (await caches.open(name)).keys();
        if (keys.some(key => key.url.includes('share-') || key.url.includes(marker))) return false;
      }
      return true;
    }, marker));
  }
  await checkShare(p, 'Ohne Worker');
  ok('Ohne Worker enthält nur die erste GET-Anfrage die Daten', hits.filter(h => h.url.includes(marker)).length === 1);
  const installed = await handy({ serviceWorkers: 'allow' });
  installed.setDefaultTimeout(7500);
  await installed.waitForFunction(() => !!navigator.serviceWorker.controller);
  await checkShare(installed, 'Mit Worker');
  ok('Nur bereinigter Abruf erreicht den Host', hits.some(h => h.url === '/?keep=ja') && !hits.some(h => /share-|synthetischerTeilenTest|rezept.invalid/.test(h.url)));
  await installed.context().setOffline(true);
  await checkShare(installed, 'Offline mit Worker');
  ok('Offline ohne Serverabruf', !hits.length);
  ok('Keine Skriptfehler', fehler.length === 0, fehler.join('; '));
} catch (error) { ok('Durchlauf', false, error.message); }
await ende();
