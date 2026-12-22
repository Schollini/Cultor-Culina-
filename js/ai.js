// Rezepte über Google Gemini: aus Fotos von Kochbuchseiten, aus Video-Links und aus Text.
// Der Schlüssel liegt nur auf diesem Gerät.
import { getLang, t as tr_ } from './i18n.js';

const KEY_STORE = 'culina.geminiKey';
const MODEL_STORE = 'culina.geminiModel';
// Cultor Flora und Cultor TCG laufen unter derselben Adresse: deren Schlüssel kann man übernehmen
const OTHER_KEYS = ['pflanzen.geminiKey', 'karten.geminiKey'];
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/';

export const MODELS = [
  { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash (empfohlen)' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (neuer, öfter überlastet)' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (schneller, einfacher)' },
];
export const modelName = (id) => (MODELS.find((m) => m.id === id)?.label || id).replace(/\s*\(.*\)$/, '');

const store = {
  get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* Speicher nicht verfügbar */ } },
};

export function cleanKey(raw) {
  const s = String(raw ?? '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00A0]/g, '')
    .trim();
  const m = s.match(/AIza[0-9A-Za-z_-]{20,}/);
  if (m) return m[0];
  return s.replace(/["'`„“‚‘«»\s]+/g, '');
}
export const looksLikeKey = (k) => /^AIza[0-9A-Za-z_-]{25,}$/.test(cleanKey(k));

export const getKey = () => cleanKey(store.get(KEY_STORE));
export const setKey = (v) => store.set(KEY_STORE, cleanKey(v));
export const hasKey = () => !!getKey();
export const getModel = () => store.get(MODEL_STORE) || MODELS[0].id;
export const setModel = (v) => store.set(MODEL_STORE, (v || '').trim());
export const otherKey = () => OTHER_KEYS.map((k) => cleanKey(store.get(k))).find((k) => k && k !== getKey()) || '';

export class AiError extends Error {}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(new AiError('Das Foto konnte nicht gelesen werden.'));
    r.readAsDataURL(blob);
  });
}

