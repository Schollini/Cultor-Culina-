// Kategorien: Fleisch und Fisch liest die App aus den Zutaten, die KI entscheidet nur die Art des Gerichts
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyRecipe, settleCategories } from '../../js/catalog.js';

const rezept = (title, zutaten, categories = [], mehr = {}) => ({ title, tags: [], ingredients: zutaten.map((name) => ({ name })), categories, ...mehr });

test('Beim Import: „vegetarisch“ der KI zählt nicht, wenn Fleisch in den Zutaten steht', () => {
  for (const [r, soll] of [
    [rezept('Ofenkartoffeln', ['Hähnchenbrust', 'rohe Kartoffeln', 'Sahne'], ['kartoffeln', 'haehnchen', 'vegetarisch']), ['kartoffeln', 'haehnchen', 'fleisch']],
    [rezept('Nudelauflauf', ['Nudeln', 'fettreduziertes Rinderhackfleisch'], ['pasta', 'haehnchen', 'vegetarisch']), ['pasta', 'rind', 'fleisch']],
    [rezept('Lachs-Bowl', ['Jasminreis', 'Lachsfilet'], ['kartoffeln', 'haehnchen', 'rind', 'vegetarisch']), ['reis', 'fisch']],
    [rezept('Gnocchi-Pfanne', ['Gnocchi', 'Schinkenwürfel'], ['pasta', 'vegetarisch']), ['pasta', 'schwein', 'fleisch']],
    [rezept('Борщ', ['Говядина', 'Картофель'], ['vegetarisch']), ['kartoffeln', 'rind', 'fleisch']],
  ]) assert.deepEqual(settleCategories(r), soll, r.title);
});

test('Brühe und Gelatine: kein Fleischgericht, aber auch nicht vegetarisch', () => {
  assert.deepEqual(settleCategories(rezept('Risotto', ['Risottoreis', 'Hühnerbrühe', 'Parmesan'], ['reis', 'vegetarisch'])), ['reis']);
  assert.deepEqual(settleCategories(rezept('Panna Cotta', ['Sahne', 'Gelatine'], ['dessert', 'vegetarisch'])), ['dessert']);
});

test('Art des Gerichts kommt von der KI, unbekanntes Fleisch auch', () => {
  assert.deepEqual(settleCategories(rezept('Apfelkuchen', ['Mehl', 'Äpfel', 'Kartoffelstärke'], ['backen', 'dessert', 'vegetarisch'])), ['dessert', 'backen', 'vegetarisch']);
  assert.deepEqual(settleCategories(rezept('Saure Kutteln', ['Kutteln', 'Essig'], ['fleisch', 'rind'])), ['rind', 'fleisch']);
  assert.deepEqual(settleCategories(rezept('Bällchen', ['veganes Hack', 'Reis'], ['reis', 'vegan', 'vegetarisch'])), ['reis', 'vegetarisch', 'vegan']);
});

test('Gespeicherte Rezepte: falsches „vegetarisch“ verschwindet in der Anzeige, die eigene Wahl bleibt', () => {
  const r = rezept('Pasta', ['Nudeln', 'Speckwürfel'], ['pasta', 'vegetarisch']);
  assert.deepEqual(classifyRecipe(r), ['pasta']);
  assert.deepEqual(classifyRecipe({ ...r, catsByHand: true }), ['pasta', 'vegetarisch']);
  assert.deepEqual(classifyRecipe(rezept('Salat', ['Gurke', 'Feta'], ['vegetarisch'])), ['vegetarisch']);
});
