import test from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../../js/exchange.js';

const id = { shrink: async (b) => b, toDataUrl: async () => 'data:image/jpeg;base64,AA==' };

test('Rezept teilen und wieder lesen', async () => {
  const pkg = await X.buildRecipePackage({ title: 'Pfannkuchen', servings: 2, ingredients: [{ amount: 200, unit: 'g', name: 'Mehl' }], steps: [{ text: 'Rühren', minutes: 3 }], source: { kind: 'link', url: 'https://example.org/x', pageIds: ['geheim'] } }, {}, 'de', id);
  const got = X.parseSharePackage(JSON.stringify(pkg));
  assert.equal(got.recipe.title, 'Pfannkuchen');
  assert.equal(got.recipe.ingredients[0].name, 'Mehl');
  assert.deepEqual(got.recipe.source.pageIds, []);
});

test('fremde Datei wird gesäubert', () => {
  const got = X.parseSharePackage({ app: X.SHARE_APP_ID, kind: 'recipe', photo: 'javascript:alert(1)', recipe: { title: 'x'.repeat(999), id: 'ueberschreiben', imageId: 'fremd', imageUrl: 'javascript:alert(1)', source: { url: 'data:text/html,x' }, ingredients: 'kaputt', servings: -5 } });
  assert.equal(got.photo, '');
  assert.equal(got.recipe.title.length, 200);
  assert.equal(got.recipe.id, undefined);
  assert.equal(got.recipe.imageId, undefined);
  assert.equal(got.recipe.imageUrl, undefined);
  assert.equal(got.recipe.source.url, '');
  assert.deepEqual(got.recipe.ingredients, []);
  assert.equal(got.recipe.servings, 0);
});

test('keine Culina-Datei', () => {
  assert.equal(X.parseSharePackage('kein json'), null);
  assert.equal(X.parseSharePackage({ app: 'andere' }), null);
});

test('Bereiche, Tipps und Form gehen beim Teilen mit, Unsinn darin nicht', async () => {
  const r = { title: 'Nudeln', servings: 2, servingsGuess: true, yield: 'Auflaufform 30 cm', catsByHand: true, categories: ['pasta'], ingredients: [{ amount: 2, amountMax: 3, about: true, unit: 'EL', name: 'Tomatenmark' }], steps: [{ text: 'Kochen' }], tips: ['Nudelwasser aufheben.'] };
  const got = X.parseSharePackage(JSON.stringify(await X.buildRecipePackage(r, null, 'de', id))).recipe;
  assert.deepEqual([got.servingsGuess, got.yield, got.catsByHand, got.tips], [true, 'Auflaufform 30 cm', true, ['Nudelwasser aufheben.']]);
  assert.deepEqual([got.ingredients[0].amountMax, got.ingredients[0].about], [3, true]);
  const boese = X.parseSharePackage({ app: X.SHARE_APP_ID, kind: 'recipe', recipe: { title: 'x', yield: { a: 1 }, tips: 'kein Feld', servingsGuess: 'ja', ingredients: [{ amount: 5, amountMax: 2, about: 'ja', name: 'Ei' }] } }).recipe;
  for (const k of ['yield', 'tips', 'servingsGuess', 'catsByHand']) assert.ok(!(k in boese), k);
  assert.ok(!('amountMax' in boese.ingredients[0]) && !('about' in boese.ingredients[0]));
});
