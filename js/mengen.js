// Zutatenzeilen ohne KI lesen: Menge, Bereich („2–3“), Einheit, Name und Zusatz (ohne Oberfläche, darum gut testbar).

// Dieselben Zeilen werden beim Lesen und Prüfen viele Male angeschaut. Das Ergebnis merken, sonst dauern große Seiten auf dem
// Handy Sekunden. Nur für Funktionen, die allein vom Text abhängen und deren Ergebnis niemand verändert
export function memo(work, keep = 4000) {
  const known = new Map();
  return (text) => {
    const key = String(text ?? '');
    if (known.has(key)) return known.get(key);
    const out = work(key);
    if (known.size >= keep) known.clear();
    known.set(key, out);
    return out;
  };
}

// \p{L} („irgendein Buchstabe“) besteht aus Hunderten Bereichen. Der Browser übersetzt sie beim ersten Lesen für jedes Muster neu,
// auf langsamen Handys dauerte das Sekunden. rx() setzt dafür wenige Bereiche ein (Latein, Griechisch, Kyrillisch und die übrigen Schriften)
const LETTERS = {
  L: 'A-Za-zÀ-ÖØ-öø-ˬͰ-῿぀-鿿가-힯',
  Lu: 'A-ZÀ-ÖØ-ÞĀĂĄĆĈĊČĎĐĒĔĖĘĚĜĞĠĢĤĦĨĪĬĮİĴĶĹĻĽĿŁŃŅŇŊŌŎŐŒŔŖŘŚŜŞŠŢŤŦŨŪŬŮŰŲŴŶŸŹŻŽȘȚẞΆΈ-ΏΑ-ΫЀ-ЯҐ',
  Ll: 'a-zß-öø-ÿāăąćĉċčďđēĕėęěĝğġģĥħĩīĭįıĵķĺļľŀłńņňŋōŏőœŕŗřśŝşšţťŧũūŭůűųŵŷźżžșțΐά-ώа-џґ',
  N: '0-9²³¹¼-¾⁰-₉⅐-↉①-⒛⓪-⓿❶-➓',
};
export function rx(pattern, flags = pattern.flags ?? '') {
  let inside = false; // zwischen eckigen Klammern
  const source = (pattern.source ?? pattern).replace(/\\([pP])\{(L[ul]?|N)\}|\\.|[[\]]/gs, (x, p, kind) => {
    if (x === '[' || x === ']') { inside = x === '['; return x; }
    if (p === 'p') return inside ? LETTERS[kind] : `[${LETTERS[kind]}]`;
    return p && !inside ? `[^${LETTERS[kind]}]` : x;
  });
  // Ohne „u“ geht es noch einmal schneller. Nur Muster mit Emojis und anderen \p{…} brauchen es
  return new RegExp(source, /\\[pP]\{|\\u\{|[\ud800-\udfff]/.test(source) ? flags : flags.replace('u', ''));
}

// „g|gr|gramm|kg“ wird zu „g(?:|r(?:|amm))|kg“: findet dasselbe in derselben Reihenfolge, ist aber doppelt so schnell übersetzt
export function byLetter(words) {
  const parts = [''];
  let depth = 0;
  for (const x of words.match(/\\.|\[(?:\\.|[^\]])*\]|./gs) || []) {
    if (x === '|' && !depth) { parts.push(''); continue; }
    depth += x === '(' ? 1 : x === ')' ? -1 : 0;
    parts[parts.length - 1] += x;
  }
  const out = [];
  let groups = new Map();
  const close = () => { groups.forEach((rest, first) => out.push(rest.length > 1 ? `${first}(?:${byLetter(rest.join('|'))})` : first + rest[0])); groups = new Map(); };
  for (const word of parts) {
    const first = word.match(/^[\p{L} ](?![?*+{])/u)?.[0];
    if (first) groups.set(first, [...(groups.get(first) || []), word.slice(1)]);
    else { close(); out.push(word); } // fängt nicht mit einem festen Buchstaben an: Hier bleibt die Reihenfolge stehen
  }
  close();
  return out.join('|');
}

// Die Muster mit allen Einheiten sind groß und beim ersten Mal teuer. Ein kleines Muster fragt vorher, ob sich das große lohnt
export function when(hint, source, flags = 'iu') {
  let re = null;
  return (text) => {
    if (!hint.test(text)) return null;
    if (!re) re = rx(source, flags);
    return text.match(re);
  };
}
// Steht am Ende der Zeile eines dieser Wörter?
const lastWord = (words) => { const re = rx(`^(?:${words})$`, 'iu'); return { test: (text) => re.test(text.slice(text.lastIndexOf(' ') + 1)) }; };

const FRACTION = { '½': 1 / 2, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 1 / 4, '¾': 3 / 4, '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5, '⅘': 4 / 5, '⅙': 1 / 6, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8 };
const FR = `[${Object.keys(FRACTION).join('')}]`;
export const NUM = `(?:\\d+ ?${FR}|\\d+ \\d+ ?[/⁄] ?\\d+|\\d+ ?[/⁄] ?\\d+|\\d+(?:[.,]\\d+)*|${FR})`;
const TO = `(?: ?(?:-|–|—|~|bis(?: zu)?|to|до) ?| (?:oder|or|или) )`;
export const ABOUT = '(?:ca\\.?|circa|zirka|etwa|ungefähr|rund|gut|about|approx\\.?|approximately|around|около|примерно|прим\\.?|приблизно|приблизительно|орієнтовно|~|≈)';

const WITH_FRACTION = rx(`^(\\d+)? ?(${FR})$`);
export function toNumber(text) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  let m = s.match(WITH_FRACTION);
  if (m) return Number(m[1] || 0) + FRACTION[m[2]];
  m = s.match(/^(?:(\d+) )?(\d+) ?[/⁄] ?(\d+)$/);
  if (m) return Number(m[3]) ? Number(m[1] || 0) + Number(m[2]) / Number(m[3]) : 0;
  if (/^[1-9]\d{0,2}(?:[.,]\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, '')); // 1.500 g
  return Number(s.replace(',', '.')) || 0;
}

// [Art, Schreibweisen, Anzeige]. Ohne Anzeige bleibt die Einheit so stehen, wie sie in der Vorlage steht.
// Neben Deutsch, Englisch und Russisch auch die üblichen Wörter aus türkischen, italienischen, französischen, spanischen und polnischen Rezepten
const UNITS = [
  ['g', 'g|gr|gms?|gramm|grams?|gam|grammi|grammes|gramos|gramów', 'g'], ['g', 'г|гр|грамм?(?:а|и|ов|ів)?', 'г'],
  ['kg', 'kg|kilo|kilogramm|kilograms?', 'kg'], ['kg', 'кг|килограмм(?:а|ов)?', 'кг'], ['mg', 'mg', 'mg'],
  ['ml', 'ml|milliliter|millilit(?:er|re)s?', 'ml'], ['ml', 'мл|м[иі]лл?[иі]л[иі]тр(?:а|и|ов|ів)?', 'мл'], ['cl', 'cl', 'cl'], ['dl', 'dl', 'dl'],
  ['l', 'l|liter|lit(?:er|re)s?|litri|litros?|lt|ltr', 'l'], ['l', 'л|л[иі]тр(?:а|и|ов|ів)?', 'л'],
  ['tbsp', 'el|e[sß]{1,2}l(?:öffel)?', 'EL'], ['tbsp', 'tbsps?|tbsns?|tblsps?|tbl?s?|tablespoo?ns?', 'tbsp'], ['tbsp', 'с(?:т(?:ол(?:ов\\p{L}*)?)?)?[./\\\\-]? ?(?:лож\\p{L}*|л)', 'ст. л.'],
  ['tbsp', 'yemek kaşığı|kaşık|yk|cucchiai(?:o)?|cuill[eè]res? à soupe|c\\. ?à ?s|c ?à ?s|càs|cucharadas?|łyż(?:ka|ki|ek)|msk|spsk', 'EL'],
  ['tsp', 'tl|teel|teelöffel|kaffeelöffel', 'TL'], ['tsp', 'tsps?|tspns?|teaspoo?ns?', 'tsp'], ['tsp', 'ч(?:айн\\p{L}*)?[./\\\\-]? ?(?:лож\\p{L}*|л)', 'ч. л.'],
  ['tsp', 'çay kaşığı|tatlı kaşığı|cucchiain[oi]|cuill[eè]res? à café|c\\. ?à ?c|c ?à ?c|càc|cucharaditas?|łyżecz(?:ka|ki|ek)|tsk', 'TL'],
  ['cup', 'cups?'], ['cup', 'große tassen?|kleine tassen?|tassen?|tas'], ['cup', 'стакан(?:а|ов|чик\\p{L}*)?|склянк\\p{L}+|стак|ст'], ['cup', 'su bardağı|çay bardağı|bardak|bicchier[ei]|tazas?|szklan(?:ka|ki|ek)'],
  ['pint', 'pints?|pt'], ['quart', 'quarts?|qts?'], ['gallon', 'gallons?|gal'],
  ['floz', 'fl\\.? ?oz'], ['oz', 'oz|ounces?|unzen?'], ['lb', 'lbs?|pounds?'], ['pfund', 'pfund|pfd'],
  ['pinch', 'prisen?|pinch(?:es)?|щепот\\p{L}*|щеп|щіпк\\p{L}*|дрібк\\p{L}*|tutam|pizzic[oh]i?|pincées?|pizcas?|szczypt[ay]'],
  ['piece', 'nos', 'pcs'], ['piece', 'stücke?|stc?k|st|pcs?|pieces?|шт|штук[аи]?|кус(?:ок|к[аиу]|ков|оч\\p{L}+)|adet|sztuk[ai]?|szt'],
  ['clove', 'zehen?|cloves?|зуб[чц]\\p{L}*|зубк\\p{L}+|зуб|diş|spicch(?:io|i)|gousses?|dientes?|ząb(?:ek|ki|ków)'],
  ['tip', 'msp|messerspitzen?'], ['bunch', 'bdt?', 'Bund'], ['bunch', 'bunde?|haufen|sträuße|strauß|bunch(?:es)?|bushels?|пуч\\p{L}*|demet|mazzett[oi]|bouquets?|manojos?|pęcz\\p{L}+'],
  ['handful', 'handvoll|hand voll|hände voll|hv|handfuls?|горст\\p{L}+|avuç|manciat[ae]|poignées?|puñados?|garść|garści[e]?'],
  ['dash', 'schuss|spritzer|kleckse?|hauch|stich|dash(?:es)?|splash(?:es)?|drizzles?|squeezes?'], ['drop', 'tropfen|drops?|капл\\p{L}+'],
  ['can', 'dosen?|döschen|cans?|tins?|банк\\p{L}*|баноч\\p{L}+|банок|lattin[ae]|puszk[ai]|puszek|kutu'], ['jar', 'gläser|glas|gläschen|gl|jars?|kavanoz|słoik(?:i|ów)?'], ['tub', 'bechers?|tubs?|containers?|cartons?'],
  ['bag', 'tüten?|tütchen|beutel|btl|bags?|toreb(?:ka|ki|ek)|poşet'], ['bottle', 'flaschen?|fläschchen|fl|bottles?|бутыл\\p{L}+|butelk[ai]|butelek|şişe'],
  ['pack', 'p[aä]ckchen|päck(?:le|li|erl)|p(?:c|)kg|pckg|pck|pk|pkts?|packung(?:en)?|pakete?|packs?|packages?|packets?|envelopes?|box(?:es)?|пак|пач\\p{L}*|пакет\\p{L}*|уп|упаков\\p{L}+|bustin[ae]|sachets?|sobres?|opakowani[ea]'],
  ['slice', 'scheiben?|slices?|wedges?|пласт\\p{L}*|ломти\\p{L}+|дол(?:ек|ьк\\p{L}+)|dilim|tranches?|rebanadas?|plast(?:er|ry|rów)'], ['sprig', 'zweige?|sprigs?|веточ\\p{L}+|гілоч\\p{L}+|вет(?:ок|к[аи])?|rametti?|gałązk\\p{L}+'],
  ['stalk', 'stangen?|stg|stängel|stiele?|stalks?|stems?|ribs?|cost[ae]|стеб(?:ель|л\\p{L}+)'], ['stick', 'sticks?|stiks?|палоч\\p{L}+'], ['pod', 'kapseln?|pods?|струч\\p{L}+'], ['leaf', 'blätter|blatt|leaves|leaf|лист(?:а|ов|ьев|ика|иков)?|yaprak|fogl(?:i[aeo]?)|liść|liście|liści'],
  ['ball', 'kugeln?|balls?'], ['corn', 'горошин\\p{L}*'], ['cube', 'würfel|cubes?|kostk[ai]|kostek|küp|кубик\\p{L}*'], ['head', 'köpfe|kopf|heads?|кочан\\p{L}*|вил(?:ок|к[аи])|główk[ai]|główek'], ['bulb', 'knollen?|bulbs?|голов(?:ок|к[аиу])|гол'], ['ladle', 'kellen?|schöpf(?:er|kellen?|löffel)|ladles?|половник\\p{L}*'],
  ['other', 'blöcke|block|blocks|rollen?|riegel|tafeln?|portionen?|filets?|fillets?|streifen|strips?|ringe?n?|rings?|schalen?|schälchen|körbchen|netze?|ecken?|laibe?|röschen|fäden|paar|schnapsgl[aä]s(?:er)?|stamperl|bars?|loa(?:f|ves)|ears?|racks?|knobs?|thumbs?(?:-sized pieces?)?|inch(?:es)?(?: (?:piece|knob|chunk)s?)?|sheets?|logs?|shots?|scoops?|punnets?|bowls?|florets?|strands?|spoo?nfuls?|(?:sprüh|pump)st(?:oß|öße?)|sprays|пшик\\p{L}*|плитк\\p{L}*|зв[её]здоч\\p{L}+|кружк\\p{L}*|кружек|чашк\\p{L}*|чашек|кол(?:ец|ьц\\p{L}+|еч\\p{L}+)|кіл(?:ець|ьц\\p{L}+|еч\\p{L}+)|cm|zentimeter|дес(?:ерт\\p{L}*)?\\.? ?(?:лож\\p{L}*|л)|лож(?:к[аиу]|ек|ечк[аиу]|ечек)'],
];
// Wörter, die auch ohne Zahl eine Menge sind („Prise Salz“ = 1 Prise)
export const ALONE = 'prise|handvoll|bund|schuss|spritzer|messerspitze|pinch|handful|dash|splash|(?:drizzle|squeeze)(?= of )|small bunch|bunch|щепотка|горсть|пучок|щіпка|дрібка|стакан|(?:чайная|столовая|ч\\.|ст\\.) ?ложка';
// „1 kleine Dose Mais“, „2 gehäufte EL Mehl“: Das Wort vor der Einheit wird zum Zusatz. „große Tasse“ ist selbst eine Einheit
const SIZE = 'с горкой|без горки|gestr\\.?|geh\\.?|leicht geh\\.?|level|heaped|heaping|rounded|scant'
  + '|(?:gut |leicht |schwach |sehr )?(?:gehäuft|gestrichen|klein|mittelgroß|groß|gross|gut|voll|dick|dünn|knapp|ordentlich|großzügig)(?:e[nmrs]?)?(?! tasse)'
  + '|mittel(?= )|small|medium|large|big|good|generous|thick|thin|full|(?:маленьк|небольш|больш|средн|крупн|полн|хорош|тонк|толст|велик|невелик|середн|малень?к)[а-яёіїєґ]+';
// Wovon auch „ein“ oder „один“ eine Menge ist. „Ein Stück Heimat“ und „Eine Portion Glück“ sind keine
const ONE_OF = 'päckchen|packung|pck|dose|becher|glas|tasse|esslöffel|teelöffel|el|tl|zweig|zehe|scheibe|stange|würfel|liter|pfund|kilo|flasche|tüte|beutel|kopf|knolle|stück(?= (?:ingwer|butter|käse|speck|sellerie|parmesan))|cup|can|tablespoon|teaspoon|tbsp|tsp|stick|clove|slice|pack|package|jar|pound'
  + '|стакан|кружка|банк[ау]|пачк[ау]|пакет(?:ик)?|(?:столов|чайн)(?:ая|ую) ложк[ау]|зубчик|веточк[ау]|кусоч?е?к|литр|килограмм';
const PLURAL = '(?:\\.|\\((?:n|en|e|r|er|s|es)\\)|/n|/e)?';
// „\p{L}“ steht hier nur hinter kyrillischen Wortanfängen. Die kleine Gruppe ist beim ersten Mal um ein Vielfaches schneller
const cyrillic = (words) => words.replace(/\\p\{L\}/g, '[а-яёіїєґ]');
export const UNIT = byLetter(cyrillic(UNITS.map(([, words]) => words).join('|')));
const UNIT_AT = rx(`^ ?(?:(${SIZE}) ?)?(${UNIT})${PLURAL}(?=$|[^\\p{L}\\p{N}])(?:,? ?(?:\\((${SIZE})\\)|(${SIZE}))(?= ))?`, 'iu');
const GLUED = /^ ?(?:(EL|TL|ML)(?=\p{Lu})|(ml|k?g|l|мл|к?г)(?=\p{Lu}\p{Ll}))/u; // „2 ELTomatenmark“, „250 mlWasser“
const MEASURED = /^(?:m?g|kg|[mcd]?l|tbsp|tsp|cup|oz|lb|floz|pfund)$/; // Daneben ist eine zweite Angabe nur umgerechnet
const UNIT_TESTS = UNITS.map(([id, words, label]) => [id, rx(`^(?:${cyrillic(words)})$`, 'iu'), label]);
const LEAD = rx(`^(${ABOUT} ?)?(${NUM})(?:${TO}(${NUM}))?(?: ?[x×](?= |\\p{L}))?(?![\\d°%]|:\\d|[.,]\\d)(.*)$`, 'iu');
// „Mehl 500 g“, „Mука – 5 EL (gestrichen), 2 EL zum Bestäuben“, „Butter: 100 g oder Margarine“
const STATE = '(?:[СC][0-3]|(?:größe |gr\\.? ?)?[SMLX]{1,2}(?!\\p{L})|\\p{L}*ge\\p{L}{2,}(?:en|t)|weich|zimmerwarm|lauwarm|warm|kalt|frisch|fein|grob|roh|trocken|reif|flüssig|mehlig\\p{L}*|festkochend|fresh|soft|cold|frozen|(?:от|с)варить|(?:об|по)жарить|нарезать|порезать|натереть|измельчить|растопить|размягчить|просеять|\\p{L}{3,}(?:ed|ая|ый|ий|ое|ее|ые|ие|ой))';
const SORT = rx(/^(?:[СC][0-3]|[Gg]r(?:öße|\.)?|[SMLX]{1,2})(?!\p{L})/u); // „Яйцо 1 шт. С1“, „Eier 2 Stück Größe M“
const TAIL = when(rx(/\p{L}.*[\d½⅓⅔¼¾⅛]/u), `^(?<name>.*?\\p{L}.*?)(?: ?[—–:=-]+ ?| )(?<about>${ABOUT} ?)?(?<a>${NUM})(?:${TO}(?<b>${NUM}))? ?(?:(?<big>${SIZE}) )?(?<unit>${UNIT})?${PLURAL}(?:,? (?<size>(?:${SIZE})(?: размера)?))?(?: ?\\((?<inside>[^()]{2,80})\\))?(?:,(?!\\d) ?(?<note>.{3,70})| (?:[–-] )?(?<more>(?:oder|or|или|або|für|for|для)(?!\\p{L}).{2,70}|(?:zum|zur) \\p{Lu}.{2,50}|(?:в|на) (?:тест|панир|соус|жарк|посып|смаз|начин|крем|глаз|подач|форм).{0,60}|\\d+(?:[.,]\\d+)? ?%.{0,20}|\\+ ?.{2,60}| ?(?<state>${STATE}(?: (?:(?:und|and|и|та) )?\\p{L}+){0,3}))| ?[(=].*)?$`, 'iu');
// „Лук — половинка“, „Zwiebel - eine halbe“
const TAIL_HALF = rx(/^(.*?\p{L}.*?) ?[—–:-] ?(?:половин(?:к)?[ау]|(?:eine? )?halbe[rs]?|(?:die )?hälfte|half)$/iu);
// „Dose Mais“, „Becher Sahne“, „Банка кукурузы“, „Кукуруза — баночка“: ohne Zahl ist es eine
const PACK = 'dose|packung|päckchen|becher|glas|tasse|zehe|scheibe|stange|tüte|beutel|flasche|kugel|block|банка|баночка|пачка|зубчик|пакетик|упаковка|веточка|ломтик|головка|стебель|штука';
const ONE_PACK = rx(`^(${PACK}) (\\p{L}[\\p{L}-]+(?: \\p{L}[\\p{L}-]+)?)$`, 'iu');
// „Eier 3“, „яйцо 1“: nur bei Zutaten, die man zählt, denn „Tag 3“ und „Teil 2“ sehen genauso aus
export const COUNTABLE = 'ei(?:er|gelbe?|weiße?)?|eggs?|zwiebeln?|onions?|knoblauchzehen?|möhren?|karotten?|carrots?|tomaten?|tomato(?:es)?|kartoffeln?|potato(?:es)?|zitronen?|lemons?|limetten?|limes?|äpfel|apfel|apples?|bananen?|bananas?|avocados?|gurken?|zucchini|auberginen?|яйц[оа]|желток|желтка|луковиц[аы]|лук|морков(?:ь|ки|ка)|картофел(?:ь|ин\\p{L}*)|картошк[аи]|помидор(?:ы|а|ов)?|огур(?:ец|ц\\p{L}+)|лимон(?:а|ов)?|яблок[ои]?|банан(?:а|ы|ов)?|cucumbers?|(?:bell )?peppers?|garlic cloves?|shallots?|oranges?|paprikas?|paprikaschoten?|knoblauchzehen?|schalotten?';
const COUNTED = rx(`^((?:\\p{L}+ )?(?:${COUNTABLE})) (\\d{1,2})$`, 'iu');
const TAIL_PACK = when(lastWord(PACK), `^(.*?\\p{L}.*?) ?[—–:-] ?(?:1 |eine? )?(${PACK})$`, 'iu');
const TAIL_WORD = when(lastWord(`${ALONE}|ложка`), `^(?!(?:eine?[nmrs]?|an?|gute?|good|большая) )(.*?\\p{L}[\\p{L}).%]*)(?: ?[—–:-] ?| )(?:1 |eine? )?(${ALONE})$`, 'iu'); // „Соль — щепотка“, „Salz eine Prise“
const OTHER_UNIT = when(/^ ?[/=(][^)]*[\d½⅓⅔¼¾⅛]/, `^ ?(?:/|=|(?=\\()) ?\\(?(?:${ABOUT} ?)?(${NUM}) ?(${UNIT})(?!\\p{L})(?:[^()]{0,40}\\))?`, 'iu');
// „2x 250 g Hähnchenbrust“, „1 x 400 g Dose Tomaten“: Anzahl mal Größe, die Größe wird zum Zusatz
const PACKED = when(rx(/^ ?(?:\p{L}+\.? ?|[~≈] ?)?[\d½⅓⅔¼¾⅛]/u), `^ ?(${ABOUT} ?)?(${NUM} ?-?(?:g|gr|kg|ml|cl|l|oz|lbs?|г|гр|мл|кг)(?: ?[/(] ?${NUM} ?(?:${UNIT})\\)?)?)[ -](?=\\p{L})`, 'iu');
const PLUS = when(/^ ?\+/, `^ ?(\\+ ?${NUM} ?(?:${UNIT})\\.?)(?= )`, 'iu'); // „200 ml + 2 EL Milch“
const EACH = when(/^ ?(?:à|á|je|zu je)/i, `^ ?(?:à|á|je|zu je) ?(?:ca\\.? ?)?${NUM} ?(?:${UNIT})(?!\\p{L})`, 'iu');
const IN_METRIC = when(/\)$/, `^([^()]*\\p{L}[^()]*?(?: \\([^()]*\\))?),? ?\\((${ABOUT} ?)?(${NUM}) ?(g|gr|grams?|kg|ml|l)(?!\\p{L})(?:[,;] ?([^()]+))?\\)$`, 'iu');
const KIND_FIRST = when(rx(/^\p{Ll}[\p{L} ]+ \d.*\p{Lu}/u), `^(\\p{Ll}[\\p{L} ]{2,30}) (${NUM} ?(?:${UNIT}) \\p{Lu}.+)$`, 'u'); // „вырезка 500 грамм Свинина“
const YEAR = /^(?:19|20)\d\d$/;
const SECOND = when(/^ ?(?:[-–—~]|bis|to|до|oder|or|или)/i, `^${TO}(${NUM}) ?(${UNIT})(?=$|[^\\p{L}])`, 'iu');
// „400 g or 1 large block of tofu“, „120 g oder 1 Tasse Erbsen“: dieselbe Zutat, nur anders gemessen
const OR_AS = when(/^ (?:oder|or|или|або|bzw)/i, `^ ((?:oder|or|или|або|bzw\\.?) (?:${ABOUT} ?)?${NUM}(?: (?:${SIZE}))?(?: ?(?:${UNIT})${PLURAL}(?=[^\\p{L}]))?) (?:of )?(?=\\p{L}{3})`, 'iu');
const HEAD_WORD = rx(`^(?:(?:eine?[nmrs]?|an?) )?(?:(${SIZE}) )?(${ALONE}) (?:of )?(?=\\p{L})(.+)$`, 'iu');
// „творог (250 г)“, „Mehl (ca. 500 g, gesiebt)“
const TAIL_INSIDE = when(/\([^()]*[\d½⅓⅔¼¾⅛][^()]*\)$/, `^([^()\\d]{2,60}?) ?\\( ?(${ABOUT} ?)?(${NUM})(?:${TO}(${NUM}))? ?(${UNIT})${PLURAL}(?:[ ,;+](.*))?\\)$`, 'iu');
// „Zwiebeln - 2 große“, „Eggs: 2 large“
// „Eier (2)“, „Zwiebeln (2 große)“, „Red Onion (½)“
const COUNT_INSIDE = when(/[\d½⅓⅔¼¾][^()]{0,12}\)$/, `^(?!.*(?:kommentar|comment|bewertung|review|rezept|recipe|schritt|step|teil|part|bild|foto|photo|seite|page|video|antwort|repl|like|portion|serving|person|отзыв|комментар|рецепт|шаг|част|порци|персон|приготов))(?!\\P{L}*(?:\\p{L}+\\P{L}+){5})([^()\\d]*\\p{L}[^()\\d]*?) ?\\((${ABOUT} ?)?(\\d{1,2}(?:[.,]\\d)?|${FR})(?:${TO}(\\d{1,2}))?(?: (${SIZE}|(?:mittler|reif|ganz)(?:e[nmrs]?)?|mittel|ripe|whole))?\\)$`, 'iu');
const TAIL_SIZE = when(/\d/, `^(?!portion|person|serv|порци|(?:tag|teil|schritt|step|day|part|seite|page|stufe|level|platz|kapitel|folge|version|typ|type|шаг|часть|день)(?!\\p{L}))(.*?\\p{L}(?:.*?[\\p{L})%])?)(?: ?[—–:-] ?| )(${ABOUT} ?)?(${NUM})(?:${TO}(${NUM}))? ((?:${SIZE}|(?:mittler|reif|ganz)(?:e[nmrs]?)?|mittel|ripe|whole))$`, 'iu');
const TAIL_NOUN = when(rx(/\d \p{L}+(?: \p{L}+)?$/u), `^([^\\d(),]*\\p{L}) ?[—–:-] ?(${NUM})(?:${TO}(${NUM}))? (?:(${SIZE}) )?(\\p{L}{4,})$`, 'iu');
// „Saft 1/2 Zitrone“, „Juice of 1/2 lime“, „сок 1/2 лимона“
const PEEL = '(?:saft|abrieb|schale|zesten?|juice|zest|сок|цедра)';
const PART_OF = when(/saft|abrieb|schale|zest|juice|сок|цедр/i, `^((?:(?:frisch|abgerieben|fein|grated|fresh)\\p{L}* )?${PEEL}(?: (?:und|u\\.|and|и|&|\\+) ${PEEL})?(?= (?:eine[rs] )?${NUM}| (?:von|of|from) )|\\p{L}+${PEEL}(?= von )|\\p{L}+ ${PEEL}(?= (?:of|from) )) (?:(?:von|of|from) )?(?:eine[rs] )?(${ABOUT} ?)?(${NUM})(?:${TO}(${NUM}))? (?!(?:${UNIT})${PLURAL}(?:$|[^\\p{L}]))(\\p{L}.*)$`, 'iu');
// „je 1 TL Salz und Pfeffer“, „max. 3 EL Milch“, „evtl. 1 EL Wasser“, „knapp 200 ml Milch“
const AHEAD = rx(`^(je(?:weils)?|zusätzlich|mindestens|mind\\.?|sowie(?: je)?|maximal|max\\.?|höchstens|bis zu|knapp|wer (?:mag|möchte|will)|wenn du magst|evtl\\.?|eventuell|ggf\\.?|optional|up to|at least|just under|по|до|ещё|еще)(?::| ) ?(?=${NUM})`, 'iu');
// „kleine Dose“ → „klein“, „gute Prise“ → „reichlich“
const plain = (word) => {
  const w = word.toLowerCase().replace(/^((?:.* )?(?:gehäuft|gestrichen|klein|groß|gross|gut|voll|dick|dünn|knapp|ordentlich|zügig|reif|ganz|mittler|mittelgroß|großzügig))e[nmrs]?$/u, '$1');
  return { gut: 'reichlich', ordentlich: 'reichlich', good: 'generous', mittler: 'mittelgroß', mittel: 'mittelgroß' }[w] || w;
};
const NO_FOOD = rx(/^[ .]{0,2}(?:(?:порци\p{L}*|персон\p{L}*|portion(?:en)?|servings?|person(?:en)?) ?(?:$|=)|(?:ème|eme|th|nd|rd|[-‑]?(?:й|я|е|го))(?!\p{L})|bild(?:er)?(?!\p{L})|fotos?(?!\p{L})|photos?(?!\p{L})|videos?(?!\p{L})|likes?(?!\p{L})|views?(?!\p{L})|follower|applaus|stern(?:e|en)?(?!\p{L})|stars?(?!\p{L}| ?anis)|mins?(?!\p{L})|minut(?!en-?steak)|std|stund|sek|h(?!\p{L})|hours?|hrs?|days?|tage?n?(?!\p{L})|woche|grad(?!\p{L})|degrees?|°|[cf](?!\p{L})|k?cal|kj|uhr|%|mal(?!\p{L})|monate?n?(?!\p{L})|jahre?n?(?!\p{L})|zahlen|produkte|artikel|ausgaben|personen|portion|persons?|people|serving|zutaten|ingredients|rezepte?(?!\p{L})|recipes?|kommentar|comments?(?!\p{L})|мин|час|ч\.? ?(?=\d)|град|порци|ккал|персон|комментар|шаг|(?:dk|dakika|saat|derece|or[ae]|heures?|horas?|gradi|godz)(?!\p{L})|kişi|person[ea]|racion|osób|porcj|(?:jan|feb|mar|apr|jun|jul|aug|sept?|o[ck]t|nov|de[cz])(?:\.|$| \d{4})|januar|februar|märz|april|juni|juli|august|september|oktober|november|dezember|январ|феврал|марта|апрел|мая(?!\p{L})|июн|июл|сентябр|октябр|ноябр|декабр|€|\$|£|eur(?!\p{L})|euro(?!\p{L})|руб|\p{L}{3,}\.? (?:de )?(?:19|20)\d\d(?!\d| ?(?:g|gr|ml|г|мл)(?!\p{L})))/iu);
// „Salz nach Geschmack“, „Соль — по вкусу“, „Sale q.b.“
const TASTY = /geschmack|belieben|bedarf|wunsch|gusto|taste|needed|сколько|необходимост|вкусу|желанию|немного|чуть-чуть|смаком|бажанням|кончике|q\. ?b|basta|piacere|volonté|smaku/i;
const TASTE = rx(/^(.*?\p{L}.*?)[\s,—–:-]+\(?((?:nach|bei) (?:geschmack|belieben|bedarf|wunsch|gusto)|to taste|as needed|по вкусу|по желанию|п(?:о|ри) необходимости|за смаком|за бажанням|на кончике ножа|немного|чуть-чуть|сколько (?:понадобится|потребуется|нужно|уйд[её]т|возьм[её]т(?: тесто)?)|q\. ?b\.?|quanto basta|a piacere|al gusto|à volonté|do smaku)\)?(?: ?\((.*)\))?$/iu);
// auch „optional: ein paar Tropfen Vanillearoma“
const LOOSE = rx(/^((?:(?:evtl\.?|eventuell|optional|ggf\.?|gegebenenfalls)(?: ?[:–-])? )?(?:etwas(?: mehr)?|ein wenig|(?:ein )?bisschen(?: mehr)?|(?:(?:ein )?paar|einige|wenige|a few)(?: (?:tropfen|spritzer|blätt(?:er|chen)|zweige|stängel|stiele|scheiben|würfel|kugeln|(?:drops|sprigs|leaves|slices)(?: of)?))?|some|a little|немного|чуть-чуть|трохи)|nach geschmack|to taste|по вкусу|сколько понадобит(?:ь)?ся|evtl\.?|eventuell|ggf\.?|gegebenenfalls|optional|(?:nach|bei) bedarf(?: etwas)?|по желанию|п(?:о|ри) необходимости)(?: ?[:–-])?\s+(?=\p{L})/iu);
const looseNote = (s) => s.charAt(0).toLowerCase() + s.slice(1).replace(/:$/, '').replace(/ ?[:–-] /g, ', ').replace(/ of$/i, '');
// „Zum Bestreichen 1 Eigelb“, „Для смазывания один желток“: Der Zweck wird zum Zusatz
const FOR_WHAT = rx(/^((?:zum|zur|für (?:die|den|das)|for(?: the)?|для) \p{L}{3,})(?: ?[:–-] ?| )(?=[\p{L}\d½¼¾⅓⅔])(.+)$/iu);

