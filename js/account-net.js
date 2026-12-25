// Konto und Sicherung mit Server (Firebase, kostenloser Tarif). Aufbau und Rechte: firestore.rules.
// users/{uid}/items/{Schlüssel}   d gepackter Inhalt, m Änderungszeit, del gelöscht, iv Stand des Bildes, at Serverzeit
// users/{uid}/images/{Schlüssel}  d verkleinertes Gerichtsbild eines Rezepts
// items/f_box  Freundesliste, mit einem Schlüssel aus dem Konto-Passwort verschlüsselt: { v, acc, box }. Darin steckt der
//              private Schlüssel des Freunde-Kontos. Bis 0.19.7 lag sie unverschlüsselt in f_me.
// items/o_…    abgelöste Freundeslisten, genauso verschlüsselt
// Bei zwei Fassungen gilt die neuere (m). Gelöschtes behält 30 Tage seinen Inhalt (Papierkorb).
import * as A from './account.js';
import * as DB from './db.js';
import * as Books from './books.js';
import * as AI from './ai.js';
import * as Img from './images.js';
import * as Friends from './friends.js';
import * as I18n from './i18n.js';
import { pack, unpack, seal, open as unseal, passwordKey, boxKey, b64, unb64 } from './crypto.js';
import { firebase, step } from './firebase.js';

const DAY = 86400000;
const TRASH_DAYS = 30;
const FORGET_DAYS = 180; // so lange merkt sich der Server, dass etwas gelöscht wurde
const MAX_DOC = 900000;
const SHOPPING = 'culina.shopping';
const FK = A.keyOf('f', 'box');
const OLD_FK = 'f_me';

let F = null;
let fs = null;
let auth = null;
let deleting = false;
async function open() {
  if (navigator.onLine === false) throw new Error('net');
  ({ F, fs, auth } = await firebase());
}

// ---------- Fehler in eigene Kennungen übersetzen, die Texte stehen in i18n.js (acc_err_…)
const CODES = {
  'auth/email-already-in-use': 'in_use', 'auth/credential-already-in-use': 'in_use', 'auth/provider-already-linked': 'in_use',
  'auth/invalid-email': 'email', 'auth/missing-email': 'email',
  'auth/weak-password': 'weak', 'auth/password-does-not-meet-requirements': 'weak',
  'auth/invalid-credential': 'wrong', 'auth/wrong-password': 'wrong', 'auth/user-not-found': 'wrong', 'auth/invalid-login-credentials': 'wrong',
  'auth/too-many-requests': 'many', 'auth/quota-exceeded': 'many',
  'auth/network-request-failed': 'net', unavailable: 'net',
  'auth/user-token-expired': 'login', 'auth/user-disabled': 'login', 'auth/invalid-user-token': 'login', unauthenticated: 'login',
  'resource-exhausted': 'full',
};
const KNOWN = new Set([...Object.values(CODES), 'changed', 'choose', 'too_big', 'confirm']);
function explain(ex) {
  const code = CODES[ex?.code] || (KNOWN.has(ex?.message) ? ex.message : '');
  if (code) return new Error(code);
  console.warn('Konto', ex);
  return new Error('error');
}
const guarded = (fn) => async (...args) => { try { await open(); return await fn(...args); } catch (ex) { throw explain(ex); } };

