// Cultor Culina – digitales Kochbuch. Rezepte aus Kochbuch-Fotos, Video-Links und Text.
import * as DB from './db.js';
import * as AI from './ai.js';
import * as Img from './images.js';
import { icon } from './icons.js';
import * as Catalog from './catalog.js';
import * as Books from './books.js';

export const APP_VERSION = '0.6.0';
const app = document.getElementById('app');
const photoInput = document.getElementById('photo-input');
const videoInput = document.getElementById('video-input');
const ownInput = document.getElementById('own-input');
const importInput = document.getElementById('import-input');

// ---------- Hilfen
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
const ls = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* voll */ } },
};
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} Std${m % 60 ? ` ${m % 60} Min` : ''}` : `${m} Min`);
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
const plain = Catalog.plain;

// Mengen schön: 0,5 → ½, 1,25 → 1¼
const FRAC = [[0.25, '¼'], [0.333, '⅓'], [0.5, '½'], [0.667, '⅔'], [0.75, '¾']];
function fmtAmount(a) {
  if (!a) return '';
  const whole = Math.floor(a + 1e-9);
  const rest = a - whole;
  if (rest < 0.03) return String(whole);
  const f = FRAC.find(([v]) => Math.abs(rest - v) < 0.04);
  if (f && a < 20) return `${whole || ''}${f[1]}`;
  return (Math.round(a * (a < 10 ? 10 : 1)) / (a < 10 ? 10 : 1)).toLocaleString('de-DE');
}
// Große Gramm- und Milliliterzahlen runden
function scaleAmount(i, k) {
  if (!i.amount) return 0;
  const v = i.amount * k;
  return /^(g|ml)$/i.test(i.unit) && v >= 50 ? Math.round(v / 5) * 5 : v;
}

let toastTimer = 0;
function toast(text, action = null, ms = 3500) {
  let el = document.querySelector('.toast');
  if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.append(el); }
  el.innerHTML = `<span>${esc(text)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
  if (action) el.querySelector('button').onclick = () => { el.classList.remove('show'); action.run(); };
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

// ---------- Daten im Speicher
let recipes = [];
const photos = new Map(); // id → Blob (nur Bilder der Gerichte, Seitenfotos werden bei Bedarf geladen)
async function loadAll() {
  recipes = (await DB.allRecipes()).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  await Promise.all(recipes.filter((r) => r.imageId && !photos.has(r.imageId)).map(async (r) => { photos.set(r.imageId, await DB.getPhoto(r.imageId)); }));
}
const byId = (id) => recipes.find((r) => r.id === id);
function imageUrl(r) {
  if (r.imageId && photos.get(r.imageId)) return Img.urlFor(r.imageId, photos.get(r.imageId));
  return r.imageUrl || '';
}

// Einkaufsliste: klein, darum in localStorage
const shopping = () => ls.get('culina.shopping', []);
const setShopping = (l) => ls.set('culina.shopping', l);

// ---------- Router
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [page, ...rest] = h.split('/');
  return { page: page || 'home', arg: decodeURIComponent(rest.join('/')) };
}
function render() {
  const { page, arg } = route();
  const views = {
    home: viewHome,
    regal: viewShelf,
    buch: () => viewBook(arg),
    r: () => viewRecipe(arg),
    neu: viewNew,
    einkauf: viewShopping,
    einstellungen: viewSettings,
    bearbeiten: () => viewEdit(arg),
  };
  const html = (views[page] || viewHome)();
  if (html == null) return;
  app.innerHTML = html;
  document.body.classList.toggle('no-tabbar', page === 'r' || page === 'neu' || page === 'bearbeiten' || page === 'buch');
  const activeTab = page === 'r' ? 'home' : page === 'buch' ? 'regal' : page;
  document.querySelectorAll('.tabbar a').forEach((a) => a.setAttribute('aria-current', String(a.dataset.tab === activeTab)));
  afterRender(page, arg);
}
window.addEventListener('hashchange', () => { window.scrollTo(0, 0); render(); });
// Lädt ein Vorschaubild aus dem Netz nicht (offline, Video gelöscht), zeigen wir den Topf statt eines kaputten Bildes.
document.addEventListener('error', (e) => {
  const im = e.target;
  if (!(im instanceof HTMLImageElement)) return;
  const box = im.closest('.rc-img, .hero');
  if (!box) return;
  const ph = document.createElement('span');
  ph.className = box.classList.contains('hero') ? 'hero-ph' : 'rc-ph';
  ph.innerHTML = icon.pot;
  im.replaceWith(ph);
}, true);

// ---------- Startseite: alle Rezepte
let query = '';
let catFilter = 'all';
let cuisineFilter = 'all';
let sortBy = 'newest';

function card(r) {
  const img = imageUrl(r);
  const cat = Catalog.categoryById(Catalog.primaryCategory(r));
  const cui = Catalog.cuisineById(Catalog.primaryCuisine(r));
  const badge = cat?.label || cui?.label || '';
  const time = r.totalMinutes ? fmtMin(r.totalMinutes) : '';
  const metaParts = [cat && cui ? cui.label : '', r.servings ? plural(r.servings, 'Portion', 'Portionen') : '', r.difficulty ? r.difficulty[0].toUpperCase() + r.difficulty.slice(1) : ''].filter(Boolean);
  return `<a class="rcard" href="#/r/${esc(r.id)}">
    <span class="rc-img">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : `<span class="rc-ph">${icon.pot}</span>`}
      ${badge || time ? `<span class="rc-badges">${badge ? `<span class="rc-cat">${esc(badge)}</span>` : '<span></span>'}${time ? `<span class="rc-time">${esc(time)}</span>` : ''}</span>` : ''}
    </span>
    <span class="rc-body">
      <span class="rc-title">${esc(r.title)}</span>
      <span class="rc-meta">${esc(metaParts.join(' · ') || (r.tags || []).slice(0, 2).join(' · ') || 'Rezept')}</span>
    </span>
  </a>`;
}

function filterBarHtml({ cat = 'all', cuisine = 'all', sort = 'newest', count = 0, actOpen = 'open-filter', actClear = 'clear-one', bookId = '' } = {}) {
  const catLbl = cat !== 'all' ? (Catalog.categoryById(cat)?.label || cat) : 'Zutat';
  const cuiLbl = cuisine !== 'all' ? (Catalog.cuisineById(cuisine)?.label || cuisine) : 'Land';
  const sortLbl = Catalog.SORTS.find((s) => s.id === sort)?.label || 'Sortierung';
  const idAttr = bookId ? ` data-id="${esc(bookId)}"` : '';
  const active = [];
  if (cat !== 'all') active.push(['cat', catLbl]);
  if (cuisine !== 'all') active.push(['cuisine', cuiLbl]);
  if (sort !== 'newest') active.push(['sort', sortLbl]);
  return `<div class="filter-bar" role="group" aria-label="Filter und Sortierung">
      <button class="fbtn${cat !== 'all' ? ' is-on' : ''}" type="button" data-act="${actOpen}" data-part="cat"${idAttr}>${icon.filter}<span>${esc(catLbl)}</span></button>
      <button class="fbtn${cuisine !== 'all' ? ' is-on' : ''}" type="button" data-act="${actOpen}" data-part="cuisine"${idAttr}>${icon.globe}<span>${esc(cuiLbl)}</span></button>
      <button class="fbtn${sort !== 'newest' ? ' is-on' : ''}" type="button" data-act="${actOpen}" data-part="sort"${idAttr}>${icon.sort}<span>${esc(sortLbl)}</span></button>
    </div>
    ${active.length ? `<div class="active-filters">
      <span class="af-count">${plural(count, 'Treffer', 'Treffer')}</span>
      ${active.map(([k, lbl]) => `<button class="af-chip" type="button" data-act="${actClear}" data-k="${k}"${idAttr}>${esc(lbl)} ×</button>`).join('')}
    </div>` : ''}`;
}

function viewHome() {
  document.title = 'Cultor Culina';
  if (!recipes.length) {
    return `<header class="page-hero"><h1 class="display">Rezepte</h1><p class="hero-sub">Dein digitales Kochbuch.</p></header>
      <div class="empty">
        <span class="empty-art">${icon.book}</span>
        <p>Fotografier ein Rezept aus deinem Kochbuch oder füg den Link zu einem Koch-Video ein. Die App macht daraus ein Rezept zum Nachkochen.</p>
        <div class="btn-col">
          <button class="btn primary block" type="button" data-act="add-photo">${icon.camera}Kochbuchseite fotografieren</button>
          <button class="btn outline block" type="button" data-act="add-link">${icon.link}Video- oder Rezept-Link einfügen</button>
          <button class="btn outline block" type="button" data-act="add-video">${icon.video}TikTok- / Koch-Video auswählen</button>
          <button class="link-btn" type="button" data-act="add-text">${icon.text}Rezepttext einfügen</button>
        </div>
      </div>`;
  }
  const list = Catalog.filterAndSortRecipes(recipes, { query, category: catFilter, cuisine: cuisineFilter, sort: sortBy });
  return `<header class="page-hero"><h1 class="display">Rezepte</h1><p class="hero-sub">${plural(recipes.length, 'Rezept', 'Rezepte')} in deinem Kochbuch</p></header>
    <label class="search search-top">${icon.search}<span class="visually-hidden">Rezepte durchsuchen</span><input type="search" id="q" placeholder="Rezept oder Zutat suchen" value="${esc(query)}" autocomplete="off"></label>
    ${filterBarHtml({ cat: catFilter, cuisine: cuisineFilter, sort: sortBy, count: list.length })}
    ${list.length
      ? `<div class="rgrid">${list.map(card).join('')}</div>`
      : `<div class="empty-filter"><p class="muted">Keine Rezepte gefunden.</p>
          <button class="btn outline sm" type="button" data-act="reset-filters">Alle Rezepte zeigen</button></div>`}
    <button class="fab" type="button" data-act="add" aria-label="Rezept hinzufügen">${icon.plus}</button>`;
}

// ---------- Bücherregal (eigene & automatische Kochbücher)
let shelfMode = ls.get('culina.shelfMode', 'spines') || 'spines';
let pulledBookId = '';
const bookState = new Map(); // bookId -> { page, filter, cuisine, sort, anim }

const bookTopic = (book) => {
  if (book?.mode !== 'auto') return null;
  if (book.cuisine) return Catalog.cuisineById(book.cuisine);
  if (book.category) return Catalog.categoryById(book.category);
  return null;
};

