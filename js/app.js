// Cultor Culina – digitales Kochbuch. Rezepte aus Kochbuch-Fotos, Video-Links und Text.
import * as DB from './db.js';
import * as AI from './ai.js';
import * as Img from './images.js';
import * as Cover from './titelbild.js';
import { icon, flagSvg } from './icons.js';
import * as Catalog from './catalog.js';
import * as Books from './books.js';
import * as Tracker from './tracker.js';
import * as Barcode from './barcode.js';
import * as I18n from './i18n.js';
import * as Exchange from './exchange.js';
import * as Friends from './friends.js';
import * as Account from './account.js';
import * as Tour from './tour.js';
import * as Kochen from './kochen.js';
import { parseIngredient, unitText } from './mengen.js';
import { qrcode } from './vendor/qrcode.mjs';

export const APP_VERSION = '0.25.0';

const app = document.getElementById('app');
const photoInput = document.getElementById('photo-input');
const cameraInput = document.getElementById('camera-input');
const ownInput = document.getElementById('own-input');
const manualInput = document.getElementById('manual-input');
const shareInput = document.getElementById('share-input');
const importInput = document.getElementById('import-input');
const barcodeInput = document.getElementById('barcode-input');

// ---------- Hilfen
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
const ls = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* voll */ } },
};
const t = I18n.t;
const pl = I18n.plural;
const fmtMin = (min) => { const m = Math.round(Number(min)) || 0; return m >= 60 ? `${Math.floor(m / 60)} ${t('hour_short')}${m % 60 ? ` ${m % 60} ${t('min_short')}` : ''}` : `${m} ${t('min_short')}`; };
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString(I18n.locale(), { day: 'numeric', month: 'long', year: 'numeric' }) : '');
const plain = Catalog.plain;

function updateTabbar() {
  document.documentElement.lang = I18n.getLang();
  document.querySelectorAll('.tabbar a[data-tab]').forEach((a) => {
    const sp = a.querySelector('span');
    if (sp) sp.textContent = t(`tab_${a.dataset.tab}`);
    if (a.dataset.tab === 'freunde') a.classList.toggle('has-news', Friends.hasNews());
  });
}

// Mengen schön: 0,5 → ½, 1,25 → 1¼
const FRAC = [[0.125, '⅛'], [0.25, '¼'], [0.333, '⅓'], [0.5, '½'], [0.667, '⅔'], [0.75, '¾']];
function fmtAmount(a) {
  if (!a) return '';
  const whole = Math.floor(a + 1e-9);
  const rest = a - whole;
  if (rest < 0.03) return String(whole);
  const f = FRAC.find(([v]) => Math.abs(rest - v) < (v === 0.125 ? 0.01 : 0.04)); // 0,1 ist noch kein Achtel
  if (f && a < 20) return `${whole || ''}${f[1]}`;
  return (Math.round(a * (a < 10 ? 10 : 1)) / (a < 10 ? 10 : 1)).toLocaleString(I18n.locale());
}
// Große Gramm- und Milliliterzahlen runden
function scaleAmount(i, k) {
  if (!i.amount) return 0;
  const v = i.amount * k;
  return /^(g|ml)$/i.test(i.unit) && v >= 50 ? Math.round(v / 5) * 5 : v;
}

// Menge für die gewählte Personenzahl: gedruckte Spalte der Rezeptkarte, sonst hochrechnen
const columnOf = (r, want) => (r.servingOptions ? r.servingOptions.indexOf(want) : -1);
function amountFor(r, i, want) {
  const c = columnOf(r, want);
  if (c >= 0 && i.amounts?.length > c) return i.amounts[c];
  return scaleAmount(i, r.servings && want ? want / r.servings : 1);
}
// „2–3 EL“, „ca. 200 g“: Menge und Einheit, wie sie in der Zutatenliste stehen
// „4 Portionen“, bei Plätzchen und Brötchen „40 Stück“
const servingText = (r, n = r.servings) => (n ? pl(n, r.pieces ? 'piece' : 'portion') : '');
function amountText(r, i, want = r.servings || 0) {
  const a = amountFor(r, i, want);
  const from = fmtAmount(a);
  const most = a && i.amountMax > i.amount && !i.amounts ? scaleAmount({ ...i, amount: i.amountMax }, a / i.amount) : 0;
  const to = fmtAmount(most);
  return [i.about && from ? t('about_short') : '', to && to !== from ? `${from}–${to}` : from, unitText(i.unit, most || a)].filter(Boolean).join(' ');
}
// {1 TL|1,5 TL|2 TL} in Schritten → Wert der gewählten Spalte
const stepText = (s, column = 0) => String(s.text || '').replace(/\{([^{}]*\|[^{}]*)\}/g, (_, g) => {
  const v = g.split('|');
  return (v[Math.max(0, column)] ?? v[0]).trim();
});

let toastTimer = 0;
const hideToast = () => { clearTimeout(toastTimer); document.querySelector('.toast')?.classList.remove('show'); };
function toast(text, action = null, ms = 3500) {
  let el = document.querySelector('.toast');
  if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.append(el); }
  el.innerHTML = `<span>${esc(text)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
  if (action) el.querySelector('button').onclick = () => { el.classList.remove('show'); action.run(); };
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

let langSync = null; // { token, targetLang, done, total }
let activeSyncToken = '';
function updateSyncBanner() {
  let el = document.querySelector('.sync-banner');
  if (!langSync) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement('div');
    el.className = 'sync-banner';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.append(el);
  }
  const langName = t(`lang_name_${langSync.targetLang}`);
  el.innerHTML = `<span class="spinner sm" aria-hidden="true"></span><span>${esc(t('sync_translating', { lang: langName, done: langSync.done, total: langSync.total }))}</span>`;
}

async function syncLibraryToLanguage(targetLang, { silentIfEmpty = false } = {}) {
  const token = uuid();
  activeSyncToken = token;
  let restoredAny = false;

  // 1) Bereits zwischengespeicherte Übersetzungen sofort ohne KI-Anfrage wiederherstellen
  for (const r of recipes) {
    const hit = AI.applyRecipeTranslation(r, targetLang);
    if (hit.changed) {
      Object.assign(r, hit.recipe);
      await DB.putRecipe(r);
      restoredAny = true;
    }
  }
  const allBooks = Books.getBooks();
  let booksChanged = false;
  for (let i = 0; i < allBooks.length; i += 1) {
    const b = allBooks[i];
    if (b.mode === 'auto' && !b.customTitle) continue;
    const hit = AI.applyBookTranslation(b, targetLang);
    if (hit.changed) {
      allBooks[i] = hit.book;
      booksChanged = true;
      restoredAny = true;
    }
  }
  if (booksChanged) Books.saveBooks(allBooks);
  if (activeSyncToken !== token) return;
  if (restoredAny) render();

  // 2) Alle noch unübersetzten eigenen Kochbücher & Rezepte sammeln
  const pendingBooks = Books.getBooks().filter((b) => (b.mode !== 'auto' || b.customTitle) && AI.bookLang(b) !== targetLang);
  const pendingRecipes = recipes.filter((r) => AI.recipeLang(r) !== targetLang);
  const total = pendingBooks.length + pendingRecipes.length;

  if (!total) {
    langSync = null;
    updateSyncBanner();
    if (!silentIfEmpty) toast(t('lang_saved_toast'));
    return;
  }
  if (!AI.hasKey()) {
    langSync = null;
    updateSyncBanner();
    if (!silentIfEmpty) toast(t('sync_need_key'), null, 5000);
    return;
  }

  langSync = { token, targetLang, done: 0, total };
  updateSyncBanner();
  render();

  let failed = 0;
  const step = (n) => {
    langSync.done += n;
    updateSyncBanner();
    render();
  };
  const keep = async (rec, tr) => {
    const live = byId(rec.id);
    if (!live) return;
    Object.assign(live, tr);
    await DB.putRecipe(live);
  };

  const bookJob = (b) => async () => {
    try {
      const tr = await AI.translateBookMeta(b, targetLang);
      if (activeSyncToken !== token) return;
      const fresh = Books.bookById(b.id);
      if (fresh) {
        Books.upsertBook({ ...fresh, title: tr.title, subtitle: tr.subtitle, textLang: tr.textLang, i18n: tr.i18n });
      }
    } catch {
      failed += 1;
    }
    if (activeSyncToken === token) step(1);
  };

  const batchJob = (batch) => async () => {
    let done;
    try {
      done = await AI.translateRecipes(batch, targetLang);
    } catch {
      failed += batch.length;
      if (activeSyncToken === token) step(batch.length);
      return;
    }
    for (let i = 0; i < batch.length; i += 1) {
      if (activeSyncToken !== token) return;
      try {
        // Passt die gemeinsame Antwort bei einem Rezept nicht, wird es einzeln übersetzt
        const tr = done[i] || (await AI.translateRecipe(batch[i], targetLang)).recipe;
        if (activeSyncToken !== token) return;
        await keep(batch[i], tr);
      } catch {
        failed += 1;
      }
      if (activeSyncToken === token) step(1);
    }
  };

  // Das gerade offene Rezept zuerst, dann die neuesten. Drei Anfragen laufen gleichzeitig
  const open = route().page === 'r' ? route().arg : '';
  pendingRecipes.sort((a, b) => (b.id === open) - (a.id === open));
  const jobs = [...AI.translationBatches(pendingRecipes).map(batchJob), ...pendingBooks.map(bookJob)];
  const worker = async () => {
    while (jobs.length && activeSyncToken === token) await jobs.shift()();
  };
  await Promise.all([worker(), worker(), worker()]);

  if (activeSyncToken !== token) return;
  langSync = null;
  updateSyncBanner();
  render();
  const langName = t(`lang_name_${targetLang}`);
  toast(failed ? t('sync_partial') : t('sync_done', { lang: langName }), null, failed ? 5500 : 4000);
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
  return Exchange.webUrl(r.imageUrl); // nie etwas anderes als eine Web-Adresse
}

// Einkaufsliste: klein, darum in localStorage
const shopping = () => ls.get('culina.shopping', []);
const setShopping = (l) => { const before = shopping(); ls.set('culina.shopping', l); Account.listChanged('s', before, l); };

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
    tracker: viewTracker,
    einstellungen: viewSettings,
    freunde: () => viewFriends(arg),
    einladen: () => { location.replace('#/freunde'); openCodeSheet(arg); return null; },
    bearbeiten: () => viewEdit(arg),
    selbst: viewManual,
    kochen: () => viewCook(arg),
    konto: viewAccount,
    papierkorb: viewTrash,
  };
  const html = (views[page] || viewHome)();
  if (html == null) return;
  app.innerHTML = html;
  document.body.classList.toggle('no-tabbar', page === 'r' || page === 'neu' || page === 'bearbeiten' || page === 'buch' || page === 'selbst' || page === 'kochen');
  document.body.classList.toggle('cooking', page === 'kochen');
  const activeTab = (page === 'r' || page === 'kochen' || page === 'selbst' || page === 'regal' || page === 'buch') ? 'home' : page === 'konto' || page === 'papierkorb' ? 'einstellungen' : page;
  document.querySelectorAll('.tabbar a').forEach((a) => a.setAttribute('aria-current', String(a.dataset.tab === activeTab)));
  updateTabbar();
  updateJobsPill();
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

function missingRecipeParts(r) {
  return !r.ingredients?.some(i => i.name?.trim()) || !r.steps?.some(s => s.text?.trim());
}

function isPartialRecipe(r) {
  return r.incomplete === true || (AI.isTikTokUrl(r.source?.url) && missingRecipeParts(r));
}

function partialBadge(r) {
  return isPartialRecipe(r) ? `<span class="partial-badge">${esc(t('recipe_incomplete'))}</span>` : '';
}

function card(r) {
  const img = imageUrl(r);
  const cat = Catalog.categoryById(Catalog.primaryCategory(r));
  const cui = Catalog.cuisineById(Catalog.primaryCuisine(r));
  const badge = cat?.label || cui?.label || '';
  const time = r.totalMinutes ? fmtMin(r.totalMinutes) : '';
  const metaParts = [cat && cui ? cui.label : '', servingText(r), r.difficulty ? I18n.diffLabel(r.difficulty) : ''].filter(Boolean);
  return `<a class="rcard" href="#/r/${esc(r.id)}">
    <span class="rc-img">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : `<span class="rc-ph">${icon.pot}</span>`}
      ${badge || time ? `<span class="rc-badges">${badge ? `<span class="rc-cat">${esc(badge)}</span>` : '<span></span>'}${time ? `<span class="rc-time">${esc(time)}</span>` : ''}</span>` : ''}
    </span>
    <span class="rc-body">
      <span class="rc-title">${esc(r.title)}</span>
      ${partialBadge(r)}
      <span class="rc-meta">${esc(metaParts.join(' · ') || (r.tags || []).slice(0, 2).join(' · ') || t('recipe_fallback'))}</span>
    </span>
  </a>`;
}

function filterBarHtml({ cat = 'all', cuisine = 'all', sort = 'newest', count = 0, actOpen = 'open-filter', actClear = 'clear-one', bookId = '' } = {}) {
  const catLbl = cat !== 'all' ? (Catalog.categoryById(cat)?.label || cat) : t('filter_cat');
  const cuiLbl = cuisine !== 'all' ? (Catalog.cuisineById(cuisine)?.label || cuisine) : t('filter_cuisine');
  const sortLbl = Catalog.sortById(sort)?.label || t('filter_sort');
  const idAttr = bookId ? ` data-id="${esc(bookId)}"` : '';
  const active = [];
  if (cat !== 'all') active.push(['cat', catLbl]);
  if (cuisine !== 'all') active.push(['cuisine', cuiLbl]);
  if (sort !== 'newest') active.push(['sort', sortLbl]);
  return `<div class="filter-bar" role="group" aria-label="${esc(t('filter_sort'))}">
      <button class="fbtn${cat !== 'all' ? ' is-on' : ''}" type="button" data-act="${actOpen}" data-part="cat"${idAttr}>${icon.filter}<span>${esc(catLbl)}</span></button>
      <button class="fbtn${cuisine !== 'all' ? ' is-on' : ''}" type="button" data-act="${actOpen}" data-part="cuisine"${idAttr}>${icon.globe}<span>${esc(cuiLbl)}</span></button>
      <button class="fbtn${sort !== 'newest' ? ' is-on' : ''}" type="button" data-act="${actOpen}" data-part="sort"${idAttr}>${icon.sort}<span>${esc(sortLbl)}</span></button>
    </div>
    ${active.length ? `<div class="active-filters">
      <span class="af-count">${esc(pl(count, 'hit'))}</span>
      ${active.map(([k, lbl]) => `<button class="af-chip" type="button" data-act="${actClear}" data-k="${k}"${idAttr}>${esc(lbl)} ×</button>`).join('')}
    </div>` : ''}`;
}

// Zufallsrezept: blättert einmal durch die Sammlung (bei Suche/Filter durch die Treffer) und bleibt bei einem stehen
const RANDOM_FRAMES = 24; // bei großen Sammlungen reicht ein Ausschnitt, sonst dauert es zu lange
let lastRandomId = '';

function randomPool() {
  return Catalog.filterAndSortRecipes(recipes, { query, category: catFilter, cuisine: cuisineFilter, sort: sortBy });
}

function openRandomSheet() {
  const pool = randomPool();
  if (!pool.length) return;
  // Nie zweimal hintereinander dasselbe
  const choices = pool.length > 1 ? pool.filter((r) => r.id !== lastRandomId) : pool;
  const winner = choices[Math.floor(Math.random() * choices.length)];
  lastRandomId = winner.id;
  const others = pool.filter((r) => r !== winner);
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [others[i], others[j]] = [others[j], others[i]];
  }
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const frames = [...(still ? [] : others.slice(0, RANDOM_FRAMES - 1)), winner];

  openSheet(`<h2 class="sheet-title">${esc(t('random_btn'))}</h2>
    <div class="rnd-stage"><span class="rnd-img"></span><b class="rnd-title"></b></div>
    <div class="sheet-actions rnd-actions">
      <button class="btn outline" type="button" data-act="random">${icon.dice}${esc(t('random_again'))}</button>
      <button class="btn primary" type="button" data-act="random-open" data-id="${esc(winner.id)}">${esc(t('home_open'))}</button>
    </div>`, (sheet) => {
    const stage = sheet.querySelector('.rnd-stage');
    const pic = stage.querySelector('.rnd-img');
    const title = stage.querySelector('.rnd-title');
    const actions = sheet.querySelector('.rnd-actions');
    const buttons = [...actions.querySelectorAll('button')];
    let timer = 0;
    let i = 0;
    const step = () => {
      const r = frames[i];
      const img = imageUrl(r);
      pic.innerHTML = img ? `<img src="${esc(img)}" alt="">` : `<span class="rc-ph">${icon.pot}</span>`;
      title.textContent = r.title;
      i += 1;
      if (i === frames.length) {
        stage.classList.add('done');
        stage.setAttribute('aria-live', 'polite');
        title.textContent = r.title; // erst jetzt vorlesen
        buttons.forEach((el) => { el.disabled = false; });
        return;
      }
      // erst schnell, zum Ende hin immer langsamer (insgesamt höchstens rund 3 Sekunden)
      timer = setTimeout(step, 70 + 280 * (i / frames.length) ** 3);
    };
    buttons.forEach((el) => { el.disabled = true; });
    setSheetCleanup(() => clearTimeout(timer));
    step();
  });
}

// Konto-Einstieg auf der Startseite: ohne Rezepte immer, sonst bis man ihn wegtippt
function accHomeCard() {
  if (Account.signedIn() || (recipes.length && ls.get('culina.accLater', false))) return '';
  return `<section class="card acc-home"><h2>${esc(t('acc_off_title'))}</h2><p>${esc(t('acc_off_text'))}</p>
    <div class="acc-home-btns"><button class="btn primary sm" type="button" data-act="acc-create">${esc(t('acc_create'))}</button><button class="btn outline sm" type="button" data-act="acc-signin">${esc(t('acc_signin'))}</button></div>
    ${recipes.length ? `<button class="link-btn" type="button" data-act="acc-later">${esc(t('acc_later'))}</button>` : ''}</section>`;
}
const testBadge = () => (location.hostname.startsWith('culina-test') ? '<p class="test-badge">Test-App</p>' : '');

function libSwitchHtml(active) {
  return `<nav class="lib-switch" aria-label="${esc(t('tab_home'))}">
    <a href="#/" class="${active === 'home' ? 'is-on' : ''}" aria-current="${active === 'home' ? 'page' : 'false'}">${icon.book}<span>${esc(t('tab_home'))}</span></a>
    <a href="#/regal" class="${active === 'regal' ? 'is-on' : ''}" aria-current="${active === 'regal' ? 'page' : 'false'}">${icon.shelf}<span>${esc(t('tab_regal'))}</span></a>
  </nav>`;
}

function viewHome() {
  document.title = 'Cultor Culina';
  if (!recipes.length) {
    return `<header class="page-hero"><h1 class="display">${esc(t('home_title'))}</h1><p class="hero-sub">${esc(t('home_empty_sub'))}</p>${testBadge()}</header>
      ${libSwitchHtml('home')}
      ${accHomeCard()}
      <div class="empty">
        <span class="empty-illus"><img src="img/empty-recipes.jpg" alt="" loading="lazy"></span>
        <p>${esc(t('home_empty_desc'))}</p>
        <div class="btn-col">
          <button class="btn primary block" type="button" data-act="add-photo">${icon.camera}${esc(t('btn_photo'))}</button>
          <button class="btn outline block" type="button" data-act="add-link">${icon.link}${esc(t('btn_link'))}</button>
          <button class="btn outline block" type="button" data-act="add-shared">${icon.download}${esc(t('btn_shared'))}</button>
          <button class="link-btn" type="button" data-act="add-text">${icon.text}${esc(t('btn_text'))}</button>
          <button class="link-btn" type="button" data-act="add-manual">${icon.edit}${esc(t('btn_manual'))}</button>
        </div>
      </div>`;
  }
  const list = Catalog.filterAndSortRecipes(recipes, { query, category: catFilter, cuisine: cuisineFilter, sort: sortBy });
  const randomBtn = list.length >= 2 ? `<button class="btn outline block rnd-btn" type="button" data-act="random">${icon.dice}${esc(t('random_btn'))}</button>` : '';
  const gridHtml = list.length
    ? `${randomBtn}<div class="rgrid">${list.map(card).join('')}</div>`
    : `<div class="empty-filter"><p class="muted">${esc(t('empty_filter'))}</p>
          <button class="btn outline sm" type="button" data-act="reset-filters">${esc(t('reset_filters'))}</button></div>`;
  return `<header class="page-hero"><h1 class="display">${esc(t('home_title'))}</h1><p class="hero-sub">${esc(t('home_count_sub', { count: pl(recipes.length, 'recipe') }))}</p>${testBadge()}</header>
    ${libSwitchHtml('home')}
    ${accHomeCard()}
    <label class="search search-top">${icon.search}<span class="visually-hidden">${esc(t('search_sr'))}</span><input type="search" id="q" placeholder="${esc(t('search_ph'))}" value="${esc(query)}" autocomplete="off"></label>
    ${filterBarHtml({ cat: catFilter, cuisine: cuisineFilter, sort: sortBy, count: list.length })}
    ${gridHtml}
    <button class="fab" type="button" data-act="add" aria-label="${esc(t('add_recipe_aria'))}">${icon.plus}</button>`;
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

function hasBookPhotos(list) {
  return list.some((r) => !!imageUrl(r));
}

function showBookPhoto(book, list) {
  return book?.coverStyle !== 'art' && hasBookPhotos(list);
}

function bookCollageHtml(list) {
  const imgs = list.map((r) => imageUrl(r)).filter(Boolean).slice(0, 4);
  if (!imgs.length) return `<span class="bc-art">${icon.pot}</span>`;
  if (imgs.length === 1) return `<img src="${esc(imgs[0])}" alt="" loading="lazy">`;
  return `<span class="bc-mosaic">${imgs.slice(0, 4).map((u) => `<img src="${esc(u)}" alt="" loading="lazy">`).join('')}</span>`;
}

function pulledBookPreviewHtml(book, list) {
  const tTheme = Books.themeById(book.theme);
  const topic = bookTopic(book);
  const title = Books.displayTitle(book);
  const sub = Books.displaySubtitle(book) || (topic ? t('book_auto_sub', { topic: topic.label }) : t('book_manual_sub'));
  const pure = !showBookPhoto(book, list);
  return `<div class="book-pull-preview" style="--b-bg:${tTheme.bg};--b-dark:${tTheme.dark};--b-ink:${tTheme.ink};--b-trim:${tTheme.trim}">
    <a class="bpp-cover${pure ? ' is-pure' : ''}" data-theme="${esc(tTheme.id)}" href="#/buch/${esc(book.id)}" aria-label="${esc(title)}">
      <span class="bc-spine"></span>
      ${pure ? '<span class="bpp-emblem" aria-hidden="true"></span>' : `<span class="bpp-media">${bookCollageHtml(list)}</span>`}
    </a>
    <div class="bpp-info">
      ${topic ? `<span class="bpp-tag">${esc(topic.label)}</span>` : ''}
      <b>${esc(title)}</b>
      <p>${esc(sub)} · ${esc(pl(list.length, 'recipe'))}</p>
      <div class="bpp-actions">
        <a class="btn primary sm" href="#/buch/${esc(book.id)}">${icon.bookOpen}${esc(t('book_open'))}</a>
        <button class="icon-btn" type="button" data-act="book-share" data-id="${esc(book.id)}" aria-label="${esc(t('book_share_btn'))}">${icon.share}</button>
        <button class="icon-btn" type="button" data-act="book-edit" data-id="${esc(book.id)}" aria-label="${esc(t('book_edit_title'))}">${icon.edit}</button>
        <button class="icon-btn danger" type="button" data-act="book-delete" data-id="${esc(book.id)}" aria-label="${esc(t('book_delete'))}">${icon.trash}</button>
        <button class="icon-btn" type="button" data-act="spine-close" aria-label="${esc(t('btn_close'))}">${icon.close}</button>
      </div>
    </div>
  </div>`;
}

function spineHtml(book, list, idx) {
  const th = Books.themeById(book.theme);
  const pulled = pulledBookId === book.id;
  const title = Books.displayTitle(book);
  const w = Math.max(46, Math.min(58, 44 + list.length * 2));
  const h = 168 + ((idx * 19) % 28);
  return `<button class="book-spine${pulled ? ' pulled' : ''}" type="button" data-act="spine-tap" data-id="${esc(book.id)}" data-theme="${esc(th.id)}"
    style="--b-bg:${th.bg};--b-dark:${th.dark};--b-ink:${th.ink};--b-trim:${th.trim};--b-w:${w}px;--b-h:${h}px"
    aria-pressed="${pulled}" title="${esc(title)}">
    <span class="sp-top"></span>
    <span class="sp-band"></span>
    <span class="sp-title">${esc(title)}</span>
    <span class="sp-meta">${list.length}</span>
    <span class="sp-band"></span>
  </button>`;
}

function coverCardHtml(book, list) {
  const th = Books.themeById(book.theme);
  const topic = bookTopic(book);
  const title = Books.displayTitle(book);
  const pure = !showBookPhoto(book, list);
  return `<div class="book-cover-wrap">
    <a class="book-cover-card${pure ? ' is-pure' : ''}" data-theme="${esc(th.id)}" href="#/buch/${esc(book.id)}" style="--b-bg:${th.bg};--b-dark:${th.dark};--b-ink:${th.ink};--b-trim:${th.trim}">
      <span class="bc-spine"></span>
      ${pure ? '<span class="bc-spacer" aria-hidden="true"></span>' : `<span class="bc-photo">${bookCollageHtml(list)}</span>`}
      <span class="bc-plate">
        ${topic ? `<small>${esc(topic.label)}</small>` : ''}
        <b>${esc(title)}</b>
        <span>${esc(pl(list.length, 'recipe'))}</span>
      </span>
      <span class="bc-pages"></span>
    </a>
    <button class="bc-edit" type="button" data-act="book-edit" data-id="${esc(book.id)}" aria-label="${esc(title)}">${icon.edit}</button>
  </div>`;
}

function viewShelf() {
  document.title = `${t('shelf_title')} · Cultor Culina`;
  const books = Books.getBooks();
  const suggestions = Books.suggestAutoBooks(recipes, books);
  const pendingAuto = suggestions.filter((s) => !s.exists);
  if (pulledBookId && !books.some((b) => b.id === pulledBookId)) pulledBookId = '';

  const bar = `<div class="shelf-bar">
    <div class="shelf-bar-btns">
      <button class="btn primary sm" type="button" data-act="books-auto">${icon.sparkle}${esc(t('shelf_auto_btn'))}${pendingAuto.length ? ` (${pendingAuto.length})` : ''}</button>
      <button class="btn outline sm" type="button" data-act="book-new">${icon.plus}${esc(t('shelf_new_btn'))}</button>
    </div>
    <div class="seg" role="group" aria-label="${esc(t('shelf_title'))}">
      <button type="button" data-act="shelf-mode" data-m="spines" aria-pressed="${shelfMode === 'spines'}">${esc(t('shelf_mode_spines'))}</button>
      <button type="button" data-act="shelf-mode" data-m="covers" aria-pressed="${shelfMode === 'covers'}">${esc(t('shelf_mode_covers'))}</button>
    </div>
  </div>`;

  if (!books.length) {
    const emptyMsg = recipes.length
      ? (pendingAuto.length
        ? t('shelf_empty_with_recipes', { recipes: pl(recipes.length, 'recipe'), books: pl(pendingAuto.length, 'themeBook') })
        : t('shelf_empty_with_recipes_fallback', { recipes: pl(recipes.length, 'recipe') }))
      : t('shelf_empty_no_recipes');
    return `<header class="page-hero"><h1 class="display">${esc(t('shelf_title'))}</h1><p class="hero-sub">${esc(t('shelf_empty_sub'))}</p></header>
      ${libSwitchHtml('regal')}
      ${recipes.length ? bar : ''}
      <div class="bookshelf empty-shelf">
        <div class="shelf-tier">
          <div class="shelf-wall empty-wall">
            <span class="empty-illus"><img src="img/empty-shelf.jpg" alt="" loading="lazy"></span>
            <p>${esc(emptyMsg)}</p>
            <div class="btn-col">
              ${recipes.length ? `<button class="btn primary block" type="button" data-act="books-auto">${icon.sparkle}${esc(t('shelf_auto_fill'))}</button>
                <button class="btn outline block" type="button" data-act="book-new">${icon.plus}${esc(t('shelf_new_create'))}</button>`
                : `<button class="btn primary block" type="button" data-act="add-photo">${icon.camera}${esc(t('shelf_first_scan'))}</button>`}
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

  const shelfSub = shelfMode === 'spines'
    ? t('shelf_sub_spines', { count: pl(books.length, 'book') })
    : t('shelf_sub_covers', { count: pl(books.length, 'book') });
  return `<header class="page-hero"><h1 class="display">${esc(t('shelf_title'))}</h1><p class="hero-sub">${esc(shelfSub)}</p></header>
    ${libSwitchHtml('regal')}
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
    return `<div class="top-bar"><a class="glass-btn" href="#/regal" aria-label="${esc(t('book_prev'))}">${icon.back}</a></div>
      <div class="empty"><h2>${esc(t('book_not_found'))}</h2><p>${esc(t('book_deleted_hint'))}</p></div>`;
  }
  document.title = `${Books.displayTitle(book)} · Cultor Culina`;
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
    const pure = !showBookPhoto(book, rawList);
    pageHtml = `<div class="book-page is-cover ${st.anim}" style="--b-bg:${theme.bg};--b-dark:${theme.dark};--b-ink:${theme.ink};--b-trim:${theme.trim}">
      <div class="book-cover-hero${pure ? ' is-pure' : ''}" data-theme="${esc(theme.id)}">
        <span class="bc-spine"></span>
        ${pure
          ? `<div class="bch-photo is-art-preview" data-theme="${esc(theme.id)}" aria-hidden="true"><span class="bc-spine"></span></div>`
          : `<div class="bch-photo">${bookCollageHtml(rawList)}</div>`}
        <div class="bch-title">
          ${topic ? `<span class="bch-eyebrow">${esc(topic.label)}</span>` : ''}
          <h1>${esc(Books.displayTitle(book))}</h1>
          <p>${esc(Books.displaySubtitle(book) || (topic ? t('book_auto_sub', { topic: topic.label }) : t('book_personal_sub')))} · ${esc(pl(list.length, 'recipe'))}</p>
        </div>
      </div>
      ${list.length ? `<div class="book-toc">
        <h2>${esc(t('book_toc'))}</h2>
        <div class="toc-list">${list.map((r, idx) => {
          const im = imageUrl(r);
          const rc = Catalog.categoryById(Catalog.primaryCategory(r)) || Catalog.cuisineById(Catalog.primaryCuisine(r));
          return `<div class="toc-item">
            <button class="toc-row" type="button" data-act="book-go" data-id="${esc(book.id)}" data-p="${idx + 1}">
              <span class="toc-num">${idx + 1}.</span>
              <span class="toc-thumb">${im ? `<img src="${esc(im)}" alt="">` : icon.pot}</span>
              <span class="toc-txt"><b>${esc(r.title)}</b><span>${esc([rc?.label, r.totalMinutes ? fmtMin(r.totalMinutes) : ''].filter(Boolean).join(' · ') || t('recipe_fallback'))}</span></span>
              <span class="toc-arrow">${icon.next}</span>
            </button>
            <button class="toc-del" type="button" data-act="book-remove-recipe" data-id="${esc(book.id)}" data-rid="${esc(r.id)}" aria-label="${esc(t('book_page_remove'))}" title="${esc(t('book_page_remove'))}">${icon.trash}</button>
          </div>`;
        }).join('')}</div>
        <button class="btn primary block" type="button" data-act="book-go" data-id="${esc(book.id)}" data-p="1">${icon.bookOpen}${esc(t('book_first_open'))}</button>
      </div>` : `<div class="empty"><p>${esc(rawList.length ? t('book_no_match') : t('book_empty'))}</p>
        <button class="btn outline sm" type="button" data-act="${rawList.length ? 'book-clear-all' : 'book-edit'}" data-id="${esc(book.id)}">${esc(rawList.length ? t('book_reset_filter') : t('book_add_recipes'))}</button></div>`}
    </div>`;
  } else {
    const r = list[st.page - 1];
    const im = imageUrl(r);
    const cats = Catalog.classifyRecipe(r).slice(0, 2).map((cid) => Catalog.categoryById(cid)).filter(Boolean);
    const cuis = Catalog.classifyCuisine(r).slice(0, 1).map((cid) => Catalog.cuisineById(cid)).filter(Boolean);
    const ingrList = (r.ingredients || []).slice(0, 12);
    const stepList = (r.steps || []).slice(0, 5);
    pageHtml = `<div class="book-page is-sheet ${st.anim}">
      <div class="bp-folio"><span>${esc(Books.displayTitle(book))}</span><span>${esc(t('book_page', { n: st.page, total: list.length }))}</span></div>
      <a class="bp-hero" href="#/r/${esc(r.id)}">
        ${im ? `<img src="${esc(im)}" alt="">` : `<span class="rc-ph">${icon.pot}</span>`}
      </a>
      ${cats.length || cuis.length || r.totalMinutes || r.servings || r.nutrition?.per100g?.kcal > 0 ? `<div class="chips">${r.totalMinutes ? `<span class="chip">${icon.clock}${fmtMin(r.totalMinutes)}</span>` : ''}${r.servings ? `<span class="chip">${esc(servingText(r))}</span>` : ''}${r.nutrition?.per100g?.kcal > 0 ? `<span class="chip soft">~${Number(r.nutrition.per100g.kcal)} kcal / 100 g</span>` : ''}${[...cats, ...cuis].map((c) => `<span class="chip soft">${esc(c.label)}</span>`).join('')}</div>` : ''}
      <h1 class="bp-title">${esc(r.title)}</h1>
      ${partialBadge(r)}
      ${r.description ? `<p class="bp-desc">${esc(r.description)}</p>` : ''}
      ${ingrList.length ? `<div class="bp-sec"><h3>${esc(t('sec_ingredients'))}</h3><ul class="bp-ingr">${ingrList.map((i) => `<li><b>${esc(amountText(r, i))}</b><span>${esc(i.name)}</span></li>`).join('')}${(r.ingredients || []).length > ingrList.length ? `<li class="more">${esc(t('book_more_ingr', { n: r.ingredients.length - ingrList.length }))}</li>` : ''}</ul></div>` : ''}
      ${stepList.length ? `<div class="bp-sec"><h3>${esc(t('sec_steps'))}</h3><ol class="bp-steps">${stepList.map((s) => `<li>${esc(stepText(s))}</li>`).join('')}${(r.steps || []).length > stepList.length ? `<li class="more">${esc(t('book_more_steps', { n: r.steps.length - stepList.length }))}</li>` : ''}</ol></div>` : ''}
      <a class="btn primary block" href="#/r/${esc(r.id)}">${esc(t('book_open_cook'))}</a>
      <button class="link-btn danger block" type="button" data-act="book-remove-recipe" data-id="${esc(book.id)}" data-rid="${esc(r.id)}">${icon.trash}${esc(t('book_page_remove'))}</button>
    </div>`;
  }
  st.anim = '';

  return `
    <div class="top-bar book-topbar">
      <a class="glass-btn" href="#/regal" aria-label="${esc(t('book_prev'))}">${icon.back}</a>
      <span class="book-pos">${esc(st.page === 0 ? t('book_titlepage') : t('book_pos', { n: st.page, total: list.length }))}</span>
      <span class="book-topbar-actions">
        <button class="glass-btn" type="button" data-act="book-share" data-id="${esc(book.id)}" aria-label="${esc(t('book_share_btn'))}">${icon.share}</button>
        <button class="glass-btn" type="button" data-act="book-edit" data-id="${esc(book.id)}" aria-label="${esc(t('book_edit_title'))}">${icon.edit}</button>
        <button class="glass-btn danger" type="button" data-act="book-delete" data-id="${esc(book.id)}" aria-label="${esc(t('book_delete'))}">${icon.trash}</button>
      </span>
    </div>
    ${controls}
    <div class="book-stage" data-book-stage data-id="${esc(book.id)}">${pageHtml}</div>
    ${list.length ? `<div class="book-nav">
      <button class="btn outline sm" type="button" data-act="book-flip" data-id="${esc(book.id)}" data-d="-1" ${st.page <= 0 ? 'disabled' : ''}>${icon.back}${esc(t('book_prev'))}</button>
      <span class="book-dots">${esc(st.page === 0 ? t('book_toc_short') : `${st.page} / ${list.length}`)}</span>
      <button class="btn primary sm" type="button" data-act="book-flip" data-id="${esc(book.id)}" data-d="1" ${st.page >= list.length ? 'disabled' : ''}>${esc(t('book_next'))}${icon.next}</button>
    </div>` : ''}`;
}

// ---------- Neues Rezept: Fotos, Video, Link oder Text → KI
// ---------- Updates: beim Start und beim Zurückkehren in die App nach einer neuen Version schauen
let lastUpdateCheck = 0;
async function newWorkerReady(reg) {
  const sw = reg?.installing || reg?.waiting;
  if (!sw) return;
  await new Promise((resolve) => {
    const done = () => resolve();
    sw.addEventListener('statechange', () => { if (sw.state === 'activated' || sw.state === 'redundant') done(); });
    setTimeout(done, 5000);
  });
}
async function checkForUpdate() {
  if (Date.now() - lastUpdateCheck < 60000) return;
  lastUpdateCheck = Date.now();
  try {
    const res = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
    const latest = (await res.json())?.version;
    if (!latest || latest === APP_VERSION) return;
    const reg = await navigator.serviceWorker?.getRegistration?.();
    await reg?.update?.().catch(() => {});
    await newWorkerReady(reg);
    const busy = imagePending.size > 0 || jobs.size > 0; // auch ein gescheiterter Auftrag hält noch die Fotos
    const tried = sessionStorage.getItem('culina.reloadFor') === latest;
    if (busy || tried || route().page === 'bearbeiten' || document.querySelector('.sheet-wrap.open')) {
      toast(t('update_ready', { v: latest }), { label: t('update_reload'), run: () => location.reload() }, 12000);
      return;
    }
    sessionStorage.setItem('culina.reloadFor', latest);
    location.reload();
  } catch { /* offline: später nochmal */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkForUpdate(); });

// Aufträge laufen im Hintergrund weiter: Das X schließt nur die Ansicht, man kann in der App
// weiter stöbern. Ist ein Rezept fertig, kommt ein Hinweis mit „Ansehen“.
let job = null; // der Auftrag, der gerade unter #/neu angezeigt wird
const jobs = new Map(); // token → Auftrag { kind, files[], urls[], file, videoUrl, link, extraText, text, status, stage, error, token }
const alive = (token) => jobs.has(token);
function clearJobMedia(j) {
  j?.urls?.forEach((u) => URL.revokeObjectURL(u));
  if (j?.videoUrl) URL.revokeObjectURL(j.videoUrl);
}
const viewingJob = (j) => !!j && job === j && route().page === 'neu';
function discardJob(j) {
  if (!j) return;
  jobs.delete(j.token);
  clearJobMedia(j);
  if (job === j) job = null;
  updateJobsPill();
}
// Fortschritt anzeigen: in der Auftragsansicht neu zeichnen, sonst nur die kleine Leiste
function jobUpdate(j) {
  if (viewingJob(j)) render(); else updateJobsPill();
}
function jobDone(j, hash, msg) {
  const wasViewing = viewingJob(j);
  jobs.delete(j.token);
  clearJobMedia(j);
  if (job === j) job = null;
  if (wasViewing) {
    location.hash = hash;
    if (msg) toast(msg);
    return;
  }
  updateJobsPill();
  if (['home', 'regal'].includes(route().page)) render();
  toast(msg || t('job_done'), { label: t('job_open'), run: () => { location.hash = hash; } }, 7000);
}
function jobFailed(j) {
  if (viewingJob(j)) { render(); return; }
  updateJobsPill();
  toast(t('job_failed'), { label: t('job_show'), run: () => openJob(j) }, 7000);
}
function openJob(j) {
  if (!j || !jobs.has(j.token)) return;
  job = j;
  if (route().page === 'neu') render(); else location.hash = '#/neu';
}
function updateJobsPill() {
  const list = [...jobs.values()].filter((x) => !viewingJob(x));
  const busy = list.filter((x) => x.status === 'busy');
  const failed = list.filter((x) => x.status !== 'busy');
  let el = document.querySelector('.jobs-pill');
  document.body.classList.toggle('has-jobs', !!list.length);
  if (!list.length) { el?.remove(); return; }
  if (!el) {
    el = document.createElement('button');
    el.type = 'button';
    el.className = 'jobs-pill';
    el.addEventListener('click', () => {
      const all = [...jobs.values()];
      openJob(all.find((x) => x.status !== 'busy') || all[0]);
    });
    document.body.append(el);
  }
  el.classList.toggle('failed', !busy.length);
  el.innerHTML = busy.length
    ? `<span class="spinner sm" aria-hidden="true"></span><span>${esc(busy.length === 1 ? t('jobs_busy_one') : t('jobs_busy_many', { n: busy.length }))}${failed.length ? ` · ${esc(t('jobs_failed_short', { n: failed.length }))}` : ''}</span>`
    : `${icon.info}<span>${esc(t('jobs_failed', { n: failed.length }))}</span>`;
}
function startJob(kind, payload) {
  if (kind !== 'import' && !AI.hasKey()) { openKeySheet(() => startJob(kind, payload)); return; }
  if (job && job.status !== 'busy') discardJob(job);
  job = {
    kind,
    ...payload,
    status: 'busy',
    stage: kind === 'import' ? t('share_import_busy') : '',
    error: '',
    token: uuid(),
    urls: (payload.files || []).map((f) => URL.createObjectURL(f)),
    videoUrl: payload.file ? URL.createObjectURL(payload.file) : '',
  };
  jobs.set(job.token, job);
  if (route().page === 'neu') render(); else location.hash = '#/neu';
  if (kind === 'import') runImportPackage(job.token, payload.pkg);
  else runJob(job.token);
}

// Mehrere Links auf einmal: für jeden ein eigener Auftrag, höchstens so viele, wie der Abruf-Server in einer Minute schafft
const MAX_LINKS = 5;
function startLinks(links) {
  if (!AI.hasKey()) { openKeySheet(() => startLinks(links)); return; }
  links.slice(0, MAX_LINKS).forEach((link) => startJob('link', { link, extraText: '' }));
  if (links.length > MAX_LINKS) toast(t('links_max', { n: MAX_LINKS }), null, 6000);
}

async function runImportPackage(token, pkg) {
  const j = jobs.get(token);
  const targetLang = I18n.getLang();
  const targetName = t(`lang_name_${targetLang}`);
  try {
    if (pkg.kind === 'recipe') {
      let rec = { ...pkg.recipe };
      const srcLang = pkg.lang || AI.recipeLang(rec);
      if (srcLang !== targetLang && AI.hasKey()) {
        j.stage = t('share_import_translating', { lang: targetName });
        jobUpdate(j);
        const res = await AI.translateRecipe(rec, targetLang);
        rec = res.recipe;
      } else if (!rec.textLang) {
        rec.textLang = srcLang;
      }
      if (!alive(token)) return;
      const r = {
        ...rec,
        id: uuid(),
        createdAt: new Date().toISOString(),
        source: { kind: 'share', url: rec.source?.url || '', pageIds: [] },
        isNew: true,
      };
      delete r.imageId;
      if (pkg.photo) {
        const blob = await Img.fromDataUrl(pkg.photo);
        const small = await Img.shrink(blob, 1400);
        r.imageId = `${r.id}-img`;
        await DB.putPhoto(r.imageId, small);
        photos.set(r.imageId, small);
        delete r.imageUrl;
      }
      await DB.putRecipe(r);
      await loadAll();
      j.onSaved?.();
      jobDone(j, `#/r/${r.id}`, t('share_import_saved'));
      return;
    }

    // Ganzes Kochbuch importieren & sprachübergreifend übersetzen
    const newIds = [];
    const total = pkg.recipes.length;
    for (let i = 0; i < total; i += 1) {
      if (!alive(token)) return;
      let rec = { ...pkg.recipes[i] };
      const origIdx = rec._idx != null ? String(rec._idx) : String(i);
      delete rec._idx;
      const srcLang = rec.textLang || pkg.lang || AI.recipeLang(rec);
      if (srcLang !== targetLang && AI.hasKey()) {
        j.stage = t('share_import_book_progress', { n: i + 1, total });
        jobUpdate(j);
        const res = await AI.translateRecipe(rec, targetLang);
        rec = res.recipe;
      } else if (!rec.textLang) {
        rec.textLang = srcLang;
      }
      if (!alive(token)) return;
      const r = {
        ...rec,
        id: uuid(),
        createdAt: new Date().toISOString(),
        source: { kind: 'share', url: rec.source?.url || '', pageIds: [] },
        isNew: false,
      };
      delete r.imageId;
      const photoData = pkg.photos?.[origIdx];
      if (typeof photoData === 'string' && photoData.startsWith('data:image/')) {
        const blob = await Img.fromDataUrl(photoData);
        const small = await Img.shrink(blob, 1400);
        r.imageId = `${r.id}-img`;
        await DB.putPhoto(r.imageId, small);
        photos.set(r.imageId, small);
        delete r.imageUrl;
      }
      await DB.putRecipe(r);
      newIds.push(r.id);
    }

    let bookTitle = pkg.book.title || '';
    let bookSub = pkg.book.subtitle || '';
    let bookI18n;
    const isAutoBook = pkg.book.mode === 'auto' && !!(pkg.book.category || pkg.book.cuisine);
    if (isAutoBook) {
      const topic = pkg.book.cuisine ? Catalog.cuisineById(pkg.book.cuisine) : Catalog.categoryById(pkg.book.category);
      if (topic) {
        bookTitle = topic.bookTitle;
        bookSub = t('book_auto_sub', { topic: topic.label });
      }
    } else if (pkg.lang && pkg.lang !== targetLang && AI.hasKey() && bookTitle) {
      j.stage = t('share_import_book_meta');
      jobUpdate(j);
      try {
        const meta = await AI.translateBookMeta({ ...pkg.book, textLang: pkg.lang }, targetLang);
        bookTitle = meta.title || bookTitle;
        bookSub = meta.subtitle || bookSub;
        bookI18n = meta.i18n;
      } catch { /* Originaltitel behalten */ }
    }
    if (!alive(token)) return;
    const bookId = uuid();
    Books.upsertBook({
      id: bookId,
      title: bookTitle || t('book_new_title'),
      subtitle: bookSub,
      customTitle: !isAutoBook,
      theme: pkg.book.theme,
      coverStyle: pkg.book.coverStyle === 'art' ? 'art' : 'framed',
      mode: isAutoBook ? 'auto' : 'manual',
      category: isAutoBook ? pkg.book.category : '',
      cuisine: isAutoBook ? pkg.book.cuisine : '',
      recipeIds: isAutoBook ? [] : newIds,
      textLang: isAutoBook ? undefined : (bookI18n ? targetLang : (pkg.lang || targetLang)),
      i18n: isAutoBook ? undefined : bookI18n,
    });
    await loadAll();
    j.onSaved?.();
    jobDone(j, `#/buch/${bookId}`, t('share_import_book_saved', { title: bookTitle, count: pl(newIds.length, 'recipe') }));
  } catch (ex) {
    if (!alive(token)) return;
    j.status = 'error';
    j.error = ex.message || t('err_unknown');
    jobFailed(j);
  }
}
// So viele Bilder eines TikTok-Fotobeitrags liest die KI
const MAX_SLIDES = 8;
async function runJob(token) {
  const j = jobs.get(token);
  setTimeout(AI.warmUp, 0); // während der Link abgerufen wird
  try {
    let res;
    let pages = [];
    let meta = null;
    // Bilder fürs Titelbild laden schon, während die KI noch liest. Ob das klappt, zählt erst beim Titelbild
    let shots = [];
    const loadEarly = (photos) => { photos.catch(() => {}); shots = photos; };
    if (j.kind === 'photo') {
      pages = (await Promise.all(j.files.map((f) => Img.readable(f, 2200)))).flat();
      j.pages = pages;
      res = await AI.recipeFromPhotos(pages);
    } else if (j.kind === 'video') {
      shots = Img.videoFrames(j.file, [0.03, 0.45, 0.65, 0.8, 0.92, 0.98]).then((list) => list.map((blob) => ({ blob })));
      res = await AI.recipeFromVideo(j.file, {
        onStage: (s) => { if (alive(token)) { j.stage = s; jobUpdate(j); } },
      });
    } else if (j.kind === 'link') {
      const yt = AI.youTubeId(j.link);
      // Eine Obergrenze für den ganzen Auftrag: Abrufen, Lesen und KI zusammen
      const deadline = Date.now() + (yt ? AI.LIMIT_VIDEO : AI.LIMIT_TEXT);
      const remaining = () => Math.max(8000, deadline - Date.now());
      if (AI.isTikTokUrl(j.link)) {
        j.stage = t('new_busy_tiktok_load');
        jobUpdate(j);
        meta = await AI.fetchTikTokMeta(j.link);
        j.meta = meta;
        if (!alive(token)) return;
        if (meta?.gone || (!meta && !j.extraText)) {
          j.status = meta ? 'none' : 'error';
          j.error = meta ? t('post_gone', { app: 'TikTok' }) : t('tiktok_unreachable');
          jobFailed(j);
          return;
        }
        loadEarly(Cover.tikTokPhotos(meta));
        j.stage = t('new_busy_tiktok_ai');
        jobUpdate(j);
        res = await AI.recipeFromLink(j.link, {
          meta,
          extraText: j.extraText || '',
          timeoutMs: remaining(),
          // Fotobeitrag: Steht das Rezept nicht im Text, liest die KI die Bilder
          loadSlides: async () => Promise.all((await shots.catch(() => [])).slice(0, MAX_SLIDES).map((x) => Img.shrink(x.blob, 1600))),
          onStage: (st) => {
            if (!alive(token)) return;
            j.stage = t(st === 'slides' ? 'new_busy_tiktok_slides' : 'new_busy_site');
            jobUpdate(j);
          },
        });
        pages = res.pages || [];
      } else if (yt) {
        j.stage = t('new_busy_yt_desc');
        jobUpdate(j);
        // Erst Titel & Beschreibung lesen (schnell); das Video schaut die KI nur an, wenn dort kein Rezept steht
        meta = await AI.fetchYouTubeMeta(yt);
        j.meta = meta;
        if (!alive(token)) return;
        if (meta?.gone) {
          j.status = 'none';
          j.error = t('yt_gone');
          jobFailed(j);
          return;
        }
        loadEarly(Cover.youTubePhotos(yt));
        const ytMin = meta?.lengthSeconds ? Math.max(1, Math.round(meta.lengthSeconds / 60)) : 0;
        res = await AI.recipeFromLink(j.link, {
          meta,
          extraText: j.extraText || '',
          timeoutMs: remaining(),
          onStage: (st) => {
            if (!alive(token)) return;
            j.stage = st === 'fast-text' ? t('new_busy_tiktok_ai') : st === 'recipe-site' ? t('new_busy_site') : (ytMin ? t('new_busy_yt_len', { min: ytMin }) : t('new_busy_yt'));
            jobUpdate(j);
          },
        });
      } else {
        res = await AI.recipeFromLink(j.link, { meta, extraText: j.extraText || '' });
      }
    } else {
      res = await AI.recipeFromText(j.text);
    }
    if (!alive(token)) return;
    const rec = res.recipe;
    if (!rec.isRecipe) {
      j.status = 'none';
      j.error = rec.problem || t('ai_no_recipe');
      jobFailed(j);
      return;
    }
    const cleanSourceUrl = AI.cleanRecipeLink(meta?.canonicalUrl || j.link || '');
    if (j.kind === 'photo' && rec.incomplete) rec.problem = [rec.problem, t('photo_part', { n: MAX_PHOTOS })].filter(Boolean).join(' ');
    const r = { id: (isKept(byId(j.keepId)) && j.keepId) || uuid(), createdAt: new Date().toISOString(), ...rec, source: { kind: j.kind, url: cleanSourceUrl, pageIds: [], ...(res.viaLink ? { via: res.viaLink } : {}) }, isNew: true };
    delete r.isRecipe;
    delete r.dishPhoto;
    if (r.noAi && res.src) r.aiTodo = { n: 1, next: Date.now() + FINISH_WAIT[0], src: res.src };
    r.categories = Catalog.settleCategories(r);
    if (isPartialRecipe(r)) r.incomplete = true;
    // Seitenfotos als Quelle behalten, Bild des Gerichts ausschneiden
    for (const [k, p] of pages.entries()) {
      const pid = `${r.id}-p${k}`;
      await DB.putPhoto(pid, await Img.shrink(p, 1400, null, 0.8));
      r.source.pageIds.push(pid);
    }
    // Fotos mit Link sind Screenshots fremder Beiträge: wie Videobilder behandeln (nie Personen)
    const ownPhoto = j.kind === 'photo' && !j.link;
    if (ownPhoto) await cropDish(r, rec.dishPhoto, j.files?.length === pages.length ? j.files : pages);
    // Das Titelbild entsteht danach im Hintergrund: Das Rezept ist sofort da
    const wantsImage = !ownPhoto && (j.kind !== 'text' || !!cleanSourceUrl);
    if (wantsImage) r.coverTodo = { n: 1, next: Date.now() + COVER_WAIT[0] };
    await DB.putRecipe(r);
    await loadAll();
    planFinish();
    if (wantsImage && !r.aiTodo) { // sonst erst, wenn die KI das Rezept fertiggestellt hat
      if (j.kind === 'photo') shots = pages.map((blob) => ({ blob }));
      const siteUrl = res.viaLink || (AI.youTubeId(j.link) || AI.isTikTokUrl(j.link) ? '' : j.link || '');
      // Text, der zu einem Link eingefügt wurde: die Bilder dazu erst noch holen
      addCover(r.id, j.kind === 'text' ? sourcePhotos(r, { must: true }) : Cover.gather([shots, siteUrl ? Cover.sitePhotos(res.pageImages, siteUrl) : []]));
    }
    jobDone(j, `#/r/${r.id}`, t(r.incomplete ? 'job_partial_title' : 'job_done_title', { title: r.title }));
  } catch (ex) {
    if (!alive(token)) return;
    j.status = 'error';
    j.error = ex.message || t('err_unknown');
    jobFailed(j);
  }
}