// ---------- Anmelden
export const register = guarded(async (email, password) => {
  const guest = auth.currentUser;
  if (guest && !guest.isAnonymous) throw new Error('in_use');
  // Das Gastkonto wird zum richtigen Konto: gleiche Nummer, also bleiben alle Freunde
  const { user } = guest
    ? await step(F.linkWithCredential(guest, F.EmailAuthProvider.credential(email, password)))
    : await step(F.createUserWithEmailAndPassword(auth, email, password));
  await begin(user, password);
});
export const signIn = guarded(async (email, password) => {
  const { user } = await step(F.signInWithEmailAndPassword(auth, email, password));
  await begin(user, password);
});
async function begin(user, password) {
  await Friends.reset();
  await step(user.getIdToken(true)); // erst das frische Zeichen enthält die E-Mail, die Zugriffsregeln verlangen sie
  const fk = await passwordKey(password, user.uid);
  A.startSync(user.uid);
  A.setInfo(null);
  A.setInfo({ uid: user.uid, email: user.email, lastOk: 0, problem: '', hold: false, fk });
  A.emit();
  // Die Freunde waren kurz getrennt, nach dem Abgleich wieder verbinden
  syncNow().catch(() => {}).then(() => Friends.start()).catch(() => {});
}
// Die E-Mail kommt vorerst mit dem Standardtext von Firebase: Google sperrt das Ändern der Vorlagen für dieses Projekt
// (19.12.2026). Vorlage und Seite liegen bereit: tools/passwort-mail.html und passwort.html.
// Eine Bestätigungs-E-Mail gibt es bewusst nicht: Ihren Text lässt Firebase nicht ändern.
export const resetPassword = guarded(async (email) => {
  auth.languageCode = I18n.getLang();
  // Ob es die Adresse gibt, verraten wir nicht
  await step(F.sendPasswordResetEmail(auth, email)).catch((ex) => { if (ex?.code !== 'auth/user-not-found') throw ex; });
});
async function mine() {
  const user = auth.currentUser;
  if (!user || user.uid !== A.info()?.uid) throw new Error('login');
  return user;
}
async function prove(password) {
  const user = await mine();
  await step(F.reauthenticateWithCredential(user, F.EmailAuthProvider.credential(user.email, password)));
  return user;
}
export const changePassword = guarded(async (old, next) => {
  const user = await prove(old);
  if (!A.info().fk) { await useKey(user, old); await syncNow(); } // erst lesen, was mit dem alten Passwort verschlossen ist
  await step(F.updatePassword(user, next));
  A.setInfo({ fk: await passwordKey(next, user.uid) });
  A.updateSync((s) => { if (s.idx[FK] && s.idx[FK].h !== 'leer') s.idx[FK].h = ''; }); // neu verschließen
  syncNow().catch(() => {});
});
// Wer schon vor 0.19.8 angemeldet war, gibt das Passwort einmal ein, damit die Freundesliste verschlossen werden kann
export const confirmPassword = guarded(async (password) => {
  await useKey(await prove(password), password);
  await syncNow();
});
async function useKey(user, password) {
  const fk = await passwordKey(password, user.uid);
  await running?.catch(() => {});
  A.setInfo({ fk, ask: false });
  A.updateSync((s) => { delete s.idx[FK]; s.cursor = null; });
}

// ---------- Abmelden. Die Freunde gehören zum Konto und gehen mit, die Rezepte bleiben auf Wunsch.
export async function signOut(removeAll = false) {
  if (removeAll && A.info()?.hold) throw new Error('choose');
  if (!A.info()?.fk && A.sync()?.dirty[FK]) throw new Error('confirm'); // sonst ginge die Freundesliste verloren
  await syncNow().catch((ex) => { if (removeAll || A.sync()?.dirty[FK]) throw ex; });
  if (removeAll && A.pending()) throw new Error('changed');
  if (!auth) ({ F, fs, auth } = await firebase());
  const held = !!A.info()?.hold; // noch nicht entschieden: Die Liste gehört weiter diesem Gerät
  await Friends.reset();
  A.setInfo(null);
  if (removeAll) {
    A.clearSync();
    await DB.clearAll();
    Books.saveBooks([], { quiet: true });
    saveShopping([]);
  }
  // Eine frühere Gast-Liste dieses Geräts kommt wieder zum Vorschein
  if (!held) Friends.replaceState(Friends.unarchive());
  await F.signOut(auth).catch(() => {});
  A.emit({ data: true });
  Friends.emit();
}

export const deleteAccount = guarded(async (password) => {
  if (A.info()?.hold) throw new Error('choose');
  const user = await prove(password);
  deleting = true;
  try {
    await running?.catch(() => {});
    if (Friends.load().account) await Friends.deleteAll().catch((ex) => { if (ex.message !== 'moved') throw ex; });
    const { locked } = A.info();
    if (locked) await Friends.wipeAccount(locked.acc).catch((ex) => { if (ex?.code !== 'permission-denied') throw ex; });
    for (const name of ['images', 'items']) {
      for (;;) {
        const { docs } = await step(F.getDocsFromServer(F.query(F.collection(fs, 'users', user.uid, name), F.limit(200))));
        if (!docs.length) break;
        await commit(docs.map((d) => ['delete', d.ref]));
      }
    }
    await step(user.delete());
  } catch (ex) {
    // Halb gelöscht: Der Merkzettel stimmt nicht mehr, also beim nächsten Mal alles neu sichern
    A.clearSync();
    A.startSync(user.uid);
    throw ex;
  } finally { deleting = false; }
  await Friends.reset();
  Friends.replaceState(Friends.unarchive());
  A.clearSync();
  A.setInfo(null);
  A.emit();
  Friends.emit();
});