function bookCollageHtml(list) {
  const imgs = list.map((r) => imageUrl(r)).filter(Boolean).slice(0, 4);
  if (!imgs.length) return `<span class="bc-art">${icon.pot}</span>`;
  if (imgs.length === 1) return `<img src="${esc(imgs[0])}" alt="" loading="lazy">`;
  return `<span class="bc-mosaic">${imgs.slice(0, 4).map((u) => `<img src="${esc(u)}" alt="" loading="lazy">`).join('')}</span>`;
}

function pulledBookPreviewHtml(book, list) {
  const t = Books.themeById(book.theme);
  const topic = bookTopic(book);
  const sub = book.subtitle || (topic ? `Automatisch (${topic.label})` : 'Eigenes Kochbuch');
  return `<div class="book-pull-preview" style="--b-bg:${t.bg};--b-dark:${t.dark};--b-ink:${t.ink};--b-trim:${t.trim}">
    <a class="bpp-cover" href="#/buch/${esc(book.id)}" aria-label="${esc(book.title)} aufschlagen">
      <span class="bc-spine"></span>
      <span class="bpp-media">${bookCollageHtml(list)}</span>
    </a>
    <div class="bpp-info">
      ${topic ? `<span class="bpp-tag">${esc(topic.label)}</span>` : ''}
      <b>${esc(book.title)}</b>
      <p>${esc(sub)} · ${plural(list.length, 'Rezept', 'Rezepte')}</p>
      <div class="bpp-actions">
        <a class="btn primary sm" href="#/buch/${esc(book.id)}">${icon.bookOpen}Aufschlagen</a>
        <button class="icon-btn" type="button" data-act="book-edit" data-id="${esc(book.id)}" aria-label="Kochbuch bearbeiten">${icon.edit}</button>
        <button class="icon-btn" type="button" data-act="spine-close" aria-label="Zurückstellen">${icon.close}</button>
      </div>
    </div>
  </div>`;
}

function spineHtml(book, list, idx) {
  const t = Books.themeById(book.theme);
  const pulled = pulledBookId === book.id;
  const w = Math.max(44, Math.min(54, 42 + list.length * 2));
  const h = 166 + ((idx * 17) % 24);
  return `<button class="book-spine${pulled ? ' pulled' : ''}" type="button" data-act="spine-tap" data-id="${esc(book.id)}"
    style="--b-bg:${t.bg};--b-dark:${t.dark};--b-ink:${t.ink};--b-trim:${t.trim};--b-w:${w}px;--b-h:${h}px"
    aria-pressed="${pulled}" title="${esc(book.title)}">
    <span class="sp-top"></span>
    <span class="sp-band"></span>
    <span class="sp-title">${esc(book.title)}</span>
    <span class="sp-meta">${list.length}</span>
    <span class="sp-band"></span>
  </button>`;
}

function coverCardHtml(book, list) {
  const t = Books.themeById(book.theme);
  const topic = bookTopic(book);
  return `<div class="book-cover-wrap">
    <a class="book-cover-card" href="#/buch/${esc(book.id)}" style="--b-bg:${t.bg};--b-dark:${t.dark};--b-ink:${t.ink};--b-trim:${t.trim}">
      <span class="bc-spine"></span>
      <span class="bc-photo">${bookCollageHtml(list)}</span>
      <span class="bc-plate">
        ${topic ? `<small>${esc(topic.label)}</small>` : ''}
        <b>${esc(book.title)}</b>
        <span>${plural(list.length, 'Rezept', 'Rezepte')}</span>
      </span>
      <span class="bc-pages"></span>
    </a>
    <button class="bc-edit" type="button" data-act="book-edit" data-id="${esc(book.id)}" aria-label="${esc(book.title)} bearbeiten">${icon.edit}</button>
  </div>`;
}

function viewShelf() {
  document.title = 'Bücherregal · Cultor Culina';
  const books = Books.getBooks();
  const suggestions = Books.suggestAutoBooks(recipes, books);
  const pendingAuto = suggestions.filter((s) => !s.exists);
  if (pulledBookId && !books.some((b) => b.id === pulledBookId)) pulledBookId = '';

  const bar = `<div class="shelf-bar">
    <div class="shelf-bar-btns">
      <button class="btn primary sm" type="button" data-act="books-auto">${icon.sparkle}Nach Zutaten &amp; Land${pendingAuto.length ? ` (${pendingAuto.length})` : ''}</button>
      <button class="btn outline sm" type="button" data-act="book-new">${icon.plus}Eigenes Buch</button>
    </div>
    <div class="seg" role="group" aria-label="Regal-Ansicht">
      <button type="button" data-act="shelf-mode" data-m="spines" aria-pressed="${shelfMode === 'spines'}">Buchrücken</button>
      <button type="button" data-act="shelf-mode" data-m="covers" aria-pressed="${shelfMode === 'covers'}">Cover</button>
    </div>
  </div>`;

  if (!books.length) {
    return `<header class="page-hero"><h1 class="display">Bücherregal</h1><p class="hero-sub">Deine eigenen Kochbücher – geordnet wie im Küchenregal.</p></header>
      ${recipes.length ? bar : ''}
      <div class="bookshelf empty-shelf">
        <div class="shelf-tier">
          <div class="shelf-wall empty-wall">
            <span class="empty-art">${icon.shelf}</span>
            <p>${recipes.length
              ? `Noch steht kein Buch im Regal. Aus deinen ${plural(recipes.length, 'Rezept', 'Rezepten')} lassen sich ${pendingAuto.length ? `${plural(pendingAuto.length, 'Themen-Kochbuch', 'Themen-Kochbücher')} automatisch zusammenstellen` : 'direkt Kochbücher erstellen'}.`
              : 'Füge zuerst ein paar Rezepte hinzu. Danach sortiert sie das Regal automatisch in passende Kochbücher.'}</p>
            <div class="btn-col">
              ${recipes.length ? `<button class="btn primary block" type="button" data-act="books-auto">${icon.sparkle}Automatisch füllen</button>
                <button class="btn outline block" type="button" data-act="book-new">${icon.plus}Eigenes Kochbuch anlegen</button>`
                : `<button class="btn primary block" type="button" data-act="add-photo">${icon.camera}Erstes Rezept scannen</button>`}
            </div>
          </div>
          <div class="shelf-plank"></div>
        </div>
      </div>`;
  }

  const rows = Books.shelfRows(books, shelfMode === 'covers' ? 2 : 5);
  const shelfHtml = rows.map((row, rIdx) => {
    const pulled = shelfMode === 'spines' ? row.find((b) => b.id === pulledBookId) : null;
    return `<div class="shelf-tier">
      <div class="shelf-wall">
        <div class="shelf-row ${shelfMode === 'covers' ? 'is-covers' : 'is-spines'}">
          ${row.map((b, i) => {
            const list = Books.recipesForBook(b, recipes);
            return shelfMode === 'covers' ? coverCardHtml(b, list) : spineHtml(b, list, rIdx * 5 + i);
          }).join('')}
        </div>
      </div>
      <div class="shelf-plank"></div>
      ${pulled ? pulledBookPreviewHtml(pulled, Books.recipesForBook(pulled, recipes)) : ''}
    </div>`;
  }).join('');

  return `<header class="page-hero"><h1 class="display">Bücherregal</h1><p class="hero-sub">${plural(books.length, 'Kochbuch', 'Kochbücher')} im Regal${shelfMode === 'spines' ? ' · Tipp auf einen Buchrücken zum Herausziehen' : ''}</p></header>
    ${bar}
    <div class="bookshelf">${shelfHtml}</div>`;
}

// ---------- Aufgeschlagenes Kochbuch (Umblättern + Sortieren nach Zutaten/Land)
function getBookState(id) {
  let st = bookState.get(id);
  if (!st) {
    st = { page: 0, filter: 'all', cuisine: 'all', sort: 'newest', anim: '' };
    bookState.set(id, st);
  }
  return st;
}