// Eigene Kochbuch-Fotos: Bild des Gerichts direkt ausschneiden
async function cropDish(r, dish, files) {
  const file = files[dish?.page];
  if (file && Img.usableBox(dish.box)) await storeDishImage(r, await Img.shrink(file, DISH_MAX, dish.box, DISH_Q, dish.rotate));
}
// Klappt das Einlesen gerade nicht: Fotos oder Link als Rezept ohne Inhalt merken, damit nichts verloren geht.
// Eingelesen wird später mit einem Tipp auf der Rezeptseite.
const isKept = (r) => !!r?.noAi && !r.ingredients?.length && !r.steps?.length;
const canKeep = (j) => (j?.kind === 'photo' ? j.status === 'error' && !!j.pages?.length : j?.kind === 'link' && !j.meta?.gone && !!AI.recipeLinkHost(j.link));
async function keepForLater(j) {
  const known = isKept(byId(j.keepId)) && byId(j.keepId); // von dort kam der Versuch, der Eintrag steht schon da
  const pages = j.kind === 'photo' ? j.pages : [];
  const date = fmtDate(new Date().toISOString());
  const r = known || {
    id: uuid(), createdAt: new Date().toISOString(), description: '', servings: 0, prepMinutes: 0, totalMinutes: 0, ingredients: [], steps: [], tags: [], categories: [],
    title: (!pages.length && AI.nameOfPost(j.meta)) || t(pages.length ? 'keep_title' : 'keep_link_title', { date, host: AI.recipeLinkHost(j.link) }),
    source: { kind: j.kind, url: AI.cleanRecipeLink(j.meta?.canonicalUrl || j.link || ''), pageIds: [] }, textLang: I18n.getLang(),
    incomplete: true, noAi: true, problem: t(pages.length ? 'keep_note' : 'keep_link_note'), isNew: false,
  };
  if (!known) {
    for (const [k, p] of pages.entries()) {
      const pid = `${r.id}-p${k}`;
      await DB.putPhoto(pid, p);
      r.source.pageIds.push(pid);
    }
    await DB.putRecipe(r);
    await loadAll();
  }
  jobDone(j, `#/r/${r.id}`, t(pages.length ? 'keep_done' : 'keep_link_done'));
}
// Beim Einlesen war die KI nicht erreichbar: jetzt nachholen, aus den gemerkten Fotos oder aus den Zeilen des Rezepts
async function finishWithAi(r) {
  const later = isKept(r);
  const pages = later ? await Promise.all(r.source.pageIds.map((id) => DB.getPhoto(id))) : [];
  const blobs = pages.filter(Boolean);
  if (later && !blobs.length) throw new Error(t('keep_gone'));
  const { recipe: { isRecipe, dishPhoto, ...recipe } } = later ? await AI.recipeFromPhotos(blobs) : await readAgain(r);
  if (later && !isRecipe) throw new Error(recipe.problem || t('ai_no_recipe'));
  const now = byId(r.id);
  if (!now?.noAi) return; // inzwischen gelöscht oder selbst bearbeitet
  for (const k of ['noAi', 'aiTodo', 'i18n', 'incomplete']) delete now[k];
  Object.assign(now, recipe);
  now.categories = Catalog.settleCategories(now);
  if (isPartialRecipe(now)) now.incomplete = true;
  if (later) {
    now.isNew = true;
    const { url } = now.source;
    if (url && !now.imageId) now.coverTodo = { n: 1, next: Date.now() + COVER_WAIT[0] }; else if (!now.imageId) await cropDish(now, dishPhoto, blobs);
    for (const [k, id] of now.source.pageIds.entries()) if (pages[k]) { await DB.putPhoto(id, await Img.shrink(pages[k], 1400, null, 0.8)); Img.forget(id); }
  }
  await DB.putRecipe(now);
  if (now.coverTodo && !now.imageId) addCover(now.id, sourcePhotos(now, { must: true }));
  toast(t('finish_done'), route().arg === now.id ? null : { label: t('job_open'), run: () => { location.hash = `#/r/${now.id}`; } });
}
// Zum Fertigstellen liest die KI das Original. Gemerkt ist es nur auf diesem Gerät, sonst holt es die App noch einmal über den Link
async function readAgain(r) {
  if (r.aiTodo?.src) return AI.finishRecipe(r, r.aiTodo.src);
  const url = r.source?.kind === 'link' ? r.source.url : '';
  if (url) {
    const yt = AI.youTubeId(url);
    const meta = AI.isTikTokUrl(url) ? await AI.fetchTikTokMeta(url) : yt ? await AI.fetchYouTubeMeta(yt) : null;
    const res = await AI.recipeFromLink(url, { meta }).catch(() => null);
    if (res?.recipe.noAi) throw new Error(t('ai_none'));
    if (res?.recipe.isRecipe) return res;
  }
  return AI.finishRecipe(r);
}
// Das geht auch von selbst: Wartezeit vor dem 1., 2., … Versuch. Danach bleibt der Knopf auf der Rezeptseite
const FINISH_WAIT = [12000, 60000, 5 * 60000, 30 * 60000, 3 * 3600000, 12 * 3600000];
let finishTimer = 0;
let finishRuns = false;
function planFinish() {
  clearTimeout(finishTimer);
  const next = Math.min(...recipes.filter((r) => r.noAi && r.aiTodo).map((r) => r.aiTodo.next));
  if (next < Date.now() + 3600000) finishTimer = setTimeout(resumeFinish, Math.max(1000, next - Date.now()));
}
async function resumeFinish() {
  if (finishRuns || document.hidden || !navigator.onLine || !AI.hasKey()) return;
  finishRuns = true;
  try {
    for (const { id } of recipes.filter((x) => x.noAi && x.aiTodo)) {
      const r = byId(id);
      const { page, arg } = route();
      if (!r?.aiTodo || Date.now() < r.aiTodo.next || finishing.has(id)) continue;
      if (arg === id && page !== 'r') { r.aiTodo.next = Date.now() + 60000; continue; } // wird gerade gekocht oder bearbeitet
      r.aiTodo = { ...r.aiTodo, n: r.aiTodo.n + 1, next: Date.now() + (FINISH_WAIT[r.aiTodo.n] || 0) };
      await DB.putRecipe(r);
      finishing.add(id);
      redraw(id);
      try {
        await finishWithAi(r);
      } catch {
        const now = byId(id);
        if (now?.aiTodo?.n > FINISH_WAIT.length) { delete now.aiTodo; await DB.putRecipe(now); if (now.coverTodo) resumeCovers(); }
      }
      finishing.delete(id);
      redraw(id);
    }
  } catch { /* Speicher nicht verfügbar: beim nächsten Öffnen wieder */ } finally { finishRuns = false; planFinish(); }
}

