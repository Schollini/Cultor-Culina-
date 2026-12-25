// Sprachübergreifende Tauschpakete (.culina.json) für einzelne Rezepte und ganze Kochbücher.

import { CATEGORIES, CUISINES } from './catalog.js';

export const SHARE_APP_ID = 'cultor-culina-share';

export function safeFilename(title, fallback = 'Culina-Rezept') {
  const cleaned = String(title || '')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 48);
  return `${cleaned || fallback}.culina.json`;
}

// Nur echte Web-Adressen übernehmen (Tauschpakete kommen von anderen Geräten)
export function webUrl(v) {
  try {
    const u = new URL(String(v || ''));
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  } catch { return ''; }
}

const cleanCategories = (v) => (Array.isArray(v) ? CATEGORIES.map((c) => c.id).filter((id) => v.includes(id)) : []);
const cleanCuisine = (v) => (v === 'none' || CUISINES.some((c) => c.id === v) ? v : '');

// Bildnachweis freier Fotos muss mit dem Foto mitwandern
function cleanCredit(c) {
  const url = webUrl(c?.url);
  if (!url) return null;
  const out = { url };
  for (const k of ['source', 'article', 'author', 'license']) if (typeof c[k] === 'string' && c[k]) out[k] = c[k].slice(0, 200);
  if (c.symbol) out.symbol = true;
  return out;
}

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v, max) => { const n = Number(v); return n > 0 && n <= max ? n : 0; };
const rows = (v, max) => (Array.isArray(v) ? v.slice(0, max).filter((x) => x && typeof x === 'object') : []);

function cleanNutrition(n) {
  if (!n || typeof n !== 'object') return null;
  const out = {};
  for (const k of ['per100g', 'perServing']) {
    if (!n[k] || typeof n[k] !== 'object') continue;
    out[k] = {};
    for (const f of ['kcal', 'protein', 'carbs', 'fat', 'fiber', 'grams']) out[k][f] = num(n[k][f], 1e5);
  }
  if (!out.per100g && !out.perServing) return null;
  if (typeof n.note === 'string') out.note = n.note.slice(0, 500);
  return out;
}

// Ein empfangenes Rezept kommt von einem fremden Gerät: nur bekannte Felder in der richtigen Form übernehmen
function cleanIncoming(r) {
  const opts = Array.isArray(r.servingOptions) ? r.servingOptions.slice(0, 6).map((v) => num(v, 1000)) : [];
  const columns = opts.length >= 2 && opts.every(Boolean) ? opts : null;
  const perColumn = (i) => (columns && Array.isArray(i.amounts) && i.amounts.length === columns.length ? { amounts: i.amounts.map((v) => num(v, 1e6)) } : {});
  const range = (i) => ({ ...(num(i.amount, 1e6) && num(i.amountMax, 1e6) > num(i.amount, 1e6) ? { amountMax: num(i.amountMax, 1e6) } : {}), ...(i.about === true ? { about: true } : {}) });
  const tips = (Array.isArray(r.tips) ? r.tips : []).map((x) => str(x, 1000)).filter(Boolean).slice(0, 30);
  const out = {
    title: str(r.title, 200),
    description: str(r.description, 3000),
    servings: num(r.servings, 1000),
    ...(r.servingsGuess === true ? { servingsGuess: true } : {}),
    ...(r.pieces === true ? { pieces: true } : {}),
    ...(str(r.yield, 200) ? { yield: str(r.yield, 200) } : {}),
    ...(columns ? { servingOptions: columns } : {}),
    prepMinutes: num(r.prepMinutes, 1e5),
    totalMinutes: num(r.totalMinutes, 1e5),
    difficulty: str(r.difficulty, 40),
    ingredients: rows(r.ingredients, 300).map((i) => ({ amount: num(i.amount, 1e6), ...range(i), unit: str(i.unit, 40), name: str(i.name, 300), note: str(i.note, 500), group: str(i.group, 120), ...perColumn(i) })),
    steps: rows(r.steps, 200).map((s) => ({ text: str(s.text, 5000), minutes: num(s.minutes, 1e5) })),
    ...(tips.length ? { tips } : {}),
    tags: (Array.isArray(r.tags) ? r.tags : []).filter((x) => typeof x === 'string').slice(0, 30).map((x) => x.slice(0, 60)),
    categories: cleanCategories(r.categories),
    ...(r.catsByHand === true ? { catsByHand: true } : {}),
    cuisine: cleanCuisine(r.cuisine),
    nutrition: cleanNutrition(r.nutrition),
    textLang: str(r.textLang, 2),
    language: str(r.language, 40),
    problem: str(r.problem, 1000),
    ...(r.incomplete === true ? { incomplete: true } : {}),
    source: { kind: 'share', url: webUrl(r.source?.url), pageIds: [] },
  };
  if (Number.isInteger(r._idx)) out._idx = r._idx;
  const credit = cleanCredit(r.imageCredit);
  if (credit) out.imageCredit = credit;
  if (['clean', 'new'].includes(r.imageAi)) out.imageAi = r.imageAi;
  const aspect = Number(r.imageAspect);
  if (aspect > 0.2 && aspect < 5) out.imageAspect = aspect;
  const image = webUrl(r.imageUrl);
  if (image) out.imageUrl = image;
  return out;
}
const cleanPhoto = (v) => (typeof v === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(v) ? v : '');
function cleanBook(b) {
  return {
    title: str(b.title, 200), subtitle: str(b.subtitle, 300), theme: str(b.theme, 20),
    coverStyle: b.coverStyle === 'art' ? 'art' : 'framed', mode: b.mode === 'auto' ? 'auto' : 'manual',
    category: cleanCategories([b.category])[0] || '', cuisine: cleanCuisine(b.cuisine),
  };
}

