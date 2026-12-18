// Cultor Culina – digitales Kochbuch. Rezepte aus Kochbuch-Fotos, Video-Links und Text.
import * as DB from './db.js';
import * as AI from './ai.js';
import * as Img from './images.js';
import { icon } from './icons.js';

export const APP_VERSION = '0.1.0';
const app = document.getElementById('app');
const photoInput = document.getElementById('photo-input');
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
const plain = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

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
  const views = { home: viewHome, r: () => viewRecipe(arg), neu: viewNew, einkauf: viewShopping, einstellungen: viewSettings, bearbeiten: () => viewEdit(arg) };
  const html = (views[page] || viewHome)();
  if (html == null) return;
  app.innerHTML = html;
  document.body.classList.toggle('no-tabbar', page === 'r' || page === 'neu' || page === 'bearbeiten');
  document.querySelectorAll('.tabbar a').forEach((a) => a.setAttribute('aria-current', String(a.dataset.tab === (page === 'r' ? 'home' : page))));
  afterRender(page);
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
function card(r) {
  const img = imageUrl(r);
  const meta = [r.totalMinutes ? fmtMin(r.totalMinutes) : '', r.servings ? plural(r.servings, 'Portion', 'Portionen') : ''].filter(Boolean).join(' · ');
  return `<a class="rcard" href="#/r/${esc(r.id)}">
    <span class="rc-img">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : `<span class="rc-ph">${icon.pot}</span>`}</span>
    <span class="rc-title">${esc(r.title)}</span>
    ${meta ? `<span class="rc-meta">${esc(meta)}</span>` : ''}
  </a>`;
}
function viewHome() {
  document.title = 'Cultor Culina';
  const words = plain(query).split(/\s+/).filter(Boolean);
  const list = recipes.filter((r) => words.every((w) => plain([r.title, ...(r.tags || []), ...(r.ingredients || []).map((i) => i.name)].join(' ')).includes(w)));
  if (!recipes.length) {
    return `<header class="page-hero"><h1 class="display">Rezepte</h1><p class="hero-sub">Dein digitales Kochbuch.</p></header>
      <div class="empty">
        <span class="empty-art">${icon.book}</span>
        <p>Fotografier ein Rezept aus deinem Kochbuch oder füg den Link zu einem Koch-Video ein. Die App macht daraus ein Rezept zum Nachkochen.</p>
        <div class="btn-col">
          <button class="btn primary block" type="button" data-act="add-photo">${icon.camera}Kochbuchseite fotografieren</button>
          <button class="btn outline block" type="button" data-act="add-link">${icon.link}Video- oder Rezept-Link einfügen</button>
          <button class="link-btn" type="button" data-act="add-text">${icon.text}Rezepttext einfügen</button>
        </div>
      </div>`;
  }
  return `<header class="page-hero"><h1 class="display">Rezepte</h1><p class="hero-sub">${plural(recipes.length, 'Rezept', 'Rezepte')} in deinem Kochbuch</p></header>
    <label class="search">${icon.search}<span class="visually-hidden">Rezepte durchsuchen</span><input type="search" id="q" placeholder="Rezept oder Zutat suchen" value="${esc(query)}" autocomplete="off"></label>
    ${list.length ? `<div class="rgrid">${list.map(card).join('')}</div>` : '<p class="muted center">Nichts gefunden.</p>'}
    <button class="fab" type="button" data-act="add" aria-label="Rezept hinzufügen">${icon.plus}</button>`;
}

