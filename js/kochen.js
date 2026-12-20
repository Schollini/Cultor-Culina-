// Hilfen für den Kochmodus und das selbst geschriebene Rezept (ohne Oberfläche, darum gut testbar).

// Liest eine Zeit in Minuten aus einem Schritt: „45 Minuten“, „20 Min.“, „1,5 Std“, „10-15 Minuten“, „1 Stunde 30 Minuten“.
// Bei einem Bereich zählt der größere Wert. Keine Zeit gefunden: 0.
const UNIT = '(?:stunden?|std\\.?|h|hours?|hrs?|час(?:а|ов)?|ч|minuten?|min\\.?|minutes?|mins?|минут[аы]?|мин)';
const NUM = '(\\d+(?:[.,]\\d+)?)';
const RANGE = new RegExp(`${NUM}(?:\\s*(?:-|–|—|bis|to|до)\\s*${NUM})?\\s*(${UNIT})(?![a-zäöüа-я])`, 'giu');
const isHour = (u) => /^(stunden?|std\.?|h|hours?|hrs?|час|часа|часов|ч)$/i.test(u);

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

// Minuten eines Schritts: gespeicherter Wert, sonst aus dem Text gelesen
export const stepMinutes = (step, text = step?.text) => {
  const m = Math.round(Number(step?.minutes)) || 0;
  return m > 0 ? m : parseMinutes(text);
};

const plain = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N} ]/gu, ' ');

// Welche Zutaten kommen in diesem Schritt vor? Gibt die Nummern in der Zutatenliste zurück.
export function ingredientsInStep(text, ingredients) {
  const t = ` ${plain(text)} `;
  const out = [];
  (ingredients || []).forEach((i, n) => {
    const words = plain(i.name).split(/\s+/).filter((w) => w.length >= 3);
    if (!words.length) return;
    // Wortanfang genügt („Eier“ trifft „Eiern“, „Zwiebel“ trifft „Zwiebeln“)
    if (words.some((w) => t.includes(` ${w.slice(0, Math.max(3, w.length - 2))}`))) out.push(n);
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
