// node tools/e10-diagnose.mjs (auch in der Standardsuite, Exit 1 bei Abweichungen)
// Prüft die Importentscheidung, keine echte KI, UI, Speicherung oder TikTok-Verfügbarkeit.
import { fakeStorage, kiAntwort, vorlage } from './tests/helfer.mjs';
import { fetchTikTokMeta, recipeFromLink, setKey, TIKTOK_WORKER } from '../js/ai.js';

const link = 'https://vm.tiktok.com/OfflineDemo/';
const site = 'https://kochbuch.invalid/fladen';
const ad = 'https://shop.invalid/angebot';
const mix = 'Mehl und Wasser verrühren und als Fladen ausbacken.';
const caption = 'Fladen. Zutaten: 200 g Mehl und 100 ml Wasser. Zubereitung: ' + mix;
const page = { name: 'Fladen', ingredients: ['200 g Mehl', '100 ml Wasser'], steps: [mix] };

// Festes Soll: externe Seite anfragen? Ergebnis vollständig, teilweise oder leer?
// Auch eine unvollständige KI-Antwort mit isRecipe=true muss abgefangen werden.
const cases = [
  ['Volltext', caption, false, 'fertig'],
  ['Volltext mit Werbung', caption + ' Werbung: ' + ad, false, 'fertig'],
  ['Teilrezept in g', 'Für die Fladen 200 g Mehl. Ganzes Rezept: ' + site, true, 'fertig'],
  ['Teilrezept in ml', 'Für die Fladen 100 ml Wasser. Anleitung: ' + site, true, 'fertig'],
  ['Rezeptadresse', site, true, 'fertig'],
  ['Adresse, Seite ohne Schritte', site, true, 'teil', 'noSteps'],
  ['Ungeeigneter Profil-Link', 'https://www.instagram.com/offline/', false, 'leer'],
  ['Seite unerreichbar', site, true, 'leer', 'unreachable'],
  ['Nur Zutaten', 'Zutaten für Fladen: 200 g Mehl und 100 ml Wasser.', false, 'teil'],
  ['Leere Beschreibung', '', false, 'leer'],
  ['Lange Zutatenliste', 'Zutaten für meine selbstgemachten Fladen zum Frühstück für die ganze Familie: 200 g Mehl (Weizenmehl Type 550) und 100 ml Wasser (lauwarm).', false, 'teil'],
  ['Mengen mit Profil-Link', 'Meine Zutaten: 200 g Mehl und 100 ml Wasser. Mehr auf https://www.instagram.com/offline/', false, 'teil'],
  ['Werbung ohne Mengen', 'Werbung: ' + ad, false, 'leer'],
  ['Erfundener Schritt', 'Zutaten für hausgemachte Fladen für zwei Personen: 200 g Mehl und 100 ml Wasser.', false, 'teil', 'invented'],
  ['Titel als Beleg', 'Fladen. Zutaten: 200 g Mehl und 100 ml Wasser.', false, 'teil', 'titleLine'],
];

// Simuliert eine Extraktion ausschließlich aus den tatsächlich übergebenen Testdaten.
// Die KI erkennt auch Zutatenlisten als Rezept. In den letzten Fällen erfindet sie eine Anleitung.
function extract(v) {
  const ingredients = [];
  if (v.zeile('200 g Mehl')) ingredients.push({ line: v.zeile('200 g Mehl'), amount: 200, unit: 'g', name: 'Mehl' });
  if (v.zeile('100 ml Wasser')) ingredients.push({ line: v.zeile('100 ml Wasser'), amount: 100, unit: 'ml', name: 'Wasser' });
  const steps = v.zeile(mix) ? [{ text: mix, lines: [v.zeile(mix)], minutes: 0 }] : [];
  return { isRecipe: !!ingredients.length, title: 'Fladen', language: 'de', complete: true, recipes: 1, ingredients, steps };
}

fakeStorage();
setKey('offline');
let passed = 0, falsePositive = 0;
for (const [index, [name, desc, expectPage, expectRecipe, mode]] of cases.entries()) {
  const urls = [], unexpected = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(input);
    if (url.origin === TIKTOK_WORKER && url.pathname === '/' && url.searchParams.get('url') === link)
      return Response.json({ ok: true, desc });
    if (url.origin === TIKTOK_WORKER && url.pathname === '/page') {
      urls.push(url.searchParams.get('url'));
      if (mode === 'unreachable' || urls.at(-1) !== site) return new Response(null, { status: 503 });
      return Response.json({ ok: true, url: site, recipe: mode === 'noSteps' ? { ...page, steps: [] } : page });
    }
    if (url.hostname === 'generativelanguage.googleapis.com' && url.pathname.endsWith(':generateContent')) {
      const v = vorlage(JSON.parse(init.body));
      const answer = extract(v);
      if (mode === 'titleLine') answer.steps = [{ text: 'Den Teig backen.', lines: [v.zeile('Fladen')], minutes: 0 }];
      if (mode === 'invented') answer.steps = [
        { text: mix, lines: [99], minutes: 0 },
        { text: 'Den Teig backen.', lines: [v.zeile('200 g Mehl')], minutes: 0 },
      ];
      return kiAntwort(answer);
    }
    unexpected.push(url.pathname);
    return new Response(null, { status: 400 });
  };
  const meta = await fetchTikTokMeta(link);
  const { recipe, viaLink } = await recipeFromLink(link, { meta });
  const ingredientsOK = recipe.ingredients?.length === 2 &&
    recipe.ingredients.every((item, i) => [item.amount, item.unit, item.name].join(' ') === page.ingredients[i]);
  const complete = ingredientsOK && recipe.steps?.length === 1 && recipe.steps[0].text === mix;
  const accepted = recipe.isRecipe === true;
  const actual = !accepted ? 'leer' : recipe.incomplete === true ? 'teil' : 'fertig';
  const wrongSuccess = actual === 'fertig' && (expectRecipe !== 'fertig' || !complete);
  // Antwortet die Seite gar nicht, versucht es die App genau ein zweites Mal
  const sourceOK = urls.length === Number(expectPage) * (mode === 'unreachable' ? 2 : 1) && (!expectPage || urls[0] === site) &&
    (!accepted || viaLink === (expectPage ? site : undefined));
  if (!meta || meta.desc !== desc || unexpected.length) throw Error('Unerwarteter Testaufbau: ' + name);
  const ok = sourceOK && actual === expectRecipe && !wrongSuccess &&
    (actual !== 'teil' || (ingredientsOK && recipe.steps.length === 0));
  if (ok) passed++;
  if (wrongSuccess) falsePositive++;
  console.log(index + 1, name, ok ? 'OK' : 'FEHLER', '| Seitenabruf Soll/Ist:', +expectPage, urls.length,
    '| Rezept Soll/Ist:', expectRecipe, actual, '| Zutaten/Schritte:', recipe.ingredients?.length ?? 0,
    recipe.steps?.length ?? 0, wrongSuccess ? '| fälschlich akzeptiert' : '');
}
console.log({ passed, total: cases.length, falsePositive });
if (passed !== cases.length) process.exitCode = 1;
