// Culina-Fit Stufe 1: lokaler Kalorien- & Makro-Tracker mit Ziel-Rechner und Rezept-Empfehlungen (0 € / 0 KI).

const KEY = 'culina.tracker';
const MAX_DAYS = 180;

export const GOALS = ['lose', 'maintain', 'gain'];
export const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];
export const ACTIVITIES = { low: 1.35, mid: 1.55, high: 1.75 };

export const MICRO_DEFS = [
  { id: 'sugar', unit: 'g', ref: 50, kind: 'max', max: 100, dec: 1 },
  { id: 'satFat', unit: 'g', ref: 20, kind: 'max', max: 100, dec: 1 },
  { id: 'salt', unit: 'g', ref: 6, kind: 'max', max: 50, dec: 2 },
  { id: 'vitC', unit: 'mg', ref: 100, kind: 'target', max: 2000, dec: 1 },
  { id: 'vitD', unit: 'µg', ref: 20, kind: 'target', max: 200, dec: 1 },
  { id: 'iron', unit: 'mg', ref: 14, kind: 'target', max: 100, dec: 1 },
  { id: 'calcium', unit: 'mg', ref: 1000, kind: 'target', max: 4000, dec: 0 },
  { id: 'magnesium', unit: 'mg', ref: 350, kind: 'target', max: 1500, dec: 0 },
];

export function normMicros(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  let any = false;
  for (const def of MICRO_DEFS) {
    const n = Number(raw[def.id]);
    const val = Number.isFinite(n) && n > 0 ? Math.min(def.max, n) : 0;
    const f = 10 ** def.dec;
    const rounded = Math.round(val * f) / f;
    out[def.id] = rounded;
    if (rounded > 0) any = true;
  }
  return any ? out : null;
}

export function scaleMicros(micros, mult = 1) {
  if (!micros || typeof micros !== 'object') return null;
  const m = Math.max(0.01, Number(mult) || 1);
  const out = {};
  let any = false;
  for (const def of MICRO_DEFS) {
    const f = 10 ** def.dec;
    const val = Math.max(0, Math.round((Number(micros[def.id]) || 0) * m * f) / f);
    out[def.id] = val;
    if (val > 0) any = true;
  }
  return any ? out : null;
}

export const DEFAULT_TARGETS = {
  kcal: 2000,
  protein: 120,
  carbs: 220,
  fat: 65,
  fiber: 30,
};

const clampInt = (v, min = 0, max = 20000) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n)));
};
const clampNum = (v, min = 0, max = 5000) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n * 10) / 10));
};
const uid = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);

export function todayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidDateKey(key) {
  return typeof key === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(key);
}

export function shiftDateKey(key, deltaDays) {
  const base = isValidDateKey(key) ? key : todayKey();
  const [y, m, d] = base.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12, 0, 0);
  dt.setDate(dt.getDate() + (Number(deltaDays) || 0));
  return todayKey(dt);
}

function normTargets(t = {}) {
  return {
    kcal: clampInt(t.kcal ?? DEFAULT_TARGETS.kcal, 800, 10000),
    protein: clampInt(t.protein ?? DEFAULT_TARGETS.protein, 20, 500),
    carbs: clampInt(t.carbs ?? DEFAULT_TARGETS.carbs, 0, 1200),
    fat: clampInt(t.fat ?? DEFAULT_TARGETS.fat, 15, 400),
    fiber: clampInt(t.fiber ?? DEFAULT_TARGETS.fiber, 5, 150),
  };
}

function normProfile(p) {
  if (!p || typeof p !== 'object') return null;
  const age = clampInt(p.age, 12, 110);
  const heightCm = clampInt(p.heightCm, 100, 240);
  const weightKg = clampNum(p.weightKg, 25, 300);
  const sex = p.sex === 'm' || p.sex === 'f' || p.sex === 'd' ? p.sex : 'd';
  const activity = ACTIVITIES[p.activity] ? p.activity : 'mid';
  if (!age || !heightCm || !weightKg) return null;
  return { sex, age, heightCm, weightKg, activity };
}

// Unter 18 oder bei Untergewicht (BMI unter 18,5) rechnet Culina nie auf Abnehmen.
export function loseBlocked(profile) {
  if (!profile) return null;
  if (profile.age < 18) return 'minor';
  const m = profile.heightCm / 100;
  return profile.weightKg / (m * m) < 18.5 ? 'underweight' : null;
}