// ---------- Titelbild (wie es entsteht: js/titelbild.js)
const DISH_MAX = Cover.COVER_PX;
const DISH_Q = Cover.COVER_Q;
// Rezepte, deren Bild gerade entsteht
const imagePending = new Set();
// Rezepte ohne Bild, weil die KI dabei nicht erreichbar war (nicht: weil kein Bild passt)
const imageFailed = new Set();
// Wartezeit vor dem 2., 3., 4. und 5. Versuch, danach bleibt das Rezept ohne Bild
const COVER_WAIT = [60000, 600000, 3 * 3600000, 12 * 3600000];
// Macht das Titelbild im Hintergrund und hängt es an das schon gespeicherte Rezept. r.coverTodo bleibt stehen,
// bis das geklappt hat: Wird die App vorher geschlossen, geht es beim nächsten Öffnen weiter.
// n = wievielter Versuch, next = frühestens dann der nächste, used = kostenlose KI-Bilder des Tages aufgebraucht.
// Aufgebraucht zählt nicht als Versuch: Bis es wieder welche gibt, kann es länger dauern
async function addCover(id, photoList) {
  if (imagePending.has(id) || !byId(id)) return;
  imagePending.add(id);
  let cover;
  const last = (byId(id).coverTodo?.n || 1) > COVER_WAIT.length;
  try { cover = await Cover.makeCover(await photoList, byId(id), { last }); } catch { cover = { failed: true }; }
  imagePending.delete(id);
  // Inzwischen gelöscht oder selbst ein Bild gewählt: nichts überschreiben
  const r = byId(id);
  if (!r) return;
  const { n = 1 } = r.coverTodo || {};
  const used = !!cover?.used;
  const wait = !cover?.failed || r.imageId ? 0 : used ? Cover.PAINT_WAIT : COVER_WAIT[n - 1];
  if (cover?.failed) imageFailed.add(id); else imageFailed.delete(id);
  if (!wait) delete r.coverTodo;
  else {
    r.coverTodo = { n: used ? n - 1 : n, next: Date.now() + wait, used };
    if (wait <= Cover.PAINT_WAIT) setTimeout(resumeCovers, wait + 1000);
  }
  try {
    if (cover?.blob && !r.imageId) await storeDishImage(r, cover.blob, cover);
    await DB.putRecipe(r);
  } catch { /* Speicher voll: Rezept bleibt ohne Bild */ }
  redraw(id);
}
// Ein Rezept hat sich im Hintergrund geändert: neu zeichnen, wenn es gerade zu sehen und nichts darüber offen ist
function redraw(id) {
  const { page, arg } = route();
  if (document.querySelector('.sheet-wrap.open')) return;
  if (page === 'home' || page === 'regal' || (page === 'r' && arg === id)) render();
}
// Titelbilder nachholen, die nicht fertig geworden sind, eins nach dem anderen
let coversRunning = false;
async function resumeCovers() {
  if (coversRunning || document.hidden || !navigator.onLine || !AI.hasKey()) return;
  coversRunning = true;
  try {
    for (const { id } of recipes.filter((x) => x.coverTodo && !x.imageId)) {
      const r = byId(id);
      const { n = 1, next = 0, used } = r?.coverTodo || {};
      if (!r?.coverTodo || r.imageId || imagePending.has(id) || Date.now() < next || (used && Cover.usedUp())) continue;
      if (r.aiTodo?.n < 4) continue; // Die KI stellt das Rezept erst noch fertig, dann weiß das Bild, worum es geht
      r.coverTodo = { n: n + 1, next: Date.now() + COVER_WAIT[0] };
      await DB.putRecipe(r);
      await addCover(id, sourcePhotos(r, { must: n < 3 })); // ab dem 4. Versuch geht es auch ohne das Original
    }
    for (const { id } of recipes.filter(doubtfulCover)) await betterCover(id);
  } catch { /* beim nächsten Öffnen wieder */ } finally { coversRunning = false; }
}
// Früher malte die Bild-KI manchmal ein erfundenes Gericht, obwohl das Video das echte zeigt. Solche Bilder haben keine
// Begründung (imageWhy). Solange das Rezept noch neu ist, einmal nachsehen: Zeigt das Video das Gericht, kommt es ins Bild
const doubted = new Map(); // wann zuletzt nachgesehen; klappt es gerade nicht, frühestens nach einer Stunde wieder
const doubtfulCover = (r) => r?.imageAi === 'new' && !r.imageWhy && r.isNew && (AI.isTikTokUrl(r.source?.url) || !!AI.youTubeId(r.source?.url));
async function betterCover(id) {
  if (Cover.usedUp() || Date.now() - (doubted.get(id) || 0) < Cover.PAINT_WAIT) return;
  doubted.set(id, Date.now());
  const cover = await sourcePhotos(byId(id), { must: true }).then((list) => Cover.makeCover(list, byId(id), { original: true })).catch(() => ({ failed: true }));
  const r = byId(id);
  if (cover?.failed || !doubtfulCover(r)) return; // auch: inzwischen gelöscht oder selbst ein Bild gewählt
  if (cover) await storeDishImage(r, cover.blob, cover); else r.imageWhy = 'unseen';
  await DB.putRecipe(r);
  redraw(id);
}

// Speichert ein Gerichtsbild am Rezept (offline in IndexedDB).
// ai: 'clean' = Foto, das die Bild-KI bereinigt hat, 'new' = nach dem Rezept gemalt, sonst leer. why: warum gemalt
async function storeDishImage(r, blob, { credit = null, ai = '', why = '' } = {}) {
  if (!blob) return;
  try { const bm = await createImageBitmap(blob); r.imageAspect = +(bm.width / bm.height).toFixed(3); bm.close?.(); } catch { delete r.imageAspect; }
  r.imageId = `${r.id}-img`;
  await DB.putPhoto(r.imageId, blob);
  photos.set(r.imageId, blob);
  Img.forget(r.imageId);
  delete r.imageUrl;
  delete r.coverTodo;
  if (credit) r.imageCredit = credit; else delete r.imageCredit;
  if (ai) r.imageAi = ai; else delete r.imageAi;
  if (ai === 'new') r.imageWhy = why || 'picked'; else delete r.imageWhy;
}
const siteShots = async (url) => {
  const page = await AI.fetchRecipePage(url);
  if (!page) throw new Error('Rezeptseite nicht erreichbar');
  return Cover.sitePhotos(AI.pageImages(page), url);
};
// Alle Bilder aus dem Original eines Rezepts: Video, Beitrag, Rezeptseite, eingelesene Screenshots.
// must: Ist das Original gerade nicht erreichbar, kommt das als Ausnahme an (dann später noch einmal)
async function sourcePhotos(r, { must = false } = {}) {
  const url = Exchange.webUrl(r.source?.url);
  const yt = AI.youTubeId(url);
  const tiktok = AI.isTikTokUrl(url);
  const site = Exchange.webUrl(r.source?.via) || (yt || tiktok ? '' : url);
  let list = [];
  try {
    list = await Cover.gather([
      tiktok ? AI.fetchTikTokMeta(url).then(Cover.tikTokPhotos) : yt ? Cover.youTubePhotos(yt) : [],
      site ? siteShots(site) : [],
    ]);
  } catch (ex) { if (must) throw ex; }
  if (list.length) return list;
  const ids = r.source?.pageIds?.length ? r.source.pageIds : [r.imageId].filter(Boolean);
  return (await Promise.all(ids.slice(0, 6).map((id) => DB.getPhoto(id)))).filter(Boolean).map((blob) => ({ blob }));
}
const coverTag = (c, r) => t(c.credit?.symbol ? 'cover_tag_web' : c.ai === 'new' ? 'cover_tag_new' : c.ai ? 'cover_tag_clean' : c.credit || !(AI.youTubeId(r.source?.url) || AI.isTikTokUrl(r.source?.url) || r.source?.kind === 'video') ? 'cover_tag_photo' : 'cover_tag_video');
// Rezepte, für die gerade Vorschläge entstehen (der Knopf zeigt das auch nach einem Seitenwechsel)
const coverBusy = new Set();
// Rezepte, die die KI gerade fertigstellt, weil sie beim Einlesen nicht erreichbar war
const finishing = new Set();
const coverButton = (r, style, label) => (coverBusy.has(r.id)
  ? `<button class="btn ${style} block" type="button" disabled><span class="spinner sm" aria-hidden="true"></span>${esc(t('cover_busy'))}</button>`
  : `<button class="btn ${style} block" type="button" data-act="other-cover">${icon.sparkle}${esc(t(label))}</button>`);
// Auswahl: fertige, geprüfte Titelbilder zum Antippen, dazu Screenshot und Video aus der Galerie
let pickerUrls = [];
function openCoverPicker(r, covers, { failed = false } = {}) {
  pickerUrls.forEach((u) => URL.revokeObjectURL(u));
  pickerUrls = covers.map((c) => URL.createObjectURL(c.blob));
  openSheet(`<h2 class="sheet-title">${esc(t('cover_pick_title'))}</h2>
    <p class="sheet-sub">${esc(covers.length ? t('cover_pick_sub') : t(failed && !Cover.usedUp() ? 'image_ai_unavailable' : 'cover_pick_empty'))}</p>
    ${Cover.usedUp() ? `<p class="hint">${icon.info}<span>${esc(t('cover_used_up'))}</span></p>` : ''}
    ${covers.length ? `<div class="frame-grid">${pickerUrls.map((u, i) => `<button type="button" class="frame-opt" data-crop="${i}" aria-label="${esc(t('cover_pick_n', { n: i + 1 }))}: ${esc(coverTag(covers[i], r))}"><img src="${u}" alt=""><span class="frame-tag">${esc(coverTag(covers[i], r))}</span></button>`).join('')}</div>` : ''}
    <div class="btn-col">
      <button class="btn outline block" type="button" data-more="shot">${icon.camera}${esc(t('btn_screenshot_photo'))}</button>
      <button class="btn outline block" type="button" data-more="video">${icon.video}${esc(t('btn_video_image'))}</button>
    </div>`,
  (f) => f.addEventListener('click', async (e) => {
    const more = e.target.closest('[data-more]');
    if (more) { if (more.dataset.more === 'shot') pickScreenshot(r); else pickVideoForImage(r, covers); return; }
    const b = e.target.closest('[data-crop]');
    if (!b) return;
    closeSheet();
    await useCover(r, covers[Number(b.dataset.crop)]);
    pickerUrls.forEach((u) => URL.revokeObjectURL(u));
    pickerUrls = [];
  }));
}
// Übernimmt ein Titelbild. Das bisherige, vielleicht ein eigenes Foto, holt „Rückgängig“ zurück
async function useCover(r, cover) {
  const put = async (c) => {
    try {
      const x = byId(r.id) || r;
      await storeDishImage(x, c.blob, c);
      await DB.putRecipe(x);
      imageFailed.delete(r.id);
    } catch (ex) { toast(ex.message, null, 7000); return false; }
    if (route().page === 'r') render();
    return true;
  };
  const old = r.imageId && (photos.get(r.imageId) || await DB.getPhoto(r.imageId));
  const before = old && { blob: old, credit: r.imageCredit, ai: r.imageAi, why: r.imageWhy };
  if (await put(cover)) toast(t('cover_done'), before ? { label: t('btn_undo'), run: () => put(before) } : null, before ? 8000 : 3500);
}
function chooseFile(accept, use) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = accept;
  input.addEventListener('change', () => { if (input.files?.[0]) use(input.files[0]); }, { once: true });
  input.click();
}
// Gespeichertes Video wählen: Standbilder in voller Auflösung, daraus entstehen die Vorschläge
function pickVideoForImage(r, earlier = []) {
  chooseFile('video/*', async (file) => {
    closeSheet();
    toast(t('cover_video_busy'), null, 60000);
    try {
      const frames = await Img.videoFrames(file, [0.02, 0.15, 0.3, 0.45, 0.55, 0.65, 0.75, 0.85, 0.92, 0.98]);
      const covers = await Cover.coverChoices(frames.map((blob) => ({ blob })), r, { fromVideo: true });
      hideToast();
      openCoverPicker(r, [...covers, ...earlier].slice(0, 12));
    } catch { toast(t('image_ai_unavailable'), null, 7000); }
  });
}
// Screenshot als Titelbild: App-Leisten, Schrift, Hände und Personen kommen weg
function pickScreenshot(r) {
  chooseFile('image/*', (file) => { closeSheet(); screenshotCover(r, file, 1); });
}
async function screenshotCover(r, file, attempt) {
  toast(t('screenshot_busy'), null, 60000);
  try {
    const cover = await Cover.coverFromPhoto(file, r, attempt);
    if (!cover) { toast(t('screenshot_none'), null, 7000); return; }
    hideToast();
    previewScreenshot(r, cover, file, attempt);
  } catch { toast(t('image_ai_unavailable'), null, 7000); }
}
function previewScreenshot(r, cover, file, attempt) {
  const url = URL.createObjectURL(cover.blob);
  openSheet(`<h2 class="sheet-title">${esc(t('screenshot_title'))}</h2>
    <p class="sheet-sub">${esc(t(cover.ai ? 'screenshot_sub_ai' : 'screenshot_sub'))}</p>
    <img class="shot-preview" src="${url}" alt="">
    <div class="btn-col">
      <button class="btn primary block" type="button" data-shot="use">${esc(t('screenshot_use'))}</button>
      ${cover.ai ? `<button class="btn outline block" type="button" data-shot="again">${icon.sparkle}${esc(t('screenshot_again'))}</button>` : ''}
      <button class="btn outline block" type="button" data-shot="no">${esc(t('btn_cancel'))}</button>
    </div>`,
  (f) => f.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-shot]');
    if (!b) return;
    closeSheet();
    URL.revokeObjectURL(url);
    if (b.dataset.shot === 'use') await useCover(r, cover);
    if (b.dataset.shot === 'again') screenshotCover(r, file, attempt + 2);
  }));
}

function viewNew() {
  const j = job;
  if (!j) { location.replace('#/'); return null; }
  document.title = `${t('new_title')} · Cultor Culina`;
  const top = `<div class="top-bar"><button class="glass-btn" type="button" data-act="job-cancel" aria-label="${esc(j.status === 'busy' ? t('job_bg_aria') : t('btn_cancel'))}">${icon.close}</button></div>`;
  const what = j.kind === 'photo' ? `<div class="pages">${j.urls.map((u) => `<img src="${esc(u)}" alt="">`).join('')}</div>`
    : j.kind === 'video' && j.videoUrl ? `<video class="video-preview" src="${esc(j.videoUrl)}" muted playsinline controls></video>`
    : j.kind === 'link' ? `<p class="link-box">${icon.link}<span>${esc(j.link)}</span></p>` : '';
  if (j.status === 'busy') {
    const busyTitle = j.stage
      || (j.kind === 'video' ? t('new_busy_video')
      : j.kind === 'link' ? (AI.youTubeId(j.link) ? t('new_busy_yt') : t('new_busy_link'))
      : t('new_busy_photo'));
    const busySub = j.kind === 'video' ? t('new_sub_video') : j.kind === 'link' ? t('new_sub_link') : t('new_sub_fast');
    return `${top}${what}<div class="status busy"><span class="spinner" aria-hidden="true"></span>
      <h1>${esc(busyTitle)}</h1>
      <p>${esc(busySub)}</p></div>
      <div class="btn-col">
        <button class="btn outline block" type="button" data-act="job-bg">${esc(t('job_bg_btn'))}</button>
        <button class="link-btn" type="button" data-act="job-abort">${esc(t('job_abort'))}</button>
      </div>`;
  }
  const linkHelp = j.kind === 'link' ? `<form class="paste" data-form="paste">
      <p>${esc(t('paste_hint'))}</p>
      <textarea name="t" rows="6" placeholder="${esc(t('paste_ph'))}"></textarea>
      <button class="btn confirm block" type="submit">${icon.sparkle}${esc(t('paste_btn'))}</button></form>` : '';
  return `${top}${what}<div class="status"><h1>${esc(j.status === 'none' ? t('new_none') : t('new_err'))}</h1><p>${esc(j.error)}</p></div>
    ${linkHelp}
    <div class="btn-col">
      ${j.kind === 'link' ? `<button class="btn primary block" type="button" data-act="job-shot">${icon.camera}${esc(t('shot_btn'))}</button>` : ''}
      <button class="btn ${j.kind === 'link' ? 'outline' : 'primary'} block" type="button" data-act="job-retry">${esc(t('new_retry'))}</button>
      ${canKeep(j) ? `<button class="btn outline block" type="button" data-act="job-keep">${icon.book}${esc(t(j.kind === 'photo' ? 'keep_btn' : 'keep_link_btn'))}</button>` : ''}
      ${j.kind === 'photo' ? `<button class="btn outline block" type="button" data-act="add-photo">${icon.camera}${esc(t('new_photo_again'))}</button>` : ''}
    </div>`;
}

// ---------- Rezeptseite
const portions = new Map(); // id → gewählte Portionen (nur für diese Sitzung)
const doneSteps = new Map(); // id → Set
const haveIngr = new Map(); // id → Set
let nutritionMode = '100g';

const fmtMacro = (v) => `${Number(v || 0).toLocaleString(I18n.locale(), { maximumFractionDigits: 1 })} g`;

function nutritionSectionHtml(r) {
  const n = r?.nutrition;
  const has100 = (n?.per100g?.kcal || 0) > 0;
  const hasSrv = (n?.perServing?.kcal || 0) > 0;
  if (!n || (!has100 && !hasSrv)) {
    return `<section class="sec">
      <h2>${esc(t('sec_nutrition'))}</h2>
      <div class="nutr-empty">
        <p class="muted small">${esc(t('nutr_empty_desc'))}</p>
        <button class="btn confirm sm" type="button" data-act="calc-nutrition">${icon.sparkle}${esc(t('nutr_calc_btn'))}</button>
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
  const stated = n.stated === mode; // so angegeben, nicht geschätzt: Was dort fehlt, bleibt offen
  const macro = (v) => (stated && !v ? '–' : fmtMacro(v));
  const unitTxt = mode === 'serving'
    ? (cur.grams ? t('nutr_serving_grams', { g: cur.grams }) : t('nutr_serving'))
    : t('nutr_100g');
  return `<section class="sec">
    <div class="sec-head">
      <h2>${esc(t('sec_nutrition'))}</h2>
      <div class="seg sm" role="group" aria-label="${esc(t('sec_nutrition'))}">
        <button type="button" data-act="nutr-mode" data-m="100g" aria-pressed="${mode === '100g'}" ${!has100 ? 'disabled' : ''}>${esc(t('nutr_100g'))}</button>
        <button type="button" data-act="nutr-mode" data-m="serving" aria-pressed="${mode === 'serving'}" ${!hasSrv ? 'disabled' : ''}>${esc(t('nutr_serving'))}</button>
      </div>
    </div>
    <div class="nutr-card">
      <div class="nutr-top">
        <strong class="nutr-kcal">${stated ? '' : '~'}${cur.kcal.toLocaleString(I18n.locale())} kcal</strong>
        <span class="nutr-unit">${esc(unitTxt)}</span>
      </div>
      ${tot > 0 ? `<div class="nutr-bar" aria-hidden="true">
        <span class="nb-p" style="width:${pPct}%"></span>
        <span class="nb-c" style="width:${cPct}%"></span>
        <span class="nb-f" style="width:${fPct}%"></span>
      </div>` : ''}
      <div class="nutr-grid">
        <div class="nutr-item"><span class="nutr-lbl"><span class="nutr-dot nb-p"></span>${esc(t('nutr_protein'))}</span><b>${esc(macro(cur.protein))}</b></div>
        <div class="nutr-item"><span class="nutr-lbl"><span class="nutr-dot nb-c"></span>${esc(t('nutr_carbs'))}</span><b>${esc(macro(cur.carbs))}</b></div>
        <div class="nutr-item"><span class="nutr-lbl"><span class="nutr-dot nb-f"></span>${esc(t('nutr_fat'))}</span><b>${esc(macro(cur.fat))}</b></div>
        <div class="nutr-item"><span class="nutr-lbl"><span class="nutr-dot nb-fb"></span>${esc(t('nutr_fiber'))}</span><b>${esc(macro(cur.fiber))}</b></div>
      </div>
      ${cur.micros ? `<div class="nutr-micros">${Tracker.MICRO_DEFS.filter((d) => (cur.micros[d.id] || 0) > 0).map((d) => `${esc(t(`micro_${d.id}`))} ${Number(cur.micros[d.id]).toLocaleString(I18n.locale(), { maximumFractionDigits: d.dec })} ${d.unit}`).join(' · ')}</div>` : ''}
      <div class="nutr-foot">
        <span class="muted small">${esc([stated ? '' : t('nutr_disclaimer'), n.stated && !stated ? '' : n.note].filter(Boolean).join(' · '))}</span>
        <div class="fit-foot-btns">
          <button class="btn primary sm" type="button" data-act="fit-log-open" data-id="${esc(r.id)}" style="min-height:36px;padding:0 13px;font-size:13px">${icon.flame}${esc(t('fit_btn_log_recipe'))}</button>
          <button class="link-btn sm" type="button" data-act="calc-nutrition">${icon.sparkle}${esc(t('nutr_recalc'))}</button>
        </div>
      </div>
    </div>
  </section>`;
}

function viewRecipe(id) {
  const r = byId(id);
  if (!r) return `<div class="top-bar"><a class="glass-btn" href="#/" aria-label="${esc(t('book_prev'))}">${icon.back}</a></div><div class="empty"><h2>${esc(t('recipe_not_found'))}</h2></div>`;
  document.title = `${r.title} · Cultor Culina`;
  const img = imageUrl(r);
  const base = r.servings || 0;
  const want = portions.get(id) || base;
  const column = columnOf(r, want);
  const done = doneSteps.get(id) || new Set();
  const have = haveIngr.get(id) || new Set();
  const steps = r.steps || [];
  const detailsOpen = app.querySelector('.recipe-details[open]')?.dataset.recipeId === id;
  const groups = [];
  for (const [n, i] of (r.ingredients || []).entries()) {
    let g = groups.find((x) => x.name === i.group);
    if (!g) { g = { name: i.group, items: [] }; groups.push(g); }
    g.items.push([n, i]);
  }
  const chips = [
    r.totalMinutes ? `${icon.clock}${fmtMin(r.totalMinutes)}` : '',
    r.difficulty ? `${icon.chef}${esc(I18n.diffLabel(r.difficulty))}` : '',
    r.yield ? `${icon.pot}${esc(r.yield)}` : '',
  ].filter(Boolean);
  const src = r.source || {};
  const srcName = src.kind === 'photo' ? t('src_photo') : src.kind === 'video' ? t('src_video') : src.kind === 'link' ? t('src_link') : src.kind === 'share' ? t('src_share') : t('src_text');
  const rLang = AI.recipeLang(r);
  const appLang = I18n.getLang();
  const isAutoTranslating = langSync && langSync.targetLang === appLang;
  const translateBanner = rLang !== appLang ? `<div class="translate-bar">
      <span>${isAutoTranslating ? '<span class="spinner sm" aria-hidden="true"></span>' : icon.globe}${esc(isAutoTranslating ? t('translate_busy') : t('translate_banner', { from: t(`lang_${appLang === 'pl' ? 'from' : 'name'}_${rLang}`) }))}</span>
      ${isAutoTranslating ? '' : `<button class="btn outline sm" type="button" data-act="translate-recipe">${icon.sparkle}${esc(t('translate_btn', { to: t(`lang_name_${appLang}`) }))}</button>`}
    </div>` : '';
  return `
    <div class="hero ${img ? '' : 'no-img'}"${img && r.imageAspect ? ` style="aspect-ratio:${heroAspect(r.imageAspect)}"` : ''}>
      ${img ? `<img src="${esc(img)}" alt="" data-hero-img>` : `<span class="hero-ph">${icon.pot}</span>`}
      ${img && r.imageAi === 'new' ? `<span class="frame-tag hero-tag">${esc(t('cover_tag_new'))}</span>` : ''}
      <div class="hero-bar"><a class="glass-btn" href="#/" aria-label="${esc(t('book_prev'))}">${icon.back}</a>
        <span class="hero-tools">${img && r.imageId ? `<button class="glass-btn" type="button" data-act="rotate-image" aria-label="${esc(t('btn_rotate'))}" title="${esc(t('btn_rotate'))}">${icon.rotate}</button>` : ''}
        <a class="glass-btn" href="#/bearbeiten/${esc(r.id)}" aria-label="${esc(t('edit_title'))}">${icon.edit}</a></span></div>
    </div>
    <article class="recipe">
      ${isPartialRecipe(r) ? `<a class="partial-note" href="#/bearbeiten/${esc(r.id)}">${icon.edit}<span>${esc(t('recipe_incomplete'))}</span>${icon.chevronDown}</a>`
        : r.isNew ? `<p class="new-note">${icon.sparkle}<span>${esc(t('recipe_new_note', { src: srcName }))}</span><button class="link-btn" type="button" data-act="seen">${esc(t('btn_ok'))}</button></p>` : ''}
      <h1 class="r-title">${esc(r.title)}</h1>
      ${r.description ? `<p class="r-desc">${esc(r.description)}</p>` : ''}
      ${chips.length || (r.tags || []).length ? `<div class="chips">${chips.map((c) => `<span class="chip">${c}</span>`).join('')}${(r.tags || []).map((tg) => `<span class="chip soft">${esc(tg)}</span>`).join('')}</div>` : ''}
      ${translateBanner}
      ${steps.length ? `<a class="btn primary block cook-start" href="#/kochen/${esc(r.id)}">${icon.chef}${esc(t('cook_btn'))}</a>` : ''}
      ${!img && !isKept(r) && !imagePending.has(r.id) && (['link', 'video'].includes(src.kind) || r.coverTodo) ? `<p class="hint">${icon.image}<span>${esc(t(r.coverTodo?.used ? 'cover_later_used' : r.coverTodo ? 'cover_later' : imageFailed.has(r.id) ? 'image_ai_unavailable' : 'new_image_none'))}</span></p>
      <div class="btn-col">${coverButton(r, 'confirm', 'btn_make_cover')}</div>` : ''}
      ${imagePending.has(r.id) ? `<p class="hint">${icon.image}<span>${esc(t('new_image_pending'))}</span></p>` : ''}
      ${r.problem ? `<p class="hint">${icon.info}<span>${esc(r.problem)}</span></p>` : ''}
      ${r.noAi ? `<div class="btn-col"><button class="btn confirm block" type="button" data-act="finish-ai" ${finishing.has(r.id) ? 'disabled' : ''}>${icon.sparkle}${esc(t(finishing.has(r.id) ? 'finish_busy' : isKept(r) ? (src.pageIds?.length ? 'btn_finish_photos' : 'btn_finish_link') : 'btn_finish_ai'))}</button></div>` : ''}

      ${groups.length || steps.length ? `
      <details class="sec recipe-details" data-recipe-id="${esc(id)}"${detailsOpen ? ' open' : ''}>
        <summary><span>${esc(t('sec_recipe_details'))}</span>${icon.chevronDown}</summary>
        <section class="sec">
          <div class="sec-head"><h2>${esc(t(groups.length ? 'sec_ingredients' : 'sec_steps'))}</h2>
            ${base && !r.servingOptions ? `<span class="stepper" role="group" aria-label="${esc(t(r.pieces ? 'edit_pieces' : 'edit_servings'))}">
              <button class="icon-btn" type="button" data-act="por" data-d="-1" ${want <= 1 ? 'disabled' : ''} aria-label="-1">${icon.minus}</button>
              <output>${esc(servingText(r, want))}</output>
              <button class="icon-btn" type="button" data-act="por" data-d="1" aria-label="+1">${icon.plus}</button></span>` : ''}
          </div>
          ${r.servingsGuess && base ? `<p class="muted small">${esc(t('servings_guess'))}</p>` : ''}
          ${r.servingOptions ? `<div class="chip-wrap persons" role="group" aria-label="${esc(t('edit_servings'))}">${r.servingOptions.map((n) => `<button class="fchip" type="button" data-act="por-set" data-v="${n}" aria-pressed="${n === want}">${esc(t('persons_n', { n }))}</button>`).join('')}</div>` : ''}
          ${groups.map((g) => `${g.name ? `<h3 class="grp">${esc(g.name)}</h3>` : ''}<ul class="ingr">${g.items.map(([n, i]) => {
            return `<li><button type="button" class="ing ${have.has(n) ? 'have' : ''}" data-act="have" data-n="${n}" aria-pressed="${have.has(n)}">
              <span class="tick" aria-hidden="true">${icon.check}</span>
              <span class="amt">${esc(amountText(r, i, want))}</span>
              <span class="nm">${esc(i.name)}${i.note ? `<small>${esc(i.note)}</small>` : ''}</span></button></li>`;
          }).join('')}</ul>`).join('')}
          ${groups.length ? `
            <button class="btn primary block" type="button" data-act="to-list">${icon.cart}${esc(t('btn_to_list'))}</button>
            <p class="muted small center">${esc(t('have_hint'))}</p>` : ''}
          ${steps.length && !groups.length ? recipeStepsHtml(steps, done, column) : ''}
        </section>
        ${steps.length && groups.length ? `
        <section class="sec">
          <h2>${esc(t('sec_steps'))}</h2>
          ${recipeStepsHtml(steps, done, column)}
        </section>` : ''}
        ${r.tips?.length ? `
        <section class="sec">
          <h2>${esc(t('sec_tips'))}</h2>
          <ul class="tips">${r.tips.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        </section>` : ''}
      </details>` : ''}

      ${isKept(r) ? '' : nutritionSectionHtml(r)}

      <section class="sec">
        <h2>${esc(t('sec_source'))}</h2>
        ${Exchange.webUrl(src.url) ? `<a class="src-link" href="${esc(src.url)}" target="_blank" rel="noopener">${icon.external}<span>${esc(src.url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60))}</span></a>` : ''}
        ${(src.pageIds || []).length ? `<button class="btn outline block" type="button" data-act="pages">${icon.book}${esc(src.pageIds.length > 1 ? t('btn_orig_many') : t('btn_orig_one'))}</button>` : ''}
        ${Exchange.webUrl(r.imageCredit?.url) ? `<p class="muted small img-credit">${esc(t(r.imageCredit.symbol ? 'img_symbol' : 'img_credit'))} <a href="${esc(r.imageCredit.url)}" target="_blank" rel="noopener">${esc(r.imageCredit.source || 'Wikimedia Commons')}${r.imageCredit.article ? ` (${esc(r.imageCredit.article)})` : ''}</a>${[r.imageCredit.author, r.imageCredit.license].filter(Boolean).map((x) => ` · ${esc(x)}`).join('')}</p>` : ''}
        ${img && r.imageAi ? `<p class="muted small img-credit">${esc(t(r.imageAi !== 'new' ? 'img_ai_clean' : ['none', 'unseen', 'trouble', 'plain'].includes(r.imageWhy) ? `img_ai_new_${r.imageWhy}` : 'img_ai_new'))}</p>` : ''}
        <p class="muted small">${esc(t('added_on', { date: fmtDate(r.createdAt) }))}</p>
      </section>

      <div class="btn-col">
        ${isKept(r) ? '' : `<button class="btn outline block" type="button" data-act="own-photo">${icon.image}${esc(img ? t('btn_own_photo_replace') : t('btn_own_photo_add'))}</button>
        ${coverButton(r, 'outline', img ? 'btn_other_cover' : 'btn_make_cover')}
        ${['link', 'video'].includes(src.kind) ? `<button class="btn outline block" type="button" data-act="shot-image">${icon.camera}${esc(t('btn_screenshot_photo'))}</button>` : ''}
        <button class="btn outline block" type="button" data-act="share-recipe">${icon.share}${esc(t('btn_share_recipe'))}</button>`}
        <button class="link-btn danger" type="button" data-act="delete">${icon.trash}${esc(t('btn_delete_recipe'))}</button>
      </div>
    </article>`;
}

function recipeStepsHtml(steps, done, column) {
  return `<ol class="steps">${steps.map((s, n) => `<li><button type="button" class="step ${done.has(n) ? 'done' : ''}" data-act="step" data-n="${n}" aria-pressed="${done.has(n)}">
    <span class="num">${n + 1}</span><span class="tx">${esc(stepText(s, column))}${s.minutes ? `<small>${icon.clock}${fmtMin(s.minutes)}</small>` : ''}</span></button></li>`).join('')}</ol>`;
}

function recipeText(r) {
  const lines = [r.title, ''];
  if (isPartialRecipe(r)) lines.push(t('recipe_incomplete'), '');
  const amount = [servingText(r), r.yield].filter(Boolean).join(' · ');
  if (amount) lines.push(amount, '');
  lines.push(`${t('sec_ingredients')}:`);
  let group = '';
  for (const i of r.ingredients || []) {
    if ((i.group || '') !== group) { group = i.group || ''; if (group) lines.push('', `${group}:`); }
    lines.push(`- ${[amountText(r, i), i.name].filter(Boolean).join(' ')}${i.note ? ` (${i.note})` : ''}`);
  }
  lines.push('', `${t('sec_steps')}:`);
  (r.steps || []).forEach((s, n) => lines.push(`${n + 1}. ${stepText(s)}`));
  if (r.tips?.length) lines.push('', `${t('sec_tips')}:`, ...r.tips.map((x) => `- ${x}`));
  if (r.nutrition?.per100g?.kcal > 0) {
    const p = r.nutrition.per100g;
    lines.push('', `${t('sec_nutrition')} (${t('nutr_100g')}): ~${p.kcal} kcal · ${t('nutr_protein')} ${fmtMacro(p.protein)} · ${t('nutr_carbs')} ${fmtMacro(p.carbs)} · ${t('nutr_fat')} ${fmtMacro(p.fat)}`);
  }
  if (r.source?.url) lines.push('', `${t('sec_source')}: ${r.source.url}`);
  return lines.join('\n');
}

// ---------- Bearbeiten (einfach: Text pro Zeile)
function viewEdit(id) {
  const r = byId(id);
  if (!r) { location.replace('#/'); return null; }
  document.title = `${t('edit_title')} · Cultor Culina`;
  return `<div class="top-bar"><a class="glass-btn" href="#/r/${esc(r.id)}" aria-label="${esc(t('book_prev'))}">${icon.back}</a></div>
    <h1 class="display small">${esc(t('edit_title'))}</h1>
    <form class="edit" data-form="edit" data-id="${esc(r.id)}">
      <label class="field"><span>${esc(t('edit_name'))}</span><input name="title" value="${esc(r.title)}" required></label>
      <label class="field"><span>${esc(t('edit_desc'))}</span><textarea name="description" rows="2">${esc(r.description)}</textarea></label>
      <div class="row2">
        <label class="field"><span>${esc(t(r.pieces ? 'edit_pieces' : 'edit_servings'))}</span><input name="servings" inputmode="numeric" value="${esc(r.servings || '')}"></label>
        <label class="field"><span>${esc(t('edit_minutes'))}</span><input name="totalMinutes" inputmode="numeric" value="${esc(r.totalMinutes || '')}"></label>
      </div>
      <label class="field"><span>${esc(t('edit_yield'))}</span><input name="yield" value="${esc(r.yield || '')}" placeholder="${esc(t('edit_yield_ph'))}" autocomplete="off"></label>
      <fieldset class="field cat-pick"><span>${esc(t('edit_categories'))}</span>
        <div class="chips">${Catalog.CATEGORIES.map((c) => `<label class="chip-check"><input type="checkbox" name="cat" value="${esc(c.id)}" ${Catalog.classifyRecipe(r).includes(c.id) ? 'checked' : ''}><span>${esc(I18n.catLabel(c.id))}</span></label>`).join('')}</div>
      </fieldset>
      <label class="field"><span>${esc(t('edit_cuisine'))}</span><select name="cuisine">
        <option value="" ${!r.cuisine ? 'selected' : ''}>${esc(t('edit_cuisine_auto'))}${!r.cuisine && Catalog.primaryCuisine({ ...r, cuisine: '' }) ? ` (${esc(Catalog.cuisineById(Catalog.primaryCuisine({ ...r, cuisine: '' }))?.label || '')})` : ''}</option>
        ${Catalog.CUISINES.map((c) => `<option value="${esc(c.id)}" ${r.cuisine === c.id ? 'selected' : ''}>${esc(I18n.cuiLabel(c.id))}</option>`).join('')}
        <option value="none" ${r.cuisine === 'none' ? 'selected' : ''}>${esc(t('edit_cuisine_none'))}</option>
      </select></label>
      <label class="field"><span>${esc(t('edit_ingr'))}</span><textarea name="ingredients" rows="10">${esc(ingredientLines(r))}</textarea></label>
      <label class="field"><span>${esc(t('edit_steps'))}</span><textarea name="steps" rows="10">${esc((r.steps || []).map((s) => s.text).join('\n'))}</textarea></label>
      <label class="field"><span>${esc(t('edit_tips'))}</span><textarea name="tips" rows="3">${esc((r.tips || []).join('\n'))}</textarea></label>
      <button class="btn primary block" type="submit">${esc(t('btn_save'))}</button>
    </form>`;
}
const editLine = (r, i) => [amountText(r, i), i.name + (i.note ? `, ${i.note}` : '')].filter(Boolean).join(' ');
// Zutaten als Text: eine pro Zeile, darüber die Gruppe („Für den Teig:“)
function ingredientLines(r) {
  const out = [];
  let group = '';
  for (const i of r.ingredients || []) {
    if ((i.group || '') !== group) { group = i.group || ''; if (group) out.push(...(out.length ? [''] : []), `${group}:`); }
    out.push(editLine(r, i));
  }
  return out.join('\n');
}
// Zurück in Zutaten. before (Zeile → Zutaten): unveränderte Zeilen behalten ihre Angaben, etwa Mengen je Personenzahl.
// „500 g | Mehl“ (alte Schreibweise) geht weiterhin.
function readIngredientLines(text, before = null) {
  let group = '';
  const out = [];
  for (const line of String(text || '').split('\n').map((l) => l.trim()).filter(Boolean)) {
    const same = before?.get(line);
    if (same?.length) {
      const n = Math.max(0, same.findIndex((i) => (i.group || '') === group));
      out.push({ ...same.splice(n, 1)[0], group });
      continue;
    }
    if (/^[^\d½¼¾]{2,60}:$/.test(line)) { group = line.slice(0, -1).trim(); continue; }
    const { amount, amountMax, about, unit, name, note } = parseIngredient(line.replace(/\s*\|\s*/g, ' '));
    out.push({ amount, unit, name: name || line, note, group, ...(amountMax ? { amountMax } : {}), ...(about && amount ? { about } : {}) });
  }
  return out;
}

// ---------- Rezept selbst schreiben
let manual = null; // Entwurf: { title, description, servings, totalMinutes, ingredients, steps, photos: [{ blob, url }] }
const MANUAL_MAX_PHOTOS = 6;
function startManual() {
  for (const p of manual?.photos || []) URL.revokeObjectURL(p.url);
  manual = { title: '', description: '', servings: '', totalMinutes: '', ingredients: '', steps: '', photos: [] };
  location.hash = '#/selbst';
}
function viewManual() {
  if (!manual) { startManual(); return null; }
  document.title = `${t('manual_title')} · Cultor Culina`;
  const m = manual;
  return `<div class="top-bar"><a class="glass-btn" href="#/" aria-label="${esc(t('book_prev'))}">${icon.back}</a></div>
    <h1 class="display small">${esc(t('manual_title'))}</h1>
    <form class="edit" data-form="manual">
      <label class="field"><span>${esc(t('edit_name'))}</span><input name="title" value="${esc(m.title)}" placeholder="${esc(t('manual_name_ph'))}" required autocomplete="off"></label>
      <div class="field"><span>${esc(t('manual_photos', { max: MANUAL_MAX_PHOTOS }))}</span>
        <div class="m-photos">
          ${m.photos.map((p, k) => `<div class="m-photo"><img src="${esc(p.url)}" alt="${k + 1}">${k === 0 ? `<em>${esc(t('manual_cover'))}</em>` : ''}<button type="button" data-act="manual-rm" data-k="${k}" aria-label="${esc(t('manual_remove'))}">${icon.close}</button></div>`).join('')}
          ${m.photos.length < MANUAL_MAX_PHOTOS ? `<button type="button" class="m-add" data-act="manual-photo" aria-label="${esc(t('manual_add_photo'))}">${icon.camera}<small>${esc(t('manual_add_photo'))}</small></button>` : ''}
        </div>
        <small class="muted">${esc(t('manual_photos_hint'))}</small></div>
      <label class="field"><span>${esc(t('edit_desc'))}</span><textarea name="description" rows="2">${esc(m.description)}</textarea></label>
      <div class="row2">
        <label class="field"><span>${esc(t('edit_servings'))}</span><input name="servings" inputmode="numeric" value="${esc(m.servings)}"></label>
        <label class="field"><span>${esc(t('edit_minutes'))}</span><input name="totalMinutes" inputmode="numeric" value="${esc(m.totalMinutes)}"></label>
      </div>
      <label class="field"><span>${esc(t('edit_ingr'))}</span><textarea name="ingredients" rows="8" placeholder="${esc(t('manual_ingr_ph'))}">${esc(m.ingredients)}</textarea></label>
      <label class="field"><span>${esc(t('edit_steps'))}</span><textarea name="steps" rows="8" placeholder="${esc(t('manual_steps_ph'))}">${esc(m.steps)}</textarea><small class="muted">${esc(t('manual_steps_hint'))}</small></label>
      <button class="btn primary block" type="submit">${esc(t('manual_save'))}</button>
    </form>`;
}
function readManualForm(f) {
  if (!manual || !f?.elements) return;
  for (const k of ['title', 'description', 'servings', 'totalMinutes', 'ingredients', 'steps']) if (f.elements[k]) manual[k] = f.elements[k].value;
}
async function saveManual(f) {
  readManualForm(f);
  const m = manual;
  const title = m.title.trim();
  const ingredients = readIngredientLines(m.ingredients);
  const steps = m.steps.split('\n').map((l) => l.trim()).filter(Boolean).map((text) => ({ text, minutes: Kochen.parseMinutes(text) }));
  if (!title) { toast(t('manual_need_title')); return; }
  if (!ingredients.length && !steps.length) { toast(t('manual_need_more')); return; }
  const num = (v) => Math.max(0, parseInt(v, 10) || 0);
  const r = {
    id: uuid(), createdAt: new Date().toISOString(), title, description: m.description.trim(),
    servings: num(m.servings), totalMinutes: num(m.totalMinutes), tags: [], ingredients, steps,
    source: { kind: 'text', url: '', pageIds: [] }, textLang: I18n.getLang(), isNew: false,
  };
  // erstes Foto = Titelbild, alle Fotos bleiben als Originalfotos am Rezept
  for (const [k, p] of m.photos.entries()) {
    if (k === 0) await storeDishImage(r, await Img.shrink(p.blob, DISH_MAX, null, DISH_Q));
    const pid = `${r.id}-p${k}`;
    await DB.putPhoto(pid, await Img.shrink(p.blob, 1400, null, 0.8));
    r.source.pageIds.push(pid);
  }
  await DB.putRecipe(r);
  await loadAll();
  for (const p of m.photos) URL.revokeObjectURL(p.url);
  manual = null;
  location.hash = `#/r/${r.id}`;
  toast(t('manual_saved'));
}

// ---------- Kochmodus: ein Schritt pro Bildschirm, Bildschirm bleibt an, Timer pro Schritt
const cook = { id: '', i: 0 };
const cookTimers = new Map(); // "rezept:schritt" → { total, end (ms, 0 = steht), left (Sek.), done }
let cookTick = null;
let wakeLock = null;
let audioCtx = null;
function viewCook(id) {
  const r = byId(id);
  if (!r) { location.replace('#/'); return null; }
  document.title = `${r.title} · Cultor Culina`;
  const back = `<a class="glass-btn" href="#/r/${esc(r.id)}" aria-label="${esc(t('cook_close'))}">${icon.close}</a>`;
  const steps = r.steps || [];
  if (!steps.length) return `<div class="top-bar">${back}</div><div class="empty"><p>${esc(t('cook_no_steps'))}</p></div>`;
  if (cook.id !== id) { cook.id = id; cook.i = 0; cookTimers.clear(); }
  const i = Math.max(0, Math.min(cook.i, steps.length - 1));
  const want = portions.get(id) || r.servings || 0;
  const column = columnOf(r, want);
  const text = stepText(steps[i], column);
  const mins = Kochen.stepMinutes(steps[i], text);
  const used = Kochen.ingredientsInStep(text, r.ingredients);
  const tm = mins ? (cookTimers.get(`${id}:${i}`) || { total: mins * 60, end: 0, left: mins * 60, done: false }) : null;
  const left = tm ? Kochen.timerLeft(tm) : 0;
  const last = i === steps.length - 1;
  return `<div class="cook-screen" data-cook-swipe>
    <div class="cook-top">${back}<span class="cook-count">${esc(t('cook_step_of', { n: i + 1, total: steps.length }))}</span><span class="cook-awake" title="${esc(t('cook_awake'))}">${icon.sun}</span></div>
    <div class="cook-dots" aria-hidden="true">${steps.map((_, k) => `<i class="${k <= i ? 'on' : ''}"></i>`).join('')}</div>
    <div class="cook-body">
      <p class="cook-text">${esc(text)}</p>
      ${used.length ? `<ul class="cook-ingr">${used.map((n) => { const ing = r.ingredients[n]; return `<li>${cookAmount(r, ing, want)}${esc(ing.name)}</li>`; }).join('')}</ul>` : ''}
    </div>
    ${tm ? `<div class="cook-timer${tm.done ? ' is-done' : ''}" data-cook-timer>
      <span class="cook-clock" data-cook-time>${esc(tm.done ? t('cook_timer_done') : Kochen.clock(left))}</span>
      <span class="cook-timer-btns">
        <button type="button" class="btn primary" data-act="cook-timer">${esc(tm.done ? t('cook_again') : tm.end ? t('cook_pause') : t('cook_start'))}</button>
        ${!tm.done && (tm.end || left < tm.total) ? `<button type="button" class="btn outline" data-act="cook-timer-reset">${esc(t('cook_reset'))}</button>` : ''}
      </span></div>` : ''}
    <p class="cook-other" data-cook-other hidden></p>
    <div class="cook-nav">
      <button type="button" class="btn outline" data-act="cook-prev" ${i === 0 ? 'disabled' : ''}>${esc(t('cook_back'))}</button>
      <button type="button" class="btn primary" data-act="cook-next">${esc(last ? t('cook_done') : t('cook_next'))}</button>
    </div>
  </div>`;
}
// Menge für den Kochmodus: ohne Zahl keine Einheit wie „g“ oder „ml“ allein, nur Mengenwörter („Prise“, „Bund“) bleiben
function cookAmount(r, ing, want) {
  const txt = amountText(r, ing, want);
  return txt && !/^(g|kg|ml|l|cl|dl|mg|el|tl|stück|stk|st\.?)$/i.test(txt) ? `<b>${esc(txt)}</b> ` : '';
}
function cookGo(d) {
  const r = byId(cook.id);
  if (!r || route().page !== 'kochen') return;
  const n = (r.steps || []).length;
  const i = cook.i + d;
  if (i < 0) return;
  if (i >= n) { location.hash = `#/r/${r.id}`; return; }
  cook.i = i;
  render();
  window.scrollTo(0, 0);
}
function cookBeep() {
  try { navigator.vibrate?.([500, 200, 500, 200, 500]); } catch { /* geht nicht überall */ }
  try {
    if (!audioCtx || audioCtx.state === 'closed') return;
    for (let k = 0; k < 4; k += 1) {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.value = 880;
      g.gain.value = 0.25;
      o.connect(g); g.connect(audioCtx.destination);
      const at = audioCtx.currentTime + k * 0.5;
      o.start(at); o.stop(at + 0.28);
    }
  } catch { /* kein Ton möglich */ }
}
function cookTimerStep(k) { return Number(k.split(':').pop()); }
function runCookTick() {
  const now = Date.now();
  let finished = false;
  for (const [k, tm] of cookTimers) {
    if (tm.end && Kochen.timerLeft(tm, now) <= 0) { tm.end = 0; tm.left = 0; tm.done = true; finished = true; }
  }
  if (finished) {
    cookBeep();
    toast(t('cook_timer_toast'), null, 6000);
    render();
    return;
  }
  const cur = cookTimers.get(`${cook.id}:${cook.i}`);
  const el = document.querySelector('[data-cook-time]');
  if (el && cur && !cur.done) el.textContent = Kochen.clock(Kochen.timerLeft(cur, now));
  const other = [...cookTimers].filter(([k, tm]) => tm.end && cookTimerStep(k) !== cook.i)[0];
  const o = document.querySelector('[data-cook-other]');
  if (o) {
    o.hidden = !other;
    if (other) o.textContent = t('cook_other_timer', { n: cookTimerStep(other[0]) + 1, time: Kochen.clock(Kochen.timerLeft(other[1], now)) });
  }
}
async function holdScreen(on) {
  try {
    if (on && !wakeLock && navigator.wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) {
      const w = wakeLock; wakeLock = null; await w.release();
    }
  } catch { /* nicht erlaubt: dann geht der Bildschirm eben aus */ }
}
function cookAfterRender(page) {
  holdScreen(page === 'kochen');
  clearInterval(cookTick); cookTick = null;
  if (page === 'kochen') { cookTick = setInterval(runCookTick, 250); runCookTick(); }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && route().page === 'kochen') holdScreen(true); });
