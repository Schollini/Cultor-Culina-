// Verbindung zum Server für die Freunde (Firebase, kostenloser Tarif). Aufbau und Rechte: firestore.rules.
// Der Server bekommt Namen, Titel und Rezepte nur verschlüsselt. Er sieht, welche Konten verbunden sind
// und wann etwas geschickt wird.
import * as C from './crypto.js';
import { firebase, step } from './firebase.js';
import * as Account from './account.js';
import { load, update, emit } from './friends.js';

const DAY = 86400000;
const INVITE_DAYS = 7;
const PACK_DAYS = 30;
const PART = 900000;
const MAX_PARTS = 20;
const APP_URL = 'https://schollini.github.io/Cultor-Culina-/';

let F = null;
let fs = null;
let auth = null;
let uid = '';
let ready = null; // Promise, solange verbunden wird oder verbunden ist
let stops = [];
const friendStops = new Map();
const active = new Set(); // Uploads, die gerade laufen

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const me = () => load().account;
const ref = (...path) => F.doc(fs, ...path);
const accRef = (id, ...rest) => ref('accounts', id, ...rest);
const bytes = (u8) => F.Bytes.fromUint8Array(u8);
const u8 = (b) => b.toUint8Array();
const denied = (ex) => ex?.code === 'permission-denied';

// Auf diesem Gerät gibt es nur die Server-Wahrheit, nie einen alten Zwischenstand
async function read(r) {
  return step(F.getDoc(r));
}
async function commit(...ops) {
  const b = F.writeBatch(fs);
  for (const [kind, r, data] of ops) { if (kind === 'delete') b.delete(r); else b[kind](r, data); }
  await step(b.commit());
}

// ---------- Verbinden
function connect() {
  ready ??= doConnect().catch((ex) => { disconnect(); throw ex; });
  return ready;
}
export function disconnect() {
  stops.splice(0).forEach((stop) => stop());
  friendStops.forEach((stop) => stop());
  friendStops.clear();
  ready = null;
}

async function doConnect() {
  if (navigator.onLine === false) throw new Error('net');
  ({ F, auth, fs } = await firebase());
  const mine = Account.info();
  if (mine?.hold) throw new Error('choose'); // erst entscheiden, welche Freundesliste gilt
  // Ist das Konto hier abgemeldet, darf kein neues Gastkonto die Freunde an sich ziehen
  if (mine?.uid) {
    if (auth.currentUser?.uid !== mine.uid) throw new Error('login');
    await step(auth.currentUser.reload()).catch((ex) => { throw /^auth\/(user-|invalid-user|requires)/.test(ex?.code) ? new Error('login') : ex; });
  }
  uid = (auth.currentUser || (await step(F.signInAnonymously(auth))).user).uid;
  await openAccount();
  await syncFriends();
  listen();
}

async function openAccount() {
  if (!me()) {
    const keys = await C.newKeyPair();
    update((s) => { s.account ??= { id: C.randomId(), recovery: C.randomId(32), uid: '', ...keys }; });
  }
  const acc = me();
  let snap = null;
  try {
    snap = await read(accRef(acc.id));
  } catch (ex) {
    if (!denied(ex)) throw ex;
    // Ein anderes Gerät benutzt das Konto. Hat dieses Gerät es schon einmal benutzt, ist es umgezogen.
    if (acc.uid === uid) {
      update((s) => { s.moved = true; });
      emit();
      throw new Error('moved');
    }
    await claim(acc);
  }
  // Mit Konto: War es hier schon in Betrieb und fehlt jetzt, hat ein anderes eigenes Gerät es gelöscht. Nicht neu anlegen.
  if (snap && !snap.exists() && acc.uid === uid && Account.signedIn()) throw new Error('gone');
  if (snap && !snap.exists()) await step(F.setDoc(accRef(acc.id), { uid, recovery: acc.recovery, at: F.serverTimestamp() }));
  update((s) => { if (s.account) s.account.uid = uid; s.moved = false; });
}
// Konto auf dieses Gerät holen: neues Handy mit Sicherungsdatei oder verlorene Gast-Anmeldung
async function claim(acc) {
  try {
    await commit(['set', accRef(acc.id, 'claims', uid), { secret: acc.recovery }], ['update', accRef(acc.id), { uid }]);
  } catch (ex) { throw denied(ex) ? new Error('moved') : ex; }
}
export async function takeBack() {
  update((s) => { if (s.account) s.account.uid = ''; s.moved = false; });
  disconnect();
  await connect();
  emit();
}

