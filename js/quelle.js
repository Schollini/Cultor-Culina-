// Eine Rezeptvorlage (Beschreibung, Seitentext, Rezept-Block) in nummerierte Zeilen teilen und hinterher prüfen, ob die KI
// etwas verloren, verändert oder erfunden hat (ohne Oberfläche, darum gut testbar).
import { ABOUT, ALONE, NUM, UNIT, bare, parseIngredient, splitAmounts, tidy, toNumber, unitLabel, unitOf } from './mengen.js';

// ---------- Woran man Überschriften, Anweisungen und Beiwerk erkennt
const WORD = {
  ingr: '(?:koch)?rezept(?: und| &|,) (?:die )?zutaten|zutaten(?:liste|übersicht)?|einkaufsliste|(?:ihr|du) (?:brauchst|braucht|benötigst|benötigt)|(?:das |was )(?:ihr |du )?(?:brauchst|braucht|benötigst|benötigt)(?: (?:ihr|du))?|ingredients?|shopping list|(?:what )?you(?: wi|’|\')?(?:ll)? need|ингредиенты|продукты|(?:вам |нам )?(?:понадобится|потребуется)|malzemeler|ingredienti|ingrédients|ingredientes|składniki',
  step: 'zubereitung(?:sschritte)?|zuberietung|zubereiten|anleitung|(?:und )?so geht(?:’|\')?(?:s| es)?|(?:und )?so wird(?:’|\')?s gemacht|vorgehen(?:sweise)?|(?:arbeits)?schritte|backtag|method|directions?|instructions?|preparation|steps?|how to make(?: it)?|приготовление|(?:способ|процесс|рецепт) приготовления|пошаговый рецепт|как (?:при)?готовить|yapılışı|hazırlanışı|preparazione|procedimento|préparation|étapes|preparación|elaboración|przygotowanie|sposób przygotowania',
  tip: 'tipps?(?: und (?:hinweise|tricks))?|(?:wichtige )?hinweise?|notizen?|notes?|(?:recipe )?tips?|good to know|gut zu wissen|aufbewahrung|haltbarkeit|storage|variationen|varianten|variante|(?:полезные )?советы?|примечани[ея]|на заметку',
  end: 'nährwerte?(?:angaben)?|kalorien|nutrition(?:al)?(?: facts| information)?|пищевая (?:и энергетическая )?ценность|энергетическая ценность|кбжу|(?:das könnte|weitere rezepte|mehr rezepte|ähnliche rezepte|kommentare?|bewertungen|related|you may also|more recipes|comments?|похожие рецепты|комментарии)(?!\\p{L}).{0,40}',
};
const HEADING_RE = Object.entries(WORD).map(([sec, words]) => [sec, new RegExp(`^(?:(?:hier(?: sind| kommen)?|die|das|alle|all|unsere|meine|deine|eure|benötigte|für die|the|your|my) )*(${words})(?!\\p{L})\\s*(.*)$`, 'iu')]);
// „Rezept für 2 Personen:“, „Für 4 Portionen“
const FOR_N = /^(?:(?:mein |das )?rezept |recipe |рецепт )?(?:für|for|на|для) (?:ca\.? ?|etwa )?\d+(?: ?[-–] ?\d+)? ?\p{L}+(?: \p{L}+)?\s*:?$/iu;
// „Für die Kartoffeln brauchst du:“
const NEED = /^(.{0,40}?),? ?(?:brauchst du|braucht ihr|benötigst du|benötigt ihr|you need|нужно|понадобится)\s*:?$/iu;
const PART = /^(?:für|for|для|zum|zur|per|pour|para)\s+(?:den|die|das|dein\p{L}*|euer\p{L}*|the|your|il|la|le|lo|les|el)?\s*\p{L}/iu;
const SERVE = /^(?:zum )?(?:servieren|garnieren|garnitur|dazu|serve|to serve|garnish|для подачи|подавать)(?: mit| with| с)?\s*:?$/iu;
const NO_GROUP = /drucken|speichern|teilen|bewert|newsletter|anzeige|werbung|rezept|portion|person|folg(?:e|t) |instagram|facebook|youtube|musik|kapitel|kontakt|print|save|share|recipe|serving|follow|subscribe|music|chapters|timestamps|contact|connect|disclaimer|links?(?!\p{L})|рецепт|порци|подпис/iu;
const RECIPE_NO = /^(?:rezept|recipe|рецепт)\s*(?:#|nr\.?|№)?\s*(\d{1,2})(?!\d)/iu;

// Kochverben: im Deutschen irgendwo in der Zeile, im Englischen am Satzanfang, im Russischen an der Endung
const DE_VERB = '(?:\\p{L}*(?:backen|kochen|rühren|mischen|schneiden|hacken|braten|garen|kneten|würzen|schlagen|schälen|stellen|geben|gießen|lassen|pürieren|schmelzen|kühlen|dünsten|rösten|grillen|mixen|waschen|füllen|wenden|ziehen|ruhen|heizen|hitzen|panieren|halbieren|vierteln|würfeln|frieren|frittieren|träufeln|wälzen|tauchen|drücken|legen|tropfen|fügen|köcheln|streichen|decken|streuen|marinieren|garnieren|bereiten|lösen|kleinern|raspeln|pressen|quirlen|löschen|reduzieren|weichen|stampfen|nehmen|stechen|schichten|falten|sieben|hobeln|binden|spritzen|quellen|gehen|setzen|tränken|schäumen|fetten|toasten|kommen)|(?:aus|ein|auf|zusammen)?rollen|(?:ver|unter|zusammen|durch)mengen|(?:ab|fein|grob)?reiben|(?:aus|ab)?formen|(?:auf|ver|zer)?teilen|abschmecken|anrichten|servieren|kommt|gib|gebt|gebe|nimm|nehmt|schneide|rühre|mische|backe|koche|brate|würze|stelle|lasse)';
// Enden wie ein Kochverb, sind aber keins („ergeben“, „entdecken“, „mit Gewürzen“, „Schweinebraten“)
const NO_VERB = /(?:er|an|ver|aus|weiter)geben|(?:ver|an)wenden|(?:be|vor|fest|er)stellen|(?:zu|ver|hinter)lassen|(?:teil|zu)nehmen|(?:be|vor|an|will)kommen|(?:be|er|um)ziehen|überlegen|übersetzen|vorschlagen|erfüllen|entdecken|gewürzen|nach(?:kochen|backen)|(?:schweine|sauer|rinder|kalbs|puten|krusten|hack|roll)braten|ge(?:backen|braten|waschen|salzen)|quellen? ?:/giu;
const PASSIVE = /(?:^|[^\p{L}])(?:wird|werden|wurde)(?!\p{L}).*(?:backen|braten|kocht|gegart|rührt|mischt|mengt|schnitten|würzt|schlagen|knetet|formt|rollt|füllt|gossen|geben|gelegt|gestellt|heizt|hitzt|röstet|grillt|hackt|kühlt|schmolzen|streut|strichen|teilt|gehoben|garniert|serviert|püriert)(?!\p{L})/iu;
const EN_VERB = 'bake|cook|mix|stir|chop|cut|fry|boil|serve|blend|roast|add|whisk|knead|heat|season|peel|pour|fold|simmer|chill|coat|dip|press|place|freeze|drain|strain|melt|drizzle|set|divide|slice|dice|mince|toss|spread|brush|grill|steam|marinate|combine|transfer|remove|reduce|sprinkle|top|layer|roll|shape|form|rest|cool|cover|refrigerate|preheat|beat|crack|squeeze|grate|rinse|wash|soak|stuff|wrap|flip|turn|brown|saut[eé]|toast|garnish|spoon|scoop|scramble|bring|let|leave|put|take|return|line|grease|arrange|assemble|make|prepare|cube|crush|dissolve|keep|reserve|discard|finish|deglaze|sear';
const ACTION = new RegExp(`(?:^|[^\\p{L}])${DE_VERB}(?!\\p{L})|^(?:then|now|next|finally|meanwhile|gently|in an? [^,]{3,40}|once [^,]{3,60}|when [^,]{3,60})?,? ?(?:${EN_VERB})(?!\\p{L})|\\p{L}{2,}(?:[аеиоуыюя]те|ьте|ить|ать|ять|еть)(?:сь|ся)?(?!\\p{L})`, 'iu');
// „Öl zum Frittieren“ und „oil for frying“ sind Zutaten, keine Anweisungen
const PURPOSE = /(?:^|[^\p{L}])(?:zum|zur|for|для)\s+(?:das |die |den |the )?\p{L}+/giu;
const isAction = (s) => ACTION.test(s.replace(PURPOSE, ' ').replace(NO_VERB, ' ')) || PASSIVE.test(s);
const TIMED = /\d ?(?:min|std|stund|h(?!\p{L})|sek|hours?|hrs?|°|grad|мин|час|град)/iu;
const NOISE = /^[#@]|https?:\/\/|www\.|guten? appetit|lass(?:t|e)?(?: es)? (?:euch|dir|es)(?: \p{L}+)? schmecken|viel (?:spaß|vergnügen|erfolg)|folg(?:e|t|en) (?:mir|uns|für)|follow (?:me|us|for|along)|abonnier|subscribe|(?:zu |like |nicht |bitte )?liken|(?:für|noch) mehr rezepte|mehr rezepte|speicher\p{L}* (?:dir|euch|das|es|nicht)|unbedingt speichern|kommentar|comment|link in (?:der |meiner |my )?bio|bon appétit|^enjoy\W*$|приятного аппетита|подпис|сохран(?:ите|яй)|^\*?(?:anzeige|werbung)|rabatt|discount|gutschein|buon appetito|afiyet olsun|smacznego/iu;
// „33gC | 14gF | 65gP“
const MACROS = /^\W*\d+(?:[.,]\d+)? ?g ?[A-Z](?:[^\p{L}]+\d+(?:[.,]\d+)? ?g ?[A-Z])+(?!\p{L})/u;
const NUTRIENT = /^\D{0,3}\d+(?:[.,]\d+)? ?(?:g|gr|gramm|kcal|г)? ?(?:k?cal|kj|kalorien|protein|eiweiß|kohlenhydrate|carbs?|kh|fett|fat|ballaststoffe|fiber|белк\p{L}*|жир\p{L}*|углевод\p{L}*|ккал)(?!\p{L})|^(?:kcal|kalorien|protein|eiweiß|kohlenhydrate|carbs?|fett|fat)\s*[:–-]|^.{0,24}\d ?(?:kcal|kj|ккал)(?!\p{L}).{0,12}$/iu;

const ABBR = /(?:^|[^\p{L}])(?:ca|min|std|sek|z|b|bzw|ggf|evtl|etc|inkl|nr|pck|stk|st|gr|geh|gestr|tl|el|msp|d|h|u|o|ä|usw|max|mind|approx|tbsp|tsp|oz|lb|vs|no|мин|ч|ст|л|г|т|д|шт|гр|зуб)$/iu;
const words = (s) => s.split(/\s+/).filter((w) => /\p{L}/u.test(w)).length;
const isSentence = (s) => words(s) >= 12 || (words(s) >= 4 && /[.!?…]\W*$/.test(s) && !(/\.$/.test(s) && ABBR.test(s.slice(0, -1))));
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// Überschrift einer Zeile: { sec: Abschnitt, group: Name der Gruppe, rest: was hinter dem Doppelpunkt steht }
function headingOf(line) {
  const marked = /^##\s/.test(line);
  // „Z U T A T E N“ und Zeichen am Anfang wegnehmen
  const s = bare(line.replace(/^##\s+/, '')).replace(/(^|[^\p{L}])((?:\p{L} ){3,}\p{L})(?!\p{L})/gu, (_, a, b) => a + b.replace(/ /g, ''));
  if (!s) return null;
  for (const [sec, re] of HEADING_RE) {
    const m = s.match(re);
    if (!m) continue;
    const colon = m[2].indexOf(':');
    const cut = colon >= 0 && (colon < 45 || colon === m[2].length - 1);
    const label = (cut ? m[2].slice(0, colon) : m[2]).trim();
    const rest = cut ? bare(m[2].slice(colon + 1)) : '';
    if (sec === 'step' && /^(?:und|&|and|,|\+) (?:zutaten|ingredients)/iu.test(m[2])) return { sec: 'mixed', group: '', rest: '' };
    const shout = m[1] === m[1].toUpperCase() && m[1].length > 4;
    // „Zutaten in eine Schüssel geben“ ist ein Schritt: Hinter dem Wort darf ohne Doppelpunkt kaum etwas stehen
    if (!marked && colon < 0 && !/^\P{L}*$/u.test(label) && !/^(?:[(&/\d]|für |for |для |der |des |und |and )/iu.test(label)) {
      if (!shout && (words(label) > 2 || isAction(label) || /[.!?]$/.test(s))) continue;
      if (shout && words(label) > 3) return { sec, group: '', rest: label };
    }
    if (isSentence(s) && colon < 0) continue;
    const clean = label.replace(/\(.*?\)|[^\p{L}\p{N} &’',/-]/gu, ' ').replace(/\s+/g, ' ').trim();
    const group = sec !== 'ingr' || clean.length > 45 || !/\p{L}/u.test(clean) || /\d/.test(clean) || NO_GROUP.test(clean) || /^(?:und |and |& )/i.test(clean) ? '' : capital(clean);
    return { sec, group, rest };
  }
  if (FOR_N.test(s)) return { sec: 'ingr', group: '', rest: '' };
  if (SERVE.test(s)) return { sec: '', group: capital(s.replace(/\s*:$/, '')), rest: '' };
  const need = s.match(NEED);
  if (need && s.length < 60) return { sec: 'ingr', group: PART.test(need[1]) ? capital(need[1].trim()) : '', rest: '' };
  const name = s.replace(/\s*:\W*$/, '');
  const colon = name !== s;
  if (words(name) > 6 || name.length > 60 || parseIngredient(name).amount || NO_GROUP.test(name) || isSentence(name)) return null;
  if (colon || marked || (PART.test(name) && words(name) <= 5 && !isAction(name))) return { sec: '', group: capital(name), rest: '' };
  return null;
}

// ---------- Vorlage in Zeilen teilen
function sentences(text) {
  const out = [];
  let from = 0;
  for (const m of text.matchAll(/[.!?…]+[)”“"]?(?:\s+(?=[\p{Lu}\d„“"(])|(?=\p{Lu}\p{Ll}))/gu)) {
    const end = m.index + m[0].length;
    const head = text.slice(from, m.index);
    if (m[0][0] === '.' && (ABBR.test(head) || /(?:^|\s)\d+$/.test(head))) continue;
    if (!/\s$/.test(m[0]) && !/\p{Ll}{3}$/u.test(head)) continue; // „mischen.Den Teig“ ja, „Dr.Oetker“ nein
    out.push(text.slice(from, end).trim());
    from = end;
  }
  out.push(text.slice(from).trim());
  return out.filter(Boolean);
}
// „1. … 2. … 3. …“ in einer einzigen Zeile
function numbered(text) {
  const at = [];
  let from = 0;
  for (let n = 1; n <= 40; n += 1) {
    const m = new RegExp(`(?:^|\\s)${n}[.)]\\s+(?=\\S)`).exec(text.slice(from));
    if (!m) break;
    at.push(from + m.index);
    from += m.index + m[0].length;
  }
  if (at.length < 2) return [text];
  return [text.slice(0, at[0]), ...at.map((a, i) => text.slice(a, at[i + 1]))].map((x) => x.trim()).filter(Boolean);
}
// Alles in einer Zeile: vor „INGREDIENTS“, „Zubereitung:“ und Ähnlichem trennen. In kurzen Zeilen nur nach einem Satzende
// oder einer Menge („Für die Zutaten:“ bleibt ganz)
const INLINE_HEAD = new RegExp(`\\s(?=(?:${WORD.ingr}|${WORD.step})(?: [\\p{L}\\d &–-]{0,30})?:)`, 'giu');
const ENDS = new RegExp(`[.!?…)]$|${NUM} ?(?:${UNIT})(?!\\p{L})`, 'iu');
const SHOUTED = /\s(?=(?:ZUTATEN|ZUBEREITUNG|ANLEITUNG|INGREDIENTS|INSTRUCTIONS|DIRECTIONS|METHOD|PREPARATION|ИНГРЕДИЕНТЫ|ПРИГОТОВЛЕНИЕ)\s)/g;
// Dasselbe ohne Doppelpunkt („… Zutaten 500 g Mehl … Zubereitung Den Ofen …“), Gruppen („… Für die Creme: …“) und Emojis,
// die früher einmal am Zeilenanfang standen
const BARE_HEAD = new RegExp(`(^|\\s)(?:((?:Zutaten|Ingredients|Ингредиенты)(?: (?:für|for|на) \\d+(?: ?[-–] ?\\d+)? \\p{L}+)?)\\s+(?=(?:ca\\. ?)?${NUM})|(Zubereitung|Anleitung|Instructions|Directions|Method|Preparation|Приготовление)\\s+(?=[\\p{Lu}\\d]))`, 'gu');
const NOT_A_HEAD = /(?:^|\s)(?:der|die|das|den|dem|des|zur|zum|bei|und|für|vor|nach|mit|von|aus|the|for|and|your|my|with|of)$/iu;
const INLINE_PART = /\s(?=(?:Für|For the|Для) \p{L}[\p{L} -]{2,40}:)/gu;
const ONE_WORD_PART = new RegExp(`\\s(?!(?:Optional|Tipps?|Hinweis|Note|Ergibt|Portion(?:en)?|Menge|Vorbereitung|\\p{L}*(?:[Zz]eit|dauer|temperatur)):)(\\p{Lu}[\\p{L}-]{2,20}:)(?=\\s+(?:ca\\. ?)?${NUM})`, 'gu');
const DASHED = new RegExp(`\\s[-–—*+]\\s+(?=(?:ca\\. ?)?${NUM})`, 'gu');
const EMOJI = '[\\u2600-\\u27bf\\u25a0-\\u25ff\\u2b00-\\u2bff\\u{1f000}-\\u{1faff}]';
const BEFORE_EMOJI = new RegExp(`\\s*(${EMOJI}+)(?=\\s*[\\p{Lu}\\d½¼¾„“"(])`, 'gu');
const STARTS_WITH_NUM = new RegExp(`^(?:${ABOUT} ?)?${NUM}`, 'iu');
// „80 g Cornflakes, 1 EL Öl und 100 g Schokolade“ in einzelne Zutaten teilen, sonst null.
// Kommas in Zahlen (1,5 TL) und in Klammern trennen nicht.
function listItems(text) {
  const parts = [];
  let from = 0;
  let open = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '(') open += 1;
    else if (text[i] === ')') open = Math.max(0, open - 1);
    else if (open) continue;
    else if (/[,;•|]/.test(text[i]) && !/\d,\d/.test(text.slice(i - 1, i + 2))) { parts.push(text.slice(from, i)); from = i + 1; } else if (text[i] === ' ') {
      const m = text.slice(i).match(/^ (?:und|sowie|and|и|plus|\+) /i);
      if (m && STARTS_WITH_NUM.test(text.slice(i + m[0].length))) { parts.push(text.slice(from, i)); from = i + m[0].length; }
    }
  }
  parts.push(text.slice(from));
  const items = parts.map((x) => x.replace(/^[\s–-]+|[.\s]+$/g, '')).filter(Boolean);
  if (items.length < 2 || items.some((x) => words(x) > 9 || isAction(x) || /[.!?] +\p{Lu}|https?:/u.test(x))) return null;
  const amounts = items.filter((x) => { const i = parseIngredient(x); return i.amount && /\p{L}/u.test(i.name) && STARTS_WITH_NUM.test(bare(x)); }).length;
  return amounts === items.length || (amounts >= 2 && amounts >= items.length / 2) ? items : null;
}
// „300g Nudeln Olivenöl 1 Zwiebel 2-3 EL Öl …“: ab drei Mengen hintereinander, ohne Komma dazwischen, ist es eine Liste
const LINKS_ON = /(?:,|(?:^|\s)(?:und|mit|oder|sowie|plus|aus|in|and|with|or|и|с|или))$/iu;
function gluedItems(text, least) {
  const [intro, ...parts] = splitAmounts(text).map((x) => x.replace(/(?:^|\s)[-–—*•\s]+$/, ''));
  const good = (x) => words(x) <= 9 && x.length <= 90 && !LINKS_ON.test(x) && !isAction(x) && !/[.!?] +\p{Lu}/u.test(x);
  const out = intro ? sentences(intro) : [];
  let found = false;
  let rest = '';
  for (let i = 0; i < parts.length;) {
    let end = i;
    while (end < parts.length && good(parts[end])) end += 1;
    const run = parts.slice(i, end === parts.length ? end : end + 1); // im letzten Stück folgen oft schon die Schritte
    if (run.length < least) { rest = `${rest} ${parts[i]}`; i += 1; continue; }
    if (rest) out.push(...sentences(rest.trim()));
    rest = '';
    found = true;
    // „… 3 Tassen Wasser 200 °C Ober-/Unterhitze“: Mit der Temperatur beginnen die Schritte
    out.push(...run.slice(0, -1), ...run[run.length - 1].split(/\s(?=\d{2,3} ?(?:°|Grad))/).flatMap((x, k) => (k ? [x] : sentences(x))));
    i += run.length;
  }
  if (rest) out.push(...sentences(rest.trim()));
  return found ? out : null;
}
// Liefert Absätze: Sätze desselben Absatzes (oder desselben nummerierten Schritts) stehen zusammen in einer Liste.
// flat: Der Text hat seine Zeilenumbrüche verloren, auch kurze Stücke können mehrere Zeilen sein.
function pieces(line, flat = false) {
  if (NUTRIENT.test(bare(line)) || MACROS.test(line)) return [[line]];
  // „Zutaten für die Soße: 150 g Schokolade und 200 ml Sahne“
  const split = (text) => {
    const colon = text.indexOf(':');
    const head = colon > 0 && (colon < 60 || (colon < 120 && HEADING_RE[0][1].test(bare(text)))) ? text.slice(0, colon + 1) : '';
    const items = listItems(text.slice(head.length)) || gluedItems(text.slice(head.length), flat || headingOf(head)?.sec === 'ingr' ? 2 : 3);
    return items && [head, ...items].filter(Boolean);
  };
  const long = flat || line.length >= 90;
  const cut = (gap, at) => (/\p{L}/u.test(line.slice(0, at)) && (long || ENDS.test(line.slice(0, at))) ? '\n' : gap);
  const heads = (text) => {
    const free = (all, at, to) => (NOT_A_HEAD.test(text.slice(0, at)) ? all : to);
    text = text.replace(BARE_HEAD, (all, gap, ingr, step, at) => free(all, at, `\n${ingr || step}:\n`)).replace(INLINE_PART, '\n').replace(BEFORE_EMOJI, '\n$1');
    text = text.replace(ONE_WORD_PART, (all, head, at) => free(all, at, `\n${head}`));
    return (text.match(DASHED) || []).length > 1 ? text.replace(DASHED, '\n') : text;
  };
  const parts = (long ? heads(line) : line).split('\n').join('\n').replace(INLINE_HEAD, cut).replace(SHOUTED, cut).split('\n').map((x) => x.trim()).filter(Boolean);
  if (parts.length === 1 && !long && !/https?:/.test(line)) return [split(line) || [line]];
  return parts.flatMap((part) => { const list = split(part); return list ? [list] : numbered(part).map((p) => split(p) || sentences(p).flatMap((x) => split(x) || [x])); });
}

// ---------- Die Vorlage: nummerierte Zeilen, jede mit ihrer Rolle
// kind: head Überschrift · ingr Zutat · step Anweisung · tip Hinweis · noise Werbung und Hashtags · text alles andere
// para: Nummer des Absatzes · must: darf im fertigen Rezept nicht fehlen · block: Nummer der Zutatenliste (mehrere Rezepte oder Sprachen in einem Text)
// loose: stammt aus dem ganzen Seitentext, in dem auch Menüs und Kommentare stehen
const NUMBERED = /^\d{1,2}[.)]\s/;
const BULLET = new RegExp(`^(?:[•·▪*–—-]|${EMOJI})`, 'u');
const TIP_LINE = /^(?:(?:mein |unser |kleiner |extra-?|profi-?)?tipps?|hinweis|tip|note|совет)\s*[:!–-]/iu;
function label(rows) {
  const lines = [];
  let sec = '';
  let group = '';
  let block = 0;
  let listed = false; // schon Zutaten gesehen
  let cooked = false; // seit der letzten Zutatenliste schon Anweisungen gesehen
  const parsed = rows.map((r) => parseIngredient(r.text));
  const counts = (i) => !!(parsed[i]?.amount && /\p{L}/u.test(parsed[i].name)) && rows[i].text.length <= 130 && !isSentence(rows[i].text);
  const nutrient = (i) => !!rows[i] && NUTRIENT.test(bare(rows[i].text));
  const heads = rows.map((r) => (r.kind ? null : headingOf(r.text)));
  // „Öl (zum Schüssel einfetten)“ und „würzen mit: Salz, Pfeffer“ gehören noch zur Zutatenliste, wenn die Anweisungen erst
  // danach beginnen: unter einer eigenen Überschrift oder nach dem Ende der Aufzählung
  const mark = (i) => rows[i]?.text.match(BULLET)?.[0];
  const stillList = (i) => {
    if (/^(?:step|mixed)$/.test(heads.find((h, k) => k > i && h?.sec)?.sec)) return true;
    if (!mark(i) || mark(i - 1) !== mark(i)) return false;
    let end = i;
    while (mark(end + 1) === mark(i)) end += 1;
    return rows.slice(end + 1, end + 4).some((r) => isAction(r.text));
  };
  rows.forEach((row, i) => {
    const t = bare(row.text);
    const add = (text, kind, more = {}) => lines.push({ n: lines.length + 1, text, kind, group, block, para: row.para ?? i, gap: !!row.gap, loose: !!row.loose, must: false, ...more });
    if (row.kind) { // aus dem Rezept-Block der Seite
      if (row.kind === 'ingr' && !block) block = 1;
      listed = true;
      group = row.group || '';
      sec = '';
      add(row.text, row.kind, { must: row.kind === 'ingr' || (row.kind === 'step' && (isAction(t) || TIMED.test(t))), ...(row.kind === 'ingr' ? { item: parsed[i] } : {}) });
      return;
    }
    if (RECIPE_NO.test(t) && words(t) <= 8) { // „Rezept # 2“
      block += 1;
      group = '';
      cooked = false;
      if (sec !== 'ingr') sec = '';
      add(row.text, 'head');
      return;
    }
    const next = rows[i + 1];
    const h = heads[i];
    // „1. Den Teig vorbereiten“ über einem eigenen Absatz mit Anweisungen ist eine Überschrift, kein Schritt
    const sub = sec === 'step' && NUMBERED.test(t) && words(t) <= 7 && next && !NUMBERED.test(bare(next.text)) && !TIP_LINE.test(bare(next.text))
      && ((heads[i + 1] && !heads[i + 1].rest) || (words(next.text) > 6 && isAction(next.text)));
    let { text } = row;
    if (h || sub) {
      if (h?.sec === 'ingr') { block += 1; cooked = false; }
      if (h?.sec) sec = h.sec === 'mixed' ? '' : h.sec;
      if (h) group = h.group;
      if (!h?.rest) { add(text, 'head'); return; }
      add(text.slice(0, text.length - h.rest.length).trim() || text, 'head');
      text = h.rest;
      parsed[i] = parseIngredient(text);
    }
    const amount = counts(i);
    const action = isAction(text);
    const timed = TIMED.test(text);
    const short = words(text) <= 8 && !isSentence(text);
    const before = lines[lines.length - 1];
    let kind = 'text';
    if (MACROS.test(text) || (nutrient(i) && (nutrient(i - 1) || nutrient(i + 1) || /kcal|kj|kalorien|ккал/i.test(text)))) kind = 'noise';
    else if (NOISE.test(t) && (!amount || /https?:/.test(t)) && (t.length < 200 || /^[#@]/.test(t) || !(action || timed))) kind = 'noise';
    else if (/^\d{1,2}:\d{2}/.test(t)) kind = 'text'; // Kapitelmarken
    else if (sec === 'tip' || TIP_LINE.test(t)) kind = 'tip';
    else if (sec === 'end') kind = 'text';
    else if (sec === 'step') kind = 'step';
    else if (amount || (sec === 'ingr' && !cooked && action && !timed && !isSentence(text) && stillList(i))) kind = 'ingr';
    else if (timed || action) kind = listed || sec ? 'step' : 'text'; // vor den Zutaten ist es die Einleitung
    else if (sec === 'ingr' && short && !cooked) {
      // „Frosting“ nach einer Leerzeile, darunter gleich Mengen: neue Gruppe
      if (row.gap && words(text) <= 4 && !/[,(]/.test(text) && next && !next.gap && counts(i + 1)) { group = capital(t); kind = 'head'; } else kind = 'ingr';
    } else if (before?.kind === 'ingr' && !row.gap && short && words(text) <= 6) kind = 'ingr';
    listed ||= kind === 'ingr';
    cooked ||= kind === 'step';
    add(text, kind, kind === 'ingr' ? { must: (amount || sec === 'ingr') && !/^\(.*\)$/.test(text), item: parsed[i] }
      : kind === 'step' ? { must: NUMBERED.test(t) || action || timed } : {});
  });
  // „Salz und Pfeffer“ mitten in einer Liste mit Mengen gehört dazu, auch wenn darüber keine Überschrift steht
  const amountAt = (l) => l?.kind === 'ingr' && l.item.amount > 0;
  lines.forEach((l, i) => { if (l.kind === 'ingr' && !l.must && !l.gap && !/^\(.*\)$/.test(l.text) && lines.slice(Math.max(0, i - 4), i).some(amountAt) && lines.slice(i + 1, i + 5).some(amountAt)) l.must = true; });
  // Eine einzelne Zahl weit vor der Zutatenliste („10 Abendessen-Ideen“) ist keine Zutat
  const first = lines.findIndex((l) => l.kind === 'head' && l.block);
  lines.forEach((l, i) => { if (i < first && l.kind === 'ingr' && lines[i + 1]?.kind !== 'ingr' && lines[i - 1]?.kind !== 'ingr') Object.assign(l, { kind: 'text', must: false }); });
  return lines;
}

function textRows(text, loose = false) {
  const rows = [];
  let gap = false;
  let para = 0;
  for (const line of String(text ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    const raw = /^\s*#/.test(line) ? line : line.replace(/(?:\s*#[\p{N}_]*\p{L}[\p{L}\p{N}_]*)+\s*$/u, ''); // Hashtags am Ende einer Zeile
    const t = tidy(raw);
    if (!/[\p{L}\p{N}]/u.test(t)) { gap = true; continue; }
    // Beim Teilen gehen Zeilenumbrüche verloren. Oft bleiben dort zwei Leerzeichen stehen
    const lost = raw.length > 200 ? raw.trim().split(/[ \u00a0]{2,}/).map(tidy).filter(Boolean) : [];
    for (const list of lost.length > 3 ? lost.flatMap((x) => pieces(x, true)) : pieces(t)) {
      para += 1;
      for (const piece of list.filter((x) => /[\p{L}\p{N}]/u.test(x))) { rows.push({ text: piece, gap, loose, para }); gap = false; }
    }
  }
  return rows;
}
export const readSource = (text) => ({ lines: label(textRows(text)), facts: {} });

// ---------- Rezeptseiten: Zutaten und Schritte aus dem Rezept-Block, Gruppen und Tipps aus dem Text der Seite
const fold = (s) => String(s || '').toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/\p{M}+/gu, ''); // „Crème“ = „Creme“
const letters = (s) => fold(s).replace(/[^\p{L}\p{N}]+/gu, '');
const BROKEN = /<\/?[a-z]+[^>]*>|style=|&(?:[a-z]{2,7}|#\d+);/i;
// „Für den Teig:100g Mehl (Type 550)50g Zucker2 Eier“: mehrere Zutaten ohne Trennung in einem Eintrag
const isGlued = (s) => s.length > 60 && (s.match(new RegExp(`[\\p{L}):*]${NUM} ?(?:${UNIT})(?!\\p{L})`, 'giu')) || []).length >= 2;

// „PT1H30M“, „0 hour 20 minutes“, „1 Std. 15 Min.“ → Minuten
export function durationMinutes(value) {
  const s = String(value || '');
  const iso = s.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i);
  if (iso) return Number(iso[1] || 0) * 1440 + Number(iso[2] || 0) * 60 + Number(iso[3] || 0);
  const part = (re) => Number((s.match(re)?.[1] || '0').replace(',', '.'));
  return Math.round(part(/(\d+(?:[.,]\d+)?) ?(?:h|std|stund|час)/i) * 60 + part(/(\d+) ?(?:m(?!onat)|мин)/i));
}

// Die Zutaten des Blocks der Reihe nach im Text der Seite suchen und die Überschriften dazwischen als Gruppen übernehmen
function groupsOnPage(names, lines) {
  const keys = names.map(letters);
  const texts = lines.map(letters);
  const same = (x, key) => key.length >= 2 && (x === key || (key.length >= 3 && x.includes(key)) || (x.length >= 4 && x.length >= key.length / 2 && key.includes(x)));
  let best = { hits: 0, groups: [], end: 0 };
  texts.map((x, i) => (same(x, keys[0]) ? i : -1)).filter((i) => i >= 0).slice(0, 10).forEach((start) => {
    let group = '';
    const heading = (line) => { const h = headingOf(line); if (h && (h.group || h.sec)) group = h.group; };
    lines.slice(Math.max(0, start - 9), start).forEach((line, k, all) => { if (all.slice(0, k + 1).some((x) => headingOf(x)?.sec === 'ingr')) heading(line); });
    let at = start;
    let hits = 0;
    const groups = keys.map((key) => {
      const hit = texts.slice(at, at + 12).findIndex((x) => same(x, key));
      if (hit >= 0) { lines.slice(at, at + hit).forEach(heading); at += hit + 1; hits += 1; }
      return group;
    });
    if (hits > best.hits) best = { hits, groups, end: at };
  });
  return best.hits >= names.length * 0.7 ? best : { groups: [], end: 0 };
}

const UI = /whatsapp|e-mail|newsletter|anmelden|registrier|einloggen|log ?in|sign ?up|cookie|datenschutz|kommentar|bewertung|sterne|drucken|speichern|teilen/iu;
function tipsOnPage(lines) {
  const out = [];
  let on = false;
  let size = 0;
  lines.forEach((line) => {
    const h = headingOf(line);
    if (h) on = h.sec === 'tip' || (on && !line.startsWith('## '));
    const text = h ? h.rest : line;
    if (on && size < 1200 && words(text) >= 5 && !NOISE.test(bare(text)) && !UI.test(text)) { out.push(text); size += text.length; }
    if (h?.rest) on = false; // „Tipp: …“ gilt nur für diese eine Zeile
  });
  return out;
}

export function pageSource(page) {
  const r = page?.recipe || {};
  const lines = String(page?.text || '').split('\n').map(tidy).filter(Boolean);
  const prep = durationMinutes(r.prepTime);
  const facts = {
    title: tidy(r.name || page?.title), description: tidy(r.description || page?.summary).slice(0, 600), yield: tidy(r.yield).slice(0, 80),
    prep, total: durationMinutes(r.totalTime) || (prep && prep + durationMinutes(r.cookTime)), nutrition: r.nutrition || null,
  };
  const usable = (list) => { const x = (list || []).map(tidy).filter(Boolean); return x.some((v) => BROKEN.test(v)) ? [] : x; };
  const items = usable(r.ingredients);
  const steps = usable(r.steps);
  if (items.length < 2 || items.some(isGlued) || !items.some((x) => parseIngredient(x).amount)) return { lines: label(textRows(page?.text, true)), facts };

  const rows = [];
  const found = groupsOnPage(items.map((x) => parseIngredient(x).name), lines);
  const own = items.map((x) => (/:$/.test(x) && !parseIngredient(x).amount ? headingOf(x) : null)); // „For the marinade:“ in der Zutatenliste
  let group = '';
  items.forEach((text, i) => {
    const wanted = own.some(Boolean) ? own[i]?.group : found.groups[i];
    if (wanted !== undefined && wanted !== group) { group = wanted; if (group) rows.push({ text: `${group}:`, kind: 'head', group, gap: true }); }
    if (!own[i]) rows.push({ text, kind: 'ingr', group, gap: !rows.length });
  });
  if (!steps.some((x) => !x.startsWith('## '))) rows.push(...textRows(lines.slice(found.end).join('\n'), true));
  else {
    let sub = '';
    let hint = false; // „Hinweis der Redaktion:“ steht über dem nächsten Eintrag
    steps.flatMap((x) => (x.length > 600 ? pieces(x).flat() : [x])).forEach((x, i) => {
      const h = headingOf(x);
      if (h && !h.rest) { sub = h.group; hint = h.sec === 'tip'; if (sub) rows.push({ text: `${sub}:`, kind: 'head', group: sub, gap: true }); return; }
      rows.push({ text: x, kind: hint || TIP_LINE.test(bare(x)) ? 'tip' : 'step', group: sub, gap: !i });
      hint = false;
    });
    tipsOnPage(lines.slice(found.end)).filter((x) => !steps.some((y) => y.includes(x))).forEach((text, i) => rows.push({ text, kind: 'tip', gap: !i }));
  }
  return { lines: label(rows), facts };
}

// So bekommt die KI die Vorlage: jede Zeile mit Nummer, Absätze bleiben sichtbar
export const numberedText = (src) => src.lines.map((l) => `${l.gap ? '\n' : ''}${l.n}| ${l.text}`).join('\n').trim();

// ---------- Prüfen, was die KI geliefert hat
const STEM_SKIP = /^(?:in|im|an|am|zu|es|er|sie|ist|sind|wird|werden|eine?[nmrs]?|und|oder|mit|für|auf|aus|bei|den|der|die|das|dem|des|von|vom|zum|zur|ins|alle[sn]?|dann|noch|nach|etwas|mehr|sehr|frische?[rsn]?|große?[rsn]?|kleine?[rsn]?|the|and|with|into|from|some|of|to|or|in|a|large|small|fresh|для|или|свеж\p{L}*)$/iu;
const stems = (s) => [...new Set((String(s || '').normalize('NFC').toLowerCase().match(/\p{L}+/gu) || []).filter((w) => w.length > 1 && !STEM_SKIP.test(w)).map((w) => fold(w).slice(0, 5)))];
const wordSet = (s) => new Set(fold(s).match(/\p{L}+/gu) || []);
// Anteil der Wörter aus a, die auch in b vorkommen. Kurze Wörter („Ei“, „Öl“) müssen ganz dastehen.
function overlap(a, b) {
  const list = stems(a);
  if (!list.length) return 0;
  const text = letters(b);
  const set = wordSet(b);
  return list.filter((w) => (w.length > 3 ? text.includes(w) : set.has(w) || [...set].some((x) => x.startsWith(w) && x.length <= w.length + 2))).length / list.length;
}
const related = (a, b) => overlap(a, b) > 0 || overlap(b, a) > 0;
const near = (a, b) => Math.abs(a - b) <= Math.max(0.02, b * 0.02);

const WORD_NUMBERS = [[0.5, 'halbe[rsn]?|half|пол\\p{L}*'], [1, 'eine?[nmrs]?|an?|one|один|одна|одну'], [1.5, 'anderthalb|eineinhalb|полтора'], [2, 'zwei|two|два|две|beide'], [3, 'drei|three|три'], [4, 'vier|four|четыре'], [5, 'fünf|five|пять'], [6, 'sechs|six|шесть'], [12, 'dutzend|dozen|zwölf']]
  .map(([n, w]) => [n, new RegExp(`(?:^|[^\\p{L}])(?:${w})(?!\\p{L})`, 'iu')]);
const ALONE_RE = new RegExp(`(?:^|[^\\p{L}])(?:${ALONE})(?!\\p{L})`, 'iu');
// Alle Zahlen einer Zeile, auch ausgeschrieben („zwei Eier“) und versteckt („eine Prise“)
export function numbersIn(text) {
  const out = (String(text).match(new RegExp(NUM, 'giu')) || []).map(toNumber);
  WORD_NUMBERS.forEach(([n, re]) => { if (re.test(text)) out.push(n); });
  if (ALONE_RE.test(text)) out.push(1);
  return out;
}
const has = (text, n) => numbersIn(text).some((x) => near(n, x));
const middle = (i) => (i.amount + i.amountMax) / 2;
const sameAmount = (n, item) => near(n, item.amount) || (item.amountMax > 0 && (near(n, item.amountMax) || near(n, middle(item)) || (n > item.amount && n < item.amountMax)));
const IMPERIAL = { oz: 28.35, lb: 453.6, floz: 29.57, cup: 240 };
// „8 oz“ → 227 g: von der KI umgerechnete Mengen gelten, wenn sie ungefähr stimmen
function converted(i, item) {
  const factor = IMPERIAL[item.id];
  const metric = { g: 1, ml: 1, kg: 1000, l: 1000 }[unitOf(i.unit).id];
  if (!factor || !metric || !i.amount) return false;
  const ratio = (i.amount * metric) / (item.amount * factor);
  return item.id === 'cup' ? ratio > 0.1 && ratio < 1.7 : ratio > 0.8 && ratio < 1.25 * (item.amountMax ? item.amountMax / item.amount : 1);
}

// Mehrere Mengen in einer Zeile („300g Nudeln 1 Zwiebel 2-3 EL Öl“), je mit ihrem Stück Text
const PARTS = new WeakMap();
function partsOf(l) {
  if (!PARTS.has(l)) PARTS.set(l, splitAmounts(l.text).slice(1).map((text) => ({ ...parseIngredient(text), text })).filter((x) => x.amount));
  return PARTS.get(l);
}
const onlyOne = (l) => l.item?.amount > 0 && partsOf(l).length < 2;
const fits = (i, item) => item.amount > 0 && (sameAmount(i.amount, item) || converted(i, item));
const otherUnit = (i, item) => { const { id } = unitOf(i.unit); return !!id && !!item.id && id !== item.id && !converted(i, item); };
const amountIn = (i, l) => (l.item && fits(i, l.item)) || has(l.text, i.amount) || partsOf(l).some((x) => fits(i, x));
const content = (l) => l && l.kind !== 'noise' && l.kind !== 'head';
const named = (i, l) => Math.max(overlap(i.name, l.text), l.kind === 'ingr' && overlap(l.item?.name || l.text, i.name) > 0 ? 0.5 : 0);

// Zu welcher Zeile gehört die Zutat? Meist stimmt die Angabe der KI. Sonst zählt, wo Name und Menge am besten passen.
// trust: Die übrigen Angaben der KI stimmen, dann gilt ihre Zeile auch bei anderem Wortlaut. null: steht nirgends.
function lineOf(i, lines, sameLang, trust, used) {
  if (!sameLang) { // andere Sprache: nur die Mengen lassen sich vergleichen
    const own = lines[i.line - 1];
    if (content(own) && (!i.amount || amountIn(i, own))) return own;
    const away = (l) => Math.abs(l.n - i.line);
    const close = i.amount ? lines.filter((l) => l.kind === 'ingr' && away(l) <= 3 && amountIn(i, l)).sort((a, b) => away(a) - away(b))[0] : null;
    return close || (content(own) ? own : null);
  }
  let best = null;
  let top = 0;
  lines.forEach((l) => {
    const own = l.n === i.line;
    const name = named(i, l);
    const amount = i.amount > 0 && amountIn(i, l);
    // Anderer Wortlaut („Knobi“, „Knoblauch“): nur in der genannten Zeile, und die Menge darf nicht dagegen sprechen
    const meant = own && content(l) && (amount ? trust || l.kind === 'ingr' : trust && !i.amount && !onlyOne(l));
    if (!meant && !(name && (own || l.kind !== 'head'))) return;
    // Passt die Menge? Nennt die Zeile gar keine („Zwiebel“), spricht auch nichts dagegen. „1 Dose“ und „1 TL“ passen nicht ganz
    const fit = !i.amount ? 0 : !amount ? (numbersIn(l.text).length ? 0 : 0.8) : onlyOne(l) && otherUnit(i, l.item) ? 0.7 : 1.5;
    const again = used.has(l) && (onlyOne(l) || used.get(l).includes(letters(i.name)));
    const score = name * 2 + fit + (l.kind === 'ingr' ? 1.5 : 0) + (own ? 1.2 : 0) + (i.group && l.group && related(i.group, l.group) ? 0.2 : 0)
      - (l.kind === 'noise' ? 1 : 0) - (again ? 0.35 : 0) - Math.min(0.15, Math.abs(l.n - i.line) * 0.01);
    if (score > top) { top = score; best = l; }
  });
  return best;
}

// Menge und Einheit mit der Zeile der Vorlage abgleichen: Bereiche bleiben Bereiche, Erfundenes fällt weg
function checkAmount(i, line, alone, lang, sameLang) {
  const parts = partsOf(line);
  const mine = (x) => !sameLang || related(i.name, x.text);
  const item = line.item && alone && parts.length < 2 ? line.item : parts.find((x) => mine(x) && fits(i, x)) || parts.find((x) => fits(i, x));
  if (item?.amount) {
    if (converted(i, item)) return { ...i, amountMax: i.amountMax > i.amount ? i.amountMax : 0, about: item.id === 'cup' || item.about };
    if (i.amount && !sameAmount(i.amount, item) && has(line.text, i.amount)) return { ...i, amountMax: 0, about: i.about || item.about }; // „1 Dose (400 g)“ als 400 g
    const unit = item.id && unitOf(i.unit).id === item.id && i.unit ? unitLabel(item.id, lang) || i.unit : unitLabel(item.id, lang) || (item.unit ? i.unit || item.unit : i.unit);
    return { ...i, amount: item.amount, amountMax: item.amountMax, about: item.about, unit };
  }
  if (!i.amount) return { ...i, amountMax: 0, about: false };
  if (has(line.text, i.amount)) return { ...i, amountMax: i.amountMax > i.amount && has(line.text, i.amountMax) ? i.amountMax : 0 };
  return { ...i, amount: 0, amountMax: 0, about: false, unit: '' };
}

// „Zwiebel(n)“ und „Ei(er)“ auflösen
const plural = (name, amount) => name.replace(/\((n|en|e|er|r|s|es)\)/gi, (_, end) => (amount > 1 ? end : '')).replace(/(\p{L})\/(?:n|en|e)(?!\p{L})/gu, '$1');
function ingredientOf(line, lang) {
  const { amount, amountMax, about, unit, id, name, note } = line.item || parseIngredient(line.text);
  const clean = plural(name, amountMax || amount);
  return { line: line.n, amount, amountMax, about, unit: unitLabel(id, lang) || unit, name: clean.length > 1 ? capital(clean) : bare(line.text), note: plural(note, amount), group: line.group };
}
const stepOf = (list) => ({ lines: list.map((l) => l.n), text: list.map((l) => bare(l.text).replace(/^\d{1,2}[.)]\s*/, '')).join(' '), minutes: 0 });

// Zeiten und Temperaturen im Text: { a, b (bei „15–20“), kind: 'time' | 'temp', at, size, unit }. Zeiten in Minuten.
const FACT = /(\d+(?:[.,]\d+)?)(?: ?(?:-|–|—|bis(?: zu)?|to|до) ?(\d+(?:[.,]\d+)?))? ?(°? ?[CF](?!\p{L})|°|grad(?: celsius)?(?!\p{L})|градус\p{L}*|stunden?|std\.?|h(?!\p{L})|hours?|hrs?|час(?:а|ов)?|minuten?|min\.?|minutes?|mins?|минут[аы]?|мин\.?)/giu;
function factsIn(text) {
  return [...String(text || '').matchAll(FACT)].map((m) => {
    const u = m[3].toLowerCase();
    const hour = /^(?:st|h|час)/.test(u);
    const temp = !hour && !/^(?:min|мин)/.test(u);
    const value = (x) => (x ? toNumber(x) * (hour ? 60 : 1) : 0);
    return { a: value(m[1]), b: value(m[2]), kind: temp ? 'temp' : 'time', fahrenheit: /f$/.test(u.trim()), at: m.index, size: m[0].length, unit: m[3] };
  }).filter((f) => f.kind === 'time' || f.a >= 40);
}

const TIME_WORDS = { de: ['Min.', 'Std.'], en: ['min', 'h'], ru: ['мин', 'ч'] };
const comma = (n, lang) => { const x = String(Math.round(n * 100) / 100); return lang === 'en' ? x : x.replace('.', ','); };
function showFact(f, lang) {
  const span = (g, unit) => `${comma(g(f.a), lang)}${f.b ? `–${comma(g(f.b), lang)}` : ''} ${unit}`;
  if (f.kind === 'temp') return span(f.fahrenheit ? (x) => Math.round((x - 32) / 9) * 5 : (x) => x, '°C');
  const [min, hour] = TIME_WORDS[lang] || TIME_WORDS.de;
  return f.a >= 90 ? span((x) => x / 60, hour) : span((x) => x, min);
}

// Zeiten eines Schritts prüfen: „15–20 Min.“ darf nicht zu 15 oder 17 werden, und keine Zeit aus der Vorlage darf fehlen
function checkTimes(steps, lines, lang, sameLang) {
  const facts = new Map(lines.map((l) => [l.n, factsIn(l.text)]));
  steps.forEach((s) => {
    const wanted = s.lines.flatMap((n) => facts.get(n) || []);
    wanted.filter((f) => f.b).forEach((f) => {
      const inText = factsIn(s.text).filter((x) => x.kind === f.kind);
      if (inText.some((x) => x.b && near(x.b, f.b))) return;
      const wrong = inText.find((x) => !x.b && (near(x.a, f.a) || near(x.a, f.b) || (x.a > f.a && x.a < f.b)));
      if (!wrong || wanted.some((x) => x !== f && !x.b && near(x.a, wrong.a))) return;
      const hour = /^(?:st|h|час)/i.test(wrong.unit) ? 60 : 1;
      const right = f.kind === 'time' && hour === 1 && f.a >= 90 ? showFact(f, lang) : `${comma(f.a / hour, lang)}–${comma(f.b / hour, lang)} ${wrong.unit.trim()}`;
      s.text = s.text.slice(0, wrong.at) + right + s.text.slice(wrong.at + wrong.size);
    });
    const known = [...wanted, ...factsIn(s.text)].filter((f) => f.kind === 'time').flatMap((f) => [f.a, f.b]);
    if (s.minutes && !known.some((n) => near(s.minutes, n)) && !/nacht|overnight|ноч/i.test(s.text)) s.minutes = 0;
  });
  // Fehlt eine Zeit oder Temperatur ganz, kommt sie in Klammern an den Schritt, der aus dieser Zeile stammt
  const told = new Map(steps.map((s) => [s, factsIn(s.text)]));
  const lost = new Map();
  lines.filter((l) => l.kind === 'step').forEach((l) => {
    const from = steps.filter((s) => s.lines.includes(l.n));
    if (!from.length) return;
    const there = from.flatMap((s) => told.get(s));
    const wanted = from.flatMap((s) => s.lines.flatMap((n) => facts.get(n) || []));
    const equal = (x, f) => x.kind === f.kind && near(x.a, f.a) && (f.b ? x.b > 0 && near(x.b, f.b) : !x.b);
    const close = (x, f) => x.kind === f.kind && (near(x.a, f.a) || near(x.b, f.b || f.a) || near(x.a, f.b)) && !wanted.some((y) => equal(x, y));
    const all = facts.get(l.n);
    all.filter((f) => !there.some((x) => equal(x, f) || close(x, f))
      && !(f.kind === 'temp' && (there.some((x) => x.kind === 'temp') || (f.fahrenheit && all.some((x) => x.kind === 'temp' && !x.fahrenheit)))))
      .forEach((f) => { const s = from[from.length - 1]; lost.set(s, [...(lost.get(s) || []), { f, text: l.text }]); });
  });
  lost.forEach((list, s) => {
    const shown = [];
    const several = list.filter((x) => x.f.kind === 'time').length > 1; // Bei mehreren Zeiten muss klar sein, welche wofür ist
    list.forEach(({ f, text }) => {
      const x = `${showFact(f, lang)}${sameLang ? wordsAfter(text, f, several ? '' : s.text) : ''}`;
      if (!shown.some((y) => y.includes(x))) shown.push(x);
    });
    s.text = `${s.text.replace(/\s*\.?\s*$/, '')} (${shown.join(', ')}).`;
  });
}
// „1–2 Min. köcheln lassen“: was in der Vorlage hinter der Zeit steht. known: Text, in dem das schon vorkommt
function wordsAfter(text, f, known) {
  const after = text.slice(f.at + f.size).match(/^\.?((?: [\p{L}/-]+){1,5})(?=\s*(?:[.,;!?()–]|$))/u)?.[1] || '';
  return /^ (?:bis|und|oder|dann|until|and|or|then|и|или|до|пока)(?!\p{L})/iu.test(after) || overlap(after, known) >= 0.5 ? '' : after;
}

const PANTRY = /(?:^|[^\p{L}])(?:\p{L}*salz|\p{L}*pfeffer|\p{L}*öl|butter|margarine|wasser|zucker|mehl|\p{L}*petersilie|schnittlauch|\p{L}*gewürze?|knoblauch\p{L}*|zwiebeln?|paprika\p{L}*|chili\p{L}*|zitronensaft|salt|pepper|\p{L}*oil|water|sugar|flour|parsley|garlic|соль|сол[иь]|перец|перца|масло|масла|вода|воды|сахар\p{L}*|мук[аи]|зелень|зелени)(?!\p{L})/iu;

// Vergleicht die Antwort der KI mit der Vorlage. sameLang: Vorlage und App haben dieselbe Sprache, dann lassen sich auch
// Wörter vergleichen und fehlende Zeilen wörtlich ergänzen (fill). Sonst stehen fehlende Zeilen in „missing“ zum Nachfragen.
// open: Zur Vorlage gehört ein Video, dann dürfen Zutaten (line 0) und Schritte auch von dort kommen.
export function checkRecipe(data, src, { sameLang = true, lang = 'de', open = false, fill = sameLang } = {}) {
  const { lines } = src;
  const list = (x) => (Array.isArray(x) ? x : []);
  const num = (v) => (Number(v) > 0 ? Number(v) : 0);
  const str = (v) => String(v ?? '').trim().replace(/^\d{1,3}\| ?/, ''); // manchmal schreibt die KI die Zeilennummer mit ab

  // Zutaten: Zeile zuordnen, Mengen abgleichen, Erfundenes und Doppeltes weglassen
  const told = list(data?.ingredients).map((i) => ({ line: num(i?.line), amount: num(i?.amount), amountMax: num(i?.amountMax), about: !!i?.about, unit: str(i?.unit), name: str(i?.name), note: str(i?.note), group: str(i?.group) }))
    .filter((i) => i.name);
  const cites = told.filter((i) => { const l = lines[i.line - 1]; return content(l) && ((i.amount ? amountIn(i, l) : !sameLang) || (sameLang && named(i, l) > 0)); }).length;
  const trust = cites >= told.length * 0.6;
  const taken = new Map(); // Zeile → Namen der Zutaten, die schon daraus stammen
  let ingredients = told.map((i) => {
    const line = open && !i.line ? null : lineOf(i, lines, sameLang, trust, taken);
    if (line) taken.set(line, [...(taken.get(line) || []), letters(i.name)]);
    return { i, line };
  })
    .filter((x) => x.line || open);
  // „1 EL Öl“ ist nicht auch noch „1 EL Zucker“
  if (sameLang) ingredients = ingredients.filter((x, _, all) => !x.line || !onlyOne(x.line) || named(x.i, x.line) > 0 || !all.some((y) => y.line === x.line && named(y.i, y.line) > 0));
  ingredients = ingredients.filter((x, k) => !ingredients.some((y, j) => j < k && y.line === x.line && letters(y.i.name) === letters(x.i.name) && y.i.group === x.i.group)
    && !(sameLang && x.line?.kind === 'step' && !x.i.amount && overlap(x.i.name, ingredients.filter((y) => y !== x && y.line?.kind === 'ingr').map((y) => y.i.name).join(' ')) > 0.7)
    && !(x.line?.kind === 'step' && x.i.amount && ingredients.some((y) => y !== x && y.line?.kind === 'ingr' && related(y.i.name, x.i.name) && y.i.amount === x.i.amount)))
    .map((x, _, all) => (x.line ? { ...checkAmount(x.i, x.line, all.filter((y) => y.line === x.line).length === 1, lang, sameLang), line: x.line.n } : x.i));
  // Andere Sprache und kaum eine Zeilennummer stimmt: Dann lässt sich nichts abgleichen, die Antwort der KI gilt
  const blind = !sameLang && !open && cites < told.length * 0.5;
  if (blind) ingredients = told;

  // Schritte: Jeder braucht eine Zeile der Vorlage, die wirklich eine Anweisung ist
  const evidence = (l) => l && l.kind !== 'noise' && (/^(?:step|tip)$/.test(l.kind) || isAction(l.text) || TIMED.test(l.text));
  const given = list(data?.steps).map((s) => ({ lines: list(s?.lines).map(Number), text: str(s?.text), minutes: Math.round(num(s?.minutes)) })).filter((s) => s.text);
  const most = new Map(sameLang ? lines.filter(evidence).map((l) => [l, Math.max(...given.map((s) => overlap(l.text, s.text)), 0)]) : []);
  let steps = given.map((s) => {
    let from = [...new Set(s.lines)].map((n) => lines[n - 1]).filter(evidence);
    if (sameLang) {
      // Ein Schritt fasst oft mehrere Zeilen zusammen: alle, die fast ganz darin vorkommen, sonst die ähnlichste. Jede Zeile
      // gehört zu dem Schritt, in dem sie wirklich steht, auch wenn die KI sie woanders nennt
      const inside = lines.filter((l) => evidence(l) && words(l.text) >= 3 && overlap(l.text, s.text) >= 0.7);
      from = [...new Set([...from, ...inside])].filter((l) => overlap(l.text, s.text) >= most.get(l) * 0.6);
      const own = from.length ? overlap(s.text, from.map((l) => l.text).join(' ')) : 0;
      const best = lines.filter(evidence).map((l) => ({ l, score: overlap(s.text, l.text) })).sort((a, b) => b.score - a.score)[0];
      if (best && best.score >= own + 0.4) from = lines.filter((l) => l === best.l || inside.includes(l) || (l.para === best.l.para && evidence(l) && overlap(l.text, s.text) >= 0.2)); else if (own < 0.2) from = [];
    }
    return { ...s, lines: from.map((l) => l.n).sort((a, b) => a - b) };
  });
  const sourceSteps = lines.filter((l) => l.kind === 'step');
  const unproven = steps.filter((s) => !s.lines.length).length;
  // Stimmt keine einzige Zeilennummer, gilt die Reihenfolge: die Zeilen der Vorlage gleichmäßig auf die Schritte verteilen
  if (unproven && !sameLang && unproven === steps.length && steps.length <= sourceSteps.length + 1) {
    const at = (k) => Math.floor((k * sourceSteps.length) / steps.length);
    steps = steps.map((s, k) => ({ ...s, lines: sourceSteps.slice(Math.min(at(k), sourceSteps.length - 1), Math.max(at(k) + 1, at(k + 1))).map((l) => l.n) }));
  }
  if (!open) steps = steps.filter((s) => s.lines.length);
  // Nennt die KI von einem Absatz nur einen Satz, gehören die übrigen zum selben Schritt (bei gleicher Sprache nur, wenn er davon handelt)
  const cited = new Set(steps.flatMap((s) => s.lines));
  // Bei gleicher Sprache müssen genug Wörter der Zeile im Schritt vorkommen, darunter eins, das sonst nirgends steht
  const often = new Map();
  if (sameLang) sourceSteps.forEach((l) => stems(l.text).forEach((w) => often.set(w, (often.get(w) || 0) + 1)));
  const within = (l, text) => {
    const share = overlap(l.text, text);
    const rare = stems(l.text).filter((w) => often.get(w) === 1);
    return share >= 0.75 || (share >= 0.4 && (!rare.length || overlap(rare.join(' '), text) > 0));
  };
  sourceSteps.filter((l) => !cited.has(l.n)).forEach((l) => {
    const mates = steps.filter((s) => s.lines.some((n) => lines[n - 1].para === l.para));
    const step = sameLang ? mates.find((s) => within(l, s.text)) : sourceSteps.filter((x) => x.para === l.para).length <= 4 && mates.filter((s) => s.lines[0] < l.n).pop();
    if (step) step.lines = [...step.lines, l.n].sort((a, b) => a - b);
  });

  // Was fehlt noch? Nur in den Zutatenlisten, aus denen die KI gelesen hat (ein Text kann zwei Sprachen oder Rezepte enthalten)
  const usedIngr = new Set(ingredients.map((i) => i.line).filter(Boolean));
  // Zeilen zwischen zwei genannten zählen mit, wenn die Lücke klein ist und (bei gleicher Sprache) ihr Text im Schritt vorkommt
  const usedStep = new Set(steps.flatMap((s) => s.lines.flatMap((n, k) => {
    const out = [n];
    for (let x = n + 1; x < s.lines[k + 1] && s.lines[k + 1] - n <= 4; x += 1) if (!sameLang || within(lines[x - 1], s.text)) out.push(x);
    return out;
  })));
  const blocks = new Set([...usedIngr].map((n) => lines[n - 1]).filter((l) => l?.kind === 'ingr').map((l) => l.block));
  const inBlock = (l) => !blocks.size || blocks.has(l.block);
  const between = (l, used) => { const all = [...used]; return all.length > 0 && l.n > Math.min(...all) && l.n < Math.max(...all); };
  const groupNames = new Set(ingredients.map((i) => letters(i.group)).filter(Boolean));
  const missing = lines.filter((l) => {
    if (!l.must || !inBlock(l)) return false;
    if (l.kind === 'ingr') {
      if (blind || usedIngr.has(l.n) || groupNames.has(letters(l.text))) return false;
      if (l.loose && !between(l, usedIngr)) return false;
      return l.item?.amount > 0 || between(l, usedIngr) || PANTRY.test(l.text);
    }
    if (open || usedStep.has(l.n) || (l.loose && !between(l, usedStep))) return false;
    return !(sameLang && steps.some((s) => within(l, s.text)));
  });

  const out = { ingredients, steps, missing: fill ? [] : missing };
  if (fill) fillIn(out, missing.filter((l) => l.kind === 'ingr').map((l) => ingredientOf(l, lang)), missing.filter((l) => l.kind === 'step' && !weave(steps, l, lines)).map((l) => stepOf([l])));
  checkTimes(out.steps, lines, lang, sameLang);
  nameGroups(out.ingredients, lines, sameLang);
  const proven = (text, line) => (line && line.kind !== 'noise' && (!sameLang || related(text, line.text))) || (sameLang && lines.some((l) => l.kind !== 'noise' && overlap(text, l.text) >= 0.5));
  out.tips = list(data?.tips).map((x) => ({ line: num(x?.line), text: str(x?.text) })).filter((x) => x.text && proven(x.text, lines[x.line - 1])).map((x) => x.text).slice(0, 6);
  return out;
}

// Fehlt mitten in einem Schritt ein Satz, kommt er dort hinein, hinter den Satz aus der Zeile davor
function weave(steps, l, lines) {
  const step = steps.find((s) => s.lines[0] < l.n && s.lines[s.lines.length - 1] > l.n) || steps.find((s) => s.lines[0] < l.n && s.lines.some((n) => lines[n - 1].para === l.para));
  if (!step) return false;
  const parts = sentences(step.text);
  for (const n of step.lines.filter((x) => x < l.n).reverse()) {
    const [at, score] = parts.map((x, i) => [i, overlap(lines[n - 1].text, x)]).sort((a, b) => b[1] - a[1])[0];
    if (score < 0.4) continue;
    parts.splice(at + 1, 0, stepOf([l]).text.replace(/([^.!?…:])$/, '$1.'));
    step.text = parts.join(' ');
    step.lines = [...step.lines, l.n].sort((a, b) => a - b);
    return true;
  }
  return false;
}

// Fehlende Zutaten und Schritte an der richtigen Stelle einsetzen
export function fillIn(recipe, ingredients, steps) {
  ingredients.forEach((i) => {
    const at = recipe.ingredients.findIndex((x) => x.line > i.line);
    recipe.ingredients.splice(at < 0 ? recipe.ingredients.length : at, 0, i);
  });
  steps.forEach((s) => {
    const at = recipe.steps.findIndex((x) => x.lines[0] > s.lines[0]);
    recipe.steps.splice(at < 0 ? recipe.steps.length : at, 0, s);
  });
}

// Gruppen einheitlich: Was in der Vorlage unter einer Überschrift steht, bekommt denselben Namen. Eine einzige Gruppe für alles ist keine.
function nameGroups(ingredients, lines, sameLang) {
  const names = new Map();
  ingredients.forEach((i) => {
    const own = lines[i.line - 1]?.group;
    if (!own) return;
    if (!names.has(own)) names.set(own, sameLang ? own : ingredients.find((x) => x.group && lines[x.line - 1]?.group === own)?.group || '');
    i.group = names.get(own) || i.group;
  });
  const all = new Set(ingredients.map((i) => i.group));
  if (all.size === 1) ingredients.forEach((i) => { i.group = ''; });
}

// Steht das Rezept vollständig da: mehrere Zutaten mit Menge und mindestens zwei Arbeitsschritte?
export function isWhole(src) {
  const count = (kind, test) => src.lines.filter((l) => l.kind === kind && l.must && test(l)).length;
  return count('ingr', (l) => l.item.amount) >= 3 && count('step', () => true) >= 2;
}

// Portionen, die in der Vorlage stehen („für 4 Personen“, „Serves 4“, „9 Brötchen“)
export function servingsIn(src) {
  const text = [src.facts?.yield, ...src.lines.filter((l) => l.kind !== 'ingr' && l.kind !== 'noise').map((l) => l.text)].filter(Boolean).join('\n');
  const out = [];
  for (const m of text.matchAll(/(\d+)(?: ?(?:-|–|bis|to) ?(\d+))? ?(?:portion|person|serving|people|stück|personne|порци|персон|чел)/giu)) out.push(Number(m[1]), Number(m[2] || 0));
  for (const m of text.matchAll(/(?:portionen|personen|serves|servings?|yields?|ergibt|порци[йия]|makes|rezept für|zutaten für|ingredients for)[^\d\n]{0,12}(\d+)(?: ?(?:-|–|bis|to) ?(\d+))?/giu)) out.push(Number(m[1]), Number(m[2] || 0));
  if (src.facts?.yield) numbersIn(src.facts.yield).forEach((n) => out.push(n));
  return [...new Set(out)].filter((n) => n >= 1 && n <= 100);
}

// Ersatz, wenn keine KI antwortet: die Zeilen der Vorlage selbst, ohne Übersetzung. null, wenn das kein ganzes Rezept ergibt.
export function recipeFromSource(src, lang = 'de') {
  const block = src.lines.find((l) => l.kind === 'ingr' && l.must)?.block;
  const ingredients = src.lines.filter((l) => l.kind === 'ingr' && l.must && l.block === block).map((l) => ingredientOf(l, lang));
  const steps = src.lines.filter((l) => l.kind === 'step' && l.must && l.block === block).map((l) => stepOf([l]));
  if (ingredients.filter((i) => i.amount).length < 2 || !steps.length) return null;
  nameGroups(ingredients, src.lines, true);
  return { ingredients, steps, tips: src.lines.filter((l) => l.kind === 'tip' && l.block === block && words(l.text) >= 4).map((l) => l.text).slice(0, 6) };
}