let swipeStart = null;
document.addEventListener('touchstart', (e) => { swipeStart = e.target.closest?.('[data-cook-swipe]') ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true });
document.addEventListener('touchend', (e) => {
  if (!swipeStart) return;
  const dx = e.changedTouches[0].clientX - swipeStart[0];
  const dy = e.changedTouches[0].clientY - swipeStart[1];
  swipeStart = null;
  if (Math.abs(dx) > 70 && Math.abs(dy) < 50) cookGo(dx < 0 ? 1 : -1);
}, { passive: true });

// ---------- Einkaufsliste
function viewShopping() {
  document.title = `${t('shop_title')} · Cultor Culina`;
  const list = shopping();
  const open = list.filter((x) => !x.done);
  const done = list.filter((x) => x.done);
  const row = (x) => `<li><button type="button" class="ing ${x.done ? 'have' : ''}" data-act="shop-toggle" data-id="${esc(x.id)}" aria-pressed="${!!x.done}">
      <span class="tick" aria-hidden="true">${icon.check}</span>
      <span class="amt">${esc([fmtAmount(x.amount), unitText(x.unit, x.amount)].filter(Boolean).join(' '))}</span>
      <span class="nm">${esc(x.name)}${x.from?.length ? `<small>${esc(x.from.join(', '))}</small>` : ''}</span></button></li>`;
  const pct = list.length ? Math.round((done.length / list.length) * 100) : 0;
  const sub = list.length
    ? t('shop_status', { open: open.length, done: done.length ? t('shop_status_done', { n: done.length }) : '' })
    : t('shop_empty_sub');
  return `<header class="page-hero shop-hero">
      <div><h1 class="display">${esc(t('shop_title'))}</h1><p class="hero-sub">${esc(sub)}</p></div>
      ${list.length ? `<span class="shop-pct">${pct} %</span>` : ''}
    </header>
    ${list.length ? `<div class="shop-progress" aria-hidden="true"><span style="width:${pct}%"></span></div>` : ''}
    <form class="add-item" data-form="shop-add"><input name="t" placeholder="${esc(t('shop_add_ph'))}" autocomplete="off"><button class="icon-btn" type="submit" aria-label="+">${icon.plus}</button></form>
    ${open.length ? `<ul class="ingr shop shop-card">${open.map(row).join('')}</ul>` : list.length ? `<p class="muted center">${esc(t('shop_all_done'))}</p>` : `<div class="empty"><span class="empty-illus"><img src="img/empty-shop.jpg" alt="" loading="lazy"></span><p>${esc(t('shop_empty_hint'))}</p></div>`}
    ${done.length ? `<h2 class="sub-title">${esc(t('shop_done_title'))}</h2><ul class="ingr shop shop-card">${done.map(row).join('')}</ul>` : ''}
    ${list.length ? `<div class="btn-col">
      <button class="btn primary block" type="button" data-act="shop-share">${icon.share}${esc(t('shop_share'))}</button>
      <p class="muted small center">${esc(t('shop_share_hint'))}</p>
      ${done.length ? `<button class="btn outline block" type="button" data-act="shop-clear-done">${esc(t('shop_clear_done'))}</button>` : ''}
      <button class="link-btn danger" type="button" data-act="shop-clear">${icon.trash}${esc(t('shop_clear'))}</button></div>` : ''}`;
}
function addToShopping(r, want, skip) {
  const list = shopping();
  let added = 0;
  for (const [n, i] of (r.ingredients || []).entries()) {
    if (skip.has(n)) continue;
    const amount = i.amountMax > i.amount && !i.amounts ? scaleAmount({ ...i, amount: i.amountMax }, r.servings && want ? want / r.servings : 1) : amountFor(r, i, want);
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
  return shopping().filter((x) => !x.done).map((x) => `- ${[fmtAmount(x.amount), unitText(x.unit, x.amount), x.name].filter(Boolean).join(' ')}`).join('\n');
}

// ---------- Erscheinungsbild (Hell / Dunkel / System)
const APPEARANCE_KEY = 'culina.appearance';
function getAppearance() {
  try { const v = localStorage.getItem(APPEARANCE_KEY); return v === 'light' || v === 'dark' ? v : 'auto'; } catch { return 'auto'; }
}
function applyAppearance(mode) {
  const m = mode === 'light' || mode === 'dark' ? mode : 'auto';
  const root = document.documentElement;
  if (m === 'auto') delete root.dataset.appearance; else root.dataset.appearance = m;
  const [light, dark] = document.querySelectorAll('meta[name="theme-color"]');
  if (light && dark) {
    if (m === 'auto') {
      light.setAttribute('media', '(prefers-color-scheme: light)'); light.content = '#FBF7F0';
      dark.setAttribute('media', '(prefers-color-scheme: dark)'); dark.content = '#130F0C';
    } else {
      const c = m === 'dark' ? '#130F0C' : '#FBF7F0';
      light.removeAttribute('media'); dark.removeAttribute('media');
      light.content = c; dark.content = c;
    }
  }
}
function setAppearance(mode) {
  const m = mode === 'light' || mode === 'dark' ? mode : 'auto';
  try { if (m === 'auto') localStorage.removeItem(APPEARANCE_KEY); else localStorage.setItem(APPEARANCE_KEY, m); } catch { /* voll */ }
  applyAppearance(m);
}

// ---------- Einstellungen (Atelier Bistro kompakt + aufklappbare Flaggen-Sprachliste)
let setLangOpen = false;
let setAiOpen = false;

function viewSettings() {
  document.title = `${t('set_title')} · Cultor Culina`;
  const other = AI.otherKey();
  const curLang = I18n.getLang();
  const curInfo = I18n.langInfo(curLang);
  const curAppearance = getAppearance();
  const hasKey = AI.hasKey();
  const aiExpanded = setAiOpen || !hasKey;
  const bookCount = Books.getBooks().length;
  return `<header class="page-hero"><h1 class="display">${esc(t('set_title'))}</h1></header>
    <div class="set-stack">
      ${accountGroupHtml()}
      <section class="set-group">
        <h2 class="set-grp-lbl">${esc(t('set_grp_lang'))}</h2>
        <div class="set-card">
          <button class="set-row" type="button" data-act="toggle-set-lang" aria-expanded="${setLangOpen}">
            <span class="set-row-l">
              ${flagSvg(curLang)}
              <span class="set-row-txt"><b>${esc(t('set_lang_title'))}</b><span>${esc(curInfo.native)}</span></span>
            </span>
            <span class="set-chevron${setLangOpen ? ' is-open' : ''}">${icon.chevronDown}</span>
          </button>
          ${setLangOpen ? `<div class="set-lang-list" role="group" aria-label="${esc(t('set_lang_title'))}">
            ${I18n.LANGS.map((l) => {
              const on = l.id === curLang;
              return `<button class="set-lang-item${on ? ' is-on' : ''}" type="button" data-act="set-lang" data-lang="${l.id}" aria-pressed="${on}">
                <span class="set-row-l">
                  ${flagSvg(l.id)}
                  <span class="set-row-txt"><b>${esc(l.native)}</b><span>${esc(t(`lang_name_${l.id}`))}</span></span>
                </span>
                <span class="set-check" aria-hidden="true">${on ? icon.check : ''}</span>
              </button>`;
            }).join('')}
          </div>` : ''}
          ${langSync ? `<p class="sync-inline set-sync"><span class="spinner sm" aria-hidden="true"></span><span>${esc(t('sync_translating', { lang: t(`lang_name_${langSync.targetLang}`), done: langSync.done, total: langSync.total }))}</span></p>` : ''}
        </div>
      </section>

      <section class="set-group">
        <h2 class="set-grp-lbl">${esc(t('set_grp_theme'))}</h2>
        <div class="set-card set-seg-wrap">
          <div class="set-seg" role="group" aria-label="${esc(t('set_grp_theme'))}">
            ${[
              { id: 'light', ico: icon.sun, lbl: t('theme_light') },
              { id: 'dark', ico: icon.moon, lbl: t('theme_dark') },
              { id: 'auto', ico: icon.monitor, lbl: t('theme_auto') },
            ].map((o) => {
              const on = curAppearance === o.id;
              return `<button class="set-seg-btn${on ? ' is-on' : ''}" type="button" data-act="set-appearance" data-mode="${o.id}" aria-pressed="${on}">${o.ico}<span>${esc(o.lbl)}</span></button>`;
            }).join('')}
          </div>
        </div>
      </section>

      <section class="set-group">
        <h2 class="set-grp-lbl">${esc(t('set_grp_ai'))}</h2>
        <div class="set-card">
          <button class="set-row" type="button" data-act="toggle-set-ai" aria-expanded="${aiExpanded}">
            <span class="set-row-l">
              <span class="set-icon accent">${icon.sparkle}</span>
              <span class="set-row-txt">
                <b>${esc(t('set_ai_title'))}</b>
                <span class="set-status"><i class="set-dot ${hasKey ? 'is-ok' : 'is-warn'}" aria-hidden="true"></i>${esc(hasKey ? t('set_ai_active', { model: AI.modelName(AI.getModel()) }) : t('set_ai_missing'))}</span>
              </span>
            </span>
            <span class="set-chevron${aiExpanded ? ' is-open' : ''}">${icon.chevronDown}</span>
          </button>
          ${aiExpanded ? `<div class="set-ai-body">
            <p class="muted small" style="margin:0">${esc(hasKey ? t('set_ai_has_key') : t('set_ai_no_key'))}</p>
            <div class="set-btn-row flush">
              <button class="btn ${hasKey ? 'outline' : 'primary'} sm" type="button" data-act="key">${esc(hasKey ? t('set_key_change') : t('set_key_add'))}</button>
              ${other ? `<button class="btn confirm sm" type="button" data-act="key-take">${esc(t('set_key_take'))}</button>` : ''}
            </div>
            <label class="field" style="margin:0"><span>${esc(t('set_model'))}</span><select data-act="model">${AI.MODELS.map((m) => `<option value="${m.id}" ${m.id === AI.getModel() ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}</select></label>
          </div>` : ''}
        </div>
      </section>

      <section class="set-group">
        <h2 class="set-grp-lbl">${esc(t('set_grp_backup'))}</h2>
        <div class="set-card">
          <div class="set-row is-static">
            <span class="set-row-l">
              <span class="set-icon herb">${icon.download}</span>
              <span class="set-row-txt">
                <b>${esc(t('set_backup_title'))}</b>
                <span>${esc(t('set_backup_summary', { recipes: pl(recipes.length, 'recipe'), books: pl(bookCount, 'book') }))}</span>
              </span>
            </span>
          </div>
          <div class="set-btn-row">
            <button class="btn outline sm" type="button" data-act="export">${icon.download}${esc(t('set_export_short'))}</button>
            <button class="btn outline sm" type="button" data-act="import">${icon.upload}${esc(t('set_import_short'))}</button>
          </div>
        </div>
      </section>

      <section class="set-group">
        <h2 class="set-grp-lbl">${esc(t('set_grp_app'))}</h2>
        <div class="set-card">
          <a class="set-row" href="#/tracker">
            <span class="set-row-l">
              <span class="set-icon herb">${icon.target}</span>
              <span class="set-row-txt"><b>${esc(t('fit_set_title'))}</b><span>${esc(Tracker.hasConfigured() ? t('fit_set_sub', { kcal: Tracker.getState().targets.kcal.toLocaleString(I18n.locale()), goal: t(`fit_goal_${Tracker.getState().goal}`) }) : t('fit_set_unset'))}</span></span>
            </span>
            ${icon.next}
          </a>
          <button class="set-row" type="button" data-act="fr-settings">
            <span class="set-row-l">
              <span class="set-icon herb">${icon.people}</span>
              <span class="set-row-txt"><b>${esc(t('tab_freunde'))}</b><span>${esc(t('fr_set_sub'))}</span></span>
            </span>
            ${icon.next}
          </button>
          <button class="set-row" type="button" data-act="tour">
            <span class="set-row-l">
              <span class="set-icon accent">${icon.sparkle}</span>
              <span class="set-row-txt"><b>${esc(t('tour_row_t'))}</b><span>${esc(t('tour_row_s'))}</span></span>
            </span>
            ${icon.next}
          </button>
          <button class="set-row" type="button" data-act="open-privacy">
            <span class="set-row-l">
              <span class="set-icon neutral">${icon.shield}</span>
              <span class="set-row-txt"><b>${esc(t('set_privacy_title'))}</b></span>
            </span>
            <span class="set-ver">v${APP_VERSION}${icon.next}</span>
          </button>
        </div>
      </section>
    </div>
    <p class="muted small center" style="margin-top:18px">${esc(t('rights'))}</p>`;
}

function openPrivacySheet() {
  openSheet(`<h2 class="sheet-title">${esc(t('set_privacy_title'))}</h2>
    <div class="privacy-list">
      <div class="privacy-item"><span class="set-icon herb">${icon.shield}</span><p>${esc(t('set_privacy_local'))}</p></div>
      <div class="privacy-item"><span class="set-icon accent">${icon.sparkle}</span><p>${esc(t('set_privacy_ai'))}</p></div>
      <div class="privacy-item"><span class="set-icon neutral">${icon.globe}</span><p>${esc(t('set_privacy_worker'))}</p></div>
      <div class="privacy-item"><span class="set-icon herb">${icon.people}</span><p>${esc(t('set_privacy_friends'))}</p></div>
      <div class="privacy-item"><span class="set-icon accent">${icon.shield}</span><p>${esc(t('set_privacy_account'))}</p></div>
      <div class="privacy-item"><span class="set-icon herb">${icon.target}</span><p>${esc(t('set_privacy_tracker'))}</p></div>
      <div class="privacy-item"><span class="set-icon neutral">${icon.barcode}</span><p>${esc(t('set_privacy_scan'))} <a href="https://world.openfoodfacts.org/privacy" target="_blank" rel="noopener">openfoodfacts.org/privacy</a></p></div>
    </div>
    <p class="muted small center" style="margin:6px 0 14px">Cultor Culina ${APP_VERSION} · ${esc(t('rights'))}</p>
    <div class="sheet-actions"><button class="btn primary" type="button" data-close>${esc(t('btn_close'))}</button></div>`);
}

// ---------- Culina-Fit (Stufe 1: Tagesziel, Tagebuch & Rezept-Empfehlungen)
let fitDate = Tracker.todayKey();
const fmtFitDate = (key) => {
  const td = Tracker.todayKey();
  if (key === td) return t('fit_today');
  if (key === Tracker.shiftDateKey(td, -1)) return t('fit_yesterday');
  if (key === Tracker.shiftDateKey(td, 1)) return t('fit_tomorrow');
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12).toLocaleDateString(I18n.locale(), { weekday: 'short', day: 'numeric', month: 'short' });
};
const mealLabel = (m) => t(`fit_meal_${m}`);
const goalLabel = (g) => t(`fit_goal_${g}`);

function viewTracker() {
  document.title = `${t('fit_title')} · Cultor Culina`;
  if (!Tracker.isValidDateKey(fitDate)) fitDate = Tracker.todayKey();
  const td = Tracker.todayKey();
  const isToday = fitDate === td;
  const rem = Tracker.remainingFor(fitDate);
  const tot = rem.totals;
  const tg = rem.targets;
  const state = Tracker.getState();
  const over = rem.kcal < 0;
  const pct = tg.kcal > 0 ? Math.min(1, tot.kcal / tg.kcal) : 0;
  const rCirc = 51;
  const circ = 2 * Math.PI * rCirc;
  const dash = circ * (1 - pct);
  const recs = Tracker.recommendRecipes(recipes, rem, rem.goal, { limit: 6 });
  const entries = Tracker.entriesFor(fitDate);
  const week = Tracker.weekSummary(Tracker.todayKey());

  const macroRow = (lbl, val, goal, cls) => {
    const mp = goal > 0 ? Math.min(100, Math.round((val / goal) * 100)) : 0;
    return `<div class="fit-macro">
      <div class="fit-macro-top"><span>${esc(lbl)}</span><b>${Math.round(val)} / ${goal} g</b></div>
      <div class="fit-macro-bar"><span class="${cls}" style="width:${mp}%"></span></div>
    </div>`;
  };

  const logHtml = entries.length
    ? Tracker.MEALS.map((m) => {
      const list = entries.filter((e) => e.meal === m);
      if (!list.length) return '';
      return `<div class="fit-meal-group">
        <p class="fit-meal-lbl">${esc(mealLabel(m))}</p>
        <div class="fit-log-card">
          ${list.map((e) => {
            const sub = [
              e.recipeId ? `${String(e.amount).replace('.', I18n.getLang() === 'en' ? '.' : ',')}× ${e.basis === '100g' ? t('fit_portion_100g') : t('fit_portion_unit')}` : e.grams ? `${e.grams.toLocaleString(I18n.locale())} ${e.unit}` : '',
              e.protein ? `P ${Math.round(e.protein)}g` : '',
              e.carbs ? `KH ${Math.round(e.carbs)}g` : '',
              e.fat ? `F ${Math.round(e.fat)}g` : '',
            ].filter(Boolean).join(' · ');
            return `<div class="fit-log-row">
              <div class="fit-log-txt"><b>${esc(e.title)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</div>
              <div class="fit-log-r">
                <span class="fit-log-kcal">${e.kcal.toLocaleString(I18n.locale())} kcal</span>
                <button class="fit-del-btn" type="button" data-act="fit-del-entry" data-id="${esc(e.id)}" aria-label="${esc(t('fit_delete_entry'))}">${icon.trash}</button>
              </div>
            </div>`;
          }).join('')}
        </div>
      </div>`;
    }).join('')
    : `<div class="fit-empty-box">${esc(t('fit_log_empty'))}</div>`;

  const recsHtml = recs.length
    ? `<div class="fit-recs">${recs.map(({ recipe: r, nutrition: n, tags }) => {
      const img = imageUrl(r);
      const kcalTxt = n.basis === 'serving'
        ? t('fit_kcal_per_srv', { kcal: Math.round(n.kcal).toLocaleString(I18n.locale()) })
        : t('fit_kcal_per_100', { kcal: Math.round(n.kcal).toLocaleString(I18n.locale()) });
      return `<div class="fit-rec">
        <a class="fit-rec-main" href="#/r/${esc(r.id)}">
          <span class="fit-rec-img">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : icon.pot}</span>
          <span class="fit-rec-txt">
            <b>${esc(r.title)}</b>
            <span>${esc(kcalTxt)} · P ${Math.round(n.protein)} g</span>
            ${tags.length ? `<span class="fit-badges">${tags.map((tgId) => `<span class="fit-tag${tgId === 'fits' ? ' is-fits' : tgId === 'protein' ? ' is-protein' : ''}">${esc(t(`fit_tag_${tgId}`))}</span>`).join('')}</span>` : ''}
          </span>
        </a>
        <button class="fit-rec-add" type="button" data-act="fit-quick-log" data-id="${esc(r.id)}" aria-label="${esc(t('fit_quick_log_recipe'))}">${icon.plus}</button>
      </div>`;
    }).join('')}</div>`
    : `<div class="fit-empty-box">${esc(t('fit_recs_empty'))}</div>`;

  return `<header class="page-hero fit-page-hero">
      <div><h1 class="display">${esc(t('fit_title'))}</h1></div>
      <button class="glass-btn" type="button" data-act="fit-goals" aria-label="${esc(t('fit_btn_goals'))}">${icon.target}</button>
    </header>
    <div class="fit-date-bar">
      <button class="icon-btn" type="button" data-act="fit-prev-day" aria-label="${esc(t('fit_prev_day'))}">${icon.back}</button>
      <span class="fit-date-lbl">${esc(fmtFitDate(fitDate))}${!isToday ? ` <button class="fit-date-jump" type="button" data-act="fit-today">${esc(t('fit_jump_today'))}</button>` : ''}</span>
      <button class="icon-btn" type="button" data-act="fit-next-day" aria-label="${esc(t('fit_next_day'))}">${icon.next}</button>
    </div>
    <section class="fit-hero">
      <div class="fit-hero-top">
        <div class="fit-ring${over ? ' is-over' : ''}">
          <svg viewBox="0 0 122 122" aria-hidden="true">
            <circle class="ring-bg" cx="61" cy="61" r="${rCirc}"/>
            <circle class="ring-fg" cx="61" cy="61" r="${rCirc}" stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="${dash.toFixed(2)}"/>
          </svg>
          <div class="fit-ring-center">
            <b>${over ? `+${Math.abs(rem.kcal).toLocaleString(I18n.locale())}` : rem.kcal.toLocaleString(I18n.locale())}</b>
            <span>${esc(over ? t('fit_ring_over') : t('fit_ring_left'))}</span>
          </div>
        </div>
        <div class="fit-hero-side">
          <span class="fit-goal-chip">${icon.target}${esc(goalLabel(rem.goal))}</span>
          <p class="fit-hero-nums"><b>${tot.kcal.toLocaleString(I18n.locale())}</b> ${esc(t('fit_ring_of', { target: tg.kcal.toLocaleString(I18n.locale()) }))}</p>
          <p class="muted small" style="margin:0">${esc(t('fit_disclaimer'))}</p>
        </div>
      </div>
      <div class="fit-macros">
        ${macroRow(t('nutr_protein'), tot.protein, tg.protein, 'nb-p')}
        ${macroRow(t('nutr_carbs'), tot.carbs, tg.carbs, 'nb-c')}
        ${macroRow(t('nutr_fat'), tot.fat, tg.fat, 'nb-f')}
        ${macroRow(t('nutr_fiber'), tot.fiber, tg.fiber, 'nb-fb')}
      </div>
      ${Tracker.isLowKcal(tg.kcal, state.profile) ? `<p class="fit-warn">${esc(t('fit_low_warn', { floor: Tracker.minSafeKcal(state.profile) }))}</p>` : ''}
    </section>
    <div class="fit-actions">
      <button class="btn primary" type="button" data-act="fit-barcode">${icon.barcode}${esc(t('fit_btn_barcode'))}</button>
      <button class="btn outline" type="button" data-act="fit-quick">${icon.plus}${esc(t('fit_btn_quick'))}</button>
    </div>
    ${fitWaterCardHtml(state, fitDate)}
    <section class="fit-sec">
      <div class="fit-sec-head"><span class="fit-sec-thumb"><img src="img/empty-recipes.jpg" alt="" loading="lazy"></span><h2>${esc(t('fit_sec_recs'))}</h2></div>
      ${recsHtml}
    </section>
    <section class="fit-sec">
      <div class="fit-sec-head"><span class="fit-sec-thumb"><img src="img/empty-shelf.jpg" alt="" loading="lazy"></span><h2>${esc(t('fit_sec_log'))}</h2></div>
      ${logHtml}
    </section>
    <section class="fit-sec">
      <div class="fit-sec-head"><span class="fit-sec-ico">${icon.chart}</span><h2>${esc(t('fit_week_title'))}</h2></div>
      ${fitWeekCardHtml(week, fitDate)}
    </section>
    <section class="fit-sec">
      <div class="fit-sec-head"><span class="fit-sec-thumb"><img src="img/empty-shop.jpg" alt="" loading="lazy"></span><h2>${esc(t('fit_micro_title'))}</h2></div>
      ${fitMicroCardHtml(week)}
    </section>
    <p class="muted small center" style="margin-top:18px">${esc(t('fit_local_note'))}</p>
    ${Tracker.hasConfigured() || Object.keys(state.days).length || Object.keys(state.water).length ? `<button class="btn outline block sm" type="button" data-act="fit-wipe">${icon.trash}${esc(t('fit_wipe'))}</button>` : ''}`;
}

const liters = (ml) => (ml / 1000).toLocaleString(I18n.locale(), { maximumFractionDigits: 2 });

function fitWaterCardHtml(state, dateKey) {
  const ml = Tracker.waterFor(dateKey);
  const goal = Tracker.waterGoalFor(state);
  const pct = Math.min(100, Math.round((ml / goal) * 100));
  const done = ml >= goal;
  const add = (n, label) => `<button class="btn confirm sm fit-water-btn" type="button" data-act="fit-water" data-ml="${n}">${icon.drop}${esc(label)}</button>`;
  return `<section class="fit-water${done ? ' is-done' : ''}">
    <div class="fit-water-top">
      <div class="fit-water-id">
        <span class="fit-water-emblem"><img src="img/fit-water.jpg" alt="" loading="lazy"></span>
        <div class="fit-water-txt">
          <h2>${esc(t('fit_water'))}</h2>
          <span class="fit-water-sub">${liters(ml)} / ${liters(goal)} l</span>
        </div>
      </div>
      <span class="fit-water-pct${done ? ' is-done' : ''}">${done ? icon.check : `${pct} %`}</span>
    </div>
    <div class="fit-macro-bar fit-water-bar"><span style="width:${pct}%"></span></div>
    <div class="fit-water-row">${add(250, t('fit_water_glass'))}${add(500, t('fit_water_bottle'))}</div>
    <div class="fit-water-row">
      <input id="water-input" type="number" inputmode="numeric" min="1" max="3000" placeholder="${esc(t('fit_water_custom_ph'))}" aria-label="${esc(t('fit_water_custom_ph'))}">
      <button class="btn confirm sm" type="button" data-act="fit-water-custom">${esc(t('fit_water_add'))}</button>
    </div>
    ${ml ? `<button class="link-btn sm" type="button" data-act="fit-water-undo">${esc(t('fit_water_undo'))}</button>` : ''}
  </section>`;
}

function fitWeekCardHtml(week, selectedKey) {
  const maxVal = Math.max(week.targetKcal * 1.15, ...week.days.map((d) => d.kcal), 100);
  const targetBottomPct = Math.min(96, Math.max(4, Math.round((week.targetKcal / maxVal) * 100)));
  const dayShort = (dk) => {
    const [y, m, d] = dk.split('-').map(Number);
    return new Date(y, m - 1, d, 12).toLocaleDateString(I18n.locale(), { weekday: 'short' }).replace(/\.$/, '');
  };
  const cols = week.days.map((d) => {
    const pct = d.kcal > 0 ? Math.min(100, Math.max(6, Math.round((d.kcal / maxVal) * 100))) : 0;
    const isOver = d.kcal > week.targetKcal;
    const isSel = d.dateKey === selectedKey;
    const kLabel = d.kcal > 0 ? (d.kcal >= 1000 ? `${(d.kcal / 1000).toLocaleString(I18n.locale(), { maximumFractionDigits: 1 })}k` : String(d.kcal)) : '–';
    return `<button class="fit-wcol${isSel ? ' is-sel' : ''}" type="button" data-act="fit-pick-day" data-day="${esc(d.dateKey)}" aria-pressed="${isSel}">
      <span class="fit-wbar-wrap"><span class="fit-wbar${d.kcal <= 0 ? ' is-empty' : isOver ? ' is-over' : ''}" style="height:${pct}%"></span></span>
      <span class="fit-wlbl">${esc(dayShort(d.dateKey))}</span>
      <span class="fit-wkcal">${esc(kLabel)}</span>
    </button>`;
  }).join('');
  const foot = week.loggedDays > 0
    ? t('fit_week_avg', { kcal: week.avgKcal.toLocaleString(I18n.locale()), p: week.avgProtein, days: week.loggedDays })
    : t('fit_week_empty');
  return `<div class="fit-week-card">
    <div class="fit-week-bars">
      <div class="fit-wtarget" style="bottom:calc(${targetBottomPct}% * 0.92 + 34px)" aria-hidden="true"></div>
      ${cols}
    </div>
    ${waterWeekHtml(week)}
    <p class="fit-week-foot">${esc(foot)}</p>
  </div>`;
}

function waterWeekHtml(week) {
  const values = week.days.map((d) => Tracker.waterFor(d.dateKey));
  const logged = values.filter(Boolean);
  if (!logged.length) return '';
  const avg = Math.round(logged.reduce((a, b) => a + b, 0) / logged.length);
  return `<p class="fit-week-water-lbl">${esc(t('fit_water_week', { l: liters(avg) }))}</p>
    <div class="fit-week-water">${values.map((v) => `<span>${v ? `${liters(v)} l` : '–'}</span>`).join('')}</div>`;
}

function fitMicroCardHtml(week) {
  if (!week.microDays) {
    return `<div class="fit-micro-card"><p class="muted small" style="margin:0;text-align:center">${esc(t('fit_micro_empty'))}</p></div>`;
  }
  const dayWord = week.microDays === 1 ? t('fit_day_sg') : t('fit_day_pl');
  const items = Tracker.MICRO_DEFS.map((def) => {
    const val = week.microAvg[def.id] || 0;
    const pct = def.ref > 0 ? Math.min(100, Math.round((val / def.ref) * 100)) : 0;
    const isWarn = def.kind === 'max' && val > def.ref;
    const valTxt = `${val.toLocaleString(I18n.locale(), { maximumFractionDigits: def.dec })} ${def.unit}`;
    const refTxt = def.kind === 'max'
      ? t('fit_micro_max', { ref: def.ref.toLocaleString(I18n.locale()), unit: def.unit })
      : t('fit_micro_target', { ref: def.ref.toLocaleString(I18n.locale()), unit: def.unit });
    return `<div class="fit-micro-item">
      <div class="fit-micro-top"><span>${esc(t(`micro_${def.id}`))}</span><b>${esc(valTxt)}</b></div>
      <div class="fit-micro-bar${isWarn ? ' is-warn' : ''}"><span style="width:${pct}%"></span></div>
      <span class="fit-micro-ref">${esc(refTxt)}</span>
    </div>`;
  }).join('');
  return `<div class="fit-micro-card">
    <p class="muted small" style="margin:0;font-weight:600">${esc(t('fit_micro_sub', { days: week.microDays, dayWord }))}</p>
    <div class="fit-micro-grid">${items}</div>
    <p class="muted small" style="margin:0">${esc(t('fit_micro_disclaimer'))}</p>
  </div>`;
}

function openFitLogSheet(r, dateKey = fitDate) {
  const base = Tracker.recipeBasis(r);
  if (!base) { toast(t('fit_recs_empty')); return; }
  let mult = 1;
  let meal = Tracker.defaultMealSlot();
  const totalServings = base.basis === 'serving' && Number(r.servings) > 0 ? Math.round(Number(r.servings)) : 0;
  const portionHeading = totalServings > 1
    ? `${t('fit_portion_mult')} (${t('fit_portion_of_total', { total: totalServings })})`
    : `${t('fit_portion_mult')} (${base.basis === '100g' ? t('fit_portion_100g') : t('fit_portion_unit')})`;
  const mults = [0.5, 1, 1.5, 2];
  openSheet(`<h2 class="sheet-title">${esc(t('fit_log_title'))}</h2>
    <p class="sheet-sub">${esc(r.title)}</p>
    <p class="small muted" style="margin:0 0 6px;font-weight:600">${esc(portionHeading)}</p>
    <div class="fit-chip-row" data-mult-row>
      ${mults.map((m) => `<button class="fit-chip-btn${m === mult ? ' is-on' : ''}" type="button" data-m="${m}">${String(m).replace('.', I18n.getLang() === 'en' ? '.' : ',')}×</button>`).join('')}
    </div>
    ${base.basis === 'serving' ? `<p class="muted small" style="margin:-4px 0 10px">${esc(t('fit_portion_help'))}</p>` : ''}
    <p class="small muted" style="margin:0 0 6px;font-weight:600">${esc(t('fit_meal_label'))}</p>
    <div class="fit-chip-row" data-meal-row>
      ${Tracker.MEALS.map((m) => `<button class="fit-chip-btn${m === meal ? ' is-on' : ''}" type="button" data-meal="${m}">${esc(mealLabel(m))}</button>`).join('')}
    </div>
    <div class="fit-preview" data-prev></div>
    <div class="sheet-actions">
      <button class="btn primary" type="submit">${esc(t('fit_btn_save_entry'))}</button>
      <button class="btn outline" type="button" data-close>${esc(t('btn_cancel'))}</button>
    </div>`, (form) => {
    const paint = () => {
      const s = Tracker.scaleNutrition(base, mult);
      const meta = [
        s.grams > 0 ? t('fit_grams_approx', { g: s.grams.toLocaleString(I18n.locale()) }) : '',
        totalServings > 1 && Math.abs(mult - totalServings) < 0.01 ? t('fit_whole_recipe') : '',
      ].filter(Boolean).join(' · ');
      form.querySelector('[data-prev]').innerHTML = `<div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <strong class="fit-preview-kcal">${s.kcal.toLocaleString(I18n.locale())} kcal</strong>
          ${meta ? `<span class="small muted" style="font-weight:600">${esc(meta)}</span>` : ''}
        </div>
        <span class="fit-preview-macros">${esc(t('nutr_protein'))} ${esc(fmtMacro(s.protein))} · ${esc(t('nutr_carbs'))} ${esc(fmtMacro(s.carbs))} · ${esc(t('nutr_fat'))} ${esc(fmtMacro(s.fat))} · ${esc(t('nutr_fiber'))} ${esc(fmtMacro(s.fiber))}</span>`;
    };
    paint();
    form.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => {
      mult = Number(b.dataset.m);
      form.querySelectorAll('[data-m]').forEach((x) => x.classList.toggle('is-on', x === b));
      paint();
    }));
    form.querySelectorAll('[data-meal]').forEach((b) => b.addEventListener('click', () => {
      meal = b.dataset.meal;
      form.querySelectorAll('[data-meal]').forEach((x) => x.classList.toggle('is-on', x === b));
    }));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const s = Tracker.scaleNutrition(base, mult);
      Tracker.addEntry(dateKey, {
        meal,
        recipeId: r.id,
        title: r.title,
        amount: mult,
        basis: base.basis,
        grams: s.grams,
        kcal: s.kcal,
        protein: s.protein,
        carbs: s.carbs,
        fat: s.fat,
        fiber: s.fiber,
        micros: s.micros,
      });
      closeSheet();
      render();
      toast(t('fit_log_added'), { label: t('fit_title'), run: () => { fitDate = dateKey; location.hash = '#/tracker'; } });
    });
  });
}

function openFitQuickSheet(dateKey = fitDate) {
  let meal = Tracker.defaultMealSlot();
  openSheet(`<h2 class="sheet-title">${esc(t('fit_quick_title'))}</h2>
    <p class="sheet-sub">${esc(fmtFitDate(dateKey))}</p>
    <div class="fit-chip-row" data-meal-row>
      ${Tracker.MEALS.map((m) => `<button class="fit-chip-btn${m === meal ? ' is-on' : ''}" type="button" data-meal="${m}">${esc(mealLabel(m))}</button>`).join('')}
    </div>
    <label class="field"><span>${esc(t('fit_quick_name'))}</span><input type="text" name="title" placeholder="${esc(t('fit_quick_name_ph'))}" maxlength="120"></label>
    <label class="field"><span>${esc(t('fit_quick_kcal'))}</span><input type="number" name="kcal" inputmode="numeric" min="0" max="10000" step="1" placeholder="250"></label>
    <div class="fit-grid-2">
      <label class="field"><span>${esc(t('nutr_protein'))} (g)</span><input type="number" name="protein" inputmode="decimal" min="0" step="any" placeholder="0"></label>
      <label class="field"><span>${esc(t('nutr_carbs'))} (g)</span><input type="number" name="carbs" inputmode="decimal" min="0" step="any" placeholder="0"></label>
      <label class="field"><span>${esc(t('nutr_fat'))} (g)</span><input type="number" name="fat" inputmode="decimal" min="0" step="any" placeholder="0"></label>
      <label class="field"><span>${esc(t('nutr_fiber'))} (g)</span><input type="number" name="fiber" inputmode="decimal" min="0" step="any" placeholder="0"></label>
    </div>
    <div class="sheet-actions">
      <button class="btn primary" type="submit">${esc(t('fit_btn_save_entry'))}</button>
      <button class="btn outline" type="button" data-close>${esc(t('btn_cancel'))}</button>
    </div>`, (form) => {
    form.noValidate = true;
    const parseNum = (v) => Number(String(v ?? '').trim().replace(',', '.'));
    form.querySelectorAll('[data-meal]').forEach((b) => b.addEventListener('click', () => {
      meal = b.dataset.meal;
      form.querySelectorAll('[data-meal]').forEach((x) => x.classList.toggle('is-on', x === b));
    }));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = form.title.value.trim();
      const kcal = parseNum(form.kcal.value);
      if (!title) { toast(t('fit_quick_need_name')); return; }
      if (!Number.isFinite(kcal) || kcal < 0) { toast(t('fit_quick_need_kcal')); return; }
      Tracker.addEntry(dateKey, {
        meal,
        title,
        amount: 1,
        basis: 'serving',
        kcal,
        protein: parseNum(form.protein.value) || 0,
        carbs: parseNum(form.carbs.value) || 0,
        fat: parseNum(form.fat.value) || 0,
        fiber: parseNum(form.fiber.value) || 0,
      });
      closeSheet();
      render();
      toast(t('fit_log_added'));
    });
  });
}

function openFitGoalSheet() {
  const s = Tracker.getState();
  let goal = s.goal;
  const p = s.profile || { sex: 'd', age: 30, heightCm: 172, weightKg: 72, activity: 'mid' };
  let profile = s.profile;
  openSheet(`<h2 class="sheet-title">${esc(t('fit_goals_title'))}</h2>
    <p class="small muted" style="margin:0 0 6px;font-weight:600">${esc(t('fit_goals_pick'))}</p>
    <div class="fit-goal-seg" role="group">
      ${Tracker.GOALS.map((g) => `<button type="button" data-g="${g}" class="${g === goal ? 'is-on' : ''}">${esc(goalLabel(g))}</button>`).join('')}
    </div>
    <p class="fit-warn" data-block-warn hidden></p>
    <button class="fit-calc-toggle" type="button" data-calc-toggle><span>${esc(t('fit_calc_toggle'))}</span>${icon.chevronDown}</button>
    <div class="fit-calc-box" data-calc-box hidden>
      <div class="fit-grid-2">
        <label class="field" style="margin:0"><span>${esc(t('fit_calc_sex'))}</span><select name="sex">
          <option value="f"${p.sex === 'f' ? ' selected' : ''}>${esc(t('fit_calc_sex_f'))}</option>
          <option value="m"${p.sex === 'm' ? ' selected' : ''}>${esc(t('fit_calc_sex_m'))}</option>
          <option value="d"${p.sex === 'd' ? ' selected' : ''}>${esc(t('fit_calc_sex_d'))}</option>
        </select></label>
        <label class="field" style="margin:0"><span>${esc(t('fit_calc_act'))}</span><select name="activity">
          <option value="low"${p.activity === 'low' ? ' selected' : ''}>${esc(t('fit_calc_act_low'))}</option>
          <option value="mid"${p.activity === 'mid' ? ' selected' : ''}>${esc(t('fit_calc_act_mid'))}</option>
          <option value="high"${p.activity === 'high' ? ' selected' : ''}>${esc(t('fit_calc_act_high'))}</option>
        </select></label>
      </div>
      <div class="fit-grid-3">
        <label class="field" style="margin:0"><span>${esc(t('fit_calc_age'))}</span><input type="number" name="age" inputmode="numeric" value="${p.age}" min="12" max="110"></label>
        <label class="field" style="margin:0"><span>${esc(t('fit_calc_height'))}</span><input type="number" name="heightCm" inputmode="numeric" value="${p.heightCm}" min="100" max="240"></label>
        <label class="field" style="margin:0"><span>${esc(t('fit_calc_weight'))}</span><input type="number" name="weightKg" inputmode="decimal" value="${p.weightKg}" min="25" max="300" step="any"></label>
      </div>
      <button class="btn confirm sm" type="button" data-calc-run>${esc(t('fit_calc_apply'))}</button>
      <p class="muted small" style="margin:0">${esc(t('fit_disclaimer'))}</p>
    </div>
    <label class="field"><span>${esc(t('fit_quick_kcal'))}</span><input type="number" name="kcal" inputmode="numeric" value="${s.targets.kcal}" min="800" max="10000" step="1"></label>
    <div class="fit-grid-2">
      <label class="field"><span>${esc(t('nutr_protein'))} (g)</span><input type="number" name="protein" inputmode="numeric" value="${s.targets.protein}" min="20" max="500" step="any"></label>
      <label class="field"><span>${esc(t('nutr_carbs'))} (g)</span><input type="number" name="carbs" inputmode="numeric" value="${s.targets.carbs}" min="0" max="1200" step="any"></label>
      <label class="field"><span>${esc(t('nutr_fat'))} (g)</span><input type="number" name="fat" inputmode="numeric" value="${s.targets.fat}" min="15" max="400" step="any"></label>
      <label class="field"><span>${esc(t('nutr_fiber'))} (g)</span><input type="number" name="fiber" inputmode="numeric" value="${s.targets.fiber}" min="5" max="150" step="any"></label>
    </div>
    <label class="field"><span>${esc(t('fit_water_goal'))}</span><input type="number" name="waterGoal" inputmode="numeric" value="${s.waterGoal || ''}" placeholder="${esc(t('fit_water_auto', { ml: Tracker.waterGoalFor({ ...s, waterGoal: 0 }) }))}" min="500" max="6000" step="any"></label>
    <p class="fit-warn" data-low-warn ${Tracker.isLowKcal(s.targets.kcal, profile) ? '' : 'hidden'}>${esc(t('fit_low_warn', { floor: Tracker.minSafeKcal(profile) }))}</p>
    <p class="muted small" style="margin:4px 0 10px">${esc(t('fit_local_note'))}</p>
    <div class="sheet-actions">
      <button class="btn primary" type="submit">${esc(t('btn_save'))}</button>
      <button class="btn outline" type="button" data-close>${esc(t('btn_cancel'))}</button>
    </div>`, (form) => {
    form.noValidate = true;
    const parseNum = (v) => Number(String(v ?? '').trim().replace(',', '.'));
    const warnEl = form.querySelector('[data-low-warn]');
    const updateWarn = () => {
      const low = Tracker.isLowKcal(parseNum(form.kcal.value), profile);
      warnEl.hidden = !low;
      warnEl.textContent = t('fit_low_warn', { floor: Tracker.minSafeKcal(profile) });
    };
    form.kcal.addEventListener('input', updateWarn);
    const pickGoal = (g) => {
      goal = g;
      form.querySelectorAll('[data-g]').forEach((x) => x.classList.toggle('is-on', x.dataset.g === g));
    };
    form.querySelectorAll('[data-g]').forEach((b) => b.addEventListener('click', () => pickGoal(b.dataset.g)));
    // Körperdaten aus dem Rechner, sonst die gespeicherten
    const currentProfile = () => {
      if (form.querySelector('[data-calc-box]').hidden) return profile;
      const p2 = { age: parseNum(form.age.value), heightCm: parseNum(form.heightCm.value), weightKg: parseNum(form.weightKg.value) };
      return p2.age > 0 && p2.heightCm > 0 && p2.weightKg > 0 ? p2 : profile;
    };
    const updateBlock = () => {
      const why = Tracker.loseBlocked(currentProfile());
      const el = form.querySelector('[data-block-warn]');
      el.hidden = !why;
      el.textContent = why ? t(`fit_block_${why}`) : '';
      form.querySelector('[data-g="lose"]').disabled = !!why;
      if (why && goal === 'lose') pickGoal('maintain');
    };
    ['age', 'heightCm', 'weightKg'].forEach((n) => form[n].addEventListener('input', updateBlock));
    updateBlock();
    const tBtn = form.querySelector('[data-calc-toggle]');
    const box = form.querySelector('[data-calc-box]');
    tBtn.addEventListener('click', () => {
      const open = box.hidden;
      box.hidden = !open;
      tBtn.classList.toggle('is-open', open);
      updateBlock();
    });
    form.querySelector('[data-calc-run]').addEventListener('click', () => {
      const res = Tracker.estimateTargets({
        sex: form.sex.value,
        age: parseNum(form.age.value),
        heightCm: parseNum(form.heightCm.value),
        weightKg: parseNum(form.weightKg.value),
        activity: form.activity.value,
        goal,
      });
      if (!res) return;
      profile = res.profile;
      form.kcal.value = res.targets.kcal;
      form.protein.value = res.targets.protein;
      form.carbs.value = res.targets.carbs;
      form.fat.value = res.targets.fat;
      form.fiber.value = res.targets.fiber;
      updateWarn();
      updateBlock();
      toast(res.clampedLow ? t('fit_calc_clamped', { floor: res.floor }) : t('fit_calc_applied'));
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!box.hidden) {
        const maybeProf = {
          sex: form.sex.value,
          age: parseNum(form.age.value),
          heightCm: parseNum(form.heightCm.value),
          weightKg: parseNum(form.weightKg.value),
          activity: form.activity.value,
        };
        if (maybeProf.age > 0 && maybeProf.heightCm > 0 && maybeProf.weightKg > 0) profile = maybeProf;
      }
      const saved = Tracker.setGoals({
        waterGoal: parseNum(form.waterGoal.value) || 0,
        goal,
        profile,
        targets: {
          kcal: parseNum(form.kcal.value) || s.targets.kcal,
          protein: parseNum(form.protein.value) || s.targets.protein,
          carbs: parseNum(form.carbs.value),
          fat: parseNum(form.fat.value) || s.targets.fat,
          fiber: parseNum(form.fiber.value) || s.targets.fiber,
        },
      });
      closeSheet();
      render();
      const why = Tracker.loseBlocked(saved.profile);
      toast(why ? t(`fit_block_${why}`) : t('fit_goals_saved'), null, why ? 7000 : undefined);
    });
  });
}

const offCredit = () => `${esc(t('fit_scan_source'))}<br><a href="https://world.openfoodfacts.org" target="_blank" rel="noopener">openfoodfacts.org</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">ODbL</a> · ${esc(t('fit_scan_photos'))} <a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noopener">CC BY-SA</a>`;

function openFitBarcodeSheet(dateKey = fitDate) {
  let scanner = null;
  let activeMeal = Tracker.defaultMealSlot();
  let selectedProd = null;
  let prodResults = [];
  let closed = false;
  const stopCam = () => {
    if (scanner) { try { scanner.stop(); } catch { /* egal */ } scanner = null; }
  };

  const renderProductView = (form, prod) => {
    stopCam();
    selectedProd = prod;
    const unit = prod.unit === 'ml' ? 'ml' : 'g';
    const amountLabel = t(unit === 'ml' ? 'fit_scan_ml' : 'fit_scan_grams');
    const presets = unit === 'ml' ? [prod.servingGrams, 500, 330, 200] : [prod.servingGrams || 100, 50, 100, 200];
    const presetGrams = [...new Set(presets)].slice(0, 4).sort((a, b) => a - b);
    let grams = prod.servingGrams && prod.servingGrams >= 10 ? prod.servingGrams : 100;
    form.innerHTML = `<div class="sheet-handle" aria-hidden="true"><span></span></div>
      <h2 class="sheet-title">${esc(t('fit_log_title'))}</h2>
      <div class="scan-prod-head">
        ${prod.image ? `<img class="scan-prod-img" src="${esc(prod.image)}" alt="">` : `<span class="scan-prod-ph">${icon.barcode}</span>`}
        <div class="scan-prod-txt">
          <b>${esc(prod.name)}</b>
          <span>${esc([prod.brand, prod.servingLabel].filter(Boolean).join(' · ') || prod.code)}</span>
        </div>
      </div>
      <p class="small muted" style="margin:0 0 6px;font-weight:600">${esc(amountLabel)}</p>
      <div class="scan-gram-row">
        ${presetGrams.map((g) => `<button class="fit-chip-btn${g === grams ? ' is-on' : ''}" type="button" data-g="${g}">${g} ${unit}</button>`).join('')}
      </div>
      <label class="field" style="margin-bottom:10px"><span>${esc(amountLabel)}</span><input type="number" name="grams" inputmode="numeric" value="${grams}" min="1" max="5000" step="any"></label>
      <p class="small muted" style="margin:0 0 6px;font-weight:600">${esc(t('fit_meal_label'))}</p>
      <div class="fit-chip-row">
        ${Tracker.MEALS.map((m) => `<button class="fit-chip-btn${m === activeMeal ? ' is-on' : ''}" type="button" data-meal="${m}">${esc(mealLabel(m))}</button>`).join('')}
      </div>
      <div class="fit-preview" data-prev></div>
      <p class="muted small" style="margin:0 0 10px">${offCredit()}</p>
      <div class="sheet-actions">
        <button class="btn primary" type="submit">${esc(t('fit_btn_save_entry'))}</button>
        <button class="btn outline" type="button" data-rescan>${esc(t('fit_scan_back'))}</button>
      </div>`;
    const paint = () => {
      const s = Barcode.scaleProduct(prod, grams);
      const microLine = s.micros
        ? Tracker.MICRO_DEFS.filter((d) => (s.micros[d.id] || 0) > 0)
          .map((d) => `${esc(t(`micro_${d.id}`))} ${Number(s.micros[d.id]).toLocaleString(I18n.locale(), { maximumFractionDigits: d.dec })} ${d.unit}`).join(' · ')
        : '';
      form.querySelector('[data-prev]').innerHTML = `<div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <strong class="fit-preview-kcal">${s.kcal.toLocaleString(I18n.locale())} kcal</strong>
          <span class="small muted" style="font-weight:600">${s.grams.toLocaleString(I18n.locale())} ${unit}</span>
        </div>
        <span class="fit-preview-macros">${esc(t('nutr_protein'))} ${esc(fmtMacro(s.protein))} · ${esc(t('nutr_carbs'))} ${esc(fmtMacro(s.carbs))} · ${esc(t('nutr_fat'))} ${esc(fmtMacro(s.fat))} · ${esc(t('nutr_fiber'))} ${esc(fmtMacro(s.fiber))}</span>
        ${microLine ? `<span class="nutr-micros">${microLine}</span>` : ''}`;
    };
    paint();
    form.querySelectorAll('[data-g]').forEach((b) => b.addEventListener('click', () => {
      grams = Number(b.dataset.g);
      form.grams.value = grams;
      form.querySelectorAll('[data-g]').forEach((x) => x.classList.toggle('is-on', x === b));
      paint();
    }));
    form.grams.addEventListener('input', () => {
      const v = Number(String(form.grams.value).replace(',', '.'));
      if (Number.isFinite(v) && v > 0) {
        grams = v;
        form.querySelectorAll('[data-g]').forEach((x) => x.classList.toggle('is-on', Number(x.dataset.g) === Math.round(v)));
        paint();
      }
    });
    form.querySelectorAll('[data-meal]').forEach((b) => b.addEventListener('click', () => {
      activeMeal = b.dataset.meal;
      form.querySelectorAll('[data-meal]').forEach((x) => x.classList.toggle('is-on', x === b));
    }));
    form.querySelector('[data-rescan]').addEventListener('click', () => {
      closeSheet();
      openFitBarcodeSheet(dateKey);
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!selectedProd) return;
      const g = Math.max(1, Number(String(form.grams.value).replace(',', '.')) || grams);
      const s = Barcode.scaleProduct(selectedProd, g);
      Tracker.addEntry(dateKey, {
        meal: activeMeal,
        title: selectedProd.brand ? `${selectedProd.name} (${selectedProd.brand})` : selectedProd.name,
        amount: 1,
        basis: '100g',
        grams: s.grams,
        kcal: s.kcal,
        protein: s.protein,
        carbs: s.carbs,
        fat: s.fat,
        fiber: s.fiber,
        unit: selectedProd.unit,
        micros: s.micros,
        barcode: selectedProd.code,
      });
      closeSheet();
      render();
      toast(t('fit_log_added'));
    });
  };

  const renderResultsView = (form, list) => {
    stopCam();
    prodResults = list;
    form.innerHTML = `<div class="sheet-handle" aria-hidden="true"><span></span></div>
      <h2 class="sheet-title">${esc(t('fit_scan_results'))}</h2>
      <div class="scan-res-list">
        ${list.map((p, idx) => `<button class="scan-res-row" type="button" data-pidx="${idx}">
          ${p.image ? `<img class="scan-prod-img" style="width:44px;height:44px" src="${esc(p.image)}" alt="">` : `<span class="scan-prod-ph" style="width:44px;height:44px">${icon.barcode}</span>`}
          <span class="fit-log-txt"><b>${esc(p.name)}</b><span>${esc([p.brand, `${p.per100g.kcal} kcal / 100 ${p.unit}`].filter(Boolean).join(' · '))}</span></span>
        </button>`).join('')}
      </div>
      <p class="muted small center">${offCredit()}</p>
      <div class="sheet-actions">
        <button class="btn outline" type="button" data-rescan>${esc(t('fit_scan_back'))}</button>
        <button class="btn outline" type="button" data-close>${esc(t('btn_cancel'))}</button>
      </div>`;
    form.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', () => closeSheet()));
    form.querySelector('[data-rescan]').addEventListener('click', () => { closeSheet(); openFitBarcodeSheet(dateKey); });
    form.querySelectorAll('[data-pidx]').forEach((b) => b.addEventListener('click', () => {
      const p = prodResults[Number(b.dataset.pidx)];
      if (p) renderProductView(form, p);
    }));
  };

  openSheet(`<h2 class="sheet-title">${esc(t('fit_scan_title'))}</h2>
    <div class="scan-box" data-cam-box>
      <video class="scan-video" data-video playsinline muted></video>
      <div class="scan-guide" aria-hidden="true"><div class="scan-line"></div></div>
    </div>
    <p class="scan-status" data-status>${esc(t('fit_scan_hint'))}</p>
    <button class="btn outline block sm" type="button" data-photo-scan style="margin-bottom:12px">${icon.camera}${esc(t('fit_scan_photo'))}</button>
    <p class="small muted" style="margin:0 0 6px;font-weight:600">${esc(t('fit_scan_or_input'))}</p>
    <div class="scan-search-row" style="margin-bottom:12px">
      <input type="search" name="query" placeholder="${esc(t('fit_scan_input_ph'))}" autocomplete="off">
      <button class="btn primary sm" type="submit" style="min-height:44px;padding:0 16px">${esc(t('fit_scan_search_btn'))}</button>
    </div>
    <p class="muted small center" style="margin:0 0 8px">${offCredit()}</p>
    <div class="sheet-actions"><button class="btn outline" type="button" data-close>${esc(t('btn_cancel'))}</button></div>`, (form) => {
    form.noValidate = true;
    const statusEl = form.querySelector('[data-status]');
    const camBox = form.querySelector('[data-cam-box]');
    const videoEl = form.querySelector('[data-video]');
    const setStatus = (msg) => { if (statusEl && statusEl.isConnected) statusEl.textContent = msg; };

    const lookupCode = async (code) => {
      stopCam();
      if (closed) return;
      setStatus(t('fit_scan_searching'));
      try {
        const prod = await Barcode.fetchProduct(code, I18n.getLang());
        if (closed || !form.isConnected) return;
        if (!prod) { setStatus(t('fit_scan_not_found')); return; }
        renderProductView(form, prod);
      } catch {
        setStatus(t('fit_scan_off_err'));
      }
    };

    const lookupQuery = async (raw) => {
      const q = String(raw || '').trim();
      if (!q) return;
      const digitsOnly = q.replace(/[\s-]+/g, '');
      if (/^\d{8,14}$/.test(digitsOnly)) {
        await lookupCode(digitsOnly);
        return;
      }
      stopCam();
      setStatus(t('fit_scan_searching'));
      try {
        const list = await Barcode.searchProducts(q, I18n.getLang());
        if (closed || !form.isConnected) return;
        if (!list.length) { setStatus(t('fit_scan_not_found')); return; }
        if (list.length === 1) renderProductView(form, list[0]);
        else renderResultsView(form, list);
      } catch {
        setStatus(t('fit_scan_off_err'));
      }
    };

    const onPhoto = async () => {
      const file = barcodeInput?.files?.[0];
      if (barcodeInput) barcodeInput.value = '';
      if (!file || closed) return;
      setStatus(t('fit_scan_searching'));
      try {
        const code = await Barcode.decodeFromBlob(file);
        if (!code) { setStatus(t('fit_scan_no_code')); return; }
        await lookupCode(code);
      } catch {
        setStatus(t('fit_scan_no_code'));
      }
    };
    if (barcodeInput) barcodeInput.addEventListener('change', onPhoto);

    form.querySelector('[data-photo-scan]').addEventListener('click', () => {
      if (barcodeInput) barcodeInput.click();
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!selectedProd) lookupQuery(form.query?.value);
    });

    Barcode.startLiveScanner(videoEl, {
      onCode: (code) => { lookupCode(code); },
      onError: () => {
        if (camBox && camBox.isConnected) camBox.hidden = true;
        setStatus(t('fit_scan_camera_err'));
      },
    }).then((handle) => {
      if (closed) handle.stop();
      else scanner = handle;
    });

    setSheetCleanup(() => {
      closed = true;
      stopCam();
      if (barcodeInput) barcodeInput.removeEventListener('change', onPhoto);
    });
  });
}

// ---------- Blätter (Sheets)
let sheetCleanup = null;
function setSheetCleanup(fn) {
  sheetCleanup = typeof fn === 'function' ? fn : null;
}
function runSheetCleanup() {
  if (!sheetCleanup) return;
  const fn = sheetCleanup;
  sheetCleanup = null;
  try { fn(); } catch { /* egal */ }
}
function openSheet(html, init) {
  closeSheet({ immediate: true });
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="sheet-bg" data-close></div><form class="sheet" role="dialog" aria-modal="true"><div class="sheet-handle" aria-hidden="true"><span></span></div>${html}</form>`;
  document.body.append(wrap);
  const sheet = wrap.querySelector('.sheet');
  const bg = wrap.querySelector('.sheet-bg');
  wrap.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', () => closeSheet()));

  // Runterwischen zum Schließen nur auf Griff/Titel oder wenn kein innerer Scroll-Bereich angefasst wurde
  const scrollableChild = (target) => {
    let el = target instanceof Element ? target : target?.parentElement;
    while (el && el !== sheet) {
      if (el.scrollHeight > el.clientHeight + 2) {
        const oy = getComputedStyle(el).overflowY;
        if (oy === 'auto' || oy === 'scroll') return true;
      }
      el = el.parentElement;
    }
    return false;
  };
  let startY = 0; let startX = 0; let startAt = 0; let canDrag = false; let dragging = false; let dy = 0; let onHandle = false;
  sheet.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    startY = e.touches[0].clientY;
    startX = e.touches[0].clientX;
    startAt = Date.now();
    onHandle = !!e.target.closest('.sheet-handle, .sheet-title, .sheet-sub');
    const inScrollChild = scrollableChild(e.target);
    canDrag = onHandle || (!inScrollChild && sheet.scrollTop <= 1);
    dragging = false;
    dy = 0;
  }, { passive: true });
  sheet.addEventListener('touchmove', (e) => {
    if (!canDrag || e.touches.length !== 1) return;
    if (!dragging && !onHandle && sheet.scrollTop > 1) {
      canDrag = false;
      return;
    }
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
  runSheetCleanup();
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
  openSheet(`<h2 class="sheet-title">${esc(t('new_title'))}</h2>
    <div class="btn-col">
      <button class="btn primary block" type="button" data-pick="photo">${icon.camera}${esc(t('btn_photo'))}</button>
      <button class="btn outline block" type="button" data-pick="link">${icon.link}${esc(t('btn_link'))}</button>
      <button class="btn outline block" type="button" data-pick="shared">${icon.download}${esc(t('btn_shared'))}</button>
      <button class="btn outline block" type="button" data-pick="text">${icon.text}${esc(t('btn_text'))}</button>
      <button class="btn outline block" type="button" data-pick="manual">${icon.edit}${esc(t('btn_manual'))}</button>
    </div>`, (f) => f.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pick]');
    if (!b) return;
    closeSheet();
    ({ photo: pickPhotos, link: openLinkSheet, shared: () => shareInput.click(), text: openTextSheet, manual: startManual })[b.dataset.pick]();
  }));
}
function openShareRecipeSheet(r) {
  openSheet(`<h2 class="sheet-title">${esc(t('share_sheet_title'))}</h2>
    <p class="sheet-sub">${esc(t('share_sheet_sub'))}</p>
    <div class="btn-col">
      ${Friends.reachable().map((f) => `<button class="btn outline block" type="button" data-friend="${esc(f.id)}">${avatar(f)}${esc(t('fr_send_to', { name: f.name }))}</button>`).join('')}
      <button class="btn primary block" type="button" data-sh="culina">${icon.share}${esc(t('share_culina_btn'))}</button>
      <button class="btn outline block" type="button" data-sh="text">${icon.text}${esc(t('share_text_btn'))}</button>
    </div>`, (f) => f.addEventListener('click', async (e) => {
    const to = e.target.closest('[data-friend]');
    if (to) {
      const friend = friendById(to.dataset.friend);
      closeSheet();
      if (friend) await sendToFriend(friend, 'recipe', r.id);
      return;
    }
    const b = e.target.closest('[data-sh]');
    if (!b) return;
    closeSheet();
    if (b.dataset.sh === 'culina') await shareRecipePackage(r);
    else share(r.title, recipeText(r));
  }));
}
// link: Screenshots zu einem Link, der sich nicht lesen ließ (der Link bleibt als Quelle)
let photoLink = '';
function pickPhotos(link = '') {
  if (!AI.hasKey()) { openKeySheet(() => pickPhotos(link)); return; }
  // Nach einem Fehlschlag mit den bisherigen Fotos weitermachen, damit man eins ergänzen kann
  const failed = job?.kind === 'photo' && route().page === 'neu' && job.status !== 'busy';
  collected = failed ? [...job.files] : [];
  photoLink = link || '';
  openCollectSheet();
}