function viewBook(id) {
  const book = Books.bookById(id);
  if (!book) {
    return `<div class="top-bar"><a class="glass-btn" href="#/regal" aria-label="Zurück">${icon.back}</a></div>
      <div class="empty"><h2>Kochbuch nicht gefunden</h2><p>Vielleicht wurde es gelöscht.</p></div>`;
  }
  document.title = `${book.title} · Cultor Culina`;
  const st = getBookState(book.id);
  const rawList = Books.recipesForBook(book, recipes);
  const counts = Catalog.categoryCounts(rawList);
  const cuiCounts = Catalog.cuisineCounts(rawList);
  if (st.filter !== 'all' && !(counts[st.filter] > 0)) st.filter = 'all';
  if (st.cuisine !== 'all' && !(cuiCounts[st.cuisine] > 0)) st.cuisine = 'all';

  const list = Catalog.filterAndSortRecipes(rawList, { category: st.filter, cuisine: st.cuisine, sort: st.sort });
  const totalPages = list.length;
  st.page = Math.max(0, Math.min(totalPages, st.page));
  const theme = Books.themeById(book.theme);
  const topic = bookTopic(book);

  const controls = rawList.length ? `<div class="book-controls">
    ${filterBarHtml({ cat: st.filter, cuisine: st.cuisine, sort: st.sort, count: list.length, actOpen: 'book-open-filter', actClear: 'book-clear-one', bookId: book.id })}
  </div>` : '';

  let pageHtml = '';
  if (st.page === 0 || !list.length) {
    pageHtml = `<div class="book-page is-cover ${st.anim}" style="--b-bg:${theme.bg};--b-dark:${theme.dark};--b-ink:${theme.ink};--b-trim:${theme.trim}">
      <div class="book-cover-hero">
        <span class="bc-spine"></span>
        <div class="bch-photo">${bookCollageHtml(rawList)}</div>
        <div class="bch-title">
          ${topic ? `<span class="bch-eyebrow">${esc(topic.label)}</span>` : ''}
          <h1>${esc(book.title)}</h1>
          <p>${esc(book.subtitle || (topic ? `Automatisch (${topic.label})` : 'Persönliche Rezeptsammlung'))} · ${plural(list.length, 'Rezept', 'Rezepte')}</p>
        </div>
      </div>
      ${list.length ? `<div class="book-toc">
        <h2>Inhaltsverzeichnis</h2>
        <div class="toc-list">${list.map((r, idx) => {
          const im = imageUrl(r);
          const rc = Catalog.categoryById(Catalog.primaryCategory(r)) || Catalog.cuisineById(Catalog.primaryCuisine(r));
          return `<button class="toc-row" type="button" data-act="book-go" data-id="${esc(book.id)}" data-p="${idx + 1}">
            <span class="toc-num">${idx + 1}.</span>
            <span class="toc-thumb">${im ? `<img src="${esc(im)}" alt="">` : icon.pot}</span>
            <span class="toc-txt"><b>${esc(r.title)}</b><span>${esc([rc?.label, r.totalMinutes ? fmtMin(r.totalMinutes) : ''].filter(Boolean).join(' · ') || 'Rezept')}</span></span>
            <span class="toc-arrow">${icon.next}</span>
          </button>`;
        }).join('')}</div>
        <button class="btn primary block" type="button" data-act="book-go" data-id="${esc(book.id)}" data-p="1">${icon.bookOpen}Erstes Rezept aufschlagen</button>
      </div>` : `<div class="empty"><p>${rawList.length ? 'Keine Rezepte in diesem Filter.' : 'Dieses Kochbuch enthält noch keine Rezepte.'}</p>
        <button class="btn outline sm" type="button" data-act="${rawList.length ? 'book-clear-all' : 'book-edit'}" data-id="${esc(book.id)}">${rawList.length ? 'Filter zurücksetzen' : 'Rezepte hinzufügen'}</button></div>`}
    </div>`;
  } else {
    const r = list[st.page - 1];
    const im = imageUrl(r);
    const cats = Catalog.classifyRecipe(r).slice(0, 2).map((cid) => Catalog.categoryById(cid)).filter(Boolean);
    const cuis = Catalog.classifyCuisine(r).slice(0, 2).map((cid) => Catalog.cuisineById(cid)).filter(Boolean);
    const ingrList = (r.ingredients || []).slice(0, 12);
    const stepList = (r.steps || []).slice(0, 5);
    pageHtml = `<div class="book-page is-sheet ${st.anim}">
      <div class="bp-folio"><span>${esc(book.title)}</span><span>Seite ${st.page} / ${list.length}</span></div>
      <a class="bp-hero" href="#/r/${esc(r.id)}">
        ${im ? `<img src="${esc(im)}" alt="">` : `<span class="rc-ph">${icon.pot}</span>`}
      </a>
      ${cats.length || cuis.length || r.totalMinutes || r.servings || r.nutrition?.per100g?.kcal > 0 ? `<div class="chips">${r.totalMinutes ? `<span class="chip">${icon.clock}${fmtMin(r.totalMinutes)}</span>` : ''}${r.servings ? `<span class="chip">${plural(r.servings, 'Portion', 'Portionen')}</span>` : ''}${r.nutrition?.per100g?.kcal > 0 ? `<span class="chip soft">ca. ${r.nutrition.per100g.kcal} kcal / 100 g</span>` : ''}${[...cats, ...cuis].map((c) => `<span class="chip soft">${esc(c.label)}</span>`).join('')}</div>` : ''}
      <h1 class="bp-title">${esc(r.title)}</h1>
      ${r.description ? `<p class="bp-desc">${esc(r.description)}</p>` : ''}
      ${ingrList.length ? `<div class="bp-sec"><h3>Zutaten</h3><ul class="bp-ingr">${ingrList.map((i) => `<li><b>${esc([fmtAmount(i.amount), i.unit].filter(Boolean).join(' '))}</b><span>${esc(i.name)}</span></li>`).join('')}${(r.ingredients || []).length > ingrList.length ? `<li class="more">+ ${r.ingredients.length - ingrList.length} weitere</li>` : ''}</ul></div>` : ''}
      ${stepList.length ? `<div class="bp-sec"><h3>Zubereitung</h3><ol class="bp-steps">${stepList.map((s) => `<li>${esc(s.text)}</li>`).join('')}${(r.steps || []).length > stepList.length ? `<li class="more">… und ${r.steps.length - stepList.length} weitere Schritte</li>` : ''}</ol></div>` : ''}
      <a class="btn primary block" href="#/r/${esc(r.id)}">Rezept zum Kochen öffnen</a>
    </div>`;
  }
  st.anim = '';

  return `
    <div class="top-bar book-topbar">
      <a class="glass-btn" href="#/regal" aria-label="Zurück zum Regal">${icon.back}</a>
      <span class="book-pos">${st.page === 0 ? 'Titelseite' : `Rezept ${st.page} von ${list.length}`}</span>
      <button class="glass-btn" type="button" data-act="book-edit" data-id="${esc(book.id)}" aria-label="Kochbuch bearbeiten">${icon.edit}</button>
    </div>
    ${controls}
    <div class="book-stage" data-book-stage data-id="${esc(book.id)}">${pageHtml}</div>
    ${list.length ? `<div class="book-nav">
      <button class="btn outline sm" type="button" data-act="book-flip" data-id="${esc(book.id)}" data-d="-1" ${st.page <= 0 ? 'disabled' : ''}>${icon.back}Zurück</button>
      <span class="book-dots">${st.page === 0 ? 'Inhalt' : `${st.page} / ${list.length}`}</span>
      <button class="btn primary sm" type="button" data-act="book-flip" data-id="${esc(book.id)}" data-d="1" ${st.page >= list.length ? 'disabled' : ''}>Blättern${icon.next}</button>
    </div>` : ''}`;
}

// ---------- Neues Rezept: Fotos, Video, Link oder Text → KI
let job = null; // { kind, files[], urls[], file, videoUrl, link, extraText, text, status, stage, error, token }
function clearJobMedia(j) {
  j?.urls?.forEach((u) => URL.revokeObjectURL(u));
  if (j?.videoUrl) URL.revokeObjectURL(j.videoUrl);
}
function startJob(kind, payload) {
  if (!AI.hasKey()) { openKeySheet(() => startJob(kind, payload)); return; }
  clearJobMedia(job);
  job = {
    kind,
    ...payload,
    status: 'busy',
    stage: '',
    error: '',
    token: uuid(),
    urls: (payload.files || []).map((f) => URL.createObjectURL(f)),
    videoUrl: payload.file ? URL.createObjectURL(payload.file) : '',
  };
  if (route().page === 'neu') render(); else location.hash = '#/neu';
  runJob(job.token);
}
async function runJob(token) {
  const j = job;
  try {
    let res;
    let pages = [];
    let meta = null;
    let framePromise = null;
    let coverBlob = null;
    if (j.kind === 'photo') {
      pages = await Promise.all(j.files.map((f) => Img.shrink(f, 1600)));
      res = await AI.recipeFromPhotos(pages);
    } else if (j.kind === 'video') {
      framePromise = Img.videoFrame(j.file);
      res = await AI.recipeFromVideo(j.file, {
        onStage: (s) => { if (job?.token === token) { j.stage = s; render(); } },
      });
    } else if (j.kind === 'link') {
      if (AI.isTikTokUrl(j.link)) {
        j.stage = 'TikTok-Rezept wird geladen …';
        render();
        meta = await AI.fetchTikTokMeta(j.link);
        if (job?.token !== token) return;
        const textLen = [meta?.title, meta?.desc, j.extraText].filter(Boolean).join(' ').trim().length;
        if (meta?.isPhoto && meta.images?.length && textLen < 80) {
          j.stage = 'TikTok-Bilder werden gelesen …';
          render();
          const slideBlobs = (await Promise.all(meta.images.slice(0, 4).map(fetchProxiedImage))).filter(Boolean);
          if (slideBlobs.length) {
            pages = await Promise.all(slideBlobs.map((b) => Img.shrink(b, 1600)));
            coverBlob = pages[0];
            res = await AI.recipeFromPhotos(pages);
          }
        }
        if (!res) {
          j.stage = 'Die KI übersetzt & baut dein Rezept …';
          render();
          res = await AI.recipeFromLink(j.link, { meta, extraText: j.extraText || '' });
        }
      } else {
        res = await AI.recipeFromLink(j.link, { meta, extraText: j.extraText || '' });
      }
    } else {
      res = await AI.recipeFromText(j.text, j.source || '');
    }
    if (job?.token !== token) return;
    const rec = res.recipe;
    if (!rec.isRecipe) {
      j.status = 'none';
      j.error = rec.problem || 'Darin konnte die KI kein Rezept finden.';
      render();
      return;
    }
    const cleanSourceUrl = meta?.canonicalUrl || j.link || '';
    const r = { id: uuid(), createdAt: new Date().toISOString(), ...rec, source: { kind: j.kind, url: cleanSourceUrl, pageIds: [] }, isNew: true };
    delete r.isRecipe;
    delete r.dishPhoto;
    // Seitenfotos als Quelle behalten, Bild des Gerichts ausschneiden
    for (const [k, p] of pages.entries()) {
      const pid = `${r.id}-p${k}`;
      await DB.putPhoto(pid, await Img.shrink(p, 1400, null, 0.8));
      r.source.pageIds.push(pid);
    }
    if (rec.dishPhoto && pages[rec.dishPhoto.page] && Img.usableBox(rec.dishPhoto.box)) {
      const srcBlob = j.files?.[rec.dishPhoto.page] || pages[rec.dishPhoto.page];
      const blob = await Img.shrink(srcBlob, 1400, rec.dishPhoto.box);
      r.imageId = `${r.id}-img`;
      await DB.putPhoto(r.imageId, blob);
      photos.set(r.imageId, blob);
    }
    if (!r.imageId && framePromise) {
      const frame = await framePromise;
      if (frame) {
        r.imageId = `${r.id}-img`;
        await DB.putPhoto(r.imageId, frame);
        photos.set(r.imageId, frame);
      }
    }
    if (!r.imageId && (coverBlob || meta?.cover || meta?.images?.[0])) {
      const imgBlob = coverBlob || await fetchProxiedImage(meta.cover || meta.images[0]);
      if (imgBlob) {
        const small = await Img.shrink(imgBlob, 1400);
        r.imageId = `${r.id}-img`;
        await DB.putPhoto(r.imageId, small);
        photos.set(r.imageId, small);
      }
    }
    const yt = j.kind === 'link' ? AI.youTubeId(j.link) : '';
    if (!r.imageId && yt) r.imageUrl = `https://i.ytimg.com/vi/${yt}/hqdefault.jpg`;
    await DB.putRecipe(r);
    await loadAll();
    clearJobMedia(j);
    job = null;
    location.hash = `#/r/${r.id}`;
  } catch (ex) {
    if (job?.token !== token) return;
    j.status = 'error';
    j.error = ex.message || 'Unbekannter Fehler';
    render();
  }
}

async function fetchProxiedImage(cdnUrl) {
  const u = AI.tiktokImageUrl(cdnUrl);
  if (!u) return null;
  try {
    const res = await fetch(u);
    if (!res.ok) return null;
    return await res.blob();
  } catch {
    return null;
  }
}

