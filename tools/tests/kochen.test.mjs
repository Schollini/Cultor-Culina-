// Zeiten in Schritten, Zutaten pro Schritt und Uhranzeige des Kochmodus
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMinutes, stepMinutes, ingredientsInStep, clock } from '../../js/kochen.js';

test('Zeiten werden gelesen', () => {
  const faelle = [['45 Minuten bei 180 °C backen', 45], ['20 Min. köcheln', 20], ['1,5 Std ruhen', 90], ['10-15 Minuten braten', 15], ['1 Stunde 30 Minuten', 90],
    ['Bake 25 minutes', 25], ['Варить 10 минут', 10], ['3 Eier trennen', 0], ['2 Handvoll Nüsse', 0], ['bei 200 °C', 0], ['', 0]];
  for (const [text, min] of faelle) assert.equal(parseMinutes(text), min, text);
});
test('Timer bei Zeit im Text oder bei Garen/Backen mit gespeicherter Zeit, sonst nicht', () => {
  assert.equal(stepMinutes({ text: '10 Minuten braten', minutes: 12 }), 10);
  assert.equal(stepMinutes({ text: 'Mit Mozzarella bestreuen.', minutes: 5 }), 0);
  assert.equal(stepMinutes({ text: 'Bei 200 °C backen.', minutes: 20 }), 20);
  assert.equal(stepMinutes({ text: 'Die Spieße im vorgeheizten Ofen bei 200 °C backen.', minutes: 20 }), 20);
  assert.equal(stepMinutes({ text: 'Bei 200 °C backen.', minutes: 0 }), 0);
  assert.equal(stepMinutes({ text: 'Das Hackfleisch mit Zwiebel vermengen.', minutes: 10 }), 0);
  assert.equal(stepMinutes({ text: 'Etwa 125 g der Füllung verstreichen.', minutes: 5 }), 0);
});
test('Zutaten im Schritt', () => {
  const z = [{ name: 'Zwiebel' }, { name: 'Eier' }, { name: 'Mehl' }, { name: 'Öl' }];
  assert.deepEqual(ingredientsInStep('Zwiebeln und Eier verrühren', z), [0, 1]);
  assert.deepEqual(ingredientsInStep('Backen', z), []);
  // „und“ im Zutatennamen darf nicht auf jeden Satz mit „und“ passen
  assert.deepEqual(ingredientsInStep('Mit Mozzarella bestreuen und die Tortillas stapeln.', [{ name: 'Salz und Pfeffer' }, { name: 'Mozzarella' }]), [1]);
  // gleiche Zutat in mehreren Gruppen nur einmal
  const m = [{ name: 'Knoblauch', group: 'Füllung' }, { name: 'Petersilie' }, { name: 'Knoblauch', group: 'Soße' }, { name: 'Petersilie', group: 'Soße' }];
  assert.deepEqual(ingredientsInStep('Knoblauch und Petersilie vermengen', m), [0, 1]);
});
test('Uhr', () => {
  assert.equal(clock(125), '02:05');
  assert.equal(clock(3700), '1:01:40');
  assert.equal(clock(-3), '00:00');
});