// Fotos sammeln (Kamera mehrmals, Galerie), ordnen, dann alle zusammen lesen lassen
const MAX_PHOTOS = 6;
let collected = [];
let collectUrls = [];
function openCollectSheet() {
  openSheet(`<h2 class="sheet-title">${esc(t('collect_title'))}</h2>
    <p class="sheet-sub">${esc(t('collect_sub', { n: MAX_PHOTOS }))}</p>
    <div data-collect></div>`, (f) => {
    f.addEventListener('submit', (e) => e.preventDefault());
    f.addEventListener('click', (e) => {
      const b = e.target.closest('[data-c]');
      if (!b) return;
      const n = Number(b.dataset.n);
      const act = b.dataset.c;
      if (act === 'camera') cameraInput.click();
      else if (act === 'gallery') photoInput.click();
      else if (act === 'remove') { collected.splice(n, 1); drawCollected(); }
      else if (act === 'left' || act === 'right') {
        const m = act === 'left' ? n - 1 : n + 1;
        [collected[n], collected[m]] = [collected[m], collected[n]];
        drawCollected();
      } else if (act === 'read' && collected.length) {
        const files = collected;
        const link = photoLink;
        collected = [];
        photoLink = '';
        closeSheet();
        startJob('photo', link ? { files, link } : { files });
      }
    });
    drawCollected(f);
  });
}
function drawCollected(sheet = document.querySelector('.sheet-wrap:not([data-closing]) .sheet')) {
  const box = sheet?.querySelector('[data-collect]');
  if (!box) return;
  collectUrls.forEach((u) => URL.revokeObjectURL(u));
  collectUrls = collected.map((f) => URL.createObjectURL(f));
  const n = collected.length;
  const tool = (act, k, label, text, off = false) => `<button type="button" class="icon-btn" data-c="${act}" data-n="${k}" aria-label="${esc(label)}" ${off ? 'disabled' : ''}>${text}</button>`;
  box.innerHTML = `${n ? `<ol class="collect">${collectUrls.map((u, k) => `<li><img src="${esc(u)}" alt="${k + 1}"><span>${tool('left', k, t('collect_left'), '←', k === 0)}${tool('remove', k, t('collect_remove'), icon.close)}${tool('right', k, t('collect_right'), '→', k === n - 1)}</span></li>`).join('')}</ol>` : ''}
    <div class="row2">
      <button class="btn outline" type="button" data-c="camera" ${n >= MAX_PHOTOS ? 'disabled' : ''}>${icon.camera}${esc(t('collect_camera'))}</button>
      <button class="btn outline" type="button" data-c="gallery" ${n >= MAX_PHOTOS ? 'disabled' : ''}>${icon.image}${esc(t('collect_gallery'))}</button>
    </div>
    <div class="btn-col"><button class="btn primary block" type="button" data-c="read" ${n ? '' : 'disabled'}>${icon.sparkle}${esc(t('collect_read'))}${n ? ` (${n})` : ''}</button></div>`;
}
function addCollected(input) {
  const files = [...(input.files || [])];
  input.value = '';
  if (files.length > MAX_PHOTOS - collected.length) toast(t('collect_max', { n: MAX_PHOTOS }));
  collected.push(...files.slice(0, MAX_PHOTOS - collected.length));
  drawCollected();
}
function openLinkSheet(prefill = '') {
  openSheet(`<h2 class="sheet-title">${esc(t('link_sheet_title'))}</h2>
    <p class="sheet-sub">${esc(t('link_sheet_sub'))}</p>
    <label class="field"><span>${esc(t('link_field'))}</span><textarea name="u" rows="2" inputmode="url" enterkeyhint="go" placeholder="https://…" autocomplete="off" autocapitalize="off" spellcheck="false" required></textarea></label>
    <button class="link-btn sm" type="button" data-link-paste style="margin:-6px 0 8px">${esc(t('key_paste_btn'))}</button>
    <p class="sheet-sub" data-link-desc-hint>${esc(t('link_desc_hint'))}</p>
    <p class="sheet-sub">${esc(t('link_privacy'))}</p>
    <div class="sheet-actions"><button class="btn outline" type="button" data-close>${esc(t('btn_cancel'))}</button><button class="btn primary" type="submit">${esc(t('link_submit'))}</button></div>`, (f) => {
    if (typeof prefill === 'string' && prefill) f.u.value = prefill;
    setTimeout(AI.warmUp, 400); // während der Link eingefügt wird, erst nach dem Aufklappen
    // Kein automatisches Lesen der Zwischenablage: Das Fenster soll sofort ohne "Einsetzen"-Blase aufgehen.
    f.querySelector('[data-link-paste]').addEventListener('click', async () => {
      try {
        const txt = (await navigator.clipboard.readText()) || '';
        if (txt.trim()) f.u.value = txt.trim();
        if (AI.sortInput(f.u.value).link) f.u.blur();
      } catch { f.u.focus(); }
    });
    // Mehrzeilig, damit eingefügter Text seine Zeilen behält. Die Eingabetaste schickt trotzdem ab
    f.u.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); f.querySelector('[type=submit]').click(); } });
    f.u.addEventListener('paste', () => {
      setTimeout(() => {
        if (AI.sortInput(f.u.value).link) f.u.blur();
      }, 0);
    });
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const { link, text, links } = AI.sortInput(f.u.value);
      if (!link && !text) { toast(t('link_invalid')); return; }
      closeSheet();
      if (links) startLinks(links); else if (link) startJob('link', { link, extraText: text }); else startJob('text', { text });
    });
  });
}
function openTextSheet() {
  openSheet(`<h2 class="sheet-title">${esc(t('text_sheet_title'))}</h2>
    <p class="sheet-sub">${esc(t('text_sheet_sub'))}</p>
    <textarea name="t" rows="10" required></textarea>
    <div class="sheet-actions"><button class="btn outline" type="button" data-close>${esc(t('btn_cancel'))}</button><button class="btn primary" type="submit">${esc(t('link_submit'))}</button></div>`, (f) => {
    setTimeout(AI.warmUp, 400);
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const { link, text, source, links } = AI.sortInput(f.t.value, { textFirst: true });
      if (!link && !text) return;
      closeSheet();
      if (links) startLinks(links); else if (link) startJob('link', { link, extraText: text }); else startJob('text', source ? { text, source, link: source } : { text });
    });
  });
}
function openKeySheet(then) {
  const other = AI.otherKey();
  openSheet(`<h2 class="sheet-title">${esc(t('key_sheet_title'))}</h2>
    <p class="sheet-sub">${t('key_sheet_sub')}</p>
    ${other ? `<button class="btn confirm block sm" type="button" data-key-take style="margin-bottom:12px">${esc(t('set_key_take'))}</button>` : ''}
    <label class="field"><span>${esc(t('key_field'))}</span><input name="k" placeholder="AIza…" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" value="${esc(AI.getKey())}"></label>
    <button class="link-btn sm" type="button" data-key-paste style="margin:-6px 0 8px">${esc(t('key_paste_btn'))}</button>
    <p class="form-error" data-err></p>
    <div class="sheet-actions"><button class="btn outline" type="button" data-close>${esc(t('btn_cancel'))}</button><button class="btn primary" type="submit">${esc(t('key_submit'))}</button></div>`, (f) => {
    const err = f.querySelector('[data-err]');
    const btn = f.querySelector('[type=submit]');
    const verifyAndSave = async (raw) => {
      const cleaned = AI.cleanKey(raw);
      if (cleaned) f.k.value = cleaned;
      err.textContent = '';
      if (!cleaned) { err.textContent = t('key_empty_err'); return; }
      btn.disabled = true;
      btn.textContent = t('key_checking');
      try {
        const { key } = await AI.testKey(cleaned, {
          onStatus: (n, max) => { btn.textContent = t('key_activating', { n, max }); },
        });
        AI.setKey(key);
        closeSheet();
        toast(t('key_saved_toast'));
        render();
        then?.();
        syncLibraryToLanguage(I18n.getLang(), { silentIfEmpty: true });
      } catch (ex) {
        err.textContent = ex.message;
        btn.disabled = false;
        btn.textContent = t('key_submit');
      }
    };
    f.k.addEventListener('paste', () => {
      setTimeout(() => {
        const cleaned = AI.cleanKey(f.k.value);
        if (cleaned && cleaned !== f.k.value) f.k.value = cleaned;
      }, 0);
    });
    f.querySelector('[data-key-paste]')?.addEventListener('click', async () => {
      err.textContent = '';
      try {
        const clip = await navigator.clipboard?.readText?.();
        const cleaned = AI.cleanKey(clip);
        if (!cleaned) { err.textContent = t('key_clipboard_empty'); return; }
        f.k.value = cleaned;
      } catch {
        f.k.focus();
      }
    });
    f.querySelector('[data-key-take]')?.addEventListener('click', () => verifyAndSave(other));
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      verifyAndSave(f.k.value);
    });
  });
}
function openPagesSheet(r) {
  openSheet(`<h2 class="sheet-title">${esc(t('orig_title'))}</h2><div class="orig" data-pages><p class="muted">${esc(t('loading'))}</p></div>
    <div class="sheet-actions"><button class="btn primary" type="button" data-close>${esc(t('btn_close'))}</button></div>`, async (f) => {
    const box = f.querySelector('[data-pages]');
    const blobs = await Promise.all((r.source?.pageIds || []).map((id) => DB.getPhoto(id)));
    box.innerHTML = blobs.filter(Boolean).map((b, k) => `<img src="${esc(Img.urlFor(r.source.pageIds[k], b))}" alt="${k + 1}">`).join('');
  });
}

