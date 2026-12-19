// Freunde: Liste, Einladungen, empfangene und verschickte Rezepte und Kochbücher.
// Die Verbindung zum Server fehlt noch. Sie wird später mit connect() angeschlossen;
// bis dahin zeigen die Seiten den gespeicherten Stand, und Server-Aktionen melden das.

const STORE = 'culina.friends';
const COLORS = ['#B83B24', '#556B43', '#4E6A84', '#8A5A2B', '#6A3550', '#4B7A69'];

let backend = null;
export const connect = (b) => { backend = b; };
export const isConnected = () => !!backend;

const empty = () => ({ name: '', friends: [], requests: [], inbox: [], sent: [] });

export function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) || 'null');
    const out = empty();
    if (!s || typeof s !== 'object') return out;
    if (typeof s.name === 'string') out.name = s.name.slice(0, 30);
    for (const k of ['friends', 'requests', 'inbox', 'sent']) {
      if (Array.isArray(s[k])) out[k] = s[k].filter((x) => x && typeof x === 'object' && x.id);
    }
    return out;
  } catch {
    return empty();
  }
}

export function save(state) {
  try { localStorage.setItem(STORE, JSON.stringify(state)); } catch { /* Speicher voll */ }
}

export const hasNews = () => { const s = load(); return !!(s.inbox.length || s.requests.length); };

export function colorFor(id) {
  let h = 0;
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}

// Einladungscode: 8 Zeichen ohne verwechselbare (0/O, 1/I/L)
export function cleanCode(v) {
  const c = String(v || '').toUpperCase().replace(/[^A-HJKMNP-Z2-9]/g, '');
  return c.length === 8 ? c : '';
}
export const formatCode = (c) => `${c.slice(0, 4)} ${c.slice(4)}`;

// Server-Aktion ausführen und danach den lokalen Stand ändern
async function remote(name, args, apply) {
  if (!backend) throw new Error('offline');
  const result = await backend[name](...args);
  if (apply) { const s = load(); apply(s, result); save(s); }
  return result;
}

export const setName = (name) => { const s = load(); s.name = String(name || '').trim().slice(0, 30); save(s); };
export function rename(id, name) {
  const s = load();
  const f = s.friends.find((x) => x.id === id);
  const n = String(name || '').trim().slice(0, 30);
  if (f && n) { f.name = n; save(s); }
}

export const createInvite = () => remote('createInvite', [load().name]); // → { code, url }
export const lookupCode = (code) => remote('lookupCode', [code]); // → { id, name }
export const requestFriend = (id) => remote('requestFriend', [id, load().name]);
export const accept = (id) => remote('accept', [id], (s) => {
  const q = s.requests.find((x) => x.id === id);
  s.requests = s.requests.filter((x) => x.id !== id);
  if (q) s.friends.push({ id: q.id, name: q.name, since: new Date().toISOString() });
});
export const decline = (id) => remote('decline', [id], (s) => { s.requests = s.requests.filter((x) => x.id !== id); });
export const remove = (id, block = false) => remote('remove', [id, block], (s) => {
  s.friends = s.friends.filter((x) => x.id !== id);
  s.inbox = s.inbox.filter((x) => x.fromId !== id);
  s.sent = s.sent.filter((x) => x.friendId !== id);
});
export const send = (friendId, kind, title, pkg) => remote('send', [friendId, pkg], (s, res) => {
  s.sent.unshift({ id: res.id, friendId, kind, title, status: 'waiting' });
  s.sent = s.sent.slice(0, 50);
});
export const withdraw = (id) => remote('withdraw', [id], (s) => { s.sent = s.sent.filter((x) => x.id !== id); });
export const fetchPackage = (id) => remote('fetchPackage', [id]); // → Tauschpaket wie aus exchange.js
export const discard = (id) => remote('discard', [id], (s) => { s.inbox = s.inbox.filter((x) => x.id !== id); });