// „Esslöffel“ → { id: 'tbsp', unit: 'EL' }. Unbekannte Einheiten behalten ihre Schreibweise und haben keine id.
// „1 pck“, „1 prise“, „2 zehen“: deutsche Einheiten groß
const GERMAN_UNIT = /^(?:msp|pck|pk|pckg|stc?k|bd|stg|btl|pkte?|prisen?|zehen?|dosen?|packung(?:en)?|päckchen|becher|tassen?|gl[aä]s(?:er)?|bund|scheiben?|stück(?:e|chen)?|stangen?|stängel|handvoll|tüten?|beutel|flaschen?|würfel|blatt|blätter|zweige?|kugeln?|köpfe|kopf|knollen?|messerspitzen?|tropfen|spritzer|schuss|schalen?|kellen?|rollen?|tafeln?|tuben?|liter|gramm)$/;
export function unitOf(word) {
  const w = String(word ?? '').trim().replace(/\.$/, '');
  const hit = UNIT_TESTS.find(([, re]) => re.test(w));
  if (!hit) return { id: '', unit: String(word ?? '').trim() };
  if (hit[2]) return { id: hit[0], unit: hit[2] };
  if (/^ст$/i.test(w)) return { id: hit[0], unit: 'стак.' };
  if (w.length > 2 && /\p{L}/u.test(w) && w === w.toUpperCase()) return unitOf(/[А-ЯЁ]/.test(w) || /^(?:lbs?|oz|pcs|pints?|quarts?)$/i.test(w) || Object.values(NAMES.en).includes(w.toLowerCase().replace(/s$/, '')) ? w.toLowerCase() : w.charAt(0) + w.slice(1).toLowerCase()); // „1 PACKUNG“
  const shown = GERMAN_UNIT.test(w) ? w.charAt(0).toUpperCase() + w.slice(1) : /^[А-ЯЁ][а-яё]/.test(w) ? w.toLowerCase() : w;
  return { id: hit[0], unit: /^(?:msp|pck|pk|pckg|pkg|stc?k|st|шт|зубч?|стак|ст|щепот|десерт\.л|pkte?|btl|fl|gl|tas|bd|stg|qt|gal|пак|пач|пуч|гол|щеп|уп)$/i.test(w) ? `${shown}.` : shown };
}

