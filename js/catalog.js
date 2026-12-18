// Kategorisierung nach Zutaten/Ernährung, Suche und Sortierung für Rezepte.

export const plain = (s) => String(s || '')
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/ß/g, 'ss')
  .toLowerCase()
  .trim();

export const CATEGORIES = [
  { id: 'pasta', label: 'Pasta', bookTitle: 'Pasta & Nudeln', theme: 'terracotta' },
  { id: 'reis', label: 'Reis', bookTitle: 'Reis-Küche', theme: 'ochre' },
  { id: 'kartoffeln', label: 'Kartoffeln', bookTitle: 'Kartoffel-Klassiker', theme: 'espresso' },
  { id: 'haehnchen', label: 'Hähnchen', bookTitle: 'Hähnchen & Geflügel', theme: 'navy' },
  { id: 'schwein', label: 'Schwein', bookTitle: 'Deftig vom Schwein', theme: 'burgundy' },
  { id: 'rind', label: 'Rind', bookTitle: 'Rind & Braten', theme: 'plum' },
  { id: 'fleisch', label: 'Fleisch', bookTitle: 'Fleisch-Küche', theme: 'espresso' },
  { id: 'vegetarisch', label: 'Vegetarisch', bookTitle: 'Vegetarische Küche', theme: 'olive' },
  { id: 'vegan', label: 'Vegan', bookTitle: 'Vegane Küche', theme: 'sage' },
];

export const categoryById = (id) => CATEGORIES.find((c) => c.id === id) || null;

export const SORTS = [
  { id: 'newest', label: 'Neueste' },
  { id: 'fast', label: 'Schnellste' },
  { id: 'az', label: 'A–Z' },
  { id: 'ingredient', label: 'Hauptzutat' },
];

const RE_PASTA = /\b(pasta|nudeln?|spaghetti|penne|rigatoni|fusilli|tagliatelle|fettuccine|linguine|lasagne|gnocchi|ravioli|tortellini|makkaroni|farfalle|orzo|udon|ramen|glasnudeln?|mienudeln?|reisnudeln?|spatzle|cannelloni|bandnudeln?|macaroni|bucatini|orecchiette|\w*nudeln?)\b/;
const RE_REIS = /\b(risotto\w*|basmati\w*|jasminreis|naturreis|milchreis|sushi\w*|paella|biryani|klebreis|wildreis|langkornreis|rundkornreis|parboiled|reis)\b/;
const RE_REIS_NOISE = /\b(reisessig|reismehl|reiswein|reispapier|reissirup|reisnudeln?|reismilch|reiswaffel\w*)\b/g;
const RE_KARTOFFEL = /\b(kartoffel\w*|susskartoffel\w*|pommes|kartoffelpuree|puree|rosti|klosse|knodel|bratkartoffeln?|ofenkartoffeln?|wedges|pellkartoffeln?|salzkartoffeln?|stampfkartoffeln?)\b/;

const RE_HAEHNCHEN = /\b(hahnchen\w*|huhn\w*|geflugel\w*|pute\w*|truthahn\w*|chicken\w*|poulet\w*|masthahn\w*|broiler\w*)\b/;
const RE_SCHWEIN = /\b(schwein\w*|\w*speck|bacon|\w*schinken|pancetta|guanciale|salami|bratwurst|chorizo|kasseler|mett\w*|spareribs|pulled pork|prosciutto|krustenbraten|schnitzel)\b/;
const RE_RIND = /\b(rind\w*|beef|roastbeef|entrecote|tafelspitz|brisket|corned beef|bolognese|gulasch|steak\w*)\b/;
const RE_OTHER_MEAT = /\b(lamm\w*|kalb\w*|ente|enten\w*|gans|ganse\w*|hirsch\w*|reh\w*|wildschwein\w*|hackfleisch|rinderhack|schweinehack|wurst\w*|salsiccia|leberkase|bresaola|carpaccio|fleisch\w*|bolognesesauce)\b/;
const RE_FISH = /\b(fisch\w*|lachs\w*|thunfisch\w*|garnele\w*|shrimps?|scampi|kabeljau|forelle\w*|dorsch|seelachs|makrele|hering|sardelle\w*|anchovis|muschel\w*|tintenfisch|calamari|krabbe\w*|hummer|matjes|pangasius|zander|dorade|fischsauce|austernsauce)\b/;

const RE_VEGAN_SUBST = /\b(vegane?[rnms]?|veggie|vegetarische?[rnms]?|pflanzliche?[rnms]?|soja|tofu|seitan|tempeh|lupinen?|erbsen?)\s*[-]?\s*(speck|bacon|schinken|salami|wurst\w*|bratwurst|schnitzel|hack\w*|fleisch|steak|gulasch|bolognese|burger|patty|parmesan|\w*kase|creme|joghurt|quark|butter|sahne|milch|mayo|mayonnaise|ei|eier)\b/g;
const RE_PLANT_DAIRY = /\b(kokosmilch|hafermilch|mandelmilch|sojamilch|reismilch|cashewmilch|dinkelmilch|pflanzenmilch|kokossahne|hafersahne|sojasahne|sojajoghurt|kokosjoghurt|kokoscreme|erdnussbutter|mandelbutter|cashewbutter|pistazienbutter|kakaobutter|sheabutter|nussbutter)\b/g;
const RE_POULTRY_CUTS = /\b(geflugel|hahnchen|huhn|puten|kalb|rind|lamm)\s*[-]?\s*(schnitzel|wurst\w*|salami|schinken|geschnetzeltes|hack)\b/g;
const RE_NON_MEAT_WORDS = /\b(blumenkohlsteak\w*|sellerieschnitzel|kohlrabischnitzel|auberginenschnitzel|fruchtfleisch|kokosfleisch|tomatenfleisch|wildkrauter|wildbeeren|wildpilze|wildreis|orangenschale|kalbsfond ersatz)\b/g;