// ---------- Freunde abgleichen. Die eigene Liste liegt, nur für dieses Konto lesbar, auch auf dem Server.
const friendAad = (acc, id) => `freund|${acc.id}|${id}`;
async function friendDoc(acc, f) {
  const { name, pub, since, pending } = f;
  return { data: bytes(await C.seal(await C.selfKey(acc.priv), { name, pub, since, pending: !!pending }, friendAad(acc, f.id))), at: F.serverTimestamp() };
}
async function syncFriends() {
  const acc = me();
  const key = await C.selfKey(acc.priv);
  const docs = (await step(F.getDocs(F.collection(fs, 'accounts', acc.id, 'friends')))).docs;
  const remote = new Map();
  for (const d of docs) {
    try { remote.set(d.id, await C.open(key, u8(d.data().data), friendAad(acc, d.id))); } catch { /* nicht lesbar */ }
  }
  update((s) => {
    for (const [id, f] of remote) {
      if (!s.friends.some((x) => x.id === id)) s.friends.push({ id, name: text(f.name, 30) || '?', pub: f.pub, since: f.since, pending: !!f.pending });
    }
    for (const f of s.friends) if (!docs.some((d) => d.id === f.id)) { f.lost = true; }
  });
}

// ---------- Zuhören, solange die App offen ist
function listen() {
  const acc = me();
  const onError = (ex) => {
    console.warn('Freunde', ex?.code);
    disconnect();
    if (denied(ex)) connect().catch(() => {}); // klärt, ob das Konto umgezogen ist
  };
  stops.push(F.onSnapshot(F.collection(fs, 'accounts', acc.id, 'requests'), { includeMetadataChanges: true }, queued(onRequests), onError));
  stops.push(F.onSnapshot(F.collection(fs, 'accounts', acc.id, 'inbox'), { includeMetadataChanges: true }, queued(onInbox), onError));
  watchFriends();
}
// Immer nur ein Stand nach dem anderen, sonst überholt ein alter den neuen
function queued(fn) {
  let chain = Promise.resolve();
  return (snap) => {
    if (snap.metadata.fromCache) return;
    chain = chain.then(() => fn(snap)).catch((ex) => console.warn('Freunde', ex?.message));
  };
}

function watchFriends() {
  const acc = me();
  const list = load().friends.filter((f) => !f.lost);
  for (const [id, stop] of friendStops) if (!list.some((f) => f.id === id)) { stop(); friendStops.delete(id); }
  for (const { id } of list) {
    if (friendStops.has(id)) continue;
    friendStops.set(id, F.onSnapshot(accRef(id, 'friends', acc.id), { includeMetadataChanges: true }, queued((snap) => onFriend(id, snap.exists())), () => friendStops.delete(id)));
  }
}
async function onFriend(id, connected) {
  const f = load().friends.find((x) => x.id === id);
  if (!f || f.lost) return;
  if (connected && f.pending) {
    const now = update((s) => { const x = s.friends.find((y) => y.id === id); x.pending = false; x.since = new Date().toISOString(); return x; });
    emit({ connected: now.name });
    await commit(['set', accRef(me().id, 'friends', id), await friendDoc(me(), now)]);
  } else if (!connected && !f.pending) {
    // Die andere Seite hat die Freundschaft beendet
    update((s) => { const x = s.friends.find((y) => y.id === id); x.lost = true; s.inbox = s.inbox.filter((p) => p.fromId !== id); s.sent = s.sent.filter((p) => p.friendId !== id); });
    await commit(['delete', accRef(me().id, 'friends', id)]);
    watchFriends();
    emit();
  }
}