// Schreibweise der Grundeinheiten in der Sprache der App
const LABELS = {
  de: { g: 'g', kg: 'kg', mg: 'mg', ml: 'ml', cl: 'cl', dl: 'dl', l: 'l', tbsp: 'EL', tsp: 'TL' },
  en: { g: 'g', kg: 'kg', mg: 'mg', ml: 'ml', cl: 'cl', dl: 'dl', l: 'l', tbsp: 'tbsp', tsp: 'tsp' },
  ru: { g: 'г', kg: 'кг', mg: 'мг', ml: 'мл', cl: 'cl', dl: 'dl', l: 'л', tbsp: 'ст. л.', tsp: 'ч. л.' },
  pl: { g: 'g', kg: 'kg', mg: 'mg', ml: 'ml', cl: 'cl', dl: 'dl', l: 'l', tbsp: 'łyżka', tsp: 'łyżeczka' },
  tr: { g: 'g', kg: 'kg', mg: 'mg', ml: 'ml', cl: 'cl', dl: 'dl', l: 'l', tbsp: 'yemek kaşığı', tsp: 'çay kaşığı' },
};
export const unitLabel = (id, lang) => (LABELS[lang] || LABELS.de)[id] || '';
// Die übrigen Einheiten, wenn eine fremdsprachige Vorlage übersetzt wird
const NAMES = {
  de: { cup: 'Tasse', pinch: 'Prise', piece: 'Stück', clove: 'Zehe', tip: 'Msp.', bunch: 'Bund', handful: 'Handvoll', dash: 'Spritzer', drop: 'Tropfen', can: 'Dose', jar: 'Glas', tub: 'Becher', bag: 'Beutel', bottle: 'Flasche', pack: 'Packung', slice: 'Scheibe', sprig: 'Zweig', stalk: 'Stange', leaf: 'Blatt', ball: 'Kugel', cube: 'Würfel', head: 'Kopf', bulb: 'Knolle', ladle: 'Kelle' },
  en: { cup: 'cup', pinch: 'pinch', piece: 'piece', clove: 'clove', bunch: 'bunch', handful: 'handful', dash: 'dash', drop: 'drop', can: 'can', jar: 'jar', tub: 'tub', bag: 'bag', bottle: 'bottle', pack: 'pack', slice: 'slice', sprig: 'sprig', stalk: 'stalk', leaf: 'leaf', ball: 'ball', cube: 'cube', head: 'head', bulb: 'bulb', ladle: 'ladle', pfund: 'pound' },
  ru: { cup: 'стакан', pinch: 'щепотка', piece: 'шт.', clove: 'зубчик', bunch: 'пучок', handful: 'горсть', drop: 'капля', can: 'банка', jar: 'банка', bag: 'пакет', bottle: 'бутылка', pack: 'упаковка', slice: 'ломтик', sprig: 'веточка', stalk: 'стебель', leaf: 'лист', cube: 'кубик', head: 'кочан' },
  pl: { cup: 'szklanka', pinch: 'szczypta', piece: 'szt.', clove: 'ząbek', tip: 'szczypta', bunch: 'pęczek', handful: 'garść', dash: 'odrobina', drop: 'kropla', can: 'puszka', jar: 'słoik', tub: 'kubek', bag: 'torebka', bottle: 'butelka', pack: 'opakowanie', slice: 'plaster', sprig: 'gałązka', stalk: 'łodyga', leaf: 'liść', ball: 'kulka', cube: 'kostka', head: 'główka', bulb: 'główka', ladle: 'chochla' },
  tr: { cup: 'su bardağı', pinch: 'tutam', piece: 'adet', clove: 'diş', tip: 'tutam', bunch: 'demet', handful: 'avuç', dash: 'damla', drop: 'damla', can: 'kutu', jar: 'kavanoz', tub: 'kase', bag: 'poşet', bottle: 'şişe', pack: 'paket', slice: 'dilim', sprig: 'dal', stalk: 'sap', leaf: 'yaprak', ball: 'top', cube: 'küp', head: 'baş', bulb: 'baş', ladle: 'kepçe' },
};
// „2 Zehen“, „½ Dose“, „5 зубчиков“: Die Einheit richtet sich nach der Menge, auch nach dem Umrechnen auf andere Portionen
const FORMS = [
  ...'Zehe:n Knoblauchzehe:n Tasse:n Dose:n Prise:n Scheibe:n Stange:n Flasche:n Knolle:n Tüte:n Rolle:n Kelle:n Kugel:n Tafel:n Packung:en Portion:en Zweig:e Glas:Gläser Kopf:Köpfe Blatt:Blätter'.split(' '),
  ...'clove:s cup:s can:s slice:s sprig:s piece:s pack:s jar:s bottle:s stick:s head:s stalk:s handful:s bunch:es pinch:es'.split(' '),
].map((x) => x.split(':')).map(([one, end]) => [one, /^\p{Lu}/u.test(end) ? end : one + end]);
const FORMS_RU = 'зубчик:зубчика:зубчиков стакан:стакана:стаканов щепотка:щепотки:щепоток банка:банки:банок пучок:пучка:пучков пакет:пакета:пакетов веточка:веточки:веточек ломтик:ломтика:ломтиков горсть:горсти:горстей лист:листа:листов'.split(' ').map((x) => x.split(':'));
// Polnisch: eine łyżka, zwei łyżki, fünf łyżek, anderthalb łyżki
const FORMS_PL = 'łyżka:łyżki:łyżek łyżeczka:łyżeczki:łyżeczek szklanka:szklanki:szklanek szczypta:szczypty:szczypt ząbek:ząbki:ząbków pęczek:pęczki:pęczków garść:garście:garści puszka:puszki:puszek słoik:słoiki:słoików kubek:kubki:kubków torebka:torebki:torebek butelka:butelki:butelek opakowanie:opakowania:opakowań plaster:plastry:plastrów gałązka:gałązki:gałązek liść:liście:liści kulka:kulki:kulek kostka:kostki:kostek główka:główki:główek'.split(' ').map((x) => x.split(':'));
export function unitText(unit, n) {
  const pl = FORMS_PL.find((x) => x.includes(unit));
  if (pl && n > 0) return pl[n === 1 ? 0 : !Number.isInteger(n) || (n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14)) ? 1 : 2];
  const forms = [...FORMS, ...FORMS_RU].find((x) => x.includes(unit));
  if (!forms || !(n > 0)) return unit || '';
  if (forms.length === 2) return forms[n > 1 ? 1 : 0];
  const [ten, hundred] = [n % 10, n % 100];
  return forms[n === 1 || (Number.isInteger(n) && ten === 1 && hundred !== 11) ? 0 : !Number.isInteger(n) || (ten >= 2 && ten <= 4 && !(hundred >= 12 && hundred <= 14)) ? 1 : 2];
}