function normEntry(e) {
  if (!e || typeof e !== 'object' || !e.id) return null;
  const title = String(e.title || '').trim().slice(0, 140);
  if (!title) return null;
  return {
    id: String(e.id),
    at: typeof e.at === 'string' ? e.at : new Date().toISOString(),
    meal: MEALS.includes(e.meal) ? e.meal : 'lunch',
    recipeId: e.recipeId ? String(e.recipeId) : '',
    title,
    amount: clampNum(e.amount ?? 1, 0.1, 20),
    basis: e.basis === '100g' ? '100g' : 'serving',
    grams: clampInt(e.grams || 0, 0, 5000),
    unit: e.unit === 'ml' ? 'ml' : 'g',
    kcal: clampInt(e.kcal, 0, 10000),
    protein: clampNum(e.protein, 0, 500),
    carbs: clampNum(e.carbs, 0, 1000),
    fat: clampNum(e.fat, 0, 500),
    fiber: clampNum(e.fiber, 0, 200),
    micros: normMicros(e.micros),
    barcode: e.barcode ? String(e.barcode).replace(/\D+/g, '').slice(0, 24) : '',
  };
}

// ---------- Wasser: je Tag eine Liste einzelner Mengen in ml
const clampGoal = (v) => (Number(v) > 0 ? clampInt(v, 500, 6000) : 0); // 0 = automatisch

function normWater(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, list] of Object.entries(raw)) {
    if (!isValidDateKey(k) || !Array.isArray(list)) continue;
    const clean = list.filter((x) => x && x.id && Number(x.ml) > 0).map((x) => ({ id: String(x.id), ml: clampInt(x.ml, 1, 3000) }));
    if (clean.length) out[k] = clean;
  }
  return out;
}

// Eigenes Ziel, sonst 35 ml je Kilogramm (1,5 bis 3,5 l), sonst 2 l
export function waterGoalFor(state = getState()) {
  if (state.waterGoal) return state.waterGoal;
  const kg = state.profile?.weightKg;
  return kg ? Math.max(1500, Math.min(3500, Math.round((kg * 35) / 100) * 100)) : 2000;
}

export function waterFor(dateKey = todayKey()) {
  return (getState().water[dateKey] || []).reduce((sum, x) => sum + x.ml, 0);
}

export function addWater(dateKey, ml) {
  const k = isValidDateKey(dateKey) ? dateKey : todayKey();
  if (!(Number(ml) > 0)) return false;
  const s = getState();
  (s.water[k] ||= []).push({ id: uid(), ml: Number(ml) });
  saveState(s);
  return true;
}

export function removeLastWater(dateKey) {
  const s = getState();
  const list = s.water[dateKey];
  if (!list?.length) return;
  list.pop();
  if (!list.length) delete s.water[dateKey];
  saveState(s);
}

function emptyState() {
  return {
    configured: false,
    goal: 'maintain',
    targets: { ...DEFAULT_TARGETS },
    profile: null,
    days: {},
    water: {},
    waterGoal: 0,
  };
}

function normState(raw) {
  if (!raw || typeof raw !== 'object') return emptyState();
  const goal = GOALS.includes(raw.goal) ? raw.goal : 'maintain';
  const days = {};
  if (raw.days && typeof raw.days === 'object') {
    for (const [k, list] of Object.entries(raw.days)) {
      if (!isValidDateKey(k) || !Array.isArray(list)) continue;
      const clean = list.map(normEntry).filter(Boolean);
      if (clean.length) days[k] = clean;
    }
  }
  const profile = normProfile(raw.profile);
  const out = { configured: Boolean(raw.configured), goal, targets: normTargets(raw.targets), profile, days, water: normWater(raw.water), waterGoal: clampGoal(raw.waterGoal) };
  // Auch gespeicherte oder importierte Ziele dürfen dann nicht unter dem Erhaltungsbedarf liegen
  if (loseBlocked(profile)) {
    if (out.goal === 'lose') out.goal = 'maintain';
    const keep = estimateTargets({ ...profile, goal: 'maintain' });
    if (out.targets.kcal < keep.targets.kcal) out.targets = keep.targets;
  }
  return out;
}

function pruneOldDays(state) {
  for (const map of [state.days, state.water]) {
    const keys = Object.keys(map).sort();
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_DAYS))) delete map[k];
  }
  return state;
}

export function getState() {
  try {
    const v = localStorage.getItem(KEY);
    return v ? normState(JSON.parse(v)) : emptyState();
  } catch {
    return emptyState();
  }
}