async function onRequests(snap) {
  const acc = me();
  const list = [];
  for (const d of snap.docs) {
    const { pub, data } = d.data();
    try {
      const p = await C.open(await C.pairKey(acc.priv, pub), u8(data), `anfrage|${d.id}|${acc.id}`);
      // Das Geheimnis stand nur verschlüsselt in der eigenen Einladung
      if (!load().invites.some((i) => i.secret === p.secret)) throw new Error('fremd');
      list.push({ id: d.id, name: text(p.name, 30) || '?', pub });
    } catch {
      // Mit Konto kann die Einladung von einem anderen eigenen Gerät stammen: dort oder nach dem Abgleich taucht sie auf
      if (!Account.signedIn()) await commit(['delete', d.ref]).catch(() => {});
    }
  }
  update((s) => { s.requests = list; });
  emit();
}

async function onInbox(snap) {
  const acc = me();
  const friends = load().friends.filter((f) => !f.lost);
  const list = [];
  for (const d of snap.docs) {
    const p = d.data();
    if (!p.ready) continue;
    const f = friends.find((x) => x.id === p.from);
    try {
      if (!f || Date.now() - p.at.toMillis() > PACK_DAYS * DAY) throw new Error('weg');
      const m = await C.open(await C.pairKey(acc.priv, f.pub), u8(p.meta), `kopf|${f.id}|${acc.id}|${d.id}`);
      list.push({
        id: d.id, fromId: f.id, from: f.name, parts: p.parts, at: p.at.toMillis(),
        kind: m.kind === 'book' ? 'book' : 'recipe',
        title: text(m.title, 120) || '?',
        count: Math.max(0, Math.round(Number(m.count)) || 0),
        minutes: Math.max(0, Math.round(Number(m.minutes)) || 0),
        theme: text(m.theme, 20),
        lines: (Array.isArray(m.lines) ? m.lines : []).slice(0, 6).map((x) => text(x, 120)).filter(Boolean),
      });
    } catch {
      await dropPack(acc.id, d.id, p.parts).catch(() => {});
    }
  }
  list.sort((a, b) => b.at - a.at);
  update((s) => { s.inbox = list; });
  emit();
}

// ---------- Beim Öffnen der App: verbinden und Liegengebliebenes aufräumen
export async function refresh() {
  await connect();
  const acc = me();
  const alive = await read(accRef(acc.id)).then((x) => x.exists(), (ex) => { if (denied(ex)) return false; throw ex; });
  if (!alive) { disconnect(); await connect(); } // Konto umgezogen oder aus einer Sicherung geladen
  for (const u of load().uploads) {
    if (active.has(u.id)) continue;
    await removeSent(u).catch(() => {});
    update((s) => { s.uploads = s.uploads.filter((x) => x.id !== u.id); });
  }
  for (const i of load().invites) {
    if (i.expires > Date.now()) continue;
    await commit(['delete', ref('invites', i.id)]).catch(() => {});
    update((s) => { s.invites = s.invites.filter((x) => x.id !== i.id); });
  }
  for (const p of load().sent.filter((x) => x.status === 'waiting')) {
    const snap = await read(accRef(p.friendId, 'inbox', p.id)).catch(() => null);
    if (!snap) continue;
    const old = Date.now() - p.at > PACK_DAYS * DAY;
    if (snap.exists() && old) await removeSent(p).catch(() => {});
    if (old) update((s) => { s.sent = s.sent.filter((x) => x.id !== p.id); });
    else if (!snap.exists()) update((s) => { const x = s.sent.find((y) => y.id === p.id); if (x) x.status = 'done'; });
  }
  if (me()?.id === acc.id) { watchFriends(); emit(); }
}

// ---------- Einladen
const inviteUrl = (code) => `${/^https:$/.test(location.protocol) ? location.origin + location.pathname : APP_URL}#/einladen/${code}`;