function openSingleFilterSheet({ part = 'cat', list = recipes, qText = '', cat = 'all', cuisine = 'all', sort = 'newest', onPick }) {
  const chipHtml = (id, label, n, active) => `<button class="fchip${n === 0 ? ' is-zero' : ''}" type="button" data-pick="${esc(id)}" aria-pressed="${active}">${esc(label)}${n != null ? ` <small>${n}</small>` : ''}</button>`;

  if (part === 'sort') {
    openSheet(`
      <h2 class="sheet-title">${esc(t('filter_sort_title'))}</h2>
      <div class="sort-list">
        ${Catalog.SORTS.map((x) => `<button class="sort-opt" type="button" data-pick="${x.id}" aria-pressed="${sort === x.id}">
          <span>${esc(I18n.sortLabel(x.id))}</span>${sort === x.id ? icon.check : ''}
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
      <h2 class="sheet-title">${esc(t('filter_cuisine_title'))}</h2>
      <div class="chip-wrap">
        ${chipHtml('all', t('filter_all_cuisines'), baseList.length, cuisine === 'all')}
        ${Catalog.CUISINES.map((x) => chipHtml(x.id, I18n.cuiLabel(x.id), cuiCounts[x.id] || 0, cuisine === x.id)).join('')}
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
    <h2 class="sheet-title">${esc(t('filter_cat_title'))}</h2>
    <div class="chip-wrap">
      ${chipHtml('all', t('filter_all'), baseList.length, cat === 'all')}
      ${Catalog.CATEGORIES.map((x) => chipHtml(x.id, I18n.catLabel(x.id), catCounts[x.id] || 0, cat === x.id)).join('')}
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
    toast(t('auto_books_need_recipes'));
    return;
  }
  const hasNew = suggestions.some((s) => !s.exists);
  const byCat = suggestions.filter((s) => s.kind === 'category');
  const byCui = suggestions.filter((s) => s.kind === 'cuisine');
  const row = (s) => {
    const th = Books.themeById(s.theme);
    return `<label class="pick-row${s.exists ? ' is-done' : ''}">
      <input type="checkbox" name="key" value="${esc(s.key)}" ${s.exists ? 'disabled' : ''}>
      <span class="pick-book" data-theme="${esc(th.id)}" style="--b-bg:${th.bg};--b-dark:${th.dark};--b-trim:${th.trim}"></span>
      <span class="pick-txt"><b>${esc(s.title)}</b><span>${esc(pl(s.count, 'recipe'))}${s.exists ? ` · ${esc(t('auto_books_exists'))}` : ''}</span></span>
    </label>`;
  };
  openSheet(`<h2 class="sheet-title">${esc(t('auto_books_title'))}</h2>
    <p class="sheet-sub">${esc(t('auto_books_sub'))}</p>
    ${hasNew ? `<div class="pick-bar"><button class="link-btn sm" type="button" data-toggle-all>${esc(t('auto_books_select_all'))}</button></div>` : ''}
    <div class="pick-list">
      ${byCat.length ? `<span class="pick-grp">${esc(t('auto_books_grp_cat'))}</span>${byCat.map(row).join('')}` : ''}
      ${byCui.length ? `<span class="pick-grp">${esc(t('auto_books_grp_cui'))}</span>${byCui.map(row).join('')}` : ''}
    </div>
    <div class="sheet-actions">
      <button class="btn outline" type="button" data-close>${esc(t('btn_cancel'))}</button>
      <button class="btn primary" type="submit" disabled>${esc(t('auto_books_submit'))}</button>
    </div>`, (f) => {
    const submitBtn = f.querySelector('button[type="submit"]');
    const toggleBtn = f.querySelector('[data-toggle-all]');
    const boxes = [...f.querySelectorAll('input[name="key"]:not(:disabled)')];
    const syncAutoSubmit = () => {
      const checked = boxes.filter((b) => b.checked).length;
      if (submitBtn) {
        submitBtn.disabled = checked === 0;
        submitBtn.textContent = checked > 0 ? `${t('auto_books_submit')} (${checked})` : t('auto_books_submit');
      }
      if (toggleBtn) {
        const allOn = boxes.length > 0 && checked === boxes.length;
        toggleBtn.textContent = allOn ? t('auto_books_select_none') : t('auto_books_select_all');
      }
    };
    f.addEventListener('change', syncAutoSubmit);
    toggleBtn?.addEventListener('click', () => {
      const allOn = boxes.length > 0 && boxes.every((b) => b.checked);
      boxes.forEach((b) => { b.checked = !allOn; });
      syncAutoSubmit();
    });
    syncAutoSubmit();
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const chosen = [...f.querySelectorAll('input[name="key"]:checked')].map((i) => i.value);
      if (!chosen.length) return;
      const res = Books.createAutoBooks(chosen, recipes, uuid);
      closeSheet();
      if (res.added.length) {
        pulledBookId = '';
        toast(t('auto_books_added', { count: pl(res.added.length, 'book') }));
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
  let coverStyle = existing?.coverStyle === 'art' ? 'art' : 'framed';
  const chosenIds = new Set(existing?.recipeIds || []);
  const excludedCount = (existing?.excludedIds || []).length;
  openSheet(`<h2 class="sheet-title">${esc(existing ? t('book_edit_title') : t('book_new_title'))}</h2>
    <label class="field"><span>${esc(t('book_field_title'))}</span><input name="title" value="${esc(existing ? Books.displayTitle(existing) : '')}" placeholder="${esc(t('book_field_title_ph'))}" required></label>
    <label class="field"><span>${esc(t('book_field_sub'))}</span><input name="subtitle" value="${esc(existing ? Books.displaySubtitle(existing) : '')}" placeholder="${esc(t('book_field_sub_ph'))}"></label>
    <div class="field"><span>${esc(t('book_field_color'))}</span>
      <div class="design-grid">${Books.BOOK_THEMES.map((th) => `<button class="design-opt" type="button" data-sw="${th.id}" data-theme="${th.id}" style="--b-bg:${th.bg};--b-dark:${th.dark};--b-trim:${th.trim}" aria-pressed="${th.id === themeId}">
        <span class="design-thumb"><span class="design-spine"></span></span>
        <span class="design-name">${esc(I18n.themeLabel(th.id))}</span>
      </button>`).join('')}</div>
    </div>
    <div class="field"><span>${esc(t('book_field_cover_style'))}</span>
      <div class="seg full">
        <button type="button" data-cstyle="framed" aria-pressed="${coverStyle === 'framed'}">${esc(t('book_cover_framed'))}</button>
        <button type="button" data-cstyle="art" aria-pressed="${coverStyle === 'art'}">${esc(t('book_cover_art'))}</button>
      </div>
    </div>
    <div class="field"><span>${esc(t('book_field_mode'))}</span>
      <div class="seg tri">
        <button type="button" data-bmode="manual" aria-pressed="${bmode === 'manual'}">${esc(t('book_mode_manual'))}</button>
        <button type="button" data-bmode="cat" aria-pressed="${bmode === 'cat'}">${esc(t('book_mode_cat'))}</button>
        <button type="button" data-bmode="cuisine" aria-pressed="${bmode === 'cuisine'}">${esc(t('book_mode_cuisine'))}</button>
      </div>
    </div>
    <div data-bcat ${bmode === 'cat' ? '' : 'hidden'}>
      <label class="field"><span>${esc(t('book_field_cat'))}</span><select name="category">${Catalog.CATEGORIES.map((c) => `<option value="${c.id}" ${c.id === cat ? 'selected' : ''}>${esc(I18n.catLabel(c.id))}</option>`).join('')}</select></label>
    </div>
    <div data-bcui ${bmode === 'cuisine' ? '' : 'hidden'}>
      <label class="field"><span>${esc(t('book_field_cuisine'))}</span><select name="cuisine">${Catalog.CUISINES.map((c) => `<option value="${c.id}" ${c.id === cui ? 'selected' : ''}>${esc(I18n.cuiLabel(c.id))}</option>`).join('')}</select></label>
    </div>
    ${excludedCount ? `<button class="btn outline sm block" type="button" data-brestore style="margin-bottom:12px">${esc(t('book_restore_excluded', { n: excludedCount }))}</button>` : ''}
    <div data-bmanual ${bmode === 'manual' ? '' : 'hidden'}>
      <p class="sheet-sub" style="margin-bottom:8px">${esc(t('book_pick_recipes'))}</p>
      <div class="pick-list compact">
        ${recipes.length ? recipes.map((r) => `<label class="pick-row">
          <input type="checkbox" name="rid" value="${esc(r.id)}" ${chosenIds.has(r.id) ? 'checked' : ''}>
          <span class="pick-txt"><b>${esc(r.title)}</b><span>${esc(Catalog.categoryById(Catalog.primaryCategory(r))?.label || Catalog.cuisineById(Catalog.primaryCuisine(r))?.label || t('recipe_fallback'))}</span></span>
        </label>`).join('') : `<p class="muted small">${esc(t('book_no_recipes_saved'))}</p>`}
      </div>
    </div>
    <div class="sheet-actions">
      <button class="btn outline" type="button" data-close>${esc(t('btn_cancel'))}</button>
      <button class="btn primary" type="submit">${esc(t('btn_save'))}</button>
    </div>
    ${existing ? `<button class="link-btn danger block" type="button" data-bdel style="margin-top:12px">${icon.trash}${esc(t('book_delete'))}</button>` : ''}`, (f) => {
    f.addEventListener('click', (e) => {
      const sw = e.target.closest('[data-sw]');
      if (sw) {
        themeId = sw.dataset.sw;
        f.querySelectorAll('[data-sw]').forEach((b) => b.setAttribute('aria-pressed', String(b === sw)));
      }
      const cs = e.target.closest('[data-cstyle]');
      if (cs) {
        coverStyle = cs.dataset.cstyle;
        f.querySelectorAll('[data-cstyle]').forEach((b) => b.setAttribute('aria-pressed', String(b === cs)));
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
    f.querySelector('[data-brestore]')?.addEventListener('click', (ev) => {
      Books.restoreAllExcludedInBook(existing.id);
      ev.currentTarget.remove();
      toast(t('book_restored_toast'));
      render();
    });
    f.querySelector('[data-bdel]')?.addEventListener('click', () => {
      confirmDeleteBook(existing, { closeSheetFirst: true });
    });
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = f.title.value.trim();
      if (!title) return;
      const rids = [...f.querySelectorAll('input[name="rid"]:checked')].map((i) => i.value);
      const savedId = existing?.id || uuid();
      const subtitle = f.subtitle.value.trim();
      const keptAutoTitle = existing && bmode !== 'manual' && !existing.customTitle && title === Books.displayTitle(existing);
      const textChanged = !existing || title !== Books.displayTitle(existing) || subtitle !== Books.displaySubtitle(existing);
      const freshExisting = existing ? Books.bookById(existing.id) : null;
      const keptExcluded = (freshExisting?.excludedIds || []).filter((id) => bmode === 'manual' ? !rids.includes(id) : true);
      Books.upsertBook({
        id: savedId,
        title,
        subtitle,
        customTitle: bmode === 'manual' ? true : !keptAutoTitle,
        theme: themeId,
        coverStyle,
        mode: bmode === 'manual' ? 'manual' : 'auto',
        category: bmode === 'cat' ? f.category.value : '',
        cuisine: bmode === 'cuisine' ? f.cuisine.value : '',
        recipeIds: rids,
        excludedIds: keptExcluded,
        createdAt: existing?.createdAt,
        textLang: bmode === 'manual' || !keptAutoTitle ? (textChanged ? I18n.getLang() : (existing?.textLang || I18n.getLang())) : undefined,
        i18n: bmode === 'manual' || !keptAutoTitle ? (textChanged ? undefined : existing?.i18n) : undefined,
      });
      closeSheet();
      toast(existing ? t('book_saved_toast') : t('book_created_toast'));
      render();
    });
  });
}

function confirmDeleteBook(book, { closeSheetFirst = false } = {}) {
  if (!book) return;
  if (!confirm(t('book_delete_confirm', { title: Books.displayTitle(book) }))) return;
  Books.deleteBook(book.id);
  if (pulledBookId === book.id) pulledBookId = '';
  bookState.delete(book.id);
  if (closeSheetFirst) closeSheet();
  if (route().page === 'buch') location.hash = '#/regal';
  else render();
  toast(t('book_deleted_toast'));
}

// ---------- Nach dem Zeichnen
// Rezeptbild in seinem eigenen Format zeigen (zwischen 4:5 hochkant und 16:9), damit nichts vom
// Gericht abgeschnitten wird
const heroAspect = (a) => Math.min(16 / 9, Math.max(4 / 5, Number(a) || 1.18)).toFixed(3);
function fitHeroImage() {
  const im = document.querySelector('[data-hero-img]');
  if (!im) return;
  const apply = () => { if (im.naturalWidth && im.naturalHeight) im.closest('.hero').style.aspectRatio = heroAspect(im.naturalWidth / im.naturalHeight); };
  if (im.complete) apply(); else im.addEventListener('load', apply, { once: true });
}
function afterRender(page) {
  cookAfterRender(page);
  if (page === 'r') fitHeroImage();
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
    const text = f.t.value.trim();
    if (!text) return;
    const i = parseIngredient(text);
    const item = i.amount && i.name ? { amount: i.amountMax || i.amount, unit: i.unit, name: [i.name, i.note].filter(Boolean).join(', ') } : { amount: 0, unit: '', name: text };
    setShopping([...shopping(), { id: uuid(), ...item, from: [], done: false }]);
    render();
    document.querySelector('[data-form="shop-add"] input')?.focus();
  } else if (f.dataset.form === 'edit') {
    const r = byId(f.dataset.id);
    if (!r) return;
    const num = (v) => Math.max(0, parseInt(v, 10) || 0);
    const el = f.elements;
    // Unveränderte Zutatenzeilen behalten Gruppe und Mengen je Personenzahl
    const keepColumns = num(el.servings.value) === r.servings;
    const before = new Map();
    for (const i of r.ingredients || []) {
      const { amounts, ...rest } = i;
      const key = editLine(r, i).trim();
      before.set(key, [...(before.get(key) || []), keepColumns && amounts ? { ...rest, amounts } : rest]);
    }
    const editedContent = ['ingredients', 'steps'].some(name => el[name].value.trim() !== el[name].defaultValue.trim());
    if (!keepColumns) { delete r.servingOptions; delete r.servingsGuess; }
    if (editedContent) { r.problem = ''; delete r.noAi; } // Der Hinweis galt der eingelesenen Fassung
    delete r.aiTodo; // Was du selbst änderst, überschreibt die KI nicht von allein
    const lines = (name) => el[name].value.split('\n').map((l) => l.trim()).filter(Boolean);
    for (const [name, value] of [['yield', el.yield.value.trim()], ['tips', lines('tips')]]) if (value.length) r[name] = value; else delete r[name];
    Object.assign(r, {
      title: el.title.value.trim() || r.title,
      description: el.description.value.trim(),
      servings: num(el.servings.value),
      totalMinutes: num(el.totalMinutes.value),
      cuisine: el.cuisine ? el.cuisine.value : (r.cuisine || ''),
      // Kategorien nur festschreiben, wenn sie von Hand geändert wurden
      categories: (() => {
        const picked = [...f.querySelectorAll('input[name="cat"]:checked')].map((x) => x.value);
        const auto = Catalog.classifyRecipe(r);
        const same = picked.length === auto.length && picked.every((x) => auto.includes(x));
        if (!same) r.catsByHand = true;
        return same ? (r.categories || []) : picked;
      })(),
      ingredients: readIngredientLines(el.ingredients.value, before),
      steps: lines('steps').map((text) => r.steps?.find((x) => x.text === text) || { text, minutes: Kochen.parseMinutes(text) }),
      textLang: I18n.getLang(),
      isNew: false,
    });
    if (editedContent && (r.incomplete || AI.isTikTokUrl(r.source?.url))) r.incomplete = missingRecipeParts(r);
    delete r.i18n;
    await DB.putRecipe(r);
    portions.delete(r.id);
    location.hash = `#/r/${r.id}`;
  } else if (f.dataset.form === 'manual') {
    await saveManual(f);
  } else if (f.dataset.form === 'paste') {
    const t = f.t.value.trim();
    if (!t || !job) return;
    startJob('text', { text: t, source: job.link, link: job.link });
  }
});

document.addEventListener('change', async (e) => {
  if (e.target.matches?.('[data-act="model"]')) { AI.setModel(e.target.value); toast(t('model_saved_toast')); }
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
    case 'random': openRandomSheet(); break;
    case 'random-open': closeSheet(); location.hash = `#/r/${el.dataset.id}`; break;
    case 'add-manual': startManual(); break;
    case 'manual-photo': readManualForm(document.querySelector('[data-form="manual"]')); manualInput.click(); break;
    case 'manual-rm': {
      readManualForm(document.querySelector('[data-form="manual"]'));
      const [gone] = manual.photos.splice(Number(el.dataset.k), 1);
      if (gone) URL.revokeObjectURL(gone.url);
      render();
      break;
    }
    case 'cook-prev': cookGo(-1); break;
    case 'cook-next': cookGo(1); break;
    case 'cook-timer': {
      const key = `${cook.id}:${cook.i}`;
      const st = byId(cook.id)?.steps?.[cook.i];
      const tm = cookTimers.get(key) || { total: (Kochen.stepMinutes(st, st && stepText(st, columnOf(byId(cook.id), portions.get(cook.id) || byId(cook.id).servings || 0))) || 1) * 60, end: 0, left: 0, done: false };
      if (!cookTimers.has(key)) tm.left = tm.total;
      try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume?.(); } catch { /* ohne Ton */ }
      if (tm.done) { tm.done = false; tm.left = tm.total; tm.end = Date.now() + tm.left * 1000; }
      else if (tm.end) { tm.left = Kochen.timerLeft(tm); tm.end = 0; }
      else tm.end = Date.now() + (tm.left || tm.total) * 1000;
      cookTimers.set(key, tm);
      render();
      break;
    }
    case 'cook-timer-reset': {
      const key = `${cook.id}:${cook.i}`;
      const tm = cookTimers.get(key);
      if (tm) { tm.end = 0; tm.left = tm.total; tm.done = false; }
      render();
      break;
    }
    case 'tour': Tour.start(tourHooks()); break;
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
    case 'book-delete': {
      const b = Books.bookById(el.dataset.id || arg);
      if (b) confirmDeleteBook(b);
      break;
    }
    case 'book-remove-recipe': {
      const bid = el.dataset.id || arg;
      const rid = el.dataset.rid;
      const b = Books.bookById(bid);
      const r = byId(rid);
      if (!b || !rid) break;
      const wasManual = (b.recipeIds || []).includes(rid);
      const prevSt = getBookState(bid);
      Books.removeRecipeFromBook(bid, rid);
      const updated = Books.bookById(bid);
      const remaining = updated ? Books.recipesForBook(updated, recipes).length : 0;
      if (prevSt.page > remaining) prevSt.page = remaining;
      render();
      toast(t('book_page_removed_toast', { title: r?.title || t('recipe_fallback') }), {
        label: t('btn_undo'),
        run: () => {
          Books.restoreRecipeInBook(bid, rid, { wasManual });
          render();
        },
      }, 6000);
      break;
    }
    case 'book-share': {
      const b = Books.bookById(el.dataset.id || arg);
      if (b) await shareBookPackage(b);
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
    case 'add-photo': pickPhotos(job?.kind === 'photo' && route().page === 'neu' ? job.link : ''); break;
    case 'job-shot': if (job) pickPhotos(job.link); break;
    case 'add-link': openLinkSheet(); break;
    case 'add-shared': shareInput.click(); break;
    case 'add-text': openTextSheet(); break;
    case 'job-cancel':
    case 'job-bg':
      if (job?.status === 'busy') {
        job = null;
        location.hash = '#/';
        toast(t('job_bg_toast'));
      } else {
        discardJob(job);
        location.hash = '#/';
      }
      break;
    case 'job-abort': discardJob(job); location.hash = '#/'; break;
    case 'job-retry': if (job) startJob(job.kind, { files: job.files, file: job.file, link: job.link, keepId: job.keepId, extraText: job.extraText, text: job.text, source: job.source, pkg: job.pkg, onSaved: job.onSaved }); break;
    case 'job-keep':
      if (!canKeep(job)) break;
      el.disabled = true;
      try { await keepForLater(job); } catch (ex) { el.disabled = false; toast(ex.message || t('err_unknown'), null, 6000); }
      break;
    case 'seen': if (r) { r.isNew = false; await DB.putRecipe(r); render(); } break;
    case 'por': case 'por-set': {
      if (!r) break;
      const stepper = act === 'por';
      const value = Number(stepper ? el.dataset.d : el.dataset.v);
      portions.set(r.id, stepper ? Math.max(1, (portions.get(r.id) || r.servings) + value) : value);
      const hadFocus = el === document.activeElement;
      render();
      if (hadFocus) {
        const detail = app.querySelector('.recipe-details[open]');
        const selector = stepper ? `[data-act="por"][data-d="${value}"]:enabled` : `[data-act="por-set"][data-v="${value}"]`;
        (detail?.querySelector(selector) || detail?.querySelector('[data-act="por"]:enabled'))?.focus({ preventScroll: true });
      }
      break;
    }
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
      const n = addToShopping(r, portions.get(r.id) || r.servings, haveIngr.get(r.id) || new Set());
      toast(n ? t('added_to_list', { count: pl(n, 'ingr') }) : t('all_checked_toast'), n ? { label: t('btn_view'), run: () => { location.hash = '#/einkauf'; } } : null);
      break;
    }
    case 'pages': if (r) openPagesSheet(r); break;
    case 'own-photo': ownInput.click(); break;
    case 'rotate-image': {
      if (!r?.imageId) break;
      el.disabled = true; // Doppeltipp: erst fertig drehen
      try {
        const blob = photos.get(r.imageId) || await DB.getPhoto(r.imageId);
        await storeDishImage(r, await Img.shrink(blob, DISH_MAX, null, DISH_Q, 90), { credit: r.imageCredit, ai: r.imageAi, why: r.imageWhy });
        await DB.putRecipe(r);
      } catch (ex) { toast(ex.message); }
      render();
      break;
    }
    case 'shot-image': if (r) { if (!AI.hasKey()) { openKeySheet(); break; } pickScreenshot(r); } break;
    case 'other-cover': {
      if (!r || coverBusy.has(r.id)) break;
      if (!AI.hasKey()) { openKeySheet(); break; }
      coverBusy.add(r.id);
      render();
      let covers = [];
      let failed = false;
      try { covers = await Cover.coverChoices(await sourcePhotos(r), r); } catch { failed = true; }
      coverBusy.delete(r.id);
      if (route().page !== 'r' || route().arg !== r.id) break;
      render();
      openCoverPicker(r, covers, { failed });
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
      el.innerHTML = `${icon.sparkle}${esc(t('nutr_busy'))}`;
      try {
        const { nutrition } = await AI.estimateNutrition(r);
        r.nutrition = nutrition;
        const curL = I18n.getLang();
        if (r.i18n?.[curL]) r.i18n[curL].nutritionNote = nutrition.note || '';
        await DB.putRecipe(r);
        toast(t('nutr_done'));
      } catch (ex) { toast(ex.message || t('nutr_err'), null, 6000); }
      render();
      break;
    }
    case 'translate-recipe': {
      if (!r) break;
      if (!AI.hasKey()) { openKeySheet(); break; }
      el.disabled = true;
      el.innerHTML = `${icon.sparkle}${esc(t('translate_busy'))}`;
      try {
        const { recipe: tr } = await AI.translateRecipe(r, I18n.getLang());
        Object.assign(r, tr);
        await DB.putRecipe(r);
        toast(t('translate_done'));
      } catch (ex) { toast(ex.message || t('translate_err'), null, 6000); }
      render();
      break;
    }
    case 'finish-ai': { // Beim Einlesen war die KI nicht erreichbar
      if (!r || finishing.has(r.id)) break;
      if (!AI.hasKey()) { openKeySheet(); break; }
      if (isKept(r) && !r.source?.pageIds?.length) { startJob('link', { link: r.source.url, keepId: r.id }); break; }
      finishing.add(r.id);
      render();
      try {
        await finishWithAi(r);
      } catch (ex) { toast(ex.message, null, 6000); }
      finishing.delete(r.id);
      if (route().page === 'r' && route().arg === r.id) render();
      break;
    }
    case 'share-recipe': if (r) openShareRecipeSheet(r); break;
    case 'delete': {
      if (!r || !confirm(t('delete_recipe_confirm', { title: r.title }))) break;
      await DB.deleteRecipe(r.id);
      // Mit Konto liegt das Rezept noch 30 Tage im Papierkorb, so lange bleiben auch die Fotos
      for (const id of [r.imageId, ...(r.source?.pageIds || [])].filter(Boolean)) { if (!Account.signedIn()) await DB.deletePhoto(id); Img.forget(id); photos.delete(id); }
      await loadAll();
      location.hash = '#/';
      toast(t('recipe_deleted_toast'));
      break;
    }
    case 'shop-toggle': {
      const list = shopping();
      const x = list.find((y) => y.id === el.dataset.id);
      if (x) { x.done = !x.done; setShopping(list); render(); }
      break;
    }
    case 'shop-clear-done': setShopping(shopping().filter((x) => !x.done)); render(); break;
    case 'shop-clear': if (confirm(t('shop_clear_confirm'))) { setShopping([]); render(); } break;
    case 'shop-share': share(t('shop_title'), shoppingText()); break;
    case 'toggle-set-lang': setLangOpen = !setLangOpen; render(); break;
    case 'toggle-set-ai': setAiOpen = !setAiOpen; render(); break;
    case 'open-privacy': openPrivacySheet(); break;
    case 'set-lang': {
      setLangOpen = false;
      const nextLang = I18n.setLang(el.dataset.lang);
      render();
      syncLibraryToLanguage(nextLang);
      break;
    }
    case 'acc-create': openAccountSheet('create'); break;
    case 'acc-later': ls.set('culina.accLater', true); render(); toast(t('acc_later_toast')); break;
    case 'acc-signin': openAccountSheet('signin'); break;
    case 'acc-sync': accountDo(() => Account.syncNow(), () => render()); break;
    case 'acc-hold': openHoldSheet(); break;
    case 'acc-password': openPasswordSheet(); break;
    case 'acc-seal': openSealSheet(); break;
    case 'acc-signout': openSignOutSheet(); break;
    case 'acc-delete': openDeleteAccountSheet(); break;
    case 'acc-restore': accountDo(() => Account.restore(el.dataset.id), () => { trashList = trashList.filter((x) => x.key !== el.dataset.id); toast(t('acc_restored', { title: el.dataset.title })); render(); }); break;
    case 'set-appearance': setAppearance(el.dataset.mode); render(); break;
    case 'fr-invite': openInviteSheet(); break;
    case 'fr-enter': openCodeSheet(); break;
    case 'fr-accept': friendsDo(() => Friends.accept(el.dataset.id), () => render()); break;
    case 'fr-decline': friendsDo(() => Friends.decline(el.dataset.id), () => render()); break;
    case 'fr-open': openPackSheet(el.dataset.id); break;
    case 'fr-pick-recipe': openPickSheet(el.dataset.id, 'recipe'); break;
    case 'fr-pick-book': openPickSheet(el.dataset.id, 'book'); break;
    case 'fr-manage': openManageSheet(el.dataset.id); break;
    case 'fr-take-back': friendsDo(() => Friends.takeBack(), () => render()); break;
    case 'fr-drop': friendsDo(() => Friends.remove(el.dataset.id), () => { location.hash = '#/freunde'; render(); }); break;
    case 'fr-settings': openFriendSettings(); break;
    case 'fr-withdraw': friendsDo(() => Friends.withdraw(el.dataset.id), () => render()); break;
    case 'key': openKeySheet(); break;
    case 'key-take': AI.setKey(AI.otherKey()); toast(t('key_taken_toast')); render(); break;
    case 'export': exportBackup(); break;
    case 'import': importInput.click(); break;
    case 'fit-log-open': {
      const rec = byId(el.dataset.id);
      if (rec) openFitLogSheet(rec, Tracker.todayKey());
      break;
    }
    case 'fit-quick-log': {
      const rec = byId(el.dataset.id);
      if (rec) openFitLogSheet(rec, fitDate);
      break;
    }
    case 'fit-barcode': openFitBarcodeSheet(fitDate); break;
    case 'fit-quick': openFitQuickSheet(fitDate); break;
    case 'fit-goals': openFitGoalSheet(); break;
    case 'fit-water': Tracker.addWater(fitDate, Number(el.dataset.ml)); render(); break;
    case 'fit-water-custom': {
      const n = Number(String(document.getElementById('water-input')?.value || '').replace(',', '.'));
      if (n >= 1 && n <= 3000) { Tracker.addWater(fitDate, Math.round(n)); render(); } else toast(t('fit_water_range'));
      break;
    }
    case 'fit-water-undo': Tracker.removeLastWater(fitDate); render(); break;
    case 'fit-wipe':
      if (confirm(t('fit_wipe_confirm'))) {
        Tracker.clearAll();
        fitDate = Tracker.todayKey();
        render();
        toast(t('fit_wiped'));
      }
      break;
    case 'fit-pick-day':
      if (Tracker.isValidDateKey(el.dataset.day)) { fitDate = el.dataset.day; render(); }
      break;
    case 'fit-prev-day': fitDate = Tracker.shiftDateKey(fitDate, -1); render(); break;
    case 'fit-next-day': fitDate = Tracker.shiftDateKey(fitDate, 1); render(); break;
    case 'fit-today': fitDate = Tracker.todayKey(); render(); break;
    case 'fit-del-entry': {
      const removed = Tracker.removeEntry(fitDate, el.dataset.id);
      if (removed) {
        const day = fitDate;
        toast(t('fit_log_removed'), { label: t('fit_undo'), run: () => { Tracker.restoreEntry(day, removed); render(); } }, 5000);
        render();
      }
      break;
    }
    default: break;
  }
});

async function share(title, text) {
  try {
    if (navigator.share) { await navigator.share({ title, text }); return; }
    await navigator.clipboard.writeText(text);
    toast(t('copied_toast'));
  } catch { /* abgebrochen */ }
}

// ---------- Konto und Sicherung
const ACC_ERRORS = ['net', 'full', 'login', 'in_use', 'email', 'weak', 'wrong', 'many', 'changed', 'choose', 'too_big'];
const accError = (code) => t(`acc_err_${ACC_ERRORS.includes(code) ? code : 'error'}`);
let accountBusy = false;
async function accountDo(fn, done, onError = (msg) => toast(msg, null, 6000)) {
  if (accountBusy) return;
  accountBusy = true;
  const slow = setTimeout(() => toast(t('fr_busy'), null, 120000), 400);
  let after = null;
  try { const res = await fn(); after = () => done?.(res); } catch (ex) { after = () => onError(accError(ex.message), ex.message); }
  clearTimeout(slow);
  hideToast();
  accountBusy = false;
  after();
}

// Zeile „Alles gesichert“, auch mit Fortschritt oder Hinweis
const fmtWhen = (ms) => {
  const d = new Date(ms);
  const time = d.toLocaleTimeString(I18n.locale(), { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${fmtDate(d.toISOString())}, ${time}`;
};
function accountStatus() {
  const a = Account.info();
  const p = Account.getProgress();
  if (p) return { ok: true, busy: true, p, title: t(p.phase === 'down' ? 'acc_loading' : 'acc_saving'), sub: p.total ? t('acc_of', p) : String(p.done) };
  if (a.hold) return { ok: false, title: t('acc_waiting'), sub: t('acc_hold_title') };
  if (a.problem) return { ok: false, title: t(a.problem === 'login' ? 'acc_again_title' : 'acc_waiting'), sub: accError(a.problem) };
  if (!a.lastOk) return { ok: true, busy: true, title: t('acc_saving'), sub: '' };
  return { ok: true, title: t('acc_ok'), sub: t('acc_ok_at', { time: fmtWhen(a.lastOk) }) };
}
const accRow = (cls, ic, title, sub, act = '') => `<${act ? `button type="button" data-act="${act}"` : 'div'} class="set-row${act ? '' : ' is-static'}"><span class="set-row-l"><span class="set-icon ${cls}">${icon[ic]}</span><span class="set-row-txt"><b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</span></span>${act ? icon.next : ''}</${act ? 'button' : 'div'}>`;
const setGroup = (title, inner) => `<section class="set-group"><h2 class="set-grp-lbl">${esc(title)}</h2><div class="set-card">${inner}</div></section>`;

function accountGroupHtml() {
  const a = Account.info();
  if (!a?.uid) {
    return setGroup(t('acc_grp'), `${accRow('accent', 'shield', t('acc_off_title'), t('acc_off_text'))}
      <div class="set-btn-row"><button class="btn primary sm" type="button" data-act="acc-create">${esc(t('acc_create'))}</button><button class="btn outline sm" type="button" data-act="acc-signin">${esc(t('acc_signin'))}</button></div>`);
  }
  const s = accountStatus();
  return setGroup(t('acc_grp'), `<a class="set-row" href="#/konto"><span class="set-row-l"><span class="set-icon herb">${icon.shield}</span><span class="set-row-txt"><b class="acc-mail">${esc(a.email)}</b><span class="set-status"><i class="set-dot ${s.ok ? 'is-ok' : 'is-warn'}" aria-hidden="true"></i>${esc([s.title, s.busy ? s.sub : ''].filter(Boolean).join(' '))}</span></span></span>${icon.next}</a>`);
}
const lockedNote = () => `<div class="req"><b>${esc(t('acc_locked_title'))}</b><p class="small">${esc(t('acc_locked_text'))}</p></div>`;
const sealNote = () => `<div class="req"><b>${esc(t('acc_seal_title'))}</b><p class="small">${esc(t('acc_seal_text'))}</p><button class="btn outline block" type="button" data-act="acc-seal">${esc(t('acc_seal_do'))}</button></div>`;
function viewAccount() {
  const a = Account.info();
  if (!a?.uid) { location.replace('#/einstellungen'); return null; }
  document.title = `${t('acc_grp')} · Cultor Culina`;
  const s = accountStatus();
  const note = (title, text, act, label) => `<div class="req"><b>${esc(title)}</b><p class="small">${esc(text)}</p><button class="btn outline block" type="button" data-act="${act}">${esc(label)}</button></div>`;
  const notes = [
    a.problem === 'login' ? note(t('acc_again_title'), t('acc_again_text'), 'acc-signin', t('acc_signin')) : '',
    a.hold ? note(t('acc_hold_title'), t('acc_hold_sub'), 'acc-hold', t('acc_choose')) : '',
    Account.needsPassword() ? sealNote() : '',
    a.locked ? lockedNote() : '',
  ].join('');
  const deleted = Account.trashCount();
  return `<div class="top-bar"><a class="glass-btn" href="#/einstellungen" aria-label="${esc(t('book_prev'))}">${icon.back}</a></div>
    <h1 class="display small">${esc(t('acc_grp'))}</h1>${notes}
    <div class="set-stack">
      ${setGroup(t('acc_backup'), `${accRow(s.ok ? 'herb' : 'neutral', s.busy || !s.ok ? 'clock' : 'check', s.title, s.sub)}
        ${s.p?.total ? `<div class="pbar" role="progressbar" aria-valuemin="0" aria-valuemax="${s.p.total}" aria-valuenow="${s.p.done}"><i style="width:${Math.round((s.p.done / s.p.total) * 100)}%"></i></div>` : ''}
        <p class="muted small acc-what">${esc(t('acc_what'))}</p>
        ${!s.busy && a.problem !== 'login' ? `<div class="set-btn-row"><button class="btn outline sm" type="button" data-act="acc-sync">${esc(t('acc_sync_now'))}</button></div>` : ''}`)}
      ${deleted ? setGroup(t('acc_trash'), `<a class="set-row" href="#/papierkorb"><span class="set-row-l"><span class="set-icon neutral">${icon.trash}</span><span class="set-row-txt"><b>${deleted}</b><span>${esc(t('acc_trash_sub'))}</span></span></span>${icon.next}</a>`) : ''}
      ${setGroup(t('acc_login'), accRow('neutral', 'text', a.email, t('acc_email_note')) + accRow('neutral', 'edit', t('acc_pw_change'), '', 'acc-password') + accRow('neutral', 'external', t('acc_signout'), '', 'acc-signout'))}
    </div>
    <p class="center acc-del"><button class="link-btn danger" type="button" data-act="acc-delete">${icon.trash}${esc(t('acc_delete'))}</button></p>`;
}

let trashList = null;
function viewTrash() {
  if (!Account.signedIn()) { location.replace('#/einstellungen'); return null; }
  document.title = `${t('acc_trash')} · Cultor Culina`;
  const rows = (trashList || []).map((x) => `<div class="frow"><span class="set-row-txt"><b>${esc(x.title)}</b><span>${esc(t('acc_days', { kind: t(`fr_kind_${x.kind}`), n: x.days }))}</span></span><button class="link-btn" type="button" data-act="acc-restore" data-id="${esc(x.key)}" data-title="${esc(x.title)}">${esc(t('acc_restore'))}</button></div>`).join('');
  return `<div class="top-bar"><a class="glass-btn" href="#/konto" aria-label="${esc(t('book_prev'))}">${icon.back}</a></div>
    <h1 class="display small">${esc(t('acc_trash'))}</h1><p class="muted">${esc(t('acc_trash_text'))}</p>
    ${rows ? `<div class="set-card">${rows}</div>` : `<p class="center muted">${esc(t(trashList ? 'acc_trash_empty' : 'loading'))}</p>`}`;
}
window.addEventListener('hashchange', () => {
  if (route().page !== 'papierkorb') return;
  trashList = null;
  Account.trash().then((l) => { trashList = l; }, (ex) => { trashList = []; toast(accError(ex.message), null, 5000); }).then(() => { if (route().page === 'papierkorb') render(); });
});

const mailField = (v = '') => `<label class="field"><span>${esc(t('acc_email'))}</span><input name="email" type="email" inputmode="email" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="200" value="${esc(v)}" required></label>`;
const pwField = (name, label, auto, rule = false) => `<label class="field"><span>${esc(label)}</span><span class="pwbox"><input name="${name}" type="password" autocomplete="${auto}" maxlength="200" ${rule ? 'minlength="8"' : ''} required><button class="pwshow" type="button" data-pw>${esc(t('acc_pw_show'))}</button></span>${rule ? `<small class="muted">${esc(t('acc_pw_rule'))}</small>` : ''}</label>`;
// Blatt mit Eingabefeldern: Fehler stehen im Blatt, die Eingaben bleiben stehen
function accountForm(html, onSubmit, done, init, hold) {
  openSheet(html, (f) => {
    f.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pw]');
      if (!b) return;
      const i = b.previousElementSibling;
      i.type = i.type === 'password' ? 'text' : 'password';
      b.textContent = t(i.type === 'password' ? 'acc_pw_show' : 'acc_pw_hide');
    });
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      if (hold?.(f)) return;
      const err = f.querySelector('[data-err]');
      const go = f.querySelector('[type="submit"]');
      err.textContent = '';
      go.disabled = true;
      accountDo(() => onSubmit(f), () => { closeSheet({ immediate: true }); done?.(f); }, (msg) => { go.disabled = false; err.textContent = msg; });
    });
    init?.(f);
  });
}
function openAccountSheet(mode, email = '') {
  const create = mode === 'create';
  const mail = email || Account.info()?.email || '';
  const sub = create ? t('acc_create_sub') : [t('acc_signin_sub'), recipes.length && !Account.signedIn() ? t('acc_signin_merge', { count: recipes.length }) : ''].filter(Boolean).join(' ');
  accountForm(`<h2 class="sheet-title">${esc(t(create ? 'acc_create' : 'acc_signin'))}</h2><p class="sheet-sub">${esc(sub)}</p>
    <div data-fields>${mailField(mail)}${pwField('pw', t('acc_password'), create ? 'new-password' : 'current-password', create)}</div>
    ${create ? `<div class="acc-check" data-check hidden><p>${esc(t('acc_check_title'))}</p><b></b><p class="muted small">${esc(t('acc_check_text'))}</p></div>` : ''}
    <p class="form-error" data-err role="alert"></p><button class="btn primary block" type="submit">${esc(t(create ? 'acc_create' : 'acc_signin'))}</button>
    ${create ? `<p class="muted small center">${esc(t('acc_stored'))}</p>` : ''}
    <p class="center"><button class="link-btn" type="button" data-other>${esc(t(create ? 'acc_have' : 'acc_forgot'))}</button></p>`,
  (f) => (create ? Account.register : Account.signIn)(f.email.value.trim(), f.pw.value),
  () => { location.hash = '#/konto'; render(); if (create) toast(t('acc_ready')); },
  (f) => f.querySelector('[data-other]').addEventListener('click', () => {
    if (create && !f.querySelector('[data-check]').hidden) { accountCheck(f, false); f.email.focus(); } else if (create) openAccountSheet('signin', f.email.value.trim()); else openResetSheet(f.email.value.trim());
  }),
  // Beim Anlegen erst die Adresse zeigen: Vertippt man sich, kommt später keine Passwort-E-Mail an
  (f) => { if (!create || !f.querySelector('[data-check]').hidden) return false; accountCheck(f, true); return true; });
}
function accountCheck(f, on) {
  f.querySelector('[data-fields]').hidden = on;
  f.querySelector('[data-check]').hidden = !on;
  f.querySelector('[data-check] b').textContent = f.email.value.trim();
  f.querySelector('[data-err]').textContent = '';
  f.querySelector('[type="submit"]').textContent = t(on ? 'acc_check_yes' : 'acc_create');
  f.querySelector('[data-other]').textContent = t(on ? 'acc_check_edit' : 'acc_have');
}
function openResetSheet(email) {
  accountForm(`<h2 class="sheet-title">${esc(t('acc_reset_title'))}</h2><p class="sheet-sub">${esc(t('acc_reset_sub'))}</p>${mailField(email)}
    <p class="form-error" data-err role="alert"></p><button class="btn primary block" type="submit">${esc(t('acc_reset_send'))}</button>`,
  (f) => Account.resetPassword(f.email.value.trim()),
  (f) => {
    const mail = f.email.value.trim();
    openSheet(`<h2 class="sheet-title">${esc(t('acc_mail_title'))}</h2><p class="sheet-sub">${esc(t('acc_mail_sub'))}</p><button class="btn primary block" type="submit">${esc(t('acc_to_signin'))}</button>`,
      (g) => g.addEventListener('submit', (e) => { e.preventDefault(); openAccountSheet('signin', mail); }));
  });
}
function openPasswordSheet() {
  accountForm(`<h2 class="sheet-title">${esc(t('acc_pw_change'))}</h2>${pwField('old', t('acc_pw_old'), 'current-password')}${pwField('pw', t('acc_pw_new'), 'new-password', true)}
    <p class="form-error" data-err role="alert"></p><button class="btn primary block" type="submit">${esc(t('fr_save'))}</button>`,
  (f) => Account.changePassword(f.old.value, f.pw.value), () => toast(t('acc_pw_changed')));
}
function openSealSheet() {
  accountForm(`<h2 class="sheet-title">${esc(t('acc_seal_do'))}</h2><p class="sheet-sub">${esc(t('acc_seal_text'))}</p><input type="email" autocomplete="username" value="${esc(Account.info()?.email || '')}" hidden>${pwField('pw', t('acc_password'), 'current-password')}
    <p class="form-error" data-err role="alert"></p><button class="btn primary block" type="submit">${esc(t('acc_seal_do'))}</button>`,
  (f) => Account.confirmPassword(f.pw.value), () => { render(); toast(t('acc_seal_done')); });
}
function openSignOutSheet() {
  openSheet(`<h2 class="sheet-title">${esc(t('acc_signout'))}</h2><p class="sheet-sub">${esc(t('acc_signout_sub'))}</p>
    ${AI.hasKey() ? `<label class="pick-row"><input type="checkbox" name="key"><span class="pick-txt"><b>${esc(t('acc_remove_key'))}</b></span></label>` : ''}
    <div class="btn-col"><button class="btn primary block" type="button" data-out="keep">${esc(t('acc_keep'))}</button><button class="btn outline block" type="button" data-out="remove">${esc(t('acc_remove'))}</button></div>
    <p class="muted small center">${esc(t('acc_remove_note'))}</p>`, (f) => f.addEventListener('click', (e) => {
    const b = e.target.closest('[data-out]');
    if (!b) return;
    const all = b.dataset.out === 'remove';
    if (all && recipes.some((r) => r.source?.pageIds?.length) && !confirm(t('acc_remove_pages'))) return;
    const dropKey = !!f.key?.checked;
    closeSheet();
    accountDo(() => Account.signOut(all), () => { if (dropKey) AI.setKey(''); location.hash = '#/einstellungen'; render(); toast(t('acc_signed_out')); });
  }));
}
function openDeleteAccountSheet() {
  accountForm(`<h2 class="sheet-title">${esc(t('acc_delete'))}</h2><p class="sheet-sub">${esc(t('acc_delete_sub'))}</p>
    <ul class="li"><li>${esc(t('acc_delete_1'))}</li><li>${esc(t('acc_delete_2'))}</li><li>${esc(t('acc_delete_3'))}</li></ul>${pwField('pw', t('acc_delete_pw'), 'current-password')}
    <p class="form-error" data-err role="alert"></p><button class="btn block kill" type="submit">${esc(t('acc_delete_do'))}</button>`,
  (f) => Account.deleteAccount(f.pw.value), () => { location.hash = '#/einstellungen'; render(); toast(t('acc_deleted')); });
}
function openHoldSheet() {
  const h = Account.info()?.hold;
  if (!h) return;
  openSheet(`<h2 class="sheet-title">${esc(t('acc_hold_title'))}</h2><p class="sheet-sub">${esc(t('acc_hold_sub'))}</p>
    <div class="btn-col"><button class="btn primary block" type="button" data-keep="account">${esc(t('acc_hold_account', { n: h.account }))}</button><button class="btn outline block" type="button" data-keep="phone">${esc(t('acc_hold_phone', { n: h.phone }))}</button></div>
    <p class="muted small center">${esc(t('acc_hold_note'))}</p>`, (f) => f.addEventListener('click', (e) => {
    const b = e.target.closest('[data-keep]');
    if (!b) return;
    closeSheet();
    accountDo(() => Account.chooseFriends(b.dataset.keep), () => render());
  }));
}
// Aus der Sicherung ist etwas angekommen: neu laden, aber niemandem die Eingabe wegnehmen
let holdShown = false;
Account.onChange(async (what) => {
  if (what.photos) for (const id of what.photos) { Img.forget(id); photos.delete(id); }
  if (what.data) await loadAll().catch(() => {});
  const { page } = route();
  const typing = document.activeElement?.matches?.('input, textarea, select');
  const pages = what.data ? ['home', 'regal', 'buch', 'r', 'einkauf', 'einstellungen', 'konto'] : ['einstellungen', 'konto'];
  if (pages.includes(page) && !typing && !document.querySelector('.sheet-wrap.open')) render();
  const hold = !!Account.info()?.hold;
  if (hold && !holdShown && !document.querySelector('.sheet-wrap.open')) { holdShown = true; openHoldSheet(); }
  if (!hold) holdShown = false;
});

// ---------- Freunde
const avatar = (f, big = false) => `<span class="av${big ? ' big' : ''}" style="background:${Friends.colorFor(f.id)}" aria-hidden="true">${esc((f.name || '?').slice(0, 1).toUpperCase())}</span>`;
const friendById = (id) => Friends.load().friends.find((f) => f.id === id) || null;

// Server-Aktion: ohne Verbindung oder bei Fehler nur ein Hinweis
const FR_ERRORS = ['moved', 'code_unknown', 'code_own', 'code_used', 'already', 'lost', 'gone', 'too_big', 'picked_up', 'login', 'choose'];
let friendsBusy = false;
async function friendsDo(fn, done, busyText = t('fr_busy')) {
  if (friendsBusy) return;
  friendsBusy = true;
  const slow = setTimeout(() => toast(busyText, null, 120000), 400);
  let after = null;
  try {
    const res = await fn();
    after = () => done?.(res);
  } catch (ex) {
    if (!FR_ERRORS.includes(ex.message)) console.warn('Freunde', ex);
    after = () => toast(t(FR_ERRORS.includes(ex.message) ? `fr_err_${ex.message}` : 'fr_error'), null, 5000);
  }
  clearTimeout(slow);
  hideToast();
  friendsBusy = false;
  after();
}
// Der Server meldet sich von selbst: nur die Freunde-Seiten neu zeichnen, sonst nur den Punkt am Reiter
Friends.onChange((info) => {
  if (info?.connected) toast(t('fr_connected', { name: info.connected }));
  if (route().page === 'freunde') render(); else updateTabbar();
});

function viewFriends(id) {
  if (id) return viewFriend(id);
  document.title = `${t('tab_freunde')} · Cultor Culina`;
  const s = Friends.load();
  const locked = Account.needsPassword() ? sealNote() : Account.info()?.locked ? lockedNote() : '';
  const moved = locked + (s.moved ? `<div class="req"><b>${esc(t('fr_moved_title'))}</b><p class="small">${esc(t('fr_moved_text'))}</p><button class="btn outline block" type="button" data-act="fr-take-back">${esc(t('fr_take_back'))}</button></div>` : '');
  if (!s.friends.length && !s.requests.length && !s.inbox.length) {
    return `<header class="page-hero"><h1 class="display">${esc(t('tab_freunde'))}</h1></header>${moved}
      <div class="empty"><span class="empty-illus"><img src="img/empty-friends.jpg" alt="" loading="lazy"></span><h2>${esc(t('fr_empty_title'))}</h2><p>${esc(t('fr_empty_text'))}</p>
      <div class="btn-col"><button class="btn primary block" type="button" data-act="fr-invite">${icon.plus}${esc(t('fr_invite_friend'))}</button>
      <button class="btn outline block" type="button" data-act="fr-enter">${esc(t('fr_have_code'))}</button></div>
      <p class="small">${esc(t('fr_privacy'))}</p></div>`;
  }
  const requests = s.requests.map((q) => `<div class="req"><div class="set-row-l">${avatar(q)}<span class="set-row-txt"><b>${esc(t('fr_request', { name: q.name }))}</b><span>${esc(t('fr_request_sub'))}</span></span></div>
    <div class="two"><button class="btn outline" type="button" data-act="fr-decline" data-id="${esc(q.id)}">${esc(t('fr_decline'))}</button><button class="btn primary" type="button" data-act="fr-accept" data-id="${esc(q.id)}">${esc(t('fr_accept'))}</button></div></div>`).join('');
  const inbox = s.inbox.length ? `<section class="sec"><h2>${esc(t('fr_new'))}</h2><div class="inbox">${s.inbox.map((p) => `<button class="pack" type="button" data-act="fr-open" data-id="${esc(p.id)}">
      ${p.kind === 'book' ? `<span class="th bk" data-theme="${esc(Books.themeById(p.theme).id)}"></span>` : `<span class="th"><span class="rc-ph">${icon.pot}</span></span>`}
      <span><span class="from"><i></i>${esc(t('fr_from', { name: p.from }))}</span><b>${esc(p.title)}</b><small>${esc(packMeta(p))}</small></span></button>`).join('')}</div></section>` : '';
  const list = s.friends.length ? `<section class="sec"><h2>${esc(t('fr_yours'))}</h2><div class="set-card">${s.friends.map((f) => `<a class="frow" href="#/freunde/${esc(f.id)}">${avatar(f)}<span class="set-row-txt"><b>${esc(f.name)}</b><span>${esc(friendState(f))}</span></span>${icon.next}</a>`).join('')}</div></section>` : '';
  return `<header class="page-hero shop-hero"><h1 class="display">${esc(t('tab_freunde'))}</h1><button class="btn primary sm" type="button" data-act="fr-invite">${icon.plus}${esc(t('fr_invite'))}</button></header>
    ${moved}${requests}${inbox}${list}`;
}

const friendState = (f) => (f.lost ? t('fr_lost') : f.pending ? t('fr_pending') : t('fr_since', { date: fmtDate(f.since) }));
const packMeta = (p) => (p.kind === 'book'
  ? `${t('fr_kind_book')} · ${pl(Number(p.count) || 0, 'recipe')}`
  : [t('fr_kind_recipe'), p.minutes ? fmtMin(Number(p.minutes)) : ''].filter(Boolean).join(' · '));

function viewFriend(id) {
  const f = friendById(id);
  if (!f) { location.replace('#/freunde'); return null; }
  document.title = `${f.name} · Cultor Culina`;
  const sent = Friends.load().sent.filter((x) => x.friendId === id);
  return `<div class="top-bar"><a class="glass-btn" href="#/freunde" aria-label="${esc(t('book_prev'))}">${icon.back}</a><button class="glass-btn" type="button" data-act="fr-manage" data-id="${esc(id)}" aria-label="${esc(t('fr_manage', { name: f.name }))}">${icon.edit}</button></div>
    <div class="center">${avatar(f, true)}<h1 class="display small fr-name">${esc(f.name)}</h1><p class="muted small">${esc(friendState(f))}</p></div>
    <div class="btn-col">${f.lost || f.pending ? `<button class="btn outline block" type="button" data-act="fr-drop" data-id="${esc(id)}">${esc(t(f.lost ? 'fr_drop_lost' : 'fr_drop_pending'))}</button>` : `<button class="btn primary block" type="button" data-act="fr-pick-recipe" data-id="${esc(id)}">${icon.pot}${esc(t('fr_send_recipe'))}</button>
    <button class="btn outline block" type="button" data-act="fr-pick-book" data-id="${esc(id)}">${icon.bookOpen}${esc(t('fr_send_book'))}</button>`}</div>
    ${sent.length ? `<section class="sec"><h2>${esc(t('fr_sent'))}</h2><div class="set-card">${sent.map((x) => `<div class="frow is-static"><span class="set-row-txt"><b>${esc(x.title)}</b><span>${esc(x.status === 'waiting' ? t('fr_waiting', { name: f.name }) : t('fr_kind_' + (x.kind === 'book' ? 'book' : 'recipe')))}</span></span>${x.status === 'waiting' ? `<button class="link-btn" type="button" data-act="fr-withdraw" data-id="${esc(x.id)}">${esc(t('fr_withdraw'))}</button>` : `<span class="st">${esc(t('fr_arrived'))}</span>`}</div>`).join('')}</div></section>` : ''}`;
}

function openNameSheet(next) {
  openSheet(`<h2 class="sheet-title">${esc(t('fr_name_title'))}</h2><p class="sheet-sub">${esc(t('fr_name_sub'))}</p>
    <label class="field"><span>${esc(t('fr_name_field'))}</span><input name="n" maxlength="30" autocomplete="nickname" required></label>
    <button class="btn primary block" type="submit">${esc(t('fr_next'))}</button>`, (f) => f.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!f.n.value.trim()) return;
    Friends.setName(f.n.value);
    closeSheet({ immediate: true });
    next();
  }));
}

// QR-Code immer dunkel auf Weiß, sonst lesen ihn manche Kameras nicht
function qrSvg(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) if (qr.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
  return `<svg class="qr" viewBox="0 0 ${n + 8} ${n + 8}" role="img" aria-label="${esc(t('fr_qr'))}"><path fill="#fff" d="M0 0h${n + 8}v${n + 8}H0z"/><path fill="#000" d="${d}"/></svg>`;
}

async function openInviteSheet(fresh = false) {
  if (!Friends.load().name) { openNameSheet(() => openInviteSheet()); return; }
  await friendsDo(() => Friends.createInvite(fresh), ({ code, url }) => {
    openSheet(`<h2 class="sheet-title">${esc(t('fr_invite_friend'))}</h2><p class="sheet-sub">${esc(t('fr_invite_sub'))}</p>
      ${qrSvg(url)}<p class="code">${esc(Friends.formatCode(code))}</p><p class="muted small center">${esc(t('fr_invite_valid'))}</p>
      <div class="btn-col"><button class="btn primary block" type="button" data-fr="link">${icon.share}${esc(t('fr_send_link'))}</button>
      <button class="btn outline block" type="button" data-fr="enter">${esc(t('fr_have_code'))}</button>
      <button class="link-btn" type="button" data-fr="fresh">${esc(t('fr_new_code'))}</button></div>`, (f) => f.addEventListener('click', (e) => {
      const b = e.target.closest('[data-fr]');
      if (!b) return;
      if (b.dataset.fr === 'enter') openCodeSheet();
      else if (b.dataset.fr === 'fresh') { closeSheet(); openInviteSheet(true); }
      else share('Cultor Culina', `${t('fr_invite_message', { code: Friends.formatCode(code) })}\n${url}`);
    }));
  });
}

function openCodeSheet(preset = '') {
  if (!Friends.load().name) { openNameSheet(() => openCodeSheet(preset)); return; }
  const code0 = Friends.cleanCode(preset);
  openSheet(`<h2 class="sheet-title">${esc(t('fr_code_title'))}</h2><p class="sheet-sub">${esc(t('fr_code_sub'))}</p>
    <label class="field"><span>${esc(t('fr_code_field'))}</span><input class="code-input" name="c" value="${esc(code0 && Friends.formatCode(code0))}" maxlength="200" autocapitalize="characters" autocomplete="off" spellcheck="false" required></label>
    <p class="form-error" data-err></p><button class="btn primary block" type="submit">${esc(t('fr_next'))}</button>`, (f) => f.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = Friends.cleanCode(f.c.value);
    if (!code) { f.querySelector('[data-err]').textContent = t('fr_code_wrong'); return; }
    friendsDo(() => Friends.lookupCode(code), (who) => {
      openSheet(`<div class="center">${avatar(who, true)}<h2 class="sheet-title">${esc(t('fr_connect_title', { name: who.name }))}</h2><p class="sheet-sub">${esc(t('fr_connect_sub', { name: who.name }))}</p></div>
        <div class="two"><button class="btn outline" type="button" data-close>${esc(t('btn_cancel'))}</button><button class="btn primary" type="submit">${esc(t('fr_connect'))}</button></div>`, (g) => g.addEventListener('submit', (ev) => {
        ev.preventDefault();
        closeSheet();
        friendsDo(() => Friends.requestFriend(who), () => { toast(t('fr_requested', { name: who.name })); render(); });
      }));
    });
  }));
}

function openPackSheet(id) {
  const p = Friends.load().inbox.find((x) => x.id === id);
  if (!p) return;
  const lines = Array.isArray(p.lines) ? p.lines.slice(0, 6) : [];
  openSheet(`<span class="from"><i></i>${esc(t('fr_from', { name: p.from }))}</span><h2 class="sheet-title">${esc(p.title)}</h2><p class="sheet-sub">${esc(packMeta(p))}</p>
    ${lines.length ? `<ul class="li">${lines.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${p.kind === 'book' ? `<p class="muted small">${esc(t('fr_copy_note'))}</p>` : ''}
    <div class="two"><button class="btn outline" type="button" data-fr="drop">${esc(t('fr_decline'))}</button><button class="btn primary" type="button" data-fr="save">${esc(t('fr_save'))}</button></div>`, (f) => f.addEventListener('click', (e) => {
    const b = e.target.closest('[data-fr]');
    if (!b) return;
    closeSheet();
    if (b.dataset.fr === 'drop') { friendsDo(() => Friends.discard(id), () => render()); return; }
    friendsDo(() => Friends.fetchPackage(id), (raw) => {
      const pkg = Exchange.parseSharePackage(raw);
      if (!pkg) { toast(t('share_import_invalid'), null, 5000); return; }
      // Erst nach erfolgreichem Speichern vom Server löschen
      startJob('import', { pkg, onSaved: () => Friends.discard(id).catch(() => {}) });
    }, t('fr_fetching'));
  }));
}

function openPickSheet(friendId, kind) {
  const f = friendById(friendId);
  if (!f) return;
  const items = kind === 'book'
    ? Books.getBooks().map((b) => ({ id: b.id, title: Books.displayTitle(b), sub: pl(Books.recipesForBook(b, recipes).length, 'recipe') }))
    : recipes.map((r) => ({ id: r.id, title: r.title, sub: '' }));
  if (!items.length) { toast(t(kind === 'book' ? 'fr_no_books' : 'fr_no_recipes')); return; }
  openSheet(`<h2 class="sheet-title">${esc(t(kind === 'book' ? 'fr_send_book' : 'fr_send_recipe'))}</h2><p class="sheet-sub">${esc(t(kind === 'book' ? 'fr_pick_book_sub' : 'fr_pick_recipe_sub', { name: f.name }))}</p>
    <div class="pick-list">${items.map((x) => `<button class="pick-row fr-pick" type="button" data-pick="${esc(x.id)}"><span class="pick-txt"><b>${esc(x.title)}</b>${x.sub ? `<span>${esc(x.sub)}</span>` : ''}</span></button>`).join('')}</div>`, (el) => el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pick]');
    if (!b) return;
    closeSheet();
    sendToFriend(f, kind, b.dataset.pick);
  }));
}

