// Konto und Sicherung: was davon auf dem Gerät gemerkt wird. Alles mit Server liegt in account-net.js
// und wird erst geladen, wenn jemand ein Konto hat oder anlegt.
//
// culina.account  Wer ist angemeldet, wann war die letzte Sicherung
// culina.sync     Merkzettel je Eintrag (idx), geänderte (dirty), gelöschte (gone) und neue Bilder (photo)
// Schlüssel eines Eintrags: r_ Rezept, b_ Kochbuch, s_ Einkauf, f_box Freunde (verschlüsselt). Gelöscht wird auf dem Server nur,
// was hier ausdrücklich gelöscht wurde. Fehlt etwas aus einem anderen Grund, wird es wiederhergestellt.

const ACCOUNT = 'culina.account';
const SYNC = 'culina.sync';
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const write = (k, v) => { try { if (v) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k); return true; } catch { return false; } };

// { uid, email, lastOk, problem, hold, fk, ask, locked }
// fk: Schlüssel aus dem Passwort für die Freundesliste · ask: dafür fehlt hier noch das Passwort
// locked: Die Liste im Konto ist noch mit einem alten Passwort verschlossen { m, acc }
export const info = () => read(ACCOUNT);
export const signedIn = () => !!info()?.uid;
export const needsPassword = () => { const a = info(); return !!a?.uid && !a.fk && !!a.ask && a.problem !== 'login'; };
export function setInfo(patch) {
  const next = patch && { ...info(), ...patch };
  write(ACCOUNT, next);
  return next;
}

const emptySync = (owner) => ({ owner, cursor: null, idx: {}, dirty: {}, gone: {}, ph: {}, photo: {} });
export const sync = () => read(SYNC);
export function updateSync(fn) {
  const s = sync();
  if (!s) return undefined;
  const out = fn(s);
  write(SYNC, s);
  return out;
}
// Derselbe Besitzer wie zuletzt: Merkzettel weiterbenutzen, aber alles einmal neu vom Server lesen
export function startSync(owner) {
  const s = sync();
  write(SYNC, s?.owner === owner ? { ...s, cursor: null } : emptySync(owner));
}
export const clearSync = () => write(SYNC, null);

export const keyOf = (kind, id) => `${kind}_${encodeURIComponent(id)}`;

// ---------- Änderungen merken. Läuft auch abgemeldet weiter, solange es einen Merkzettel gibt.
export function touch(kind, ids) {
  if (kind === 'f' && !signedIn()) return; // Freunde eines Gastes gehören keinem Konto
  updateSync((s) => {
    for (const id of [ids].flat()) {
      const k = keyOf(kind, id);
      s.dirty[k] = Math.max(Date.now(), (s.idx[k]?.m || 0) + 1);
      delete s.gone[k];
    }
  });
  schedule();
}
// photos: Bilder eines gelöschten Rezepts. Sie bleiben, solange es im Papierkorb liegt.
export function gone(kind, ids, photos = []) {
  updateSync((s) => {
    for (const id of [ids].flat()) {
      const k = keyOf(kind, id);
      s.gone[k] = Math.max(Date.now(), (s.idx[k]?.m || 0) + 1);
      if (photos.length) (s.ph ??= {})[k] = photos;
      delete s.dirty[k];
    }
  });
  schedule();
}
export function photoChanged(id) {
  updateSync((s) => { s.photo[id] = Date.now(); });
  schedule();
}
// Liste vorher und nachher vergleichen (Kochbücher, Einkaufsliste)
export function listChanged(kind, before, after) {
  if (!sync()) return;
  const old = new Map(before.map((x) => [x.id, JSON.stringify(x)]));
  const changed = after.filter((x) => old.get(x.id) !== JSON.stringify(x)).map((x) => x.id);
  const now = new Set(after.map((x) => x.id));
  const missing = [...old.keys()].filter((id) => !now.has(id));
  if (changed.length) touch(kind, changed);
  if (missing.length) gone(kind, missing);
}

// ---------- Server-Aktionen
const listeners = new Set();
export const onChange = (fn) => { listeners.add(fn); };
export const emit = (what = {}) => listeners.forEach((fn) => fn(what));
// Läuft gerade etwas? { phase: 'up' | 'down', done, total }
let progress = null;
export const getProgress = () => progress;
export function setProgress(p) { progress = p; emit({ progress: true }); }

async function net() {
  try { return await import('./account-net.js'); } catch { throw new Error('net'); }
}
const action = (name) => async (...args) => (await net())[name](...args);
export const register = action('register'); // (E-Mail, Passwort)
export const signIn = action('signIn'); // (E-Mail, Passwort)
export const resetPassword = action('resetPassword'); // (E-Mail)
export const changePassword = action('changePassword'); // (alt, neu)
export const confirmPassword = action('confirmPassword'); // (Passwort)
export const signOut = action('signOut'); // (true = Rezepte vom Gerät entfernen)
export const deleteAccount = action('deleteAccount'); // (Passwort)
export const chooseFriends = action('chooseFriends'); // ('account' | 'phone')
export const trash = action('trash'); // → [{ key, title, kind, days }]
export const restore = action('restore'); // (key)
export const syncNow = action('syncNow');

// Kurz nach der letzten Änderung sichern, nicht bei jedem Tastendruck
let timer = 0;
function schedule() {
  if (!signedIn()) return;
  clearTimeout(timer);
  timer = setTimeout(() => syncNow().catch(() => {}), 4000);
}
// Was noch nicht gesichert ist
export const pending = () => { const s = sync(); return s ? Object.keys(s.dirty).length + Object.keys(s.gone).length : 0; };
export const trashCount = () => Object.entries(sync()?.idx || {}).filter(([k, x]) => x.t && /^[rb]_/.test(k)).length;
