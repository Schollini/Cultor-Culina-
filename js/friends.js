// Freunde: gespeicherter Stand auf dem Gerät. Alles, was den Server braucht, liegt in friends-net.js
// und wird erst geladen, wenn jemand die Freunde wirklich benutzt.

import { touch } from './account.js';

const STORE = 'culina.friends';
const OLD = 'culina.friends.old';
const COLORS = ['#B83B24', '#556B43', '#4E6A84', '#8A5A2B', '#6A3550', '#4B7A69'];
const LISTS = ['friends', 'requests', 'inbox', 'sent', 'blocked', 'invites', 'uploads'];

// account: { id, uid, recovery, pub, priv }. Wer das hat, ist dieses Konto, deshalb nie anzeigen oder verschicken.
const empty = () => ({ name: '', account: null, moved: false, ...Object.fromEntries(LISTS.map((k) => [k, []])) });
const validAccount = (a) => !!a && /^[0-9a-f]{32}$/.test(a.id) && /^[0-9a-f]{64}$/.test(a.recovery) && typeof a.pub === 'string' && typeof a.priv?.d === 'string';

function clean(s) {
  const out = empty();
  if (!s || typeof s !== 'object') return out;
  if (typeof s.name === 'string') out.name = s.name.slice(0, 30);
  if (validAccount(s.account)) out.account = s.account;
  out.moved = !!s.moved;
  for (const k of LISTS) if (Array.isArray(s[k])) out[k] = s[k].filter((x) => x && typeof x === 'object' && typeof x.id === 'string');
  return out;
}

export function load() {
  try { return clean(JSON.parse(localStorage.getItem(STORE) || 'null')); } catch { return empty(); }
}
export function save(state, { quiet = false } = {}) {
  const before = quiet ? '' : JSON.stringify(exportState());
  localStorage.setItem(STORE, JSON.stringify(state));
  if (!quiet && JSON.stringify(exportState()) !== before) touch('f', 'box');
}
export function update(fn) { const s = load(); const out = fn(s); save(s); return out; }

export const hasNews = () => { const s = load(); return !!(s.inbox.length || s.requests.length); };
// An diese Freunde kann gerade etwas geschickt werden
export const reachable = () => load().friends.filter((f) => !f.pending && !f.lost);

export function colorFor(id) {
  let h = 0;
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}

// Einladungscode: 8 Zeichen ohne verwechselbare (0/O, 1/I/L). Auch ein ganzer Einladungslink ist erlaubt.
export function cleanCode(v) {
  const text = String(v || '');
  const link = text.match(/einladen\/([A-Za-z0-9]{8})(?![A-Za-z0-9])/);
  const c = (link ? link[1] : text).toUpperCase().replace(/[\s-]/g, '');
  return /^[A-HJKMNP-Z2-9]{8}$/.test(c) ? c : '';
}
export const formatCode = (c) => `${c.slice(0, 4)} ${c.slice(4)}`;

export const setName = (name) => update((s) => { s.name = String(name || '').trim().slice(0, 30); });
export function rename(id, name) {
  const n = String(name || '').trim().slice(0, 30);
  if (n) update((s) => { const f = s.friends.find((x) => x.id === id); if (f) f.name = n; });
}

// ---------- Sicherungsdatei: Konto und Freunde, damit sie auf ein neues Handy mitkommen
export function exportState() {
  const { name, account, friends, blocked, sent, invites } = load();
  return account ? { name, account, friends, blocked, sent, invites } : null;
}
export const canImport = (raw) => {
  const a = clean(raw).account;
  const mine = load();
  return !!a && a.id !== mine.account?.id && !mine.friends.length;
};
export const importState = (raw) => save({ ...clean(raw), moved: false });

// ---------- Server-Aktionen
const listeners = new Set();
export const onChange = (fn) => { listeners.add(fn); };
export const emit = (info) => listeners.forEach((fn) => fn(info));

// ---------- Sicherung im Konto
// Eine abgelöste Freundesliste bleibt samt Schlüssel auf dem Gerät aufgehoben
export function archive() {
  const s = exportState();
  if (!s) return;
  let old = [];
  try { old = JSON.parse(localStorage.getItem(OLD) || '[]'); } catch { /* leer */ }
  localStorage.setItem(OLD, JSON.stringify([...old.filter((x) => x.account?.id !== s.account.id), s]));
}
export function unarchive() {
  let old = [];
  try { old = JSON.parse(localStorage.getItem(OLD) || '[]'); } catch { /* leer */ }
  const last = old.pop() || null;
  if (old.length) localStorage.setItem(OLD, JSON.stringify(old)); else localStorage.removeItem(OLD);
  return last;
}
// uid leer: Beim nächsten Verbinden holt sich dieses Gerät das Freunde-Konto mit dem Umzugs-Geheimnis
export function replaceState(raw) {
  const next = clean(raw);
  const mine = load();
  if (next.account && mine.account?.id === next.account.id) {
    next.account.uid = mine.account.uid;
    for (const k of ['inbox', 'requests', 'uploads']) next[k] = mine[k];
  } else if (next.account) next.account.uid = '';
  save(next, { quiet: true });
}
// Beide Geräte haben gleichzeitig etwas geändert: nichts wegwerfen
export function mergeState(raw) {
  const other = clean(raw);
  update((s) => { for (const k of ['friends', 'blocked', 'sent', 'invites']) s[k] = [...s[k], ...other[k].filter((x) => !s[k].some((y) => y.id === x.id))]; });
}
// Verbindung trennen, ohne dafür Firebase zu laden
let loaded = false;
export async function reset() { if (loaded) (await net()).disconnect(); }

async function net() {
  loaded = true;
  try { return await import('./friends-net.js'); } catch { throw new Error('net'); }
}
const action = (name) => async (...args) => (await net())[name](...args);

// Nur verbinden, wenn die Freunde schon benutzt werden
export async function start() {
  if (load().account) await (await net()).refresh();
}
export const createInvite = action('createInvite'); // (neu) → { code, url }
export const lookupCode = action('lookupCode'); // (code) → { id, name, … }
export const requestFriend = action('requestFriend'); // (Ergebnis von lookupCode)
export const accept = action('accept'); // (id)
export const decline = action('decline'); // (id)
export const remove = action('remove'); // (id, blockieren)
export const unblock = action('unblock'); // (id)
export const send = action('send'); // (friendId, Tauschpaket, Fortschritt)
export const withdraw = action('withdraw'); // (id)
export const fetchPackage = action('fetchPackage'); // (id) → Tauschpaket wie aus exchange.js
export const discard = action('discard'); // (id)
export const takeBack = action('takeBack'); // Konto auf dieses Gerät holen
export const deleteAll = action('deleteAll');
export const wipeAccount = action('wipeAccount'); // (id) verschlossenes Freunde-Konto beim Löschen mit entfernen
