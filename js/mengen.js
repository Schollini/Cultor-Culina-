// Zutatenzeilen ohne KI lesen: Menge, Bereich („2–3“), Einheit, Name und Zusatz (ohne Oberfläche, darum gut testbar).

const FRACTION = { '½': 1 / 2, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 1 / 4, '¾': 3 / 4, '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5, '⅘': 4 / 5, '⅙': 1 / 6, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8 };
const FR = `[${Object.keys(FRACTION).join('')}]`;
export const NUM = `(?:\\d+ ?${FR}|\\d+ \\d+ ?[/⁄] ?\\d+|\\d+ ?[/⁄] ?\\d+|\\d+(?:[.,]\\d+)*|${FR})`;
const TO = `(?: ?(?:-|–|—|~|bis(?: zu)?|to|до) ?| (?:oder|or|или) )`;
export const ABOUT = '(?:ca\\.?|circa|zirka|etwa|ungefähr|rund|gut|about|approx\\.?|approximately|around|около|примерно|прим\\.?|~|≈)';

export function toNumber(text) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  let m = s.match(new RegExp(`^(\\d+)? ?(${FR})$`));
  if (m) return Number(m[1] || 0) + FRACTION[m[2]];
  m = s.match(/^(?:(\d+) )?(\d+) ?[/⁄] ?(\d+)$/);
  if (m) return Number(m[3]) ? Number(m[1] || 0) + Number(m[2]) / Number(m[3]) : 0;
  if (/^[1-9]\d{0,2}(?:[.,]\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, '')); // 1.500 g
  return Number(s.replace(',', '.')) || 0;
}

