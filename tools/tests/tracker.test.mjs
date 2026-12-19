import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeStorage } from './helfer.mjs';

fakeStorage();
const T = await import('../../js/tracker.js');
const reset = () => localStorage.clear();

test('Bedarfsrechner nach Mifflin-St Jeor', () => {
  // Mann, 30 Jahre, 180 cm, 80 kg, mittel aktiv: (800+1125-150+5)*1,55 = 2759
  const r = T.estimateTargets({ sex: 'm', age: 30, heightCm: 180, weightKg: 80, activity: 'mid', goal: 'maintain' });
  assert.equal(r.targets.kcal, 2760);
  assert.equal(T.estimateTargets({ sex: 'm', age: 30, heightCm: 180, weightKg: 80, goal: 'lose' }).targets.kcal, 2360);
});

test('kein Abnehmen unter 18 oder bei Untergewicht', () => {
  for (const p of [{ age: 16, heightCm: 170, weightKg: 70 }, { age: 30, heightCm: 180, weightKg: 55 }]) {
    const r = T.estimateTargets({ ...p, sex: 'f', goal: 'lose' });
    assert.ok(r.blocked);
    assert.equal(r.goal, 'maintain');
  }
});

test('Untergrenze der Kalorien', () => {
  const r = T.estimateTargets({ sex: 'f', age: 80, heightCm: 150, weightKg: 45, activity: 'low', goal: 'maintain' });
  assert.ok(r.targets.kcal >= 1200);
});

test('Einträge addieren, entfernen, Rest berechnen', () => {
  reset();
  T.setGoals({ goal: 'maintain', targets: { kcal: 2000, protein: 100, carbs: 200, fat: 60, fiber: 30 } });
  const a = T.addEntry('2026-05-01', { title: 'Brot', kcal: 300, protein: 10.4 });
  T.addEntry('2026-05-01', { title: 'Suppe', kcal: 450, protein: 20.2 });
  assert.equal(T.totalsFor('2026-05-01').kcal, 750);
  assert.equal(T.totalsFor('2026-05-01').protein, 30.6);
  assert.equal(T.remainingFor('2026-05-01').kcal, 1250);
  T.removeEntry('2026-05-01', a.id);
  assert.equal(T.totalsFor('2026-05-01').kcal, 450);
});

test('Wasser und Wochenübersicht', () => {
  reset();
  T.addWater('2026-05-01', 250);
  T.addWater('2026-05-01', 500);
  assert.equal(T.waterFor('2026-05-01'), 750);
  T.addEntry('2026-04-28', { title: 'A', kcal: 1000 });
  T.addEntry('2026-05-01', { title: 'B', kcal: 2000 });
  const w = T.weekSummary('2026-05-01');
  assert.equal(w.days.length, 7);
  assert.equal(w.loggedDays, 2);
  assert.equal(w.avgKcal, 1500);
});

test('Tagebuch aus Sicherung laden verdoppelt nichts', () => {
  reset();
  T.addEntry('2026-05-01', { title: 'A', kcal: 100 });
  const copy = T.exportState();
  T.importState(copy);
  T.importState(copy);
  assert.equal(T.entriesFor('2026-05-01').length, 1);
  reset();
  T.importState(copy);
  assert.equal(T.totalsFor('2026-05-01').kcal, 100);
});
