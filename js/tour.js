// Einführungs-Rundgang: zeigt Schritt für Schritt auf die echten Knöpfe der App.
const SEEN = 'culina.tour';

// route: Seite, auf der der Schritt spielt. target: Knopf, auf den gezeigt wird (erster Treffer zählt).
// sheet: das „Hinzufügen“-Fenster soll dabei offen sein.
// needsRecipes: entfällt bei leerem Kochbuch, weil es den Knopf dann noch nicht gibt.
const ALL_STEPS = [
  { id: 'welcome', route: '#/' },
  { id: 'book', route: '#/', target: '.tabbar a[data-tab="home"]' },
  { id: 'add', route: '#/', target: '.fab[data-act="add"]', needsRecipes: true },
  { id: 'link', route: '#/', sheet: true, target: '[data-pick="link"]' },
  { id: 'photo', route: '#/', sheet: true, target: '[data-pick="photo"]' },
  { id: 'tracker', route: '#/tracker', target: '[data-act="fit-goals"]' },
  { id: 'friends', route: '#/freunde', target: '[data-act="fr-invite"]' },
  { id: 'account', route: '#/einstellungen', target: '[data-act="acc-create"], a[href="#/konto"]' },
  { id: 'done', route: '#/einstellungen', target: '.tabbar a[data-tab="einstellungen"]' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let root = null;
let cleanup = null;

export const seen = () => { try { return !!localStorage.getItem(SEEN); } catch { return true; } };
const markSeen = () => { try { localStorage.setItem(SEEN, '1'); } catch { /* egal */ } };
export const active = () => !!root;

export function stop() {
  if (!root) return;
  const fn = cleanup;
  root.remove();
  root = null;
  cleanup = null;
  try { fn?.(); } catch { /* egal */ }
}

// hooks: { t, icon, hasRecipes(), openAdd(), closeSheet() }
export function start(hooks) {
  stop();
  markSeen();
  const { t, icon } = hooks;
  const STEPS = ALL_STEPS.filter((s) => !s.needsRecipes || hooks.hasRecipes());
  let i = 0;
  let sheetOpen = false;
  let token = 0;

  root = document.createElement('div');
  root.className = 'tour';
  root.innerHTML = '<div class="tour-block"></div><div class="tour-hole" hidden></div><div class="tour-card" role="dialog" aria-modal="true" aria-live="polite"></div>';
  document.body.append(root);
  const hole = root.querySelector('.tour-hole');
  const card = root.querySelector('.tour-card');
  const onResize = () => place(false);
  window.addEventListener('resize', onResize);
  let current = null;
  cleanup = () => {
    window.removeEventListener('resize', onResize);
    if (sheetOpen) hooks.closeSheet();
    sheetOpen = false;
    if (location.hash && location.hash !== '#/') location.hash = '#/';
  };

  function findTarget(step) {
    if (!step.target) return null;
    for (const el of document.querySelectorAll(step.target)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return el;
    }
    return null;
  }

  function place(scroll) {
    const el = current;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    card.style.removeProperty('top');
    card.style.removeProperty('bottom');
    card.classList.remove('above', 'below', 'center');
    if (!el || !el.isConnected) {
      root.classList.remove('has-hole');
      hole.hidden = true;
      card.classList.add('center');
      return;
    }
    if (scroll && !el.closest('.sheet, .tabbar')) el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    const pad = 7;
    const cs = getComputedStyle(el);
    const rad = parseFloat(cs.borderTopLeftRadius) || 0;
    hole.hidden = false;
    root.classList.add('has-hole');
    hole.style.left = `${r.left - pad}px`;
    hole.style.top = `${r.top - pad}px`;
    hole.style.width = `${r.width + pad * 2}px`;
    hole.style.height = `${r.height + pad * 2}px`;
    hole.style.borderRadius = `${Math.min(rad + pad, (r.height + pad * 2) / 2)}px`;
    const below = r.top + r.height / 2 < vh / 2;
    card.classList.add(below ? 'below' : 'above');
    if (below) card.style.top = `${Math.min(r.bottom + pad + 16, vh - 200)}px`;
    else card.style.bottom = `${Math.max(vh - r.top + pad + 16, 16)}px`;
    // Pfeil unter bzw. über der Karte zeigt auf die Mitte des Knopfs
    const cr = card.getBoundingClientRect();
    const ax = Math.max(26, Math.min(cr.width - 26, r.left + r.width / 2 - cr.left));
    card.style.setProperty('--ax', `${ax}px`);
  }

  async function show(n) {
    const my = ++token;
    i = Math.max(0, Math.min(STEPS.length - 1, n));
    const step = STEPS[i];
    card.classList.add('swap');
    hole.hidden = true;
    root.classList.remove('has-hole');
    // Hinzufügen-Fenster nur dort offen, wo es gebraucht wird
    if (sheetOpen && !step.sheet) { hooks.closeSheet(); sheetOpen = false; await sleep(80); }
    if (location.hash !== step.route && !(step.route === '#/' && (location.hash === '' || location.hash === '#'))) {
      location.hash = step.route;
      await sleep(120);
    }
    if (step.sheet && !sheetOpen) { hooks.openAdd(); sheetOpen = true; await sleep(380); }
    if (my !== token || !root) return;
    current = findTarget(step);
    render(step);
    place(true);
    card.classList.remove('swap');
  }

  function render(step) {
    const last = i === STEPS.length - 1;
    const dots = STEPS.map((_, j) => `<i class="${j === i ? 'on' : j < i ? 'past' : ''}"></i>`).join('');
    card.innerHTML = `${i === 0 || last ? `<span class="tour-ico">${icon[step.id === 'done' ? 'check' : 'chef']}</span>` : ''}
      <div class="tour-top"><span class="tour-count">${i + 1} / ${STEPS.length}</span>${last ? '' : `<button class="tour-skip" type="button" data-t="skip">${t('tour_skip')}</button>`}</div>
      <h2>${t(`tour_${step.id}_t`)}</h2>
      <p>${t(`tour_${step.id}_x`)}</p>
      <div class="tour-dots" aria-hidden="true">${dots}</div>
      <div class="tour-btns">${i > 0 && !last ? `<button class="btn outline" type="button" data-t="back">${t('tour_back')}</button>` : ''}<button class="btn primary" type="button" data-t="next">${last ? t('tour_finish') : i === 0 ? t('tour_start') : t('tour_next')}</button></div>`;
  }

  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-t]');
    if (!b) return;
    if (b.dataset.t === 'skip') stop();
    else if (b.dataset.t === 'back') show(i - 1);
    else if (i >= STEPS.length - 1) stop();
    else show(i + 1);
  });
  // Wischen nach links/rechts blättert
  let sx = 0;
  root.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
  root.addEventListener('touchend', (e) => {
    const dx = e.changedTouches[0].clientX - sx;
    if (Math.abs(dx) < 60) return;
    if (dx < 0 && i < STEPS.length - 1) show(i + 1); else if (dx > 0 && i > 0) show(i - 1);
  }, { passive: true });
  document.addEventListener('keydown', function onKey(e) {
    if (!root) { document.removeEventListener('keydown', onKey); return; }
    if (e.key === 'Escape') stop();
    else if (e.key === 'ArrowRight' && i < STEPS.length - 1) show(i + 1);
    else if (e.key === 'ArrowLeft' && i > 0) show(i - 1);
  });

  show(0);
}