export function saveState(state) {
  const clean = pruneOldDays(normState(state));
  try { localStorage.setItem(KEY, JSON.stringify(clean)); } catch { /* voll */ }
  return clean;
}

export function hasConfigured() {
  return getState().configured;
}

export function setGoals({ goal, targets, profile = undefined, waterGoal = undefined } = {}) {
  const s = getState();
  if (waterGoal !== undefined) s.waterGoal = waterGoal;
  s.configured = true;
  if (GOALS.includes(goal)) s.goal = goal;
  if (targets) s.targets = normTargets(targets);
  if (profile !== undefined) s.profile = profile ? normProfile(profile) : null;
  return saveState(s);
}

// Schätzt Tagesbedarf nach Mifflin-St Jeor mit gesundheitlichen Untergrenzen.
export function estimateTargets({ sex = 'd', age = 30, heightCm = 172, weightKg = 72, activity = 'mid', goal = 'maintain' } = {}) {
  const prof = normProfile({ sex, age, heightCm, weightKg, activity });
  if (!prof) return null;
  const sOffset = prof.sex === 'm' ? 5 : prof.sex === 'f' ? -161 : -78;
  const bmr = 10 * prof.weightKg + 6.25 * prof.heightCm - 5 * prof.age + sOffset;
  const tdee = bmr * (ACTIVITIES[prof.activity] || 1.55);
  const blocked = loseBlocked(prof);
  let g = GOALS.includes(goal) ? goal : 'maintain';
  if (blocked && g === 'lose') g = 'maintain';
  const rawKcal = g === 'lose' ? tdee - 400 : g === 'gain' ? tdee + 250 : tdee;
  const floor = prof.sex === 'm' ? 1500 : prof.sex === 'f' ? 1200 : 1350;
  const clampedLow = rawKcal < floor;
  const kcal = Math.round(Math.max(floor, rawKcal) / 10) * 10;

  let protein;
  let fat;
  if (g === 'lose') {
    protein = Math.round(Math.max(kcal * 0.28 / 4, Math.min(200, prof.weightKg * 1.8)));
    fat = Math.round((kcal * 0.27) / 9);
  } else if (g === 'gain') {
    protein = Math.round(Math.max(kcal * 0.25 / 4, Math.min(220, prof.weightKg * 1.8)));
    fat = Math.round((kcal * 0.26) / 9);
  } else {
    protein = Math.round((kcal * 0.24) / 4);
    fat = Math.round((kcal * 0.30) / 9);
  }
  const carbs = Math.max(40, Math.round((kcal - protein * 4 - fat * 9) / 4));
  const fiber = g === 'gain' ? 32 : 30;
  return {
    profile: prof,
    goal: g,
    targets: normTargets({ kcal, protein, carbs, fat, fiber }),
    floor,
    clampedLow,
    blocked,
  };
}

export function minSafeKcal(profile) {
  if (profile?.sex === 'm') return 1500;
  if (profile?.sex === 'f') return 1200;
  return 1200;
}

export function isLowKcal(kcal, profile) {
  return Number(kcal) > 0 && Number(kcal) < minSafeKcal(profile);
}

export function entriesFor(dateKey = todayKey()) {
  const s = getState();
  return s.days[dateKey] ? [...s.days[dateKey]] : [];
}

export function addEntry(dateKey, entry) {
  const k = isValidDateKey(dateKey) ? dateKey : todayKey();
  const s = getState();
  const clean = normEntry({ ...entry, id: entry?.id || uid(), at: entry?.at || new Date().toISOString() });
  if (!clean) return null;
  if (!s.days[k]) s.days[k] = [];
  s.days[k].push(clean);
  saveState(s);
  return clean;
}

export function removeEntry(dateKey, id) {
  const k = isValidDateKey(dateKey) ? dateKey : todayKey();
  const s = getState();
  const list = s.days[k];
  if (!list) return null;
  const idx = list.findIndex((x) => x.id === id);
  if (idx < 0) return null;
  const [removed] = list.splice(idx, 1);
  if (!list.length) delete s.days[k];
  saveState(s);
  return removed;
}

export function restoreEntry(dateKey, entry) {
  const k = isValidDateKey(dateKey) ? dateKey : todayKey();
  const s = getState();
  const clean = normEntry(entry);
  if (!clean) return false;
  if (!s.days[k]) s.days[k] = [];
  if (!s.days[k].some((x) => x.id === clean.id)) {
    s.days[k].push(clean);
    s.days[k].sort((a, b) => String(a.at).localeCompare(String(b.at)));
    saveState(s);
  }
  return true;
}