const RE_DAIRY_EGG = /\b(\w*milch|\w*sahne|kochcreme|\w*butter|buttermilch|\w*joghurt|quark|skyr|schmand|creme fraiche|\w*kase|parmesan|pecorino|mozzarella|feta|cheddar|gouda|emmentaler|ricotta|mascarpone|burrata|halloumi|gorgonzola|camembert|brie|ei|eier|eiern|eigelb|eiweiss|vollei|honig|gelatine|schmalz|mayonnaise|ghee|molke|kefir)\b/;

export function classifyRecipe(r) {
  if (!r) return [];
  const tagsText = plain((r.tags || []).join(' '));
  const ingRaw = (r.ingredients || []).map((i) => `${i.name || ''} ${i.note || ''}`).join(' ');
  const fullText = plain(`${r.title || ''} ${r.description || ''} ${tagsText} ${ingRaw}`);

  const cleanedForMeat = fullText
    .replace(RE_VEGAN_SUBST, ' ')
    .replace(RE_NON_MEAT_WORDS, ' ');
  const cleanedForPork = cleanedForMeat.replace(RE_POULTRY_CUTS, ' ');
  const cleanedForDairy = plain(`${tagsText} ${ingRaw || r.title || ''}`)
    .replace(RE_VEGAN_SUBST, ' ')
    .replace(RE_PLANT_DAIRY, ' ');

  const hasVeganTag = /\bvegan\b/.test(tagsText) || /\bvegan\w*\b/.test(plain(r.title || ''));
  const hasVegTag = /\bvegetarisch\w*\b/.test(tagsText) || /\bvegetarisch\w*\b/.test(plain(r.title || ''));

  const out = [];
  if (RE_PASTA.test(fullText)) out.push('pasta');
  if (RE_REIS.test(fullText.replace(RE_REIS_NOISE, ' '))) out.push('reis');
  if (RE_KARTOFFEL.test(fullText)) out.push('kartoffeln');

  const isChicken = RE_HAEHNCHEN.test(cleanedForMeat);
  const isPork = RE_SCHWEIN.test(cleanedForPork);
  const isBeef = RE_RIND.test(cleanedForMeat);
  const isOtherMeat = RE_OTHER_MEAT.test(cleanedForMeat);
  const isMeat = !hasVeganTag && !hasVegTag && (isChicken || isPork || isBeef || isOtherMeat);
  const isFish = !hasVeganTag && !hasVegTag && RE_FISH.test(cleanedForMeat);

  if (isChicken && !hasVeganTag && !hasVegTag) out.push('haehnchen');
  if (isPork && !hasVeganTag && !hasVegTag) out.push('schwein');
  if (isBeef && !hasVeganTag && !hasVegTag) out.push('rind');
  if (isMeat) out.push('fleisch');

  const hasIngs = (r.ingredients?.length || 0) > 0;
  const nonVeg = isMeat || isFish;
  const isVegetarian = hasVegTag || hasVeganTag || (hasIngs && !nonVeg);
  const isVegan = hasVeganTag || (hasIngs && !nonVeg && !RE_DAIRY_EGG.test(cleanedForDairy));

  if (isVegetarian) out.push('vegetarisch');
  if (isVegan) out.push('vegan');

  return out;
}

export function primaryCategory(r) {
  const cats = classifyRecipe(r);
  const main = cats.find((c) => c !== 'vegetarisch' && c !== 'vegan');
  if (main) return main;
  if (cats.includes('vegan')) return 'vegan';
  if (cats.includes('vegetarisch')) return 'vegetarisch';
  return '';
}

export function categoryCounts(recipes = []) {
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c.id, 0]));
  for (const r of recipes) {
    for (const id of classifyRecipe(r)) {
      if (id in counts) counts[id] += 1;
    }
  }
  return counts;
}

export function filterAndSortRecipes(recipes = [], { query = '', category = 'all', sort = 'newest' } = {}) {
  const words = plain(query).split(/\s+/).filter(Boolean);
  const filtered = recipes.filter((r) => {
    const cats = classifyRecipe(r);
    if (category && category !== 'all' && !cats.includes(category)) return false;
    if (!words.length) return true;
    const catLabels = cats.map((id) => categoryById(id)?.label || id).join(' ');
    const hay = plain([r.title, r.description, catLabels, ...(r.tags || []), ...(r.ingredients || []).map((i) => i.name)].join(' '));
    return words.every((w) => hay.includes(w));
  });

  const sorted = [...filtered];
  if (sort === 'fast') {
    sorted.sort((a, b) => (a.totalMinutes || 9999) - (b.totalMinutes || 9999) || (a.title || '').localeCompare(b.title || '', 'de'));
  } else if (sort === 'az') {
    sorted.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'de'));
  } else if (sort === 'ingredient') {
    sorted.sort((a, b) => {
      const ca = categoryById(primaryCategory(a))?.label || '\uffff';
      const cb = categoryById(primaryCategory(b))?.label || '\uffff';
      return ca.localeCompare(cb, 'de') || (a.title || '').localeCompare(b.title || '', 'de');
    });
  } else {
    sorted.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }
  return sorted;
}