async function sendToFriend(friend, kind, itemId) {
  let pkg = null;
  if (kind === 'book') {
    const book = Books.bookById(itemId);
    if (!book) return;
    pkg = await bookPackage(book);
  } else {
    const r = byId(itemId);
    if (!r) return;
    pkg = await recipePackage(r);
  }
  if (!pkg) return;
  const progress = (n, parts) => { if (parts > 1) toast(t('fr_sending_part', { n: n + 1, total: parts }), null, 120000); };
  await friendsDo(() => Friends.send(friend.id, pkg, progress), () => { toast(t('fr_sent_toast', { name: friend.name })); render(); }, t('fr_sending'));
}

function openManageSheet(id) {
  const f = friendById(id);
  if (!f) return;
  openSheet(`<h2 class="sheet-title">${esc(t('fr_manage', { name: f.name }))}</h2><p class="sheet-sub">${esc(t('fr_manage_sub'))}</p>
    <label class="field"><span>${esc(t('fr_rename'))}</span><input name="n" maxlength="30" value="${esc(f.name)}"></label>
    <div class="btn-col"><button class="btn primary block" type="submit">${esc(t('fr_rename_save'))}</button>
    <button class="btn outline block" type="button" data-fr="remove">${esc(t('fr_remove'))}</button>
    <button class="link-btn danger" type="button" data-fr="block">${esc(t('fr_block'))}</button></div>`, (el) => {
    el.addEventListener('submit', (e) => { e.preventDefault(); Friends.rename(id, el.n.value); closeSheet(); render(); });
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-fr]');
      if (!b) return;
      const block = b.dataset.fr === 'block';
      if (!confirm(t(block ? 'fr_block_confirm' : 'fr_remove_confirm', { name: f.name }))) return;
      closeSheet();
      friendsDo(() => Friends.remove(id, block), () => { location.hash = '#/freunde'; render(); });
    });
  });
}