export function totalsFor(dateKey = todayKey()) {
  const list = entriesFor(dateKey);
  const micros = {};
  for (const def of MICRO_DEFS) micros[def.id] = 0;
  let microEntries = 0;
  const out = { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, count: list.length, micros, microEntries: 0 };
  for (const e of list) {
    out.kcal += Number(e.kcal) || 0;
    out.protein += Number(e.protein) || 0;
    out.carbs += Number(e.carbs) || 0;
    out.fat += Number(e.fat) || 0;
    out.fiber += Number(e.fiber) || 0;
    if (e.micros) {
      microEntries++;
      for (const def of MICRO_DEFS) micros[def.id] += Number(e.micros[def.id]) || 0;
    }
  }
  out.kcal = Math.round(out.kcal);
  out.protein = Math.round(out.protein * 10) / 10;
  out.carbs = Math.round(out.carbs * 10) / 10;
  out.fat = Math.round(out.fat * 10) / 10;
  out.fiber = Math.round(out.fiber * 10) / 10;
  for (const def of MICRO_DEFS) {
    const f = 10 ** def.dec;
    micros[def.id] = Math.round(micros[def.id] * f) / f;
  }
  out.microEntries = microEntries;
  return out;
}

export function weekSummary(endDateKey = todayKey()) {
  const end = isValidDateKey(endDateKey) ? endDateKey : todayKey();
  const s = getState();
  const days = [];
  let sumKcal = 0;
  let sumProt = 0;
  let loggedDays = 0;
  let microDays = 0;
  const microSum = {};
  for (const def of MICRO_DEFS) microSum[def.id] = 0;

  for (let offset = -6; offset <= 0; offset++) {
    const dk = shiftDateKey(end, offset);
    const tot = totalsFor(dk);
    days.push({ dateKey: dk, ...tot });
    if (tot.count > 0) {
      loggedDays++;
      sumKcal += tot.kcal;
      sumProt += tot.protein;
    }
    if (tot.microEntries > 0) {
      microDays++;
      for (const def of MICRO_DEFS) microSum[def.id] += tot.micros[def.id] || 0;
    }
  }

  const microAvg = {};
  for (const def of MICRO_DEFS) {
    const f = 10 ** def.dec;
    microAvg[def.id] = microDays > 0 ? Math.round((microSum[def.id] / microDays) * f) / f : 0;
  }

  return {
    days,
    targetKcal: s.targets.kcal,
    targetProtein: s.targets.protein,
    loggedDays,
    microDays,
    avgKcal: loggedDays > 0 ? Math.round(sumKcal / loggedDays) : 0,
    avgProtein: loggedDays > 0 ? Math.round(sumProt / loggedDays) : 0,
    microAvg,
  };
}

export function remainingFor(dateKey = todayKey()) {
  const s = getState();
  const tot = totalsFor(dateKey);
  return {
    kcal: Math.round(s.targets.kcal - tot.kcal),
    protein: Math.round((s.targets.protein - tot.protein) * 10) / 10,
    carbs: Math.round((s.targets.carbs - tot.carbs) * 10) / 10,
    fat: Math.round((s.targets.fat - tot.fat) * 10) / 10,
    fiber: Math.round((s.targets.fiber - tot.fiber) * 10) / 10,
    targets: s.targets,
    totals: tot,
    goal: s.goal,
    configured: s.configured,
  };
}

export function recipeBasis(recipe) {
  const n = recipe?.nutrition;
  if (!n) return null;
  if (n.perServing?.kcal > 0) {
    return {
      basis: 'serving',
      grams: n.perServing.grams || 0,
      kcal: Number(n.perServing.kcal) || 0,
      protein: Number(n.perServing.protein) || 0,
      carbs: Number(n.perServing.carbs) || 0,
      fat: Number(n.perServing.fat) || 0,
      fiber: Number(n.perServing.fiber) || 0,
      micros: normMicros(n.perServing.micros),
    };
  }
  if (n.per100g?.kcal > 0) {
    return {
      basis: '100g',
      grams: 100,
      kcal: Number(n.per100g.kcal) || 0,
      protein: Number(n.per100g.protein) || 0,
      carbs: Number(n.per100g.carbs) || 0,
      fat: Number(n.per100g.fat) || 0,
      fiber: Number(n.per100g.fiber) || 0,
      micros: normMicros(n.per100g.micros),
    };
  }
  return null;
}