function viewNew() {
  const j = job;
  if (!j) { location.replace('#/'); return null; }
  document.title = 'Neues Rezept · Cultor Culina';
  const top = `<div class="top-bar"><button class="glass-btn" type="button" data-act="job-cancel" aria-label="Abbrechen">${icon.close}</button></div>`;
  const what = j.kind === 'photo' ? `<div class="pages">${j.urls.map((u) => `<img src="${esc(u)}" alt="">`).join('')}</div>`
    : j.kind === 'video' && j.videoUrl ? `<video class="video-preview" src="${esc(j.videoUrl)}" muted playsinline controls></video>`
    : j.kind === 'link' ? `<p class="link-box">${icon.link}<span>${esc(j.link)}</span></p>` : '';
  if (j.status === 'busy') {
    const busyTitle = j.stage
      || (j.kind === 'video' ? 'Die KI schaut sich das Koch-Video an …'
      : j.kind === 'link' ? (AI.youTubeId(j.link) ? 'Die KI schaut sich das Video an …' : 'Die KI liest den Link …')
      : 'Das Rezept wird gelesen …');
    const busySub = j.kind === 'video'
      ? 'Das Video wird komplett angesehen und angehört (Zutaten, Text & Sprache). Das dauert ca. 20–60 Sekunden.'
      : j.kind === 'link' ? 'Das kann bei Videos bis zu einer Minute dauern.' : 'Das dauert ein paar Sekunden.';
    return `${top}${what}<div class="status busy"><span class="spinner" aria-hidden="true"></span>
      <h1>${esc(busyTitle)}</h1>
      <p>${busySub}</p></div>`;
  }
  const videoTip = j.kind === 'link' ? `<div class="tiktok-tip">
      ${icon.video}
      <div>
        <b>TikTok- oder Reel-Video direkt hochladen (klappt immer)</b>
        <p>In TikTok auf <em>Teilen → Video speichern</em> tippen und die Datei hier wählen – dann sieht und hört die KI jedes Detail direkt.</p>
        <button class="btn primary block sm" type="button" data-act="add-video">${icon.video}Gespeichertes Video auswählen</button>
      </div>
    </div>` : '';
  const linkHelp = j.kind === 'link' ? `${videoTip}<form class="paste" data-form="paste">
      <p>Oder die Videobeschreibung / Zutatenliste aus TikTok bzw. Instagram hier einfügen:</p>
      <textarea name="t" rows="6" placeholder="Beschreibung oder Untertitel einfügen"></textarea>
      <button class="btn outline block" type="submit">${icon.sparkle}Daraus ein Rezept machen</button></form>` : '';
  return `${top}${what}<div class="status"><h1>${j.status === 'none' ? 'Kein Rezept gefunden' : 'Das hat nicht geklappt'}</h1><p>${esc(j.error)}</p></div>
    ${linkHelp}
    <div class="btn-col">
      <button class="btn ${j.kind === 'link' ? 'outline' : 'primary'} block" type="button" data-act="job-retry">Nochmal versuchen</button>
      ${j.kind === 'photo' ? `<button class="btn outline block" type="button" data-act="add-photo">${icon.camera}Neues Foto</button>` : ''}
      ${j.kind === 'video' ? `<button class="btn outline block" type="button" data-act="add-video">${icon.video}Anderes Video wählen</button>` : ''}
    </div>`;
}

// ---------- Rezeptseite
const portions = new Map(); // id → gewählte Portionen (nur für diese Sitzung)
const doneSteps = new Map(); // id → Set
const haveIngr = new Map(); // id → Set
let nutritionMode = '100g';

const fmtMacro = (v) => `${Number(v || 0).toLocaleString('de-DE', { maximumFractionDigits: 1 })} g`;

function nutritionSectionHtml(r) {
  const n = r?.nutrition;
  const has100 = (n?.per100g?.kcal || 0) > 0;
  const hasSrv = (n?.perServing?.kcal || 0) > 0;
  if (!n || (!has100 && !hasSrv)) {
    return `<section class="sec">
      <h2>Nährwerte</h2>
      <div class="nutr-empty">
        <p class="muted small">Ungefähre Kalorien und Makros pro 100 g und pro Portion anhand der Zutaten berechnen.</p>
        <button class="btn outline sm" type="button" data-act="calc-nutrition">${icon.sparkle}Nährwerte mit KI schätzen</button>
      </div>
    </section>`;
  }
  const mode = (nutritionMode === 'serving' && hasSrv) || !has100 ? 'serving' : '100g';
  const cur = mode === 'serving' ? n.perServing : n.per100g;
  const pCal = (cur.protein || 0) * 4;
  const cCal = (cur.carbs || 0) * 4;
  const fCal = (cur.fat || 0) * 9;
  const tot = pCal + cCal + fCal;
  const pPct = tot ? Math.round((pCal / tot) * 100) : 0;
  const cPct = tot ? Math.round((cCal / tot) * 100) : 0;
  const fPct = tot ? Math.max(0, 100 - pPct - cPct) : 0;
  return `<section class="sec">
    <div class="sec-head">
      <h2>Nährwerte</h2>
      <div class="seg sm" role="group" aria-label="Nährwert-Ansicht">
        <button type="button" data-act="nutr-mode" data-m="100g" aria-pressed="${mode === '100g'}" ${!has100 ? 'disabled' : ''}>pro 100 g</button>
        <button type="button" data-act="nutr-mode" data-m="serving" aria-pressed="${mode === 'serving'}" ${!hasSrv ? 'disabled' : ''}>pro Portion</button>
      </div>
    </div>
    <div class="nutr-card">
      <div class="nutr-top">
        <strong class="nutr-kcal">ca. ${cur.kcal.toLocaleString('de-DE')} kcal</strong>
        <span class="nutr-unit">${mode === 'serving' ? `pro Portion${cur.grams ? ` (ca. ${cur.grams} g)` : ''}` : 'pro 100 g'}</span>
      </div>
      ${tot > 0 ? `<div class="nutr-bar" aria-hidden="true">
        <span class="nb-p" style="width:${pPct}%"></span>
        <span class="nb-c" style="width:${cPct}%"></span>
        <span class="nb-f" style="width:${fPct}%"></span>
      </div>` : ''}
      <div class="nutr-grid">
        <div class="nutr-item"><span class="nutr-lbl"><span class="nutr-dot nb-p"></span>Eiweiß</span><b>${esc(fmtMacro(cur.protein))}</b></div>
        <div class="nutr-item"><span class="nutr-lbl"><span class="nutr-dot nb-c"></span>Kohlenhydrate</span><b>${esc(fmtMacro(cur.carbs))}</b></div>
        <div class="nutr-item"><span class="nutr-lbl"><span class="nutr-dot nb-f"></span>Fett</span><b>${esc(fmtMacro(cur.fat))}</b></div>
        <div class="nutr-item"><span class="nutr-lbl"><span class="nutr-dot nb-fb"></span>Ballaststoffe</span><b>${esc(fmtMacro(cur.fiber))}</b></div>
      </div>
      <div class="nutr-foot">
        <span class="muted small">Ungefähre KI-Schätzung${n.note ? ` · ${esc(n.note)}` : ''}</span>
        <button class="link-btn sm" type="button" data-act="calc-nutrition">${icon.sparkle}Neu berechnen</button>
      </div>
    </div>
  </section>`;
}

function viewRecipe(id) {
  const r = byId(id);
  if (!r) return `<div class="top-bar"><a class="glass-btn" href="#/" aria-label="Zurück">${icon.back}</a></div><div class="empty"><h2>Rezept nicht gefunden</h2></div>`;
  document.title = `${r.title} · Cultor Culina`;
  const img = imageUrl(r);
  const base = r.servings || 0;
  const want = portions.get(id) || base;
  const k = base ? want / base : 1;
  const done = doneSteps.get(id) || new Set();
  const have = haveIngr.get(id) || new Set();
  const groups = [];
  for (const [n, i] of (r.ingredients || []).entries()) {
    let g = groups.find((x) => x.name === i.group);
    if (!g) { g = { name: i.group, items: [] }; groups.push(g); }
    g.items.push([n, i]);
  }
  const chips = [
    r.totalMinutes ? `${icon.clock}${fmtMin(r.totalMinutes)}` : '',
    r.difficulty ? `${icon.chef}${esc(r.difficulty[0].toUpperCase() + r.difficulty.slice(1))}` : '',
  ].filter(Boolean);
  const src = r.source || {};
  return `
    <div class="hero ${img ? '' : 'no-img'}">
      ${img ? `<img src="${esc(img)}" alt="">` : `<span class="hero-ph">${icon.pot}</span>`}
      <div class="hero-bar"><a class="glass-btn" href="#/" aria-label="Zurück">${icon.back}</a>
        <a class="glass-btn" href="#/bearbeiten/${esc(r.id)}" aria-label="Bearbeiten">${icon.edit}</a></div>
    </div>
    <article class="recipe">
      ${r.isNew ? `<p class="new-note">${icon.sparkle}<span>Neu aus ${src.kind === 'photo' ? 'deinem Foto' : src.kind === 'video' ? 'deinem Video' : src.kind === 'link' ? 'dem Link' : 'dem Text'}. Schau kurz drüber, ob alles stimmt.</span><button class="link-btn" type="button" data-act="seen">Passt</button></p>` : ''}
      <h1 class="r-title">${esc(r.title)}</h1>
      ${r.description ? `<p class="r-desc">${esc(r.description)}</p>` : ''}
      ${chips.length || (r.tags || []).length ? `<div class="chips">${chips.map((c) => `<span class="chip">${c}</span>`).join('')}${(r.tags || []).map((t) => `<span class="chip soft">${esc(t)}</span>`).join('')}</div>` : ''}
      ${r.problem ? `<p class="hint">${icon.info}<span>${esc(r.problem)}</span></p>` : ''}

      <section class="sec">
        <div class="sec-head"><h2>Zutaten</h2>
          ${base ? `<span class="stepper" role="group" aria-label="Portionen">
            <button class="icon-btn" type="button" data-act="por" data-d="-1" ${want <= 1 ? 'disabled' : ''} aria-label="Eine Portion weniger">${icon.minus}</button>
            <output>${plural(want, 'Portion', 'Portionen')}</output>
            <button class="icon-btn" type="button" data-act="por" data-d="1" aria-label="Eine Portion mehr">${icon.plus}</button></span>` : ''}
        </div>
        ${groups.map((g) => `${g.name ? `<h3 class="grp">${esc(g.name)}</h3>` : ''}<ul class="ingr">${g.items.map(([n, i]) => {
          const a = fmtAmount(scaleAmount(i, k));
          return `<li><button type="button" class="ing ${have.has(n) ? 'have' : ''}" data-act="have" data-n="${n}" aria-pressed="${have.has(n)}">
            <span class="tick" aria-hidden="true">${icon.check}</span>
            <span class="amt">${esc([a, i.unit].filter(Boolean).join(' '))}</span>
            <span class="nm">${esc(i.name)}${i.note ? `<small>${esc(i.note)}</small>` : ''}</span></button></li>`;
        }).join('')}</ul>`).join('')}
        <button class="btn primary block" type="button" data-act="to-list">${icon.cart}Auf die Einkaufsliste</button>
        <p class="muted small center">Hakst du Zutaten an, die du schon hast, kommen nur die übrigen auf die Liste.</p>
      </section>

      ${nutritionSectionHtml(r)}

      <section class="sec">
        <h2>Zubereitung</h2>
        <ol class="steps">${(r.steps || []).map((s, n) => `<li><button type="button" class="step ${done.has(n) ? 'done' : ''}" data-act="step" data-n="${n}" aria-pressed="${done.has(n)}">
          <span class="num">${n + 1}</span><span class="tx">${esc(s.text)}${s.minutes ? `<small>${icon.clock}${fmtMin(s.minutes)}</small>` : ''}</span></button></li>`).join('')}</ol>
      </section>

      <section class="sec">
        <h2>Quelle</h2>
        ${src.url ? `<a class="src-link" href="${esc(src.url)}" target="_blank" rel="noopener">${icon.external}<span>${esc(src.url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60))}</span></a>` : ''}
        ${(src.pageIds || []).length ? `<button class="btn outline block" type="button" data-act="pages">${icon.book}Original-${src.pageIds.length > 1 ? 'Seiten' : 'Seite'} ansehen</button>` : ''}
        <p class="muted small">Hinzugefügt am ${esc(fmtDate(r.createdAt))}</p>
      </section>

      <div class="btn-col">
        <button class="btn outline block" type="button" data-act="own-photo">${icon.image}${img ? 'Eigenes Foto statt dessen' : 'Eigenes Foto hinzufügen'}</button>
        <button class="btn outline block" type="button" data-act="ai-image">${icon.sparkle}Bild von der KI malen lassen</button>
        <button class="btn outline block" type="button" data-act="share-recipe">${icon.share}Rezept teilen</button>
        <button class="link-btn danger" type="button" data-act="delete">${icon.trash}Rezept löschen</button>
      </div>
    </article>`;
}