export async function createInvite(fresh = false) {
  await connect();
  const acc = me();
  // Eine offene Einladung wird weiterbenutzt, bis jemand sie einlöst oder ein neuer Code gewünscht ist
  const open = load().invites.find((i) => i.code && i.expires > Date.now() + DAY);
  if (open) {
    const snap = await read(ref('invites', open.id));
    const unused = snap.exists() && snap.data().usedBy === null;
    if (unused && !fresh) return { code: open.code, url: inviteUrl(open.code) };
    if (unused) await commit(['delete', ref('invites', open.id)]);
    update((s) => { const i = s.invites.find((x) => x.id === open.id); if (i) i.code = ''; });
  }
  const code = C.newCode();
  const secret = C.randomId();
  const { id, key } = await C.fromCode(code);
  const expires = Date.now() + INVITE_DAYS * DAY;
  // Erst merken, dann anlegen: Sonst käme bei einem Abbruch eine Anfrage, die niemand zuordnen kann
  update((s) => { s.invites.push({ id, code, secret, expires }); });
  try {
    const data = await C.seal(key, { acc: acc.id, pub: acc.pub, name: load().name, secret }, `einladung|${id}`);
    await step(F.setDoc(ref('invites', id), { owner: acc.id, data: bytes(data), expires: F.Timestamp.fromMillis(expires), usedBy: null }));
  } catch (ex) {
    update((s) => { s.invites = s.invites.filter((x) => x.id !== id); });
    throw ex;
  }
  return { code, url: inviteUrl(code) };
}

export async function lookupCode(code) {
  await connect();
  const { id, key } = await C.fromCode(code);
  const snap = await read(ref('invites', id)).catch((ex) => { throw denied(ex) ? new Error('code_used') : ex; });
  if (!snap.exists()) throw new Error('code_unknown');
  if (snap.data().owner === me().id) throw new Error('code_own');
  if (snap.data().usedBy !== null) throw new Error('code_used');
  let p;
  try { p = await C.open(key, u8(snap.data().data), `einladung|${id}`); } catch { throw new Error('code_unknown'); }
  if (p.acc !== snap.data().owner) throw new Error('code_unknown');
  if (load().friends.some((f) => f.id === p.acc && !f.lost && !f.pending)) throw new Error('already');
  return { id: p.acc, name: text(p.name, 30) || '?', pub: p.pub, invite: id, secret: p.secret };
}

export async function requestFriend(who) {
  await connect();
  const acc = me();
  const f = { id: who.id, name: who.name, pub: who.pub, since: new Date().toISOString(), pending: true };
  const data = await C.seal(await C.pairKey(acc.priv, who.pub), { name: load().name, secret: who.secret }, `anfrage|${acc.id}|${who.id}`);
  try {
    await commit(
      ['update', ref('invites', who.invite), { usedBy: acc.id }],
      ['set', accRef(who.id, 'requests', acc.id), { pub: acc.pub, invite: who.invite, data: bytes(data), at: F.serverTimestamp() }],
      ['set', accRef(acc.id, 'friends', who.id), await friendDoc(acc, f)],
    );
  } catch (ex) { throw denied(ex) ? new Error('code_used') : ex; }
  update((s) => { s.friends = s.friends.filter((x) => x.id !== f.id); s.friends.push(f); s.blocked = s.blocked.filter((x) => x.id !== f.id); });
  await commit(['delete', accRef(acc.id, 'blocked', f.id)]).catch(() => {});
  restartFriend(f.id);
  emit();
}
function restartFriend(id) {
  friendStops.get(id)?.();
  friendStops.delete(id);
  watchFriends();
}

