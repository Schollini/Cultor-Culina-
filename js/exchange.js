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
function webUrl(v) {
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

// Felder eines empfangenen Rezepts prüfen, die die App ungefragt weiterverwendet
function cleanIncoming(r) {
  const out = { ...r, categories: cleanCategories(r.categories), cuisine: cleanCuisine(r.cuisine) };
  out.source = { ...(r.source && typeof r.source === 'object' ? r.source : {}), url: webUrl(r.source?.url) };
  const credit = cleanCredit(r.imageCredit);
  if (credit) out.imageCredit = credit; else delete out.imageCredit;
  const aspect = Number(r.imageAspect);
  if (aspect > 0.2 && aspect < 5) out.imageAspect = aspect; else delete out.imageAspect;
  if (r.imageUrl) { const u = webUrl(r.imageUrl); if (u) out.imageUrl = u; else delete out.imageUrl; }
  return out;
}

function stripLocalRecipeFields(r) {
  const copy = {
    title: r.title || '',
    description: r.description || '',
    servings: r.servings || 0,
    prepMinutes: r.prepMinutes || 0,
    totalMinutes: r.totalMinutes || 0,
    difficulty: r.difficulty || '',
    ingredients: Array.isArray(r.ingredients) ? r.ingredients : [],
    steps: Array.isArray(r.steps) ? r.steps : [],
    tags: Array.isArray(r.tags) ? r.tags : [],
    categories: cleanCategories(r.categories),
    cuisine: cleanCuisine(r.cuisine),
    nutrition: r.nutrition || null,
    textLang: r.textLang || '',
    language: r.language || '',
    problem: r.problem || '',
    source: {
      kind: r.source?.kind || 'share',
      url: r.source?.url || '',
      pageIds: [],
    },
  };
  if (r.imageUrl) copy.imageUrl = r.imageUrl;
  const credit = cleanCredit(r.imageCredit);
  if (credit) copy.imageCredit = credit;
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
      photo: typeof data.photo === 'string' && data.photo.startsWith('data:image/') ? data.photo : '',
    };
  }
  if (data.kind === 'book' && data.book && Array.isArray(data.recipes)) {
    return {
      kind: 'book',
      lang: String(data.lang || '').trim().toLowerCase().slice(0, 2),
      book: data.book,
      recipes: data.recipes.filter((r) => r && typeof r === 'object' && r.title).map(cleanIncoming),
      photos: data.photos && typeof data.photos === 'object' ? data.photos : {},
    };
  }
  return null;
}