function recipeText(r) {
  const lines = [r.title, ''];
  if (r.servings) lines.push(`Für ${plural(r.servings, 'Portion', 'Portionen')}`, '');
  lines.push('Zutaten:');
  for (const i of r.ingredients || []) lines.push(`- ${[fmtAmount(i.amount), i.unit, i.name].filter(Boolean).join(' ')}${i.note ? ` (${i.note})` : ''}`);
  lines.push('', 'Zubereitung:');
  (r.steps || []).forEach((s, n) => lines.push(`${n + 1}. ${s.text}`));
  if (r.nutrition?.per100g?.kcal > 0) {
    const p = r.nutrition.per100g;
    lines.push('', `Nährwerte (ca. pro 100 g): ${p.kcal} kcal · Eiweiß ${fmtMacro(p.protein)} · Kohlenhydrate ${fmtMacro(p.carbs)} · Fett ${fmtMacro(p.fat)}`);
  }
  if (r.source?.url) lines.push('', `Quelle: ${r.source.url}`);
  return lines.join('\n');
}

// ---------- Bearbeiten (einfach: Text pro Zeile)
function viewEdit(id) {
  const r = byId(id);
  if (!r) { location.replace('#/'); return null; }
  document.title = 'Rezept bearbeiten · Cultor Culina';
  const ingr = (r.ingredients || []).map((i) => [[fmtAmount(i.amount), i.unit].filter(Boolean).join(' '), i.name + (i.note ? `, ${i.note}` : '')].filter(Boolean).join(' | ')).join('\n');
  return `<div class="top-bar"><a class="glass-btn" href="#/r/${esc(r.id)}" aria-label="Zurück">${icon.back}</a></div>
    <h1 class="display small">Rezept bearbeiten</h1>
    <form class="edit" data-form="edit" data-id="${esc(r.id)}">
      <label class="field"><span>Name</span><input name="title" value="${esc(r.title)}" required></label>
      <label class="field"><span>Kurzbeschreibung</span><textarea name="description" rows="2">${esc(r.description)}</textarea></label>
      <div class="row2">
        <label class="field"><span>Portionen</span><input name="servings" inputmode="numeric" value="${r.servings || ''}"></label>
        <label class="field"><span>Zeit (Minuten)</span><input name="totalMinutes" inputmode="numeric" value="${r.totalMinutes || ''}"></label>
      </div>
      <label class="field"><span>Zutaten, eine pro Zeile („Menge Einheit | Zutat, Zusatz“)</span><textarea name="ingredients" rows="10">${esc(ingr)}</textarea></label>
      <label class="field"><span>Schritte, einer pro Zeile</span><textarea name="steps" rows="10">${esc((r.steps || []).map((s) => s.text).join('\n'))}</textarea></label>
      <button class="btn primary block" type="submit">Speichern</button>
    </form>`;
}
function parseIngredientLine(line) {
  const [left, right] = line.includes('|') ? line.split('|').map((s) => s.trim()) : ['', line.trim()];
  let amount = 0;
  let unit = '';
  let name = right;
  const src = left || '';
  const m = src.match(/^([\d.,½¼¾⅓⅔]+)\s*(.*)$/);
  if (m) {
    const t = m[1].replace(',', '.').replace('½', '.5').replace('¼', '.25').replace('¾', '.75').replace('⅓', '.333').replace('⅔', '.667');
    amount = parseFloat(t.startsWith('.') ? `0${t}` : t) || 0;
    unit = m[2].trim();
  } else if (src) unit = src;
  let note = '';
  if (name.includes(',')) { [name, note] = [name.slice(0, name.indexOf(',')).trim(), name.slice(name.indexOf(',') + 1).trim()]; }
  return { amount, unit, name, note, group: '' };
}

// ---------- Einkaufsliste
function viewShopping() {
  document.title = 'Einkauf · Cultor Culina';
  const list = shopping();
  const open = list.filter((x) => !x.done);
  const done = list.filter((x) => x.done);
  const row = (x) => `<li><button type="button" class="ing ${x.done ? 'have' : ''}" data-act="shop-toggle" data-id="${esc(x.id)}" aria-pressed="${!!x.done}">
      <span class="tick" aria-hidden="true">${icon.check}</span>
      <span class="amt">${esc([fmtAmount(x.amount), x.unit].filter(Boolean).join(' '))}</span>
      <span class="nm">${esc(x.name)}${x.from?.length ? `<small>${esc(x.from.join(', '))}</small>` : ''}</span></button></li>`;
  return `<header class="page-hero"><h1 class="display">Einkauf</h1><p class="hero-sub">${list.length ? `${open.length} offen${done.length ? ` · ${done.length} erledigt` : ''}` : 'Zutaten aus Rezepten landen hier.'}</p></header>
    <form class="add-item" data-form="shop-add"><input name="t" placeholder="Etwas hinzufügen, z. B. 2 l Milch" autocomplete="off"><button class="icon-btn" type="submit" aria-label="Hinzufügen">${icon.plus}</button></form>
    ${open.length ? `<ul class="ingr shop">${open.map(row).join('')}</ul>` : list.length ? '<p class="muted center">Alles erledigt.</p>' : `<div class="empty"><span class="empty-art">${icon.cart}</span><p>Öffne ein Rezept und tipp auf „Auf die Einkaufsliste“.</p></div>`}
    ${done.length ? `<h2 class="sub-title">Erledigt</h2><ul class="ingr shop">${done.map(row).join('')}</ul>` : ''}
    ${list.length ? `<div class="btn-col">
      <button class="btn primary block" type="button" data-act="shop-share">${icon.share}Liste teilen oder in eine andere App</button>
      <p class="muted small center">Zum Beispiel in Erinnerungen, Bring!, Notizen oder an jemanden per WhatsApp. Direkte Verbindungen zu Lieferdiensten folgen später.</p>
      ${done.length ? `<button class="btn outline block" type="button" data-act="shop-clear-done">Erledigte entfernen</button>` : ''}
      <button class="link-btn danger" type="button" data-act="shop-clear">${icon.trash}Liste leeren</button></div>` : ''}`;
}
function addToShopping(r, k, skip) {
  const list = shopping();
  let added = 0;
  for (const [n, i] of (r.ingredients || []).entries()) {
    if (skip.has(n)) continue;
    const amount = scaleAmount(i, k);
    const key = `${plain(i.name)}|${plain(i.unit)}`;
    const same = list.find((x) => !x.done && `${plain(x.name)}|${plain(x.unit)}` === key);
    if (same) {
      same.amount = same.amount && amount ? same.amount + amount : same.amount || amount;
      if (!same.from.includes(r.title)) same.from.push(r.title);
    } else list.push({ id: uuid(), name: i.name, amount, unit: i.unit, from: [r.title], done: false });
    added += 1;
  }
  setShopping(list);
  return added;
}
function shoppingText() {
  return shopping().filter((x) => !x.done).map((x) => `- ${[fmtAmount(x.amount), x.unit, x.name].filter(Boolean).join(' ')}`).join('\n');
}