// Eigener Name, Blockierte und alles löschen
function openFriendSettings() {
  const s = Friends.load();
  openSheet(`<h2 class="sheet-title">${esc(t('tab_freunde'))}</h2><p class="sheet-sub">${esc(t('fr_name_sub'))}</p>
    <label class="field"><span>${esc(t('fr_name_field'))}</span><input name="n" maxlength="30" autocomplete="nickname" value="${esc(s.name)}"></label>
    <button class="btn primary block" type="submit">${esc(t('fr_rename_save'))}</button>
    ${s.blocked.length ? `<h3 class="grp">${esc(t('fr_blocked'))}</h3><div class="set-card">${s.blocked.map((b) => `<div class="frow"><span class="set-row-txt"><b>${esc(b.name)}</b></span><button class="link-btn" type="button" data-unblock="${esc(b.id)}">${esc(t('fr_unblock'))}</button></div>`).join('')}</div>` : ''}
    ${s.account ? `<p class="muted small">${esc(t('fr_wipe_note'))}</p><button class="link-btn danger" type="button" data-wipe>${icon.trash}${esc(t('fr_wipe'))}</button>` : ''}`, (f) => {
    f.addEventListener('submit', (e) => { e.preventDefault(); if (f.n.value.trim()) Friends.setName(f.n.value); closeSheet(); render(); });
    f.addEventListener('click', (e) => {
      const un = e.target.closest('[data-unblock]');
      if (un) { closeSheet(); friendsDo(() => Friends.unblock(un.dataset.unblock), () => openFriendSettings()); return; }
      if (!e.target.closest('[data-wipe]') || !confirm(t('fr_wipe_confirm'))) return;
      closeSheet();
      friendsDo(() => Friends.deleteAll(), () => { toast(t('fr_wiped')); render(); });
    });
  });
}

async function shareJsonFile(filename, data) {
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const file = new File([blob], filename, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: filename }); return; } catch { return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

function recipePackage(r) {
  const blob = r.imageId ? photos.get(r.imageId) : null;
  return Exchange.buildRecipePackage(r, blob, AI.recipeLang(r), { shrink: Img.shrink, toDataUrl: Img.toDataUrl });
}

async function shareRecipePackage(r) {
  const pkg = await recipePackage(r);
  await shareJsonFile(Exchange.safeFilename(r.title, 'Culina-Rezept'), pkg);
}

async function bookPackage(book) {
  const list = Books.recipesForBook(book, recipes);
  if (!list.length) { toast(t('book_share_empty')); return null; }
  const cleanBook = { ...book, title: Books.displayTitle(book), subtitle: Books.displaySubtitle(book) };
  return Exchange.buildBookPackage(cleanBook, list, photos, I18n.getLang(), { shrink: Img.shrink, toDataUrl: Img.toDataUrl });
}

async function shareBookPackage(book) {
  const pkg = await bookPackage(book);
  if (!pkg) return;
  const cleanBook = { title: pkg.book.title };
  await shareJsonFile(Exchange.safeFilename(cleanBook.title, 'Culina-Kochbuch'), pkg);
}

async function handleShareFile(file) {
  if (!file) return;
  try {
    const pkg = Exchange.parseSharePackage(await file.text());
    if (!pkg) { toast(t('share_import_invalid'), null, 5000); return; }
    startJob('import', { pkg });
  } catch {
    toast(t('share_import_invalid'), null, 5000);
  }
}

async function setRecipeImage(r, blob) {
  const small = await Img.shrink(blob, DISH_MAX, null, DISH_Q);
  try { const bm = await createImageBitmap(small); r.imageAspect = +(bm.width / bm.height).toFixed(3); bm.close?.(); } catch { delete r.imageAspect; }
  if (r.imageId) Img.forget(r.imageId);
  r.imageId = r.imageId || `${r.id}-img`;
  await DB.putPhoto(r.imageId, small);
  photos.set(r.imageId, small);
  delete r.imageUrl;
  delete r.imageCredit;
  delete r.imageAi;
  delete r.imageWhy;
  delete r.coverTodo;
  await DB.putRecipe(r);
}

cameraInput.addEventListener('change', () => addCollected(cameraInput));
photoInput.addEventListener('change', () => {
  addCollected(photoInput);
});
ownInput.addEventListener('change', async () => {
  const file = ownInput.files?.[0];
  ownInput.value = '';
  const r = byId(route().arg);
  if (!file || !r) return;
  await setRecipeImage(r, file);
  render();
});
manualInput.addEventListener('change', async () => {
  const files = [...(manualInput.files || [])].filter((f) => f.type.startsWith('image/'));
  manualInput.value = '';
  if (!manual) return;
  for (const blob of files.slice(0, MANUAL_MAX_PHOTOS - manual.photos.length)) manual.photos.push({ blob, url: URL.createObjectURL(blob) });
  if (route().page === 'selbst') render();
});
document.addEventListener('input', (e) => { const f = e.target.closest?.('[data-form="manual"]'); if (f) readManualForm(f); });
shareInput.addEventListener('change', async () => {
  const file = shareInput.files?.[0];
  shareInput.value = '';
  await handleShareFile(file);
});

// ---------- Sicherung
async function exportBackup() {
  const all = await DB.allPhotos();
  const data = { app: 'cultor-culina', version: 1, at: new Date().toISOString(), recipes: await DB.allRecipes(), shopping: shopping(), books: Books.getBooks(), tracker: Tracker.exportState(), friends: Friends.exportState(), photos: {} };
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
    const rawText = await file.text();
    const shared = Exchange.parseSharePackage(rawText);
    if (shared) { startJob('import', { pkg: shared }); return; }
    const data = JSON.parse(rawText);
    if (data.app !== 'cultor-culina') throw new Error(t('backup_wrong_app'));
    const clean = Exchange.cleanBackup(data);
    // Erst alle Fotos entpacken, dann schreiben: Ist die Datei beschädigt, bleibt alles beim Alten
    const blobs = [];
    for (const [id, d] of clean.photos) blobs.push([id, await Img.fromDataUrl(d)]);
    for (const [id, blob] of blobs) await DB.putPhoto(id, blob);
    for (const r of clean.recipes) await DB.putRecipe(r);
    if (clean.shopping.length) {
      const have = new Set(shopping().map((x) => x.id));
      setShopping([...shopping(), ...clean.shopping.filter((x) => !have.has(x.id))]);
    }
    if (clean.books.length) {
      const cur = Books.getBooks();
      const haveB = new Set(cur.map((b) => b.id));
      Books.saveBooks([...cur, ...clean.books.filter((b) => !haveB.has(b.id))]);
    }
    if (data.tracker && typeof data.tracker === 'object') Tracker.importState(data.tracker);
    if (Friends.canImport(data.friends) && confirm(t('fr_restore_confirm'))) {
      Friends.importState(data.friends);
      Friends.start().catch(() => {});
    }
    await loadAll();
    toast(t('backup_loaded', { count: pl(clean.recipes.length, 'recipe') }));
    render();
  } catch (ex) { toast(ex.message || t('backup_err'), null, 6000); }
});

// ---------- Einführungs-Rundgang
const tourHooks = () => ({ t, icon, hasRecipes: () => recipes.length > 0, openAdd: openAddSheet, closeSheet: () => closeSheet({ immediate: true }) });

// ---------- Start
applyAppearance(getAppearance());
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
(async () => {
  const shared = AI.sharedInputFromQuery(window.takeCulinaShare?.());
  try { await loadAll(); } catch (ex) { console.error(ex); }
  render();
  document.getElementById('splash')?.classList.add('gone');
  if (shared) openLinkSheet(shared);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  setTimeout(checkForUpdate, 2500);
  // Rundgang einmal beim ersten Start (nur auf der Startseite, nie mitten in einer Aufgabe)
  setTimeout(() => { if (!Tour.seen() && !job && ['', '#', '#/'].includes(location.hash) && !document.querySelector('.sheet-wrap')) Tour.start(tourHooks()); }, 1200);
  syncLibraryToLanguage(I18n.getLang(), { silentIfEmpty: true });
  startOnline();
  setTimeout(resumeCovers, 4000);
  setTimeout(resumeFinish, 3000);
})();
// Freunde verbinden, wenn die App geöffnet oder wieder nach vorn geholt wird, höchstens einmal je Minute
// Erst das Konto abgleichen, weil dabei die Freundesliste eines anderen eigenen Geräts ankommen kann
let onlineAt = 0;
async function startOnline() {
  // Beim Weglegen des Handys schnell noch sichern, was offen ist
  if (document.hidden) { if (Account.signedIn() && Account.pending()) Account.syncNow().catch(() => {}); return; }
  if (Date.now() - onlineAt < 60000) return;
  onlineAt = Date.now();
  if (Account.signedIn()) await Account.syncNow().catch(() => { onlineAt = 0; });
  Friends.start().catch(() => { onlineAt = 0; });
}
for (const [target, event] of [[document, 'visibilitychange'], [window, 'online']]) target.addEventListener(event, () => { startOnline(); resumeFinish(); resumeCovers(); });