// [Art, Schreibweisen, Anzeige]. Ohne Anzeige bleibt die Einheit so stehen, wie sie in der Vorlage steht.
const UNITS = [
  ['g', 'g|gr|gramm|grams?|gam', 'g'], ['g', 'г|гр|грамм(?:а|ов)?', 'г'],
  ['kg', 'kg|kilo|kilogramm|kilograms?', 'kg'], ['kg', 'кг', 'кг'], ['mg', 'mg', 'mg'],
  ['ml', 'ml|milliliter|millilit(?:er|re)s?', 'ml'], ['ml', 'мл', 'мл'], ['cl', 'cl', 'cl'], ['dl', 'dl', 'dl'],
  ['l', 'l|liter|lit(?:er|re)s?', 'l'], ['l', 'л|литр(?:а|ов)?', 'л'],
  ['tbsp', 'el|essl|e[sß]{1,2}löffel', 'EL'], ['tbsp', 'tbsps?|tbs|tablespoons?', 'tbsp'], ['tbsp', 'ст\\.? ?л|стол(?:ов\\p{L}*|\\.) ?лож\\p{L}*', 'ст. л.'],
  ['tsp', 'tl|teel|teelöffel', 'TL'], ['tsp', 'tsps?|teaspoons?', 'tsp'], ['tsp', 'ч\\.? ?л|чайн\\p{L}* лож\\p{L}*', 'ч. л.'],
  ['cup', 'cups?'], ['cup', 'große tassen?|kleine tassen?|tassen?'], ['cup', 'стакан(?:а|ов)?'],
  ['floz', 'fl\\.? ?oz'], ['oz', 'oz|ounces?|unzen?'], ['lb', 'lbs?|pounds?'], ['pfund', 'pfund|pfd'],
  ['pinch', 'prisen?|pinch(?:es)?|щепот\\p{L}+'],
  ['piece', 'stücke?|stk|st|pcs?|pieces?|шт|штук[аи]?'],
  ['clove', 'zehen?|cloves?|зубч\\p{L}+|зубк\\p{L}+'],
  ['other', 'msp|messerspitzen?|bunde?|haufen|bunch(?:es)?|пуч\\p{L}+|handvoll|hände voll|handfuls?|горст\\p{L}+|schuss|spritzer|dash(?:es)?|splash|tropfen|drops?|капл\\p{L}+'],
  ['other', 'dosen?|cans?|tins?|банк\\p{L}*|банок|gläser|glas|jars?|becher|bechers?|tüten?|beutel|flaschen?|bottles?|p[aä]ckchen|p(?:c|)kg|pckg|pck|packungen?|pakete?|packs?|packages?|packets?|пач\\p{L}+|пакет\\p{L}*|упаков\\p{L}+'],
  ['other', 'scheiben?|slices?|ломти\\p{L}+|zweige?|sprigs?|веточ\\p{L}+|stangen?|stängel|stiele?|stalks?|stiks?|blätter|blatt|leaves|leaf|лист(?:а|ов|ьев|ика|иков)?|kugeln?|balls?|würfel|köpfe|kopf|heads?|кочан\\p{L}*|knollen?|kellen?|ladles?|blöcke|block|blocks|rollen?|riegel|tafeln?|portionen?|filets?|streifen|strips?|cm|zentimeter'],
];
// Wörter, die auch ohne Zahl eine Menge sind („Prise Salz“ = 1 Prise)
export const ALONE = 'prise|handvoll|bund|schuss|spritzer|messerspitze|pinch|handful|dash|splash|small bunch|bunch|щепотка|горсть|пучок';
const SIZE = 'gestr\\.?|gestrichen\\p{L}*|geh\\.?|gehäuft\\p{L}*|leicht geh\\.?|level|heaped|heaping|rounded|scant';
const PLURAL = '(?:\\.|\\((?:n|en|e|r|er|s|es)\\)|/n|/e)?';
export const UNIT = UNITS.map(([, words]) => words).join('|');
const UNIT_AT = new RegExp(`^ ?(?:(${SIZE}) ?)?(${UNIT})${PLURAL}(?=$|[^\\p{L}\\p{N}])(?:, ?(${SIZE})(?= ))?`, 'iu');
const GLUED = /^ ?(EL|TL|ML)(?=\p{Lu})/u; // „2 ELTomatenmark“
const UNIT_TESTS = UNITS.map(([id, words, label]) => [id, new RegExp(`^(?:${words})$`, 'iu'), label]);
const LEAD = new RegExp(`^(${ABOUT} ?)?(${NUM})(?:${TO}(${NUM}))?(?: ?[x×](?= |\\p{L}))?(?![\\d°%]|:\\d)(.*)$`, 'iu');
const TAIL = new RegExp(`^(.*?\\p{L}.*?)(?: ?[—–:=-]+ ?| )(${ABOUT} ?)?(${NUM})(?:${TO}(${NUM}))? ?(${UNIT})?${PLURAL}(?: ?[(=].*)?$`, 'iu');
const TAIL_WORD = new RegExp(`^(.*?\\p{L}[\\p{L}).%]*) ?[—–:-] ?(${ALONE})$`, 'iu');
const OTHER_UNIT = new RegExp(`^ ?(?:/|=|(?=\\()) ?\\(?(?:${ABOUT} ?)?(${NUM}) ?(${UNIT})(?!\\p{L})(?:[^()]{0,40}\\))?`, 'iu');
const SECOND = new RegExp(`^${TO}(${NUM}) ?(?:${UNIT})(?=$|[^\\p{L}])`, 'iu');
const HEAD_WORD = new RegExp(`^(?:(?:eine?n?|an?|gute|good|большая) )?(${ALONE}) (?:of )?(?=\\p{L})(.+)$`, 'iu');
const NO_FOOD = /^ ?(?:min|std|stund|sek|h(?!\p{L})|hours?|hrs?|days?|tage?n?(?!\p{L})|woche|grad(?!\p{L})|°|k?cal|kj|uhr|%|mal(?!\p{L})|personen|portion|persons?|people|serving|zutaten|ingredients|rezepte?(?!\p{L})|recipes?|мин|час|ч\.? ?(?=\d)|град|порци|ккал|персон)/iu;
const LOOSE = /^(etwas|ein wenig|ein bisschen|bisschen|ein paar|evtl\.?|eventuell|optional:?|nach bedarf|some|a little|a few|немного|по желанию:?)\s+(?=\p{L})/iu;