// ---------- Einstellungen
function viewSettings() {
  document.title = 'Einstellungen · Cultor Culina';
  const other = AI.otherKey();
  return `<header class="page-hero"><h1 class="display">Einstellungen</h1></header>
    <section class="sec">
      <h2>KI (Google Gemini)</h2>
      <p class="muted">${AI.hasKey() ? 'Ein Schlüssel ist eingetragen. Er bleibt nur auf diesem Gerät.' : 'Für das Lesen von Rezepten braucht die App einen kostenlosen Gemini-Schlüssel.'}</p>
      <div class="btn-col">
        <button class="btn ${AI.hasKey() ? 'outline' : 'primary'} block" type="button" data-act="key">${AI.hasKey() ? 'Schlüssel ändern' : 'Schlüssel eintragen'}</button>
        ${other ? '<button class="btn outline block" type="button" data-act="key-take">Schlüssel von Cultor Flora oder TCG übernehmen</button>' : ''}
      </div>
      <label class="field"><span>Modell</span><select data-act="model">${AI.MODELS.map((m) => `<option value="${m.id}" ${m.id === AI.getModel() ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}</select></label>
    </section>
    <section class="sec">
      <h2>Sicherung</h2>
      <p class="muted">Alle Rezepte, Fotos und die Einkaufsliste als eine Datei, z. B. in iCloud Drive. Der KI-Schlüssel ist nicht dabei.</p>
      <div class="btn-col">
        <button class="btn outline block" type="button" data-act="export">${icon.download}Sicherung erstellen</button>
        <button class="btn outline block" type="button" data-act="import">${icon.upload}Sicherung laden</button>
      </div>
    </section>
    <p class="muted small center">Cultor Culina ${APP_VERSION}<br>© 2026 Schollini. Alle Rechte vorbehalten.</p>`;
}

// ---------- Blätter (Sheets)
function openSheet(html, init) {
  closeSheet({ immediate: true });
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="sheet-bg" data-close></div><form class="sheet" role="dialog" aria-modal="true"><div class="sheet-handle" aria-hidden="true"><span></span></div>${html}</form>`;
  document.body.append(wrap);
  const sheet = wrap.querySelector('.sheet');
  const bg = wrap.querySelector('.sheet-bg');
  wrap.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', () => closeSheet()));

  // Runterwischen zum Schließen (auf Griff/Titel immer, sonst wenn ganz oben gescrollt)
  let startY = 0; let startX = 0; let startAt = 0; let canDrag = false; let dragging = false; let dy = 0;
  sheet.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    startY = e.touches[0].clientY;
    startX = e.touches[0].clientX;
    startAt = Date.now();
    const onHandle = !!e.target.closest('.sheet-handle, .sheet-title');
    canDrag = onHandle || sheet.scrollTop <= 0;
    dragging = false;
    dy = 0;
  }, { passive: true });
  sheet.addEventListener('touchmove', (e) => {
    if (!canDrag || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - startX;
    const deltaY = e.touches[0].clientY - startY;
    if (!dragging) {
      if (deltaY < 8 || Math.abs(dx) > deltaY) {
        if (deltaY < -6) canDrag = false;
        return;
      }
      dragging = true;
      sheet.style.transition = 'none';
      bg.style.transition = 'none';
    }
    e.preventDefault();
    dy = Math.max(0, deltaY);
    sheet.style.transform = `translateY(${dy}px)`;
    bg.style.opacity = String(Math.max(0, 1 - dy / 300));
  }, { passive: false });
  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    sheet.style.transition = '';
    bg.style.transition = '';
    const vel = dy / Math.max(1, Date.now() - startAt);
    if (dy > 80 || (dy > 32 && vel > 0.45)) closeSheet();
    else {
      sheet.style.transform = '';
      bg.style.opacity = '';
    }
  };
  sheet.addEventListener('touchend', endDrag, { passive: true });
  sheet.addEventListener('touchcancel', endDrag, { passive: true });

  requestAnimationFrame(() => wrap.classList.add('open'));
  init?.(sheet);
}

function closeSheet({ immediate = false } = {}) {
  const wraps = [...document.querySelectorAll('.sheet-wrap')];
  if (!wraps.length) return;
  if (immediate) { wraps.forEach((w) => w.remove()); return; }
  for (const w of wraps) {
    if (w.dataset.closing) continue;
    w.dataset.closing = '1';
    w.style.pointerEvents = 'none';
    const sh = w.querySelector('.sheet');
    const bg = w.querySelector('.sheet-bg');
    if (sh) sh.style.transform = '';
    if (bg) bg.style.opacity = '';
    w.classList.remove('open');
    setTimeout(() => w.remove(), 240);
  }
}

function openAddSheet() {
  openSheet(`<h2 class="sheet-title">Neues Rezept</h2>
    <div class="btn-col">
      <button class="btn primary block" type="button" data-pick="photo">${icon.camera}Kochbuchseite fotografieren</button>
      <button class="btn outline block" type="button" data-pick="video">${icon.video}TikTok- / Koch-Video wählen</button>
      <button class="btn outline block" type="button" data-pick="link">${icon.link}Video- oder Rezept-Link</button>
      <button class="btn outline block" type="button" data-pick="text">${icon.text}Rezepttext einfügen</button>
    </div>`, (f) => f.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pick]');
    if (!b) return;
    closeSheet();
    ({ photo: pickPhotos, video: pickVideo, link: openLinkSheet, text: openTextSheet })[b.dataset.pick]();
  }));
}
function pickPhotos() {
  if (!AI.hasKey()) { openKeySheet(pickPhotos); return; }
  photoInput.click();
}
function pickVideo() {
  if (!AI.hasKey()) { openKeySheet(pickVideo); return; }
  videoInput.click();
}
function openLinkSheet() {
  openSheet(`<h2 class="sheet-title">Link einfügen</h2>
    <p class="sheet-sub">YouTube (auch Shorts), TikTok, Instagram oder eine Rezeptseite. Du kannst auch den geteilten Text samt Link direkt einfügen.</p>
    <label class="field"><span>Link oder geteilter Text</span><input name="u" type="text" inputmode="url" placeholder="https://…" autocomplete="off" required></label>
    <div class="tiktok-tip compact">
      ${icon.video}
      <div>
        <b>Tipp für TikTok ohne Rezept-Text:</b>
        <p>In TikTok <em>Teilen → Video speichern</em> wählen und direkt das Video hochladen – die KI sieht &amp; hört alles im Video.</p>
        <button class="link-btn sm" type="button" data-pick-video>${icon.video}Stattdessen Video aus Fotos wählen</button>
      </div>
    </div>
    <div class="sheet-actions"><button class="btn outline" type="button" data-close>Abbrechen</button><button class="btn primary" type="submit">Rezept machen</button></div>`, (f) => {
    navigator.clipboard?.readText?.().then((t) => { if (/https?:\/\/\S+/.test(t || '') && !f.u.value) f.u.value = t.trim(); }).catch(() => {});
    f.u.focus();
    f.querySelector('[data-pick-video]')?.addEventListener('click', () => { closeSheet(); pickVideo(); });
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const parsed = AI.extractLinkInput(f.u.value);
      if (!parsed.url) { toast('Bitte einen gültigen Link einfügen.'); return; }
      closeSheet();
      startJob('link', { link: parsed.url, extraText: parsed.extraText });
    });
  });
}
function openTextSheet() {
  openSheet(`<h2 class="sheet-title">Rezepttext einfügen</h2>
    <p class="sheet-sub">Zum Beispiel aus einer Nachricht, einer Videobeschreibung oder einer Webseite.</p>
    <textarea name="t" rows="10" required></textarea>
    <div class="sheet-actions"><button class="btn outline" type="button" data-close>Abbrechen</button><button class="btn primary" type="submit">Rezept machen</button></div>`, (f) => {
    f.t.focus();
    f.addEventListener('submit', (e) => { e.preventDefault(); const t = f.t.value.trim(); if (!t) return; closeSheet(); startJob('text', { text: t }); });
  });
}
function openKeySheet(then) {
  openSheet(`<h2 class="sheet-title">Gemini-Schlüssel</h2>
    <p class="sheet-sub">Kostenlos unter <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> („Create API key“), dann hier einfügen. Er bleibt nur auf diesem Gerät.</p>
    <label class="field"><span>Schlüssel</span><input name="k" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(AI.getKey())}"></label>
    <p class="form-error" data-err></p>
    <div class="sheet-actions"><button class="btn outline" type="button" data-close>Abbrechen</button><button class="btn primary" type="submit">Prüfen und speichern</button></div>`, (f) => {
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const k = f.k.value.trim();
      const err = f.querySelector('[data-err]');
      if (!k) { err.textContent = 'Füg zuerst den Schlüssel ein.'; return; }
      const btn = f.querySelector('[type=submit]');
      btn.disabled = true;
      btn.textContent = 'Wird geprüft …';
      try {
        await AI.testKey(k);
        AI.setKey(k);
        closeSheet();
        toast('Schlüssel gespeichert');
        render();
        then?.();
      } catch (ex) {
        err.textContent = ex.message;
        btn.disabled = false;
        btn.textContent = 'Prüfen und speichern';
      }
    });
  });
}
function openPagesSheet(r) {
  openSheet(`<h2 class="sheet-title">Original</h2><div class="orig" data-pages><p class="muted">Lädt …</p></div>
    <div class="sheet-actions"><button class="btn primary" type="button" data-close>Schließen</button></div>`, async (f) => {
    const box = f.querySelector('[data-pages]');
    const blobs = await Promise.all((r.source?.pageIds || []).map((id) => DB.getPhoto(id)));
    box.innerHTML = blobs.filter(Boolean).map((b, k) => `<img src="${esc(Img.urlFor(r.source.pageIds[k], b))}" alt="Seite ${k + 1}">`).join('');
  });
}

function openSingleFilterSheet({ part = 'cat', list = recipes, qText = '', cat = 'all', cuisine = 'all', sort = 'newest', onPick }) {
  const chipHtml = (id, label, n, active) => `<button class="fchip${n === 0 ? ' is-zero' : ''}" type="button" data-pick="${esc(id)}" aria-pressed="${active}">${esc(label)}${n != null ? ` <small>${n}</small>` : ''}</button>`;

  if (part === 'sort') {
    openSheet(`
      <h2 class="sheet-title">Sortieren nach</h2>
      <div class="sort-list">
        ${Catalog.SORTS.map((x) => `<button class="sort-opt" type="button" data-pick="${x.id}" aria-pressed="${sort === x.id}">
          <span>${esc(x.label)}</span>${sort === x.id ? icon.check : ''}
        </button>`).join('')}
      </div>`, (f) => {
      f.addEventListener('click', (e) => {
        const b = e.target.closest('[data-pick]');
        if (!b) return;
        closeSheet();
        onPick({ sort: b.dataset.pick });
      });
    });
    return;
  }

  if (part === 'cuisine') {
    const baseList = Catalog.filterAndSortRecipes(list, { query: qText, category: cat });
    const cuiCounts = Catalog.cuisineCounts(baseList);
    openSheet(`
      <h2 class="sheet-title">Land &amp; Küche</h2>
      <div class="chip-wrap">
        ${chipHtml('all', 'Alle Länder', baseList.length, cuisine === 'all')}
        ${Catalog.CUISINES.map((x) => chipHtml(x.id, x.label, cuiCounts[x.id] || 0, cuisine === x.id)).join('')}
      </div>`, (f) => {
      f.addEventListener('click', (e) => {
        const b = e.target.closest('[data-pick]');
        if (!b) return;
        closeSheet();
        onPick({ cuisine: b.dataset.pick });
      });
    });
    return;
  }

  const baseList = Catalog.filterAndSortRecipes(list, { query: qText, cuisine });
  const catCounts = Catalog.categoryCounts(baseList);
  openSheet(`
    <h2 class="sheet-title">Zutat &amp; Ernährung</h2>
    <div class="chip-wrap">
      ${chipHtml('all', 'Alle', baseList.length, cat === 'all')}
      ${Catalog.CATEGORIES.map((x) => chipHtml(x.id, x.label, catCounts[x.id] || 0, cat === x.id)).join('')}
    </div>`, (f) => {
    f.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pick]');
      if (!b) return;
      closeSheet();
      onPick({ cat: b.dataset.pick });
    });
  });
}