export const unitName = (id, lang) => unitLabel(id, lang) || (NAMES[lang] || NAMES.de)[id] || '';

// Aufzählungszeichen, Emojis und unsichtbare Zeichen am Anfang gehören nicht zur Zeile
// „1-1/2 cups“ sind anderthalb, kein Bereich
const MIXED = /(^|[^\d/⁄.,])(\d{1,2}) ?[-–] ?(\d ?[/⁄] ?\d)(?![\d/⁄])/g;
const PLUS_HALF = rx(/^([^\p{L}\d]*\d{1,2}) ?(?:[+&]|und |and ) ?(\d ?[/⁄] ?\d(?![\d/⁄])|[½¼¾⅓⅔⅛])/u); // „1 + 1/2 lbs“, „1 & ½ cups“
export const tidy = (s) => String(s ?? '').normalize('NFC').replace(/[\u00ad\u200b-\u200f\u2060-\u2064\ufeff\ufe0f\ufffc\u2800]/g, '').replace(/[\s\u00a0]+/g, ' ').replace(MIXED, '$1$2 $3').replace(PLUS_HALF, '$1 $2').trim();
const SIGNS_AHEAD = rx(`^(?:(?!${FR})[^\\p{L}\\p{N}(„“"'~≈#])+`, 'u');
export const bare = (s) => tidy(s).replace(SIGNS_AHEAD, '').trim();

