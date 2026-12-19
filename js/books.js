// Kochbücher fürs Bücherregal: eigene Sammlungen, Einband-Farben & automatische Erstellung nach Zutaten/Ländern.
import { CATEGORIES, CUISINES, categoryById, cuisineById, classifyRecipe, classifyCuisine } from './catalog.js';
import { listChanged } from './account.js';
import { catLabel, catBookTitle, cuiLabel, cuiBookTitle, t } from './i18n.js';

const STORAGE_KEY = 'culina.books';

export const BOOK_THEMES = [
  { id: 'terracotta', label: 'Paprika', bg: '#A84227', dark: '#7C2B16', ink: '#FFF4E6', trim: '#E7BA73', art: './img/book-terracotta.jpg' },
  { id: 'olive', label: 'Kräuter', bg: '#4F6D34', dark: '#374E22', ink: '#F6F4E8', trim: '#D6C88B', art: './img/book-olive.jpg' },
  { id: 'navy', label: 'Mitternacht', bg: '#2B4360', dark: '#1B2D44', ink: '#F3F6FA', trim: '#D8B979', art: './img/book-navy.jpg' },
  { id: 'plum', label: 'Pflaume', bg: '#6A3550', dark: '#4B2237', ink: '#FAF0F5', trim: '#E0B995', art: './img/book-plum.jpg' },
  { id: 'ochre', label: 'Safran', bg: '#B27C28', dark: '#835815', ink: '#FFF9EC', trim: '#F6DFAB', art: './img/book-ochre.jpg' },
  { id: 'espresso', label: 'Espresso', bg: '#4A3528', dark: '#2E1F16', ink: '#F7EFE6', trim: '#D5AE78', art: './img/book-espresso.jpg' },
  { id: 'sage', label: 'Salbei', bg: '#4B7A69', dark: '#33584B', ink: '#F2FAF6', trim: '#DAE5CE', art: './img/book-sage.jpg' },
  { id: 'burgundy', label: 'Bordeaux', bg: '#7E2931', dark: '#57191F', ink: '#FDF1EE', trim: '#E3BE86', art: './img/book-burgundy.jpg' },
];

export const themeById = (id) => BOOK_THEMES.find((t) => t.id === id) || BOOK_THEMES[0];

// Automatische Kochbücher passen ihren Titel & Untertitel an die aktuelle App-Sprache an
export function displayTitle(book) {
  if (!book) return '';
  if (book.mode === 'auto' && !book.customTitle) {
    if (book.cuisine) return cuiBookTitle(book.cuisine);
    if (book.category) return catBookTitle(book.category);
  }
  return book.title || '';
}

export function displaySubtitle(book) {
  if (!book) return '';
  if (book.mode === 'auto' && !book.customTitle) {
    const topic = book.cuisine ? cuiLabel(book.cuisine) : book.category ? catLabel(book.category) : '';
    if (topic) return t('book_auto_sub', { topic });
  }
  return book.subtitle || '';
}

export function getBooks() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((b) => b && b.id && b.title) : [];
  } catch {
    return [];
  }
}

export function saveBooks(list, { quiet = false } = {}) {
  const clean = Array.isArray(list) ? list : [];
  const before = quiet ? null : getBooks();
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(clean)); } catch { /* voll */ }
  if (before) listChanged('b', before, clean);
  return clean;
}

export const bookById = (id) => getBooks().find((b) => b.id === id) || null;

export function upsertBook(book) {
  const list = getBooks();
  const isAuto = book.mode === 'auto' && !!(book.category || book.cuisine);
  const next = {
    id: book.id,
    title: String(book.title || 'Mein Kochbuch').trim(),
    subtitle: String(book.subtitle || '').trim(),
    customTitle: book.customTitle !== undefined ? !!book.customTitle : !isAuto,
    theme: themeById(book.theme).id,
    coverStyle: book.coverStyle === 'art' ? 'art' : 'framed',
    mode: isAuto ? 'auto' : 'manual',
    category: isAuto && !book.cuisine ? (book.category || '') : '',
    cuisine: isAuto && book.cuisine ? book.cuisine : '',
    recipeIds: Array.isArray(book.recipeIds) ? [...new Set(book.recipeIds)] : [],
    excludedIds: Array.isArray(book.excludedIds) ? [...new Set(book.excludedIds)] : [],
    createdAt: book.createdAt || new Date().toISOString(),
  };
  if (book.textLang) next.textLang = String(book.textLang).toLowerCase().slice(0, 2);
  if (book.i18n && typeof book.i18n === 'object') next.i18n = book.i18n;
  const idx = list.findIndex((b) => b.id === next.id);
  if (idx >= 0) list[idx] = next;
  else list.unshift(next);
  return saveBooks(list);
}

export function deleteBook(id) {
  return saveBooks(getBooks().filter((b) => b.id !== id));
}