export async function accept(id) {
  await connect();
  const acc = me();
  const q = load().requests.find((x) => x.id === id);
  if (!q) throw new Error('gone');
  const f = { id, name: q.name, pub: q.pub, since: new Date().toISOString() };
  await commit(['set', accRef(acc.id, 'friends', id), await friendDoc(acc, f)], ['delete', accRef(acc.id, 'requests', id)]);
  update((s) => { s.requests = s.requests.filter((x) => x.id !== id); s.friends = s.friends.filter((x) => x.id !== id); s.friends.push(f); });
  restartFriend(id);
}
export async function decline(id) {
  await connect();
  await commit(['delete', accRef(me().id, 'requests', id)]);
  update((s) => { s.requests = s.requests.filter((x) => x.id !== id); });
}

// Freundschaft beenden, wahlweise mit Blockieren. Geht auch für offene Anfragen.
export async function remove(id, block = false) {
  await connect();
  const acc = me();
  const s0 = load();
  const f = s0.friends.find((x) => x.id === id);
  if (!f) return;
  const ops = [['delete', accRef(acc.id, 'friends', id)], ['delete', accRef(id, 'requests', acc.id)]];
  if (block) ops.push(['set', accRef(acc.id, 'blocked', id), await friendDoc(acc, f)]);
  await commit(...ops);
  friendStops.get(id)?.();
  friendStops.delete(id);
  update((s) => {
    s.friends = s.friends.filter((x) => x.id !== id);
    s.inbox = s.inbox.filter((x) => x.fromId !== id);
    s.sent = s.sent.filter((x) => x.friendId !== id);
    if (block) s.blocked = [...s.blocked.filter((x) => x.id !== id), { id, name: f.name }];
  });
  for (const p of s0.inbox.filter((x) => x.fromId === id)) await dropPack(acc.id, p.id, p.parts).catch(() => {});
  for (const p of s0.sent.filter((x) => x.friendId === id && x.status === 'waiting')) await removeSent(p).catch(() => {});
}
export async function unblock(id) {
  await connect();
  await commit(['delete', accRef(me().id, 'blocked', id)]);
  update((s) => { s.blocked = s.blocked.filter((x) => x.id !== id); });
}

// ---------- Schicken und Abholen
const dropPack = (accId, id, parts) => commit(
  ...Array.from({ length: parts }, (_, n) => ['delete', accRef(accId, 'inbox', id, 'parts', String(n))]),
  ['delete', accRef(accId, 'inbox', id)],
);
// Ein eigenes Paket beim Freund wieder löschen. Liefert false, wenn es schon abgeholt ist.
async function removeSent({ friendId, id }) {
  const snap = await read(accRef(friendId, 'inbox', id));
  if (!snap.exists()) return false;
  await dropPack(friendId, id, snap.data().parts);
  return true;
}

export async function send(friendId, pkg, onProgress) {
  await connect();
  const acc = me();
  const f = load().friends.find((x) => x.id === friendId && !x.pending && !x.lost);
  if (!f) throw new Error('lost');
  const id = C.randomId();
  const key = await C.pairKey(acc.priv, f.pub);
  const book = pkg.kind === 'book';
  const head = {
    kind: pkg.kind,
    title: text(book ? pkg.book.title : pkg.recipe.title, 120),
    count: book ? pkg.recipes.length : 1,
    minutes: book ? 0 : pkg.recipe.totalMinutes,
    theme: book ? pkg.book.theme : '',
    lines: (book ? pkg.recipes.map((r) => r.title) : pkg.recipe.ingredients.map((i) => i.name)).slice(0, 6).map((x) => text(x, 120)),
  };
  const bind = `${acc.id}|${f.id}|${id}`;
  const body = await C.seal(key, pkg, `inhalt|${bind}`);
  const parts = Math.ceil(body.length / PART);
  if (parts > MAX_PARTS) throw new Error('too_big');
  const pack = { from: acc.id, meta: bytes(await C.seal(key, head, `kopf|${bind}`)), parts, ready: false, at: F.serverTimestamp() };
  const target = accRef(f.id, 'inbox', id);
  active.add(id);
  update((s) => { s.uploads.push({ id, friendId: f.id }); });
  try {
    await step(F.setDoc(target, pack));
    for (let n = 0; n < parts; n += 1) {
      onProgress?.(n, parts);
      await step(F.setDoc(accRef(f.id, 'inbox', id, 'parts', String(n)), { data: bytes(body.slice(n * PART, (n + 1) * PART)) }), 90000);
    }
    await step(F.updateDoc(target, { ready: true }));
  } catch (ex) {
    active.delete(id); // refresh() räumt den Rest später weg, falls es jetzt nicht geht
    removeSent({ friendId: f.id, id }).then(() => update((s) => { s.uploads = s.uploads.filter((x) => x.id !== id); })).catch(() => {});
    throw denied(ex) ? new Error('lost') : ex;
  }
  active.delete(id);
  update((s) => {
    s.uploads = s.uploads.filter((x) => x.id !== id);
    s.sent = [{ id, friendId: f.id, kind: head.kind, title: head.title, status: 'waiting', at: Date.now() }, ...s.sent].slice(0, 50);
  });
}