// „Esslöffel“ → { id: 'tbsp', unit: 'EL' }. Unbekannte Einheiten behalten ihre Schreibweise und haben keine id.
export function unitOf(word) {
  const w = String(word ?? '').trim().replace(/\.$/, '');
  const hit = UNIT_TESTS.find(([, re]) => re.test(w));
  if (!hit) return { id: '', unit: String(word ?? '').trim() };
  if (hit[2]) return { id: hit[0], unit: hit[2] };
  return { id: hit[0], unit: /^(?:msp|pck|pckg|pkg|stk|st|шт)$/i.test(w) ? `${w}.` : w };
}

// Schreibweise der Grundeinheiten in der Sprache der App
const LABELS = {
  de: { g: 'g', kg: 'kg', mg: 'mg', ml: 'ml', cl: 'cl', dl: 'dl', l: 'l', tbsp: 'EL', tsp: 'TL' },
  en: { g: 'g', kg: 'kg', mg: 'mg', ml: 'ml', cl: 'cl', dl: 'dl', l: 'l', tbsp: 'tbsp', tsp: 'tsp' },
  ru: { g: 'г', kg: 'кг', mg: 'мг', ml: 'мл', cl: 'cl', dl: 'dl', l: 'л', tbsp: 'ст. л.', tsp: 'ч. л.' },
};
export const unitLabel = (id, lang) => (LABELS[lang] || LABELS.de)[id] || '';

// Aufzählungszeichen, Emojis und unsichtbare Zeichen am Anfang gehören nicht zur Zeile
export const tidy = (s) => String(s ?? '').replace(/[\u00ad\u200b-\u200f\u2060\ufeff\ufe0f\u2800]/g, '').replace(/[\s\u00a0]+/g, ' ').trim();
export const bare = (s) => tidy(s).replace(new RegExp(`^(?:(?!${FR})[^\\p{L}\\p{N}(„“"'~≈#])+`, 'u'), '').trim();

// „Zwiebel, fein gehackt“ → Name und Zusatz. „gehackte, glatte Petersilie“ und „Salz, Pfeffer, Zimt“ bleiben ganz.
function splitNote(text) {
  const s = text.trim().replace(/^(?:of|von)\s+/i, '').replace(/[\s,;]+$/, '');
  let at = -1;
  for (let i = 1, open = 0; i < s.length && at < 0; i += 1) {
    if (s[i] === '(') open += 1;
    else if (s[i] === ')') open -= 1;
    else if (s[i] === ',' && open <= 0 && !/\d,\d/.test(s.slice(i - 1, i + 2))) at = i;
  }
  if (at < 0) return [s, ''];
  const name = s.slice(0, at).trim();
  const note = s.slice(at + 1).trim();
  const list = s.split(',').every((x) => /^\s*\p{Lu}[\p{L}-]*(?:\s[\p{L}-]+)?\s*$/u.test(x));
  if (list || (/\p{Lu}/u.test(note) && !/\p{Lu}/u.test(name))) return [s, ''];
  return [name, note];
}

