// Hilfen für den Kochmodus und das selbst geschriebene Rezept (ohne Oberfläche, darum gut testbar).

// Liest eine Zeit in Minuten aus einem Schritt: „45 Minuten“, „20 Min.“, „1,5 Std“, „10-15 Minuten“, „1 Stunde 30 Minuten“.
// Bei einem Bereich zählt der größere Wert. Keine Zeit gefunden: 0.
const UNIT = '(?:stunden?|std\\.?|godzin[aęy]?|godz\\.?|saat|minut[ay]?|dakika|dk|h|hours?|hrs?|час(?:а|ов)?|ч|minuten?|min\\.?|minutes?|mins?|минут[аы]?|мин)';
const NUM = '(\\d+(?:[.,]\\d+)?)';
const RANGE = new RegExp(`${NUM}(?:\\s*(?:-|–|—|bis|to|до)\\s*${NUM})?\\s*(${UNIT})(?![a-zäöüąćęłńóśźżçğışа-я])`, 'giu');
const isHour = (u) => /^(stunden?|std\.?|godzin[aęy]?|godz\.?|saat|h|hours?|hrs?|час|часа|часов|ч)$/i.test(u);

export function parseMinutes(text) {
  const s = String(text || '');
  let total = 0;
  for (const m of s.matchAll(RANGE)) {
    const a = parseFloat(m[1].replace(',', '.'));
    const b = m[2] ? parseFloat(m[2].replace(',', '.')) : 0;
    const n = Math.max(a, b);
    if (!(n > 0)) continue;
    total += isHour(m[3]) ? n * 60 : n;
  }
  const min = Math.round(total);
  return min >= 1 && min <= 24 * 60 ? min : 0;
}

// Schritte, bei denen eine Zeit sinnvoll ist: garen, backen, ruhen, ziehen lassen ...
const WAIT = /(backen|gebacken|überbacken|braten|anbraten|garen|gar ziehen|kochen|köcheln|schmoren|dünsten|dämpfen|grillen|rösten|frittieren|ziehen lassen|ruhen|gehen lassen|marinieren|einweichen|quellen|kühlen|abkühlen|durchziehen|bake|roast|simmer|boil|fry|grill|steam|braise|rest\b|marinate|chill|soak|steep|proof|piecz|piec\b|smaż|gotuj|gotowa|duś|odstaw|chłodź|marynuj|pişir|kızart|kaynat|beklet|dinlendir|haşla|fırın|soğut|запека|выпека|жар|вари|туши|настаива|замачива|охлажда)/i;

// Minuten eines Schritts: steht im Text eine Zeit („45 Minuten“), gilt sie. Sonst zählt die gespeicherte Zeit der KI
// nur bei Garen, Backen, Ruhen und ähnlichem. So bekommt „Bei 200 °C backen“ (Zeit stand in der Quelle) einen Timer,
// „Mit Käse bestreuen“ aber keinen.
export const stepMinutes = (step, text = step?.text) => {
  const fromText = parseMinutes(text);
  if (fromText) return fromText;
  const saved = Math.round(Number(step?.minutes)) || 0;
  return saved >= 1 && saved <= 24 * 60 && WAIT.test(String(text || '')) ? saved : 0;
};

const plain = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N} ]/gu, ' ');
const STOP = new Set(['und', 'oder', 'mit', 'ohne', 'frisch', 'frische', 'frischer', 'frisches', 'gehackt', 'gehackte', 'gemahlen', 'gemahlene', 'etwas', 'nach', 'geschmack', 'groß', 'gross', 'große', 'grosse', 'kleine', 'kleiner', 'rote', 'roter', 'rotes', 'gelbe', 'grüne', 'gruene', 'weiße', 'weisse', 'schwarz', 'schwarze', 'schwarzer', 'and', 'with', 'fresh', 'the']);

// Welche Zutaten kommen in diesem Schritt vor? Gibt die Nummern in der Zutatenliste zurück,
// jede Zutat nur einmal (steht sie in mehreren Gruppen, zählt die erste).
export function ingredientsInStep(text, ingredients) {
  const t = ` ${plain(text)} `;
  const out = [];
  const seen = new Set();
  (ingredients || []).forEach((i, n) => {
    const key = plain(i.name).trim();
    if (!key || seen.has(key)) return;
    const words = key.split(/\s+/).filter((w) => w.length >= 4 && !STOP.has(w));
    if (!words.length) return;
    // Wortanfang genügt („Zwiebeln“ im Text trifft „Zwiebel“, „Eiern“ trifft „Eier“)
    if (words.some((w) => t.includes(` ${w.length >= 6 ? w.slice(0, w.length - 2) : w}`))) { out.push(n); seen.add(key); }
  });
  return out;
}

// mm:ss bzw. h:mm:ss
export function clock(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const p = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(s % 60)}` : `${p(m)}:${p(s % 60)}`;
}

// Zeit-Zustand eines Timers: { total (Sek.), end (ms oder 0), left (Sek., wenn pausiert) }
export const timerLeft = (tm, now = Date.now()) => (tm.end ? Math.max(0, (tm.end - now) / 1000) : tm.left);