export function removeRecipeFromBook(bookId, recipeId) {
  const book = bookById(bookId);
  if (!book || !recipeId) return null;
  const recipeIds = (book.recipeIds || []).filter((id) => id !== recipeId);
  const excludedIds = book.mode === 'auto'
    ? [...new Set([...(book.excludedIds || []), recipeId])]
    : (book.excludedIds || []);
  upsertBook({ ...book, recipeIds, excludedIds });
  return bookById(bookId);
}

export function restoreRecipeInBook(bookId, recipeId, { wasManual = false } = {}) {
  const book = bookById(bookId);
  if (!book || !recipeId) return null;
  const excludedIds = (book.excludedIds || []).filter((id) => id !== recipeId);
  const recipeIds = wasManual
    ? [...new Set([...(book.recipeIds || []), recipeId])]
    : (book.recipeIds || []);
  upsertBook({ ...book, recipeIds, excludedIds });
  return bookById(bookId);
}

export function restoreAllExcludedInBook(bookId) {
  const book = bookById(bookId);
  if (!book) return null;
  upsertBook({ ...book, excludedIds: [] });
  return bookById(bookId);
}

export function recipesForBook(book, allRecipes = []) {
  if (!book) return [];
  const byId = new Map(allRecipes.map((r) => [r.id, r]));
  const excluded = new Set(book.excludedIds || []);
  const out = [];
  const seen = new Set();
  if (book.mode === 'auto' && (book.category || book.cuisine)) {
    for (const r of allRecipes) {
      if (excluded.has(r.id)) continue;
      const ok = book.cuisine ? classifyCuisine(r).includes(book.cuisine) : classifyRecipe(r).includes(book.category);
      if (ok) {
        out.push(r);
        seen.add(r.id);
      }
    }
  }
  for (const rid of book.recipeIds || []) {
    if (!excluded.has(rid) && !seen.has(rid) && byId.has(rid)) {
      out.push(byId.get(rid));
      seen.add(rid);
    }
  }
  return out;
}

export function suggestAutoBooks(allRecipes = [], existingBooks = getBooks()) {
  const out = [];
  for (const cat of CATEGORIES) {
    const count = allRecipes.filter((r) => classifyRecipe(r).includes(cat.id)).length;
    if (!count) continue;
    const exists = existingBooks.some((b) => b.mode === 'auto' && b.category === cat.id);
    out.push({
      key: `cat:${cat.id}`,
      kind: 'category',
      category: cat.id,
      title: catBookTitle(cat.id),
      subtitle: t('book_auto_sub', { topic: catLabel(cat.id) }),
      theme: cat.theme,
      count,
      exists,
    });
  }
  for (const cui of CUISINES) {
    const count = allRecipes.filter((r) => classifyCuisine(r).includes(cui.id)).length;
    if (!count) continue;
    const exists = existingBooks.some((b) => b.mode === 'auto' && b.cuisine === cui.id);
    out.push({
      key: `cui:${cui.id}`,
      kind: 'cuisine',
      cuisine: cui.id,
      title: cuiBookTitle(cui.id),
      subtitle: t('book_auto_sub', { topic: cuiLabel(cui.id) }),
      theme: cui.theme,
      count,
      exists,
    });
  }
  return out.sort((a, b) => b.count - a.count);
}

export function createAutoBooks(keys, allRecipes = [], makeId) {
  const list = getBooks();
  const added = [];
  for (const raw of keys || []) {
    const isCuisine = String(raw).startsWith('cui:');
    const id = String(raw).replace(/^(cat:|cui:)/, '');
    if (isCuisine) {
      const cui = cuisineById(id);
      if (!cui) continue;
      if (list.some((b) => b.mode === 'auto' && b.cuisine === cui.id)) continue;
      if (!allRecipes.some((r) => classifyCuisine(r).includes(cui.id))) continue;
      const book = {
        id: makeId(),
        title: cui.bookTitle,
        subtitle: t('book_auto_sub', { topic: cui.label }),
        customTitle: false,
        theme: cui.theme,
        mode: 'auto',
        category: '',
        cuisine: cui.id,
        recipeIds: [],
        createdAt: new Date().toISOString(),
      };
      list.push(book);
      added.push(book);
    } else {
      const cat = categoryById(id);
      if (!cat) continue;
      if (list.some((b) => b.mode === 'auto' && b.category === cat.id)) continue;
      if (!allRecipes.some((r) => classifyRecipe(r).includes(cat.id))) continue;
      const book = {
        id: makeId(),
        title: cat.bookTitle,
        subtitle: t('book_auto_sub', { topic: cat.label }),
        customTitle: false,
        theme: cat.theme,
        mode: 'auto',
        category: cat.id,
        cuisine: '',
        recipeIds: [],
        createdAt: new Date().toISOString(),
      };
      list.push(book);
      added.push(book);
    }
  }
  if (added.length) saveBooks(list);
  return { added, books: list };
}

export function shelfRows(books = [], perRow = 5) {
  if (!books.length) return [];
  const size = Math.max(1, perRow);
  const rows = [];
  for (let i = 0; i < books.length; i += size) rows.push(books.slice(i, i + size));
  return rows;
}