export function scaleNutrition(base, mult = 1) {
  const m = Math.max(0.1, Number(mult) || 1);
  return {
    basis: base.basis,
    grams: Math.round((base.grams || 0) * m),
    kcal: Math.round(base.kcal * m),
    protein: Math.round(base.protein * m * 10) / 10,
    carbs: Math.round(base.carbs * m * 10) / 10,
    fat: Math.round(base.fat * m * 10) / 10,
    fiber: Math.round(base.fiber * m * 10) / 10,
    micros: scaleMicros(base.micros, m),
  };
}

export function defaultMealSlot(date = new Date()) {
  const h = date.getHours();
  if (h < 10) return 'breakfast';
  if (h < 15) return 'lunch';
  if (h >= 17 && h < 22) return 'dinner';
  return 'snack';
}

// 0 € / 0 KI: bewertet eigene Rezepte anhand des verbleibenden Tagesbudgets und Ziels.
export function recommendRecipes(recipes, remaining, goal = 'maintain', { limit = 6 } = {}) {
  const remKcal = Number(remaining?.kcal ?? 0);
  const remProt = Number(remaining?.protein ?? 0);
  const g = GOALS.includes(goal) ? goal : 'maintain';
  const scored = [];
  for (const r of recipes || []) {
    const base = recipeBasis(r);
    if (!base || base.kcal <= 0) continue;
    const fits = remKcal <= 0 ? base.kcal <= 350 : base.kcal <= remKcal + 40;
    const pRatio = (base.protein * 100) / base.kcal; // g Eiweiß pro 100 kcal
    const fiberBonus = Math.min(18, base.fiber * 2);
    let score = 0;

    if (fits) score += 50;
    else {
      const over = base.kcal - Math.max(0, remKcal);
      score += Math.max(0, 28 - over / 25);
    }

    if (g === 'lose') {
      score += Math.min(32, pRatio * 3.8) + fiberBonus * 0.8;
      if (base.kcal <= 450) score += 10;
    } else if (g === 'gain') {
      score += Math.min(36, base.protein * 0.9) + Math.min(14, base.kcal / 65);
    } else {
      const fitDelta = remKcal > 0 ? Math.abs(Math.min(remKcal, 650) - base.kcal) : base.kcal;
      score += Math.max(0, 26 - fitDelta / 30) + Math.min(16, pRatio * 2) + fiberBonus * 0.4;
    }

    if (remProt > 15 && base.protein >= 20) score += 8;

    const tags = [];
    if (fits) tags.push('fits');
    if (pRatio >= 7 || base.protein >= 28) tags.push('protein');
    else if (base.kcal <= 380) tags.push('light');

    scored.push({ recipe: r, nutrition: base, fits, score: Math.round(score), tags });
  }
  scored.sort((a, b) => (Number(b.fits) - Number(a.fits)) || (b.score - a.score) || (a.nutrition.kcal - b.nutrition.kcal));
  return scored.slice(0, limit);
}

// Löscht Ziele, Körperdaten und Tagebuch auf diesem Gerät.
export function clearAll() {
  try { localStorage.removeItem(KEY); } catch { /* egal */ }
}

export function exportState() {
  return getState();
}

export function importState(raw) {
  if (!raw || typeof raw !== 'object') return false;
  const incoming = normState(raw);
  const cur = getState();
  if (!cur.configured && incoming.configured) {
    cur.configured = true;
    cur.goal = incoming.goal;
    cur.targets = incoming.targets;
    cur.profile = incoming.profile;
  }
  for (const [day, list] of Object.entries(incoming.days)) {
    const have = new Set((cur.days[day] || []).map((x) => x.id));
    const merged = [...(cur.days[day] || []), ...list.filter((x) => !have.has(x.id))];
    if (merged.length) {
      merged.sort((a, b) => String(a.at).localeCompare(String(b.at)));
      cur.days[day] = merged;
    }
  }
  if (!cur.waterGoal) cur.waterGoal = incoming.waterGoal;
  for (const [day, list] of Object.entries(incoming.water)) {
    const have = new Set((cur.water[day] || []).map((x) => x.id));
    cur.water[day] = [...(cur.water[day] || []), ...list.filter((x) => !have.has(x.id))];
  }
  saveState(cur);
  return true;
}