function stripLocalRecipeFields(r) {
  const copy = {
    title: r.title || '',
    description: r.description || '',
    servings: r.servings || 0,
    ...(r.servingsGuess ? { servingsGuess: true } : {}),
    ...(r.pieces ? { pieces: true } : {}),
    ...(r.yield ? { yield: r.yield } : {}),
    ...(r.servingOptions ? { servingOptions: r.servingOptions } : {}),
    prepMinutes: r.prepMinutes || 0,
    totalMinutes: r.totalMinutes || 0,
    difficulty: r.difficulty || '',
    ingredients: Array.isArray(r.ingredients) ? r.ingredients : [],
    steps: Array.isArray(r.steps) ? r.steps : [],
    ...(r.tips?.length ? { tips: r.tips } : {}),
    tags: Array.isArray(r.tags) ? r.tags : [],
    categories: cleanCategories(r.categories),
    ...(r.catsByHand ? { catsByHand: true } : {}),
    cuisine: cleanCuisine(r.cuisine),
    nutrition: r.nutrition || null,
    textLang: r.textLang || '',
    language: r.language || '',
    problem: r.problem || '',
    ...(r.incomplete === true ? { incomplete: true } : {}),
    source: {
      kind: r.source?.kind || 'share',
      url: r.source?.url || '',
      pageIds: [],
    },
  };
  if (r.imageUrl) copy.imageUrl = r.imageUrl;
  const credit = cleanCredit(r.imageCredit);
  if (credit) copy.imageCredit = credit;
  if (r.imageAi) copy.imageAi = r.imageAi;
  if (r.imageAspect) copy.imageAspect = r.imageAspect;
  return copy;
}

export async function buildRecipePackage(recipe, photoBlob, lang, { shrink, toDataUrl }) {
  let photo = '';
  if (photoBlob) {
    const small = await shrink(photoBlob, 1000, null, 0.8);
    photo = await toDataUrl(small);
  }
  return {
    app: SHARE_APP_ID,
    version: 1,
    kind: 'recipe',
    lang: lang || recipe.textLang || 'de',
    exportedAt: new Date().toISOString(),
    recipe: stripLocalRecipeFields(recipe),
    photo,
  };
}

export async function buildBookPackage(book, bookRecipes, photoMap, lang, { shrink, toDataUrl }) {
  const cleanRecipes = [];
  const photos = {};
  for (let i = 0; i < bookRecipes.length; i += 1) {
    const r = bookRecipes[i];
    const clean = stripLocalRecipeFields(r);
    clean._idx = i;
    cleanRecipes.push(clean);
    const blob = r.imageId ? photoMap.get(r.imageId) : null;
    if (blob) {
      const small = await shrink(blob, 900, null, 0.78);
      photos[String(i)] = await toDataUrl(small);
    }
  }
  return {
    app: SHARE_APP_ID,
    version: 1,
    kind: 'book',
    lang: lang || 'de',
    exportedAt: new Date().toISOString(),
    book: {
      title: book.title || '',
      subtitle: book.subtitle || '',
      theme: book.theme || 'terracotta',
      coverStyle: book.coverStyle === 'art' ? 'art' : 'framed',
      mode: book.mode || 'manual',
      category: book.category || '',
      cuisine: book.cuisine || '',
    },
    recipes: cleanRecipes,
    photos,
  };
}

// Eigene Sicherungsdatei vor dem Laden prüfen: nur Einträge in der richtigen Form, Fotos nur als
// eingebettete Daten (eine manipulierte Datei darf die App nichts aus dem Netz holen lassen)
export function cleanBackup(data) {
  const entries = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object' && typeof x.id === 'string' && x.id) : []);
  const photos = data?.photos && typeof data.photos === 'object' ? Object.entries(data.photos) : [];
  return {
    recipes: entries(data?.recipes),
    shopping: entries(data?.shopping),
    books: entries(data?.books),
    photos: photos.filter(([, d]) => typeof d === 'string' && d.startsWith('data:')),
  };
}

export function parseSharePackage(raw) {
  let data = raw;
  if (typeof raw === 'string') {
    try { data = JSON.parse(raw); } catch { return null; }
  }
  if (!data || data.app !== SHARE_APP_ID) return null;
  if (data.kind === 'recipe' && data.recipe && typeof data.recipe === 'object') {
    return {
      kind: 'recipe',
      lang: String(data.lang || data.recipe.textLang || '').trim().toLowerCase().slice(0, 2),
      recipe: cleanIncoming(data.recipe),
      photo: cleanPhoto(data.photo),
    };
  }
  if (data.kind === 'book' && data.book && Array.isArray(data.recipes)) {
    return {
      kind: 'book',
      lang: String(data.lang || '').trim().toLowerCase().slice(0, 2),
      book: cleanBook(data.book),
      recipes: rows(data.recipes, 500).map(cleanIncoming).filter((r) => r.title),
      photos: Object.fromEntries(Object.entries(data.photos && typeof data.photos === 'object' ? data.photos : {}).map(([k, v]) => [k, cleanPhoto(v)])),
    };
  }
  return null;
}