// Eine Zutatenzeile: „2–3 EL Öl, kalt“, „500g Mehl“, „Mehl 500 g“, „Соль — ½ ч. л.“. Ohne erkennbare Menge ist amount 0.
export function parseIngredient(line) {
  const s = bare(line);
  const out = (amount, amountMax, about, u, rest, extra = '') => {
    const [name, note] = splitNote(rest);
    return {
      amount: Math.min(amount, amountMax || amount),
      amountMax: amountMax && amountMax !== amount ? Math.max(amount, amountMax) : 0,
      about: !!about, unit: u.unit, id: u.id, name, note: [extra, note].filter(Boolean).join(', '),
    };
  };
  let m = s.match(LEAD);
  if (m && !NO_FOOD.test(m[4])) {
    const [, about, a, b, tail] = m;
    let rest = tail;
    let max = b ? toNumber(b) : 0;
    let u = { id: '', unit: '' };
    let extra = '';
    // „2 (400 g) Dosen“: die Klammer steht vor der Einheit
    const inner = rest.match(/^ ?(\([^)]{1,30}\))(?= )/);
    const at = rest.replace(/^ ?\([^)]{1,30}\)(?= )/, '');
    const hit = at.match(UNIT_AT);
    const glued = !hit && rest.match(GLUED);
    if (hit) {
      u = unitOf(hit[2]);
      extra = [hit[1] || hit[3] || '', inner ? inner[1].slice(1, -1) : ''].filter(Boolean).join(', ');
      rest = at.slice(hit[0].length);
      // „200 g - 300 g“ und die zweite Angabe in anderer Einheit („1½ lbs. (700 g)“, „600g/ 1.2lb“)
      const second = rest.match(SECOND);
      if (second && !b) { max = toNumber(second[1]); rest = rest.slice(second[0].length); }
      const other = rest.match(OTHER_UNIT);
      if (other) {
        const o = unitOf(other[2]);
        rest = rest.slice(other[0].length);
        if (/^(?:g|kg|ml|l)$/.test(o.id) && /^(?:cup|oz|floz|lb)$/.test(u.id)) return out(toNumber(other[1]), 0, about, o, rest, extra);
      }
    } else if (glued) {
      u = unitOf(glued[1]);
      rest = rest.slice(glued[0].length);
    }
    const kilo = /^(?:kg|l)$/.test(u.id);
    const n = (v) => (kilo && v >= 1000 ? v / 1000 : v); // „1,250 kg“ sind keine 1250 kg
    if (/\p{L}/u.test(rest) || u.id) return out(n(toNumber(a)), max ? n(max) : 0, about, u, rest.replace(/^[\s.,:)–-]+/, ''), extra);
  }
  m = s.match(HEAD_WORD);
  if (m) return out(1, 0, false, unitOf(m[1]), m[2]);
  m = s.match(TAIL_WORD);
  if (m) return out(1, 0, false, unitOf(m[2].replace(/^small /i, '')), m[1]);
  m = s.length < 90 && s.match(TAIL);
  if (m && (m[5] || /[—–:=-] ?\S*$/.test(s))) return out(toNumber(m[3]), m[4] ? toNumber(m[4]) : 0, m[2], m[5] ? unitOf(m[5]) : { id: '', unit: '' }, m[1]);
  m = s.match(LOOSE);
  if (m) return out(0, 0, false, { id: '', unit: '' }, s.slice(m[0].length), m[1].replace(/:$/, ''));
  return out(0, 0, false, { id: '', unit: '' }, s);
}

// „300g Nudeln 1 Zwiebel 2-3 EL Öl“ ohne Trennung: vor jeder Menge mit Zutat teilen. Das erste Stück ist der Text davor.
const AMOUNT_HERE = new RegExp(`^(?:${ABOUT} ?)?${NUM}(?:${TO}${NUM})?(?: ?[x×](?= ))? ?`, 'iu');
const UNIT_HERE = new RegExp(`^(?:(?:${SIZE}) ?)?(?:${UNIT})${PLURAL}(?=$|[^\\p{L}\\p{N}])`, 'iu');
// „Typ 630“, „für 9 Brötchen“ und „à 90 g“ sind keine neuen Zutaten
const NO_START = /(?:^|[\s(])(?:type?|t|nr\.?|no\.?|für|for|на|à|á|je|ergibt|makes|schritt|step|tag|day)\s$/iu;
export function splitAmounts(text) {
  const at = [];
  let open = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '(') open += 1;
    else if (text[i] === ')') open = Math.max(0, open - 1);
    if (open || (i && !/[\s),.;:*•]/.test(text[i - 1]))) continue;
    const m = text.slice(i, i + 40).match(AMOUNT_HERE);
    if (!m || NO_START.test(text.slice(Math.max(0, i - 12), i))) continue;
    const rest = text.slice(i + m[0].length, i + m[0].length + 40).replace(/^\([^)]{1,30}\) ?/, ''); // „3 (8 oz) blocks“
    if (!NO_FOOD.test(rest) && (UNIT_HERE.test(rest) || GLUED.test(rest) || /^(?:\p{L}{3}|Ei(?!\p{L}))/u.test(rest))) at.push(i);
    i += m[0].length - 1;
  }
  return [text.slice(0, at[0]), ...at.map((a, k) => text.slice(a, at[k + 1]))].map((x) => x.trim());
}