// „Trockenhefe oder 8 g frische Hefe“
const OR_ELSE = when(rx(/ (?:oder|bzw|or|или|або)(?!\p{L})/iu), `^([^()]*\\p{L}{2}[^()]*?) ((?:oder|bzw\\.?|or|или|або) (?:${ABOUT} ?)?${NUM}(?![\\d.,]).*)$`, 'iu');
// „Schokolade - kann mit 1 TL Vanille verfeinert werden“
const HINT = rx(/^([^()]{3,70}?) [-–—] ((?:kann|können|könnt|kannst|am besten|gerne?|ideal\p{L}*|optional|alternativ|je nach|falls|wenn|ich (?:nehme|habe|verwende)|can be|preferably|i (?:use|used)|можно|лучше|я (?:беру|использую))(?!\p{L}).+)$/iu);
// „Mehl + 2 EL für die Arbeitsfläche“, „Butter + etwas für die Form“
const AND_MORE = when(/ \+/, `^([^()+]*\\p{L}{2}) (\\+ ?(?:(?:etwas|mehr|extra|more)(?!\\p{L})|${NUM} ?(?:${UNIT})\\.?(?= (?:für|zum|zur|for|to|extra|mehr|more|noch|zusätzlich|для|ещ[её]))).*)$`, 'iu');
// „Zwiebel - fein gehackt“, „onion - finely diced“
const DASH_NOTE = when(rx(/ [-–—] \p{L}/u), `^([^()]{2,60}?) [-–—] ((?:(?:sehr|fast|fein|grob|frisch|klein|gut|leicht|dünn|finely|roughly|thinly|freshly|coarsely|мелко|крупно|тонко|очень) )*(?:${STATE}|minced|optional|\\p{L}{3,}(?:ig|isch)|nach \\p{L}+|(?:in|ohne|without|без) \\p{L}.{2,40})(?:(?:,| und| oder| and| or| и| или| in) .{2,40})?)$`, 'iu');
// „500 g Skyr ich hab hier Vanille genommen“, „сыр у меня российский“
const MY_CHOICE = rx(/^([^()]{3,60}?),? ((?:ich (?:habe?|nehme|nutze|verwende|benutze|mag|empfehle)|(?:gibt(?:['’]?s| es)|gekauft) (?:bei|im)|у меня|я (?:беру|брала?|взяла?|использую|использовала?|люблю)|i (?:use|used|prefer|like|love))(?!\p{L}).{2,80})$/iu);
// „1.5 tsp salt or to taste“, „2 EL Honig oder mehr“
const OR_SO = rx(/^([^(),]{2,60}?),? ((?:or|oder|или|або) (?:(?:more|less|mehr|weniger|больше|меньше)(?!\p{L}).{0,40}|to taste|as needed|nach (?:geschmack|belieben|bedarf|wunsch)|по вкусу|за смаком))$/iu);
// „unsweetened coconut, oat, or soy milk“: Erst das letzte Wort sagt, was es ist
const LAST_SAYS = rx(/^(?:[\p{L}-]+ ?,? ){0,3}(?:or|and\/or) (?:[\p{L}-]+ )?(milk|oil|stock|broth|cheese|flour|vinegar|sugar|juice|wine|beans?|meat|cream|yogh?urt|bread|syrup|mince|sausages?)$/iu);
const ONLY_ADJECTIVES = /^(?:(?:boneless|skinless|bone-in|skin-on|fresh|freshly|ripe|large|small|medium|big|dry|dried|unsalted|salted|raw|cooked|uncooked|lean|thick|thin|frozen|chopped|diced|sliced|minced|grated|ground|peeled|shredded|toasted|roasted|plain|whole|full-fat|low-fat|nonfat|low-sodium|unsweetened|sweetened|extra-virgin|organic|firm|soft|softened|melted|cold|warm|hot|heavy|light|dark|white|red|green|yellow|black|sweet|sour|sharp|mild|good-quality) ?)+$/i;
// „Соль, перец“, „Salt, pepper“ und „salz, pfeffer, paprika“ sind mehrere Zutaten in einer Zeile, kein Name mit Zusatz
const SEASON = '(?:(?:schwarz|weiß|gemahlen|frisch|grob|black|white|ground|smoked|sweet|sea|kosher|dried|fresh|чёрн|черн|молот|красн|сладк|копч|душист|бел|морск|свеж|сух|суш)[\\p{L}-]* )*'
  + '(?:\\p{L}*salz|\\p{L}*pfeffer|paprika\\p{L}*|zucker|knoblauch\\p{L}*|zwiebel\\p{L}*|oregano|basilikum|thymian|rosmarin|\\p{L}*kümmel|kurkuma|curry\\p{L}*|chili\\p{L}*|muskat\\p{L}*|zimt|petersilie|dill|schnittlauch|majoran|\\p{L}*öl|essig|senf|gewürze|kräuter'
  + '|salt|pepper|sugar|garlic|onion|basil|thyme|rosemary|cumin|turmeric|chilli|nutmeg|cinnamon|parsley|coriander|cilantro|oil|vinegar|mustard'
  + '|соль|сол[иь]|перец|перца|сахар|паприка|куркума|базилик|тимьян|розмарин|хмели-сунели|чеснок|лук|укроп|петрушка|зелень|кинза|кориандр|корица|сіль|солі|перець|перцю|цукор|часник|цибуля|олія|оцет|кріп|спеції|мускатный орех|лавровый лист|специи|приправы|масло|уксус|карри|чили|ванилин)'
  + '(?: (?:schwarz|gemahlen|edelsüß|rosenscharf|powder|pulver|granulat|flakes|flocken|чёрный|черный|красный|молот\\p{L}+|сушён\\p{L}+|сушен\\p{L}+))*';
export const SEASONS = rx(`^${SEASON}(?:(?: ?[,/] ?| (?:und|and|и|&) )${SEASON})*$`, 'iu');
// „Zwiebel, fein gehackt“ → Name und Zusatz. „gehackte, glatte Petersilie“ und „Salz, Pfeffer, Zimt“ bleiben ganz.
function splitNote(text) {
  const s = text.trim().replace(/^(?:(?:[Oo]f(?: an?| the)?|[Vv]on|di|de|du|des|del|della|dello)\s+|d['’](?=\p{L}))/u, '').replace(/[\s,;]+$/, '');
  const other = OR_ELSE(s);
  if (other) return [other[1].replace(/[\s,;]+$/, ''), other[2]];
  const more = AND_MORE(s) || s.match(HINT) || s.match(OR_SO);
  if (more) return [more[1], more[2]];
  let at = -1;
  for (let i = 1, open = 0; i < s.length && at < 0; i += 1) {
    if (s[i] === '(') open += 1;
    else if (s[i] === ')') open -= 1;
    else if (s[i] === ',' && open <= 0 && !/\d,\d/.test(s.slice(i - 1, i + 2))) at = i;
  }
  // „boneless, skinless chicken thighs, cut into pieces“: Vor dem ersten Komma steht noch keine Zutat
  if (at > 0 && ONLY_ADJECTIVES.test(s.slice(0, at))) { const next = s.slice(at + 1).search(/,(?![^(]*\))/); at = next < 0 ? -1 : at + 1 + next; }
  if (at < 0) return [s, ''];
  const name = s.slice(0, at).trim();
  const note = s.slice(at + 1).trim();
  if (SEASONS.test(note) || name.endsWith('-') || (LAST_SAYS.test(note) && !name.toLowerCase().endsWith(note.match(LAST_SAYS)[1].toLowerCase()))) return [s.replace(/,(?=\p{L})/gu, ', '), ''];
  if (/^(?:für|zum|zur|nach|for|to|для) /iu.test(note)) return [name, note.charAt(0).toLowerCase() + note.slice(1)];
  const one = (x) => x.split(',').every((y) => /^\s*\p{Lu}[\p{L}-]*(?:\s[\p{L}-]+)?\s*$/u.test(y));
  const list = one(s);
  const [, all, aside] = s.match(/^([^()]+?),? ?\((.+)\)$/) || []; // „Salz, Pfeffer (oder ein Pasta-Gewürz)“
  if (!list && all?.includes(',') && one(all)) return [all, aside];
  if (list || (/\p{Lu}\p{L}{2}/u.test(note.replace(/\([^)]*\)?/g, '')) && !/\p{Lu}/u.test(name))) return [s, ''];
  return [name, note];
}

const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, ein: 1, eine: 1, einen: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, один: 1, одна: 1, одно: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5 };
const JUST_AMOUNT = when(/[\d¼-¾⅓-⅞]/, `^(?:${ABOUT} ?)?${NUM}(?:${TO}${NUM})?(?: ?(?:${UNIT})\\.?)?$`);
// Was beim Lesen einer Zutatenzeile stört, kommt weg oder bekommt die übliche Schreibweise: [Muster, Ersatz, kleines Muster vorweg].
// Das dritte steht nur bei den großen Mustern und erspart sie meistens
const SMOOTH = [
  [/@(?=\p{Lu}\p{Ll}+ \p{Lu}\p{Ll})/gu, ''], [/\s*\(?@[\w.]{3,}\)?(?=[\s,]|$)/gu, ''], // „used the @Jamie Oliver paste“, „Schokodrops @shop“
  [rx(/^(?=[^>→➡⇒]*[>→➡⇒])([^()>→➡⇒]*\p{L}{2}[^()>→➡⇒]*?)\s*(?:[-=–—]+>|[→➡⇒])\s*(?=[\p{L}\d½¼¾])([^()]+)$/u), (all, name, more) => (JUST_AMOUNT(more.trim()) ? `${name} - ${more}` : `${name} (${more})`)], // „Rinderschulter -->5 Tage marinieren“
  [rx(`^(\\p{L}[^\\d():]{1,40}?(?: ?[–—:-]+ ?| )${NUM} ?(?:${UNIT})\\.?),? ((?:у меня|я (?:беру|брала?|взяла?|использ\\p{L}+)|ich (?:habe?|nehme|nutze|verwende)|i (?:use|used))(?!\\p{L})[^()]+)$`, 'iu'), '$1 ($2)', / (?:у меня|я|ich|i) /i], // „Сыр - 200 гр. у меня сулугуни“
  [rx(/(\p{L}{2}) ?[~≈] ?(?=\d)/gu), '$1 - ca. '], // „Майонез ~ 100“
  [rx(/(\p{L})\s*[-–—]\s*(\d+) ?б\.?(?= ?\(|$)/iu), '$1 - $2 банка'], // „Вареная сгущенка-1б.(380г)“
  [rx(/([\p{L})]\s*(?:\.{2,}|…+|_{2,}|(?:[·.] ?){3,})|\d\s*(?:\.{3,}|_{3,}))\s*(?=\d)/gu), (all, x) => `${x[0]}${/\d/.test(x[0]) ? ':' : ' -'} `], [rx(`(\\p{L}{4})\\.(?=${NUM} ?(?:${UNIT})(?!\\p{L}))`, 'iu'), '$1 - ', /\D\.[\d¼-¾⅓-⅞]/], // „Мука ........ 1 кг“
  [rx(/(\p{L}{2})&(?= \p{L})/gu), '$1 &'], [rx(/(\p{L}{3})&(?=\p{L}{3})/gu), '$1 & '], // „Salz& Pfeffer“, „Salz&Pfeffer“
  [/^(\d{1,2})[.,] (\d) (?=стакан|cups?|tassen?|kg|кг)/iu, '$1,$2 '], // „2. 5 стакана“
  [/^\d{1,2}(?:[.)]|\.\)) +(?=\S)/, ''], // „1. Quark — 1 Packung“: Das ist die Nummer der Zeile
  [rx(`^(?:und|sowie|plus|dazu|außerdem|zusätzlich|and|и|а также|плюс) (?=${NUM})`, 'iu'), ''], [rx(/(\p{L}{3}),(?=\p{L}{3})/gu), '$1, '],
  [/\s*[:;=]-?[)D]+$/u, (all, at, s) => ((s.match(/\(/g) || []).length < (s.match(/\)/g) || []).length || /D$/.test(all) ? '' : all)], // „nach Wahl:)“
  [/\[([^[\]]*)\]/g, '($1)'], [rx(/(\p{L}{3})\((?= |\p{L}{4,}|\p{L}{1,3} )/gu), '$1 ('], [/\( +(?=\S)/g, '('], [/(\S) +\)/g, '$1)'], [/^([^()]*(?:\([^()]*\)[^()]*)*)\)$/, '$1'], // „сыр( любой)“
  [rx(`(${NUM}) ?(?:\\+ ?/ ?[-–]|±) ?(?=\\p{L})`, 'gu'), 'ca. $1 '], // „270 +/- g“
  [rx(`^(${NUM})\\+ ?(?=\\p{L})`, 'u'), 'ca. $1 '], // „6+ Zehen“
  [rx(`^(?!\\d{3})(${NUM}(?:${TO}${NUM})?) ?c\\.? (?=[a-z]{3})`), '$1 cup '],
  [rx(`^(${NUM}) ?P\\.? (?=\\p{Lu})`, 'u'), '$1 Päckchen '],
  [rx(`^(${NUM}) (?:T|Ta)\\.? (?=\\p{Lu}\\p{Ll})`, 'u'), '$1 Tasse '], [rx(`^(${NUM}) KL\\.? (?=\\p{L}{3})`, 'u'), '$1 TL '],
  [rx(`^(${NUM}) T\\.? (?=[a-z]{3})`), '$1 tbsp '], [rx(`^(${NUM}) t\\.? (?=[a-z]{3})`), '$1 tsp '], [rx(`^(\\d{1,2}|\\d ${FR}|${FR}|\\d/\\d) C (?=[a-z]{3})`, 'u'), '$1 cup '],
  [rx(`^(${NUM}(?:${TO}${NUM})?) kl\\.? (?=\\p{L}{3})`, 'u'), '$1 kleine '], [rx(`^(${NUM}(?:${TO}${NUM})?) mitt(?:elgr|l)\\.? (?=\\p{L}{3})`, 'u'), '$1 mittelgroße '],
  [rx(`^((?:\\d|1[0-2]|${FR}|\\d/\\d)(?:${TO}\\d{1,2})?) gr\\.? (?=(?:${COUNTABLE}|dosen?|gl[aä]s(?:er)?|bund|becher|packung|köpfe|kopf|stück|scheiben?|knollen?|stangen?)(?!\\p{L}))`, 'iu'), '$1 große '], // „1 gr. Zwiebel“ ist kein Gramm
  [rx(`^(${NUM}) б(?:\\. ?| )(?=\\p{L}{3})`, 'iu'), '$1 банка '], [rx(`^(${NUM}) п(?:\\. ?| )(?=[а-яё]{3})`, 'iu'), '$1 пак. '], // „1 б.шампиньонов“, „1 п ванильного сахара“
  [rx(`^(${NUM}) (?:lg|lrg)\\.? (?=\\p{L}{3})`, 'iu'), '$1 large '], [rx(`^(${NUM}) med\\.? (?=\\p{L}{3})`, 'iu'), '$1 medium '], [rx(`^(${NUM}) sm\\.? (?=\\p{L}{3})`, 'iu'), '$1 small '],
  [rx(/(\d+(?:[.,]\d+)?) ?(?:dkg|dag|deka)(?!\p{L})\.?/iu), (all, n) => `${Math.round(toNumber(n) * 100) / 10} g`], // österreichisch: „10 dag Zucker“
  [rx(/^(\d+) ?-(?=(?:inch|cm)(?!\p{L}))/iu), '$1 '],
  [rx(`(${NUM}(?:${TO}${NUM})? ?(?:${UNIT})\\.?),? (\\d{1,2}(?: ?[-–] ?\\d{1,2})? ?%)$`, 'iu'), '$1 ($2)', /%$/], [/^([^()]*\p{L}) optional$/iu, '$1 (optional)'], [/^(oder|or|или|або): (?=[\p{L}\d])/iu, '$1 '],
  [rx(/^(\p{L}[^\d()]*?) ?[–—:-]? ?(\d+(?:[.,]\d+)?) ?(шт|stk|stück|pcs)\.?,? (\d+ ?(?:г|гр|g|gr|мл|ml|кг|kg))\.?$/iu), '$1 $2 $3 ($4)'],
  [rx(/^paar (?=\p{L})/iu), 'ein paar '], [/^cup (?=\p{Lu})/u, ''], // „Paar Tropfen Zitronensaft“, „cup Tong Ho“
  [rx(/^(?:(?:1|one|an?) )?(?:dozen|dutzend) (?=\p{L})/iu), '12 '], [rx(/^(?:1 )?десяток (?=\p{L})/iu), '10 '],
  // Zahlwörter nur vor Einheiten und Dingen, die man zählt: „Ein Klassiker aus Omas Küche“ ist keine Zutat
  [rx(`^(?:eine?n? halbe[nrs]?|half an?|a half) (?=(?:(?:${SIZE}) )?(?:${COUNTABLE}|${UNIT})(?!\\p{L}))`, 'iu'), '½ ', /^(?:eine?n? halbe|half an?|a half) ?/i],
  [rx(/(^|[—–:-] ?)пол[- ]?кило(?:грамм\p{L}*)?(?!\p{L})/iu), '$1½ кг'], [rx(/(^|[—–:-] ?)(?:пол[- ]?(?=(?:стакан|литр|чайн|столов|ч\.|ст\.|луков|лимон|банк|пач|пуч|упак|кочан|чашк|огурц|морков|яблок|перц|кабач))|половин[ау] (?=\p{L}))/iu), '$1½ '], [rx(/^полтор[аы] (?=\p{L})/iu), '1½ '], [rx(/^(?:anderthalb|eineinhalb) (?=\p{L})/iu), '1½ '],
  [rx(`^(one|two|three|four|five|six|eine?|einen|zwei|drei|vier|fünf|sechs|один|одна|одно|два|две|три|четыре|пять) (?=(?:(?:${SIZE}) )?(?:${COUNTABLE})(?!\\p{L}))`, 'iu'), (all, w) => `${WORDS[w.toLowerCase()]} `],
  [rx(`^(?:eine?n?|one|an?|од(?:ин|на|ну|но)) (?=(?:(?:${SIZE}) )?(?:${ONE_OF})(?!\\p{L})\\.? \\p{L})`, 'iu'), '1 '], // „Ein Päckchen Vanillezucker“
  [rx(`(^|[—–:-] ?)(two|three|four|five|six|zwei|drei|vier|fünf|sechs|два|две|три|четыре|пять) (?=(?:${UNIT})(?!\\p{L}))`, 'iu'), (all, before, w) => `${before}${WORDS[w.toLowerCase()]} `],
  [rx(/(\d)\.(?=(?:чл|стл|ч\.л|ст\.л)(?!\p{L}))/iu), '$1 '], // „1.чл“
  [rx(`^(\\p{L}[^\\d]{1,40}?)(?: [-–—] ?|[-–—] |[-–—](?=[а-яё]))(?=(?:${ALONE})(?!\\p{L})\\P{L}*$)`, 'iu'), '$1 - ', /[-–—]/], // „Кинза -пучок“
  [rx(/([—–:-]) ?(?=(?:ст|ч)\p{L}*\.? ?ложка(?: (?:с|без) гор|$))/iu), '$1 1 '], // „Сахар — ст. ложка с горкой“
  [rx(`^(${NUM} (?:${UNIT})\\.?) (?:plus|&|and|und) (?=${NUM} (?:${UNIT})\\.? \\p{L})`, 'iu'), '$1 + ', / (?:plus|&|and|und) [\d¼-¾⅓-⅞]/i], // „1 cup plus 2 tbsp flour“
  [rx(`(^|\\s)(${FR}|half|1/2|1/4) an? (?=\\p{L}{3})`, 'iu'), '$1$2 '], // „½ a lemon“
  [/(?:\s*[\u203c\u2049\u2600-\u27bf\u25a0-\u25ff\u2b00-\u2bff\u{1f000}-\u{1faff}])+$/u, ''], // „2 TL Kapern 🛒“
  [rx(/^serve[ds]? (?:with|over|on) (?:an? |some )?(?=\p{L})/iu), ''],
  [/ ?\((?:[^()]{0,40}[\s=≈~])?\d+(?:[.,]\d+)? ?(?:р|руб(?:\.|лей|ля|ль)?|₽|€|euro?)\.?\)/giu, ''], // Preise
  [rx(/(\p{L}{3})\. (?=\([^()]*\)$)/u), '$1 '], // „fresh spinach. (I used frozen)“
  [/ ?[—–-] ?по (?=\d)/iu, ' - '], // „Горчица - по 2 ч. л.“
  [rx(`^(\\d+) (?:und|and|и) (?=${FR}|\\d ?[/⁄] ?\\d)`, 'iu'), '$1 '], // „1 und ½ TL“
  [rx(`^(${NUM} ?(?:cups?|tbsps?|tsps?|tablespoons?|teaspoons?|sticks?|ounces?|oz|lbs?|pounds?)\\.? .*[\\p{L})]),? (\\d+ ?(?:g|gr|grams?|ml))\\.?$`, 'iu'), '$1 ($2)'], // „1/3 cup whipping cream 300g“
  [rx(/(^|[^\d.,])([1-9]\d?)[.,](\d{3}) ?(kg|кг|kilo|l|л|liter|литр\p{L}*)(?!\p{L})/giu), (all, before, a, b, unit) => (b.endsWith('0') ? `${before}${a},${b.slice(0, 2)} ${unit}` : `${before}${Number(a) * 1000 + Number(b)} ${/^k/i.test(unit) ? 'g' : /^к/i.test(unit) ? 'г' : /^l/i.test(unit) ? 'ml' : 'мл'}`)], // „1,500 kg“
  [rx(/(\d+) ?(kg|кг|l|л),? ?(?:und |and |и )?(\d{2,3}) ?(g|gr|gramm|г|гр|грамм|ml|мл)(?!\p{L})\.?/iu), (all, big, a, small, b) => (/^[kк]/i.test(a) === /^[gг]/i.test(b) ? `${big * 1000 + Number(small)} ${b}` : all)], // „1 kg 200 g“
  [rx(/(\d ?[/⁄] ?\d)(?:rd|th|nd|st)(?!\p{L})/giu), '$1'], // „1/3rd cup“
  [rx(/(knoblauch\p{L}*(?: ?[–—:-])? ?\d+) nelke(n?)(?!\p{L})/iu), '$1 Zehe$2'], [/^(\d+) nelke(n?) (?=knoblauch)/iu, '$1 Zehe$2 '], // schlecht übersetzt: „Knoblauch - 3 Nelken“
  [/ ?(?:&|and|und)\/(?:or|oder)$|\s+(?:&|\+|and|und|и)$/iu, ''],
  [rx(/^(?:g|ml) (?=\p{L}{3})/u), ''], // „g Salz“: Die Zahl fehlt schon in der Vorlage
  [rx(/ ?\(-\p{L}{1,3}\)/gu), ''], // „щепотка (-и)“
  [/ \(tt\)$/i, ' to taste'], // „Salt (tt)“
  [/^(\d+) (\d+(?:[.,]\d+)?[ -]?(?:inch|cm|″|"))[ -]?(piece|knob|stück)s?(?: of)? (.+)$/iu, '$1 $3 $4 ($2)'], // „1 2 inch piece ginger“
  [/(?:\s+[-–—]|[\s,;])+$/, ''], [rx(/(\p{L}{3}|[\p{L}\d]\)|(?:^|\s)[EeÖö][il])[.!]+$/u), '$1'], // Punkt am Ende der Zeile
];
const PLUS_MINUS = /(?:\+ ?\/ ?[-–]|±) ?(?=\d)/g; // „+/- 9 g“
// „1 Eigelb / Eigelbe“, „0.5 Zitrone / Zitronen (Saft)“, „2 Dose / Dosen Tomaten“: Einzahl und Mehrzahl stehen nebeneinander
const ONE_MANY = rx(`^(\\P{L}*${NUM}) ?(\\p{L}{2,}) ?/ ?(\\p{L}{2,})(?!\\p{L})`, 'u');
const stemOf = (w) => w.toLowerCase().replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u');
const oneOrMany = (all, n, one, many) => (many.length >= one.length && many.length <= one.length + 3 && stemOf(many).startsWith(stemOf(one).slice(0, Math.max(2, one.length - 1))) ? `${n} ${toNumber(n.match(/[\d½⅓⅔¼¾⅛].*$/u)?.[0] || '') > 1 ? many : one}` : all);
const smooth = (line) => SMOOTH.reduce((s, [re, to, hint]) => (hint && !hint.test(s) ? s : s.replace(re, to)), bare(tidy(line).replace(PLUS_MINUS, 'ca. ')).replace(ONE_MANY, oneOrMany));
const ASIDE_LAST = rx(/^([^()]*\p{L}[^()]*?),? \(((?:[^()]|\([^()]*\))+?)\)(?:,? \(((?:[^()]|\([^()]*\))+)\))?$/u);
// Der Zusatz steht oft schon in Klammern: „Eier, (Größe M)“
const unwrap = (s) => s.replace(/^\(((?:[^()]|\([^()]*\))*)\)(?=$|, )/, '$1').trim();

// „1 Stück, groß Zucchini, groß“: zweimal dasselbe
const once = (note, before) => (before && plain(note.split(/, ?/)[0]) === plain(before.split(', ').pop()) ? note.replace(/^[^,]*,? ?/, '') : note);

// Eine Zutatenzeile: „2–3 EL Öl, kalt“, „500g Mehl“, „Mehl 500 g“, „Соль — ½ ч. л.“. Ohne erkennbare Menge ist amount 0.
const parsed = memo((line) => {
  const s = smooth(line);
  const out = (amount, amountMax, about, u, rest, extra = '') => {
    const said = amount && (DASH_NOTE(rest) || (/(?:^|\s)(?:ich|gibt\S*|gekauft|у|я|i) /iu.test(rest) && rest.match(MY_CHOICE)));
    const also = amount && !said && rest.includes('/') && rest.match(/^([^()/]*\p{L}{3}) ?(?:\(([^()]+)\) ?)?\/ ?(?=[\d½¼¾⅓⅔])([^()]+)$/u);
    if (also) { // „frische Hefe (bei 3 Stunden Gehzeit) / 15 g bei 1 Stunde“, „Zucker / 2 EL Honig“, „Mehl / 500 g flour“
      const other = parseIngredient(also[3]);
      const twin = other.amount === amount && other.id === u.id && /\p{L}{3}/u.test(other.name);
      const own = !twin && /^\p{L}{3}/u.test(other.name) && !/^(?:bei|für|zum|zur|mit|for|with|при|для|на|с)(?!\p{L})/iu.test(other.name);
      const or = /[а-яё]/iu.test(also[3]) ? 'или' : /cups?|tbsp|tsp|oz|lbs?|ounce|pound/i.test(also[3]) ? 'or' : 'oder';
      const base = out(amount, amountMax, about, u, also[1], extra);
      return { ...base, note: [base.note, also[2] && !own && !twin ? `${also[2]} / ${also[3]}` : [also[2], twin ? '' : own ? `${or} ${also[3]}` : also[3]].filter(Boolean).join(', ')].filter(Boolean).join(', ') };
    }
    let [name, note] = said ? [said[1].replace(/^[\s.,:)–—-]+/, ''), said[2]] : splitNote(rest);
    const [, food, aside, second] = (name.endsWith(')') && name.match(ASIDE_LAST)) || []; // „Eier (Größe M)“
    if (food) { name = food; note = [aside, second, unwrap(note)].filter(Boolean).join(', '); }
    const [, thing, weight] = (amount && !u.id && /\d/.test(name) && name.match(/^(\p{L}[^\d()]*?),? ((?:ca\.? ?|etwa |à |je |около |примерно )?\d[\d.,]*(?: ?[-–] ?\d[\d.,]*)? ?(?:kg|gr?|ml|l|кг|гр?|мл))\.?$/iu)) || []; // „1 Hähnchen ca 2,8kg“
    if (thing) { name = thing; note = [weight, note].filter(Boolean).join(', '); }
    return {
      amount: Math.min(amount, amountMax || amount),
      amountMax: amountMax && amountMax !== amount ? Math.max(amount, amountMax) : 0,
      about: !!about, unit: u.unit, id: u.id, name: name.replace(/\s+[-–—:]+$/, '').replace(/(\p{L}{5})\.$/u, '$1'), note: [extra, once(unwrap(note), extra)].filter(Boolean).join(', '),
    };
  };
  // „Ausstecher mit welligem Rand (4–5 cm)“, „Springform (26 cm)“: ein Gerät mit seiner Größe
  const tool = /cm\)$/iu.test(s) && s.match(/^(\p{L}[^()\d]*?) \((\d[\d.,x×–-]* ?cm)\)$/iu);
  if (tool && /ausstech|form(?!\p{L})|blech|ring(?!\p{L})|tülle|spieß|topf|pfanne|schüssel/iu.test(tool[1])) return { amount: 0, amountMax: 0, about: false, unit: '', id: '', name: tool[1], note: tool[2] };
  // „(optional 2 EL Rum)“: Die ganze Zeile steht in Klammern
  const [, inside] = s.match(/^\(((?:[^()]|\([^()]*\))+)\)$/) || [];
  const aside = inside && parseIngredient(inside);
  if (aside?.amount && aside.name) return aside;
  // „мука – 500 г = примерно 4 стакана“: Hinter dem Gleichheitszeichen steht dieselbe Menge noch einmal
  let m = s.includes('=') && s.match(/^((?:[^=()]|\([^()]*\))*\p{L}(?:[^=()]|\([^()]*\))*?) ?= ?([^=]*[\d½⅓⅔¼¾][^=]*)$/u);
  const one = m && parseIngredient(m[1]);
  if (one?.amount && one.unit && /\p{L}{2}/u.test(one.name)) { // „3 л = 3000 г“ ist nur umgerechnet
    const again = MEASURED.test(one.id) && /^(?:[^\p{L}\d]*\p{L}{2,}\.? )?[\d.,\s]+(?:g|kg|ml|l|г|гр|кг|мл|л)[.\s*]*$/iu.test(m[2]);
    return { ...one, note: [one.note, again ? '' : m[2].replace(/[\s*]+$/, '')].filter(Boolean).join(', ') };
  }
  m = s.match(AHEAD);
  if (m) {
    const item = parseIngredient(s.slice(m[0].length));
    const near = /^(?:knapp|just under)$/iu.test(m[1]);
    if (item.amount) return { ...item, about: item.about || near, note: [near ? '' : m[1].toLowerCase().replace(/^по$/, 'каждого'), item.note].filter(Boolean).join(', ') };
  }
  m = s.match(LEAD);
  if (m && !NO_FOOD.test(m[4]) && !(YEAR.test(m[3] || m[2]) && !UNIT_AT.test(m[4]))) { // „2012 …“ ist ein Jahr
    const [, about, a, b, tail] = m;
    let rest = tail;
    let max = b ? toNumber(b) : 0;
    let u = { id: '', unit: '' };
    let extra = '';
    const size = PACKED(rest);
    if (size) { extra = size[2].trim(); rest = ` ${rest.slice(size[0].length)}`; }
    // „2 (400 g) Dosen“: die Klammer steht vor der Einheit
    const inner = rest.match(/^ ?(\([^)]{1,30}\))(?= )/);
    const at = rest.replace(/^ ?\([^)]{1,30}\)(?= )/, '');
    const hit = at.match(UNIT_AT);
    const glued = !hit && rest.match(GLUED);
    if (hit) {
      u = unitOf(hit[2]);
      extra = [plain(hit[1] || hit[3] || hit[4] || ''), extra, inner ? inner[1].slice(1, -1) : ''].filter(Boolean).join(', ');
      rest = at.slice(hit[0].length);
      // „200 g - 300 g“ und die zweite Angabe in anderer Einheit („1½ lbs. (700 g)“, „600g/ 1.2lb“)
      const second = !b && SECOND(rest);
      const [mine, its] = [u.id, second && unitOf(second[2]).id];
      const thousand = (mine === 'g' && its === 'kg') || (mine === 'ml' && its === 'l'); // „500 g bis 1 kg“
      if (second && (mine === its || thousand)) { max = toNumber(second[1]) * (thousand ? 1000 : 1); rest = rest.slice(second[0].length); }
      const as = OR_AS(rest);
      if (as) { extra = [extra, as[1]].filter(Boolean).join(', '); rest = ` ${rest.slice(as[0].length)}`; }
      const kind = rest.match(/^ ?\(([^()\d]{3,40})\)(?= \p{L})/u); // „5 Stück (große) Tomaten“
      if (kind) { extra = [extra, kind[1]].filter(Boolean).join(', '); rest = rest.slice(kind[0].length); }
      const plus = PLUS(rest);
      if (plus) { extra = [extra, plus[1]].filter(Boolean).join(', '); rest = rest.slice(plus[0].length); }
      const each = EACH(rest);
      if (each) { extra = [extra, each[0].trim()].filter(Boolean).join(', '); rest = rest.slice(each[0].length); }
      const other = OTHER_UNIT(rest);
      if (other) {
        const o = unitOf(other[2]);
        rest = rest.slice(other[0].length);
        if (/^(?:g|kg|ml|l)$/.test(o.id) && /^(?:cup|oz|floz|lb)$/.test(u.id)) return out(toNumber(other[1]), 0, about, o, rest, extra);
        if (!MEASURED.test(u.id)) extra = [extra, other[0].replace(/^[\s(/=]+|[\s)]+$/g, '')].filter(Boolean).join(', '); // „1 Dose (400 g) Tomaten“
      }
    } else if (glued) {
      u = unitOf(glued[1] || glued[2]);
      rest = rest.slice(glued[0].length);
    }
    if (hit && !/\p{L}/u.test(rest) && ((u.id === 'other' && !/^(?:cm|zentimeter|inch)/i.test(hit[2])) || /^(?:cloves|ribs?)$/i.test(hit[2]))) return out(toNumber(a), max, about, { id: '', unit: '' }, hit[2], extra);
    const exact = /^(?:cup|oz|floz|lb)$/.test(u.id) && IN_METRIC(rest); // „13 oz coconut milk (400 ml)“
    if (exact) return out(toNumber(exact[3]), 0, exact[2], unitOf(exact[4]), [exact[1], exact[5]].filter(Boolean).join(', '), extra);
    const kilo = /^(?:kg|l)$/.test(u.id);
    const n = (v) => (kilo && v >= 1000 ? v / 1000 : v); // „1,250 kg“ sind keine 1250 kg
    if (/\p{L}/u.test(rest) || u.id) return out(n(toNumber(a)), max ? n(max) : 0, about, u, rest.replace(/^[\s.,:)–—-]+/, ''), extra);
  }
  m = s.match(HEAD_WORD);
  if (m) return out(1, 0, false, unitOf(m[2]), m[3], plain(m[1] || ''));
  m = s.match(ONE_PACK);
  if (m && (/[а-яё]/iu.test(m[1]) || /^\p{Lu}/u.test(m[2]))) return out(1, 0, false, unitOf(m[1]), m[2]);
  m = TAIL_PACK(s);
  if (m) return out(1, 0, false, unitOf(m[2]), m[1]);
  m = s.match(COUNTED);
  if (m) return out(Number(m[2]), 0, false, { id: '', unit: '' }, m[1]);
  m = s.match(TAIL_HALF);
  if (m) return out(0.5, 0, false, { id: '', unit: '' }, m[1]);
  m = PART_OF(s);
  if (m) return out(toNumber(m[3]), m[4] ? toNumber(m[4]) : 0, m[2], { id: '', unit: '' }, m[5], /juice|zest/i.test(m[1]) ? m[1].toLowerCase() : m[1]);
  m = s.length < 90 && TAIL_SIZE(s);
  if (m && !/\d/.test(m[1])) return out(toNumber(m[3]), m[4] ? toNumber(m[4]) : 0, m[2], { id: '', unit: '' }, m[1], plain(m[5]));
  m = s.length < 70 && TAIL_NOUN(s);
  if (m && [3, 4].some((n) => m[1].toLowerCase().split(' ').some((w) => w.length >= n && w.slice(0, n) === m[5].toLowerCase().slice(0, n)))) return out(toNumber(m[2]), m[3] ? toNumber(m[3]) : 0, false, { id: '', unit: '' }, m[1], m[4] ? `${m[4]} ${m[5]}` : '');
  m = TAIL_WORD(s);
  if (m && !/\d.* (?:oder|or|или|або)$|(?:^|\s)[\d½]+ \p{L}+$/iu.test(m[1])) return out(1, 0, false, unitOf(m[2].replace(/^small /i, '')), m[1]);
  m = s.length < 140 && TAIL(s);
  const t = m?.groups;
  if (t && (t.unit || (/[—–:=-] ?(?:ca\. )?\S*$/.test(s) && !YEAR.test(t.b || t.a))) && !/\([^)]*$|^\d+ ?(?:порци|portion|serving|person|персон)|\d ?[x×х]$/iu.test(t.name) && (!/^\p{Lu}/u.test(t.state || '') || SORT.test(t.state))) {
    const u = t.unit ? unitOf(t.unit) : { id: '', unit: '' };
    const also = t.inside && MEASURED.test(u.id) ? parsed(`${t.inside} x`) : null;
    const twice = also?.unit && also.name === 'x'; // „Mehl 250 g (2 cups)“
    const loose = t.name.match(LOOSE);
    return out(toNumber(t.a), t.b ? toNumber(t.b) : 0, t.about, u, loose ? t.name.slice(loose[0].length) : t.name, [loose && looseNote(loose[1]), plain(t.big || t.size || ''), twice ? '' : t.inside, t.note, t.more?.trim()].filter(Boolean).join(', '));
  }
  m = s.length < 90 && KIND_FIRST(s);
  const main = m && parseIngredient(m[2]);
  if (main?.amount) return { ...main, note: [m[1], main.note].filter(Boolean).join(', ') };
  m = s.length < 90 && TAIL_INSIDE(s);
  if (m) return out(toNumber(m[3]), m[4] ? toNumber(m[4]) : 0, m[2], unitOf(m[5]), m[1], (m[6] || '').trim());
  m = s.length < 70 && COUNT_INSIDE(s);
  if (m) return out(toNumber(m[3]), m[4] ? toNumber(m[4]) : 0, m[2], { id: '', unit: '' }, m[1], plain(m[5] || ''));
  m = s.length < 90 && TASTY.test(s) && s.match(TASTE);
  if (m) { // „Salz, Pfeffer nach Geschmack“ bleibt zusammen, „Pfeffer 1 nach Geschmack“ verliert die Zahl
    const name = tidy(m[1].replace(/\s+\d+$/, ''));
    const [, food, aside, second] = (name.endsWith(')') && name.match(ASIDE_LAST)) || [];
    return { ...out(0, 0, false, { id: '', unit: '' }, '', [aside, second, m[2], m[3]].filter(Boolean).join(', ')), name: food || name };
  }
  m = s.length < 90 && s.match(/^(.*?\p{L}[\p{L})]*) ?[—–-] ?((?:для|zum|zur|für|for|to|(?:в|на)(?= \p{L}+ и для)) .*\p{L}.*)$/iu);
  if (m && !/\d/.test(m[1])) return out(0, 0, false, { id: '', unit: '' }, m[1], m[2]);
  m = s.match(FOR_WHAT);
  const meant = m && parseIngredient(m[2]);
  if (meant?.amount || (m && (LOOSE.test(m[2]) || /^[Zz]u[mr] \p{Lu}\p{L}+en \p{Lu}/u.test(s)))) return { ...meant, note: [m[1].charAt(0).toLowerCase() + m[1].slice(1), meant.note].filter(Boolean).join(', ') };
  m = s.match(LOOSE);
  if (m) return out(0, 0, false, { id: '', unit: '' }, s.slice(m[0].length), looseNote(m[1]));
  return out(0, 0, false, { id: '', unit: '' }, s);
});
export const parseIngredient = (line) => ({ ...parsed(line) });