export async function withdraw(id) {
  await connect();
  const p = load().sent.find((x) => x.id === id);
  if (!p) return;
  if (await removeSent(p)) update((s) => { s.sent = s.sent.filter((x) => x.id !== id); });
  else {
    update((s) => { const x = s.sent.find((y) => y.id === id); if (x) x.status = 'done'; });
    emit();
    throw new Error('picked_up');
  }
}

export async function fetchPackage(id) {
  await connect();
  const acc = me();
  const p = load().inbox.find((x) => x.id === id);
  const f = p && load().friends.find((x) => x.id === p.fromId);
  if (!f) throw new Error('gone');
  const chunks = [];
  for (let n = 0; n < p.parts; n += 1) {
    const snap = await step(F.getDoc(accRef(acc.id, 'inbox', id, 'parts', String(n))), 90000);
    if (!snap.exists()) throw new Error('gone');
    chunks.push(u8(snap.data().data));
  }
  const body = new Uint8Array(await new Blob(chunks).arrayBuffer());
  return C.open(await C.pairKey(acc.priv, f.pub), body, `inhalt|${f.id}|${acc.id}|${id}`);
}
export async function discard(id) {
  await connect();
  const p = load().inbox.find((x) => x.id === id);
  if (p) await dropPack(me().id, id, p.parts);
  update((s) => { s.inbox = s.inbox.filter((x) => x.id !== id); });
}

// Alles zu einem Freunde-Konto vom Server nehmen. Geht nur für das eigene (firestore.rules)
export async function wipeAccount(id) {
  ({ F, auth, fs } = await firebase());
  const all = (name) => step(F.getDocs(F.collection(fs, 'accounts', id, name)));
  for (const d of (await all('inbox')).docs) await dropPack(id, d.id, d.data().parts);
  for (const name of ['requests', 'friends', 'blocked', 'claims']) {
    for (const d of (await all(name)).docs) await commit(['delete', d.ref]);
  }
  await commit(['delete', accRef(id)]);
}

// ---------- Alles löschen: Freunde, Pakete, Einladungen, Konto und die Gast-Anmeldung
export async function deleteAll() {
  await connect();
  const acc = me();
  const s = load();
  disconnect();
  for (const p of [...s.sent.filter((x) => x.status === 'waiting'), ...s.uploads]) await removeSent(p).catch(() => {});
  for (const i of s.invites) await commit(['delete', ref('invites', i.id)]).catch(() => {});
  for (const f of s.friends.filter((x) => x.pending)) await commit(['delete', accRef(f.id, 'requests', acc.id)]).catch(() => {});
  await wipeAccount(acc.id);
  update((x) => { for (const k of Object.keys(x)) x[k] = Array.isArray(x[k]) ? [] : k === 'name' ? '' : null; });
  if (!auth.currentUser.isAnonymous) { emit(); return; } // die Anmeldung selbst löscht nur „Konto löschen“
  // Google verlangt fürs Löschen eine frische Anmeldung. Klappt es nicht, bleibt nur eine leere Nummer ohne Daten.
  await step(auth.currentUser.delete()).catch(() => auth.signOut()).catch(() => {});
  emit();
}