async function call(body, signal, model = getModel(), key = getKey()) {
  const cleaned = cleanKey(key);
  if (!cleaned) throw new AiError('Es ist noch kein Gemini-Schlüssel eingetragen. Du trägst ihn unter Einstellungen ein.');
  if (!/^[\x21-\x7E]+$/.test(cleaned)) throw new AiError('Der Gemini-Schlüssel enthält ungültige Zeichen. Bitte kopiere ihn erneut aus Google AI Studio.');
  let res;
  try {
    res = await fetch(`${ENDPOINT}${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cleaned },
      body: JSON.stringify(body),
      signal,
    });
  } catch (ex) {
    if (ex.name === 'AbortError') throw new AiError('Die KI hat zu lange gebraucht. Versuch es noch einmal.');
    throw new AiError('Keine Verbindung zur KI. Prüf deine Internetverbindung.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* leere Antwort */ }
  if (!res.ok) {
    const msg = data?.error?.message || '';
    const err = new AiError(explainError(res.status, msg, model));
    err.status = res.status;
    err.raw = msg;
    // Google nennt bei „Kontingent aufgebraucht“ oft, wie lange man warten soll (z. B. "34s")
    const delay = (data?.error?.details || []).map((d) => d?.retryDelay).find(Boolean);
    const sec = parseFloat(String(delay || ''));
    if (Number.isFinite(sec)) err.retryAfter = sec;
    throw err;
  }
  return data;
}

function explainError(status, msg, model) {
  const m = msg.toLowerCase();
  if (m.includes('api key not valid') || m.includes('api_key_invalid') || status === 401) return 'Der Gemini-Schlüssel ist ungültig. Prüf ihn in den Einstellungen.';
  if (status === 429 && /\blimit:\s*0\b/i.test(msg)) return 'Dieses Modell oder Werkzeug ist im kostenlosen Gemini-Tarif gerade nicht freigeschaltet. Wähl in den Einstellungen ein anderes Modell (z. B. Gemini 3.5 Flash-Lite).';
  if (status === 429) return 'Das kostenlose Kontingent ist gerade kurz pausiert oder aufgebraucht. Versuch es in einer Minute nochmal oder wähl in den Einstellungen ein anderes Modell.';
  if (status === 404) return `Das Modell „${model}“ ist nicht verfügbar. Wähl in den Einstellungen ein anderes Modell.`;
  if (status === 403 && m.includes('location')) return 'Die KI ist von deinem Standort aus gerade nicht erreichbar.';
  if (status === 403) return 'Der Gemini-Schlüssel hat keine Berechtigung. Erstell unter aistudio.google.com einen neuen Schlüssel.';
  if (status >= 500) return 'Bei Google gibt es gerade eine Störung. Versuch es gleich noch einmal.';
  return `Die KI-Anfrage ist fehlgeschlagen (${status}). ${msg.slice(0, 200)}`.trim();
}

function textOf(data) {
  const cand = data?.candidates?.[0];
  const text = (cand?.content?.parts || []).map((p) => (p.thought ? '' : p.text || '')).join('');
  if (!text) {
    const reason = cand?.finishReason || data?.promptFeedback?.blockReason;
    throw new AiError(reason === 'SAFETY' ? 'Die KI hat dieses Foto abgelehnt. Versuch ein anderes Foto.' : 'Die KI hat keine Antwort geliefert. Versuch es noch einmal.');
  }
  return text;
}

function parseJson(text) {
  const clean = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    return JSON.parse(clean);
  } catch {
    const start = clean.indexOf('{');
    const end = clean.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try { return JSON.parse(clean.slice(start, end + 1)); } catch { /* unten */ }
    }
    throw new AiError('Die Antwort der KI war unvollständig. Versuch es noch einmal.');
  }
}

const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); reject(new AiError('Die KI hat zu lange gebraucht. Versuch es noch einmal.')); }, { once: true });
});

const retryable = (ex) => ex instanceof AiError && (ex.status >= 500 || ex.status === 429 || ex.status === 404);

// Feste Obergrenzen für alles zusammen (nicht pro Versuch)
export const LIMIT_TEXT = 30000; // Text, Rezeptseiten, TikTok
export const LIMIT_VIDEO = 90000; // YouTube und eigene Videos
export const LIMIT_PHOTO = 90000; // mehrere Kochbuchseiten auf einmal
const HEDGE_PHOTO_MS = 20000; // viele Fotos: Ersatzmodell später, sonst zählt jedes Einlesen doppelt
const HEDGE_MS = 8000; // so lange wartet die App, bevor sie zusätzlich ein zweites Modell fragt
const TOO_SLOW = 'Die KI hat zu lange gebraucht. Versuch es noch einmal.';

// Abbruch-Signal mit Zeitlimit, das auch mit einem übergeordneten Limit abbricht
export function timeLimit(ms, parent = null) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, Math.max(0, ms));
  if (parent?.aborted) abort();
  else parent?.addEventListener('abort', abort, { once: true });
  return {
    signal: controller.signal,
    done: () => { clearTimeout(timer); parent?.removeEventListener('abort', abort); },
  };
}

// Erst das gewählte Modell. Antwortet es nach 8 s nicht, läuft zusätzlich ein zweites mit und die
// erste brauchbare Antwort gewinnt. Bei Serverfehler oder Kontingent kommt sofort das nächste dran.
// strong: nicht auf das einfachere Modell (Flash-Lite) ausweichen, das schlechter liest.
const isLite = (id) => /lite/i.test(id);
function withFallback(run, signal, { strong = false, hedgeMs = HEDGE_MS } = {}) {
  const first = getModel();
  const queue = [first, ...MODELS.map((m) => m.id).filter((id) => id !== first && !(strong && isLite(id)))];
  return new Promise((resolve, reject) => {
    const open = new Set();
    const retried = new Set();
    let lastErr = null;
    let settled = false;
    let hedgeTimer = 0;
    let retryTimer = 0;
    let onAbort = null;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(hedgeTimer);
      clearTimeout(retryTimer);
      signal?.removeEventListener('abort', onAbort);
      open.forEach((c) => c.abort());
      fn(value);
    };
    onAbort = () => finish(reject, new AiError(TOO_SLOW));
    const start = () => {
      const model = queue.shift();
      const controller = new AbortController();
      open.add(controller);
      Promise.resolve()
        .then(() => run(model, controller.signal))
        .then((data) => finish(resolve, { data, model }), (ex) => {
          open.delete(controller);
          if (settled) return;
          lastErr = ex;
          if (!retryable(ex)) {
            if (!open.size) finish(reject, ex);
            return;
          }
          // Serverfehler sind oft nach Sekunden vorbei: dasselbe Modell am Ende noch einmal
          if (ex.status >= 500 && !retried.has(model)) { retried.add(model); queue.push(model); }
          if (open.size) return;
          if (!queue.length) {
            if (lastErr instanceof AiError) lastErr.message = `Keines der KI-Modelle hat geantwortet. ${lastErr.message}`;
            finish(reject, lastErr);
            return;
          }
          if (retried.has(queue[0])) retryTimer = setTimeout(start, 1500); else start();
        });
    };
    if (signal?.aborted) { onAbort(); return; }
    signal?.addEventListener('abort', onAbort, { once: true });
    start();
    if (hedgeMs) hedgeTimer = setTimeout(() => { if (!settled && open.size === 1 && queue.length) start(); }, hedgeMs);
  });
}

// Schnelle, robuste Schlüsselprüfung direkt gegen GET /v1beta/models (kein Token-Verbrauch,
// immun gegen Modell-503/429-Überlastung; wartet bei brandneuen Schlüsseln kurz auf Google-Aktivierung).
export async function testKey(rawKey, { onStatus = null } = {}) {
  const key = cleanKey(rawKey);
  if (!key) throw new AiError('Füg zuerst den Gemini-Schlüssel ein.');
  if (!/^[\x21-\x7E]+$/.test(key) || key.length < 20 || /^https?:\/\//i.test(key)) {
    throw new AiError('Das sieht nicht nach einem Gemini-Schlüssel aus. Er beginnt mit „AIza“ und hat etwa 39 Zeichen.');
  }

  const delays = [1500, 2500, 3500];
  const maxAttempts = looksLikeKey(key) ? delays.length + 1 : 2;
  let lastErr = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (attempt > 1) onStatus?.(attempt, maxAttempts);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=20', {
        method: 'GET',
        headers: { 'x-goog-api-key': key },
        signal: controller.signal,
      });
      if (res.ok) {
        let model = getModel();
        try {
          const data = await res.json();
          const avail = new Set((data?.models || []).map((m) => String(m?.name || '').replace(/^models\//, '')));
          if (avail.size && !avail.has(model)) {
            model = MODELS.find((m) => avail.has(m.id))?.id || model;
          }
        } catch { /* egal */ }
        return { key, model };
      }
      // 429 bedeutet: Schlüssel wurde von Google akzeptiert, nur das Limit ist kurz pausiert
      if (res.status === 429) return { key, model: getModel() };

      let data = null;
      try { data = await res.json(); } catch { /* leer */ }
      const msg = data?.error?.message || '';
      const err = new AiError(explainError(res.status, msg, getModel()));
      err.status = res.status;
      err.raw = msg;
      lastErr = err;

      const isLocation = res.status === 403 && /location/i.test(msg);
      const canRetry = !isLocation && (res.status >= 500 || (looksLikeKey(key) && (res.status === 400 || res.status === 401 || res.status === 403)));
      if (!canRetry || attempt >= maxAttempts) throw err;
    } catch (ex) {
      if (ex instanceof AiError) {
        lastErr = ex;
        if (attempt >= maxAttempts) throw ex;
      } else {
        lastErr = new AiError(ex?.name === 'AbortError'
          ? 'Google antwortet gerade langsam. Versuch es gleich noch einmal.'
          : 'Keine Verbindung zur KI. Prüf deine Internetverbindung.');
        if (attempt >= maxAttempts) throw lastErr;
      }
    } finally {
      clearTimeout(timer);
    }
    await sleep(delays[attempt - 1] || 2000);
  }
  throw lastErr || new AiError('Der Gemini-Schlüssel konnte nicht geprüft werden.');
}

// ---------- Sealed-Produkte (Booster, Display, Elite-Trainer-Box, Tin …)


// ---------- Rezepte

const INGREDIENT = {
  type: 'object',
  properties: {
    amount: { type: 'number', description: 'Menge als Zahl (0,5 für ½); 0, wenn keine Menge angegeben ist („Salz nach Geschmack“)' },
    unit: { type: 'string', description: 'Einheit kurz: g, kg, ml, l, EL, TL, Prise, Stück, Bund, Dose, Zehe … oder leer' },
    name: { type: 'string', description: 'Zutat, z. B. „Mehl (Type 405)“' },
    note: { type: 'string', description: 'Zusatz wie „fein gehackt“ oder „zimmerwarm“, sonst leer' },
    group: { type: 'string', description: 'Gruppe, falls das Rezept die Zutaten gliedert (z. B. „Für den Teig“), sonst leer' },
  },
  required: ['amount', 'unit', 'name', 'note', 'group'],
};

const MICROS_SCHEMA = {
  type: 'object',
  description: 'Optionale geschätzte Kern-Mikronährstoffe (nur ungefähre Richtwerte)',
  properties: {
    sugar: { type: 'number', description: 'Zucker in g' },
    satFat: { type: 'number', description: 'Gesättigte Fettsäuren in g' },
    salt: { type: 'number', description: 'Salz in g' },
    vitC: { type: 'number', description: 'Vitamin C in mg' },
    vitD: { type: 'number', description: 'Vitamin D in µg' },
    iron: { type: 'number', description: 'Eisen in mg' },
    calcium: { type: 'number', description: 'Kalzium in mg' },
    magnesium: { type: 'number', description: 'Magnesium in mg' },
  },
};

const NUTRITION_FIELDS = {
  kcal: { type: 'integer', description: 'Kalorien (kcal)' },
  protein: { type: 'number', description: 'Eiweiß in Gramm' },
  carbs: { type: 'number', description: 'Kohlenhydrate in Gramm' },
  fat: { type: 'number', description: 'Fett in Gramm' },
  fiber: { type: 'number', description: 'Ballaststoffe in Gramm' },
  micros: MICROS_SCHEMA,
};

const NUTRITION_BLOCK = {
  type: 'object',
  properties: NUTRITION_FIELDS,
  required: ['kcal', 'protein', 'carbs', 'fat', 'fiber'],
};

const NUTRITION_SCHEMA = {
  type: 'object',
  description: 'Ungefähre Nährwerte des fertigen Gerichts pro 100 g und pro Portion',
  properties: {
    per100g: NUTRITION_BLOCK,
    perServing: {
      type: 'object',
      properties: {
        ...NUTRITION_FIELDS,
        grams: { type: 'integer', description: 'Ungefähres Gewicht einer Portion des fertigen Gerichts in Gramm' },
      },
      required: ['kcal', 'protein', 'carbs', 'fat', 'fiber', 'grams'],
    },
    note: { type: 'string', description: 'Kurzer Hinweis (max. 1 Satz), falls Mengen geschätzt wurden, sonst leer' },
  },
  required: ['per100g', 'perServing', 'note'],
};

// Kategorien wie in js/catalog.js (CATEGORIES)
export const CATEGORY_IDS = ['pasta', 'reis', 'kartoffeln', 'haehnchen', 'schwein', 'rind', 'fleisch', 'fisch', 'dessert', 'backen', 'plaetzchen', 'vegetarisch', 'vegan'];
// Küchen wie in js/catalog.js (CUISINES) plus „none“
export const CUISINE_IDS = ['italienisch', 'deutsch', 'osteuropaeisch', 'asiatisch', 'mexikanisch', 'indisch', 'griechisch', 'tuerkisch', 'orientalisch', 'franzoesisch', 'amerikanisch', 'spanisch', 'none'];

const RECIPE_SCHEMA = {
  type: 'object',
  properties: {
    isRecipe: { type: 'boolean', description: 'Ist ein Rezept zu erkennen?' },
    title: { type: 'string' },
    description: { type: 'string', description: 'Ein bis zwei Sätze, worum es geht und wie es schmeckt' },
    servings: { type: 'integer', description: 'Portionen laut Rezept; 0, wenn unbekannt' },
    prepMinutes: { type: 'integer', description: 'Vorbereitung in Minuten; 0, wenn unbekannt' },
    totalMinutes: { type: 'integer', description: 'Gesamtzeit in Minuten (mit Garen, ohne lange Kühlzeiten); 0, wenn unbekannt' },
    difficulty: { type: 'string', enum: ['leicht', 'mittel', 'anspruchsvoll', ''] },
    ingredients: { type: 'array', items: INGREDIENT },
    steps: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' }, minutes: { type: 'integer', description: 'Nur eine in der Vorlage genannte Wartezeit oder Garzeit dieses Schritts in Minuten (auch im Schritttext nennen), sonst 0' } }, required: ['text', 'minutes'] } },
    tags: { type: 'array', items: { type: 'string' }, description: 'Bis zu 4 Stichworte, gern inkl. Kategorie & Land/Küche, z. B. „italienisch“, „Dessert“, „Backen“, „Plätzchen“, „Pasta“, „vegetarisch“, „schnell“' },
    nutrition: NUTRITION_SCHEMA,
    categories: {
      type: 'array',
      items: { type: 'string', enum: CATEGORY_IDS },
      description: 'Alle passenden Kategorien. Grundzutat nur, wenn sie wirklich als Zutat drin ist: pasta = Nudeln aller Art (nicht bei Gerichten, die nur „Lasagne“ o. ä. heißen, aber keine Nudeln haben, z. B. Sushi- oder Zucchini-Lasagne), reis = Reis als Zutat (auch Sushi-Reis, Risotto), kartoffeln = Kartoffeln/Süßkartoffeln. haehnchen/schwein/rind = dieses Fleisch, fleisch = irgendein Fleisch, fisch = Fisch oder Meeresfrüchte als Zutat (nicht nur Fisch- oder Austernsauce zum Würzen). dessert = Nachspeise/Süßspeise, backen = Gebackenes (Kuchen, Brot, Gebäck), plaetzchen = Kekse/Plätzchen. vegetarisch = ohne Fleisch und Fisch, vegan = ohne jedes tierische Produkt.',
    },
    cuisine: {
      type: 'string',
      enum: CUISINE_IDS,
      description: 'Genau EINE Herkunftsküche des Gerichts. Nennt Titel, Video oder Seite eine Herkunft (z. B. „türkische Version“), gilt diese. Einzelne Zutaten wie Mozzarella oder Sojasauce bestimmen die Küche nicht. „none“, wenn keine eindeutig passt.',
    },
    language: { type: 'string', description: 'Sprache der Vorlage als Kürzel' },
    dishPhoto: {
      type: 'object',
      description: 'Foto des fertigen Gerichts auf den Seiten, falls vorhanden',
      properties: { page: { type: 'integer', description: 'Nummer des Fotos (ab 0), auf dem es ist; -1, wenn keins' }, box: { type: 'array', items: { type: 'integer' }, description: '[ymin, xmin, ymax, xmax] 0–1000' } },
      required: ['page', 'box'],
    },
    problem: { type: 'string', description: 'Was nicht lesbar war oder fehlt, sonst leer' },
    imageQuery: { type: 'array', items: { type: 'string' }, description: '2 bis 3 kurze ENGLISCHE Suchbegriffe für ein Foto dieses Gerichts, vom genauen zum allgemeinen, z. B. ["salmon rice bowl avocado", "salmon poke bowl", "rice bowl"]' },
  },
  required: ['isRecipe', 'title', 'description', 'servings', 'prepMinutes', 'totalMinutes', 'difficulty', 'ingredients', 'steps', 'tags', 'nutrition', 'categories', 'cuisine', 'language', 'dishPhoto', 'problem', 'imageQuery'],
};

const LANG_RULE = {
  de: 'Schreib alle Texte (Titel, Beschreibung, Zutaten, Schritte, Stichworte, nutrition.note, problem) auf Deutsch; ist die Vorlage in einer anderen Sprache, übersetze sie natürlich ins Deutsche und rechne amerikanische Maße (cups, oz, °F) in Gramm, Milliliter und °C um. Lass difficulty immer bei einem der Enum-Werte leicht/mittel/anspruchsvoll.',
  en: 'Write all text fields (title, description, ingredients, steps, tags, nutrition.note, problem) in natural English; if the source is in another language, translate it cleanly into English and convert US cups/oz/°F into metric grams (g), ml, and °C. Keep difficulty as one of the schema enum values leicht/mittel/anspruchsvoll.',
  ru: 'Пиши все текстовые поля (title, description, ingredients, steps, tags, nutrition.note, problem) на естественном русском языке; если оригинал на другом языке, переведи его на русский и переведи американские меры (cups, oz, °F) в граммы (г), миллилитры (мл) и °C. Поле difficulty оставь одним из значений схемы leicht/mittel/anspruchsvoll.',
};

export function rulesForLang(lang = getLang()) {
  return [
    LANG_RULE[lang] || LANG_RULE.de,
    'Übernimm Mengen genau so wie angegeben, erfinde keine. Fehlen Mengen, lass amount 0.',
    'Schritte kurz und klar, ein Arbeitsschritt pro Eintrag, in der richtigen Reihenfolge. Nenne Temperaturen und Zeiten. Steht in der Vorlage eine Zeit (Backen, Braten, Kochen, Ruhen, Marinieren), schreib sie in den Text dieses Schritts (z. B. „ca. 20 Minuten“) und setz minutes auf diese Zeit. Erfinde keine Zeit: steht keine in der Vorlage, ist minutes 0.',
    'nutrition: Schätze realistische Nährwerte des fertigen Gerichts pro 100 g (per100g) und pro Portion inkl. Portionsgewicht in Gramm (perServing) anhand der Zutaten und Mengen. Fehlen Mengen, nutze typische Mengen und vermerke das kurz in nutrition.note.',
    'Ist kein Rezept zu erkennen, setze isRecipe auf false und beschreib in problem, warum.',
  ];
}

export function normNutrition(n) {
  if (!n || typeof n !== 'object') return null;
  const int0 = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : 0);
  const num1 = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v) * 10) / 10) : 0);
  const p100 = n.per100g || {};
  const pSrv = n.perServing || {};
  const normM = (m) => {
    if (!m || typeof m !== 'object') return null;
    const cap = (v, max, dec = 1) => {
      const x = Number(v);
      if (!Number.isFinite(x) || x <= 0) return 0;
      const f = 10 ** dec;
      return Math.min(max, Math.round(x * f) / f);
    };
    const out = {
      sugar: cap(m.sugar, 100, 1),
      satFat: cap(m.satFat, 100, 1),
      salt: cap(m.salt, 50, 2),
      vitC: cap(m.vitC, 2000, 1),
      vitD: cap(m.vitD, 200, 1),
      iron: cap(m.iron, 100, 1),
      calcium: cap(m.calcium, 4000, 0),
      magnesium: cap(m.magnesium, 1500, 0),
    };
    return Object.values(out).some((v) => v > 0) ? out : null;
  };
  const per100g = {
    kcal: int0(p100.kcal),
    protein: num1(p100.protein),
    carbs: num1(p100.carbs),
    fat: num1(p100.fat),
    fiber: num1(p100.fiber),
  };
  const m100 = normM(p100.micros);
  if (m100) per100g.micros = m100;
  const perServing = {
    kcal: int0(pSrv.kcal),
    protein: num1(pSrv.protein),
    carbs: num1(pSrv.carbs),
    fat: num1(pSrv.fat),
    fiber: num1(pSrv.fiber),
    grams: int0(pSrv.grams),
  };
  const mSrv = normM(pSrv.micros);
  if (mSrv) perServing.micros = mSrv;
  if (per100g.kcal <= 0 && perServing.kcal <= 0) return null;
  return {
    per100g,
    perServing,
    note: String(n.note ?? '').trim().slice(0, 180),
    estimatedAt: String(n.estimatedAt || new Date().toISOString()),
  };
}

// Die KI sagt nur, wohin die Oberkante der Schrift zeigt; den Drehwinkel (im Uhrzeigersinn) rechnet die App.
// Fragt man sie nach dem Winkel, verwechselt sie leicht 90 und 270 und das Bild steht auf dem Kopf.
const TURN_FOR_TOP = { oben: 0, rechts: 270, unten: 180, links: 90 };

function normRecipe(r) {
  const str = (v) => String(v ?? '').trim();
  const int = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : 0);
  const ingredients = (Array.isArray(r?.ingredients) ? r.ingredients : []).map((i) => ({
    amount: Number(i?.amount) > 0 ? Number(i.amount) : 0, unit: str(i?.unit), name: str(i?.name), note: str(i?.note), group: str(i?.group),
  })).filter((i) => i.name);
  const steps = (Array.isArray(r?.steps) ? r.steps : []).map((s) => (typeof s === 'string' ? { text: str(s), minutes: 0 } : { text: str(s?.text), minutes: int(s?.minutes) })).filter((s) => s.text);
  const dp = r?.dishPhoto;
  // Mengen je Personenzahl (Rezeptkarten mit Spalten 2P/3P/4P)
  const opts = (Array.isArray(r?.servingOptions) ? r.servingOptions : []).map(int);
  const columns = opts.length >= 2 && opts.length <= 6 && opts.every((v, k) => v > 0 && (!k || v > opts[k - 1])) ? opts : null;
  if (columns) {
    (Array.isArray(r.ingredients) ? r.ingredients : []).filter((i) => str(i?.name)).forEach((raw, k) => {
      const a = (Array.isArray(raw.amounts) ? raw.amounts : []).map((v) => (Number(v) > 0 ? Number(v) : 0));
      if (a.length === columns.length && a[0] > 0) Object.assign(ingredients[k], { amount: a[0], amounts: a });
    });
  } else steps.forEach((s) => { s.text = s.text.replace(/\{([^{}|]*)\|[^{}]*\}/g, '$1'); });
  return {
    isRecipe: r?.isRecipe !== false && !!str(r?.title) && (ingredients.length > 0 || steps.length > 0),
    title: str(r?.title),
    description: str(r?.description),
    servings: columns ? columns[0] : int(r?.servings),
    ...(columns ? { servingOptions: columns } : {}),
    prepMinutes: int(r?.prepMinutes),
    totalMinutes: int(r?.totalMinutes),
    difficulty: str(r?.difficulty),
    ingredients,
    steps,
    tags: (Array.isArray(r?.tags) ? r.tags : []).map(str).filter(Boolean).slice(0, 4),
    nutrition: normNutrition(r?.nutrition),
    categories: [...new Set((Array.isArray(r?.categories) ? r.categories : []).map(str).filter((c) => CATEGORY_IDS.includes(c)))],
    cuisine: CUISINE_IDS.includes(str(r?.cuisine)) ? str(r.cuisine) : '',
    textLang: getLang(),
    language: str(r?.language).toLowerCase().slice(0, 2),
    dishPhoto: dp && !dp.person && Number.isInteger(dp.page) && dp.page >= 0 && Array.isArray(dp.box) && dp.box.length === 4 ? { page: dp.page, box: dp.box.map(Number), rotate: TURN_FOR_TOP[dp.textTop] || 0 } : null,
    problem: str(r?.problem),
    imageQuery: (Array.isArray(r?.imageQuery) ? r.imageQuery : []).map(str).filter(Boolean).slice(0, 3),
  };
}

// Gemini 3.6/3.8 Flash denkt standardmäßig auf MEDIUM (~20–60 s pro Anfrage).
// Für Rezepte/Übersetzungen reicht MINIMAL bzw. LOW → 3–6x schneller bei voller Genauigkeit.
export function thinkingConfigFor(model, level = 'MINIMAL') {
  const m = String(model || '').toLowerCase();
  if (!/^gemini-[34]/.test(m)) return undefined;
  const lvl = (m.includes('3.8-flash') || m.includes('gemini-4')) && level === 'MINIMAL' ? 'LOW' : level;
  return { thinkingLevel: lvl };
}

async function structured(parts, { timeoutMs = LIMIT_TEXT, signal = null, thinking = 'MINIMAL', mediaResolution = '', schema = RECIPE_SCHEMA, hedgeMs, normalize = normRecipe } = {}) {
  const limit = timeLimit(timeoutMs, signal);
  const run = async (model, sig) => {
    const generationConfig = { responseMimeType: 'application/json', responseJsonSchema: schema, temperature: 0.2 };
    const tc = thinkingConfigFor(model, thinking);
    if (tc) generationConfig.thinkingConfig = tc;
    if (mediaResolution) generationConfig.mediaResolution = mediaResolution;
    return parseJson(textOf(await call({ contents: [{ role: 'user', parts }], generationConfig }, sig, model)));
  };
  try {
    const { data, model } = await withFallback(run, limit.signal, { hedgeMs });
    return { recipe: normalize(data), model };
  } finally {
    limit.done();
  }
}

// Fotos zusätzlich: Mengen je Personenzahl, Drehung des Titelbilds, keine Personen darauf
const PHOTO_SCHEMA = {
  ...RECIPE_SCHEMA,
  properties: {
    ...RECIPE_SCHEMA.properties,
    servingOptions: { type: 'array', items: { type: 'integer' }, description: 'Nur wenn die Vorlage Mengen für mehrere Personenzahlen nebeneinander nennt (z. B. 2P, 3P, 4P): diese Zahlen aufsteigend, sonst leer' },
    ingredients: {
      type: 'array',
      items: {
        ...INGREDIENT,
        properties: { ...INGREDIENT.properties, amounts: { type: 'array', items: { type: 'number' }, description: 'Menge je Eintrag in servingOptions, gleiche Reihenfolge; leer, wenn servingOptions leer ist' } },
        required: [...INGREDIENT.required, 'amounts'],
      },
    },
    dishPhoto: {
      ...RECIPE_SCHEMA.properties.dishPhoto,
      properties: {
        ...RECIPE_SCHEMA.properties.dishPhoto.properties,
        textTop: { type: 'string', enum: ['oben', 'rechts', 'unten', 'links'], description: 'Schau dir die große Überschrift auf diesem Foto an, so wie es vor dir liegt: Zu welchem Bildrand zeigen die Oberseiten der Buchstaben? Normal lesbar = oben; kopfüber = unten; Zeile läuft von oben nach unten = rechts; Zeile läuft von unten nach oben = links. Ohne Schrift: oben.' },
        person: { type: 'boolean', description: 'Ist im Rahmen box irgendein Teil eines Menschen zu sehen (auch Hände)?' },
      },
      required: ['page', 'box', 'textTop', 'person'],
    },
  },
  required: [...RECIPE_SCHEMA.required, 'servingOptions'],
};

// Eine oder mehrere Fotos von Kochbuchseiten
export async function recipeFromPhotos(blobs, { context = '', timeoutMs = LIMIT_PHOTO, signal = null } = {}) {
  const parts = [];
  for (const b of blobs) parts.push({ inline_data: { mime_type: 'image/jpeg', data: await blobToBase64(b) } });
  parts.push({ text: [
    `Du siehst ${blobs.length > 1 ? `${blobs.length} Fotos (Nummer 0 bis ${blobs.length - 1}) von Seiten (z. B. Vorder- und Rückseite einer Rezeptkarte), die zusammen GENAU EIN Rezept ergeben` : 'ein Foto einer Kochbuch- oder Rezeptseite'}. Lies das Rezept vollständig ab. Die Fotos können gedreht sein.`,
    ...rulesForLang(),
    'dishPhoto: Ist auf einem Foto ein Bild des fertigen Gerichts zu sehen, gib das Foto (page) und den Rahmen (box) genau um dieses Bild an (ohne Text). Nimm das größte, schönste Bild (meist auf der Vorderseite), nie ein kleines Bild eines Zubereitungsschritts und nie ein Bild mit Personen. Sonst page -1 und box leer.',
    'Stehen Mengen für mehrere Personenzahlen da (z. B. Spalten 2P | 3P | 4P): trage die Zahlen in servingOptions ein und gib bei jeder Zutat in amounts die gedruckte Menge je Spalte an (nicht selbst hochrechnen). amount und servings gelten für die kleinste Zahl.',
    'Stehen dann in den Schritten Mengen in der Form „1 TL [1,5 TL | 2 TL]“, schreib sie als {1 TL|1,5 TL|2 TL} mit genau einem Wert je Personenzahl in derselben Reihenfolge. Die geschweiften Klammern nur dafür verwenden.',
    'Zutaten, die nur im Text oder in den Schritten vorkommen (z. B. „Basiszutaten aus Deiner Küche“ wie Butter, Öl, Salz, Milch, Honig), gehören auch in ingredients, mit group „Aus deiner Küche“ (in der Zielsprache) und den Mengen aus den Schritten.',
    'Stehen Nährwerte gedruckt da, übernimm genau diese in nutrition (statt zu schätzen) und vermerke in nutrition.note, dass sie aus der Vorlage stammen.',
    'Schritte, die vor dem ersten nummerierten Schritt stehen (z. B. Gemüse waschen), gehören als erster Schritt dazu.',
    context ? `Das ist der Text zum Beitrag. Nutze ihn zusätzlich zu den Bildern (Titel, Mengen, Zeiten):\n${context.slice(0, 4000)}` : '',
  ].filter(Boolean).join('\n') });
  return structured(parts, { thinking: 'LOW', timeoutMs, signal, schema: PHOTO_SCHEMA, hedgeMs: timeoutMs >= LIMIT_PHOTO ? HEDGE_PHOTO_MS : HEDGE_MS });
}

// Rezept aus Text (z. B. eingefügte Videobeschreibung)
// stepsFromTextOnly: Videobeschreibungen haben oft nur die Zutaten; dann keine Schritte erfinden,
// damit die App sie anschließend aus dem Video holt.
export async function recipeFromText(text, source = '', { timeoutMs = LIMIT_TEXT, signal = null, stepsFromTextOnly = false } = {}) {
  const sourceUrl = cleanRecipeLink(source);
  return structured([{ text: [
    `Hier ist ein Text${sourceUrl ? ` (aus ${sourceUrl})` : ''}, der ein Rezept enthält oder beschreibt. Mach daraus ein vollständiges Rezept.`,
    ...rulesForLang(),
    'Fehlen Mengen im Text, schätze übliche Mengen und schreib das in problem („Mengen geschätzt“). dishPhoto: page -1.',
    'Ignoriere Werbung, Rabattcodes, Links und Aufrufe zum Folgen.',
    stepsFromTextOnly ? 'Wichtig: steps darf NUR Zubereitungsschritte enthalten, die wirklich im Text stehen (auch als Fließtext oder ein langer Satz). Stehen keine im Text, gib steps als leere Liste zurück und erfinde keine.' : '',
    '',
    String(text).slice(0, 20000),
  ].join('\n') }], { thinking: 'MINIMAL', timeoutMs, signal });
}

// Koch-Videos sind oft Unterhaltung: Comedy, Werbung, Nachkochen eines fremden Rezepts
const VIDEO_RULES = [
  'Das Video kann Unterhaltung, Comedy, Werbung oder das Nachkochen eines fremden Rezepts sein. Ignoriere Witze, Reaktionen, Geplauder, Sponsoren- und Produktwerbung, Rabattcodes und Aufrufe zum Folgen.',
  'Lehne ein Video nie wegen Humor ab: Wird darin ein Gericht zubereitet, ist es ein Rezept.',
  'Kochen zwei oder mehr Personen (abwechselnd, gegeneinander oder als Nachkochen), erstelle EIN gemeinsames Rezept in sinnvoller Reihenfolge, ohne die Personen zu nennen. Weichen ihre Angaben ab, gilt die Videobeschreibung, sonst das fertige Gericht.',
  'Nenne Zutaten ohne Markennamen.',
];

export const TIKTOK_WORKER = 'https://culina-tiktok.alexschollenberger.workers.dev';
export const MAX_INLINE_VIDEO_BYTES = 14 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 120 * 1024 * 1024;
const FILES_BASE = 'https://generativelanguage.googleapis.com/v1beta/';
const UPLOAD_URL = 'https://generativelanguage.googleapis.com/upload/v1beta/files?uploadType=multipart';
const GEMINI_VIDEO_MIMES = new Set(['video/mp4', 'video/mpeg', 'video/mov', 'video/avi', 'video/x-flv', 'video/mpg', 'video/webm', 'video/wmv', 'video/3gpp']);

export const youTubeId = (url) => {
  const m = String(url).match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/i);
  return m ? m[1] : '';
};

export const isTikTokUrl = (url) => /https?:\/\/(?:[\w-]+\.)?tiktok\.com\b/i.test(String(url || ''));

// Entfernt lange Tracking-Parameter und wandelt /photo/<id> in /video/<id> um
export function normalizeTikTokUrl(raw) {
  let u;
  try { u = new URL(String(raw || '')); } catch { return String(raw || ''); }
  if (!/(?:^|\.)tiktok\.com$/i.test(u.hostname)) return String(raw || '');
  const m = u.pathname.match(/^\/(@[^/]+)\/(?:photo|video)\/(\d+)/i);
  if (m) return `https://www.tiktok.com/${m[1]}/video/${m[2]}`;
  const m2 = u.pathname.match(/^\/(?:photo|video)\/(\d+)/i);
  if (m2) return `https://www.tiktok.com/video/${m2[1]}`;
  return `https://${u.hostname}${u.pathname}`;
}

export const tiktokImageUrl = (cdnUrl) => (cdnUrl ? `${TIKTOK_WORKER}/img?url=${encodeURIComponent(cdnUrl)}` : '');

const TRACKING_PARAM = /^(?:utm_[a-z0-9_]+|fbclid|gclid|msclkid|ttclid|igshid)$/;
const SIGNATURE_PARAM = /^(?:signature|sig|x-amz-signature|x-goog-signature)$/;
const SHARE_PARAMS = [
  [/(?:^|\.)(?:youtube\.com|youtu\.be)$/, /^(?:si|pp|feature)$/],
  [/(?:^|\.)instagram\.com$/, /^igsh$/],
  [/(?:^|\.)tiktok\.com$/, /^(?:_r|_t|is_from_webapp|sender_device|web_id|share_app_id|share_link_id|share_iid|social_share_type|u_code|user_id|sec_user_id|timestamp)$/],
];

// Bekannte Tracking- und Teilen-Parameter entfernen. Restliche URL unverändert lassen.
export function cleanRecipeLink(raw) {
  if (typeof raw !== 'string') return raw;
  const hash = raw.indexOf('#');
  const base = hash < 0 ? raw : raw.slice(0, hash);
  const q = base.indexOf('?');
  if (q < 0) return raw;
  let url;
  try { url = new URL(raw); } catch { return raw; }
  if (!/^https?:$/.test(url.protocol)) return raw;
  const host = url.hostname.replace(/\.$/, '');
  const shareParam = SHARE_PARAMS.find(([domain]) => domain.test(host))?.[1];
  // Nur Parameternamen dekodieren, damit die übrigen Werte bytegenau erhalten bleiben.
  const parts = base.slice(q + 1).split('&').map((part) => ({
    part,
    name: new URLSearchParams('?' + part).keys().next().value?.toLowerCase() || '',
  }));
  if (parts.some(({ name }) => SIGNATURE_PARAM.test(name))) return raw;
  const kept = parts.filter(({ name }) => !TRACKING_PARAM.test(name) && !shareParam?.test(name)).map(({ part }) => part);
  if (kept.length === parts.length) return raw;
  return base.slice(0, q) + (kept.length ? '?' + kept.join('&') : '') + raw.slice(base.length);
}

// Trennt Link und Begleittext (z. B. beim Teilen aus TikTok „Text + https://vm.tiktok.com/...“)
export function extractLinkInput(raw) {
  const s = String(raw ?? '').trim();
  const m = s.match(/https?:\/\/[^\s<>"']+/i);
  if (!m) return { url: '', extraText: s };
  const rawUrl = m[0];
  const url = rawUrl.replace(/[.,;!?)}\]]+$/, '');
  const extraText = `${s.slice(0, m.index)} ${s.slice(m.index + rawUrl.length)}`.replace(/\s+/g, ' ').trim();
  return { url: cleanRecipeLink(url), extraText };
}

// Android kann zusätzlich zur eigentlichen Adresse Links im Begleittext liefern.
// Genau eine bereinigte Adresse voranstellen, da extractLinkInput die erste nimmt.
export function sharedInputFromQuery(search) {
  let p;
  try { p = new URLSearchParams(String(search || '')); } catch { return ''; }
  const get = (k) => (p.get(k) || '').trim().slice(0, 4000);
  const valid = value => {
    if (value.length > 4000 || !/^https?:\/\/[^\s<>"'\\]+$/i.test(value)) return '';
    try {
      const parsed = new URL(value);
      return parsed.username || parsed.password ? '' : cleanRecipeLink(value);
    } catch { return ''; }
  };
  let url = valid((p.get('share-url') || '').trim());
  const withoutLinks = value => value.replace(/https?:\/\/[^\s<>"']*/gi, match => {
    if (!url) url = valid(match.replace(/[.,;!?)}\]]+$/, ''));
    return ' ';
  }).replace(/\s+/g, ' ').trim();
  const text = withoutLinks(get('share-text'));
  const title = url ? '' : withoutLinks(get('share-title'));
  return [url, title, text].filter(Boolean).join(' ');
}