// „300g Nudeln 1 Zwiebel 2-3 EL Öl“ ohne Trennung: vor jeder Menge mit Zutat teilen. Das erste Stück ist der Text davor.
const AMOUNT_HERE = rx(`^(?:${ABOUT} ?)?${NUM}(?:${TO}${NUM})?(?: ?[x×](?= ))? ?`, 'iu');
const UNIT_HERE = rx(`^(?:(?:${SIZE}) ?)?(?:${UNIT})${PLURAL}(?=$|[^\\p{L}\\p{N}])`, 'iu');
// „Typ 630“, „für 9 Brötchen“ und „à 90 g“ sind keine neuen Zutaten
const NO_START = rx(/(?:^|[\s(])(?:type?|t|nr\.?|no\.?|für|for|на|à|á|je|ergibt|makes|schritt|step|tag|day|oder|or|или|або|bzw\.?|alternativ|entspricht|(?:kann|können|könnt|kannst)(?: \p{L}+)? mit)\s$|[/=] ?$/iu);
const FLOUR = /^(?:405|480|550|630|700|812|997|1050|1150|1370|1600|1700|1800)(?!\d)/; // „450g W 550 Mehl“
const LENGTH = rx(/^(?:cm|mm|zentimeter|millimeter|inch(?:es)?|″|")(?!\p{L})/iu); // „in 2 cm große Würfel“
export function splitAmounts(text) {
  const at = [];
  let open = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '(') open += 1;
    else if (text[i] === ')') open = Math.max(0, open - 1);
    if (open || (i && !/[\s),.;:*•]/.test(text[i - 1]))) continue;
    const m = text.slice(i, i + 40).match(AMOUNT_HERE);
    if (!m) continue;
    const before = text.slice(Math.max(0, i - 12), i);
    let rest = text.slice(i + m[0].length, i + m[0].length + 40).replace(/^\([^)]{1,30}\) ?/, ''); // „3 (8 oz) blocks“
    const tin = /[x×] ?$/i.test(m[0]) && rest.match(/^\d+(?:[.,]\d+)? ?(?:[x×] ?\d+ ?)?(?:cm|zentimeter|см)(?!\p{L})/iu); // „30 x 40 cm“
    if (tin) { i += m[0].length + tin[0].length - 1; continue; }
    const inner = /[x×] ?$/i.test(m[0]) && PACKED(rest); // „2 x 400 g Dosen“
    if (inner) { m[0] += inner[0]; rest = text.slice(i + m[0].length, i + m[0].length + 40); }
    if (NO_START.test(before) || (/(?:^|[\s(\d.])[wrd]m?\s$/i.test(before) && FLOUR.test(m[0])) || (LENGTH.test(rest) && /(?:^|\s)(?:in|into|to|auf|на|по)\s$/iu.test(before))) { i += m[0].length - 1; continue; }
    if (!NO_FOOD.test(rest) && (UNIT_HERE.test(rest) || GLUED.test(rest) || /^(?:\p{L}{3}|Ei(?!\p{L}))/u.test(rest))) at.push(i);
    i += m[0].length - 1;
  }
  return [text.slice(0, at[0]), ...at.map((a, k) => text.slice(a, at[k + 1]))].map((x) => x.trim());
}