function openAutoBooksSheet() {
  const books = Books.getBooks();
  const suggestions = Books.suggestAutoBooks(recipes, books);
  if (!suggestions.length) {
    toast('Füge zuerst ein Rezept mit Zutaten hinzu.');
    return;
  }
  const hasNew = suggestions.some((s) => !s.exists);
  const byCat = suggestions.filter((s) => s.kind === 'category');
  const byCui = suggestions.filter((s) => s.kind === 'cuisine');
  const row = (s) => {
    const t = Books.themeById(s.theme);
    return `<label class="pick-row${s.exists ? ' is-done' : ''}">
      <input type="checkbox" name="key" value="${esc(s.key)}" ${s.exists ? 'disabled' : 'checked'}>
      <span class="pick-dot" style="background:${t.bg}"></span>
      <span class="pick-txt"><b>${esc(s.title)}</b><span>${plural(s.count, 'Rezept', 'Rezepte')}${s.exists ? ' · Schon im Regal' : ''}</span></span>
    </label>`;
  };
  openSheet(`<h2 class="sheet-title">Kochbücher nach Zutaten &amp; Land</h2>
    <p class="sheet-sub">Die App erkennt Hauptzutaten und Küchen automatisch und stellt passende Kochbücher ins Regal.</p>
    <div class="pick-list">
      ${byCat.length ? `<span class="pick-grp">Nach Hauptzutat &amp; Ernährung</span>${byCat.map(row).join('')}` : ''}
      ${byCui.length ? `<span class="pick-grp">Nach Land &amp; Küche</span>${byCui.map(row).join('')}` : ''}
    </div>
    <div class="sheet-actions">
      <button class="btn outline" type="button" data-close>Abbrechen</button>
      <button class="btn primary" type="submit" ${hasNew ? '' : 'disabled'}>Ins Regal stellen</button>
    </div>`, (f) => {
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const chosen = [...f.querySelectorAll('input[name="key"]:checked')].map((i) => i.value);
      const res = Books.createAutoBooks(chosen, recipes, uuid);
      closeSheet();
      if (res.added.length) {
        pulledBookId = '';
        toast(`${plural(res.added.length, 'Kochbuch', 'Kochbücher')} ins Regal gestellt`);
      }
      render();
    });
  });
}

function openBookFormSheet(existing = null) {
  let bmode = existing?.mode === 'auto' ? (existing.cuisine ? 'cuisine' : 'cat') : 'manual';
  const cat = existing?.category || Catalog.CATEGORIES[0].id;
  const cui = existing?.cuisine || Catalog.CUISINES[0].id;
  let themeId = existing?.theme || Books.BOOK_THEMES[0].id;
  const chosenIds = new Set(existing?.recipeIds || []);
  openSheet(`<h2 class="sheet-title">${existing ? 'Kochbuch bearbeiten' : 'Neues Kochbuch'}</h2>
    <label class="field"><span>Titel</span><input name="title" value="${esc(existing?.title || '')}" placeholder="z. B. Meine Sonntagsküche" required></label>
    <label class="field"><span>Untertitel (optional)</span><input name="subtitle" value="${esc(existing?.subtitle || '')}" placeholder="z. B. Lieblingsgerichte für Freunde"></label>
    <div class="field"><span>Einbandfarbe</span>
      <div class="swatch-row">${Books.BOOK_THEMES.map((t) => `<button class="swatch" type="button" data-sw="${t.id}" style="background:${t.bg}" aria-pressed="${t.id === themeId}" aria-label="${esc(t.label)}"></button>`).join('')}</div>
    </div>
    <div class="field"><span>Zusammenstellung</span>
      <div class="seg tri">
        <button type="button" data-bmode="manual" aria-pressed="${bmode === 'manual'}">Selbst</button>
        <button type="button" data-bmode="cat" aria-pressed="${bmode === 'cat'}">Nach Zutat</button>
        <button type="button" data-bmode="cuisine" aria-pressed="${bmode === 'cuisine'}">Nach Land</button>
      </div>
    </div>
    <div data-bcat ${bmode === 'cat' ? '' : 'hidden'}>
      <label class="field"><span>Hauptzutat / Ernährung</span><select name="category">${Catalog.CATEGORIES.map((c) => `<option value="${c.id}" ${c.id === cat ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select></label>
    </div>
    <div data-bcui ${bmode === 'cuisine' ? '' : 'hidden'}>
      <label class="field"><span>Land &amp; Küche</span><select name="cuisine">${Catalog.CUISINES.map((c) => `<option value="${c.id}" ${c.id === cui ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select></label>
    </div>
    <div data-bmanual ${bmode === 'manual' ? '' : 'hidden'}>
      <p class="sheet-sub" style="margin-bottom:8px">Rezepte für dieses Buch:</p>
      <div class="pick-list compact">
        ${recipes.length ? recipes.map((r) => `<label class="pick-row">
          <input type="checkbox" name="rid" value="${esc(r.id)}" ${chosenIds.has(r.id) ? 'checked' : ''}>
          <span class="pick-txt"><b>${esc(r.title)}</b><span>${esc(Catalog.categoryById(Catalog.primaryCategory(r))?.label || Catalog.cuisineById(Catalog.primaryCuisine(r))?.label || 'Rezept')}</span></span>
        </label>`).join('') : '<p class="muted small">Noch keine Rezepte gespeichert.</p>'}
      </div>
    </div>
    <div class="sheet-actions">
      <button class="btn outline" type="button" data-close>Abbrechen</button>
      <button class="btn primary" type="submit">Speichern</button>
    </div>
    ${existing ? '<button class="link-btn danger block" type="button" data-bdel>Kochbuch aus dem Regal nehmen</button>' : ''}`, (f) => {
    f.title.focus();
    f.addEventListener('click', (e) => {
      const sw = e.target.closest('[data-sw]');
      if (sw) {
        themeId = sw.dataset.sw;
        f.querySelectorAll('[data-sw]').forEach((b) => b.setAttribute('aria-pressed', String(b === sw)));
      }
      const bm = e.target.closest('[data-bmode]');
      if (bm) {
        bmode = bm.dataset.bmode;
        f.querySelectorAll('[data-bmode]').forEach((b) => b.setAttribute('aria-pressed', String(b === bm)));
        f.querySelector('[data-bcat]').hidden = bmode !== 'cat';
        f.querySelector('[data-bcui]').hidden = bmode !== 'cuisine';
        f.querySelector('[data-bmanual]').hidden = bmode !== 'manual';
      }
    });
    f.querySelector('[data-bdel]')?.addEventListener('click', () => {
      if (!confirm(`Kochbuch „${existing.title}“ löschen? Deine Rezepte bleiben alle erhalten.`)) return;
      Books.deleteBook(existing.id);
      if (pulledBookId === existing.id) pulledBookId = '';
      closeSheet();
      if (route().page === 'buch') location.hash = '#/regal';
      else render();
      toast('Kochbuch entfernt');
    });
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = f.title.value.trim();
      if (!title) return;
      const rids = [...f.querySelectorAll('input[name="rid"]:checked')].map((i) => i.value);
      const savedId = existing?.id || uuid();
      Books.upsertBook({
        id: savedId,
        title,
        subtitle: f.subtitle.value.trim(),
        theme: themeId,
        mode: bmode === 'manual' ? 'manual' : 'auto',
        category: bmode === 'cat' ? f.category.value : '',
        cuisine: bmode === 'cuisine' ? f.cuisine.value : '',
        recipeIds: rids,
        createdAt: existing?.createdAt,
      });
      closeSheet();
      toast(existing ? 'Kochbuch gespeichert' : 'Kochbuch ins Regal gestellt');
      render();
    });
  });
}

// ---------- Nach dem Zeichnen
function afterRender(page) {
  if (page === 'home') {
    const q = document.getElementById('q');
    q?.addEventListener('input', () => {
      query = q.value;
      const pos = q.selectionStart;
      render();
      const q2 = document.getElementById('q');
      q2?.focus();
      q2?.setSelectionRange(pos, pos);
    });
  } else if (page === 'buch') {
    const stage = document.querySelector('[data-book-stage]');
    if (!stage) return;
    let sx = 0; let sy = 0;
    stage.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
    stage.addEventListener('touchend', (e) => {
      const dx = e.changedTouches[0].clientX - sx;
      const dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
      flipBook(stage.dataset.id, dx < 0 ? 1 : -1);
    }, { passive: true });
  }
}

function flipBook(id, delta) {
  const book = Books.bookById(id);
  if (!book) return;
  const st = getBookState(id);
  const list = Catalog.filterAndSortRecipes(Books.recipesForBook(book, recipes), { category: st.filter, cuisine: st.cuisine, sort: st.sort });
  const next = Math.max(0, Math.min(list.length, st.page + delta));
  if (next === st.page) return;
  st.anim = delta > 0 ? 'flip-next' : 'flip-prev';
  st.page = next;
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ---------- Aktionen
document.addEventListener('submit', async (e) => {
  const f = e.target.closest('[data-form]');
  if (!f) return;
  e.preventDefault();
  if (f.dataset.form === 'shop-add') {
    const t = f.t.value.trim();
    if (!t) return;
    const m = t.match(/^([\d.,½¼¾]+)\s*(g|kg|ml|l|EL|TL|Stück|Stk|Bund|Dose|Pck|Packung)?\s+(.+)$/i);
    const item = m ? { amount: parseFloat(m[1].replace(',', '.').replace('½', '.5')) || 0, unit: m[2] || '', name: m[3] } : { amount: 0, unit: '', name: t };
    setShopping([...shopping(), { id: uuid(), ...item, from: [], done: false }]);
    render();
    document.querySelector('[data-form="shop-add"] input')?.focus();
  } else if (f.dataset.form === 'edit') {
    const r = byId(f.dataset.id);
    if (!r) return;
    const num = (v) => Math.max(0, parseInt(v, 10) || 0);
    const el = f.elements;
    Object.assign(r, {
      title: el.title.value.trim() || r.title,
      description: el.description.value.trim(),
      servings: num(el.servings.value),
      totalMinutes: num(el.totalMinutes.value),
      ingredients: el.ingredients.value.split('\n').map((l) => l.trim()).filter(Boolean).map(parseIngredientLine),
      steps: el.steps.value.split('\n').map((l) => l.trim()).filter(Boolean).map((text, n) => ({ text, minutes: r.steps?.[n]?.text === text ? r.steps[n].minutes : 0 })),
      isNew: false,
    });
    await DB.putRecipe(r);
    portions.delete(r.id);
    location.hash = `#/r/${r.id}`;
  } else if (f.dataset.form === 'paste') {
    const t = f.t.value.trim();
    if (!t || !job) return;
    startJob('text', { text: t, source: job.link, link: job.link });
  }
});

document.addEventListener('change', async (e) => {
  if (e.target.matches?.('[data-act="model"]')) { AI.setModel(e.target.value); toast('Modell gespeichert'); }
  else if (e.target.matches?.('[data-act="home-sort"]')) { sortBy = e.target.value; render(); }
  else if (e.target.matches?.('[data-act="book-sort"]')) {
    const st = getBookState(e.target.dataset.id);
    st.sort = e.target.value;
    st.page = 0;
    render();
  }
});

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.tagName === 'SELECT') return;
  const act = el.dataset.act;
  const { arg } = route();
  const r = byId(arg);
  switch (act) {
    case 'add': openAddSheet(); break;
    case 'open-filter':
      openSingleFilterSheet({
        part: el.dataset.part || 'cat',
        list: recipes,
        qText: query,
        cat: catFilter,
        cuisine: cuisineFilter,
        sort: sortBy,
        onPick: (res) => {
          if ('cat' in res) catFilter = res.cat;
          if ('cuisine' in res) cuisineFilter = res.cuisine;
          if ('sort' in res) sortBy = res.sort;
          render();
        },
      });
      break;
    case 'clear-one': {
      const k = el.dataset.k;
      if (k === 'cat') catFilter = 'all';
      else if (k === 'cuisine') cuisineFilter = 'all';
      else if (k === 'sort') sortBy = 'newest';
      render();
      break;
    }
    case 'reset-filters': query = ''; catFilter = 'all'; cuisineFilter = 'all'; sortBy = 'newest'; render(); break;
    case 'shelf-mode':
      shelfMode = el.dataset.m || 'spines';
      ls.set('culina.shelfMode', shelfMode);
      pulledBookId = '';
      render();
      break;
    case 'spine-tap': {
      const bid = el.dataset.id;
      if (pulledBookId === bid) location.hash = `#/buch/${bid}`;
      else { pulledBookId = bid; render(); }
      break;
    }
    case 'spine-close': pulledBookId = ''; render(); break;
    case 'books-auto': openAutoBooksSheet(); break;
    case 'book-new': openBookFormSheet(); break;
    case 'book-edit': {
      const b = Books.bookById(el.dataset.id || arg);
      if (b) openBookFormSheet(b);
      break;
    }
    case 'book-open-filter': {
      const b = Books.bookById(el.dataset.id);
      if (!b) break;
      const st = getBookState(b.id);
      openSingleFilterSheet({
        part: el.dataset.part || 'cat',
        list: Books.recipesForBook(b, recipes),
        cat: st.filter,
        cuisine: st.cuisine,
        sort: st.sort,
        onPick: (res) => {
          if ('cat' in res) st.filter = res.cat;
          if ('cuisine' in res) st.cuisine = res.cuisine;
          if ('sort' in res) st.sort = res.sort;
          st.page = 0;
          render();
        },
      });
      break;
    }
    case 'book-clear-one': {
      const st = getBookState(el.dataset.id);
      const k = el.dataset.k;
      if (k === 'cat') st.filter = 'all';
      else if (k === 'cuisine') st.cuisine = 'all';
      else if (k === 'sort') st.sort = 'newest';
      st.page = 0;
      render();
      break;
    }
    case 'book-clear-all': {
      const st = getBookState(el.dataset.id);
      st.filter = 'all'; st.cuisine = 'all'; st.sort = 'newest'; st.page = 0;
      render();
      break;
    }
    case 'book-go': {
      const bid = el.dataset.id;
      const st = getBookState(bid);
      const target = Number(el.dataset.p) || 0;
      st.anim = target >= st.page ? 'flip-next' : 'flip-prev';
      st.page = target;
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      break;
    }
    case 'book-flip': flipBook(el.dataset.id, Number(el.dataset.d) || 0); break;
    case 'add-photo': pickPhotos(); break;
    case 'add-video': pickVideo(); break;
    case 'add-link': openLinkSheet(); break;
    case 'add-text': openTextSheet(); break;
    case 'job-cancel': clearJobMedia(job); job = null; location.hash = '#/'; break;
    case 'job-retry': if (job) startJob(job.kind, { files: job.files, file: job.file, link: job.link, extraText: job.extraText, text: job.text, source: job.source }); break;
    case 'seen': if (r) { r.isNew = false; await DB.putRecipe(r); render(); } break;
    case 'por': if (r) { portions.set(r.id, Math.max(1, (portions.get(r.id) || r.servings) + Number(el.dataset.d))); render(); } break;
    case 'have': case 'step': {
      if (!r) break;
      const map = act === 'have' ? haveIngr : doneSteps;
      const set = map.get(r.id) || new Set();
      const n = Number(el.dataset.n);
      if (set.has(n)) set.delete(n); else set.add(n);
      map.set(r.id, set);
      el.classList.toggle(act === 'have' ? 'have' : 'done');
      el.setAttribute('aria-pressed', String(set.has(n)));
      break;
    }
    case 'to-list': {
      if (!r) break;
      const k = r.servings ? (portions.get(r.id) || r.servings) / r.servings : 1;
      const n = addToShopping(r, k, haveIngr.get(r.id) || new Set());
      toast(n ? `${plural(n, 'Zutat', 'Zutaten')} auf der Einkaufsliste` : 'Du hast schon alles angehakt.', n ? { label: 'Ansehen', run: () => { location.hash = '#/einkauf'; } } : null);
      break;
    }
    case 'pages': if (r) openPagesSheet(r); break;
    case 'own-photo': ownInput.click(); break;
    case 'ai-image': {
      if (!r) break;
      if (!AI.hasKey()) { openKeySheet(); break; }
      el.disabled = true;
      el.innerHTML = `${icon.sparkle}Die KI malt …`;
      try {
        const blob = await AI.dishImage(r);
        await setRecipeImage(r, blob);
        toast('Bild gespeichert');
      } catch (ex) { toast(ex.message, null, 7000); }
      render();
      break;
    }
    case 'nutr-mode':
      nutritionMode = el.dataset.m === 'serving' ? 'serving' : '100g';
      render();
      break;
    case 'calc-nutrition': {
      if (!r) break;
      if (!AI.hasKey()) { openKeySheet(); break; }
      el.disabled = true;
      el.innerHTML = `${icon.sparkle}Wird geschätzt …`;
      try {
        const { nutrition } = await AI.estimateNutrition(r);
        r.nutrition = nutrition;
        await DB.putRecipe(r);
        toast('Nährwerte geschätzt');
      } catch (ex) { toast(ex.message || 'Nährwerte konnten nicht geschätzt werden.', null, 6000); }
      render();
      break;
    }
    case 'share-recipe': if (r) share(r.title, recipeText(r)); break;
    case 'delete': {
      if (!r || !confirm(`„${r.title}“ löschen?`)) break;
      await DB.deleteRecipe(r.id);
      for (const id of [r.imageId, ...(r.source?.pageIds || [])].filter(Boolean)) { await DB.deletePhoto(id); Img.forget(id); photos.delete(id); }
      await loadAll();
      location.hash = '#/';
      toast('Rezept gelöscht');
      break;
    }
    case 'shop-toggle': {
      const list = shopping();
      const x = list.find((y) => y.id === el.dataset.id);
      if (x) { x.done = !x.done; setShopping(list); render(); }
      break;
    }
    case 'shop-clear-done': setShopping(shopping().filter((x) => !x.done)); render(); break;
    case 'shop-clear': if (confirm('Die ganze Einkaufsliste leeren?')) { setShopping([]); render(); } break;
    case 'shop-share': share('Einkaufsliste', shoppingText()); break;
    case 'key': openKeySheet(); break;
    case 'key-take': AI.setKey(AI.otherKey()); toast('Schlüssel übernommen'); render(); break;
    case 'export': exportBackup(); break;
    case 'import': importInput.click(); break;
    default: break;
  }
});

