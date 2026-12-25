// Rezepte über Google Gemini: aus Fotos von Kochbuchseiten, aus Video-Links und aus Text.
// Der Schlüssel liegt nur auf diesem Gerät.
import { getLang, locale, t as tr_ } from './i18n.js';
import { calmCaps, calmName, checkCopied, checkRecipe, checkTimers, fillIn, germanAndEnglish, introOf, isWhole, languageOf, leftAlone, mainFood, nameByFood, noStar, numberedText, numbersIn, nutritionIn, onlyBaking, pageSource, piecesIn, readSource, recipeFromSource, servingsIn, stepsBetween, tinIn, titleIn } from './quelle.js';
export { warmUp } from './quelle.js';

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
// Springen ein, wenn das gewählte Modell nicht antwortet: Jedes hat ein eigenes kostenloses Tageskontingent. Die beiden kleinen
// zuerst, denn sie antworten in Sekunden, auch wenn die großen gerade überlastet sind, und haben das größte Kontingent
const SPARE_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-3.5-flash'];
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
    r.onerror = () => reject(new AiError(tr_('ai_photo_unreadable')));
    r.readAsDataURL(blob);
  });
}

async function call(body, signal, model = getModel(), key = getKey()) {
  const cleaned = cleanKey(key);
  if (!cleaned) throw new AiError(tr_('ai_no_key'));
  if (!/^[\x21-\x7E]+$/.test(cleaned)) throw new AiError(tr_('ai_key_chars'));
  let res;
  try {
    res = await fetch(`${ENDPOINT}${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cleaned },
      body: JSON.stringify(body),
      signal,
    });
  } catch (ex) {
    const err = new AiError(tr_(ex.name === 'AbortError' ? 'ai_slow' : 'ai_offline'));
    err.offline = ex.name !== 'AbortError'; // Am Handy oft nur kurz: Wechsel zwischen WLAN und Mobilfunk
    throw err;
  }
  let data = null;
  try { data = await res.json(); } catch { /* leere Antwort */ }
  if (!res.ok) {
    const msg = data?.error?.message || '';
    if (res.status >= 500) busyUntil.set(model, Date.now() + BUSY_MS);
    if (res.status === 429 && /PerDay/i.test(JSON.stringify(data?.error?.details || ''))) emptyUntil.set(model, nextQuota());
    const err = new AiError(explainError(res.status, msg, model));
    err.status = res.status;
    err.raw = msg;
    err.badKey = res.status === 401 || /api.?key/i.test(msg) || (res.status === 403 && !/location/i.test(msg));
    // Google nennt bei „Kontingent aufgebraucht“ oft, wie lange man warten soll (z. B. "34s")
    const delay = (data?.error?.details || []).map((d) => d?.retryDelay).find(Boolean);
    const sec = parseFloat(String(delay || ''));
    if (Number.isFinite(sec)) err.retryAfter = sec;
    throw err;
  }
  return data;
}

// Modelle, deren kostenloses Tageskontingent leer ist: Bis es neu beginnt, kommen sie zuletzt dran, statt jedes Mal erst zu scheitern
const emptyUntil = new Map();
const isEmpty = (model) => emptyUntil.get(model) > Date.now();
// Gerade überlastete Modelle (Serverfehler oder lange keine Antwort) kommen einige Minuten lang nach den anderen dran
const busyUntil = new Map();
const BUSY_MS = 5 * 60000;
const isBusy = (model) => busyUntil.get(model) > Date.now();
// Google füllt die Tageskontingente um Mitternacht kalifornischer Zeit auf (in Deutschland meist 9 Uhr)
function nextQuota() {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date());
  const [hour, minute] = ['hour', 'minute'].map((type) => Number(parts.find((p) => p.type === type)?.value || 0));
  return Date.now() + (1440 - (hour % 24) * 60 - minute) * 60000;
}

function explainError(status, msg, model) {
  const m = msg.toLowerCase();
  if (status === 401 || (status === 400 && /api.?key/.test(m))) return tr_('ai_key_invalid');
  if (status === 429 && /\blimit:\s*0\b/i.test(msg)) return tr_('ai_not_free');
  if (status === 429 && isEmpty(model)) return tr_('ai_used_up', { time: new Date(emptyUntil.get(model)).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) });
  if (status === 429) return tr_('ai_paused');
  if (status === 404) return tr_('ai_no_model', { model });
  if (status === 403 && m.includes('location')) return tr_('ai_location');
  if (status === 403) return tr_('ai_key_rights');
  if (status >= 500) return tr_('ai_down');
  return `${tr_('ai_failed', { status })} ${msg.slice(0, 200)}`.trim();
}

function textOf(data) {
  const cand = data?.candidates?.[0];
  const text = (cand?.content?.parts || []).map((p) => (p.thought ? '' : p.text || '')).join('');
  if (!text) {
    const reason = cand?.finishReason || data?.promptFeedback?.blockReason;
    const err = new AiError(tr_(reason === 'SAFETY' ? 'ai_refused' : 'ai_empty'));
    // Leer oder verweigert (RECITATION bei bekannten Rezepten): Ein anderes Modell antwortet oft trotzdem
    err.askNext = reason !== 'SAFETY';
    throw err;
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
    const err = new AiError(tr_('ai_cut'));
    err.askNext = true;
    throw err;
  }
}

const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); reject(new AiError(tr_('ai_slow'))); }, { once: true });
});

const retryable = (ex) => ex instanceof AiError && (ex.askNext || ex.offline || ex.status >= 500 || ex.status === 429 || ex.status === 404);

// Feste Obergrenzen für alles zusammen (nicht pro Versuch)
export const LIMIT_TEXT = 30000; // Text, Rezeptseiten, TikTok
export const LIMIT_VIDEO = 90000; // YouTube und eigene Videos
export const LIMIT_PHOTO = 90000; // mehrere Kochbuchseiten auf einmal
const HEDGE_PHOTO_MS = 20000; // viele Fotos: Ersatzmodell später, sonst zählt jedes Einlesen doppelt
const HEDGE_VIDEO_MS = 12000;
const HEDGE_MS = 7000; // so lange wartet die App, bevor sie zusätzlich das nächste Modell fragt
const REST_MS = 3000; // Pause, bevor ein überlastetes Modell noch einmal gefragt wird
const MAX_TRIES = 3; // je Modell
const MAX_OPEN = 3; // so viele Modelle rechnen höchstens gleichzeitig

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

// Erst das gewählte Modell. Kommt hedgeMs lang nichts, rechnet zusätzlich das nächste mit, und so weiter: Die erste brauchbare
// Antwort gewinnt. Bei Serverfehler oder leerem Kontingent ist sofort das nächste dran, und ein überlastetes Modell bekommt nach
// einer Pause weitere Versuche. Ein Modell, das hängt, hält so die anderen nie auf.
// only: genau diese Modelle, statt des gewählten und seiner Ersatzmodelle.
function withFallback(run, signal, { hedgeMs = HEDGE_MS, only = null } = {}) {
  const models = only || [...new Set([getModel(), ...SPARE_MODELS])];
  const rank = (model) => (isEmpty(model) ? 2 : isBusy(model) ? 1 : 0);
  const queue = [0, 1, 2].flatMap((n) => models.filter((model) => rank(model) === n)).map((model) => ({ model, tries: 0, from: 0 }));
  return new Promise((resolve, reject) => {
    const open = new Map(); // Abbruch → { model, since }
    let lastErr = null;
    let settled = false;
    let hedgeTimer = 0;
    let restTimer = 0;
    let onAbort = null;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(hedgeTimer);
      clearTimeout(restTimer);
      signal?.removeEventListener('abort', onAbort);
      open.forEach(({ model, since }, controller) => {
        if (Date.now() - since > HEDGE_MS * 1.5) busyUntil.set(model, Date.now() + BUSY_MS);
        controller.abort();
      });
      fn(value);
    };
    onAbort = () => finish(reject, new AiError(tr_('ai_slow')));
    const fail = () => {
      if (lastErr instanceof AiError) lastErr.message = `${tr_('ai_none')} ${lastErr.message}`;
      finish(reject, lastErr);
    };
    // Rechnet eins und kommt lange nichts, macht das nächste mit
    const hedge = () => {
      clearTimeout(hedgeTimer);
      if (hedgeMs) hedgeTimer = setTimeout(() => { if (open.size < MAX_OPEN) start(); hedge(); }, hedgeMs);
    };
    const start = () => {
      if (settled) return;
      clearTimeout(restTimer);
      const at = queue.findIndex((x) => x.from <= Date.now());
      if (at < 0) {
        if (queue.length) restTimer = setTimeout(start, Math.min(...queue.map((x) => x.from)) - Date.now() + 5); else if (!open.size) fail();
        return;
      }
      const [next] = queue.splice(at, 1);
      const { model } = next;
      const controller = new AbortController();
      open.set(controller, { model, since: Date.now() });
      hedge();
      Promise.resolve()
        .then(() => run(model, controller.signal))
        .then((data) => { busyUntil.delete(model); open.delete(controller); finish(resolve, { data, model }); }, (ex) => {
          open.delete(controller);
          if (settled) return;
          lastErr = ex;
          if (!retryable(ex)) {
            if (!open.size) finish(reject, ex);
            return;
          }
          const tries = next.tries + 1;
          // Google sagt oft, wie lange die Pause dauert. Mehr als einige Sekunden wartet hier niemand
          const wait = ex.offline ? 1500 : ex.status >= 500 ? REST_MS * tries : ex.status === 429 && !isEmpty(model) && ex.retryAfter <= 10 ? ex.retryAfter * 1000 + 200 : 0;
          if (wait && tries < MAX_TRIES) queue.push({ model, tries, from: Date.now() + wait });
          if (open.size < 2) start();
        });
    };
    if (signal?.aborted) { onAbort(); return; }
    signal?.addEventListener('abort', onAbort, { once: true });
    start();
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
    amount: { type: 'number', description: 'Menge als Zahl (0,5 für ½); bei „2–3“ die kleinere; 0, wenn keine Menge angegeben ist („Salz nach Geschmack“)' },
    amountMax: { type: 'number', description: 'Nur bei einem Bereich wie „2–3 EL“ die größere Zahl (3), sonst 0' },
    about: { type: 'boolean', description: 'Ungefähre oder geschätzte Menge („ca.“, „etwa“)?' },
    unit: { type: 'string', description: 'Einheit kurz: g, kg, ml, l, EL, TL, Prise, Stück, Bund, Dose, Zehe … oder leer' },
    name: { type: 'string', description: 'Zutat, z. B. „Mehl (Type 405)“' },
    note: { type: 'string', description: 'Zusatz wie „fein gehackt“ oder „zimmerwarm“, sonst leer' },
    group: { type: 'string', description: 'Gruppe, falls das Rezept die Zutaten gliedert (z. B. „Für den Teig“), sonst leer' },
  },
  required: ['amount', 'amountMax', 'about', 'unit', 'name', 'note', 'group'],
};

const MICROS_SCHEMA = {
  type: 'object',
  description: 'Geschätzte Kern-Mikronährstoffe derselben Portion (nur ungefähre Richtwerte)',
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
  required: ['sugar', 'satFat', 'salt', 'vitC', 'vitD', 'iron', 'calcium', 'magnesium'],
};

// Nur die Werte einer Portion, die je 100 g rechnet die App aus (normNutrition). Nie als ganze Zahl verlangen: Will die KI
// „288.5“ schreiben, ist ihr dort der Punkt verboten, und sie hängt stattdessen Tausende Nullen an
const NUTRITION_SCHEMA = {
  type: 'object',
  description: 'Ungefähre Nährwerte einer Portion des fertigen Gerichts',
  properties: {
    grams: { type: 'number', description: 'Ungefähres Gewicht einer Portion des fertigen Gerichts in Gramm' },
    kcal: { type: 'number', description: 'Kalorien (kcal)' },
    protein: { type: 'number', description: 'Eiweiß in Gramm' },
    carbs: { type: 'number', description: 'Kohlenhydrate in Gramm' },
    fat: { type: 'number', description: 'Fett in Gramm' },
    fiber: { type: 'number', description: 'Ballaststoffe in Gramm' },
    micros: MICROS_SCHEMA,
    note: { type: 'string', description: 'Kurzer Hinweis (max. 1 Satz), falls Mengen geschätzt wurden, sonst leer' },
  },
  required: ['grams', 'kcal', 'protein', 'carbs', 'fat', 'fiber', 'micros', 'note'],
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
    servings: { type: 'number', description: 'Portionen laut Vorlage, sonst aus den Mengen geschätzt; 0, wenn nicht abzuschätzen' },
    servingsGuess: { type: 'boolean', description: 'true, wenn servings nicht in der Vorlage steht, sondern geschätzt ist' },
    yield: { type: 'string', description: 'Form oder Ausbeute, falls genannt, z. B. „Springform 26 cm“ oder „9 Brötchen“, sonst leer' },
    prepMinutes: { type: 'number', description: 'Vorbereitung in Minuten; 0, wenn unbekannt' },
    totalMinutes: { type: 'number', description: 'Gesamtzeit in Minuten (mit Garen, ohne lange Kühlzeiten); 0, wenn unbekannt' },
    difficulty: { type: 'string', enum: ['leicht', 'mittel', 'anspruchsvoll', ''] },
    ingredients: { type: 'array', items: INGREDIENT },
    steps: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' }, minutes: { type: 'number', description: 'Nur eine in der Vorlage genannte Wartezeit oder Garzeit dieses Schritts in Minuten (auch im Schritttext nennen), sonst 0' } }, required: ['text', 'minutes'] } },
    tips: { type: 'array', items: { type: 'string' }, description: 'Hinweise aus der Vorlage, die beim Nachkochen helfen (Ersatz, Trick, Aufbewahrung), je ein kurzer Satz; keine eigenen; sonst leer' },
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
  required: ['isRecipe', 'title', 'description', 'servings', 'servingsGuess', 'yield', 'prepMinutes', 'totalMinutes', 'difficulty', 'ingredients', 'steps', 'tips', 'tags', 'nutrition', 'categories', 'cuisine', 'language', 'dishPhoto', 'problem', 'imageQuery'],
};

const LANG_RULE = {
  de: 'Schreib alle Texte (Titel, Beschreibung, Zutaten, Einheiten, Zusätze, Gruppen, Schritte, Tipps, Stichworte, nutrition.note, problem) auf Deutsch; ist die Vorlage in einer anderen Sprache, übersetze jedes Wort natürlich ins Deutsche und rechne amerikanische Maße (cups, oz, lb, °F) in Gramm, Milliliter und °C um. Lass difficulty immer bei einem der Enum-Werte leicht/mittel/anspruchsvoll.',
  en: 'Write all text fields (title, description, ingredients, units, notes, groups, steps, tips, tags, nutrition.note, problem) in natural English; if the source is in another language, translate every word cleanly into English and convert US cups/oz/lb/°F into metric grams (g), ml, and °C. Keep difficulty as one of the schema enum values leicht/mittel/anspruchsvoll.',
  ru: 'Пиши все текстовые поля (title, description, ingredients, unit, note, group, steps, tips, tags, nutrition.note, problem) на естественном русском языке; если оригинал на другом языке, переведи каждое слово на русский и переведи американские меры (cups, oz, lb, °F) в граммы (г), миллилитры (мл) и °C. Поле difficulty оставь одним из значений схемы leicht/mittel/anspruchsvoll.',
  pl: 'Pisz wszystkie pola tekstowe (title, description, ingredients, unit, note, group, steps, tips, tags, nutrition.note, problem) naturalnym językiem polskim; jeśli źródło jest w innym języku, przetłumacz każde słowo na polski i przelicz miary amerykańskie (cups, oz, lb, °F) na gramy (g), mililitry (ml) i °C. Pole difficulty zostaw jako jedną z wartości schematu leicht/mittel/anspruchsvoll.',
  tr: 'Tüm metin alanlarını (title, description, ingredients, unit, note, group, steps, tips, tags, nutrition.note, problem) doğal Türkçe yaz; kaynak başka bir dildeyse her kelimeyi Türkçeye çevir ve Amerikan ölçülerini (cups, oz, lb, °F) gram (g), mililitre (ml) ve °C birimlerine dönüştür. difficulty alanını şemadaki leicht/mittel/anspruchsvoll değerlerinden biri olarak bırak.',
};

export function rulesForLang(lang = getLang()) {
  return [
    LANG_RULE[lang] || LANG_RULE.de,
    'Übernimm Mengen genau so wie angegeben, erfinde keine. Ohne Angabe ist amount 0. Ein Bereich wie „2–3 EL“ ist amount 2 und amountMax 3, nie der Mittelwert. Bei „ca.“ und „etwa“ ist about true.',
    'Schritte kurz und klar in eigenen Worten, ein Arbeitsschritt pro Eintrag, in der richtigen Reihenfolge. Nenne darin alle Temperaturen und Zeiten der Vorlage. Zeiten im Wortlaut übernehmen („10–14 Stunden“, „über Nacht“), nicht umrechnen. minutes ist die Garzeit oder Wartezeit dieses Schritts, bei einem Bereich der größere Wert. Erfinde keine Zeit: steht keine in der Vorlage, ist minutes 0.',
    'servings: Nennt die Vorlage keine Portionen, schätze sie aus den Mengen und setz servingsGuess auf true. Ist ein ganzer Kuchen, ein Brot oder ein Blech als „1 Portion“ angegeben, nimm stattdessen die übliche Stückzahl (z. B. 12) mit servingsGuess true.',
    'nutrition: Schätze realistische Nährwerte einer Portion des fertigen Gerichts und ihr Gewicht in Gramm (grams) anhand der Zutaten und Mengen. Fehlen Mengen, nutze typische Mengen und vermerke das kurz in nutrition.note.',
    'Ist kein Rezept zu erkennen, setze isRecipe auf false und beschreib in problem, warum.',
  ];
}

export function normNutrition(n) {
  if (!n || typeof n !== 'object') return null;
  const int0 = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : 0);
  const num1 = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v) * 10) / 10) : 0);
  // Die KI nennt nur die Werte einer Portion und ihr Gewicht
  const one = !n.per100g && !n.perServing;
  const share = one && n.grams >= 20 && n.grams <= 3000 ? 100 / n.grams : 0;
  const part = (from) => Object.fromEntries(Object.entries(from || {}).filter(([, v]) => Number(v) > 0).map(([k, v]) => [k, v * share]));
  const p100 = one ? { ...part(n), micros: part(n.micros) } : n.per100g || {};
  const pSrv = one ? { ...n, grams: share ? n.grams : 0 } : n.perServing || {};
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
    ...(/^(?:serving|100g)$/.test(n.stated) ? { stated: n.stated } : {}), // welche der beiden Angaben so im Rezept steht, die andere ist geschätzt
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
    amount: Number(i?.amount) > 0 ? Number(i.amount) : 0, unit: str(i?.unit), name: calmName(noStar(str(i?.name))), note: noStar(str(i?.note)), group: calmCaps(str(i?.group)),
    ...(Number(i?.amount) > 0 && Number(i?.amountMax) > Number(i.amount) ? { amountMax: Number(i.amountMax) } : {}),
    ...(Number(i?.amount) > 0 && i?.about === true ? { about: true } : {}),
  })).filter((i) => i.name);
  const steps = (Array.isArray(r?.steps) ? r.steps : []).map((s) => (typeof s === 'string' ? { text: str(s), minutes: 0 } : { text: str(s?.text), minutes: int(s?.minutes) })).filter((s) => s.text);
  const tips = (Array.isArray(r?.tips) ? r.tips : []).map((x) => str(x?.text ?? x)).filter(Boolean).slice(0, 6);
  const dp = r?.dishPhoto;
  // Mengen je Personenzahl (Rezeptkarten mit Spalten 2P/3P/4P)
  const opts = (Array.isArray(r?.servingOptions) ? r.servingOptions : []).map(int);
  const columns = opts.length >= 2 && opts.length <= 6 && opts.every((v, k) => v > 0 && (!k || v > opts[k - 1])) ? opts : null;
  if (columns) {
    (Array.isArray(r.ingredients) ? r.ingredients : []).filter((i) => str(i?.name)).forEach((raw, k) => {
      const a = (Array.isArray(raw.amounts) ? raw.amounts : []).map((v) => (Number(v) > 0 ? Number(v) : 0));
      if (a.length === columns.length && a[0] > 0) { Object.assign(ingredients[k], { amount: a[0], amounts: a }); delete ingredients[k].amountMax; }
    });
  } else steps.forEach((s) => { s.text = s.text.replace(/\{([^{}|]*)\|[^{}]*\}/g, '$1'); });
  return {
    isRecipe: r?.isRecipe !== false && !!str(r?.title) && (ingredients.length > 0 || steps.length > 0),
    title: calmCaps(str(r?.title)).replace(/(\S) tarifi$/iu, '$1'), // „KNUSPRIGE KARTOFFELN“ von einer Rezeptkarte, „Menemen tarifi“ (Rezept für Menemen)
    description: str(r?.description),
    servings: columns ? columns[0] : int(r?.servings),
    ...(columns ? { servingOptions: columns } : {}),
    ...(!columns && r?.servingsGuess === true && int(r?.servings) ? { servingsGuess: true } : {}),
    ...(!columns && r?.pieces === true && int(r?.servings) > 1 ? { pieces: true } : {}),
    ...(str(r?.yield) ? { yield: str(r.yield).slice(0, 80) } : {}),
    prepMinutes: int(r?.prepMinutes),
    totalMinutes: int(r?.totalMinutes),
    difficulty: str(r?.difficulty),
    ingredients,
    steps,
    ...(tips.length ? { tips } : {}),
    tags: (Array.isArray(r?.tags) ? r.tags : []).map(str).filter(Boolean).slice(0, 4),
    nutrition: normNutrition(r?.nutrition),
    categories: [...new Set((Array.isArray(r?.categories) ? r.categories : []).map(str).filter((c) => CATEGORY_IDS.includes(c)))],
    cuisine: CUISINE_IDS.includes(str(r?.cuisine)) ? str(r.cuisine) : '',
    textLang: getLang(),
    language: str(r?.language).toLowerCase().slice(0, 2),
    dishPhoto: dp && !dp.person && Number.isInteger(dp.page) && dp.page >= 0 && Array.isArray(dp.box) && dp.box.length === 4 ? { page: dp.page, box: dp.box.map(Number), rotate: TURN_FOR_TOP[dp.textTop] || 0 } : null,
    problem: /^(?:keine?s?(?: probleme?)?|nichts|none|no(?: problems?)?|n\/a|leer|нет|-+)[.!]?$/i.test(str(r?.problem)) ? '' : str(r?.problem),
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

// Antwortformen, die Google nicht angenommen hat (manchmal sind sie ihm zu groß): Dort steht die Form im Text der Anfrage
const refusedForms = new WeakSet();
// Eine Anfrage mit fester Antwortform. Liefert die Rohdaten der KI und das Modell, das geantwortet hat.
// Eingerückt über viele Zeilen ist die Antwort fast doppelt so lang, und so lange wartet man auch
const COMPACT = 'Schreib das JSON in eine einzige Zeile, ohne Einrückungen und ohne Zeilenumbrüche.';
async function ask(parts, { timeoutMs = LIMIT_TEXT, signal = null, thinking = 'MINIMAL', mediaResolution = '', schema = RECIPE_SCHEMA, hedgeMs } = {}) {
  const limit = timeLimit(timeoutMs, signal);
  const run = async (model, sig) => {
    const generationConfig = { responseMimeType: 'application/json', temperature: 0.2 };
    const tc = thinkingConfigFor(model, thinking);
    if (tc) generationConfig.thinkingConfig = tc;
    if (mediaResolution) generationConfig.mediaResolution = mediaResolution;
    const send = (extra, form) => call({ contents: [{ role: 'user', parts: [...parts, { text: COMPACT }, ...extra] }], generationConfig: { ...generationConfig, ...form } }, sig, model);
    if (!refusedForms.has(schema)) {
      try {
        return parseJson(textOf(await send([], { responseJsonSchema: schema })));
      } catch (ex) {
        if (ex.status !== 400 || ex.badKey || !/schema|constraint|invalid argument/i.test(ex.raw)) throw ex;
      }
    }
    const answer = parseJson(textOf(await send([{ text: `Antworte nur mit JSON nach diesem Schema, ohne weiteren Text:\n${JSON.stringify(schema)}` }])));
    refusedForms.add(schema);
    return answer;
  };
  try {
    return await withFallback(run, limit.signal, { hedgeMs });
  } finally {
    limit.done();
  }
}
async function structured(parts, options) {
  const { data, model } = await ask(parts, options);
  return { recipe: withoutText(data), model };
}
// Fotos, Videodatei und Geminis Seitenleser: Hier hat die App keinen Text, mit dem sie die Antwort vergleichen kann
function withoutText(data) {
  const list = (Array.isArray(data?.ingredients) ? data.ingredients : []).filter(Boolean);
  const columns = data?.servingOptions?.length >= 2; // „2P | 3P | 4P“: mehrere Mengen in einer Zeile
  const language = String(data?.language || getLang()).toLowerCase().slice(0, 2);
  const recipe = normRecipe({ ...data, ingredients: columns ? list : checkCopied(list, { lang: getLang(), language }) });
  recipe.steps = checkTimers(recipe.steps, getLang());
  recipe.problem = [sourceHints(data, recipe), recipe.problem].filter(Boolean).join(' ');
  if (recipe.isRecipe && lacksParts(recipe, data)) recipe.incomplete = true;
  return recipe;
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
        properties: { raw: { type: 'string', description: 'Zuerst abschreiben: die Zutat mit ihrer Menge Zeichen für Zeichen so, wie sie dasteht, z. B. „2–3 EL Zucker, gesiebt“. Leer, wenn sie nur in einem Schritt vorkommt' }, ...INGREDIENT.properties, amounts: { type: 'array', items: { type: 'number' }, description: 'Menge je Eintrag in servingOptions, gleiche Reihenfolge; leer, wenn servingOptions leer ist' } },
        required: ['raw', ...INGREDIENT.required, 'amounts'],
      },
    },
    pieces: { type: 'boolean', description: 'true, wenn servings eine Stückzahl ist („ergibt 40 Stück“, „für 12 Muffins“). false bei Portionen oder Personen' },
    complete: { type: 'boolean', description: 'Stehen alle Zutaten und alle Schritte auf den Fotos? false, wenn eine Seite fehlt oder etwas abgeschnitten ist' },
    recipes: { type: 'integer', description: 'Wie viele verschiedene Rezepte mit eigener Zutatenliste sind auf den Fotos?' },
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
  required: [...RECIPE_SCHEMA.required, 'servingOptions', 'pieces', 'complete', 'recipes'],
};

// Ein oder mehrere Fotos von Kochbuchseiten. slides: die Bilder eines TikTok-Fotobeitrags, context ist dann sein Text
export async function recipeFromPhotos(blobs, { slides = false, context = '', timeoutMs = LIMIT_PHOTO, signal = null } = {}) {
  const parts = [];
  for (const b of blobs) parts.push({ inline_data: { mime_type: 'image/jpeg', data: await blobToBase64(b) } });
  parts.push({ text: [
    slides
      ? `Du siehst ${blobs.length > 1 ? `die ${blobs.length} Bilder (Nummer 0 bis ${blobs.length - 1})` : 'das Bild'} eines Fotobeitrags zu einem Gericht. Auf manchen Bildern steht das Rezept oder ein Teil davon, andere zeigen nur das Essen. Lies das Rezept vollständig ab.`
      : `Du siehst ${blobs.length > 1 ? `${blobs.length} Fotos (Nummer 0 bis ${blobs.length - 1}) von Seiten (z. B. Vorder- und Rückseite einer Rezeptkarte), die zusammen GENAU EIN Rezept ergeben` : 'ein Foto eines Rezepts'}: aus einem Kochbuch, von einer Rezeptkarte, handgeschrieben oder als Bildschirmfoto. Lies das Rezept vollständig ab. Die Fotos können gedreht sein. Knöpfe, Werbung und Kommentare auf einem Bildschirmfoto gehören nicht dazu.`,
    blobs.length > 1 ? 'Die Bilder können sich überlappen (z. B. Bildschirmfotos einer langen Seite): Was doppelt zu sehen ist, kommt nur einmal ins Rezept.' : '',
    'Stehen mehrere Rezepte auf den Fotos (z. B. auf der linken und der rechten Buchseite), nimm nur eins: das vollständigste. Mische nichts aus den anderen dazu.',
    'Ist etwas abgeschnitten oder unleserlich, rate nicht, sondern schreib kurz in problem, was fehlt.',
    ...rulesForLang(),
    'dishPhoto: Ist auf einem Foto ein Bild des fertigen Gerichts zu sehen, gib das Foto (page) und den Rahmen (box) genau um dieses Bild an (ohne Text). Nimm das größte, schönste Bild (meist auf der Vorderseite), nie ein kleines Bild eines Zubereitungsschritts und nie ein Bild mit Personen. Sonst page -1 und box leer.',
    'Stehen Mengen für mehrere Personenzahlen da (z. B. Spalten 2P | 3P | 4P): trage die Zahlen in servingOptions ein und gib bei jeder Zutat in amounts die gedruckte Menge je Spalte an (nicht selbst hochrechnen). amount und servings gelten für die kleinste Zahl.',
    'Stehen dann in den Schritten Mengen in der Form „1 TL [1,5 TL | 2 TL]“, schreib sie als {1 TL|1,5 TL|2 TL} mit genau einem Wert je Personenzahl in derselben Reihenfolge. Die geschweiften Klammern nur dafür verwenden.',
    'Zutaten, die nur im Text oder in den Schritten vorkommen (z. B. „Basiszutaten aus Deiner Küche“ wie Butter, Öl, Salz, Milch, Honig), gehören auch in ingredients, mit group „Aus deiner Küche“ (in der Zielsprache) und den Mengen aus den Schritten.',
    'Stehen Nährwerte gedruckt da, übernimm genau diese in nutrition (statt zu schätzen) und vermerke in nutrition.note, dass sie aus der Vorlage stammen.',
    'Schritte, die vor dem ersten nummerierten Schritt stehen (z. B. Gemüse waschen), gehören als erster Schritt dazu.',
    context ? `Das ist der Text zum Beitrag. Nutze ihn zusätzlich zu den Bildern (Titel, Mengen, Zeiten):\n${context.slice(0, 8000)}` : '',
  ].filter(Boolean).join('\n') });
  return structured(parts, { thinking: 'LOW', timeoutMs, signal, schema: PHOTO_SCHEMA, hedgeMs: timeoutMs >= LIMIT_PHOTO ? HEDGE_PHOTO_MS : HEDGE_MS });
}

// ---------- Rezept aus einer Textvorlage (Videobeschreibung, Rezeptseite, eingefügter Text)
// Die Vorlage geht in nummerierten Zeilen an die KI. Zu jeder Zutat und jedem Schritt nennt sie die Zeile, aus der das
// stammt. Damit prüft js/quelle.js, ob etwas verloren, verändert oder erfunden wurde.
const STEP = RECIPE_SCHEMA.properties.steps.items;
const LINE = { type: 'integer', description: 'Nummer der Zeile, aus der das stammt' };
const WITH_LINES = {
  ingredients: { type: 'array', items: { ...INGREDIENT, properties: { line: LINE, ...INGREDIENT.properties }, required: ['line', ...INGREDIENT.required] } },
  steps: {
    type: 'array',
    items: { ...STEP, properties: { lines: { type: 'array', items: { type: 'integer' }, description: 'Nummern aller Zeilen, aus denen dieser Schritt stammt' }, ...STEP.properties }, required: ['lines', ...STEP.required] },
  },
};
const SOURCE_SCHEMA = (() => {
  const { dishPhoto, ...fields } = RECIPE_SCHEMA.properties;
  const properties = {
    ...fields,
    ...WITH_LINES,
    tips: { type: 'array', description: fields.tips.description, items: { type: 'object', properties: { line: LINE, text: { type: 'string' } }, required: ['line', 'text'] } },
    complete: { type: 'boolean', description: 'Reichen die Schritte, um das ganze Gericht nachzukochen? false nur, wenn wesentliche Arbeitsschritte fehlen (z. B. steht nur die Backzeit da)' },
    recipes: { type: 'integer', description: 'Wie viele verschiedene Gerichte mit eigener Zutatenliste stehen in der Vorlage? Dasselbe Gericht noch einmal in einer anderen Sprache zählt nicht mit.' },
  };
  return { type: 'object', properties, required: [...RECIPE_SCHEMA.required.filter((k) => k !== 'dishPhoto'), 'complete', 'recipes'] };
})();
const SOURCE_RULES = [
  'Unten steht eine Vorlage in nummerierten Zeilen („12| 300 g Mehl“). Übertrage das Rezept daraus vollständig und genau. Ignoriere Werbung, Links, Rabattcodes, Menüs und Kommentare anderer Leute.',
  'Nenne zu jeder Zutat in line und zu jedem Schritt in lines die Nummern der Zeilen, aus denen sie stammen. Was in keiner Zeile steht, gehört nicht ins Rezept. Lass keine Zutat und keinen Arbeitsschritt aus, auch nicht Salz, Öl oder das Vorheizen.',
  'Eine Zeile mit mehreren Zutaten („Salz und Pfeffer“) ergibt mehrere Einträge. Alternativen („oder 8 g frische Hefe“) gehören in note. Steht die Menge in einer eigenen Zeile direkt vor oder nach der Zutat, gehört sie dazu.',
  'Stehen Zutaten unter einer Zwischenüberschrift („Für den Teig“), kommt deren Name in group.',
  'Enthält die Vorlage mehrere Rezepte, nimm nur das erste vollständige, bei einer Rezeptseite das aus dem Titel. Dasselbe Rezept in zwei Sprachen ist ein Rezept.',
  'Auch ein Teilrezept (nur Zutaten oder nur Schritte) ist ein Rezept: isRecipe true. Stehen keine Schritte da, bleibt steps leer.',
];

const BETWEEN = 'Die Anweisungen stehen hier jeweils unter den Zutaten, um die es geht („2 Zwiebeln“, „1 Chili“, darunter „Pürieren“). Nenne diese Zutaten im Schritt.';
const sourcePrompt = (src, rules) => [
  ...rules,
  ...(stepsBetween(src) ? [BETWEEN] : []),
  ...rulesForLang(),
  '',
  src.facts.title ? `Titel: ${src.facts.title}` : '',
  src.facts.description ? `Beschreibung: ${src.facts.description}` : '',
  src.facts.yield ? `Portionen: ${src.facts.yield}` : '',
  src.facts.prep ? `Vorbereitung: ${src.facts.prep} Minuten` : '',
  src.facts.total ? `Gesamtzeit: ${src.facts.total} Minuten` : '',
  'Vorlage:',
  numberedText(src).slice(0, 20000),
].filter((l, i, all) => l || all[i - 1]).join('\n');

const MISSING_SCHEMA = { type: 'object', properties: WITH_LINES, required: ['ingredients', 'steps'] };
// Bei einer Übersetzung fehlende Zeilen kann die App nicht selbst ergänzen: gezielt nur nach ihnen fragen
async function askForLines(missing, title, signal) {
  const { data } = await ask([{ text: [
    `Diese Zeilen aus dem Rezept „${title}“ fehlen noch. Übertrage sie als Zutat oder als Schritt, mit ihrer Nummer in line oder lines. Lass nur weg, was weder Zutat noch Arbeitsschritt ist (Werbung, Begrüßung).`,
    ...rulesForLang().slice(0, 3),
    '',
    ...missing.map((l) => `${l.n}| ${l.text}`),
  ].join('\n') }], { timeoutMs: 12000, signal, schema: MISSING_SCHEMA });
  return data;
}

// Manchmal lässt die KI ein Wort in der Originalsprache stehen („400 g Говядина“). Nur diese Stellen lässt die App noch einmal übersetzen
async function translateRest(recipe, src, signal) {
  const spots = leftAlone(recipe, src, getLang());
  if (!spots.length) return;
  const { data } = await ask([{ text: [
    `Diese Stellen aus dem Rezept „${recipe.title}“ sind noch nicht übersetzt. Übersetze jede und gib sie in derselben Reihenfolge zurück.`,
    ...rulesForLang().slice(0, 3),
    '',
    ...spots.map(([o, key], k) => `${k + 1}| ${o[key]}`),
  ].join('\n') }], { timeoutMs: 8000, signal, schema: { type: 'object', properties: { texts: { type: 'array', items: { type: 'string' } } }, required: ['texts'] } });
  const texts = (Array.isArray(data?.texts) ? data.texts : []).map((x) => String(x ?? '').replace(/^\d+\| ?/, '').trim());
  if (texts.length === spots.length) spots.forEach(([o, key], k) => { if (texts[k]) o[key] = texts[k]; });
}

function servingsOf(data, src) {
  const known = servingsIn(src);
  const n = Math.round(Number(data?.servings)) || 0;
  if (known.includes(n)) return { servings: n, servingsGuess: false, pieces: piecesIn(src, n) };
  if (!known.length || (n > 1 && Math.max(...known) === 1)) return { servings: n, servingsGuess: n > 0 }; // „1 Portion“ für ein ganzes Blech
  return { servings: known[0], servingsGuess: false, pieces: piecesIn(src, known[0]) };
}

// Stehen Nährwerte auf der Rezeptseite oder im Beitrag, gehen sie vor die Schätzung der KI
function siteNutrition(site, estimate, src, servings, note = 'nutri_from_site') {
  const value = (x) => Number(String(x ?? '').replace(',', '.').match(/\d+(?:\.\d+)?/)?.[0] || 0);
  const kj = /kj/i.test(site?.calories || '') && !/kcal/i.test(site.calories);
  // „54 ккал“ für einen Teller Borschtsch: Viele russische Seiten meinen 100 g, ohne es dazuzuschreiben
  const plain100 = () => {
    const n = value(site?.calories) / (kj ? 4.184 : 1);
    const [little, whole] = [estimate?.per100g?.kcal, estimate?.perServing?.kcal];
    return little && whole ? whole > little * 1.6 && Math.abs(Math.log(n / little)) * 2 < Math.abs(Math.log(n / whole)) : /ккал/i.test(site?.calories || '') && n < 130;
  };
  const per100 = /100 ?(?:g|ml|г|мл)/i.test(site?.servingSize || '') || (!site?.servingSize && value(site?.calories) > 0 && plain100());
  // „1 Portion“ für ein ganzes Blech: auf die Stückzahl umrechnen
  const share = per100 ? 1 : (numbersIn(src.facts.yield || '')[0] || servings || 1) / (servings || 1);
  const kcal = (value(site?.calories) / (kj ? 4.184 : 1)) * share;
  if (!(kcal >= 15 && kcal <= 3000)) return estimate;
  const old = (per100 ? estimate?.per100g : estimate?.perServing) || {};
  const found = { protein: value(site.proteinContent), carbs: value(site.carbohydrateContent), fat: value(site.fatContent), fiber: value(site.fiberContent) };
  const own = { ...old, kcal };
  Object.entries(found).forEach(([k, v]) => { own[k] = v ? v * share : (old[k] || 0) * (old.kcal ? kcal / old.kcal : 1); });
  const grams = estimate?.perServing?.grams || 0;
  const scaled = (from, factor) => ({ ...from, ...Object.fromEntries(['kcal', 'protein', 'carbs', 'fat', 'fiber'].map((k) => [k, own[k] * factor])) });
  return normNutrition({
    per100g: per100 ? own : grams ? scaled(estimate.per100g, 100 / grams) : estimate?.per100g,
    perServing: per100 ? (grams ? scaled(estimate?.perServing, grams / 100) : null) : { ...own, grams },
    note: tr_(note),
    stated: (found.protein && found.carbs && found.fat) || !estimate ? (per100 ? '100g' : 'serving') : '',
  });
}

// Hinweise, die auf der Rezeptseite über den Zutaten stehen
function sourceHints(data, recipe, src = null) {
  const n = recipe.ingredients.length;
  const own = src && Number(data?.recipes) > 1 ? recipeFromSource(src, getLang()) : null;
  const same = !!own?.twice && !own.others; // Die KI zählt die Übersetzung manchmal als zweites Rezept
  return [
    Number(data?.recipes) > 1 && !same ? tr_('source_many', { n: Math.round(data.recipes) }) : '',
    n >= 4 && recipe.ingredients.filter((i) => i.amount).length < n / 3 ? tr_('source_no_amounts') : '',
  ].filter(Boolean).join(' ');
}

// Mehrere Zutaten, aber als Schritt nur „bei 180 Grad 40 Minuten backen“: Die Zubereitung fehlt
const bakes = (recipe) => recipe.ingredients.length >= 4 && onlyBaking(recipe.steps.map((s) => s.text));
// Fehlt etwas Wesentliches? data: Antwort der KI. Bei vielen Schritten ist ihr „complete: false“ meist ein Irrtum
const lacksParts = (recipe, data) => !recipe.ingredients.length || !recipe.steps.length || (data?.complete === false && recipe.steps.length <= 3) || bakes(recipe);

// Keine KI erreichbar: Zutaten und Schritte wörtlich aus der Vorlage, ohne Übersetzung. null, wenn das kein Rezept ergibt.
// noAi: Die KI kann das später nachholen (finishRecipe).
function recipeWithoutAi(src) {
  const { others = 0, twice = false, dish = '', ...own } = recipeFromSource(src, getLang()) || {};
  if (!own.ingredients) return null;
  const food = mainFood(own.ingredients);
  const title = dish || titleIn(src) || nameByFood(own.ingredients, getLang(), own.steps.map((s) => s.text)) || (food.length > 1 ? tr_('recipe_with', { list: food.map((x) => (getLang() === 'de' ? x : x.charAt(0).toLowerCase() + x.slice(1))).join(', ') }) : tr_('recipe_fallback'));
  const intro = introOf(src.facts.description);
  const recipe = normRecipe({ ...own, isRecipe: true, title, description: plain(intro) === plain(title) ? '' : intro, servings: servingsIn(src)[0] || 0, pieces: piecesIn(src, servingsIn(src)[0]), yield: tinIn(src), prepMinutes: src.facts.prep, totalMinutes: src.facts.total });
  recipe.textLang = recipeLang({ ...recipe, textLang: '' });
  const told = src.facts.nutrition || nutritionIn(src, recipe.servings);
  if (told) recipe.nutrition = siteNutrition(told, null, src, recipe.servings, src.facts.nutrition ? undefined : 'nutri_from_post');
  return { ...recipe, incomplete: !recipe.steps.length || bakes(recipe), problem: [others ? tr_('source_more') : '', tr_('source_no_ai')].filter(Boolean).join(' '), noAi: true };
}

// media: ein Video, das zur Vorlage gehört. Dann dürfen Zutaten und Schritte auch von dort kommen.
// alone: Antwortet die KI nicht, entsteht das Rezept ohne sie, und src geht mit zurück: Damit stellt finishRecipe es später fertig.
async function readSourceText(src, { signal = null, timeoutMs = LIMIT_TEXT, media = null, rules = SOURCE_RULES, alone = !media, ...options } = {}) {
  const lang = getLang();
  const limit = timeLimit(timeoutMs, signal);
  try {
    let answer;
    try {
      answer = await ask([...(media ? [media] : []), { text: sourcePrompt(src, rules) }], { timeoutMs, signal: limit.signal, schema: SOURCE_SCHEMA, ...options });
    } catch (ex) {
      // Ungültiger Schlüssel und Abbruch melden, sonst nicht in einer Sackgasse enden
      const own = ex.badKey || signal?.aborted || !alone ? null : recipeWithoutAi(src);
      if (!own) throw ex;
      return { recipe: own, model: '', src };
    }
    const { data, model } = answer;
    const opts = { lang, language: languageOf(src, data, lang), open: !!media };
    if (data?.isRecipe === false || !String(data?.title || '').trim()) {
      const { noAi, ...own } = (alone && isWhole(src) && recipeWithoutAi(src)) || {};
      return { recipe: noAi ? { ...own, problem: '' } : normRecipe({ ...data, isRecipe: false }), model };
    }
    let checked = checkRecipe(data, src, opts);
    let foreign = false;
    if (checked.missing.length) {
      const more = await askForLines(checked.missing, data.title, limit.signal).catch(() => null);
      const merged = { ...data, ingredients: [...(data.ingredients || [])], steps: [...(data.steps || [])] };
      if (more) fillIn(merged, more.ingredients || [], (more.steps || []).filter((x) => x?.lines?.length));
      // Was die KI auch jetzt weglässt, gehört nicht ins Rezept. Antwortet sie nicht, bleiben die Zeilen in der Originalsprache.
      checked = checkRecipe(merged, src, { ...opts, fill: !more });
      foreign = !more;
    }
    const { servings, servingsGuess, pieces } = servingsOf(data, src);
    const form = String(data.yield || '') || (opts.language === lang ? tinIn(src) : '');
    const inSource = numbersIn(numberedText(src).replace(/^\d+\| /gm, '') + ' ' + (src.facts.yield || ''));
    const recipe = normRecipe({ ...data, ...checked, servings, servingsGuess, pieces, yield: media || (form.match(/\d+/g) || []).every((n) => inSource.includes(Number(n))) ? form : '' });
    if (opts.language !== lang && !foreign && recipe.isRecipe) await translateRest(recipe, src, limit.signal).catch(() => {});
    recipe.problem = [sourceHints(data, recipe, src), foreign ? tr_('source_foreign') : ''].filter(Boolean).join(' ');
    const told = !src.facts.nutrition && nutritionIn(src, servings, recipe.nutrition?.perServing?.kcal);
    if (src.facts.nutrition) recipe.nutrition = siteNutrition(src.facts.nutrition, recipe.nutrition, src, servings); else if (told) recipe.nutrition = siteNutrition(told, recipe.nutrition, src, servings, 'nutri_from_post');
    if (recipe.isRecipe && lacksParts(recipe, data)) recipe.incomplete = true;
    return { recipe, model };
  } finally {
    limit.done();
  }
}

// Rezept aus eingefügtem Text
export async function recipeFromText(text, { timeoutMs = LIMIT_TEXT, signal = null } = {}) {
  return readSourceText(readSource(String(text || '').slice(0, 20000)), { timeoutMs, signal });
}

// Ein Rezept fertigstellen, das ohne KI entstanden ist. source: die Vorlage von damals. Ist sie nicht mehr da, sind die
// gespeicherten Zeilen des Rezepts die Vorlage, so geht nichts verloren.
// Liefert nur, was die KI neu geschrieben hat. Bild, Quelle und Datum behält die App.
export async function finishRecipe(r, source = null) {
  const minutes = (n) => (n ? `PT${n}M` : '');
  let group = '';
  const ingredients = (r.ingredients || []).flatMap((i) => {
    const line = [i.about ? 'ca.' : '', [i.amount, i.amountMax].filter(Boolean).map((n) => String(Math.round(n * 1000) / 1000).replace('.', ',')).join('–'), i.unit, [i.name, i.note].filter(Boolean).join(', ')].filter(Boolean).join(' ');
    const head = i.group && i.group !== group ? [`${i.group}:`] : [];
    group = i.group || '';
    return [...head, line];
  });
  const src = source || pageSource({ recipe: {
    name: r.title, description: r.description, ingredients, yield: r.servings && !r.servingsGuess ? `${r.servings} ${r.pieces ? 'Stück' : 'Portionen'}` : '',
    steps: [...(r.steps || []).map((s) => s.text), ...(r.tips || []).map((x) => `Tipp: ${x}`)], prepTime: minutes(r.prepMinutes), totalTime: minutes(r.totalMinutes),
  } });
  const { recipe, model } = await readSourceText(src, { alone: false });
  if (!recipe.isRecipe) throw new AiError(tr_('ai_empty'));
  const { isRecipe, dishPhoto, ...done } = recipe;
  return { recipe: done, model };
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
  [/(?:^|\.)instagram\.com$/, /^(?:igsh|igshid|ig_\w+|img_index|hl|dmpr|knvt|xmt|rcm|e|g)$/],
  [/(?:^|\.)facebook\.com$/, /^(?:mibextid|rdid|share_url|sfnsn|wtsid|refsrc|extid|ref|_rdr|__\w+)(?:\[\d+\])?$/],
  [/(?:^|\.)tiktok\.com$/, /^(?:_r|_t|is_from_webapp|sender_device|web_id|share_app_id|share_link_id|share_iid|social_share_type|u_code|user_id|sec_user_id|timestamp)$/],
];

// Manche Links führen erst über eine Zwischenseite: google.com/url?q=…, l.facebook.com/l.php?u=…. Ihr Ziel steht in der Adresse
const DETOUR = [[/^(?:www\.)?google\.[a-z.]{2,6}$/, /^\/url$/], [/^lm?\.(?:facebook|instagram)\.com$/, /^\/(?:l\.php)?$/], [/(?:^|\.)youtube\.com$/, /^\/redirect$/]];
const detourTarget = ({ hostname, pathname, searchParams }) => (DETOUR.some(([host, path]) => host.test(hostname) && path.test(pathname)) ? ['q', 'u', 'url'].map((k) => searchParams.get(k)).find((x) => /^https?:\/\//i.test(x || '')) : '') || '';

// Bekannte Tracking- und Teilen-Parameter entfernen. Restliche URL unverändert lassen.
export function cleanRecipeLink(raw) {
  if (typeof raw !== 'string') return raw;
  const amp = raw.match(/^https?:\/\/(?:www\.)?google\.[a-z.]{2,6}\/amp\/s\/([^/?#]+\.[^?#]+)/i);
  if (amp) return `https://${amp[1]}`;
  const hash = raw.indexOf('#');
  const base = hash < 0 ? raw : raw.slice(0, hash);
  const q = base.indexOf('?');
  if (q < 0) return raw;
  let url;
  try { url = new URL(raw); } catch { return raw; }
  if (!/^https?:$/.test(url.protocol)) return raw;
  const target = detourTarget(url);
  if (target) return cleanRecipeLink(target);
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

// Zeilenumbrüche bleiben stehen: Daran erkennt js/quelle.js die einzelnen Zutaten
const tidyLines = (s) => s.replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
// Trennt Link und Begleittext (z. B. beim Teilen aus TikTok „Text + https://vm.tiktok.com/...“)
export function extractLinkInput(raw) {
  const s = String(raw ?? '').trim();
  const m = s.match(/https?:\/\/[^\s<>"']+/i);
  if (!m) return { url: '', extraText: s };
  const rawUrl = m[0];
  const url = rawUrl.replace(/[.,;!?)}\]]+$/, '');
  const extraText = tidyLines(`${s.slice(0, m.index)} ${s.slice(m.index + rawUrl.length)}`);
  return { url: cleanRecipeLink(url), extraText };
}

// „www.chefkoch.de/rezepte/…“ oder „eda.ru/recepty/…“: abgetippt oder ohne https:// kopiert
const BARE_LINK = /(?:^|[\s(])((?:www\.(?:[a-z\d-]+\.)+[a-z]{2,}(?![a-z\d.-])|(?:[a-z\d-]+\.)+(?:de|com|net|org|at|ch|ru|eu|info|tv|be|me|it|fr|es|pl|ua|by|kz|nl|uk|tr)(?=\/[^\s/]))(?:\/[^\s<>"']*)?)/i;
// Was jemand einfügt, ist ein Link, ein Rezept als Text oder beides, egal in welchem Fenster: { link, text }.
// Lauter Links untereinander, etwa aus einer Merkliste: { link, text, links }
// textFirst: Der Text ist das Rezept, sobald er Zutaten nennt. Ein Link darin ist dann nur die Quelle (source)
export function sortInput(raw, { textFirst = false } = {}) {
  const isRecipe = (s) => readSource(s.slice(0, 20000)).lines.filter((l) => l.kind === 'ingr').length > 1;
  const { url, extraText } = extractLinkInput(raw);
  const others = url && !/\p{L}{2}/u.test(String(raw).replace(/https?:\/\/[^\s<>"']+/gi, ' ')) ? String(raw).match(/https?:\/\/[^\s<>"']+/gi).map((x) => extractLinkInput(x).url) : [];
  if (new Set(others).size > 1) return { link: url, text: '', links: [...new Set(others)] };
  if (url) {
    if (!textFirst || !isRecipe(extraText)) return { link: url, text: extraText };
    const links = String(raw).match(/https?:\/\/[^\s<>"']+/gi);
    const source = links.length === 1 && (youTubeId(url) || isTikTokUrl(url) || isInstagramUrl(url) || isFacebookUrl(url)) ? url : recipeLinkIn(String(raw));
    return { link: '', text: String(raw).trim(), ...(source ? { source } : {}) };
  }
  const bare = extraText.match(BARE_LINK)?.[1].replace(/[.,;!?)}\]]+$/, '');
  if (bare) {
    const rest = tidyLines(extraText.replace(bare, ' '));
    if (!isRecipe(rest)) return { link: cleanRecipeLink(`https://${bare}`), text: rest };
  }
  return { link: '', text: textFirst || extraText.length >= 60 || isRecipe(extraText) ? extraText : '' };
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
  const withoutLinks = value => tidyLines(value.replace(/https?:\/\/[^\s<>"']*/gi, match => {
    if (!url) url = valid(match.replace(/[.,;!?)}\]]+$/, ''));
    return ' ';
  }));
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
// { gone: true }, wenn es das Video nicht mehr gibt oder es privat ist.
export async function fetchYouTubeMeta(id, { timeoutMs = 10000 } = {}) {
  if (!id) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${TIKTOK_WORKER}/yt?id=${encodeURIComponent(id)}`, { signal: controller.signal });
    const d = await res.json();
    if (d?.gone) return { gone: true };
    if (!d?.ok) return null;
    return { title: String(d.title || ''), desc: String(d.desc || ''), comment: String(d.comment || ''), lengthSeconds: Number(d.lengthSeconds || 0), authorName: String(d.author || '') };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Instagram: Mit dieser Ansicht betten andere Webseiten einen öffentlichen Beitrag ein. Sie enthält seinen ganzen Text.
const isInstagramUrl = (url) => { try { return /(?:^|\.)instagram\.com$/i.test(new URL(url).hostname); } catch { return false; } };
export function instagramEmbeds(url) {
  const [, kind, id] = (isInstagramUrl(url) && new URL(url).pathname.match(/^(?!\/share\/).*?\/(p|reel|tv)s?\/([\w-]{8,})/)) || [];
  return id ? [kind, kind === 'p' ? 'reel' : 'p'].map((x) => `https://www.instagram.com/${x}/${id}/embed/captioned/`) : []; // Manchmal klappt nur eine der beiden
}
// Darin stehen vor dem Text Name, Zahlen und Knöpfe, dahinter die Kommentare. gone: gelöscht oder privat
export function instagramPost(text) {
  const rows = String(text || '').split('\n').map((x) => x.trim()).filter(Boolean);
  const stats = rows.findIndex((x) => /^\d.* · .*\d.* (?:followers?|подписчик\p{L}*)$/iu.test(x));
  if (stats < 1) return { gone: true };
  const from = rows.indexOf(rows[stats - 1].split(' ')[0], stats) + 1; // „koch.name Verifiziert“, direkt über dem Text steht nur noch der Name
  const end = rows.findIndex((x, i) => i >= from && /^(?:(?:alle|view all|посмотреть все) .*(?:kommentare|comments|комментари)|(?:kommentieren|add a comment|добав\p{L}+ комментарий) ?(?:…|\.\.\.))/iu.test(x));
  return { desc: from ? rows.slice(from, end < 0 ? rows.length : end).join('\n') : '' };
}
async function readInstagram(url, extraText, { onStage, signal }) {
  const app = 'Instagram';
  let meta = null;
  for (const embed of instagramEmbeds(url)) {
    const { page } = await loadPage(embed, { timeoutMs: 8000, signal });
    if (page) meta = instagramPost(page.text);
    if (page) break;
  }
  if (!extraText && !meta?.desc) return { recipe: { isRecipe: false, problem: meta?.gone ? tr_('post_gone', { app }) : tr_('site_blocked', { host: app }) }, model: '' };
  return readPost(meta, extraText, { app, onStage, signal });
}

// Facebook: Ein Video zeigt seinen Text auf der eigenen Seite, Fotos und Beiträge zeigen ihn in der Ansicht zum Einbetten.
// Leer bei Teilen-Links: Wohin sie führen, verrät erst ihr Aufruf. Anmeldeseite und Videofenster nennen die eigentliche Adresse.
const isFacebookUrl = (url) => { try { return /(?:^|\.)(?:facebook\.com|fb\.com|fb\.watch)$/i.test(new URL(url).hostname); } catch { return false; } };
const FACEBOOK_EMBED = 'https://www.facebook.com/plugins/post.php?show_text=true&href=';
export function facebookView(url) {
  if (!isFacebookUrl(url)) return '';
  const { pathname, searchParams: param } = new URL(url);
  const inner = param.get('next') || (pathname === '/plugins/video.php' && param.get('href'));
  if (inner) return facebookView(inner);
  const video = pathname.match(/\/(?:videos|reels?)\/(?:.*\/)?(\d{6,})/)?.[1] || (/^\/watch\b/.test(pathname) && param.get('v'));
  if (video) return `https://www.facebook.com/reel/${video}/`;
  const post = pathname.match(/^(.*\/(?:posts|photos|permalink))\/(?:.*\/)?(\w{6,})\/?$/); // ohne die Wörter dazwischen, mit ihnen findet Facebook den Beitrag nicht
  if (post) return FACEBOOK_EMBED + encodeURIComponent(`https://www.facebook.com${post[1]}/${post[2]}`);
  return /^\/(?:photo|permalink|story)\b/.test(pathname) ? FACEBOOK_EMBED + encodeURIComponent(url) : '';
}
// Der Text eines Beitrags aus einer dieser Ansichten. Leer, wenn Facebook ihn nicht oder nur gekürzt zeigt
export function facebookPost({ url, text, summary }) {
  const rows = String(text || '').split('\n').map((x) => x.trim()).filter(Boolean);
  const isCount = (x) => /^\+?\d[\d.,]*(?: (?:Tsd|Mio)\.)?$/.test(x);
  if (url.includes('/plugins/')) { // Name, „vor 3 Tagen“, der Text, darunter Zahlen. „...“ steht dort, wo Facebook einen langen Text einklappt
    const end = rows.findIndex((x) => /^(?:mehr ansehen|see more|kommentieren|comment)$/i.test(x));
    const body = rows.slice(2, end < 0 ? rows.length : end);
    while (body.length && isCount(body[body.length - 1])) body.pop();
    return body.join('\n').replace(end < 0 ? '' : / ?\.\.\.$/m, '').replace(/https?:\/\/\S*…\S*/g, '').trim();
  }
  // Der Text eines Videos steht in einer einzigen Zeile unter „Folgen“, sein Anfang aber noch einmal mit allen Umbrüchen
  const [, line = ''] = rows.slice(rows.findIndex((x) => /^(?:folgen|follow|подписаться)$/i.test(x)));
  const all = String(summary || '').trim();
  const start = all.replace(/\s*(?:…|\.{3})$/, '');
  if (!line || isCount(line) || /^(?:tippen, um|tap to) /i.test(line)) return start === all ? all : '';
  const same = line.match(new RegExp(start.split(/\s+/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*')));
  return same ? `${line.slice(0, same.index)}${start}${line.slice(same.index + same[0].length)}` : line;
}
async function readFacebook(url, extraText, { onStage, signal }) {
  const app = 'Facebook';
  let view = facebookView(url) || url;
  let post = null;
  let desc = '';
  for (let i = 0; view && i < 4 && !desc; i += 1) {
    const { page } = await loadPage(view, { timeoutMs: 8000, signal });
    if (!page) break;
    post = page;
    const next = facebookView(page.url); // bei Teilen-Links erst jetzt bekannt
    if (page.url.includes('/plugins/post.php') || (next === view && !page.url.includes('/login'))) desc = facebookPost(page);
    const again = next === view && /browser/i.test(page.text) && page.text.length < 200; // „Dieser Browser wird nicht unterstützt“: beim zweiten Mal klappt es
    view = again || next !== view ? next : '';
  }
  if (!extraText && !desc) return { recipe: { isRecipe: false, problem: tr_(post ? 'post_hidden' : 'site_blocked', { app, host: app }) }, model: '' };
  return { pageImages: pageImages(post), ...(await readPost({ desc }, extraText, { app, onStage, signal })) };
}

// Rezept-Webseite über den eigenen Worker lesen (schnell, ohne KI): der Rezept-Block der Seite (schema.org) und ihr Text.
// Liefert { page } oder { status }: die Antwort der Seite (404, 403 …), 0, wenn schon der Abruf nicht klappte.
async function loadPage(url, { timeoutMs = 15000, signal = null } = {}) {
  const limit = timeLimit(timeoutMs, signal);
  try {
    for (let i = 0; ; i += 1) {
      let status = 0;
      try {
        const res = await fetch(`${TIKTOK_WORKER}/page?url=${encodeURIComponent(cleanRecipeLink(url))}`, { signal: limit.signal });
        const d = await res.json().catch(() => null);
        if (d?.ok) return { page: d };
        status = Number(d?.status) || 0;
      } catch { /* keine Verbindung: gleich noch einmal */ }
      if (status || i || limit.signal.aborted) return { status };
      await sleep(900, limit.signal).catch(() => {});
    }
  } finally {
    limit.done();
  }
}
export const fetchRecipePage = async (url, options) => (await loadPage(url, options)).page || null;
// Fotos einer gelesenen Seite: die des Rezepts, danach ihr Vorschaubild
export const pageImages = (page) => [...new Set([...(page?.recipe?.images || []), ...(page?.images || [])])];

// Viele Koch-Videos schreiben das Rezept nicht in die Beschreibung, sondern verlinken es
// („Recipe in the link below: https://…“). Liefert den ersten Link auf eine Rezept-Webseite.
const SOCIAL_HOST = /(?:^|\.)(?:tiktok\.com|youtube\.com|youtu\.be|instagram\.com|facebook\.com|fb\.watch|x\.com|twitter\.com|threads\.net|pinterest\.[a-z.]+|pin\.it|snapchat\.com|amazon\.[a-z.]+|amzn\.to|ltk\.app|liketk\.it|shopmy\.us|spotify\.com|apple\.com|patreon\.com|discord\.gg|t\.me|wa\.me)$/i;
export function recipeSiteLink(text) {
  for (const m of String(text || '').replace(/\\u0026/g, '&').matchAll(/https?:\/\/[^\s<>"'）)\]]+/gi)) {
    const raw = m[0].replace(/[.,;:!?)}\]]+$/, '');
    let u;
    try { u = new URL(raw); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || SOCIAL_HOST.test(u.hostname)) continue;
    return cleanRecipeLink(u.toString());
  }
  return '';
}

// Unter einem Video stehen oft viele Links: Musik, Lizenz, Shop, Kochbuch, Gruppe, Küchengeräte, andere Rezepte. Welcher führt zu
// diesem Rezept? Das zeigen die Worte davor („Das ganze Rezept zum Nachlesen:“), die Adresse und der Titel. '' = keiner davon
const NOT_A_PAGE = /(?:^|\.)(?:creativecommons\.org|incompetech\.com|freepd\.com|epidemicsound\.com|artlist\.io|bensound\.com|soundcloud\.com|ncs\.io|audiojungle\.net|musicbed\.com|soundstripe\.com|uppbeat\.io|pixabay\.com|buymeacoffee\.com|ko-fi\.com|paypal\.(?:com|me)|steadyhq\.com|gofundme\.com|typeform\.com|linktr\.ee|beacons\.ai|linkin\.bio|whatsapp\.com|geni\.us|tidd\.ly|awin1\.com|ebay\.[a-z.]+|etsy\.com|thalia\.(?:de|at)|hugendubel\.\w+|weltbild\.\w+|buchhaus\.ch|podigee\.io|google\.[a-z.]+|gmail\.com|donationalerts\.com|boosty\.to|air\.io|pinter\w*\.com)$/i;
const RU_PAGES = /(?:^|\.)(?:vk\.com|vk\.ru|ok\.ru|dzen\.ru|zen\.yandex\.[a-z]+|rutube\.ru|livejournal\.com)$/i;
const SHORT_LINK = /^(?:bit\.ly|goo\.gl|tinyurl\.com|cutt\.ly|clck\.ru|t1p\.de|ow\.ly|is\.gd|rebrand\.ly|vk\.cc|link\.\w+|lnk\.\w+)$/i;
const THE_RECIPE = /rezept(?!e|ideen)|recipe(?!s)|рецепт(?!ы|ов|ами)|nachlesen|(?:aus)?drucken|ausdruck|printable|print(?:\s|:|$)|anleitung|zubereitung|instructions|schriftlich|written|(?:ganze[nr]?|full) (?:artikel|beitrag|article)|blog(?:artikel|beitrag|post)|распечатать|пошагов/iu;
const MORE_RECIPES = /(?:^|[^\p{L}])(?:mehr|weitere|andere|alle|neue|noch|unsere|meine|more|other|all|new|my|our|другие|ещ[её]|все|больше|новые)(?!\p{L})[^:]{0,40}(?:rezepte|rezeptideen|recipes|рецепты|рецептов)/iu;
const FOR_SALE = /(?:^|[^\p{L}])(?:musi[ck]|songs?|sound|tracks?|lizenz|licen[cs]e\p{L}*|quelle|künstler|interpret|artist|stream|download|\p{L}*shop|store|bestell\p{L}*|\p{L}*kauf\p{L}*|buy|order|rabatt\p{L}*|codes?|gutschein\p{L}*|coupon|discount|werbung|anzeige|affiliate|sponsor\p{L}*|\p{L}*buch|\p{L}*bücher|\p{L}*books?|abonn\p{L}*|abo|subscribe|follow|folg\p{L}*|kanal|channel|gruppe|group|podcast|newsletter|app|ios|android|kamera|camera|equipment|donat\p{L}*|spende\p{L}*|\p{L}*heft|\p{L}*kurse?|support|unterstütz\p{L}*|zubehör|музыка|лицензия|исполнитель|канал|группа|подпи\p{L}*|магазин|курс\p{L}*|книг\p{L}*|купить|заказать|зарабатыва\p{L}*|донат\p{L}*|поддерж\p{L}*)(?!\p{L})/iu;
export function recipeLinkIn(text, title = '') {
  const all = String(text || '').replace(/\\u0026/g, '&');
  const plainWords = (s) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').match(/[a-z]{4,}/g) || [];
  const about = new Set(plainWords(title).filter((w) => !/^(?:rezept|recipe|einfach|easy|with|from|ohne|oder)/.test(w)));
  let best = null;
  for (const m of all.matchAll(/https?:\/\/[^\s<>"'）)\]]+/gi)) {
    const link = recipeSiteLink(m[0]);
    if (!link) continue;
    const url = new URL(link);
    const start = all.lastIndexOf('\n', m.index - 1) + 1;
    const above = all.slice(0, start).split('\n').filter((l) => l.trim()).pop() || '';
    const own = all.slice(start, m.index).replace(/https?:\/\/\S+/g, '').trim();
    const said = /\p{L}/u.test(own) ? own.slice(-140) : /https?:\/\//.test(above) ? '' : above.slice(-140);
    const parts = decodeURIComponent(url.pathname.replace(/%(?![\da-f]{2})/gi, '')).split('/').filter((x) => x && !/^(?:de|en|ru|at|ch|index\.\w+)$/i.test(x));
    const slug = parts[parts.length - 1] || '';
    const hint = THE_RECIPE.test(said) && !MORE_RECIPES.test(said);
    if (NOT_A_PAGE.test(url.hostname) || (RU_PAGES.test(url.hostname) && !/^\/(?:a|b|suite|video)\/|\/topic\/|^\/@[\w.]+-|^\/wall/i.test(url.pathname))) continue;
    let points = 0;
    if (hint) points += 4;
    if (/rezept|recipe|recept|retsept|рецепт/i.test(parts.join('/')) && parts.length > 1) points += 2;
    if (plainWords(slug).some((w) => about.has(w) || [...about].some((x) => x.length > 5 && (x.includes(w) || w.includes(x))))) points += 2;
    if (/\p{L}{2,}[-_]\p{L}{2,}|\.html?$/iu.test(slug)) points += 1;
    if (!parts.length) points -= 4;
    if (SHORT_LINK.test(url.hostname) && !hint) points -= 6;
    if (!hint && FOR_SALE.test(said)) points -= 4;
    if (MORE_RECIPES.test(said)) points -= 4;
    if (/(?:^|\/)(?:p|products?|produkte?|produktkategorie|shop|store|cart|collections?|cookbooks?|buch|kochbuch|book|ratgeber)(?:\/|$)|probeheft|kochkurs|newsletter/i.test(url.pathname) || /[?&](?:sca_)?ref=\w+|[?&](?:aff|tag|coupon)=/i.test(m[0])) points -= hint ? 2 : 6;
    if (points > 0 && (!best || points > best.points)) best = { link, points };
  }
  return best?.link || '';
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

// TikTok-Beitragsdaten (Foto & Video) über den eigenen kostenlosen Cloudflare Worker auslesen.
// { gone: true }, wenn der Beitrag gelöscht oder privat ist. null, wenn TikTok gerade nicht antwortet.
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
    const d = await res.json();
    if (d?.gone) return { gone: true };
    if (!res.ok || !d?.ok) return null;
    const web = (list) => (Array.isArray(list) ? list.filter((x) => typeof x === 'string' && /^https:\/\//i.test(x)) : []);
    const images = web(d.images);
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
      covers: web(d.covers),
      // Verschiedene Bilder des Videos, je Bild die Adressen von groß nach klein
      frames: (Array.isArray(d.frames) ? d.frames : []).map(web).filter((x) => x.length),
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
  // slice: Safari auf iOS 26 verschickt Dateien aus der Mediathek in einem Blob sonst manchmal leer (WebKit-Fehler 319985)
  const body = new Blob([pre, file.slice(0, file.size, file.type), post], { type: `multipart/related; boundary=${boundary}` });
  let res;
  try {
    res = await fetch(UPLOAD_URL, {
      method: 'POST',
      headers: { 'x-goog-api-key': key, 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
      signal,
    });
  } catch (ex) {
    throw new AiError(tr_(ex.name === 'AbortError' ? 'video_slow' : 'video_offline'));
  }
  let data = null;
  try { data = await res.json(); } catch { /* leer */ }
  if (!res.ok) throw new AiError(explainError(res.status, data?.error?.message || '', 'Video-Upload'));
  const f = data?.file || data;
  if (!f?.uri || !f?.name) throw new AiError(tr_('video_failed'));
  return f;
}

async function waitFileActive(name, signal, key = getKey()) {
  const path = String(name).startsWith('files/') ? name : `files/${name}`;
  for (let i = 0; i < 45; i += 1) {
    const res = await fetch(`${FILES_BASE}${path}`, { headers: { 'x-goog-api-key': key }, signal });
    if (!res.ok) throw new AiError(tr_('video_failed'));
    const d = await res.json();
    const state = d?.state || d?.file?.state;
    if (state === 'ACTIVE') return d?.file || d;
    if (state === 'FAILED') throw new AiError(tr_('video_failed'));
    await sleep(1000, signal);
  }
  throw new AiError(tr_('video_slow'));
}

async function deleteUploadedFile(name, key = getKey()) {
  if (!name) return;
  const path = String(name).startsWith('files/') ? name : `files/${name}`;
  try { await fetch(`${FILES_BASE}${path}`, { method: 'DELETE', headers: { 'x-goog-api-key': key } }); } catch { /* egal */ }
}

// Hochgeladenes Koch-Video (z. B. gespeichertes TikTok / Reel): Bild + Sprache + eingeblendeter Text
export async function recipeFromVideo(file, { onStage = null, timeoutMs = 240000 } = {}) {
  // timeoutMs gilt für das Hochladen; für die KI selbst gilt LIMIT_VIDEO
  if (!getKey()) throw new AiError(tr_('ai_no_key'));
  if (!file) throw new AiError(tr_('video_none'));
  if (file.size > MAX_VIDEO_BYTES) throw new AiError(tr_('video_big'));
  const mime = videoMime(file);
  const prompt = [
    'Das ist ein Koch-Video (z. B. TikTok oder Reel). Schau dir das gesamte Video aufmerksam an und hör zu.',
    'Lies alle eingeblendeten Texte/Untertitel, erfasste Zutaten im Bild und gesprochene Anweisungen aus, und mach daraus ein vollständiges Rezept zum Nachkochen.',
    ...VIDEO_RULES,
    ...rulesForLang(),
    'Nennt das Video keine Menge, schätze sie passend zum Gezeigten und setz about auf true. dishPhoto: page -1.',
  ].join('\n');

  if (file.size <= MAX_INLINE_VIDEO_BYTES) {
    onStage?.(tr_('video_watch'));
    const data = await blobToBase64(file);
    return structured(
      [{ inline_data: { mime_type: mime, data }, videoMetadata: { fps: 0.5 } }, { text: prompt }],
      { timeoutMs: LIMIT_VIDEO, hedgeMs: HEDGE_VIDEO_MS, thinking: 'LOW', mediaResolution: 'MEDIA_RESOLUTION_LOW' },
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let uploadedName = '';
  try {
    onStage?.(tr_('video_upload'));
    const uploaded = await uploadVideoFile(file, mime, controller.signal);
    uploadedName = uploaded.name;
    if (uploaded.state !== 'ACTIVE') {
      onStage?.(tr_('video_prepare'));
      await waitFileActive(uploaded.name, controller.signal);
    }
    onStage?.(tr_('video_watch'));
    return await structured([
      { file_data: { mime_type: uploaded.mimeType || mime, file_uri: uploaded.uri }, videoMetadata: { fps: 0.5 } },
      { text: prompt },
    ], { timeoutMs: LIMIT_VIDEO, hedgeMs: HEDGE_VIDEO_MS, thinking: 'LOW', mediaResolution: 'MEDIA_RESOLUTION_LOW' });
  } finally {
    clearTimeout(timer);
    deleteUploadedFile(uploadedName);
  }
}

// Video- oder Webseiten-Link. Alle Wege zusammen haben eine feste Obergrenze.
// loadSlides: lädt die Bilder eines Foto-Beitrags, falls das Rezept nicht im Text steht.
export async function recipeFromLink(url, { meta = null, extraText = '', loadSlides = null, onStage = null, timeoutMs = 0, signal = null } = {}) {
  const limit = timeLimit(timeoutMs || (youTubeId(url) ? LIMIT_VIDEO : LIMIT_TEXT), signal);
  try {
    return await readLink(cleanRecipeLink(url), { meta, extraText, loadSlides, onStage, signal: limit.signal });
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

// Rezeptseite lesen: { recipe, model, pageImages } oder { status }, wenn die Seite sich nicht abrufen lässt.
// Merkzettel (Pinterest) verlinken das Rezept nur und nennen höchstens die Zutaten, oft ohne Einheiten: dann die eigentliche
// Seite lesen. Geht das nicht, kommt der Merkzettel als pin mit.
async function readPage(url, { signal, timeoutMs = 12000 }) {
  let { page, status } = await loadPage(url, { timeoutMs, signal });
  const link = page?.link && !(page.recipe?.ingredients?.length && page.recipe.steps?.length) ? recipeSiteLink(page.link) : '';
  let pin = null;
  if (link) {
    const target = await loadPage(link, { timeoutMs, signal });
    if (page.recipe?.ingredients?.length) pin = page;
    if (target.page) ({ page, status } = target); else if (pin) return { status: target.status, pin, viaLink: link, pageImages: pageImages(pin) };
  }
  if (!page) return { status };
  const src = pageSource(page);
  const pictures = pageImages(page);
  if (numberedText(src).length < 300 && !src.lines.some((l) => l.kind === 'ingr')) return { pin, pageImages: pictures, ...(pin ? { viaLink: link } : {}) };
  return { ...(await readSourceText(src, { signal })), pin, pageImages: pictures, ...(link ? { viaLink: link } : {}) };
}

// Wer einen Beitrag teilt, schickt seine Beschreibung oft noch einmal mit: nichts doppelt lesen, der längere Text gewinnt
const plain = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const joinTexts = (list) => list.filter(Boolean).reduce((out, x) => {
  const a = plain(x);
  const at = out.findIndex((y) => plain(y).includes(a.slice(0, 200)) || a.includes(plain(y).slice(0, 200)));
  if (at < 0) return [...out, x];
  if (plain(out[at]).length < a.length * 0.9) out[at] = x;
  return out;
}, []).join('\n\n');

const RECIPE_WORD = /zutaten|zubereitung|ingredients|instructions|directions|ингредиенты|приготовление/i;
// Name für einen gemerkten Link: aus dem Titel des Videos oder der Beschreibung, leer, wenn beides nichts hergibt
export function nameOfPost(meta) {
  const src = readSource(joinTexts([meta?.desc || meta?.title]));
  if (meta?.desc && meta.title) src.facts.title = meta.title;
  return meta?.desc || meta?.title ? titleIn(src) : '';
}
// „TikTok“, „YouTube“ oder die Adresse der Seite. Leer, wenn das kein Link ist, den die App lesen kann
export function recipeLinkHost(link) {
  if (isTikTokUrl(link)) return 'TikTok';
  if (youTubeId(link)) return 'YouTube';
  if (isInstagramUrl(link)) return 'Instagram';
  if (isFacebookUrl(link)) return 'Facebook';
  try { const u = new URL(link); return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, '') : ''; } catch { return ''; }
}
// Beitrag bei TikTok, Instagram oder Facebook: Text, vielleicht Fotos (loadSlides) und ein Link zum Rezept, in dieser Reihenfolge
async function readPost(meta, extraText, { app, loadSlides, onStage, signal }) {
  const text = joinTexts([meta?.desc || meta?.title, extraText]);
  const link = tikTokRecipeLink(text);
  const caption = text.replace(/https?:\/\/\S+/gi, '').trim();
  const src = readSource(caption);
  const photo = !!(meta?.isPhoto && loadSlides);
  const more = (a, b) => (b?.recipe?.isRecipe && (!a || !b.recipe.incomplete || b.recipe.ingredients.length > a.recipe.ingredients.length) ? b : a);
  let best = null;
  let failed = null;
  const attempt = async (run) => {
    if (best && !best.recipe.incomplete) return;
    try { best = more(best, await run()); } catch (ex) { if (signal?.aborted && !best) throw ex; failed = ex; }
  };
  const fromText = () => readSourceText(src, { signal });
  const textFirst = isWhole(src) || (!photo && (hasAmounts(caption) || RECIPE_WORD.test(caption) || caption.length >= 120));
  if (textFirst) await attempt(fromText);
  if (photo) {
    await attempt(async () => {
      onStage?.('slides');
      const pages = await loadSlides();
      return pages.length ? { ...(await recipeFromPhotos(pages, { slides: true, context: caption, signal, timeoutMs: LIMIT_TEXT })), pages } : null;
    });
    if (!textFirst && hasAmounts(caption)) await attempt(fromText);
  }
  let status;
  if (link) {
    await attempt(async () => {
      onStage?.('recipe-site');
      const page = await readPage(link, { signal });
      ({ status } = page);
      return { viaLink: link, ...page };
    });
  }
  if (best) return best;
  if (failed) throw failed;
  return { recipe: { isRecipe: false, problem: link && status !== undefined ? tr_('post_site_failed', { app, host: new URL(link).hostname }) : tr_('post_no_recipe', { app }) }, model: '' };
}

const VIDEO_TASK = [
  'Das ist ein Koch-Video, darunter steht seine Beschreibung in nummerierten Zeilen. Mach daraus ein Rezept zum Nachkochen mit allen Zutaten und allen Schritten.',
  'Mengen: Stehen sie in der Beschreibung, übernimm genau diese, auch wenn im Video etwas anderes gesagt wird. Sonst nimm die gesprochenen oder eingeblendeten Mengen. Gibt es keine, schätze sie nach dem Gezeigten und setz about auf true.',
  'Schritte: Nimm sie aus dem Video (Bild, Ton, eingeblendeter Text). Temperaturen und Zeiten aus der Beschreibung gehören dazu.',
  'line und lines: Nummer der Zeile in der Beschreibung. Stammt etwas nur aus dem Video, ist line 0 und lines leer.',
  'Zeigt das Video mehrere Gerichte, nimm nur das erste und nenne in recipes, wie viele es sind.',
];
// Erst die Beschreibung (und der Kommentar des Kanals), dann die verlinkte Rezeptseite, zuletzt das Video selbst
async function readYouTube(id, meta, extraText, { onStage, signal }) {
  const text = joinTexts([meta?.desc, meta?.comment, extraText]);
  const src = readSource(text);
  src.facts.title = meta?.title || '';
  const amounts = src.lines.filter((l) => l.kind === 'ingr' && l.item?.amount).length;
  const whole = (x) => x?.recipe?.isRecipe && !x.recipe.incomplete && x.recipe.ingredients.length >= 2 && x.recipe.steps.length >= 2;
  let partial = null;
  const attempt = async (stage, run) => {
    onStage?.(stage);
    try {
      const res = await run();
      if (res?.recipe?.isRecipe && (!partial || res.recipe.ingredients.length > partial.recipe.ingredients.length)) partial = res;
      return whole(res) ? res : null;
    } catch (ex) {
      if (signal.aborted || ex.badKey) throw ex; // Zeit um oder Schlüssel ungültig
      return null;
    }
  };
  const site = recipeLinkIn(text, meta?.title);
  const fromSite = () => (site ? attempt('recipe-site', async () => ({ viaLink: site, ...(await readPage(site, { signal })) })) : null);
  const early = amounts >= 2 || isWhole(src);
  const found = (!early && await fromSite()) || (early && await attempt('fast-text', () => readSourceText(src, { timeoutMs: 25000, signal }))) || (early && await fromSite());
  if (found) return found;

  onStage?.('yt-video');
  const seconds = meta?.lengthSeconds || 0;
  const short = seconds > 0 && seconds <= 120; // Shorts zeigen Mengen oft nur kurz als Schrift: genauer hinsehen
  const fps = short ? 1 : seconds > 900 ? 0.2 : seconds > 300 ? 0.33 : 0.5;
  try {
    const res = await readSourceText(src, {
      media: { file_data: { file_uri: `https://www.youtube.com/watch?v=${id}` }, videoMetadata: { fps } },
      rules: [...VIDEO_TASK, ...VIDEO_RULES], timeoutMs: LIMIT_VIDEO, hedgeMs: HEDGE_VIDEO_MS, signal, thinking: 'LOW', mediaResolution: short ? 'MEDIA_RESOLUTION_HIGH' : 'MEDIA_RESOLUTION_LOW',
    });
    if (!meta && !extraText && res.recipe.isRecipe) res.recipe.problem = [res.recipe.problem, tr_('yt_no_desc')].filter(Boolean).join(' ');
    return res.recipe.isRecipe || !partial ? res : partial;
  } catch (ex) {
    if (partial) return partial; // Das Video ging nicht: lieber das Teilrezept aus der Beschreibung
    // Private, gesperrte und gelöschte Videos lehnt Google genauso ab wie einen Schlüssel ohne Rechte
    if ([400, 403].includes(ex.status) && !/api.?key|location/i.test(ex.raw)) throw new AiError(tr_('yt_blocked'));
    throw ex;
  }
}

async function readLink(url, { meta, extraText, loadSlides, onStage, signal }) {
  if (isTikTokUrl(url)) return readPost(meta, extraText, { app: 'TikTok', loadSlides, onStage, signal });
  if (isInstagramUrl(url)) return readInstagram(url, extraText, { onStage, signal });
  if (isFacebookUrl(url)) return readFacebook(url, extraText, { onStage, signal });
  const yt = youTubeId(url);
  if (yt) return readYouTube(yt, meta, extraText, { onStage, signal });

  // Webseiten zuerst selbst lesen, dann den mitgeteilten Text, erst danach Geminis Seitenleser
  const { pin, ...page } = await readPage(url, { signal });
  if (page.recipe?.isRecipe) return page;
  if (looksLikeRecipeText(extraText)) {
    const shared = await readSourceText(readSource(extraText), { signal });
    if (shared.recipe.isRecipe) return { ...shared, pageImages: page.pageImages };
  }
  const target = pin ? page.viaLink : url;
  const host = new URL(target).hostname.replace(/^www\./, '');
  const gone = page.status === 404 || page.status === 410;
  // Lieber die Zutaten vom Merkzettel als gar kein Rezept
  const fromPin = async () => { const own = pin && await readSourceText(pageSource(pin), { signal }).catch(() => null); return own?.recipe.isRecipe ? { ...own, pageImages: page.pageImages, viaLink: page.viaLink } : null; };
  if (gone) return (await fromPin()) || { recipe: { isRecipe: false, problem: tr_('site_gone', { host }) }, model: '' };
  const prompt = [
    `Öffne diesen Link: ${target}`,
    extraText ? `Mitgesendeter Text: ${extraText}` : '',
    'Es ist ein Koch-Video oder eine Rezeptseite (z. B. Pinterest, Blog). Lies Beschreibung, Untertitel und Seiteninhalt aus.',
    'Steht auf einer Rezeptseite ein Rezept-Block (Zutatenliste mit Mengen und Zubereitungsschritte, oft unten auf der Seite), übernimm genau dieses Rezept vollständig.',
    'Wichtig: Erfinde KEIN Rezept. Kannst du die Seite nicht öffnen oder steht dort kein Rezept, setze isRecipe auf false und erkläre kurz in problem, was auf der Seite steht.',
    ...rulesForLang(),
    COMPACT,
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
  let answer;
  try {
    answer = await withFallback(run, signal);
  } catch (ex) {
    const own = ex.badKey || signal?.aborted ? null : await fromPin();
    if (!own) throw ex;
    return own;
  }
  const { data, model } = answer;
  const recipe = withoutText(data);
  if (!recipe.isRecipe && pin) { const own = await fromPin(); if (own) return own; }
  // Die Seite ließ sich nicht abrufen: sagen, was stattdessen hilft
  if (!recipe.isRecipe && page.status !== undefined) recipe.problem = tr_('site_blocked', { host });
  return { recipe, model, pageImages: page.pageImages, ...(pin ? { viaLink: page.viaLink } : {}) };
}

// ---------- Titelbild: Bilder ansehen und fertige Bilder prüfen (Ablauf in js/titelbild.js)
// Eigene Modelle: Die beiden Flash-Lite sehen hier genauso gut, sind schneller und haben das größte kostenlose
// Kontingent (je 500 am Tag). So bleiben die wenigen Anfragen der großen Modelle für die Rezepte übrig.
const EYE_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.5-flash'];
const HEDGE_EYE_MS = 7000;
const BOX = { type: 'array', items: { type: 'integer' }, minItems: 4, maxItems: 4 };
const clampBox = (b) => {
  if (!Array.isArray(b) || b.length !== 4 || !b.every((v) => Number.isFinite(Number(v)))) return null;
  const [y0, x0, y1, x1] = b.map((v) => Math.min(1000, Math.max(0, Number(v))));
  return y1 - y0 > 2 && x1 - x0 > 2 ? [y0, x0, y1, x1] : null;
};
const num10 = (v) => Math.min(10, Math.max(0, Number(v) || 0));
const mainIngredients = (recipe, n) => (recipe?.ingredients || []).map((i) => i.name).filter(Boolean).slice(0, n).join(', ');
const stepsOf = (recipe) => (recipe?.steps || []).map((s) => s?.text).filter(Boolean).join(' ').slice(0, 700);

// fields: was die KI zu jedem Bild sagen soll, more: was einmal für alle. like: Vergleichsbild, zu dem nichts gefragt ist
async function askAboutImages(blobs, prompt, fields, { timeoutMs, more = {}, like = null }) {
  const parts = [];
  const add = async (label, blob) => { parts.push({ text: label }, { inline_data: { mime_type: blob.type || 'image/jpeg', data: await blobToBase64(blob) } }); };
  for (let i = 0; i < blobs.length; i += 1) await add(`Bild ${i}:`, blobs[i]);
  if (like) await add('Vergleichsbild:', like);
  parts.push({ text: prompt });
  const schema = { type: 'object', properties: { images: { type: 'array', items: { type: 'object', properties: { index: { type: 'integer' }, ...fields }, required: ['index', ...Object.keys(fields)] } }, ...more }, required: ['images', ...Object.keys(more)] };
  const limit = timeLimit(timeoutMs);
  const run = async (model, sig) => {
    const generationConfig = { responseMimeType: 'application/json', responseJsonSchema: schema, temperature: 0 };
    const tc = thinkingConfigFor(model, 'MINIMAL');
    if (tc) generationConfig.thinkingConfig = tc;
    const data = parseJson(textOf(await call({ contents: [{ role: 'user', parts }], generationConfig }, sig, model)));
    if (!Array.isArray(data?.images)) throw new AiError(tr_('ai_cut'));
    return data;
  };
  try {
    const { data } = await withFallback(run, limit.signal, { only: EYE_MODELS, hedgeMs: HEDGE_EYE_MS });
    return { ...data, images: blobs.map((_, i) => data.images.find((x) => x?.index === i) || null) };
  } finally {
    limit.done();
  }
}

// Was für ein Gericht es ist (dishName) und wie es fertig aussieht (looks), auf Englisch für die Bild-KI. Der Name des
// Rezepts genügt ihr nicht: Er ist manchmal nur ein Satzrest, oder sie kennt das Gericht nicht.
const LOOKS = 'dishName: auf Englisch in 2 bis 5 Wörtern, was für ein Gericht es ist, z. B. „blueberry pancakes“. looks: auf Englisch in 8 bis 14 Wörtern (höchstens 100 Zeichen), wie das Gericht aussieht, wenn es fertig zubereitet serviert wird, als Auftrag für einen Food-Fotografen: Art des Gerichts, Form, Garzustand (nie roh, außer man isst es so), sichtbare Hauptzutaten, Soße und Belag, z. B. „tall stack of thick fluffy pancakes, topped with blueberries and maple syrup“.';
const LOOKS_NOT = 'Nur das Essen, kein Besteck, keine Personen, keine Schrift, keine Markennamen.';
const aboutDish = (recipe) => {
  const [zutaten, schritte] = [mainIngredients(recipe, 14), stepsOf(recipe)];
  return `Rezept „${recipe.title}“${zutaten ? `, Zutaten: ${zutaten}` : ''}${schritte ? `. Zubereitung: ${schritte}` : ''}`;
};
const LOOKS_FIELDS = { dishName: { type: 'string' }, looks: { type: 'string' } };
const plainWords = (s) => String(s || '').replace(/[^\p{L}\p{N}\s,'&()-]/gu, ' ').replace(/\s+/g, ' ').trim();
const looksIn = (data) => ({ dishName: plainWords(data?.dishName), looks: plainWords(data?.looks) });
// Ohne Bild vom fertigen Gericht: aus Zutaten und Schritten. Bilder von rohen Zutaten führten hier in die Irre
export async function dishLooks(recipe, { timeoutMs = 30000 } = {}) {
  const prompt = [`${aboutDish(recipe)}.`, 'Der Name kann unpassend sein, dann zählen Zutaten und Zubereitung.', `${LOOKS} ${LOOKS_NOT}`, 'images: leere Liste.'].join('\n');
  return looksIn(await askAboutImages([], prompt, {}, { timeoutMs, more: LOOKS_FIELDS }));
}

// Was ist auf den Bildern zu sehen: das Gericht, wie weit es ist, und alles, was stört (je mit Box).
// web: Fotos aus dem Internet, bei denen es darauf ankommt, ob sie wie das Rezept aussehen.
export async function viewPhotos(blobs, recipe, { web = false, timeoutMs = 45000 } = {}) {
  if (!blobs.length) return [];
  const n = blobs.length;
  const zutaten = mainIngredients(recipe, 10);
  const answer = await askAboutImages(blobs, [
    `${n} Bild(er) ${web ? `aus dem Internet zum Rezept „${recipe.title}“${zutaten ? ` (Zutaten: ${zutaten})` : ''}` : `aus einem Kochvideo. ${aboutDish(recipe)}`}. Beschreibe JEDES Bild (index 0 bis ${n - 1}) für einen Bildbearbeiter, der daraus das Titelbild eines Kochbuchs macht. Alle Boxen: [ymin, xmin, ymax, xmax], 0–1000, eng anliegend, auf das ganze Bild bezogen.`,
    'seen: in höchstens 15 Wörtern, was zu sehen ist.',
    'stage: finished = das fertige Gericht (angerichtet, fertig gebacken oder fertig gekocht), auch wenn gerade jemand garniert, schneidet oder hineingreift; cooking = Zubereitung, noch nicht fertig; raw = rohe Zutaten; none = kein Essen zu sehen.',
    web
      ? 'sameDish: true nur, wenn es ein echtes Foto von genau dieser Art Gericht ist: gleiche Form, gleiche Hauptzutaten. Sonst false, auch bei Zeichnung, Verpackung oder Speisekarte.'
      : 'sameDish: true, wenn es das Gericht des Rezepts sein kann. Der Name des Rezepts kann unpassend sein, dann zählen Zutaten und Zubereitung. false nur, wenn klar ein anderes Gericht zu sehen ist.',
    'rests: true, wenn das Essen auf Teller, Brett, Blech, in Schüssel, Form oder Pfanne liegt, auch wenn jemand das Geschirr hält oder ein Stück davon hochhebt. false, wenn das gezeigte Essen selbst in der Luft gehalten, auseinandergebrochen oder gegessen wird und unter ihm kein Geschirr mit dem Gericht zu sehen ist.',
    'dish: das Essen samt Teller, Schüssel, Form, Pfanne oder Brett, auf dem es liegt. food: nur das Essen selbst. Liegen mehrere Stücke zusammen, eine Box um alle.',
    'things: jedes störende Teil mit eigener Box. text = nachträglich eingeblendete Schrift, Untertitel, Zahlen (je Block eine Box, mit Hintergrundkasten, falls einer da ist); logo = Wasserzeichen, Kanalname, TikTok-Zeichen; sticker = Emoji, Pfeil, Schildchen; app = Knöpfe, Zahlen und Leisten einer App; skin = sichtbare Haut: Finger, Hand, Arm; clothes = Kleidung an einem Menschen; face = Gesicht, Haare, Kopf; cutlery = Besteck, Löffel, Pfannenwender ohne Hand; packaging = Verpackung. Handtuch, Serviette, Brett, Deko und Gewürze stören nicht, nenne sie nicht.',
    `appeal: 1–10, wie appetitlich das Essen aussieht${web ? ', so streng wie für das Titelbild eines Kochbuchs: höchstens 4 bei unscharf, dunkel, farbstichig oder Schnappschuss' : ''}.`,
    ...(web ? [] : [`Dazu einmal für alle Bilder ${LOOKS} Ist das fertige Gericht auf einem Bild zu sehen, beschreib es so, wie es dort aussieht. ${LOOKS_NOT}`]),
  ].join('\n'), {
    seen: { type: 'string' },
    stage: { type: 'string', enum: ['finished', 'cooking', 'raw', 'none'] },
    sameDish: { type: 'boolean' },
    rests: { type: 'boolean' },
    dish: BOX,
    food: BOX,
    things: { type: 'array', items: { type: 'object', properties: { label: { type: 'string', enum: ['text', 'logo', 'sticker', 'app', 'skin', 'clothes', 'face', 'cutlery', 'packaging'] }, box_2d: BOX }, required: ['label', 'box_2d'] } },
    appeal: { type: 'integer' },
  }, { timeoutMs, more: web ? {} : LOOKS_FIELDS });
  const words = looksIn(answer);
  return answer.images.map((x) => {
    const food = clampBox(x?.food) || clampBox(x?.dish);
    return {
      ...words,
      seen: String(x?.seen || ''),
      stage: food && ['finished', 'cooking', 'raw'].includes(x.stage) ? x.stage : 'none',
      sameDish: x?.sameDish === true,
      held: x?.rests === false,
      food,
      dish: clampBox(x?.dish) || food,
      things: (Array.isArray(x?.things) ? x.things : []).map((t) => ({ label: String(t?.label || ''), box: clampBox(t?.box_2d) })).filter((t) => t.box),
      appeal: num10(x?.appeal),
    };
  });
}

// Letzte Prüfung fertiger Titelbilder. Nur ein klares „nein“ zählt: Fehlt die Antwort, fällt das Bild durch.
// like: das Gericht, wie es im Original aussieht. looks: dasselbe in Worten.
export async function checkCovers(blobs, recipe, { like = null, looks = '', timeoutMs = 45000 } = {}) {
  if (!blobs.length) return [];
  const answer = await askAboutImages(blobs, [
    `${blobs.length} mögliche Titelbilder für das Rezept „${recipe.title}“ (Zutaten: ${mainIngredients(recipe, 10) || 'unbekannt'}${looks ? `; so sieht das fertige Gericht aus: ${looks}` : ''}) in einem Kochbuch. Prüfe JEDES Bild einzeln (index 0 bis ${blobs.length - 1}) und streng.`,
    ...(like ? ['Das Vergleichsbild ist kein Titelbild und wird nicht geprüft. Es zeigt, wie das Gericht im Original aussieht, und zählt nur für match. Personen und Schrift darauf betreffen die Titelbilder nicht.'] : []),
    'seen: in höchstens 15 Wörtern, was zu sehen ist.',
    'people: true, sobald irgendwo auch nur teilweise ein Mensch zu sehen ist: Finger, Hand, Arm, Haut, Kleidung an einem Körper, Haare, Gesicht, auch unscharf, klein, am Rand oder gespiegelt.',
    'writing: true, sobald Schrift, Buchstaben, Zahlen, ein Logo oder ein Wasserzeichen zu sehen sind.',
    'icons: true, sobald etwas Aufgesetztes zu sehen ist: Herz, Sprechblase, Emoji, Pfeil, Sticker, Knöpfe oder Leisten einer App, einfarbiger Balken, Streifen oder Rahmen am Bildrand, auch wenn es klein ist.',
    'cropped: true, wenn der Bildrand so viel vom Gericht wegnimmt, dass man nicht erkennt, was es ist oder wie es angerichtet ist. In Stücke geschnittenes Essen ist damit nicht gemeint.',
    'odd: true, wenn ein Fehler der Bildbearbeitung zu sehen ist: Essen schwebt oder steht unmöglich in der Luft, Geschirr oder Besteck ist verformt, Teile sind verschmolzen, Schatten sind unmöglich, Reste von entfernten Dingen. Ein hoher Stapel, grobes oder unordentliches Essen und ungewöhnliche Gerichte sind kein Fehler.',
    like
      ? 'match: 0–10, wie gut das Essen mit dem im Vergleichsbild übereinstimmt: dieselbe Art Gericht, dieselbe Form, dieselben sichtbaren Zutaten. Geschirr, Tisch, Menge, Licht und Blickwinkel zählen nicht. Höchstens 3, wenn es ein anderes Gericht ist, auch wenn einige Zutaten gleich sind, zum Beispiel eine Suppe statt eines Auflaufs.'
      : `match: 0–10, wie gut das Gericht zum Rezept passt.${looks ? ' Höchstens 3, wenn es ein anderes Gericht ist, auch wenn einige Zutaten gleich sind, zum Beispiel eine Suppe statt eines Auflaufs.' : ''}`,
    'appeal: 1–10, wie appetitlich und einladend das Bild als Titelbild wirkt. Höchstens 3, wenn das Essen noch roh oder nicht fertig zubereitet ist, obwohl man es so nicht isst.',
    'dish: Box [ymin, xmin, ymax, xmax], 0–1000, um das Gericht samt Teller, Schüssel, Form oder Brett.',
  ].join('\n'), {
    seen: { type: 'string' }, people: { type: 'boolean' }, writing: { type: 'boolean' }, icons: { type: 'boolean' }, cropped: { type: 'boolean' }, odd: { type: 'boolean' },
    match: { type: 'integer' }, appeal: { type: 'integer' }, dish: BOX,
  }, { timeoutMs, like });
  return answer.images.map((x) => ({
    seen: String(x?.seen || ''),
    clean: x?.people === false && x?.writing === false && x?.icons === false,
    cut: x?.cropped !== false,
    odd: x?.odd !== false,
    match: num10(x?.match),
    appeal: num10(x?.appeal),
    dish: clampBox(x?.dish),
  }));
}

// Bild-KI im eigenen Dienst (kostenlos, mit Tagesgrenze). task: putzen = Störendes aus dem Foto entfernen,
// anrichten = hochgehaltenes Essen auf einen Teller legen, neu = nur nach dem Rezept, ohne Foto.
const PLAIN = /^(?:meer|etwas |frisch gemahlene[rs]? )?(?:salz|pfeffer|öl|olivenöl|wasser|zucker|salt|(?:black )?pepper|(?:olive )?oil|water|sugar|соль|перец|масло|вода|сахар)(?!\p{L})/iu;
// Formular als fertige Bytes: Safari (iOS 26.5 bis 27) schickt Dateien in Formularen manchmal leer ab (WebKit-Fehler
// 319985). Dann kam nur der Text an, und die Bild-KI dachte sich ein Gericht aus.
async function formBytes(fields, photo) {
  const edge = `culina${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  const text = new TextEncoder();
  const head = (name) => `--${edge}\r\nContent-Disposition: form-data; name="${name}"`;
  const parts = Object.entries(fields).map(([k, v]) => text.encode(`${head(k)}\r\n\r\n${v}\r\n`));
  if (photo) parts.push(text.encode(`${head('bild')}; filename="vorlage.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`), new Uint8Array(await photo.arrayBuffer()), text.encode('\r\n'));
  parts.push(text.encode(`--${edge}--\r\n`));
  const body = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
  parts.reduce((at, x) => { body.set(x, at); return at + x.length; }, 0);
  return { body, headers: { 'Content-Type': `multipart/form-data; boundary=${edge}` } };
}
// Mit Foto genügt der Name des Gerichts (dishName, wenn das Rezept keinen von der KI hat): Eine genaue Beschreibung zöge
// das Essen vom Foto weg. Ohne Foto zählt, wie es aussieht (looks), sonst Name und Zutaten.
// cutlery: Auf dem Foto steckt Besteck im Essen. Es muss weg, sonst malt die Bild-KI es verbogen nach.
const fitWords = (s, max) => { // endet am letzten Komma, sonst am letzten ganzen Wort
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1);
  const [comma, space] = [cut.lastIndexOf(','), cut.lastIndexOf(' ')];
  return s.slice(0, comma >= max / 2 ? comma : space > 0 ? space : max).replace(/[\s,(&-]+$/, '');
};
export async function paintCover(task, recipe, photo = null, { attempt = 1, dishName = '', looks = '', cutlery = false, timeoutMs = 40000 } = {}) {
  const without = cutlery ? ', no fork, no knife, no spoon' : '';
  const max = 120 - without.length;
  const query = recipe.imageQuery?.[0];
  const words = (!photo && looks) || (query ? `${recipe.title} (${query})` : dishName || recipe.title);
  const form = {
    aufgabe: task,
    gericht: fitWords(words, max) + without,
    zutaten: words === looks ? '' : (recipe.ingredients || []).map((i) => i.name).filter((x) => x && !PLAIN.test(x)).slice(0, 7).join(', ').slice(0, 200),
    versuch: attempt,
  };
  const limit = timeLimit(timeoutMs);
  try {
    const res = await fetch(`${TIKTOK_WORKER}/bild`, { method: 'POST', ...await formBytes(form, photo), signal: limit.signal });
    if (!res.ok) {
      const err = new AiError('Die Bild-KI ist gerade nicht erreichbar.');
      err.status = res.status;
      err.used = !!(await res.json().catch(() => null))?.used;
      throw err;
    }
    return await res.blob();
  } catch (ex) {
    if (ex instanceof AiError) throw ex;
    throw new AiError('Die Bild-KI ist gerade nicht erreichbar.');
  } finally {
    limit.done();
  }
}

// YouTube: alle Standbild-Varianten eines Videos (Hochkant oar* bei Shorts, Querformat sonst)
export function youTubeFrameUrls(id) {
  const base = `https://i.ytimg.com/vi/${id}/`;
  return ['oardefault', 'oar1', 'oar2', 'oar3', 'maxresdefault', 'maxres1', 'maxres2', 'maxres3', 'sddefault', 'hqdefault'].map((n) => `${base}${n}.jpg`);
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
    .map((i) => `- ${[i.amount > 0 ? [i.amount, i.amountMax].filter(Boolean).join('–') : '', i.unit, i.name].filter(Boolean).join(' ')}${i.note ? ` (${i.note})` : ''}`)
    .join('\n');
  const prompt = [
    `Schätze die realistischen Nährwerte für das fertig gekochte Gericht „${recipe?.title || 'Rezept'}“.`,
    recipe?.servings ? `Angegebene Portionen: ${recipe.servings}` : 'Portionen nicht angegeben (gehe von einer üblichen Hauptgerichts-Portion aus).',
    recipe?.description ? `Beschreibung: ${recipe.description}` : '',
    ingrLines ? `Zutaten:\n${ingrLines}` : 'Zutatenliste leer – schätze typische Werte für dieses Gericht.',
    'Gib die Werte einer Portion an und ihr ungefähres Gewicht (grams in g), dazu micros (sugar, satFat, salt in g; vitC, iron, calcium, magnesium in mg; vitD in µg) als grobe Richtwerte.',
    'Berücksichtige typische Garverluste / Wasseraufnahme (z. B. gekochte Nudeln oder Reis). Wenn Mengen fehlen, nutze übliche Mengen und vermerke das kurz in note.',
    `Schreib note in folgender Sprache: ${{ en: 'English', ru: 'Russisch (Русский)', pl: 'Polnisch (polski)', tr: 'Türkisch (Türkçe)' }[getLang()] || 'Deutsch'}.`,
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
    const { data, model } = await withFallback(run, controller.signal);
    const nutrition = normNutrition(parseJson(textOf(data)));
    if (!nutrition) throw new AiError('Die KI konnte keine Nährwerte schätzen. Versuch es noch einmal.');
    return { nutrition, model };
  } finally {
    clearTimeout(timer);
  }
}

// Polnisch und Türkisch erkennt man an ihren eigenen Buchstaben, wenn viele Wörter sie haben
function polishOrTurkish(text) {
  const all = text.match(/\p{L}{2,}/gu) || [];
  const share = (re) => all.filter((w) => re.test(w)).length / (all.length || 1);
  if (share(/[łąęśźżńŁŚŹŻ]/) > 0.12) return 'pl';
  return share(/[ışğİŞĞ]/) > 0.12 ? 'tr' : '';
}

// Erkennt die tatsächliche Sprache des gespeicherten Rezepttexts (de | en | ru | pl | tr)
export function recipeLang(r) {
  const explicit = String(r?.textLang || '').toLowerCase().trim();
  if (TARGET_LANG_NAME[explicit]) return explicit;
  const sample = [
    r?.title || '',
    r?.description || '',
    ...(r?.ingredients || []).slice(0, 8).map((i) => `${i.unit || ''} ${i.name || ''}`),
    ...(r?.steps || []).slice(0, 2).map((s) => s.text || ''),
  ].join(' ');
  // Nur der Name auf Russisch, der Rest auf Deutsch: Das passiert, wenn eine Vorlage das Rezept in beiden Sprachen enthält
  if ((sample.match(/[а-яё]/giu) || []).length > (sample.match(/\p{L}/gu) || []).length / 2) return 'ru';
  const other = polishOrTurkish(sample);
  if (other) return other;
  const [de, en] = germanAndEnglish(sample);
  return en > de ? 'en' : 'de';
}

// Erkennt die Sprache eines selbst benannten Kochbuchs (de | en | ru | pl | tr)
export function bookLang(book) {
  const explicit = String(book?.textLang || '').toLowerCase().trim();
  if (TARGET_LANG_NAME[explicit]) return explicit;
  const sample = `${book?.title || ''} ${book?.subtitle || ''}`.trim();
  if (/[А-Яа-яЁё]/.test(sample)) return 'ru';
  if (/[łąęśźżń]|\b(przepisy|kuchnia|moje|ulubione)\b/i.test(sample)) return 'pl';
  if (/[ışğİŞĞ]|\b(tarifler(im)?|mutfağı|yemekler(i|im)?)\b/i.test(sample)) return 'tr';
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
    ...(r?.yield ? { yield: String(r.yield) } : {}),
    ...(r?.tips?.length ? { tips: r.tips.map(String) } : {}),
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
      ...(orig.amountMax ? { amountMax: orig.amountMax } : {}),
      ...(orig.about ? { about: true } : {}),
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
    ...(recipe.yield ? { yield: str(snap?.yield) || recipe.yield } : {}),
    ...(recipe.tips?.length ? { tips: recipe.tips.map((x, idx) => str(snap?.tips?.[idx]) || x) } : {}),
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
  pl: 'Polski (naturalny, kulinarny język polski)',
  tr: 'Türkçe (doğal mutfak Türkçesi)',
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
    yield: { type: 'string' },
    tips: { type: 'array', items: { type: 'string' } },
    tags: { type: 'array', items: { type: 'string' } },
    nutritionNote: { type: 'string' },
    problem: { type: 'string' },
  },
  required: ['title', 'description', 'ingredients', 'steps', 'tags', 'nutritionNote', 'problem'],
};

// Übersetzen ist einfache Arbeit: Die schnellen Modelle kommen zuerst dran. Sie sind um ein Vielfaches schneller, und das
// kleine Tageskontingent der großen Modelle bleibt für das Einlesen neuer Rezepte
const textModels = () => [...new Set(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', getModel(), ...SPARE_MODELS])];
const TRANSLATE_RULES = [
  '- Übersetze Einheiten passend (z. B. EL/TL ↔ tbsp/tsp ↔ ст. л./ч. л. ↔ łyżka/łyżeczka ↔ yemek kaşığı/çay kaşığı, Stück ↔ pcs ↔ шт. ↔ szt. ↔ adet, Prise ↔ pinch ↔ щепотка ↔ szczypta ↔ tutam; g/kg/ml/l in Russisch г/кг/мл/л).',
  '- Lass leere Felder leer.',
  '- Angaben in geschweiften Klammern wie {1 TL|1,5 TL|2 TL} behalten diese Form (gleich viele Werte, durch | getrennt); übersetze darin nur die Einheiten.',
];

// Kurze Schreibweise für mehrere Rezepte auf einmal: Die Antwort ist kaum halb so lang, also auch schneller da
const STRINGS_LIST = { type: 'array', items: { type: 'string' } };
const BATCH_SCHEMA = {
  type: 'object',
  properties: {
    r: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          k: { type: 'number' }, t: { type: 'string' }, d: { type: 'string' },
          i: { type: 'array', items: STRINGS_LIST }, s: STRINGS_LIST,
          y: { type: 'string' }, p: STRINGS_LIST, g: STRINGS_LIST, n: { type: 'string' }, x: { type: 'string' },
        },
        required: ['k', 't', 'd', 'i', 's', 'g'],
      },
    },
  },
  required: ['r'],
};
const packRecipe = (snap, k) => ({
  k, t: snap.title, d: snap.description, i: snap.ingredients.map((x) => [x.unit, x.name, x.note, x.group]), s: snap.steps,
  ...(snap.yield ? { y: snap.yield } : {}), ...(snap.tips ? { p: snap.tips } : {}), g: snap.tags,
  ...(snap.nutritionNote ? { n: snap.nutritionNote } : {}), ...(snap.problem ? { x: snap.problem } : {}),
});
// null, wenn die Antwort nicht genau zum Rezept passt (eine Zutat oder ein Schritt fehlt)
function unpackRecipe(a, sent) {
  if (!a?.t || a.i?.length !== sent.ingredients.length || a.s?.length !== sent.steps.length) return null;
  if (sent.tips && a.p?.length !== sent.tips.length) return null;
  if (a.i.some((x, k) => sent.ingredients[k].name && !x?.[1])) return null;
  return {
    title: a.t, description: a.d || '', ingredients: a.i.map(([unit, name, note, group]) => ({ unit, name, note, group })), steps: a.s,
    yield: a.y, tips: a.p, tags: a.g, nutritionNote: a.n || '', problem: a.x || '',
  };
}

// Teilt Rezepte in Portionen für je eine Anfrage: höchstens vier, lange Rezepte weniger
export function translationBatches(list, { most = 4, size = 7000 } = {}) {
  const out = [];
  let now = [];
  let used = 0;
  list.forEach((r) => {
    const n = JSON.stringify(packRecipe(recipeTextSnapshot(r), 0)).length;
    if (now.length && (now.length >= most || used + n > size)) { out.push(now); now = []; used = 0; }
    now.push(r);
    used += n;
  });
  if (now.length) out.push(now);
  return out;
}

// Mehrere Rezepte mit einer Anfrage. Liefert je Rezept die Übersetzung oder null (dann einzeln versuchen)
export async function translateRecipes(list, targetLang = getLang(), { timeoutMs = 90000 } = {}) {
  const target = TARGET_LANG_NAME[targetLang] ? targetLang : 'de';
  const sent = list.map(recipeTextSnapshot);
  const prompt = [
    `Übersetze die folgenden Kochrezepte vollständig und natürlich in: ${TARGET_LANG_NAME[target]}.`,
    'Aufbau je Rezept: k Nummer (unverändert), t Titel, d Beschreibung, i Zutaten als [Einheit, Name, Zusatz, Gruppe], s Schritte, y Form oder Stückzahl, p Tipps, g Stichworte, n Hinweis zu den Nährwerten, x Problem.',
    'Wichtig:',
    '- Gib alle Rezepte zurück, mit EXAKT gleicher Reihenfolge und Anzahl der Einträge in i, s und p.',
    ...TRANSLATE_RULES,
    `- ${COMPACT}`,
    '',
    JSON.stringify({ r: sent.map(packRecipe) }),
  ].join('\n');
  const limit = timeLimit(timeoutMs);
  const run = async (model, sig) => {
    const generationConfig = { responseMimeType: 'application/json', responseJsonSchema: BATCH_SCHEMA, temperature: 0.15 };
    const tc = thinkingConfigFor(model, 'MINIMAL');
    if (tc) generationConfig.thinkingConfig = tc;
    return parseJson(textOf(await call({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig }, sig, model)));
  };
  try {
    const { data } = await withFallback(run, limit.signal, { only: textModels(), hedgeMs: HEDGE_PHOTO_MS });
    return list.map((recipe, k) => {
      const tr = unpackRecipe(data?.r?.find((x) => x?.k === k), sent[k]);
      if (!tr) return null;
      const origLang = recipeLang(recipe);
      const i18n = { ...(recipe.i18n || {}) };
      if (!i18n[origLang]) i18n[origLang] = recipeTextSnapshot(recipe);
      const translated = mergeRecipeSnapshot(recipe, tr, target, i18n);
      translated.i18n = { ...i18n, [target]: recipeTextSnapshot(translated) };
      return translated;
    });
  } finally {
    limit.done();
  }
}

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
    '- Behalte die EXAKTE Reihenfolge und Anzahl der Einträge in ingredients, steps und tips bei.',
    ...TRANSLATE_RULES,
    `- ${COMPACT}`,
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
    const { data, model } = await withFallback(run, controller.signal, { only: textModels() });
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
    const { data } = await withFallback(run, controller.signal, { only: textModels() });
    const tr = parseJson(textOf(data));
    const title = String(tr?.title || '').trim() || book?.title || '';
    const subtitle = String(tr?.subtitle || '').trim();
    i18n[target] = { title, subtitle };
    return { title, subtitle, textLang: target, i18n };
  } finally {
    clearTimeout(timer);
  }
}