// ---------- Neues Rezept: Fotos, Link oder Text → KI
let job = null; // { kind, files[], urls[], link, text, status, error, token }
function startJob(kind, payload) {
  if (!AI.hasKey()) { openKeySheet(() => startJob(kind, payload)); return; }
  job?.urls?.forEach((u) => URL.revokeObjectURL(u));
  job = { kind, ...payload, status: 'busy', error: '', token: uuid(), urls: (payload.files || []).map((f) => URL.createObjectURL(f)) };
  if (route().page === 'neu') render(); else location.hash = '#/neu';
  runJob(job.token);
}
async function runJob(token) {
  const j = job;
  try {
    let res;
    let pages = [];
    if (j.kind === 'photo') {
      pages = await Promise.all(j.files.map((f) => Img.shrink(f, 1600)));
      res = await AI.recipeFromPhotos(pages);
    } else if (j.kind === 'link') res = await AI.recipeFromLink(j.link);
    else res = await AI.recipeFromText(j.text, j.source || '');
    if (job?.token !== token) return;
    const rec = res.recipe;
    if (!rec.isRecipe) {
      j.status = 'none';
      j.error = rec.problem || 'Darin konnte die KI kein Rezept finden.';
      render();
      return;
    }
    const r = { id: uuid(), createdAt: new Date().toISOString(), ...rec, source: { kind: j.kind, url: j.link || '', pageIds: [] }, isNew: true };
    delete r.isRecipe;
    delete r.dishPhoto;
    // Seitenfotos als Quelle behalten, Bild des Gerichts ausschneiden
    for (const [k, p] of pages.entries()) {
      const pid = `${r.id}-p${k}`;
      await DB.putPhoto(pid, await Img.shrink(p, 1400, null, 0.8));
      r.source.pageIds.push(pid);
    }
    if (rec.dishPhoto && pages[rec.dishPhoto.page] && Img.usableBox(rec.dishPhoto.box)) {
      const blob = await Img.shrink(j.files[rec.dishPhoto.page], 1400, rec.dishPhoto.box);
      r.imageId = `${r.id}-img`;
      await DB.putPhoto(r.imageId, blob);
      photos.set(r.imageId, blob);
    }
    const yt = j.kind === 'link' ? AI.youTubeId(j.link) : '';
    if (!r.imageId && yt) r.imageUrl = `https://i.ytimg.com/vi/${yt}/hqdefault.jpg`;
    if (!r.imageId && !r.imageUrl && j.kind === 'link') r.imageUrl = await linkThumb(j.link);
    await DB.putRecipe(r);
    await loadAll();
    j.urls?.forEach((u) => URL.revokeObjectURL(u));
    job = null;
    location.hash = `#/r/${r.id}`;
  } catch (ex) {
    if (job?.token !== token) return;
    j.status = 'error';
    j.error = ex.message || 'Unbekannter Fehler';
    render();
  }
}
// Vorschaubild über oEmbed (TikTok erlaubt das ohne Konto); klappt es nicht, eben ohne Bild
async function linkThumb(url) {
  if (!/tiktok\.com/i.test(url)) return '';
  try {
    const res = await fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`);
    return res.ok ? ((await res.json()).thumbnail_url || '') : '';
  } catch { return ''; }
}

function viewNew() {
  const j = job;
  if (!j) { location.replace('#/'); return null; }
  document.title = 'Neues Rezept · Cultor Culina';
  const top = `<div class="top-bar"><button class="glass-btn" type="button" data-act="job-cancel" aria-label="Abbrechen">${icon.close}</button></div>`;
  const what = j.kind === 'photo' ? `<div class="pages">${j.urls.map((u) => `<img src="${esc(u)}" alt="">`).join('')}</div>`
    : j.kind === 'link' ? `<p class="link-box">${icon.link}<span>${esc(j.link)}</span></p>` : '';
  if (j.status === 'busy') {
    return `${top}${what}<div class="status busy"><span class="spinner" aria-hidden="true"></span>
      <h1>${j.kind === 'link' ? (AI.youTubeId(j.link) ? 'Die KI schaut sich das Video an …' : 'Die KI liest den Link …') : 'Das Rezept wird gelesen …'}</h1>
      <p>${j.kind === 'link' ? 'Das kann bei Videos bis zu einer Minute dauern.' : 'Das dauert ein paar Sekunden.'}</p></div>`;
  }
  const linkHelp = j.kind === 'link' ? `<form class="paste" data-form="paste">
      <p>Manche Seiten (vor allem TikTok und Instagram) lassen die KI nicht hinein. Dann kopier die Beschreibung des Videos und füg sie hier ein:</p>
      <textarea name="t" rows="6" placeholder="Beschreibung oder Untertitel einfügen"></textarea>
      <button class="btn primary block" type="submit">${icon.sparkle}Daraus ein Rezept machen</button></form>` : '';
  return `${top}${what}<div class="status"><h1>${j.status === 'none' ? 'Kein Rezept gefunden' : 'Das hat nicht geklappt'}</h1><p>${esc(j.error)}</p></div>
    ${linkHelp}
    <div class="btn-col">
      <button class="btn ${j.kind === 'link' ? 'outline' : 'primary'} block" type="button" data-act="job-retry">Nochmal versuchen</button>
      ${j.kind === 'photo' ? `<button class="btn outline block" type="button" data-act="add-photo">${icon.camera}Neues Foto</button>` : ''}
    </div>`;
}

// ---------- Rezeptseite
const portions = new Map(); // id → gewählte Portionen (nur für diese Sitzung)
const doneSteps = new Map(); // id → Set
const haveIngr = new Map(); // id → Set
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
      ${r.isNew ? `<p class="new-note">${icon.sparkle}<span>Neu aus ${src.kind === 'photo' ? 'deinem Foto' : src.kind === 'link' ? 'dem Link' : 'dem Text'}. Schau kurz drüber, ob alles stimmt.</span><button class="link-btn" type="button" data-act="seen">Passt</button></p>` : ''}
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
  closeSheet();
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="sheet-bg" data-close></div><form class="sheet" role="dialog" aria-modal="true">${html}</form>`;
  document.body.append(wrap);
  wrap.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', closeSheet));
  requestAnimationFrame(() => wrap.classList.add('open'));
  init?.(wrap.querySelector('form'));
}
function closeSheet() { document.querySelector('.sheet-wrap')?.remove(); }

function openAddSheet() {
  openSheet(`<h2 class="sheet-title">Neues Rezept</h2>
    <div class="btn-col">
      <button class="btn primary block" type="button" data-pick="photo">${icon.camera}Kochbuchseite fotografieren</button>
      <button class="btn outline block" type="button" data-pick="link">${icon.link}Video- oder Rezept-Link</button>
      <button class="btn outline block" type="button" data-pick="text">${icon.text}Rezepttext einfügen</button>
    </div>`, (f) => f.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pick]');
    if (!b) return;
    closeSheet();
    ({ photo: pickPhotos, link: openLinkSheet, text: openTextSheet })[b.dataset.pick]();
  }));
}
function pickPhotos() {
  if (!AI.hasKey()) { openKeySheet(pickPhotos); return; }
  photoInput.click();
}
function openLinkSheet() {
  openSheet(`<h2 class="sheet-title">Link einfügen</h2>
    <p class="sheet-sub">YouTube (auch Shorts), TikTok, Instagram oder eine Rezeptseite. YouTube-Videos schaut sich die KI selbst an.</p>
    <label class="field"><span>Link</span><input name="u" type="url" inputmode="url" placeholder="https://…" autocomplete="off" required></label>
    <div class="sheet-actions"><button class="btn outline" type="button" data-close>Abbrechen</button><button class="btn primary" type="submit">Rezept machen</button></div>`, (f) => {
    navigator.clipboard?.readText?.().then((t) => { if (/^https?:\/\//.test(t || '') && !f.u.value) f.u.value = t.trim(); }).catch(() => {});
    f.u.focus();
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const u = f.u.value.trim();
      if (!/^https?:\/\/\S+$/i.test(u)) return;
      closeSheet();
      startJob('link', { link: u });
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
  }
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
});

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.tagName === 'SELECT') return;
  const act = el.dataset.act;
  const { arg } = route();
  const r = byId(arg);
  switch (act) {
    case 'add': openAddSheet(); break;
    case 'add-photo': pickPhotos(); break;
    case 'add-link': openLinkSheet(); break;
    case 'add-text': openTextSheet(); break;
    case 'job-cancel': job = null; location.hash = '#/'; break;
    case 'job-retry': if (job) startJob(job.kind, { files: job.files, link: job.link, text: job.text, source: job.source }); break;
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
  const data = { app: 'cultor-culina', version: 1, at: new Date().toISOString(), recipes: await DB.allRecipes(), shopping: shopping(), photos: {} };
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