async function share(title, text) {
  try {
    if (navigator.share) { await navigator.share({ title, text }); return; }
    await navigator.clipboard.writeText(text);
    toast('In die Zwischenablage kopiert');
  } catch { /* abgebrochen */ }
}

async function setRecipeImage(r, blob) {
  const small = await Img.shrink(blob, 1400);
  if (r.imageId) Img.forget(r.imageId);
  r.imageId = r.imageId || `${r.id}-img`;
  await DB.putPhoto(r.imageId, small);
  photos.set(r.imageId, small);
  delete r.imageUrl;
  await DB.putRecipe(r);
}

photoInput.addEventListener('change', () => {
  const files = [...(photoInput.files || [])].slice(0, 4);
  photoInput.value = '';
  if (files.length) startJob('photo', { files });
});
videoInput.addEventListener('change', () => {
  const file = videoInput.files?.[0];
  videoInput.value = '';
  if (file) startJob('video', { file, link: job?.kind === 'link' ? job.link : '' });
});
ownInput.addEventListener('change', async () => {
  const file = ownInput.files?.[0];
  ownInput.value = '';
  const r = byId(route().arg);
  if (!file || !r) return;
  await setRecipeImage(r, file);
  render();
});

// ---------- Sicherung
async function exportBackup() {
  const all = await DB.allPhotos();
  const data = { app: 'cultor-culina', version: 1, at: new Date().toISOString(), recipes: await DB.allRecipes(), shopping: shopping(), books: Books.getBooks(), photos: {} };
  for (const p of all) data.photos[p.id] = await Img.toDataUrl(p.blob);
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const name = `Cultor-Culina-Sicherung-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([blob], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: name }); return; } catch { return; } }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
importInput.addEventListener('change', async () => {
  const file = importInput.files?.[0];
  importInput.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'cultor-culina') throw new Error('Das ist keine Sicherung von Cultor Culina.');
    for (const [id, d] of Object.entries(data.photos || {})) await DB.putPhoto(id, await Img.fromDataUrl(d));
    for (const r of data.recipes || []) await DB.putRecipe(r);
    if (Array.isArray(data.shopping) && data.shopping.length) {
      const have = new Set(shopping().map((x) => x.id));
      setShopping([...shopping(), ...data.shopping.filter((x) => !have.has(x.id))]);
    }
    if (Array.isArray(data.books) && data.books.length) {
      const cur = Books.getBooks();
      const haveB = new Set(cur.map((b) => b.id));
      Books.saveBooks([...cur, ...data.books.filter((b) => b?.id && !haveB.has(b.id))]);
    }
    await loadAll();
    toast(`${plural((data.recipes || []).length, 'Rezept', 'Rezepte')} geladen`);
    render();
  } catch (ex) { toast(ex.message || 'Die Sicherung konnte nicht gelesen werden.', null, 6000); }
});

// ---------- Start
(async () => {
  try { await loadAll(); } catch (ex) { console.error(ex); }
  render();
  document.getElementById('splash')?.classList.add('gone');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