// iPhone liefert oft „video/quicktime“ — Gemini erwartet jedoch „video/mov“
export function videoMime(file) {
  const t = String(file?.type || '').toLowerCase().split(';')[0].trim();
  const n = String(file?.name || '').toLowerCase();
  if (t === 'video/quicktime' || /\.mov$/i.test(n)) return 'video/mov';
  if (GEMINI_VIDEO_MIMES.has(t)) return t;
  if (/\.(mp4|m4v)$/i.test(n)) return 'video/mp4';
  if (/\.webm$/i.test(n)) return 'video/webm';
  if (/\.3gp$/i.test(n)) return 'video/3gpp';
  if (/\.avi$/i.test(n)) return 'video/avi';
  if (/\.mpe?g$/i.test(n)) return 'video/mpeg';
  return 'video/mp4';
}

// YouTube: Titel, Beschreibung und Länge über den Worker (unter 1 s). null, wenn nicht verfügbar.
export async function fetchYouTubeMeta(id, { timeoutMs = 10000 } = {}) {
  if (!id) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${TIKTOK_WORKER}/yt?id=${encodeURIComponent(id)}`, { signal: controller.signal });
    if (!res.ok) return null;
    const d = await res.json();
    if (!d?.ok) return null;
    return { title: String(d.title || ''), desc: String(d.desc || ''), lengthSeconds: Number(d.lengthSeconds || 0), authorName: String(d.author || '') };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Rezept-Webseite über den eigenen Worker lesen (schnell, ohne KI). Liefert das strukturierte
// Rezept der Seite (schema.org) oder den bereinigten Seitentext. null, wenn es nicht klappt.
export async function fetchRecipePage(url, { timeoutMs = 15000, signal = null } = {}) {
  const limit = timeLimit(timeoutMs, signal);
  try {
    const res = await fetch(`${TIKTOK_WORKER}/page?url=${encodeURIComponent(cleanRecipeLink(url))}`, { signal: limit.signal });
    if (!res.ok) return null;
    const d = await res.json();
    return d?.ok ? d : null;
  } catch {
    return null;
  } finally {
    limit.done();
  }
}
const isoMin = (iso) => {
  const m = String(iso || '').match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i);
  if (!m) return 0;
  return (Number(m[1] || 0) * 1440) + (Number(m[2] || 0) * 60) + Number(m[3] || 0);
};
// Macht aus dem Seiten-Ergebnis einen Text, aus dem die KI das Rezept baut
export function pageRecipeText(page) {
  const r = page?.recipe;
  if (r?.ingredients?.length) {
    const total = isoMin(r.totalTime) || (isoMin(r.prepTime) + isoMin(r.cookTime));
    return [
      `Titel: ${r.name || page.title || ''}`,
      r.description ? `Beschreibung: ${r.description}` : '',
      r.yield ? `Portionen: ${r.yield}` : '',
      isoMin(r.prepTime) ? `Vorbereitung: ${isoMin(r.prepTime)} Minuten` : '',
      total ? `Gesamtzeit: ${total} Minuten` : '',
      '',
      'Zutaten:',
      ...r.ingredients.map((x) => `- ${x}`),
      '',
      'Zubereitung:',
      ...(r.steps || []).map((x, i) => (x.startsWith('## ') ? x.slice(3) + ':' : `${i + 1}. ${x}`)),
    ].filter((l) => l !== null && l !== undefined).join('\n').replace(/\n{3,}/g, '\n\n');
  }
  const txt = String(page?.text || '').trim();
  return txt.length > 300 ? `${page.title ? `Seitentitel: ${page.title}\n\n` : ''}${txt}` : '';
}

// Viele Koch-Videos schreiben das Rezept nicht in die Beschreibung, sondern verlinken es
// („Recipe in the link below: https://…“). Liefert den ersten Link auf eine Rezept-Webseite.
const SOCIAL_HOST = /(?:^|\.)(?:tiktok\.com|youtube\.com|youtu\.be|instagram\.com|facebook\.com|fb\.watch|x\.com|twitter\.com|threads\.net|pinterest\.[a-z.]+|pin\.it|snapchat\.com|amazon\.[a-z.]+|amzn\.to|ltk\.app|liketk\.it|shopmy\.us|spotify\.com|apple\.com|patreon\.com|discord\.gg|t\.me|wa\.me)$/i;
export function recipeSiteLink(text) {
  for (const m of String(text || '').matchAll(/https?:\/\/[^\s<>"'）)\]]+/gi)) {
    const raw = m[0].replace(/[.,;:!?)}\]]+$/, '');
    let u;
    try { u = new URL(raw); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || SOCIAL_HOST.test(u.hostname)) continue;
    return cleanRecipeLink(u.toString());
  }
  return '';
}

// Prüft schnell lokal, ob mitgesendeter Text wahrscheinlich bereits Zutaten/Mengen enthält
const AMOUNT_RE = /(?:^|[^\p{L}\p{N}])\d+(?:[.,/½¼¾]\d*)?\s*(?:g|kg|ml|l|el|tl|prise|stück|stk|cup|cups|tbsp|tsp|oz|lb|г|кг|мл|л|ст\.?\s*л|ч\.?\s*л|шт\.?)(?=$|[^\p{L}\p{N}])/iu;
// Enthält der Text echte Mengenangaben (200 g, 2 EL …)?
export const hasAmounts = (text) => AMOUNT_RE.test(String(text || ''));
export function looksLikeRecipeText(text) {
  const s = String(text || '').trim();
  if (s.length < 60) return false;
  const hasUnits = AMOUNT_RE.test(s);
  const hasKeywords = /(?:zutaten|zubereitung|backofen|ingredients|directions|instructions|recipe|ингредиенты|приготовление|рецепт|выпекать)/iu.test(s);
  return hasUnits || hasKeywords;
}

// TikTok-Beitragsdaten (Foto & Video) über den eigenen kostenlosen Cloudflare Worker auslesen
export async function fetchTikTokMeta(url, opts = {}) {
  if (!isTikTokUrl(url)) return null;
  const cleanUrl = cleanRecipeLink(url);
  // TikTok liefert die Beitragsdaten nicht jedes Mal mit; ein zweiter Abruf klappt meist.
  const started = Date.now();
  for (let i = 0; i < 3 && Date.now() - started < 9000; i += 1) {
    const meta = await fetchTikTokMetaOnce(cleanUrl, opts);
    if (meta) return meta;
    await new Promise((r) => setTimeout(r, 700 + i * 600));
  }
  return null;
}
async function fetchTikTokMetaOnce(url, { timeoutMs = 8000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${TIKTOK_WORKER}/?url=${encodeURIComponent(url)}`, { signal: controller.signal });
    if (!res.ok) return null;
    const d = await res.json();
    if (!d?.ok) return null;
    const images = Array.isArray(d.images) ? d.images.filter((x) => typeof x === 'string' && /^https:\/\//i.test(x)) : [];
    const cover = String(d.cover || images[0] || '').trim();
    return {
      desc: String(d.desc || '').trim(),
      title: String(d.title || '').trim(),
      authorName: String(d.authorName || '').trim(),
      authorHandle: String(d.authorHandle || '').trim(),
      videoId: String(d.videoId || '').trim(),
      isPhoto: !!d.isPhoto,
      images,
      cover,
      thumbnailUrl: cover,
      canonicalUrl: cleanRecipeLink(String(d.canonicalUrl || normalizeTikTokUrl(url)).trim()),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function uploadVideoFile(file, mime, signal, key = getKey()) {
  const boundary = `culina_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
  const meta = JSON.stringify({ file: { display_name: String(file?.name || 'recipe-video').slice(0, 80) } });
  const pre = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`;
  const post = `\r\n--${boundary}--\r\n`;
  const body = new Blob([pre, file, post], { type: `multipart/related; boundary=${boundary}` });
  let res;
  try {
    res = await fetch(UPLOAD_URL, {
      method: 'POST',
      headers: { 'x-goog-api-key': key, 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
      signal,
    });
  } catch (ex) {
    if (ex.name === 'AbortError') throw new AiError('Der Video-Upload hat zu lange gebraucht. Versuch ein kürzeres Video.');
    throw new AiError('Video konnte nicht hochgeladen werden. Prüf deine Internetverbindung.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* leer */ }
  if (!res.ok) throw new AiError(explainError(res.status, data?.error?.message || '', 'Video-Upload'));
  const f = data?.file || data;
  if (!f?.uri || !f?.name) throw new AiError('Gemini hat das Video nicht angenommen. Versuch es noch einmal.');
  return f;
}

async function waitFileActive(name, signal, key = getKey()) {
  const path = String(name).startsWith('files/') ? name : `files/${name}`;
  for (let i = 0; i < 45; i += 1) {
    const res = await fetch(`${FILES_BASE}${path}`, { headers: { 'x-goog-api-key': key }, signal });
    if (!res.ok) throw new AiError('Das Video konnte bei Gemini nicht geprüft werden.');
    const d = await res.json();
    const state = d?.state || d?.file?.state;
    if (state === 'ACTIVE') return d?.file || d;
    if (state === 'FAILED') throw new AiError('Gemini konnte dieses Videoformat nicht verarbeiten.');
    await sleep(1000, signal);
  }
  throw new AiError('Die Videoverarbeitung bei Gemini hat zu lange gedauert.');
}

async function deleteUploadedFile(name, key = getKey()) {
  if (!name) return;
  const path = String(name).startsWith('files/') ? name : `files/${name}`;
  try { await fetch(`${FILES_BASE}${path}`, { method: 'DELETE', headers: { 'x-goog-api-key': key } }); } catch { /* egal */ }
}

// Hochgeladenes Koch-Video (z. B. gespeichertes TikTok / Reel): Bild + Sprache + eingeblendeter Text
export async function recipeFromVideo(file, { onStage = null, timeoutMs = 240000 } = {}) {
  // timeoutMs gilt für das Hochladen; für die KI selbst gilt LIMIT_VIDEO
  if (!getKey()) throw new AiError('Es ist noch kein Gemini-Schlüssel eingetragen. Du trägst ihn unter Einstellungen ein.');
  if (!file) throw new AiError('Keine Videodatei gewählt.');
  if (file.size > MAX_VIDEO_BYTES) throw new AiError('Das Video ist größer als 120 MB. Bitte wähle ein kürzeres Video.');
  const mime = videoMime(file);
  const prompt = [
    'Das ist ein Koch-Video (z. B. TikTok oder Reel). Schau dir das gesamte Video aufmerksam an und hör zu.',
    'Lies alle eingeblendeten Texte/Untertitel, erfasste Zutaten im Bild und gesprochene Anweisungen aus, und mach daraus ein vollständiges Rezept zum Nachkochen.',
    ...VIDEO_RULES,
    ...rulesForLang(),
    'Fehlen genaue Mengen im Video, schätze realistische Mengen passend zum Gezeigten und schreib das in problem („Mengen geschätzt“). dishPhoto: page -1.',
  ].join('\n');

  if (file.size <= MAX_INLINE_VIDEO_BYTES) {
    onStage?.('Die KI schaut sich das Koch-Video an …');
    const data = await blobToBase64(file);
    return structured(
      [{ inline_data: { mime_type: mime, data }, videoMetadata: { fps: 0.5 } }, { text: prompt }],
      { timeoutMs: LIMIT_VIDEO, thinking: 'LOW', mediaResolution: 'MEDIA_RESOLUTION_LOW' },
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let uploadedName = '';
  try {
    onStage?.('Video wird an Gemini hochgeladen …');
    const uploaded = await uploadVideoFile(file, mime, controller.signal);
    uploadedName = uploaded.name;
    if (uploaded.state !== 'ACTIVE') {
      onStage?.('Video wird vorbereitet …');
      await waitFileActive(uploaded.name, controller.signal);
    }
    onStage?.('Die KI schaut sich das Koch-Video an …');
    return await structured([
      { file_data: { mime_type: uploaded.mimeType || mime, file_uri: uploaded.uri }, videoMetadata: { fps: 0.5 } },
      { text: prompt },
    ], { timeoutMs: LIMIT_VIDEO, thinking: 'LOW', mediaResolution: 'MEDIA_RESOLUTION_LOW' });
  } finally {
    clearTimeout(timer);
    deleteUploadedFile(uploadedName);
  }
}

// Video- oder Webseiten-Link. Alle Wege zusammen haben eine feste Obergrenze.
// YouTube: erst die Beschreibung, das Video nur, wenn dort Rezept oder Schritte fehlen.
export async function recipeFromLink(url, { meta = null, extraText = '', onStage = null, timeoutMs = 0, signal = null } = {}) {
  const limit = timeLimit(timeoutMs || (youTubeId(url) ? LIMIT_VIDEO : LIMIT_TEXT), signal);
  try {
    return await readLink(cleanRecipeLink(url), { meta, extraText, onStage, signal: limit.signal });
  } finally {
    limit.done();
  }
}

// Nur einen plausiblen Rezeptlink verfolgen. Bei gemischtem Text braucht es
// einen Rezeptbezug, damit nicht jedes Angebot beim Import aufgerufen wird.
function tikTokRecipeLink(text) {
  for (const match of text.matchAll(/https?:\/\/[^\s<>"'）)\]]+/gi)) {
    const link = recipeSiteLink(match[0]);
    if (!link) continue;
    const url = new URL(link);
    const before = text.slice(0, match.index).trimEnd().split(/[\n.!?]/).pop().trim();
    if (/\b(?:werbung|anzeige|rabatt\w*|shop|angebot\w*|affiliate|sponsor\w*|ad|promo\w*|sale|discount|coupon)\b/i.test(before + ' ' + link)) continue;
    if (text.trim() === match[0] || /rezept|anleitung|zubereitung|recipe|instructions/i.test(before + ' ' + url.hostname + url.pathname) ||
        (!before && hasAmounts(text))) return link;
  }
  return '';
}

// Bei Übersetzungen kann ein Schritt anders formuliert sein. Zum Abgleich
// dient eine wörtliche Belegstelle, die nicht mitgespeichert wird.
const stepSchema = RECIPE_SCHEMA.properties.steps.items;
const tikTokSchema = {
  ...RECIPE_SCHEMA,
  properties: { ...RECIPE_SCHEMA.properties, steps: { type: 'array', items: {
    ...stepSchema,
    properties: { ...stepSchema.properties, quote: { type: 'string', description: 'Zugehörige Zubereitungsanweisung wörtlich in der Originalsprache' } },
    required: [...stepSchema.required, 'quote'],
  } } },
};

// Kurze Anweisungen wie „Backen.“ sind gültig. Ein Gerichtname allein oder
// ein Zitat aus der Zutatenliste darf dagegen keine Anweisung bestätigen.
const cookingAction = /^(?:\p{L}*(?:backen|kochen|rühren|mischen|schneiden|hacken|braten|garen|kneten|würzen|schlagen|schälen|formen|rollen|stellen|geben|erhitzen|gießen|lassen|servieren|pürieren|schmelzen|kühlen|verrühren|dünsten|rösten|grillen|mixen|waschen|füllen|wenden|ziehen|ruhen|warten|vermengen|panieren|halbieren|einfrieren|frittieren|anbraten|träufeln|wenden|wälzen|tauchen|drücken|legen|einrühren|abtropfen|zugeben|hinzufügen|köcheln|verteilen|bestreichen|belegen|ausrollen|backen|abkühlen|marinieren|einlegen|abgießen|abschmecken|garnieren|bereitstellen|vorbereiten|auflösen|zerkleinern|raspeln|reiben|pressen|quirlen|aufgießen|ablöschen|reduzieren|aufkochen|einweichen|zerdrücken|stampfen|bestreuen|beträufeln|panier\p{L}*|brat\p{L}*)|bake|cook|mix|stir|chop|cut|fry|boil|serve|blend|roast|add|whisk|knead|heat|season|peel|pour|fold|simmer|chill|coat|dip|press|place|freeze|drain|melt|drizzle|set|divide|slice|dice|mince|toss|spread|brush|grill|steam|marinate|combine|transfer|remove|reduce|sprinkle|top|layer|roll|shape|form|rest|cool|refrigerate|preheat|beat|crack|squeeze|grate|rinse|wash|soak|stuff|wrap|flip|turn|brown|sauté|saute|toast|garnish|spoon|scoop|knead|\p{L}+(?:ить|ать|ять|ьте))$/u;

// Steht die Anleitung als nummerierte Liste (1. 2. 3. …, auch in einer Zeile) in der Quelle,
// darf kein Punkt fehlen. Ein Schritt der KI, dessen Zitat zu einem Listenpunkt passt, bleibt
// erhalten. Fehlt ein Punkt, kommt er wörtlich aus der Quelle (nur ohne Übersetzung),
// sonst gilt das Rezept als unvollständig.
function numberedItems(source) {
  const text = String(source || '');
  const marks = [];
  let from = 0;
  for (let n = 1; n <= 40; n += 1) {
    const m = new RegExp(`(?:^|\\s)${n}[.)]\\s+(?=\\S)`).exec(text.slice(from));
    if (!m) break;
    marks.push({ start: from + m.index, end: from + m.index + m[0].length });
    from = from + m.index + m[0].length;
  }
  if (marks.length < 2) return [];
  return marks.map((mark, i) => {
    let item = text.slice(mark.end, i + 1 < marks.length ? marks[i + 1].start : text.length);
    if (i + 1 === marks.length) item = item.split(/\s#\w/)[0];
    return item.replace(/\s+/g, ' ').trim();
  });
}

function numberedSteps(source, raw, verified, clean, translated) {
  const items = numberedItems(source);
  if (!items.length) return { steps: verified, missing: 0 };
  // Gleich viele Schritte wie Listenpunkte: die Reihenfolge belegt sie, Zitate sind dann nicht nötig.
  if (raw.length === items.length) return { steps: raw, missing: 0 };
  const result = [];
  const used = new Set();
  let missing = 0;
  for (const item of items) {
    const text = clean(item);
    const hits = raw.filter(step => {
      const quote = clean(step?.quote || '');
      return quote.length >= 12 && !used.has(step) && (text.includes(quote) || quote.includes(text.slice(0, 40)));
    });
    if (hits.length) { hits.forEach(step => { used.add(step); result.push(step); }); continue; }
    if (item.length < 8) continue;
    if (translated) missing += 1;
    else result.push({ text: item, quote: item, minutes: 0 });
  }
  // Schritte ohne Listenpunkt, die die Prüfung schon bestanden haben, bleiben am Ende.
  verified.filter(step => !used.has(step) && !result.includes(step)).forEach(step => result.push(step));
  return result.length >= verified.length ? { steps: result, missing } : { steps: verified, missing };
}

function tikTokText(text, signal, instructions = text) {
  const clean = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim().replace(/[.!?]+$/, '');
  const evidence = clean(instructions);
  const intro = evidence.split(/(?:zutaten|ingredients|ингредиенты)\s*:/u);
  const normalize = data => {
    const raw = Array.isArray(data?.steps) ? data.steps : [];
    // Ein Zitat wie „200 g Mehl und 100 ml Wasser“ ist kein Beleg für eine Anleitung.
    const ingredientWords = new Set((Array.isArray(data?.ingredients) ? data.ingredients : [])
      .flatMap(item => clean(item?.name).match(/\p{L}+/gu) || []));
    const title = clean(data?.title);
    const translated = data?.language && clean(data.language).slice(0, 2) !== getLang();
    const verified = raw.filter(step => {
      const quote = clean(step?.quote || step?.text || step);
      const instruction = clean(step?.text || step);
      if (quote.length < 3 || !evidence.includes(quote) || title === quote) return false;
      const actions = (quote.match(/\p{L}{3,}/gu) || []).filter(word =>
        !ingredientWords.has(word) && cookingAction.test(word));
      if (!actions.length && (title.includes(quote) || (intro.length > 1 && intro[0].includes(quote)))) return false;
      if (translated) return actions.length > 0;
      const stepActions = (instruction.match(/\p{L}{3,}/gu) || []).filter(word => cookingAction.test(word));
      // Das wörtliche Zitat mit einem Kochwort belegt den Schritt, auch wenn die KI ihn umformuliert hat.
      if (actions.length) return true;
      if (stepActions.length) return false;
      // Für unbekannte Verben nur wörtliche Anweisungen zulassen.
      return quote === instruction && (quote.match(/\p{L}{3,}/gu) || []).some(word =>
        !ingredientWords.has(word) && !/^(?:zutaten|zubereitung|und|oder|mit|für|gramm|liter|stück|prise|ingredients|and|with)$/.test(word));
    });
    const { steps: finalSteps, missing } = numberedSteps(instructions, raw, verified, clean, !!translated);
    const recipe = normRecipe({ ...data, steps: finalSteps });
    if (recipe.isRecipe && (!recipe.ingredients.length || !recipe.steps.length || missing > 0 || finalSteps.length < raw.length)) recipe.incomplete = true;
    return recipe;
  };
  return structured([{ text: [
    'Extrahiere ausschließlich die Rezeptangaben aus der Vorlage. Ignoriere Werbung, Links und Rabattcodes.',
    ...rulesForLang(),
    'Bei erkennbaren Teilrezepten (auch nur Zutaten) setze isRecipe auf true und gib einen kurzen Titel an.',
    'Keine Schritte ergänzen. Zu jedem Schritt in quote die vollständige Anweisung wörtlich aus der Quelle angeben. Ohne Anleitung steps leer lassen. dishPhoto: page -1.',
    '', text.slice(0, 20000),
  ].join('\n') }], { signal, schema: tikTokSchema, normalize });
}

async function readTikTok(text, onStage, signal) {
  const link = tikTokRecipeLink(text);
  const caption = text.replace(/https?:\/\/\S+/gi, '').trim();
  let partial;
  if (hasAmounts(caption) || /zutaten|zubereitung|ingredients|instructions/i.test(caption) || looksLikeRecipeText(caption) || caption.length >= 120) {
    let result = await tikTokText(caption, signal);
    // Fehlen bei einer nummerierten Anleitung Schritte, fragt die App die KI einmal noch einmal.
    if (result.recipe.isRecipe && result.recipe.incomplete && numberedItems(caption).length > result.recipe.steps.length && !signal?.aborted) {
      try {
        const again = await tikTokText(caption, signal);
        if (again.recipe.isRecipe && (!again.recipe.incomplete || again.recipe.steps.length > result.recipe.steps.length)) result = again;
      } catch (error) {
        if (signal?.aborted) throw error;
      }
    }
    if (result.recipe.isRecipe) {
      if (!result.recipe.incomplete) return result;
      partial = result;
    }
  }
  if (link) {
    onStage?.('recipe-site');
    const page = await fetchRecipePage(link, { timeoutMs: 12000, signal });
    const source = pageRecipeText(page);
    if (source) {
      const r = page.recipe;
      const instructions = r?.ingredients?.length ? (r.steps || []).filter(s => !s.startsWith('## ')).join('\n') : source;
      let result;
      try {
        result = await tikTokText(source, signal, instructions);
      } catch (error) {
        if (!partial || signal.aborted) throw error;
        return partial;
      }
      if (result.recipe.isRecipe && (!partial || !result.recipe.incomplete || result.recipe.ingredients.length > partial.recipe.ingredients.length)) {
        return { ...result, viaLink: link, pageImage: r?.image || '', pageImages: r?.images || [] };
      }
    }
  }
  return partial || {
    recipe: { isRecipe: false, problem: link ? tr_('tiktok_site_failed', { host: new URL(link).hostname }) : tr_('tiktok_no_recipe') },
    model: '',
  };
}

async function readLink(url, { meta, extraText, onStage, signal }) {
  const yt = youTubeId(url);
  const tiktok = isTikTokUrl(url);
  // Steht in der Beschreibung kein Rezept, aber ein Link zur Rezept-Webseite: dort lesen
  const captionText = [meta?.title, meta?.desc, extraText].filter(Boolean).join('\n\n').trim();
  if (tiktok) return readTikTok(captionText, onStage, signal);
  const siteLink = yt ? recipeSiteLink(captionText) : '';
  if (siteLink && !hasAmounts(captionText)) {
    onStage?.('recipe-site');
    try {
      const viaSite = await recipeFromLink(siteLink, { timeoutMs: 20000, signal });
      if (viaSite.recipe?.isRecipe && viaSite.recipe.ingredients?.length) return { ...viaSite, viaLink: siteLink };
    } catch { /* weiter mit Beschreibung bzw. Video */ }
  }
  if (yt) {
    const ytUrl = `https://www.youtube.com/watch?v=${yt}`;
    if (looksLikeRecipeText(captionText)) {
      onStage?.('fast-text');
      try {
        const fromDesc = await recipeFromText(captionText, ytUrl, { timeoutMs: 25000, signal, stepsFromTextOnly: true });
        if (fromDesc.recipe?.isRecipe && fromDesc.recipe.ingredients.length >= 2 && fromDesc.recipe.steps.length >= 2) return fromDesc;
      } catch (ex) {
        // Ungültiger Schlüssel oder Zeit um: nicht weiter probieren
        if (signal.aborted || ex.status === 401 || ex.status === 403) throw ex;
      }
    }
    onStage?.('yt-video');
    const ctxHint = [meta?.title ? `Videotitel: ${meta.title}` : '', meta?.desc ? `Videobeschreibung:\n${meta.desc.slice(0, 5000)}` : '', extraText ? `Mitgesendeter Text:\n${extraText.slice(0, 3000)}` : ''].filter(Boolean).join('\n');
    const fps = meta?.lengthSeconds > 900 ? 0.2 : meta?.lengthSeconds > 300 ? 0.33 : 0.5;
    const res = await structured([
      { file_data: { file_uri: ytUrl }, videoMetadata: { fps } },
      { text: [
        'Das ist ein Koch-Video. Mach daraus ein Rezept zum Nachkochen mit allen Zutaten und allen Schritten.',
        'Mengen: Stehen sie in der Videobeschreibung unten, übernimm genau diese, auch wenn im Video nichts oder etwas anderes gesagt wird. Sonst nimm die gesprochenen oder eingeblendeten Mengen.',
        'Schritte: Nimm sie aus dem Video (Bild, Ton, eingeblendeter Text). Temperaturen und Zeiten aus der Beschreibung gehören dazu.',
        ...VIDEO_RULES,
        ctxHint,
        ...rulesForLang(),
        'Fehlen Mengen, schätze sie anhand des Videos und schreib das in problem („Mengen geschätzt“). dishPhoto: page -1.',
      ].filter(Boolean).join('\n') },
    ], { timeoutMs: LIMIT_VIDEO, signal, thinking: 'LOW', mediaResolution: 'MEDIA_RESOLUTION_LOW' });
    if (!meta?.desc && !extraText && res.recipe.isRecipe) res.recipe.problem = [res.recipe.problem, tr_('yt_no_desc')].filter(Boolean).join(' ');
    return res;
  }
  if (captionText.length >= 40) {
    const fromTxt = await recipeFromText(captionText, url, { signal });
    if (fromTxt.recipe?.isRecipe) return fromTxt;
  }
  // Webseiten zuerst selbst lesen (Rezept-Block der Seite), erst danach Geminis Seitenleser
  const page = await fetchRecipePage(url, { timeoutMs: 12000, signal });
  const pageText = pageRecipeText(page);
  if (pageText) {
    const fromPage = await recipeFromText(pageText, page.url || url, { signal });
    if (fromPage.recipe?.isRecipe) return { ...fromPage, pageImage: page.recipe?.image || '', pageImages: page.recipe?.images || [] };
  }
  const prompt = [
    `Öffne diesen Link: ${url}`,
    extraText ? `Mitgesendeter Text: ${extraText}` : '',
    'Es ist ein Koch-Video oder eine Rezeptseite (z. B. Instagram, Pinterest, Blog). Lies Beschreibung, Untertitel und Seiteninhalt aus.',
    'Steht auf einer Rezeptseite ein Rezept-Block (Zutatenliste mit Mengen und Zubereitungsschritte, oft unten auf der Seite), übernimm genau dieses Rezept vollständig.',
    'Wichtig: Erfinde KEIN Rezept. Steht auf der Seite kein Rezept, setze isRecipe auf false und erkläre kurz in problem, was auf der Seite steht.',
    ...rulesForLang(),
    'Fehlen Mengen, schätze übliche Mengen und schreib das in problem („Mengen geschätzt“).',
    `Antworte nur mit JSON nach diesem Schema, ohne weiteren Text:\n${JSON.stringify(RECIPE_SCHEMA)}`,
  ].filter(Boolean).join('\n');
  const run = async (model, sig) => {
    const generationConfig = { temperature: 0.2 };
    const tc = thinkingConfigFor(model, 'LOW');
    if (tc) generationConfig.thinkingConfig = tc;
    return parseJson(textOf(await call({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      tools: [{ url_context: {} }],
      generationConfig,
    }, sig, model)));
  };
  const { data, model } = await withFallback(run, signal);
  return { recipe: normRecipe(data), model };
}

// ---------- Gerichtsbild aus dem Video selbst
// Die KI bekommt mehrere Bilder aus dem Video (Vorschau + Standbilder), wählt das schönste mit dem
// fertigen Gericht und schneidet es zu. Datenschutz: kein Gesicht, kein Kopf, kein Oberkörper.
const FRAME_SCHEMA = {
  type: 'object',
  properties: {
    images: {
      type: 'array',
      description: 'Eine Bewertung für JEDES Bild, in derselben Reihenfolge',
      items: {
        type: 'object',
        properties: {
          index: { type: 'integer' },
          finishedDish: { type: 'boolean', description: 'Zeigt das fertige Gericht (nicht rohe Zutaten oder Zwischenschritte)' },
          box: { type: 'array', items: { type: 'number' }, description: '[ymin, xmin, ymax, xmax] 0–1000: bester Ausschnitt des Gerichts auf diesem Bild' },
          dishComplete: { type: 'boolean', description: 'Ist das Gericht vollständig im Ausschnitt, an keiner Seite angeschnitten?' },
          textInBox: { type: 'boolean', description: 'Ist im Ausschnitt eingeblendete Schrift, Untertitel, Logo oder Sticker zu sehen, auch nur teilweise?' },
          personInBox: { type: 'boolean', description: 'Ist im Ausschnitt ein Gesicht, Mund, Kinn, Bart, Kopf oder Oberkörper zu sehen?' },
          eating: { type: 'boolean', description: 'Beißt oder isst auf dem GANZEN Bild gerade jemand, oder ist Essen am Mund?' },
          score: { type: 'integer', description: '1–10: wie schön, scharf und appetitlich das Gericht im Ausschnitt aussieht' },
        },
        required: ['index', 'finishedDish', 'box', 'dishComplete', 'textInBox', 'personInBox', 'eating', 'score'],
      },
    },
  },
  required: ['images'],
};
// Bewertet bis zu 6 Bilder und gibt alle brauchbaren Ausschnitte zurück (ohne Person), bestes zuerst
// tight = zweiter Versuch, wenn der Koch direkt über oder hinter dem Essen steht: knapp nur aufs Essen
export async function evaluateDishFrames(blobs, title, { timeoutMs = 40000, tight = false } = {}) {
  const list = (blobs || []).filter(Boolean).slice(0, 6);
  if (!list.length) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const prompt = [
    `Das sind ${list.length} Bilder (Nummer 0 bis ${list.length - 1}) aus einem Koch-Video zum Rezept „${title}“. Bewerte JEDES Bild einzeln.`,
    'box: der beste Ausschnitt des Gerichts auf diesem Bild, [ymin, xmin, ymax, xmax] von 0 bis 1000, so wie man es als Titelbild in ein Kochbuch setzen würde. Das GANZE Gericht (Teller, Schüssel, Wrap, Blech) muss vollständig hinein, mit etwas Rand rundherum (etwa 8 % der Bildgröße); nichts vom Gericht darf angeschnitten sein. Lieber etwas mehr Hintergrund als zu knapp. Nicht unnötig hineinzoomen. Seitenverhältnis des Ausschnitts möglichst zwischen 4:5 (leicht hochkant) und 16:9 (quer).',
    'Lege den Ausschnitt so, dass KEINE eingeblendete Schrift, kein Untertitel, kein Logo und kein Sticker darin ist (nimm z. B. nur den Teil über oder unter der Schrift). Lege ihn so, dass KEIN Gesicht, Mund, Kinn, Bart, Kopf und kein Oberkörper eines Menschen darin ist. Hände oder Finger am Gericht sind in Ordnung.',
    'Sag danach ehrlich, ob das Gericht vollständig drin ist (dishComplete) und ob trotzdem Schrift (textInBox) oder eine Person (personInBox) im Ausschnitt bleibt.',
    'Ist auf einem Bild gar kein Gericht zu sehen, gib box [0,0,0,0] und score 1.',
    ...(tight ? ['AUSNAHME, sie geht den Regeln oben vor: Steht ein Mensch direkt über oder hinter dem Essen, schneide KNAPP nur auf das Essen zu, ohne Rand, oben genau an der Oberkante des Essens. Ein schmaler Rest von Kleidung, Arm oder Hand in den Ecken ist dann erlaubt. personInBox = true nur, wenn Gesicht, Mund, Kinn, Bart, Haare, Kopf oder Hals im Ausschnitt sind, oder wenn Kleidung und Arme mehr als ein Viertel des Ausschnitts füllen.'] : []),
  ].join('\n');
  const parts = [];
  for (let i = 0; i < list.length; i += 1) {
    parts.push({ text: `Bild ${i}:` });
    parts.push({ inline_data: { mime_type: list[i].type || 'image/jpeg', data: await blobToBase64(list[i]) } });
  }
  parts.push({ text: prompt });
  const run = (model, sig) => {
    const generationConfig = { responseMimeType: 'application/json', responseJsonSchema: FRAME_SCHEMA, temperature: 0 };
    const tc = thinkingConfigFor(model, 'LOW');
    if (tc) generationConfig.thinkingConfig = tc;
    return call({ contents: [{ role: 'user', parts }], generationConfig }, sig, model);
  };
  try {
    const { data } = await withFallback(run, controller.signal);
    const d = parseJson(textOf(data)) || {};
    // Feste Regeln: nie eine Person; ohne Schrift vor mit Schrift; fertiges Gericht vor Zwischenschritt;
    // dann die schönere Bewertung, dann der größere Ausschnitt
    const ok = (Array.isArray(d.images) ? d.images : [])
      .map((x) => ({ ...x, box: Array.isArray(x?.box) ? x.box.map(Number) : [] }))
      .filter((x) => Number.isInteger(x.index) && x.index >= 0 && x.index < list.length && !x.personInBox && !x.eating
        && x.box.length === 4 && x.box.every(Number.isFinite) && (x.box[2] - x.box[0]) >= 250 && (x.box[3] - x.box[1]) >= 250)
      .sort((a, b) => (Number(a.textInBox) - Number(b.textInBox))
        || (Number(b.dishComplete) - Number(a.dishComplete))
        || (Number(b.finishedDish) - Number(a.finishedDish))
        || ((b.score || 0) - (a.score || 0))
        || (((b.box[2] - b.box[0]) * (b.box[3] - b.box[1])) - ((a.box[2] - a.box[0]) * (a.box[3] - a.box[1]))));
    return ok;
  } finally {
    clearTimeout(timer);
  }
}

// YouTube: alle Standbild-Varianten eines Videos (Hochkant oar* bei Shorts, Querformat sonst)
export function youTubeFrameUrls(id) {
  const base = `https://i.ytimg.com/vi/${id}/`;
  return ['oardefault', 'oar1', 'oar2', 'oar3', 'maxresdefault', 'maxres1', 'maxres2', 'maxres3', 'sddefault', 'hqdefault'].map((n) => `${base}${n}.jpg`);
}

// ---------- Zweite Prüfung: Ist auf den fertigen Ausschnitten wirklich niemand zu sehen?
// Nur ein klares „nein“ zählt. Fehlt die Antwort, gilt das Bild als nicht frei.
export async function verifyNoPeople(blobs, { timeoutMs = 30000, relaxed = false } = {}) {
  const list = (blobs || []).slice(0, 8);
  if (!list.length) return [];
  const answer = await askAboutImages(list, [
    relaxed
      ? 'Prüfe jedes Bild streng. people = true, sobald IRGENDWO auch nur teilweise ein Gesicht, Auge, Nase, Mund, Lippen, Zähne, Kinn, Bart, Haare, Kopf oder Hals eines Menschen zu sehen ist, auch unscharf, klein oder am Rand, oder wenn gerade jemand abbeißt. Erlaubt sind Hände sowie ein schmaler Rest von Arm oder Kleidung am Rand. Füllen Kleidung und Arme mehr als ein Viertel des Bildes: people = true. Im Zweifel people = true.'
      : 'Prüfe jedes Bild streng. people = true, sobald IRGENDWO auch nur teilweise ein Gesicht, Auge, Nase, Mund, Lippen, Zähne, Kinn, Bart, Haare, Kopf, Hals oder Oberkörper eines Menschen zu sehen ist, auch unscharf, klein oder am Rand, oder wenn gerade jemand abbeißt. Nur Hände oder Finger allein sind erlaubt. Im Zweifel people = true.',
  ].join('\n'), { people: { type: 'boolean' } }, timeoutMs);
  return list.map((_, i) => answer.find((x) => x.index === i)?.people === false);
}

// Screenshot eines Videos: wo liegt das Gericht (ohne die Bedienelemente der Video-App) und wo
// liegt eingeblendete Schrift darauf, die weggerechnet werden soll. Boxen in 0–1000.
export async function screenshotDish(blob, title, { timeoutMs = 45000 } = {}) {
  const box = { type: 'array', items: { type: 'number' } };
  const answer = await askAboutImages([blob], [
    `Bildschirmfoto eines Koch-Videos (z. B. TikTok) zum Rezept „${title}“.`,
    'box: [ymin, xmin, ymax, xmax] 0–1000, das fertige Gericht möglichst groß und vollständig, als Titelbild für ein Kochbuch. Die Box enthält NICHTS von der Bedienoberfläche: keine Statusleiste, keine Reiter oben, keine Knöpfe und Zahlen rechts, keine Beschreibung, keinen Kontonamen, keine Leisten unten.',
    'Kein Gesicht, Mund, Kinn, Bart, Haare, Kopf oder Hals in der Box. Ein schmaler Rest Kleidung, Arm oder Hand am Rand ist erlaubt.',
    'texts: je eine eng anliegende Box [ymin, xmin, ymax, xmax] (0–1000 bezogen auf das GANZE Bild) für jede eingeblendete Schrift, Zahl, jeden Untertitel oder Sticker, der innerhalb von box liegt. Schrift auf Verpackungen im echten Bild zählt nicht.',
    'found = false, wenn kein Gericht ohne Person ausgeschnitten werden kann.',
  ].join('\n'), { found: { type: 'boolean' }, box, texts: { type: 'array', items: box } }, timeoutMs);
  const x = answer[0];
  const four = (b) => Array.isArray(b) && b.length === 4 && b.every((v) => Number.isFinite(Number(v)));
  if (!x?.found || !four(x.box)) return null;
  const b = x.box.map((v) => Math.min(1000, Math.max(0, Number(v))));
  if (b[2] - b[0] < 150 || b[3] - b[1] < 250) return null;
  return { box: b, texts: (Array.isArray(x.texts) ? x.texts : []).filter(four).map((t) => t.map(Number)) };
}

// Sucht unter freien Fotos die, die dem Gericht am nächsten kommen. Gibt die Nummern zurück, bestes zuerst.
export async function rankDishPhotos(blobs, recipe, { timeoutMs = 30000 } = {}) {
  const list = (blobs || []).slice(0, 8);
  if (!list.length) return [];
  const answer = await askAboutImages(list, [
    `Gesucht ist ein Foto, das so aussieht wie das Gericht „${recipe.title}“. Zutaten: ${(recipe.ingredients || []).slice(0, 10).map((i) => i.name).join(', ')}.`,
    'match: 0–10, wie nah das Bild diesem Gericht kommt (gleiche Art, gleiche Hauptzutaten, gleiche Form).',
    'quality: 0–10 wie für das Titelbild eines Kochbuchs, sei streng: scharf, gut und natürlich belichtet, appetitlich angerichtet, Gericht groß und vollständig, ruhiger Hintergrund. Höchstens 4 bei unscharf, dunkel, farbstichig, Handy-Schnappschuss in Kantine oder Verpackung, Wasserzeichen oder Schrift.',
    'dish = true nur bei einem echten Foto von fertigem Essen (keine Zeichnung, Verpackung, Schrift oder Speisekarte). people = true, wenn irgendein Teil eines Menschen außer Händen zu sehen ist.',
  ].join('\n'), { match: { type: 'integer' }, quality: { type: 'integer' }, dish: { type: 'boolean' }, people: { type: 'boolean' } }, timeoutMs);
  return answer
    .filter((x) => x.index >= 0 && x.index < list.length && x.dish && x.people === false && x.match >= 6 && x.quality >= 6)
    .sort((a, b) => (b.match + b.quality) - (a.match + a.quality))
    .map((x) => x.index);
}

async function askAboutImages(blobs, prompt, fields, timeoutMs) {
  const parts = [];
  for (let i = 0; i < blobs.length; i += 1) {
    parts.push({ text: `Bild ${i}:` });
    parts.push({ inline_data: { mime_type: blobs[i].type || 'image/jpeg', data: await blobToBase64(blobs[i]) } });
  }
  parts.push({ text: `${prompt}\nBewerte JEDES Bild einzeln (index 0 bis ${blobs.length - 1}).` });
  const schema = { type: 'object', properties: { images: { type: 'array', items: { type: 'object', properties: { index: { type: 'integer' }, ...fields }, required: ['index', ...Object.keys(fields)] } } }, required: ['images'] };
  const limit = timeLimit(timeoutMs);
  const run = async (model, sig) => {
    const generationConfig = { responseMimeType: 'application/json', responseJsonSchema: schema, temperature: 0 };
    const tc = thinkingConfigFor(model, 'LOW');
    if (tc) generationConfig.thinkingConfig = tc;
    return parseJson(textOf(await call({ contents: [{ role: 'user', parts }], generationConfig }, sig, model)));
  };
  try {
    const { data } = await withFallback(run, limit.signal);
    return Array.isArray(data?.images) ? data.images : [];
  } finally {
    limit.done();
  }
}

// ---------- Ersatzbild aus dem Internet: nur frei nutzbare Fotos (Wikimedia Commons, Openverse)
const MIN_PHOTO_PX = 900; // lange Seite; kleinere Fotos wirken als Titelbild matschig
const bare = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
async function getJson(url) {
  const limit = timeLimit(8000);
  try {
    const res = await fetch(url, { signal: limit.signal });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  } finally {
    limit.done();
  }
}
async function searchCommons(q) {
  const d = await getJson(`https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=15&gsrsearch=${encodeURIComponent(`${q} filetype:bitmap`)}&prop=imageinfo&iiprop=url%7Cmime%7Csize%7Cextmetadata&iiurlwidth=1280`);
  return Object.values(d?.query?.pages || {}).sort((a, b) => a.index - b.index).map((p) => p.imageinfo?.[0]).filter((i) => i?.thumburl && /jpe?g|webp/i.test(i.mime) && Math.max(i.width, i.height) >= MIN_PHOTO_PX).map((i) => ({
    preview: i.thumburl,
    full: i.thumburl,
    credit: { source: 'Wikimedia Commons', url: i.descriptionurl, author: bare(i.extmetadata?.Artist?.value), license: bare(i.extmetadata?.LicenseShortName?.value), symbol: true },
  }));
}
async function searchOpenverse(q) {
  const d = await getJson(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=20&license_type=commercial,modification`);
  return (d?.results || []).filter((x) => x.thumbnail && Math.max(x.width || 0, x.height || 0) >= MIN_PHOTO_PX).map((x) => ({
    preview: x.thumbnail,
    full: x.url || x.thumbnail,
    credit: { source: 'Openverse', url: x.foreign_landing_url || x.url, author: bare(x.creator), license: `CC ${String(x.license || '').toUpperCase()} ${x.license_version || ''}`.trim(), symbol: true },
  }));
}
// Bis zu 8 Kandidaten: erst der genaue Suchbegriff, dann allgemeinere
export async function searchFreePhotos(queries) {
  const out = [];
  const seen = new Set();
  for (const q of queries.filter(Boolean).slice(0, 3)) {
    const [a, b] = await Promise.all([searchCommons(q), searchOpenverse(q)]);
    for (const x of [...a.slice(0, 4), ...b.slice(0, 4)]) {
      if (!seen.has(x.preview)) { seen.add(x.preview); out.push(x); }
    }
    if (out.length >= 8) break;
  }
  return out.slice(0, 8);
}

// Nährwerte für ein bestehendes Rezept anhand von Zutaten & Portionen schätzen
export async function estimateNutrition(recipe, { timeoutMs = 60000 } = {}) {
  const ingrLines = (recipe?.ingredients || [])
    .map((i) => `- ${[i.amount > 0 ? i.amount : '', i.unit, i.name].filter(Boolean).join(' ')}${i.note ? ` (${i.note})` : ''}`)
    .join('\n');
  const prompt = [
    `Schätze die realistischen Nährwerte für das fertig gekochte Gericht „${recipe?.title || 'Rezept'}“.`,
    recipe?.servings ? `Angegebene Portionen: ${recipe.servings}` : 'Portionen nicht angegeben (gehe von einer üblichen Hauptgerichts-Portion aus).',
    recipe?.description ? `Beschreibung: ${recipe.description}` : '',
    ingrLines ? `Zutaten:\n${ingrLines}` : 'Zutatenliste leer – schätze typische Werte für dieses Gericht.',
    'Berechne per100g (Werte pro 100 g des fertigen Gerichts) und perServing (Werte pro 1 Portion inkl. ungefährem Portionsgewicht grams in g).',
    'Schätze nach Möglichkeit auch micros (sugar, satFat, salt in g; vitC, iron, calcium, magnesium in mg; vitD in µg) als grobe Richtwerte.',
    'Berücksichtige typische Garverluste / Wasseraufnahme (z. B. gekochte Nudeln oder Reis). Wenn Mengen fehlen, nutze übliche Mengen und vermerke das kurz in note.',
    `Schreib note in folgender Sprache: ${getLang() === 'ru' ? 'Russisch (Русский)' : getLang() === 'en' ? 'English' : 'Deutsch'}.`,
  ].filter(Boolean).join('\n');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const run = (model, sig) => {
    const generationConfig = { responseMimeType: 'application/json', responseJsonSchema: NUTRITION_SCHEMA, temperature: 0.2 };
    const tc = thinkingConfigFor(model, 'MINIMAL');
    if (tc) generationConfig.thinkingConfig = tc;
    return call({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig }, sig, model);
  };
  try {
    const { data, model } = await withFallback(run, controller.signal, { hedgeMs: 0 });
    const nutrition = normNutrition(parseJson(textOf(data)));
    if (!nutrition) throw new AiError('Die KI konnte keine Nährwerte schätzen. Versuch es noch einmal.');
    return { nutrition, model };
  } finally {
    clearTimeout(timer);
  }
}

// Erkennt die tatsächliche Sprache des gespeicherten Rezepttexts (de | en | ru)
export function recipeLang(r) {
  const explicit = String(r?.textLang || '').toLowerCase().trim();
  if (explicit === 'de' || explicit === 'en' || explicit === 'ru') return explicit;
  const sample = [
    r?.title || '',
    r?.description || '',
    ...(r?.ingredients || []).slice(0, 8).map((i) => `${i.unit || ''} ${i.name || ''}`),
    ...(r?.steps || []).slice(0, 2).map((s) => s.text || ''),
  ].join(' ');
  if (/[А-Яа-яЁё]/.test(sample)) return 'ru';
  if (/[äöüßÄÖÜ]|\b(zutaten|zubereitung|mehl|zucker|salz|butter|prise|minuten|backofen|pfanne|mit|und|für|stück|zehen?)\b/i.test(sample)) return 'de';
  if (/\b(ingredients|flour|sugar|salt|butter|bake|oven|minutes|tablespoon|teaspoon|tbsp|tsp|with|and|chopped)\b/i.test(sample)) return 'en';
  return 'de';
}

// Erkennt die Sprache eines selbst benannten Kochbuchs (de | en | ru)
export function bookLang(book) {
  const explicit = String(book?.textLang || '').toLowerCase().trim();
  if (explicit === 'de' || explicit === 'en' || explicit === 'ru') return explicit;
  const sample = `${book?.title || ''} ${book?.subtitle || ''}`.trim();
  if (/[А-Яа-яЁё]/.test(sample)) return 'ru';
  if (/[äöüßÄÖÜ]|\b(kochbuch|rezepte?|küche|erstes?|meine?s?|lieblings\w*|sonntag\w*|familie\w*|oma\w*|mama\w*|backen|kochen|gerichte?|frühstück|abendessen|kuchen|plätzchen|nudeln|kartoffel\w*|und|für|mit|von|aus|zum|zur)\b/i.test(sample)) return 'de';
  if (/\b(cookbook|recipes?|kitchen|first|my|favorites?|favourites?|sunday|family|baking|cooking|dishes?|breakfast|dinner|desserts?|cookies?|pasta|chicken|with|and|for)\b/i.test(sample)) return 'en';
  return 'de';
}

function recipeTextSnapshot(r) {
  return {
    title: String(r?.title || ''),
    description: String(r?.description || ''),
    ingredients: (r?.ingredients || []).map((i) => ({
      unit: String(i?.unit || ''),
      name: String(i?.name || ''),
      note: String(i?.note || ''),
      group: String(i?.group || ''),
    })),
    steps: (r?.steps || []).map((s) => String(s?.text || '')),
    tags: Array.isArray(r?.tags) ? r.tags.map((x) => String(x || '')).filter(Boolean).slice(0, 4) : [],
    nutritionNote: String(r?.nutrition?.note || ''),
    problem: String(r?.problem || ''),
  };
}

function mergeRecipeSnapshot(recipe, snap, targetLang, i18n) {
  const str = (v) => String(v ?? '').trim();
  const origIngr = recipe?.ingredients || [];
  const trIngr = Array.isArray(snap?.ingredients) ? snap.ingredients : [];
  const ingredients = origIngr.map((orig, idx) => {
    const ti = trIngr[idx];
    return {
      amount: orig.amount || 0,
      ...(orig.amounts ? { amounts: orig.amounts } : {}),
      unit: ti ? str(ti.unit) : (orig.unit || ''),
      name: ti && str(ti.name) ? str(ti.name) : (orig.name || ''),
      note: ti ? str(ti.note) : (orig.note || ''),
      group: ti ? str(ti.group) : (orig.group || ''),
    };
  });
  const origSteps = recipe?.steps || [];
  const trSteps = Array.isArray(snap?.steps) ? snap.steps : [];
  const steps = origSteps.map((orig, idx) => ({
    text: str(trSteps[idx]) || orig.text,
    minutes: orig.minutes || 0,
  }));
  const nutrition = recipe?.nutrition
    ? { ...recipe.nutrition, note: snap?.nutritionNote !== undefined ? str(snap.nutritionNote).slice(0, 180) : (recipe.nutrition.note || '') }
    : null;
  return {
    ...recipe,
    title: str(snap?.title) || recipe.title,
    description: snap?.description !== undefined ? str(snap.description) : (recipe.description || ''),
    ingredients,
    steps,
    tags: Array.isArray(snap?.tags) && snap.tags.length ? snap.tags.map(str).filter(Boolean).slice(0, 4) : (recipe.tags || []),
    nutrition,
    problem: snap?.problem !== undefined ? str(snap.problem) : (recipe.problem || ''),
    textLang: targetLang,
    i18n,
  };
}

const TARGET_LANG_NAME = {
  de: 'Deutsch (natürliches, idiomatisches Küchendeutsch)',
  en: 'English (natural culinary English)',
  ru: 'Русский (естественный кулинарный русский язык)',
};

// Wendet eine bereits zwischengespeicherte Übersetzung sofort ohne KI-Anfrage an
export function applyRecipeTranslation(recipe, targetLang = getLang()) {
  const target = TARGET_LANG_NAME[targetLang] ? targetLang : 'de';
  const curLang = recipeLang(recipe);
  const i18n = { ...(recipe?.i18n && typeof recipe.i18n === 'object' ? recipe.i18n : {}) };
  if (!i18n[curLang]) i18n[curLang] = recipeTextSnapshot(recipe);
  if (curLang === target) {
    const changed = recipe?.textLang !== target || !recipe?.i18n?.[curLang];
    return { recipe: { ...recipe, textLang: target, i18n }, fromCache: true, changed };
  }
  const cached = i18n[target];
  if (cached && cached.title) {
    return { recipe: mergeRecipeSnapshot(recipe, cached, target, i18n), fromCache: true, changed: true };
  }
  return { recipe: { ...recipe, i18n }, fromCache: false, changed: false };
}

export function applyBookTranslation(book, targetLang = getLang()) {
  const target = TARGET_LANG_NAME[targetLang] ? targetLang : 'de';
  const curLang = bookLang(book);
  const i18n = { ...(book?.i18n && typeof book.i18n === 'object' ? book.i18n : {}) };
  if (!i18n[curLang] && book?.title) {
    i18n[curLang] = { title: String(book.title || ''), subtitle: String(book.subtitle || '') };
  }
  if (curLang === target) {
    const changed = book?.textLang !== target || !book?.i18n?.[curLang];
    return { book: { ...book, textLang: target, i18n }, fromCache: true, changed };
  }
  const cached = i18n[target];
  if (cached && cached.title) {
    return {
      book: { ...book, title: cached.title, subtitle: cached.subtitle || '', textLang: target, i18n },
      fromCache: true,
      changed: true,
    };
  }
  return { book: { ...book, i18n }, fromCache: false, changed: false };
}

const TRANSLATE_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    description: { type: 'string' },
    ingredients: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          unit: { type: 'string' },
          name: { type: 'string' },
          note: { type: 'string' },
          group: { type: 'string' },
        },
        required: ['unit', 'name', 'note', 'group'],
      },
    },
    steps: { type: 'array', items: { type: 'string' } },
    tags: { type: 'array', items: { type: 'string' } },
    nutritionNote: { type: 'string' },
    problem: { type: 'string' },
  },
  required: ['title', 'description', 'ingredients', 'steps', 'tags', 'nutritionNote', 'problem'],
};

// Übersetzt ein bestehendes oder geteiltes Rezept sauber in die Zielsprache (mit Cache pro Sprache)
export async function translateRecipe(recipe, targetLang = getLang(), { timeoutMs = 90000 } = {}) {
  const target = TARGET_LANG_NAME[targetLang] ? targetLang : 'de';
  const hit = applyRecipeTranslation(recipe, target);
  if (hit.fromCache) return { recipe: hit.recipe, model: 'cache' };

  const origLang = recipeLang(recipe);
  const i18n = { ...(hit.recipe.i18n || {}) };
  if (!i18n[origLang]) i18n[origLang] = recipeTextSnapshot(recipe);

  const payload = recipeTextSnapshot(recipe);
  const prompt = [
    `Übersetze das folgende Kochrezept vollständig und natürlich in: ${TARGET_LANG_NAME[target]}.`,
    'Wichtig:',
    '- Behalte die EXAKTE Reihenfolge und Anzahl der ingredients-Einträge und steps-Einträge bei.',
    '- Übersetze Einheiten passend (z. B. EL/TL ↔ tbsp/tsp ↔ ст. л./ч. л., Stück ↔ pcs ↔ шт., Prise ↔ pinch ↔ щепотка; g/kg/ml/l in Russisch г/кг/мл/л).',
    '- Lass leere Felder leer.',
    '- Angaben in geschweiften Klammern wie {1 TL|1,5 TL|2 TL} behalten diese Form (gleich viele Werte, durch | getrennt); übersetze darin nur die Einheiten.',
    '',
    JSON.stringify(payload),
  ].join('\n');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const run = (model, sig) => {
    const generationConfig = { responseMimeType: 'application/json', responseJsonSchema: TRANSLATE_SCHEMA, temperature: 0.15 };
    const tc = thinkingConfigFor(model, 'MINIMAL');
    if (tc) generationConfig.thinkingConfig = tc;
    return call({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig }, sig, model);
  };
  try {
    const { data, model } = await withFallback(run, controller.signal, { hedgeMs: 0 });
    const tr = parseJson(textOf(data));
    const translated = mergeRecipeSnapshot(recipe, tr, target, i18n);
    translated.i18n = { ...i18n, [target]: recipeTextSnapshot(translated) };
    return { recipe: translated, model };
  } finally {
    clearTimeout(timer);
  }
}

const BOOK_META_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    subtitle: { type: 'string' },
  },
  required: ['title', 'subtitle'],
};

export async function translateBookMeta(book, targetLang = getLang(), { timeoutMs = 45000 } = {}) {
  const target = TARGET_LANG_NAME[targetLang] ? targetLang : 'de';
  const hit = applyBookTranslation(book, target);
  if (hit.fromCache) {
    return {
      title: hit.book.title || '',
      subtitle: hit.book.subtitle || '',
      textLang: target,
      i18n: hit.book.i18n,
    };
  }
  const i18n = { ...(hit.book.i18n || {}) };
  const prompt = [
    `Übersetze Titel und Untertitel dieses Kochbuchs natürlich in: ${TARGET_LANG_NAME[target]}. Lass einen leeren Untertitel leer.`,
    JSON.stringify({ title: book?.title || '', subtitle: book?.subtitle || '' }),
  ].join('\n');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const run = (model, sig) => {
    const generationConfig = { responseMimeType: 'application/json', responseJsonSchema: BOOK_META_SCHEMA, temperature: 0.15 };
    const tc = thinkingConfigFor(model, 'MINIMAL');
    if (tc) generationConfig.thinkingConfig = tc;
    return call({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig }, sig, model);
  };
  try {
    const { data } = await withFallback(run, controller.signal, { hedgeMs: 0 });
    const tr = parseJson(textOf(data));
    const title = String(tr?.title || '').trim() || book?.title || '';
    const subtitle = String(tr?.subtitle || '').trim();
    i18n[target] = { title, subtitle };
    return { title, subtitle, textLang: target, i18n };
  } finally {
    clearTimeout(timer);
  }
}
