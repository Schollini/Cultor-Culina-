// Zeiten in Schritten, Zutaten pro Schritt und Uhranzeige des Kochmodus
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMinutes, stepMinutes, ingredientsInStep, clock } from '../../js/kochen.js';

test('Zeiten werden gelesen', () => {
  const faelle = [['45 Minuten bei 180 °C backen', 45], ['20 Min. köcheln', 20], ['1,5 Std ruhen', 90], ['10-15 Minuten braten', 15], ['1 Stunde 30 Minuten', 90],
    ['Bake 25 minutes', 25], ['Варить 10 минут', 10], ['3 Eier trennen', 0], ['2 Handvoll Nüsse', 0], ['bei 200 °C', 0], ['', 0]];
  for (const [text, min] of faelle) assert.equal(parseMinutes(text), min, text);
});
test('gespeicherte Zeit des Schritts gilt zuerst', () => {
  assert.equal(stepMinutes({ text: '10 Minuten', minutes: 12 }), 12);
  assert.equal(stepMinutes({ text: '10 Minuten', minutes: 0 }), 10);
});
test('Zutaten im Schritt', () => {
  const z = [{ name: 'Zwiebel' }, { name: 'Eier' }, { name: 'Mehl' }, { name: 'Öl' }];
  assert.deepEqual(ingredientsInStep('Zwiebeln und Eier verrühren', z), [0, 1]);
  assert.deepEqual(ingredientsInStep('Backen', z), []);
});
test('Uhr', () => {
  assert.equal(clock(125), '02:05');
  assert.equal(clock(3700), '1:01:40');
  assert.equal(clock(-3), '00:00');
});
