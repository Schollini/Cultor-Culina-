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