// ---------- Was auf dem Gerät liegt
const item = (key) => F.doc(fs, 'users', A.info().uid, 'items', key);
const image = (key) => F.doc(fs, 'users', A.info().uid, 'images', key);
async function commit(ops) {
  const b = F.writeBatch(fs);
  for (const [kind, r, data] of ops) { if (kind === 'delete') b.delete(r); else b[kind](r, data); }
  await step(b.commit(), 60000);
}

const shopping = () => { try { const l = JSON.parse(localStorage.getItem(SHOPPING) || '[]'); return Array.isArray(l) ? l : []; } catch { return []; } };
const saveShopping = (l) => localStorage.setItem(SHOPPING, JSON.stringify(l));

const stable = (v) => (Array.isArray(v) ? `[${v.map(stable).join()}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join()}}`
    : JSON.stringify(v) ?? 'null');
function hash(v) {
  const s = stable(v);
  let a = 0xdeadbeef; let b = 0x41c6ce57;
  for (let i = 0; i < s.length; i += 1) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${(b >>> 0).toString(36)}${(a >>> 0).toString(36)}${s.length.toString(36)}`;
}
// Zwei Geräte mit verschiedener Sprache zeigen dasselbe Rezept anders an. Das ist keine Änderung,
// deshalb wird immer dieselbe Sprachfassung verglichen.
function sameLang(x, apply) {
  const langs = Object.keys(x.i18n || {}).sort();
  return langs.length > 1 ? apply(x, langs[0])[apply === AI.applyBookTranslation ? 'book' : 'recipe'] : x;
}
const KINDS = {
  r: { data: ({ isNew, aiTodo, ...r }) => r, hash: (r) => hash(sameLang(r, AI.applyRecipeTranslation)) },
  b: { data: (b) => b, hash: (b) => hash(sameLang(b, AI.applyBookTranslation)) },
  s: { data: (s) => s, hash },
  f: { data: (f) => f, hash: (f) => hash({ ...f, account: { ...f.account, uid: '' } }) },
};
async function collect() {
  const out = new Map();
  const add = (kind, id, raw, photo = '') => {
    const data = KINDS[kind].data(raw);
    out.set(A.keyOf(kind, id), { kind, id, data, raw, photo, h: KINDS[kind].hash(data) });
  };
  for (const r of await DB.allRecipes()) add('r', r.id, r, r.imageId || '');
  for (const b of Books.getBooks()) add('b', b.id, b);
  for (const s of shopping()) if (s?.id) add('s', s.id, s);
  const friends = Friends.exportState();
  if (friends) add('f', 'box', friends);
  return out;
}
const idOf = (key) => decodeURIComponent(key.slice(2));

// ---------- Abgleichen. Es läuft immer nur einer, weitere Wünsche werden danach erledigt.
let running = null;
let again = false;
export function syncNow() {
  if (running) { again = true; return running; }
  running = (async () => {
    try {
      do { again = false; await run(); } while (again);
      if (A.signedIn()) A.setInfo({ lastOk: Date.now(), problem: '' });
    } catch (ex) {
      const e = explain(ex);
      if (A.signedIn()) A.setInfo({ problem: e.message });
      if (e.message === 'login') await Friends.reset().catch(() => {}); // sonst liefe die alte Verbindung weiter
      throw e;
    } finally {
      running = null;
      A.setProgress(null);
      A.emit();
    }
  })();
  return running;
}
async function run() {
  if (!A.signedIn() || deleting) return;
  await open();
  const user = await mine();
  if (!A.sync()) A.startSync(user.uid);
  // Merkzettel aus der Zeit von f_me: einmal alles neu lesen
  if (!A.sync().fbox) A.updateSync((s) => {
    s.fbox = 1;
    if (s.dirty[OLD_FK]) s.dirty[FK] = s.dirty[OLD_FK];
    delete s.dirty[OLD_FK];
    delete s.idx[FK];
    s.cursor = null;
  });
  if (!A.info().fk && Friends.load().account && !A.info().ask) A.setInfo({ ask: true });
  // Gibt es das Konto noch? Nach dem Löschen auf einem anderen Gerät wäre die Anmeldung hier sonst bis zu
  // einer Stunde gültig, und es würde in ein gelöschtes Konto gesichert.
  await step(user.reload()).catch((ex) => { throw /^auth\/(user-|invalid-user|requires)/.test(ex?.code) ? new Error('login') : ex; });
  for (let tries = 0; ; tries += 1) {
    await pull();
    try { await push(); break; } catch (ex) {
      // Ein anderes Gerät war schneller: neu holen und noch einmal
      if (ex?.code !== 'permission-denied' || tries >= 2) throw ex;
      A.updateSync((s) => { s.cursor = null; });
    }
  }
  await findLost();
  await fetchImages();
  await purge();
}

// ---------- Holen
async function pull() {
  const s0 = A.sync();
  const col = F.collection(fs, 'users', A.info().uid, 'items');
  const from = s0.cursor ? [F.where('at', '>', new F.Timestamp(...s0.cursor))] : [];
  let last = null;
  let changed = false;
  let done = 0;
  for (;;) {
    const { docs } = await step(F.getDocsFromServer(F.query(col, ...from, F.orderBy('at'), ...(last ? [F.startAfter(last)] : []), F.limit(100))), 60000);
    const local = await collect();
    for (const d of docs) if (await apply(d.id, d.data(), local)) changed = true;
    done += docs.length;
    if (docs.length) last = docs[docs.length - 1];
    if (docs.length < 100) break;
    A.setProgress({ phase: 'down', done, total: 0 });
  }
  // Erst wenn alles da ist, gilt der neue Stand
  if (last) { const at = last.data().at; A.updateSync((s) => { s.cursor = [at.seconds, at.nanoseconds]; }); }
  if (changed) A.emit({ data: true });
}

const photoIds = (r) => [r?.imageId, ...(r?.source?.pageIds || [])].filter(Boolean);
// Steht wirklich etwas anderes im Rezept, oder fehlt nur eine Übersetzung?
const gist = (r) => {
  const x = sameLang(r, AI.applyRecipeTranslation);
  const s = (v) => String(v ?? '').trim();
  return stable([s(x.title), x.servings, (x.ingredients || []).map((i) => [i.amount || 0, s(i.unit), s(i.name), s(i.note), ...(i.amountMax ? [i.amountMax] : [])]), (x.steps || []).map((y) => s(y.text)), ...(x.tips?.length ? [x.tips.map(s)] : [])]);
};
async function apply(key, d, local) {
  const kind = key[0];
  if (kind === 'o' && d.d && !d.del && (await unpack(d.d.toUint8Array())).account) A.updateSync((x) => { (x.oplain ??= {})[key] = 1; });
  if (!KINDS[kind]) return false;
  if (key === OLD_FK) return applyOldFriends(d, local.get(FK));
  const s = A.sync();
  const I = s.idx[key];
  const L = local.get(key);
  const data = d.d ? await unpack(d.d.toUint8Array()) : null;
  const settle = (entry) => A.updateSync((x) => { x.idx[key] = entry; delete x.dirty[key]; delete x.gone[key]; });

  if (d.del) {
    const ph = I?.ph || s.ph?.[key] || (kind === 'r' ? photoIds(L?.data) : []);
    if (L && (s.dirty[key] || 0) > d.m) { A.updateSync((x) => { x.idx[key] = { h: '', m: d.m, iv: I?.iv }; }); return false; }
    if (L) await removeLocal(kind, idOf(key));
    settle({ del: 1, m: d.m, t: d.d ? 1 : 0, ph });
    return !!L;
  }
  if (!data) return false;
  if (kind === 'f') {
    const list = await openBox(data);
    return list ? applyFriends(key, d, list, L, I) : lockedFriends(d, data, L);
  }

  const h = KINDS[kind].hash(data);
  const entry = { h, m: d.m, iv: d.iv || 0, ...(d.iv && d.iv !== I?.iv ? { wi: 1 } : {}), ...(I?.wi ? { wi: 1 } : {}) };
  if (L && L.h === h) {
    // Gleicher Inhalt. Ein eigenes Bild bleibt, wenn der Server denselben Stand hat oder dieses Gerät ihn noch nicht kannte
    if (!I && L.photo && await DB.getPhoto(L.photo)) { delete entry.wi; if (!d.iv) delete entry.iv; }
    settle(entry);
    return false;
  }
  if (s.gone[key] > d.m) { A.updateSync((x) => { x.idx[key] = entry; }); return false; }
  const edited = L && L.h !== I?.h;
  if (edited && s.dirty[key] > d.m) { A.updateSync((x) => { x.idx[key] = { h: '', m: d.m, iv: I?.iv ?? d.iv }; }); return false; }
  // Zwei Fassungen, und niemand weiß, welche neuer ist: beide behalten
  if (!I && L && kind === 'r' && !s.dirty[key] && gist(L.data) !== gist(data)) await keepCopy(L);
  await putLocal(kind, data, L);
  settle(entry);
  return true;
}
async function keepCopy(L) {
  const id = crypto.randomUUID();
  const copy = { ...L.raw, id, title: `${L.raw.title} (2)` };
  delete copy.i18n;
  const blob = L.photo && await DB.getPhoto(L.photo);
  if (blob) { copy.imageId = `${id}-img`; await DB.putPhoto(copy.imageId, blob); }
  await DB.putRecipe(copy);
}
async function putLocal(kind, data, L) {
  if (kind === 'r') {
    const hit = AI.applyRecipeTranslation(data, I18n.getLang());
    await DB.putRecipe({ ...(hit.changed ? hit.recipe : data), ...(L?.raw.isNew ? { isNew: true } : {}) }, { quiet: true });
  } else if (kind === 'b') {
    const list = Books.getBooks();
    const i = list.findIndex((b) => b.id === data.id);
    const hit = data.mode === 'auto' && !data.customTitle ? { changed: false } : AI.applyBookTranslation(data, I18n.getLang());
    const next = hit.changed ? hit.book : data;
    if (i >= 0) list[i] = next; else list.push(next);
    Books.saveBooks(list, { quiet: true });
  } else if (kind === 's') {
    const list = shopping();
    const i = list.findIndex((x) => x.id === data.id);
    if (i >= 0) list[i] = data; else list.push(data);
    saveShopping(list);
  }
}
async function removeLocal(kind, id) {
  if (kind === 'r') await DB.deleteRecipe(id, { quiet: true });
  else if (kind === 'b') Books.saveBooks(Books.getBooks().filter((b) => b.id !== id), { quiet: true });
  else if (kind === 's') saveShopping(shopping().filter((x) => x.id !== id));
}

// ---------- Freunde: Es gibt nur eine Liste je Konto, weil dahinter ein Schlüssel steckt
const friendCount = (f) => (f?.friends || []).filter((x) => !x.lost).length;
// Verschließen und Öffnen. Ohne Passwort-Schlüssel oder nach „Passwort vergessen“ lässt sich der Inhalt nicht lesen.
const boxAad = () => `konto-freunde|${A.info().uid}`;
async function closeBox(list) {
  const sealed = await seal(await boxKey(A.info().fk), list, boxAad());
  return { v: 1, acc: list.account.id, box: b64(sealed) };
}
async function openBox(data) {
  if (!data.box) return data.account ? null : { account: null };
  if (!A.info().fk) return null;
  try { return await unseal(await boxKey(A.info().fk), unb64(data.box), boxAad()); } catch { return null; }
}
function lockedFriends(d, data, L) {
  if (!A.info().fk) { A.setInfo({ ask: true }); return false; }
  A.updateSync((x) => { x.idx[FK] = { h: '', m: d.m }; });
  // Dieses Gerät kennt die Liste selbst und verschließt sie beim Sichern neu. Sonst bleibt sie liegen, bis ein anderes
  // eigenes Gerät das tut oder hier neue Freunde dazukommen.
  if (data.acc && L?.data.account.id !== data.acc) A.setInfo({ locked: { m: d.m, acc: data.acc } });
  return false;
}
// Unverschlüsselte Liste einer App-Version bis 0.19.7: übernehmen, beim Sichern wird sie durch f_box ersetzt
async function applyOldFriends(d, L) {
  const s = A.sync();
  const I = s.idx[OLD_FK];
  A.updateSync((x) => { delete x.idx[OLD_FK]; delete x.dirty[OLD_FK]; delete x.gone[OLD_FK]; x.oldf = 1; });
  const data = d.d && !d.del ? await unpack(d.d.toUint8Array()) : null;
  if (!data?.account) return false;
  if (!s.idx[FK]) return applyFriends(FK, d, data, L, I, true);
  if (L?.data.account.id === data.account.id) Friends.mergeState(data);
  return false;
}
async function applyFriends(key, d, data, L, I, old = false) {
  const s = A.sync();
  if (A.info().locked) A.setInfo({ locked: null });
  const settle = (v) => A.updateSync((x) => { const now = old ? '' : v; x.idx[key] = { h: now, m: d.m }; if (now) { delete x.dirty[key]; delete x.gone[key]; } });
  const h = data.account ? KINDS.f.hash(data) : 'leer';
  if (!L) {
    if (s.dirty[key] > d.m) { settle(''); return false; } // hier gerade gelöscht
    if (data.account) await takeFriends(data);
    settle(h);
    return !!data.account;
  }
  if (L.h === h) { settle(h); return false; }
  if (!data.account) { // auf einem anderen Gerät alles gelöscht
    if (s.dirty[key] > d.m) { settle(''); return false; }
    await takeFriends(null);
    settle(h);
    return true;
  }
  if (data.account.id === L.data.account.id) {
    if (I && L.h !== I.h) { Friends.mergeState(data); settle(''); } else { await takeFriends(data); settle(h); }
    return true;
  }
  if (!friendCount(L.data)) { Friends.archive(); await takeFriends(data); settle(h); return true; }
  if (!friendCount(data)) { settle(''); return false; }
  A.setInfo({ hold: { account: friendCount(data), phone: friendCount(L.data) } });
  return false;
}
async function takeFriends(data) {
  await Friends.reset();
  Friends.replaceState(data);
  Friends.start().catch(() => {});
  Friends.emit();
}
export const chooseFriends = guarded(async (which) => {
  await mine();
  await running?.catch(() => {});
  const key = FK;
  let snap = await step(F.getDocFromServer(item(key)));
  const old = !snap.exists();
  if (old) snap = await step(F.getDocFromServer(item(OLD_FK)));
  const d = snap.data();
  if (!d?.d) throw new Error('error');
  const raw = await unpack(d.d.toUint8Array());
  const data = old ? raw : await openBox(raw);
  if (!data) throw new Error('confirm');
  if (which === 'account') {
    Friends.archive();
    A.setInfo({ hold: false });
    await takeFriends(data);
    A.updateSync((s) => { s.idx[key] = { h: old ? '' : KINDS.f.hash(data), m: d.m }; delete s.dirty[key]; });
  } else {
    // Die Liste aus dem Konto geht nicht verloren, sie liegt daneben
    const copy = old && A.info().fk && data.account ? F.Bytes.fromUint8Array(await pack(await closeBox(data))) : d.d;
    await commit([['set', item(A.keyOf('o', String(d.m))), { d: copy, m: d.m, at: F.serverTimestamp(), del: false }]]);
    A.setInfo({ hold: false });
    A.updateSync((s) => { s.idx[key] = { h: '', m: d.m }; });
    Friends.start().catch(() => {});
  }
  A.emit();
  Friends.emit();
  syncNow().catch(() => {});
});

// ---------- Sichern
async function encodeImage(blob) {
  let out = blob;
  if (out.size > 300000 || !/^image\/(jpeg|webp|png)$/.test(out.type)) out = await Img.shrink(blob, 1100, null, 0.78);
  if (out.size > MAX_DOC) out = await Img.shrink(blob, 800, null, 0.6);
  if (out.size > MAX_DOC) throw new Error('too_big');
  return F.Bytes.fromUint8Array(new Uint8Array(await out.arrayBuffer()));
}
async function push() {
  const local = await collect();
  const s = A.sync();
  const hold = A.info().hold;
  const work = [];
  for (const [key, x] of local) {
    if (x.kind === 'f' && (hold || !A.info().fk)) continue;
    const I = s.idx[key];
    const blob = x.photo && (s.photo[x.photo] || !I || I.del || I.iv === undefined) ? await DB.getPhoto(x.photo) : null;
    if (I && !I.del && I.h === x.h && !blob && !(x.kind === 'f' && s.oldf)) {
      if (s.dirty[key]) A.updateSync((y) => { if (y.dirty[key] === s.dirty[key]) delete y.dirty[key]; });
      continue;
    }
    work.push({ key, ...x, I, hasPhoto: !!blob });
  }
  const recipes = work.filter((x) => x.kind === 'r');
  const small = work.filter((x) => x.kind !== 'r');
  for (let i = 0; i < small.length; i += 50) await save(small.slice(i, i + 50));

  let done = 0;
  let bad = null;
  if (recipes.length > 1) A.setProgress({ phase: 'up', done, total: recipes.length });
  const queue = [...recipes];
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length && !bad) {
      try { await save([queue.shift()]); } catch (ex) { bad = ex; }
      done += 1;
      if (recipes.length > 1) A.setProgress({ phase: 'up', done, total: recipes.length });
    }
  }));
  if (bad) throw bad;

  // Hier ausdrücklich Gelöschtes
  for (const [key, when] of Object.entries(A.sync().gone)) {
    const I = A.sync().idx[key];
    const forget = (entry) => A.updateSync((x) => { if (entry) x.idx[key] = entry; if (x.gone[key] === when) { delete x.gone[key]; if (x.ph) delete x.ph[key]; } });
    if (local.has(key)) { forget(); continue; }
    if (!I || I.del) { // war nie gesichert
      if (!I) for (const id of A.sync().ph?.[key] || []) await DB.deletePhoto(id);
      forget();
      continue;
    }
    const m = Math.max(when, I.m + 1);
    const keeps = key[0] === 'r' || key[0] === 'b';
    await commit([keeps ? ['update', item(key), { del: true, m, at: F.serverTimestamp() }] : ['set', item(key), { del: true, m, at: F.serverTimestamp() }]]);
    forget({ del: 1, m, t: keeps ? 1 : 0, ph: A.sync().ph?.[key] || [] });
  }
  // Freunde auf diesem Gerät gelöscht
  const fk = FK;
  const fi = A.sync().idx[fk] || (A.sync().oldf ? { m: 0 } : null);
  if (!hold && !local.has(fk) && fi && fi.h !== 'leer' && A.sync().dirty[fk] && !A.info().locked) {
    const m = Math.max(Date.now(), fi.m + 1);
    await commit([['set', item(fk), { d: F.Bytes.fromUint8Array(await pack({ account: null })), m, at: F.serverTimestamp(), del: false }], ['delete', item(OLD_FK)]]);
    A.updateSync((x) => { x.idx[fk] = { h: 'leer', m }; delete x.dirty[fk]; delete x.oldf; });
  }
  // Früher abgelöste Listen nachträglich verschließen
  for (const key of A.info().fk ? Object.keys(A.sync().oplain || {}) : []) {
    const d = (await step(F.getDocFromServer(item(key)))).data();
    const list = d?.d && await unpack(d.d.toUint8Array());
    if (list?.account) await commit([['set', item(key), { d: F.Bytes.fromUint8Array(await pack(await closeBox(list))), m: d.m, at: F.serverTimestamp(), del: false }]]);
    A.updateSync((x) => { delete x.oplain[key]; });
  }
}

async function save(list) {
  const now = Date.now();
  const s = A.sync();
  const ops = [];
  const after = [];
  for (const x of list) {
    const { key, I } = x;
    const m = Math.max(s.dirty[key] || now, (I?.m || 0) + 1);
    let iv = I?.iv || 0;
    const stamp = s.photo[x.photo];
    if (x.hasPhoto) {
      try {
        ops.push(['set', image(key), { d: await encodeImage(await DB.getPhoto(x.photo)), at: F.serverTimestamp() }]);
        iv = Math.max(stamp || now, iv + 1);
      } catch (ex) { console.warn('Bild nicht gesichert', ex?.message); }
    }
    const d = await pack(x.kind === 'f' ? await closeBox(x.data) : x.data);
    if (x.kind === 'f') {
      const { locked } = A.info();
      const before = locked && (await step(F.getDocFromServer(item(FK)))).data();
      if (before?.d) ops.push(['set', item(A.keyOf('o', String(before.m))), { d: before.d, m: before.m, at: F.serverTimestamp(), del: false }]);
      if (s.oldf) ops.push(['delete', item(OLD_FK)]);
      after.push((y) => { delete y.oldf; });
      if (locked) after.push(() => A.setInfo({ locked: null }));
    }
    if (d.length > MAX_DOC) throw new Error('too_big');
    ops.push(['set', item(key), { d: F.Bytes.fromUint8Array(d), m, at: F.serverTimestamp(), del: false, ...(x.kind === 'r' ? { iv } : {}) }]);
    after.push((y) => {
      y.idx[key] = { h: x.h, m, ...(x.kind === 'r' ? { iv, ...(I?.wi && !x.hasPhoto ? { wi: 1 } : {}) } : {}) };
      if (!y.dirty[key] || y.dirty[key] <= m) delete y.dirty[key];
      if (x.photo && y.photo[x.photo] === stamp) delete y.photo[x.photo];
    });
  }
  await commit(ops);
  A.updateSync((y) => after.forEach((fn) => fn(y)));
}

// Auf dem Server vorhanden, hier weder da noch gelöscht (zum Beispiel Speicher vom Browser geleert): zurückholen
async function findLost() {
  const local = await collect();
  const s = A.sync();
  let found = false;
  for (const [key, I] of Object.entries(s.idx)) {
    if (I.del || s.gone[key] || local.has(key) || key[0] === 'f' || key[0] === 'o') continue;
    const snap = await step(F.getDocFromServer(item(key)));
    if (!snap.exists()) { A.updateSync((x) => { delete x.idx[key]; }); continue; }
    A.updateSync((x) => { delete x.idx[key]; });
    if (await apply(key, snap.data(), local)) found = true;
  }
  if (found) A.emit({ data: true });
}

async function fetchImages() {
  const s = A.sync();
  const want = [];
  for (const r of await DB.allRecipes()) {
    const I = s.idx[A.keyOf('r', r.id)];
    if (!r.imageId || !I || s.photo[r.imageId]) continue;
    if (I.wi || (I.iv && !(await DB.getPhoto(r.imageId)))) want.push(r);
  }
  if (!want.length) return;
  let done = 0;
  const total = want.length;
  let bad = null;
  const photos = [];
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (want.length && !bad) {
      const r = want.shift();
      const key = A.keyOf('r', r.id);
      try {
        const snap = await step(F.getDocFromServer(image(key)), 60000);
        if (snap.exists()) {
          const bytes = snap.data().d.toUint8Array();
          const type = bytes[0] === 0x89 ? 'image/png' : bytes[0] === 0x52 ? 'image/webp' : 'image/jpeg';
          await DB.putPhoto(r.imageId, new Blob([bytes], { type }), { quiet: true });
          photos.push(r.imageId);
        }
        A.updateSync((x) => { const I = x.idx[key]; if (I) { delete I.wi; if (!snap.exists()) I.iv = 0; } });
      } catch (ex) { bad = ex; }
      done += 1;
      A.setProgress({ phase: 'down', done, total });
    }
  }));
  if (photos.length) A.emit({ data: true, photos });
  if (bad) throw bad;
}

// ---------- Papierkorb
async function purge() {
  const now = Date.now();
  for (const [key, I] of Object.entries(A.sync().idx)) {
    if (!I.del) continue;
    if (I.t && I.m < now - TRASH_DAYS * DAY) {
      await commit([['set', item(key), { del: true, m: I.m, at: F.serverTimestamp() }], ['delete', image(key)]]);
      A.updateSync((s) => { if (s.idx[key]) s.idx[key].t = 0; });
    }
    if (I.ph && (!I.t || I.m < now - TRASH_DAYS * DAY)) {
      for (const id of I.ph) await DB.deletePhoto(id);
      A.updateSync((s) => { if (s.idx[key]) delete s.idx[key].ph; });
    }
    if (I.m < now - FORGET_DAYS * DAY) {
      await commit([['delete', item(key)]]);
      A.updateSync((s) => { delete s.idx[key]; });
    }
  }
}
export const trash = guarded(async () => {
  await mine();
  const keys = Object.entries(A.sync().idx).filter(([k, I]) => I.t && /^[rb]_/.test(k)).sort((a, b) => b[1].m - a[1].m);
  const out = await Promise.all(keys.map(async ([key, I]) => {
    const snap = await step(F.getDocFromServer(item(key)));
    const d = snap.data();
    if (!d?.del || !d.d) return null;
    const x = await unpack(d.d.toUint8Array());
    return { key, kind: key[0] === 'b' ? 'book' : 'recipe', title: x.title || '?', days: Math.max(1, Math.ceil((I.m + TRASH_DAYS * DAY - Date.now()) / DAY)) };
  }));
  return out.filter(Boolean);
});
export const restore = guarded(async (key) => {
  await mine();
  await running?.catch(() => {});
  const snap = await step(F.getDocFromServer(item(key)));
  const d = snap.data();
  if (!d?.d) throw new Error('error');
  await putLocal(key[0], await unpack(d.d.toUint8Array()), null);
  A.updateSync((s) => { s.idx[key] = { h: '', m: d.m, iv: d.iv || 0 }; s.dirty[key] = Math.max(Date.now(), d.m + 1); delete s.gone[key]; });
  A.emit({ data: true });
  syncNow().catch(() => {});
});