// Alle Mengen mit Einheit in einer Zeile, auch in Klammern: „1 (28 ounce) can“, „¾ cup (180 ml)“. „2 Dosen à 400 g“ sind auch 800 g
const MEASURE = rx(`(${NUM})(?:${TO}(${NUM}))? ?-?(${UNIT})(?!\\p{L})`, 'giu');
const TIMES = rx(`(?:^|[^\\d.,/⁄])(\\d{1,2}) ?(?:[x×] ?|\\p{L}*\\.? ?(?:à|á|je) ?|\\((?=[^)]{1,20}\\)))(?:ca\\.? ?)?(${NUM}) ?-?(${UNIT})(?!\\p{L})`, 'giu');
export function measuresIn(text) {
  const s = String(text ?? '');
  const several = (/\d ?(?:[x×]|\()|(?:à|á|je) /i.test(s) ? [...s.matchAll(TIMES)] : []).filter((m) => Number(m[1]) > 1).map((m) => ({ amount: Number(m[1]) * toNumber(m[2]), amountMax: 0, about: false, ...unitOf(m[3]) }));
  return [...s.matchAll(MEASURE)].map((m) => {
    const [a, b] = [toNumber(m[1]), m[2] ? toNumber(m[2]) : 0];
    return { amount: Math.min(a, b || a), amountMax: b && b !== a ? Math.max(a, b) : 0, about: false, ...unitOf(m[3]) };
  }).concat(several).filter((x) => x.amount);
}
