// Merkzettel der Konto-Sicherung: was wird als geändert oder gelöscht vorgemerkt?
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeStorage } from './helfer.mjs';

fakeStorage();
const A = await import('../../js/account.js');

test('Änderungen und Löschungen werden gemerkt', () => {
  localStorage.clear();
  A.startSync('u1');
  A.touch('r', 'eins');
  A.touch('r', 'zwei');
  A.gone('r', 'zwei', ['bild']);
  assert.deepEqual(Object.keys(A.sync().dirty), ['r_eins']);
  assert.deepEqual(Object.keys(A.sync().gone), ['r_zwei']);
  assert.equal(A.pending(), 2);
});

test('nur ausdrücklich Entferntes gilt als gelöscht', () => {
  localStorage.clear();
  A.startSync('u1');
  A.listChanged('s', [{ id: 'a', n: 1 }, { id: 'b', n: 1 }], [{ id: 'a', n: 2 }]);
  assert.deepEqual(Object.keys(A.sync().dirty), ['s_a']);
  assert.deepEqual(Object.keys(A.sync().gone), ['s_b']);
});

test('anderes Konto bekommt einen leeren Merkzettel', () => {
  localStorage.clear();
  A.startSync('u1');
  A.touch('r', 'eins');
  A.startSync('u2');
  assert.equal(A.pending(), 0);
});
