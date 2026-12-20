// Spielt Konto und Sicherung mit mehreren Test-Handys im PC-Browser durch, nur gegen die Test-Datenbank auf diesem PC.
// Vorher starten: Firestore-Test-Datenbank (siehe rules-test.mjs), Anmelde-Test (firebase emulators:start --only auth --project demo-culina)
// und tools/test-server.mjs. Dann: node tools/account-test.mjs <Ordner mit node_modules/playwright-core> <Ordner mit der alten App-Version>
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const [, , mods, oldDir, openDir] = process.argv;
const { chromium } = createRequire(path.join(path.resolve(mods), 'x.js'))('playwright-core');
const URL0 = 'http://127.0.0.1:8771/';
const AUTH = 'http://127.0.0.1:9099';
const DATA = 'http://127.0.0.1:8085/v1/projects/demo-culina/databases/(default)/documents';
const owner = { headers: { authorization: 'Bearer owner' } };
await fetch(`${AUTH}/emulator/v1/projects/demo-culina/accounts`, { method: 'DELETE', ...owner });
await fetch('http://127.0.0.1:8085/emulator/v1/projects/demo-culina/databases/(default)/documents', { method: 'DELETE' });

let bad = 0; let n = 0;
const ok = (name, v, info = '') => { n += 1; if (!v) bad += 1; console.log(v ? 'ok  ' : 'FAIL', name, v ? '' : info); };
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-features=LocalNetworkAccessChecks'] });
const errors = [];
async function phone(name, { old = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', locale: 'de-DE' });
  // Einführungs-Rundgang gilt als gesehen, sonst liegt er über den Knöpfen
  await ctx.addInitScript(() => { try { localStorage.setItem('culina.tour', '1'); } catch { /* egal */ } });
  const p = await ctx.newPage();
  p.tag = name;
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  p.on('dialog', (d) => d.accept());
  if (old) {
    const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', webmanifest: 'application/json', png: 'image/png', jpg: 'image/jpeg', woff2: 'font/woff2' };
    await ctx.route(`${URL0}**`, (route) => {
      let f = new URL(route.request().url()).pathname; if (f.endsWith('/')) f += 'index.html';
      let b = fs.readFileSync(path.join(old === true ? oldDir : old, f));
      if (f === '/js/firebase-config.js') b = "export const FIREBASE = { apiKey: 'demo', projectId: 'demo-culina', authDomain: 'demo', appId: 'demo' };";
      if (f === '/js/friends-net.js' || f === '/js/firebase.js') b = b.toString().replace('let emulator = null;', "let emulator = { auth: 'http://127.0.0.1:9099', host: '127.0.0.1', port: 8085 };");
      if (f === '/index.html') b = b.toString().replace("connect-src 'self' https:", "connect-src 'self' http://127.0.0.1:* https:");
      route.fulfill({ body: b, contentType: types[f.split('.').pop()] || 'application/octet-stream' });
    });
  }
  p.upgrade = async () => { await ctx.unroute(`${URL0}**`); await p.reload(); await p.waitForTimeout(600); };
  await p.goto(URL0);
  await p.waitForTimeout(500);
  return p;
}
const friends = (p) => p.evaluate(async () => (await import('/js/friends.js')).load());
const recipes = (p) => p.evaluate(async () => { const DB = await import('/js/db.js'); const l = await DB.allRecipes(); return Promise.all(l.map(async (r) => ({ id: r.id, title: r.title, pages: r.source?.pageIds, img: r.imageId ? (await DB.getPhoto(r.imageId))?.size || 0 : -1 }))); });
const titles = async (p) => (await recipes(p)).map((r) => r.title).sort().join('|');
const info = (p) => p.evaluate(async () => (await import('/js/account.js')).info());
const syncNow = (p) => p.evaluate(async () => { const A = await import('/js/account.js'); try { await A.syncNow(); return ''; } catch (e) { return e.message; } });
const call = (p, mod, fn, ...args) => p.evaluate(async ([m, f, a]) => { try { return { v: await (await import(`/js/${m}.js`))[f](...a) ?? null }; } catch (e) { return { e: e.message }; } }, [mod, fn, args]);
const until = async (fn, ms = 10000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return v; await new Promise((r) => setTimeout(r, 200)); } };
const users = async () => (await (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/demo-culina/accounts:query`, { method: 'POST', headers: { ...owner.headers, 'content-type': 'application/json' }, body: '{}' })).json()).userInfo || [];
const docs = async (p) => (await (await fetch(`${DATA}/${p}?pageSize=300`, owner)).json()).documents || [];
const seed = (p, list) => p.evaluate(async (l) => {
  const DB = await import('/js/db.js');
  for (const [i, title] of l.entries()) {
    const id = `${title.toLowerCase().replace(/\W/g, '')}-${i}`;
    const c = document.createElement('canvas'); c.width = 1400; c.height = 1000; const x = c.getContext('2d');
    for (let k = 0; k < 400; k += 1) { x.fillStyle = `hsl(${(k * 37 + i * 50) % 360} 70% 50%)`; x.fillRect((k * 97) % 1400, (k * 61) % 1000, 120, 90); }
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    await DB.putPhoto(`${id}-img`, blob); await DB.putPhoto(`${id}-seite`, blob);
    await DB.putRecipe({ id, createdAt: new Date(Date.now() - i * 1000).toISOString(), title, description: 'Test', servings: 2, totalMinutes: 20, prepMinutes: 5, difficulty: 'leicht', ingredients: [{ amount: 200, unit: 'g', name: 'Mehl', note: '', group: '' }], steps: [{ text: 'Rühren', minutes: 3 }], tags: [], categories: [], cuisine: '', textLang: 'de', imageId: `${id}-img`, imageAspect: 1.4, source: { kind: 'photo', url: '', pageIds: [`${id}-seite`] } });
  }
}, list);
const connectFriends = async (a, an, b, bn) => {
  await call(a, 'friends', 'setName', an); await call(b, 'friends', 'setName', bn);
  const inv = await call(a, 'friends', 'createInvite');
  if (inv.e) { console.log('Einladung:', inv.e, errors.join(' / ')); return false; }
  await b.evaluate(async (code) => { const F = await import('/js/friends.js'); await F.requestFriend(await F.lookupCode(code)); }, inv.v.code);
  const q = await until(async () => (await friends(a)).requests.find((x) => x.name === bn));
  if (q) await call(a, 'friends', 'accept', q.id);
  return until(async () => (await friends(b)).friends.some((f) => f.name === an && !f.pending));
};
const form = async (p, act, fields, hash = '#/einstellungen') => {
  await p.evaluate((h) => { location.hash = h; }, hash);
  await p.click(`[data-act="${act}"]`);
  for (const [k, v] of Object.entries(fields)) await p.fill(`.sheet [name="${k}"]`, v);
  await p.click('.sheet [type="submit"]');
};
const sheetGone = (p) => until(async () => !(await p.$('.sheet-wrap.open')));
const errText = (p) => until(async () => (await p.$('.sheet [data-err]')) && p.$eval('.sheet [data-err]', (e) => e.textContent));
const MAIL = 'test@beispiel.de';

// ---------- 1. Gastkonto aus der alten Version wird zum richtigen Konto
const a = await phone('A', { old: true });
const b = await phone('B', { old: true });
await seed(a, ['Linsen-Dal', 'Pizza', 'Suppe', 'Kuchen', 'Salat']);
await a.evaluate(() => { localStorage.setItem('culina.books', JSON.stringify([{ id: 'buch1', title: 'Omas Küche', subtitle: '', customTitle: true, theme: 'olive', mode: 'manual', recipeIds: ['pizza-1'], excludedIds: [], createdAt: new Date().toISOString() }])); localStorage.setItem('culina.shopping', JSON.stringify([{ id: 'e1', name: 'Milch', amount: 1, unit: 'l', from: [], done: false }])); });
ok('alte Version: A und B sind Freunde', await connectFriends(a, 'Anna', b, 'Ben'));
const guest = (await users()).map((u) => u.localId);
const before = await friends(a);
await a.upgrade();
ok('nach dem Update: alle Rezepte da', (await recipes(a)).length === 5);
ok('nach dem Update: Freund noch da', (await friends(a)).friends[0]?.name === 'Ben');
ok('nach dem Update: Gast darf nicht sichern, nichts auf dem Server', (await docs(`users/${before.account.uid}/items`)).length === 0);
await form(a, 'acc-create', { email: MAIL, pw: 'kurz' });
ok('zu kurzes Passwort wird aufgehalten', !!(await a.$('.sheet-wrap.open')));
await a.fill('.sheet [name="pw"]', 'geheim-123'); await a.click('.sheet [type="submit"]');
ok('Adresse wird zur Kontrolle gezeigt', await until(async () => (await a.textContent('[data-check] b')) === MAIL && !(await a.isVisible('.sheet [name="email"]'))));
await a.click('.sheet [data-other]'); ok('Adresse lässt sich ändern', await a.isVisible('.sheet [name="email"]') && !(await users()).some((u) => u.email));
await a.click('.sheet [type="submit"]'); await a.click('.sheet [type="submit"]');
ok('Konto angelegt', await sheetGone(a));
await until(async () => (await info(a))?.lastOk);
const ia = await info(a); const all = await users();
ok('gleiche Nummer wie das Gastkonto', ia.uid === before.account.uid && guest.includes(ia.uid), JSON.stringify(ia));
ok('kein zusätzliches Konto entstanden', all.length === guest.length);
const items = await docs(`users/${ia.uid}/items`);
ok('gesichert: 5 Rezepte, Buch, Einkauf, Freunde', items.length === 8, items.map((d) => d.name.split('/').pop()).join());
const imgs = await docs(`users/${ia.uid}/images`);
ok('gesichert: 5 Bilder, verkleinert', imgs.length === 5 && imgs.every((d) => d.fields.d.bytesValue.length * 0.75 < 900000));
const after = await friends(a);
ok('Freunde-Konto und Schlüssel unverändert', after.account.id === before.account.id && after.account.priv.d === before.account.priv.d && after.friends.length === 1);
await b.upgrade();
const bf = await friends(b);
const sent = await b.evaluate(async (id) => { try { const X = await import('/js/exchange.js'); const F = await import('/js/friends.js'); await F.send(id, await X.buildRecipePackage({ title: 'Bens Brot', ingredients: [], steps: [] }, null, 'de', { shrink: async (x) => x, toDataUrl: async () => '' })); return 'ok'; } catch (e) { return e.message; } }, bf.friends[0].id);
ok('Ben kann weiter schicken', sent === 'ok', sent);
ok('Anna bekommt es', await until(async () => (await friends(a)).inbox.some((x) => x.title === 'Bens Brot')));

// ---------- 2. Neues Handy
const c = await phone('C');
await seed(c, ['Nur auf C']);
await form(c, 'acc-signin', { email: MAIL, pw: 'falsch-123' });
ok('falsches Passwort: Meldung', /stimmt nicht/.test(await errText(c)));
await c.fill('.sheet [name="pw"]', 'geheim-123'); await c.click('.sheet [type="submit"]'); await sheetGone(c);
await until(async () => (await info(c))?.lastOk);
const rc = await recipes(c);
ok('neues Handy: alle Rezepte zurück, eigenes bleibt', rc.length === 6, await titles(c));
ok('neues Handy: alle Bilder zurück', rc.every((r) => r.img > 1000), JSON.stringify(rc));
ok('neues Handy: Buch und Einkauf zurück', await c.evaluate(() => JSON.parse(localStorage.getItem('culina.books'))?.[0]?.title === 'Omas Küche' && JSON.parse(localStorage.getItem('culina.shopping'))?.[0]?.name === 'Milch'));
ok('neues Handy: Freund zurück', await until(async () => (await friends(c)).friends.some((f) => f.name === 'Ben' && !f.lost)));
await call(c, 'friends', 'start');
ok('neues Handy: wartendes Rezept sichtbar', await until(async () => (await friends(c)).inbox.some((x) => x.title === 'Bens Brot')));
ok('altes Handy: nicht ausgesperrt', !(await friends(a)).moved && !(await call(a, 'friends', 'start')).e);
await syncNow(a);
ok('altes Handy bekommt das Rezept von C', (await titles(a)).includes('Nur auf C'));

// ---------- 3. Ändern, löschen, zurückholen
const edit = (p, id, title) => p.evaluate(async ([i, t]) => { const DB = await import('/js/db.js'); const r = await DB.getRecipe(i); r.title = t; delete r.i18n; await DB.putRecipe(r); }, [id, title]);
await edit(a, 'pizza-1', 'Pizza neu'); await syncNow(a); await syncNow(c);
ok('Änderung kommt an', (await titles(c)).includes('Pizza neu'));
await edit(a, 'suppe-2', 'Suppe von A'); await c.waitForTimeout(30); await edit(c, 'suppe-2', 'Suppe von C');
await syncNow(c); await syncNow(a); await syncNow(c);
ok('gleichzeitig geändert: die neuere gilt auf beiden', (await titles(a)).includes('Suppe von C') && (await titles(a)) === (await titles(c)), `${await titles(a)} / ${await titles(c)}`);
await c.evaluate(() => { location.hash = '#/r/kuchen-3'; }); await c.waitForTimeout(200);
await c.evaluate(() => document.querySelector('[data-act="delete"]').click()); await c.waitForTimeout(300);
await syncNow(c); await syncNow(a);
ok('gelöscht auf beiden', !(await titles(a)).includes('Kuchen') && !(await titles(c)).includes('Kuchen'));
await a.evaluate(() => { location.hash = '#/papierkorb'; });
ok('Papierkorb zeigt es', await until(async () => /Kuchen/.test(await a.textContent('main'))));
await a.click('[data-act="acc-restore"]');
await until(async () => (await titles(a)).includes('Kuchen')); await syncNow(a); await syncNow(c);
const back = (await recipes(a)).find((r) => r.title === 'Kuchen'); const backC = (await recipes(c)).find((r) => r.title === 'Kuchen');
ok('zurückgeholt auf beiden, mit Bild', back?.img > 0 && backC?.img > 0, JSON.stringify([back, backC]));
ok('Seitenfoto auf dem alten Handy noch da', await a.evaluate(async () => !!(await (await import('/js/db.js')).getPhoto('kuchen-3-seite'))));
await a.evaluate(async () => { const DB = await import('/js/db.js'); await DB.deleteRecipe('salat-4', { quiet: true }); await DB.deletePhoto('salat-4-img'); });
await syncNow(a); await syncNow(a);
ok('ohne Absicht verschwunden: kommt zurück, auch das Bild', (await recipes(a)).find((r) => r.title === 'Salat')?.img > 0);
ok('und bleibt auf dem anderen Handy', await (async () => { await syncNow(c); return (await titles(c)).includes('Salat'); })());
await c.evaluate(async () => { const DB = await import('/js/db.js'); const Img = await import('/js/images.js'); const r = await DB.getRecipe('pizza-1'); await DB.putPhoto(r.imageId, await Img.shrink(await DB.getPhoto(r.imageId), 600, null, 0.8, 90)); await DB.putRecipe(r); });
await syncNow(c); await syncNow(a);
const px = (p) => p.evaluate(async () => { const b2 = await createImageBitmap(await (await import('/js/db.js')).getPhoto('pizza-1-img')); return b2.width < b2.height; });
ok('gedrehtes Bild kommt auf dem anderen Handy an', await px(a));
const m0 = (await docs(`users/${ia.uid}/items`)).map((d) => d.updateTime).sort().pop();
await syncNow(a); await syncNow(c); await syncNow(a);
ok('ohne Änderung wird nichts geschrieben', m0 === (await docs(`users/${ia.uid}/items`)).map((d) => d.updateTime).sort().pop());
await c.evaluate(async () => { (await import('/js/i18n.js')).setLang('en'); const DB = await import('/js/db.js'); const AI = await import('/js/ai.js'); const r = await DB.getRecipe('pizza-1'); const base = AI.applyRecipeTranslation(r, 'de').recipe; base.i18n.en = { ...base.i18n.de, title: 'Pizza EN' }; await DB.putRecipe(AI.applyRecipeTranslation(base, 'en').recipe); });
await syncNow(c); await syncNow(a); await syncNow(a);
const m1 = (await docs(`users/${ia.uid}/items`)).map((d) => d.updateTime).sort().pop();
await syncNow(c); await syncNow(a); await syncNow(c);
ok('zwei Sprachen: jedes Handy zeigt seine, kein Hin und Her', (await titles(a)).includes('Pizza neu') && (await titles(c)).includes('Pizza EN') && m1 === (await docs(`users/${ia.uid}/items`)).map((d) => d.updateTime).sort().pop(), `${await titles(a)} / ${await titles(c)}`);
await c.evaluate(async () => { (await import('/js/i18n.js')).setLang('de'); });

// ---------- 4. Ohne Netz
await a.context().setOffline(true);
await edit(a, 'salat-4', 'Salat offline');
ok('ohne Netz: Hinweis', (await syncNow(a)) === 'net' && (await info(a)).problem === 'net');
await a.evaluate(() => { location.hash = '#/konto'; }); await a.waitForTimeout(200);
ok('ohne Netz: steht auf der Kontoseite', /Keine Verbindung/.test(await a.textContent('main')));
await a.context().setOffline(false);
await syncNow(a); await syncNow(c);
ok('danach nachgeholt', (await titles(c)).includes('Salat offline'));

// ---------- 5. Einladung von einem zweiten eigenen Gerät
const d = await phone('D');
await call(d, 'friends', 'setName', 'Dora');
await syncNow(c); const inv = await call(c, 'friends', 'createInvite');
await d.evaluate(async (code) => { const F = await import('/js/friends.js'); await F.requestFriend(await F.lookupCode(code)); }, inv.v?.code);
ok('Anfrage kommt auf C an, obwohl A auch online ist', await until(async () => (await friends(c)).requests.some((x) => x.name === 'Dora')), JSON.stringify(inv));
await c.evaluate(async () => { const F = await import('/js/friends.js'); await F.accept(F.load().requests[0].id); });
await syncNow(c); await syncNow(a);
ok('Dora ist danach auch auf A', await until(async () => (await friends(a)).friends.some((f) => f.name === 'Dora' && !f.lost)), JSON.stringify((await friends(a)).friends.map((f) => [f.name, f.lost])));

// ---------- 6. Handy mit eigener Freundesliste meldet sich an: erst fragen
const e = await phone('E'); const g = await phone('G');
ok('E und G sind Freunde (Gäste)', await connectFriends(e, 'Emil', g, 'Gina'));
const guestE = (await friends(e)).account.id;
await form(e, 'acc-signin', { email: MAIL, pw: 'geheim-123' });
ok('Frage nach der Freundesliste erscheint', await until(async () => /Welche Freunde/.test(await e.textContent('body')) && e.$('[data-keep="account"]')));
ok('bis dahin ist die eigene Liste unberührt', (await friends(e)).account.id === guestE);
await e.click('[data-keep="account"]');
ok('Liste aus dem Konto aktiv', await until(async () => (await friends(e)).friends.some((f) => f.name === 'Ben')));
await until(async () => (await info(e))?.lastOk); await e.waitForTimeout(500);
await e.evaluate(() => { location.hash = '#/konto'; }); await e.click('[data-act="acc-signout"]'); await e.click('[data-out="remove"]');
ok('abgemeldet, Rezepte entfernt', await until(async () => !(await info(e)) && (await recipes(e)).length === 0), JSON.stringify(await info(e)));
ok('Gast-Freunde von E sind wieder da', (await friends(e)).account?.id === guestE && (await friends(e)).friends[0]?.name === 'Gina');
ok('und wieder verbunden', !(await call(e, 'friends', 'start')).e);
await syncNow(a);
ok('im Konto fehlt dadurch nichts', (await recipes(a)).length === 6, await titles(a));

// ---------- 7. Passwort
const codes = async () => (await (await fetch(`${AUTH}/emulator/v1/projects/demo-culina/oobCodes`, owner)).json()).oobCodes || [];
const verify = (await codes()).findLast((x) => x.requestType === 'VERIFY_EMAIL' && x.email === MAIL);
ok('keine Bestätigungsmail', !verify);
await a.evaluate(() => { location.hash = '#/konto'; }); await a.waitForTimeout(200);
ok('kein Bestätigungs-Hinweis im Konto', !(await a.$('main .req')));
let mailLang = ''; e.on('request', (r) => { if (r.url().includes('sendOobCode') && r.method() === 'POST') mailLang = r.headers()['x-firebase-locale'] || ''; });
await form(e, 'acc-signin', { email: MAIL }).catch(() => {});
await e.click('[data-other]'); await e.click('.sheet [type="submit"]');
ok('Passwort vergessen: Hinweis auf das Postfach', await until(async () => /Postfach/.test(await e.textContent('.sheet'))));
const reset = (await codes()).findLast((x) => x.requestType === 'PASSWORD_RESET' && x.email === MAIL);
const link = `${URL0}passwort.html?mode=resetPassword&oobCode=${reset.oobCode}&apiKey=demo&lang=de`;
const w = await e.context().newPage(); w.on('pageerror', (x) => errors.push(`Passwort-Seite: ${x.message}`)); await w.goto(link);
ok('Passwort-Seite zeigt die Adresse, auf Deutsch', await until(async () => /Neues Passwort wählen/.test(await w.textContent('main')) && (await w.textContent('main')).includes(MAIL)));
ok('Code steht nicht mehr in der Adresszeile', !w.url().includes('oobCode'));
await w.fill('[name="pw"]', 'ganz-neu-456'); await w.click('[type="submit"]');
ok('Passwort-Seite: geändert', await until(async () => /ist geändert/.test(await w.textContent('main'))));
await w.goto(link); ok('benutzter Link: klare Meldung', await until(async () => /gilt nicht mehr/.test(await w.textContent('main'))));
await w.goto(`${URL0}passwort.html`); ok('Seite ohne Code: klare Meldung', await until(async () => /gilt nicht mehr/.test(await w.textContent('main'))));
ok('Mail wird auf Deutsch bestellt', mailLang === 'de', mailLang); // der Anmelde-Test selbst schreibt immer lang=en in den Link
ok('unbekannte Adresse verrät nichts', !(await call(e, 'account', 'resetPassword', 'niemand@beispiel.de')).e);
ok('Adresse schon vergeben', (await call(g, 'account', 'register', MAIL, 'egal-12345')).e === 'in_use');
ok('Gina bleibt dabei Gast mit Freund', (await friends(g)).friends.length === 1 && !(await info(g)));
const si = await call(c, 'account', 'signIn', MAIL, 'ganz-neu-456'); await until(async () => (await info(c))?.lastOk);
ok('mit neuem Passwort alles noch da', !si.e && (await recipes(c)).length === 6, JSON.stringify(si));
ok('Passwort ändern', !(await call(c, 'account', 'changePassword', 'ganz-neu-456', 'wieder-neu-789')).e && (await call(c, 'account', 'changePassword', 'ganz-neu-456', 'x-1234567')).e === 'wrong');

// ---------- 8. Abmelden mit Behalten, dann zweites Anmelden ohne Doppelte
await call(c, 'account', 'signOut', false);
ok('Behalten: Rezepte bleiben, Freunde gehen mit dem Konto', (await recipes(c)).length === 6 && !(await friends(c)).account);
await edit(c, 'linsendal-0', 'Dal abgemeldet geändert');
await call(c, 'account', 'signIn', MAIL, 'wieder-neu-789'); await until(async () => (await info(c))?.lastOk);
ok('wieder angemeldet: keine Doppelten, Änderung behalten', (await recipes(c)).length === 6 && (await titles(c)).includes('Dal abgemeldet'), await titles(c));

// ---------- 9. Konto löschen
ok('Löschen mit falschem Passwort geht nicht', (await call(c, 'account', 'deleteAccount', 'falsch-123')).e === 'wrong');
const del = await call(c, 'account', 'deleteAccount', 'wieder-neu-789');
ok('Konto gelöscht', !del.e, del.e);
ok('Server ist leer', !(await docs(`users/${ia.uid}/items`)).length && !(await docs(`users/${ia.uid}/images`)).length && !(await users()).some((u) => u.localId === ia.uid));
ok('Rezepte auf dem Handy bleiben', (await recipes(c)).length === 6);
ok('Ben sieht: nicht mehr verbunden', await until(async () => (await call(b, 'friends', 'start'), (await friends(b)).friends[0]?.lost)));
await syncNow(a);
ok('anderes Handy: neu anmelden, Rezepte noch da', (await info(a)).problem === 'login' && (await recipes(a)).length === 6, JSON.stringify(await info(a)));
const ghost = await call(a, 'friends', 'createInvite');
ok('und kein neues Freunde-Konto aus Versehen', ghost.e === 'login' && !(await docs('accounts')).some((x) => x.fields?.uid?.stringValue === ia.uid), JSON.stringify(ghost));

// ---------- 10. Freundesliste in der Sicherung ist mit dem Passwort verschlossen
const { gunzipSync } = await import('node:zlib');
const klar = (d) => { const b2 = Buffer.from(d.fields.d.bytesValue, 'base64'); return JSON.parse((b2[0] === 1 ? gunzipSync(b2.subarray(1)) : b2.subarray(1)).toString()); };
const MAIL2 = 'zwei@beispiel.de';
const key = (d) => d.name.split('/').pop();
const h = await phone('H', { old: openDir }); const k = await phone('K'); const old2 = await phone('H2', { old: openDir });
await seed(h, ['Brot']);
ok('0.19.7: H und K sind Freunde', await connectFriends(h, 'Hanna', k, 'Kai'));
await call(h, 'account', 'register', MAIL2, 'erstes-123'); await until(async () => (await info(h))?.lastOk);
const uid2 = (await info(h)).uid; const box = async () => (await docs(`users/${uid2}/items`));
ok('0.19.7: Schlüssel lag lesbar in der Sicherung', !!klar((await box()).find((d) => key(d) === 'f_me')).account.priv.d);
await call(old2, 'account', 'signIn', MAIL2, 'erstes-123'); await until(async () => (await friends(old2)).friends.length);
const prv = (await friends(h)).account.priv.d;
await h.upgrade(); await syncNow(h);
ok('nach dem Update: Freund noch da, Passwort wird erfragt', (await friends(h)).friends[0]?.name === 'Kai' && (await info(h)).ask === true);
await h.evaluate(() => { location.hash = '#/konto'; }); await h.waitForTimeout(200);
await form(h, 'acc-seal', { pw: 'falsch-999' }, '#/konto'); ok('falsches Passwort: Meldung', /stimmt nicht/.test(await errText(h)));
await h.fill('.sheet [name="pw"]', 'erstes-123'); await h.click('.sheet [type="submit"]'); await sheetGone(h);
await until(async () => (await box()).some((d) => key(d) === 'f_box'));
const b1 = klar((await box()).find((d) => key(d) === 'f_box'));
ok('danach verschlossen, lesbare Fassung weg', !!b1.box && !JSON.stringify(b1).includes(prv) && !JSON.stringify(b1).includes('Kai') && !(await box()).some((d) => key(d) === 'f_me'));
ok('Hinweis ist weg', !(await h.$('[data-act="acc-seal"]')));
await syncNow(old2); await syncNow(old2);
ok('altes Handy mit 0.19.7 verliert nichts', (await friends(old2)).friends[0]?.name === 'Kai' && (await recipes(old2)).length === 1);
await old2.upgrade(); await syncNow(old2); await call(old2, 'account', 'confirmPassword', 'erstes-123');
ok('altes Handy nach dem Update: Freund da', (await friends(old2)).friends[0]?.name === 'Kai' && !(await info(old2)).ask);
ok('Passwort selbst wird nirgends gespeichert', !(await h.evaluate(() => JSON.stringify({ ...localStorage }))).includes('erstes-123'));
const l = await phone('L'); await call(l, 'account', 'signIn', MAIL2, 'erstes-123'); await until(async () => (await info(l))?.lastOk);
ok('neues Handy: Freund zurück', (await friends(l)).friends[0]?.name === 'Kai' && !(await info(l)).locked);
await call(l, 'account', 'changePassword', 'erstes-123', 'zweites-456'); await syncNow(l);
const m2 = await phone('M'); await call(m2, 'account', 'signIn', MAIL2, 'zweites-456'); await until(async () => (await info(m2))?.lastOk);
ok('Passwort geändert: neues Handy bekommt den Freund', (await friends(m2)).friends[0]?.name === 'Kai');
// Passwort vergessen: zurückgesetzt, neues Handy meldet sich zuerst an
await call(k, 'account', 'resetPassword', MAIL2);
const r2 = (await codes()).findLast((x) => x.requestType === 'PASSWORD_RESET' && x.email === MAIL2);
await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:resetPassword?key=demo`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ oobCode: r2.oobCode, newPassword: 'drittes-789' }) });
const o = await phone('O'); await call(o, 'account', 'signIn', MAIL2, 'drittes-789'); await until(async () => (await info(o))?.lastOk);
ok('Passwort vergessen: Rezepte da, Freunde noch verschlossen', (await recipes(o)).length === 1 && !(await friends(o)).friends.length && !!(await info(o)).locked, JSON.stringify(await info(o)));
await o.evaluate(() => { location.hash = '#/freunde'; }); await o.waitForTimeout(200);
ok('Hinweis auf der Freunde-Seite', /alten Passwort/.test(await o.textContent('main')));
await call(m2, 'account', 'signIn', MAIL2, 'drittes-789'); await until(async () => (await info(m2))?.lastOk); await syncNow(m2); await syncNow(o);
ok('altes Handy meldet sich an: Freunde kommen auf das neue', await until(async () => (await friends(o)).friends[0]?.name === 'Kai') && !(await info(o)).locked);
// Noch einmal vergessen, diesmal ohne altes Handy: neue Freunde, die alte Liste bleibt verschlossen daneben
await call(k, 'account', 'resetPassword', MAIL2);
const r3 = (await codes()).findLast((x) => x.requestType === 'PASSWORD_RESET' && x.email === MAIL2);
await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:resetPassword?key=demo`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ oobCode: r3.oobCode, newPassword: 'viertes-000' }) });
const q2 = await phone('Q'); await call(q2, 'account', 'signIn', MAIL2, 'viertes-000'); await until(async () => (await info(q2))?.lastOk);
const z = await phone('Z');
ok('ohne altes Handy: neue Freundschaft möglich', await connectFriends(q2, 'Hanna', z, 'Zoe'));
await syncNow(q2); const end = await box();
ok('neue Liste gesichert, alte verschlossen aufgehoben', !(await info(q2)).locked && end.filter((d) => key(d).startsWith('o_')).every((d) => klar(d).box) && end.some((d) => key(d).startsWith('o_')) && klar(end.find((d) => key(d) === 'f_box')).acc === (await friends(q2)).account.id);
ok('nirgends ein lesbarer Schlüssel', end.filter((d) => /^[fo]_/.test(key(d))).every((d) => !JSON.stringify(klar(d)).includes('"priv"')));
const d2 = await call(q2, 'account', 'deleteAccount', 'viertes-000');
ok('Konto löschen geht', !d2.e && !(await box()).length, d2.e);

await browser.close();
console.log(`${n} Prüfungen, ${bad} Fehler`);
if (errors.length) console.log([...new Set(errors)].slice(0, 25).join('\n'));
process.exit(bad ? 1 : 0);
