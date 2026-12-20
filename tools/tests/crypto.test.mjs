import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../js/crypto.js';

const paket = { title: 'Борщ', ingredients: [{ name: 'Rote Bete', amount: 500 }] };

test('Freunde: beide Seiten errechnen denselben Schlüssel, Senden und Empfangen', async () => {
  const a = await C.newKeyPair();
  const b = await C.newKeyPair();
  const zu = await C.pairKey(a.priv, b.pub);
  const von = await C.pairKey(b.priv, a.pub);
  const geheim = await C.seal(zu, paket, 'paket-1');
  assert.ok(!Buffer.from(geheim).includes('Rote Bete'));
  assert.deepEqual(await C.open(von, geheim, 'paket-1'), paket);
  await assert.rejects(C.open(von, geheim, 'paket-2'), 'anderer Zweck');
  const fremd = await C.newKeyPair();
  await assert.rejects(C.open(await C.pairKey(fremd.priv, a.pub), geheim, 'paket-1'), 'fremder Schlüssel');
  geheim[20] ^= 1;
  await assert.rejects(C.open(von, geheim, 'paket-1'), 'veränderter Inhalt');
});

test('Einladungscode', async () => {
  const code = C.newCode();
  assert.match(code, /^[A-HJKMNP-Z2-9]{8}$/);
  const x = await C.fromCode(code);
  assert.equal(x.id, (await C.fromCode(code)).id);
  assert.match(x.id, /^[0-9a-f]{40}$/);
});

test('Packen für die Cloud-Sicherung und zurück', async () => {
  assert.deepEqual(await C.unpack(await C.pack(paket)), paket);
});

test('Schlüssel aus dem Konto-Passwort', async () => {
  const a = await C.passwordKey('geheim-123', 'u1');
  assert.equal(a, await C.passwordKey('geheim-123', 'u1'));
  assert.notEqual(a, await C.passwordKey('geheim-124', 'u1'));
  assert.notEqual(a, await C.passwordKey('geheim-123', 'u2'));
  const zu = await C.seal(await C.boxKey(a), paket, 'x');
  assert.deepEqual(await C.open(await C.boxKey(a), zu, 'x'), paket);
});
