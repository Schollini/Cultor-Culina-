// Verschlüsselung für den Freunde-Bereich. Alles passiert auf dem Gerät, bevor etwas hochgeht.
// - Jedes Konto hat ein Schlüsselpaar (ECDH P-256). Je zwei Freunde haben daraus einen gemeinsamen Schlüssel.
// - Einladungen sind mit einem Schlüssel aus dem 8-stelligen Code verschlüsselt.
// - Jeder Geheimtext ist an seinen Zweck gebunden (aad), damit er nicht woanders eingesetzt werden kann.
const te = new TextEncoder();
const td = new TextDecoder();
const MAX_PLAIN = 60e6; // mehr wird beim Entpacken nicht angenommen

export function b64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64(str) {
  const bin = atob(String(str).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
export const randomId = (n = 16) => [...crypto.getRandomValues(new Uint8Array(n))].map((x) => x.toString(16).padStart(2, '0')).join('');

// ---------- Packen (gzip, wo der Browser es kann). Das erste Byte sagt, ob gepackt wurde.
async function readAll(stream) {
  const reader = stream.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_PLAIN) { reader.cancel().catch(() => {}); throw new Error('too_big'); }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}
function join(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
export async function pack(obj) {
  const raw = te.encode(JSON.stringify(obj));
  if (raw.length > MAX_PLAIN) throw new Error('too_big');
  if (typeof CompressionStream !== 'function') return join(Uint8Array.of(0), raw);
  return join(Uint8Array.of(1), await readAll(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'))));
}
export async function unpack(bytes) {
  const raw = bytes[0] === 1
    ? await readAll(new Blob([bytes.subarray(1)]).stream().pipeThrough(new DecompressionStream('gzip')))
    : bytes.subarray(1);
  return JSON.parse(td.decode(raw));
}

// ---------- Ver- und Entschlüsseln: 12 Byte Zufall + Geheimtext
export async function seal(key, obj, aad) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(aad) }, key, await pack(obj));
  return join(iv, new Uint8Array(ct));
}
export async function open(key, sealed, aad) {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.subarray(0, 12), additionalData: te.encode(aad) }, key, sealed.subarray(12));
  return unpack(new Uint8Array(plain));
}

// ---------- Schlüssel
const EC = { name: 'ECDH', namedCurve: 'P-256' };
export async function newKeyPair() {
  const pair = await crypto.subtle.generateKey(EC, true, ['deriveBits']);
  return {
    pub: b64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))),
    priv: await crypto.subtle.exportKey('jwk', pair.privateKey),
  };
}
async function aesFrom(secret, info) {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: te.encode(info) }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
// Schlüssel zwischen zwei Freunden: beide Seiten errechnen denselben
export async function pairKey(priv, theirPub) {
  const mine = await crypto.subtle.importKey('jwk', priv, EC, false, ['deriveBits']);
  const theirs = await crypto.subtle.importKey('raw', unb64(theirPub), EC, false, []);
  return aesFrom(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirs }, mine, 256), 'culina-freunde-v1');
}
// Nur für das eigene Konto lesbar
export const selfKey = (priv) => aesFrom(unb64(priv.d), 'culina-eigen-v1');

// Schlüssel aus dem Konto-Passwort, absichtlich langsam errechnet. Er bleibt auf dem Gerät, das Passwort nicht.
export async function passwordKey(password, uid) {
  const base = await crypto.subtle.importKey('raw', te.encode(password), 'PBKDF2', false, ['deriveBits']);
  return b64(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode(`culina-konto-v1|${uid}`), iterations: 600000 }, base, 256)));
}
export const boxKey = (raw) => aesFrom(unb64(raw), 'culina-konto-freunde-v1');

// ---------- Einladungscode: 8 Zeichen ohne verwechselbare (0/O, 1/I/L)
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newCode() {
  let out = '';
  while (out.length < 8) {
    const b = crypto.getRandomValues(new Uint8Array(1))[0];
    if (b < 248) out += ALPHABET[b % 31]; // 248 = 8 × 31, so ist jedes Zeichen gleich wahrscheinlich
  }
  return out;
}
// Kennung auf dem Server und Schlüssel, beide absichtlich langsam aus dem Code errechnet
export async function fromCode(code) {
  const base = await crypto.subtle.importKey('raw', te.encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode('culina-einladung-v1'), iterations: 300000 }, base, 512));
  const id = [...bits.subarray(0, 20)].map((x) => x.toString(16).padStart(2, '0')).join('');
  return { id, key: await aesFrom(bits.slice(32), 'culina-einladung-v1') };
}
